// Her ears: WAV in, text out.
//   asr: groq  -> Groq's hosted Whisper (OpenAI-compatible transcription endpoint)
//   asr: local -> Faster-Whisper on this PC, through transcribe.py (pip install faster-whisper)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { needKey } from './config.mjs';

export const GROQ_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';
export const GROQ_MODEL = 'whisper-large-v3-turbo';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, 'transcribe.py');

const run = (cmd, args, timeoutMs) => new Promise((resolve, reject) => {
  let child;
  try { child = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { return reject(new Error(`Could not start ${cmd}: ${e.message}`)); }
  let out = '', err = '';
  const timer = setTimeout(() => { child.kill(); reject(new Error('local transcription timed out')); }, timeoutMs);
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Could not start ${cmd}: ${e.message}`)); });
  child.on('close', (code) => {
    clearTimeout(timer);
    if (code !== 0) reject(new Error(`local transcription failed: ${err.trim().split('\n').pop() || `exit ${code}`}`));
    else resolve(out.trim());
  });
});

export function createAsr(cfg, { env = process.env, fetchImpl = fetch, python = env.WAIFU_PYTHON || 'python', log = () => {} } = {}) {
  const mode = cfg.asr || 'groq';

  async function groq(wav) {
    needKey(env, 'GROQ_API_KEY', 'asr: groq');
    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'you.wav');
    form.append('model', cfg.groq?.model || GROQ_MODEL);
    const res = await fetchImpl(GROQ_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`Groq transcription failed: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
    const data = await res.json();
    return String(data.text ?? '').trim();
  }

  async function local(wav) {
    const tmp = path.join(os.tmpdir(), `waifu-${process.pid}-${Date.now()}.wav`);
    fs.writeFileSync(tmp, wav);
    try {
      const model = cfg.local?.model || 'base.en';
      const device = cfg.local?.device || 'cpu';
      log(`[asr] local: Faster-Whisper ${model} on ${device}`);
      return (await run(python, [SCRIPT, tmp, model, device], 120_000)).trim();
    } finally {
      try { fs.unlinkSync(tmp); } catch { /* temp file already gone */ }
    }
  }

  return {
    mode,
    check() {
      if (mode === 'groq') needKey(env, 'GROQ_API_KEY', 'asr: groq');
      else if (mode === 'local') {
        const probe = spawnSync(python, ['-c', 'import faster_whisper'], { windowsHide: true });
        if (probe.error) throw new Error(`asr: local needs Python (${python}). Install it or switch asr to groq.`);
        if (probe.status !== 0) throw new Error(`asr: local needs faster-whisper. Run: ${python} -m pip install faster-whisper`);
      } else throw new Error(`Unknown asr "${mode}" (use groq or local).`);
    },
    async transcribe(wav) {
      if (!Buffer.isBuffer(wav) || wav.length < 44) throw new Error('No audio received.');
      return (mode === 'groq' ? await groq(wav) : await local(wav)).trim();
    },
  };
}
