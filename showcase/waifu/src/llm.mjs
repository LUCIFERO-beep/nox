// Her brain: send the chat so far to an OpenAI-compatible endpoint, save the turn to chat_history.json.
import fs from 'node:fs';
import path from 'node:path';
import { needKey } from './config.mjs';

const messageText = (data) => {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) return content.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).join('').trim();
  return '';
};

export function createBrain(cfg, { env = process.env, fetchImpl = fetch, dir = process.cwd(), log = () => {} } = {}) {
  const historyPath = path.resolve(dir, cfg.history_file || 'chat_history.json');
  const limit = Math.max(2, Number(cfg.history_limit) || 40);

  function load() {
    try {
      const data = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
      if (!Array.isArray(data)) return [];
      return data.filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string');
    } catch { return []; }
  }

  function save(history) {
    const keep = history.slice(-limit);
    fs.mkdirSync(path.dirname(historyPath), { recursive: true });
    const tmp = `${historyPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(keep, null, 2), 'utf8');
    fs.renameSync(tmp, historyPath);
  }

  async function reply(text) {
    needKey(env, 'OPENAI_API_KEY', `the LLM, model ${cfg.model}`);
    const history = load();
    history.push({ role: 'user', content: text });
    const messages = [{ role: 'system', content: cfg.system_prompt }, ...history.slice(-limit)];
    const url = `${cfg.base_url}/chat/completions`;
    log(`[llm] ${cfg.model} via ${cfg.base_url} (${messages.length} messages)`);
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.OPENAI_API_KEY}` },
      body: JSON.stringify({ model: cfg.model, messages }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`LLM request failed: HTTP ${res.status} ${body.slice(0, 300)}`);
    }
    const answer = messageText(await res.json());
    if (!answer) throw new Error('LLM returned an empty reply.');
    history.push({ role: 'assistant', content: answer });
    save(history);
    return answer;
  }

  function reset() {
    try { fs.unlinkSync(historyPath); } catch { /* already empty */ }
  }

  return { reply, reset, load, historyPath };
}
