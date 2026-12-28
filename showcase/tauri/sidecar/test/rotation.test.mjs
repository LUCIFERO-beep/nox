// Gemini per-model rate-limit rotation (limits.mjs + sidekick.mjs wiring). Run: npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GEMINI_AGENT_ORDER, GEMINI_MODEL_ORDER, createLimits, firstFree, geminiRotation, limitKey, nextFreeIn } from '../limits.mjs';

const now = 1_800_000_000_000, MIN = 60_000;
const pick = (model) => ({ provider: 'gemini', model, spec: `gemini:${model}`, slot: 'rotate' });

// Rotation order: preferred fast models first, current model excluded, unknown runnable ids appended once, and the
// paid-only / retired models (free-tier probe: 429 limit 0 or 404) never targeted.
assert.deepEqual(
  geminiRotation('gemini-3.1-flash-lite', ['gemini-3.1-flash-lite', 'gemini-4-neon', 'gemini-3.8-flash', 'gemini-custom', 'gemini-2.5-flash']),
  ['gemini-3.8-flash', 'gemini-custom'],
);
assert.ok(GEMINI_MODEL_ORDER.indexOf('gemini-3.5-flash-lite') < GEMINI_MODEL_ORDER.indexOf('gemini-3.6-flash'));
assert.deepEqual(geminiRotation('x', ['gemini-4-carbon', 'gemini-4-neon', 'gemini-3.1-pro-preview', 'gemini-2.5-pro']), []);
assert.deepEqual(geminiRotation('gemini-3.1-flash-lite', []), []);
assert.deepEqual(geminiRotation('gemini-3.1-flash-lite', null), []);
assert.deepEqual(geminiRotation('x', ['a', 'b', 'a', '']), ['a', 'b']);

// Where a failure is recorded: Gemini rate limits and missing models are per model, auth/credit/down are per provider.
assert.equal(limitKey('gemini', 'gemini-3.1-flash-lite', 'limit'), 'gemini:gemini-3.1-flash-lite');
assert.equal(limitKey('gemini', 'gemini-3.8-flash', 'busy'), 'gemini:gemini-3.8-flash');
assert.equal(limitKey('gemini', 'gemini-3.8-flash', 'missing'), 'gemini:gemini-3.8-flash');
assert.equal(limitKey('gemini', 'gemini-3.8-flash', 'auth'), 'gemini');
assert.equal(limitKey('gemini', 'gemini-3.8-flash', 'credit'), 'gemini');
assert.equal(limitKey('gemini', 'gemini-3.8-flash', 'down'), 'gemini');
assert.equal(limitKey('openai', 'gpt-6-luna', 'limit'), 'openai');
assert.equal(limitKey('anthropic', 'claude-opus-5-5', 'missing'), 'anthropic:claude-opus-5-5');

// A Gemini 429 on one model leaves the other Gemini models free; a missing model is skipped on its own.
{
  const lim = createLimits({ now: () => now });
  const def = pick('gemini-3.1-flash-lite'), alt = pick('gemini-3.8-flash');
  lim.mark(limitKey('gemini', 'gemini-3.1-flash-lite', 'limit'), now + 30_000, 'limit');
  assert.equal(firstFree([def, alt], lim).pick, alt, 'same provider, next model is free');
  assert.equal(lim.isLimited('gemini'), false, 'the provider is not taken out');
}

// Every Gemini bucket cooling: the hold is the soonest reset, short enough to wait out (per-minute window).
{
  const lim = createLimits({ now: () => now });
  const a = pick('gemini-3.1-flash-lite'), b = pick('gemini-3.8-flash');
  lim.mark(a.spec, now + 45_000, 'limit');
  lim.mark(b.spec, now + 25_000, 'limit');
  assert.equal(firstFree([a, b], lim).pick, null);
  assert.equal(nextFreeIn([a, b], lim, now), 25_000);
  assert.equal(nextFreeIn([a, b], lim, now + 20_000), 5_000);
  assert.equal(nextFreeIn([a, b], lim, now + 10_000), 15_000, 'soonest remaining of the still-limited picks');
  assert.equal(nextFreeIn([a, b], lim, now + 30_000), 0, 'a reset pick is free now');
  assert.equal(nextFreeIn([a, b], lim, now + 60_000), 0);
  lim.mark(b.spec, now + 24 * 3600_000, 'credit'); // not a short limit: no hold
  lim.mark(a.spec, now + 45_000, 'auth');
  assert.equal(nextFreeIn([a, b], lim, now), Infinity);
}

