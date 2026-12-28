// One background agent, in its own process (forked by agents.mjs): a crash or a heavy task here never slows the chat.
// It talks to the sidecar over Node's IPC channel and exits when the sidecar goes away.
//
// in:  {t:'start', agent, model, content} {t:'reply', id, value} {t:'steer', text} {t:'allow', on}
// out: {t:'beat'} {t:'tick'} {t:'tool', name} {t:'turn', usage} {t:'plan', text} {t:'ask', id, question} {t:'ask_cancel', id}
//      {t:'creds', id} {t:'mcp', id, op, server, tool?, query?, args?} {t:'finish', result} {t:'end', ok, error?}
import { Agent } from '@kenkaiiii/gg-agent';
import { getModel, getModelsForProvider, pointScale, registerRuntimeModels } from '@kenkaiiii/gg-core';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { ClaudeCodeAgent } from './claudecode.mjs';
import { agentEvents } from './agentstream.mjs';
import { createTools } from './tools.mjs';
import { leanTools } from './lean.mjs';
import { agentSystem, checkFinish, toolsFor } from './agents.mjs';
import { createMcpTools } from './mcp.mjs';
import { checkMcpCall } from './safety.mjs';
import { GEMINI_AGENT_ORDER, createLimits, firstFree, geminiRotation, limitFrom, limitKey, nextFreeIn } from './limits.mjs';

// The same extra Gemini models the chat registers, so the agent process can rotate onto them after a 429.
const GEMINI_EXTRA = [
  ['gemini-3-flash-preview', 'Gemini 3 Flash (Preview)'], ['gemini-3.1-flash-lite-preview', 'Gemini 3.1 Flash Lite (Preview)'],
  ['gemini-flash-lite-latest', 'Gemini Flash Lite (latest)'], ['gemini-flash-latest', 'Gemini Flash (latest)'],
];
registerRuntimeModels(GEMINI_EXTRA.filter(([id]) => !getModel(id)).map(([id, name]) => ({
  id, name, provider: 'gemini', contextWindow: 1_048_576, maxOutputTokens: 65_536,
  supportsThinking: true, supportsImages: true, supportsVideo: false, costTier: 'low', maxThinkingLevel: 'high',
  authStorageKeys: ['gemini-api'],
})));

// Gemini's free tier meters 250k input tokens per model per minute and resets each model bucket on a 60 s window.
const GEMINI_AGENT_BUDGET = 48_000;  // per-call history budget in tokens: keeps a long tool loop inside one bucket
const GEMINI_AGENT_RETRIES = 24;     // bounded model handoffs per prompt
const GEMINI_AGENT_WAIT = 90_000;    // longest hold when every Gemini bucket is cooling
const CONTINUE_AFTER_LIMIT = '(The previous model hit its rate limit mid-task. Continue from exactly where you left off: check what is already done and do not repeat completed work.)';

// stdout isn't the app's protocol here, but the sidecar only reads stderr from this process.
console.log = console.info = (...a) => console.error(...a);
const send = (m, done) => { try { if (process.connected) process.send(m, done); else done?.(); } catch { done?.(); } };
process.on('disconnect', () => process.exit(0));

let seq = 0;
const waiting = new Map();
// A question for the sidecar (a yes, credentials); null when the call is cut off.
function request(msg, signal) {
  return new Promise((resolve) => {
    const id = ++seq;
    waiting.set(id, resolve);
    send({ ...msg, id });
    signal?.addEventListener('abort', () => { if (waiting.delete(id)) { send({ t: 'ask_cancel', id }); resolve(null); } }, { once: true });
  });
}

let allow = true, agent = null, route = 'api', started = false;
const queued = [];
function steer(text) {
  const t = `(Message from the user while you work: ${text})`;
  // The API route takes it mid-run; Claude Code gets it as the next turn.
  if (route === 'api' && agent?.running) agent.steer({ role: 'user', content: t });
  else queued.push(t);
}

