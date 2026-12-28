// Her voice: text in, WAV bytes out.
//   tts: fish   -> Fish Audio online (same voice as Roamies' Hana look)
//   tts: sovits -> GPT-SoVITS API on this PC (python api_v2.py -a 127.0.0.1 -p 9880)
import fs from 'node:fs';
import path from 'node:path';
import { needKey } from './config.mjs';

export const FISH_TTS_URL = 'https://api.fish.audio/v1/tts';

// Rewrites the RIFF/data sizes in a WAV so browsers trust it. Fish Audio's header claims a bogus
// length, which makes <audio> never fire "ended" and stalls the push-to-talk loop.
export function fixWav(input) {
  const buf = Buffer.from(input);
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Voice reply was not a WAV file.');
  }
  let offset = 12;
  let dataOffset = -1;
  let dataSize = 0;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const declared = buf.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'data') {
      // Fish declares a huge size; the data chunk runs to the end of the response.
      dataOffset = start;
      dataSize = buf.length - start;
      break;
    }
    if (declared <= 0 || start + declared > buf.length) break;
    offset = start + declared + (declared % 2);
  }
  if (dataOffset < 0 || dataSize <= 0) throw new Error('Voice reply had no audio data.');
  const out = Buffer.from(buf.subarray(0, dataOffset + dataSize));
  out.writeUInt32LE(out.length - 8, 4);
  // data chunk header sits at dataOffset - 8
  out.writeUInt32LE(dataSize, dataOffset - 4);
  return out;
}

export function sovitsBody(cfg, text, dir) {
  const s = cfg.sovits || {};
  if (!s.url) throw new Error('sovits.url is missing in character_config.yaml.');
  if (!s.ref_audio_path) throw new Error('sovits.ref_audio_path is missing in character_config.yaml.');
  const ref = path.resolve(dir, s.ref_audio_path);
  if (!fs.existsSync(ref)) throw new Error(`Voice sample not found: ${ref}`);
  return {
    url: s.url,
    ref,
    body: {
      text,
      text_lang: s.text_lang || 'en',
      ref_audio_path: ref, // GPT-SoVITS reads this from its own machine
      prompt_text: s.prompt_text || '',
      prompt_lang: s.prompt_lang || 'en',
    },
  };
}

export function fishRequest(cfg, text, env) {
  needKey(env, 'FISH_API_KEY', 'tts: fish');
  const f = cfg.fish || {};
  const body = { text, format: 'wav' };
  if (f.voice_id) body.reference_id = f.voice_id;
  return {
    url: FISH_TTS_URL,
    headers: {
      Authorization: `Bearer ${env.FISH_API_KEY}`,
      'Content-Type': 'application/json',
      ...(f.model ? { model: f.model } : {}),
    },
    body,
  };
}

export function createTts(cfg, { env = process.env, fetchImpl = fetch, dir = process.cwd(), log = () => {} } = {}) {
  const mode = cfg.tts || 'fish';

  function check() {
    if (mode === 'fish') { fishRequest(cfg, 'test', env); return; }
    if (mode === 'sovits') {
      const { url, ref } = sovitsBody(cfg, 'test', dir);
      log(`[tts] GPT-SoVITS at ${url} using ${path.basename(ref)}`);
      return;
    }
    throw new Error(`Unknown tts "${mode}" (use fish or sovits).`);
  }

  async function speak(text) {
    let req;
    if (mode === 'fish') {
      const r = fishRequest(cfg, text, env);
      req = { url: r.url, headers: r.headers, body: JSON.stringify(r.body) };
    } else if (mode === 'sovits') {
      const r = sovitsBody(cfg, text, dir);
      req = { url: r.url, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r.body) };
    } else throw new Error(`Unknown tts "${mode}".`);
    log(`[tts] ${mode}: ${text.length} chars`);
    const res = await fetchImpl(req.url, {
      method: 'POST', headers: req.headers, body: req.body, signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`${mode === 'fish' ? 'Fish Audio' : 'GPT-SoVITS'} voice failed: HTTP ${res.status} ${body.slice(0, 300)}`);
    }
    return fixWav(Buffer.from(await res.arrayBuffer()));
  }

  return { mode, check, speak };
}