// Sidekick wiring: rotation appended to the chain, per-model marks, retries and the hold path.
{
  const side = readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(side, /from '\.\/limits\.mjs'/, 'imports limits');
  for (const name of ['geminiRotation', 'limitKey', 'nextFreeIn']) assert.match(side, new RegExp(`\\b${name}\\b`), `uses ${name}`);
  assert.match(side, /registerRuntimeModels\(GEMINI_EXTRA/, 'registers the extra Gemini models');
  assert.match(side, /geminiRotation\(current, runnable\('gemini'\)/, 'rotation uses the runnable Gemini models');
  assert.match(side, /armWaitRetry\(holdMs, text,/, 'holds and replays when every model is cooling');
  assert.match(side, /const GEMINI_RETRIES = \d+;/, 'bounded handoff count');
  assert.match(side, /const GEMINI_MAX_WAIT = \d[\d_]*;/, 'bounded hold');
  assert.match(side, /const GEMINI_BUDGET = \d[\d_]*;/, 'lean per-call history budget on Gemini');
}

// Agent-side rotation: agentrun.mjs rotates Gemini models on 429, carries the conversation, and caps its budget.
{
  const run = readFileSync(new URL('../agentrun.mjs', import.meta.url), 'utf8');
  for (const name of ['geminiRotation', 'limitKey', 'nextFreeIn', 'limitFrom', 'firstFree']) assert.match(run, new RegExp(`\\b${name}\\b`), `agentrun uses ${name}`);
  assert.match(run, /GEMINI_AGENT_ORDER/, 'agent rotation prefers the coding models');
  assert.match(run, /GEMINI_AGENT_BUDGET = \d[\d_]*/, 'lean per-call history budget on Gemini');
  assert.match(run, /GEMINI_AGENT_RETRIES = \d+/, 'bounded agent handoffs');
  assert.match(run, /GEMINI_AGENT_WAIT = \d[\d_]*/, 'bounded agent hold');
  assert.match(run, /registerRuntimeModels\(GEMINI_EXTRA/, 'agent process registers the extra Gemini models');
  assert.match(run, /t: 'creds', provider: cur\.provider, model: cur\.model/, 'credentials follow the rotated model');
  assert.match(run, /getMessages\(\)/, 'carries completed messages across a rotation');
}
// The agent order covers every free rotation model, strongest coding flash first, lite later.
assert.ok(GEMINI_AGENT_ORDER.indexOf('gemini-3-flash-preview') < GEMINI_AGENT_ORDER.indexOf('gemini-3.1-flash-lite'));
for (const id of GEMINI_MODEL_ORDER) assert.ok(GEMINI_AGENT_ORDER.includes(id), `GEMINI_AGENT_ORDER includes ${id}`);
assert.deepEqual(
  geminiRotation('gemini-3.1-flash-lite', ['gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-3-flash-preview'], GEMINI_AGENT_ORDER),
  ['gemini-3-flash-preview', 'gemini-3.8-flash'],
  'custom order is honored',
);
// Sidekick: agentModel prefers the free coding models and adds their rotation to the launch order.
{
  const side = readFileSync(new URL('../sidekick.mjs', import.meta.url), 'utf8');
  assert.match(side, /GEMINI_AGENT_ORDER\.find/, 'agentModel picks the coding model');
  assert.match(side, /geminiRotation\(want\.model, runnable\('gemini'\)\.map\(\(m\) => m\.id\), GEMINI_AGENT_ORDER\)/, 'launch order rotates from the picked agent model');
  assert.match(side, /web_audit/, 'coding prompt requires the web audit');
  assert.match(side, /placeholder image services|via\.placeholder\.com/, 'coding prompt bans placeholder image hosts');
}
// Agent prompt: real design standard, multi-file allowed, placeholder hosts banned, web_audit required.
{
  const { agentSystem } = await import('../agents.mjs');
  const s = agentSystem('maker', { dir: '/x', userName: 'Ken' });
  assert.match(s, /principal product designer/);
  assert.match(s, /multi-file when the project deserves it/);
  assert.match(s, /Never use placeholder image services/);
  assert.match(s, /via\.placeholder\.com/);
  assert.match(s, /web_audit/);
  assert.match(s, /lorem ipsum/i);
}

console.log('rotation ok');