process.on('message', (m) => {
  if (m?.t === 'start' && !started) { started = true; run(m).catch((e) => end(false, String(e?.message ?? e).slice(0, 300))); }
  else if (m?.t === 'reply') { const r = waiting.get(m.id); waiting.delete(m.id); r?.(m.value ?? null); }
  else if (m?.t === 'steer' && typeof m.text === 'string') steer(m.text.slice(0, 4000));
  else if (m?.t === 'allow') allow = !!m.on;
});

function end(ok, error) {
  clearInterval(beat);
  send({ t: 'end', ok, ...(error ? { error } : {}) }, () => process.exit(0));
}
const beat = setInterval(() => send({ t: 'beat' }), 15_000);
send({ t: 'beat' });

// Old tool results shrink once the run outgrows its budget; the brief and the latest turns stay whole.
const sizeOf = (c) => (typeof c === 'string' ? c.length : Array.isArray(c) ? c.reduce((n, p) => n + (p?.type === 'image' ? 6000 : String(p?.text ?? p?.content ?? '').length + JSON.stringify(p?.args ?? '').length), 0) : 0);
const msgSize = (m) => (m.role === 'tool' ? m.content.reduce((n, r) => n + sizeOf(r.content), 0) : sizeOf(m.content));
function trimRun(msgs, budgetChars) {
  if (msgs.reduce((n, m) => n + msgSize(m), 0) <= budgetChars) return msgs;
  const keep = msgs.length - 12;
  const short = (c) => { const t = typeof c === 'string' ? c : (Array.isArray(c) ? c.map((p) => p?.text ?? '').join('') : ''); return t.length > 300 ? `${t.slice(0, 300)}\n…(trimmed to save space; read it again if you need it)` : t; };
  return msgs.map((m, i) => (m.role === 'tool' && i > 1 && i < keep ? { ...m, content: m.content.map((r) => ({ ...r, content: short(r.content) })) } : m));
}

// The chat's connection_tools and use_connection, run on the sidecar's live connections over IPC.
function connectionTools(a, ask) {
  if (!a.connections?.length) return [];
  const ipc = async (msg, signal) => {
    const r = await request({ t: 'mcp', ...msg }, signal);
    if (!r || r.error) throw new Error(r?.error ?? 'Nox didn\'t answer.');
    return r.value;
  };
  const trusted = new Set();
  const mcp = {
    tools: (server, query) => ipc({ op: 'tools', server, query }),
    tool: async (server, tool) => {
      const t = await ipc({ op: 'tool', server, tool });
      if (t?.trusted) trusted.add(server); else trusted.delete(server);
      return { annotations: t?.annotations ?? null, execute: (args, ctx) => ipc({ op: 'call', server, tool, args }, ctx?.signal) };
    },
  };
  return createMcpTools({ mcp, ask, isYes: (v) => v === 'yes', userName: a.userName || 'The user', checkCall: checkMcpCall, trusted: (s) => trusted.has(s) })
    .filter((t) => t.name === 'connection_tools' || t.name === 'use_connection');
}

async function run({ agent: a, model: md, content }) {
  allow = a.allow !== false;
  route = md.route === 'claude-code' ? 'claude-code' : 'api';
  let result = null;
  const ask = (opts, signal) => request({ t: 'ask', question: String(opts?.placeholder ?? '').slice(0, 300), ...(opts?.always ? { always: true } : {}) }, signal).then((yes) => (yes ? 'yes' : null));
  const { tools: all } = createTools({
    allowActions: () => allow, ui: () => {}, openUrl: () => {}, onCommitments: () => {}, showList: () => {}, fmtWhen: (ms) => new Date(ms).toLocaleString(),
    commitmentsText: () => '', userName: a.userName || 'The user', workdir: a.dir, own: a.dir, pointScale: () => pointScale(md.model ?? ''),
    ask,
    // web_search's side search runs on the same Anthropic sign-in as this agent; other providers use the keyless engines.
    sideSearch: async () => {
      if (md.provider !== 'anthropic') return null;
      if (route === 'claude-code') return { cc: md.cc, cwd: a.dir };
      const c = await request({ t: 'creds' });
      return c?.apiKey ? { apiKey: c.apiKey, baseUrl: md.baseUrl } : null;
    },
  });
  const tools = [
    ...toolsFor(a.type, all),
    ...connectionTools(a, ask),
    {
      name: 'plan', description: 'Say what you are doing now, in one short line (under 60 characters). It shows on your row in the corner of their screen. Call it at the start of each new stage.',
      parameters: z.object({ now: z.string().min(1).max(120) }),
      execute: async ({ now }) => { send({ t: 'plan', text: String(now).replace(/\s+/g, ' ').trim().slice(0, 60) }); return 'ok'; },
    },
    {
      name: 'finish', description: `Report the result, once, when the work is done (or can't be done). outcome: one plain sentence under 90 characters. report: what you found or did, plain text under 1,200 characters, answer first${a.returns === 'answer' ? ' (required: it is passed on to them)' : ' (optional)'}. place: the folder, file or http(s) web address you worked on, if any. files: what they should open, paths from your folder (files/…), each with a few words on what it is. needs_you: under 70 characters, only if they must do something. Then stop.`,
      parameters: z.object({ outcome: z.string(), report: z.string().optional(), place: z.string().optional(), files: z.array(z.object({ path: z.string(), what: z.string().optional() })).max(20).optional(), needs_you: z.string().optional() }),
      execute: async (args) => {
        const r = checkFinish(args, { dir: a.dir, deliverTo: a.deliverTo, returns: a.returns });
        if (r.error) throw new Error(r.error);
        result = r.result;
        send({ t: 'finish', result });
        return 'Saved: that is what they see. You are done; stop now and write nothing more.';
      },
    },
  ];
  leanTools(tools); // short schemas for the model (lean.mjs)
  if (md.modelInfo) registerRuntimeModels([md.modelInfo]);
  const ctl = new AbortController();
  // On Gemini keep the history lean (the free tier meters input tokens per model per minute): a long tool loop then
  // fits in the bucket instead of burning its whole minute on one oversized call.
  const budget = Math.min(md.budget ?? 100_000, md.provider === 'gemini' ? GEMINI_AGENT_BUDGET : Infinity) * 3.6;
  const system = agentSystem(a.type, { dir: a.dir, userName: a.userName, deliverTo: a.deliverTo, returns: a.returns, connections: a.connections ?? [] });
  const Fake = process.env.ROAMIES_FAKE_AGENT ? (await import(pathToFileURL(process.env.ROAMIES_FAKE_AGENT).href)).default : null;
  const limits = createLimits();
  let cur = { provider: md.provider, model: md.model, baseUrl: md.baseUrl };
  const build = (priorMessages = []) => {
    const common = {
      model: cur.model, system, tools, maxTurns: a.maxTurns ?? 80,
      thinking: md.thinking ?? undefined, signal: ctl.signal, priorMessages, transformContext: (msgs) => trimRun(msgs, budget),
    };
    if (Fake) return new Fake({ ...common, provider: cur.provider });
    if (route === 'claude-code') return new ClaudeCodeAgent({ ...common, executable: md.cc.executable, env: md.cc.env, cwd: a.dir });
    const sessionId = a.id ? `roamies-agent-${a.id}` : undefined;
    return new Agent({
      ...common, provider: cur.provider, maxTurnExtensions: 0, baseUrl: cur.baseUrl,
      transportSessionId: sessionId, promptCacheKey: sessionId,
      resolveCredentials: async () => {
        const c = await request({ t: 'creds', provider: cur.provider, model: cur.model });
        if (!c?.apiKey) throw new Error(c?.error || 'No sign-in for this model.');
        return { apiKey: c.apiKey, ...(c.accountId !== undefined ? { accountId: c.accountId } : {}) };
      },
    });
  };
  agent = build();

  let lastTick = 0, outOfTurns = false;
  const tick = () => { const n = Date.now(); if (n - lastTick > 5000) { lastTick = n; send({ t: 'tick' }); } };
  const consume = async (input) => {
    for await (const e of agentEvents(agent.prompt(input))) {
      if (e.type === 'text_delta' || e.type === 'thinking_delta' || e.type === 'toolcall_delta') tick();
      else if (e.type === 'tool_call_start') send({ t: 'tool', name: e.name });
      else if (e.type === 'tool_call_end') tick();
      else if (e.type === 'server_tool_call') send({ t: 'tool', name: 'web_search' });
      else if (e.type === 'turn_end') { const u = e.usage ?? {}; send({ t: 'turn', usage: { in: (u.inputTokens ?? 0) + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0), out: u.outputTokens ?? 0 } }); }
      else if (e.type === 'max_turns') outOfTurns = true;
      else if (e.type === 'error') throw e.error;
    }
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Gemini's free tier limits input tokens per model per minute, so a 429 on one model says nothing about the rest.
  // Mark that model's bucket, move to the next free Gemini model (the strongest coding models first), and carry the
  // conversation across. When every bucket is cooling and the soonest reset is short, hold and replay. Bounded.
  const rotate = async (err, prompt, msgCountBefore) => {
    if (cur.provider !== 'gemini' || route !== 'api') return null;
    const lim = limitFrom(err);
    if (!lim || lim.kind === 'auth' || lim.kind === 'credit' || lim.kind === 'down') return null;
    limits.mark(limitKey(cur.provider, cur.model, lim.kind), lim.until, lim.kind);
    const picks = geminiRotation(cur.model, getModelsForProvider('gemini').map((m) => m.id), GEMINI_AGENT_ORDER)
      .map((id) => ({ provider: 'gemini', model: id, spec: `gemini:${id}` }));
    let pick = firstFree(picks, limits).pick;
    if (!pick) {
      if (lim.kind !== 'limit' && lim.kind !== 'busy') return null;
      const waitMs = nextFreeIn(picks, limits);
      if (!Number.isFinite(waitMs) || waitMs > GEMINI_AGENT_WAIT) return null;
      await sleep(Math.max(waitMs, 1000) + 750);
      pick = firstFree(picks, limits).pick;
      if (!pick) return null;
    }
    // Carry the messages the failed loop already produced. If it produced nothing, drop the pending user prompt and
    // send it again as-is; if it made progress, keep every completed turn and nudge it to continue.
    let prior = [], prompt2 = prompt;
    if (typeof agent.getMessages === 'function') {
      prior = agent.getMessages().slice(1);
      if (prior.length && prior[prior.length - 1]?.role === 'user') prior = prior.slice(0, -1);
      if (agent.getMessages().length > msgCountBefore + 1) prompt2 = CONTINUE_AFTER_LIMIT;
    }
    const was = cur.model;
    cur = { ...cur, model: pick.model };
    send({ t: 'plan', text: 'Switched Gemini model, continuing' });
    console.error(`[agent] rate limit on ${was} (${lim.kind}); rotating to ${pick.model}`);
    agent = build(prior);
    return prompt2;
  };
  const once = async (input) => {
    let prompt = input;
    for (let tries = 0; ; tries++) {
      const before = typeof agent.getMessages === 'function' ? agent.getMessages().length : 0;
      try { await consume(prompt); return; }
      catch (err) {
        if (tries >= GEMINI_AGENT_RETRIES) throw err;
        const next = await rotate(err, prompt, before);
        if (next == null) throw err;
        prompt = next;
      }
    }
  };
  await once(content);
  // Claude Code has no mid-run steering: what was said meanwhile is the next turn.
  while (queued.length && !outOfTurns) await once(queued.splice(0).join('\n'));
  if (!result && !outOfTurns) await once('(You stopped without calling finish. Call finish now with what you made. If you couldn\'t make it, finish with an outcome that says so in plain words.)');
  if (result) return end(true);
  end(false, outOfTurns ? `Used all its ${a.maxTurns ?? 80} turns` : 'Ended without a result');
}
