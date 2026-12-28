// Waifu smoke tests: no network, no keys, no browser. Run: node showcase/waifu/test/run.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, loadEnv, parseYaml } from '../src/config.mjs';
import { createAsr, GROQ_URL } from '../src/asr.mjs';
import { createBrain } from '../src/llm.mjs';
import { createTts, fishRequest, fixWav, sovitsBody, FISH_TTS_URL } from '../src/tts.mjs';
import { startViewer } from '../src/viewer.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'waifu-test-'));
let passed = 0;
const test = async (name, fn) => {
  try { await fn(); passed++; console.log(`ok ${passed} - ${name}`); }
  catch (e) { console.error(`FAIL - ${name}\n`, e); process.exitCode = 1; }
};

// A minimal valid WAV with a deliberately broken header (the Fish Audio case).
const makeWav = (samples = 1600, rate = 16000, broken = false) => {
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(broken ? 0 : 36 + samples * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(broken ? 0x7fffffff : samples * 2, 40);
  return buf;
};

await test('YAML parser handles maps, block scalar and comments', () => {
  const cfg = parseYaml(`
name: Hana   # the waifu
model: gpt-4.1-mini
system_prompt: |
  You are Hana.
  Be kind.
fish:
  voice_id: abc123
  model: s2.1-pro
flag: true
count: 7
quoted: "a # not a comment"
`);
  assert.equal(cfg.name, 'Hana');
  assert.equal(cfg.system_prompt, 'You are Hana.\nBe kind.');
  assert.equal(cfg.fish.voice_id, 'abc123');
  assert.equal(cfg.fish.model, 's2.1-pro');
  assert.equal(cfg.flag, true);
  assert.equal(cfg.count, 7);
  assert.equal(cfg.quoted, 'a # not a comment');
});

await test('real character_config.yaml loads with Roamies Hana assets', () => {
  const cfg = loadConfig(ROOT);
  assert.equal(cfg.name, 'Hana');
  assert.equal(cfg.model, 'gpt-4.1-mini');
  assert.equal(cfg.asr, 'groq');
  assert.equal(cfg.tts, 'fish');
  assert.equal(cfg.fish.voice_id, 'cbc3add1f54546e6a4a1964bacb8b122');
  assert.match(cfg.system_prompt, /Hana/);
  assert.match(cfg.system_prompt, /\n/);
  assert.ok(fs.existsSync(path.resolve(ROOT, cfg.vrm_model)), 'VRM model must exist');
});

await test('.env loader fills missing keys only', () => {
  const envFile = path.join(tmp, 'test.env');
  fs.writeFileSync(envFile, 'WAIFU_A=fromfile\nWAIFU_B="quoted value"\n# comment\n');
  const env = loadEnv([envFile], { WAIFU_A: 'fromenv' });
  assert.equal(env.WAIFU_A, 'fromenv');
  assert.equal(env.WAIFU_B, 'quoted value');
});

await test('fixWav repairs bogus RIFF/data sizes', () => {
  const broken = makeWav(800, 16000, true);
  const fixed = fixWav(broken);
  assert.equal(fixed.length, broken.length);
  assert.equal(fixed.readUInt32LE(4), fixed.length - 8);
  assert.equal(fixed.readUInt32LE(40), 800 * 2);
  assert.throws(() => fixWav(Buffer.from('not a wav file at all')), /WAV/);
});

await test('TTS request builders match Riko wire format', () => {
  const dir = path.join(tmp, 'tts'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'ref.wav'), makeWav());
  const cfg = loadConfig(ROOT);
  cfg.sovits.ref_audio_path = 'ref.wav';
  const s = sovitsBody(cfg, 'hello', dir);
  assert.equal(s.url, 'http://127.0.0.1:9880/tts');
  assert.equal(s.body.text, 'hello');
  assert.equal(s.body.ref_audio_path, path.join(dir, 'ref.wav'));
  assert.equal(s.body.prompt_lang, 'en');
  const f = fishRequest(cfg, 'hello', { FISH_API_KEY: 'k' });
  assert.equal(f.url, FISH_TTS_URL);
  assert.equal(f.headers.Authorization, 'Bearer k');
  assert.equal(f.headers.model, 's2.1-pro');
  assert.deepEqual(f.body, { text: 'hello', format: 'wav', reference_id: cfg.fish.voice_id });
  assert.throws(() => fishRequest(cfg, 'hello', {}), /FISH_API_KEY/);
});

await test('TTS speak fetches and returns a repaired WAV', async () => {
  const calls = [];
  const cfg = loadConfig(ROOT);
  const tts = createTts(cfg, {
    env: { FISH_API_KEY: 'k' }, dir: ROOT,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return new Response(makeWav(400, 16000, true), { status: 200 }); },
  });
  const wav = await tts.speak('Hi there');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(wav.readUInt32LE(4), wav.length - 8);
  assert.equal(wav.readUInt32LE(40), 800);
});

await test('brain sends system + history, persists and trims', async () => {
  const dir = path.join(tmp, 'brain'); fs.mkdirSync(dir, { recursive: true });
  let seen = null;
  const cfg = loadConfig(ROOT); cfg.history_limit = 4;
  const brain = createBrain(cfg, {
    env: { OPENAI_API_KEY: 'k' }, dir,
    fetchImpl: async (url, init) => {
      seen = { url, init, body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Hey you!' } }] }), { status: 200 });
    },
  });
  for (let i = 0; i < 3; i++) assert.equal(await brain.reply(`msg ${i}`), 'Hey you!');
  assert.equal(seen.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(seen.body.messages[0].role, 'system');
  assert.ok(seen.body.messages.length <= 1 + 4);
  const stored = JSON.parse(fs.readFileSync(path.join(dir, 'chat_history.json'), 'utf8'));
  assert.equal(stored.length, 4);
  assert.equal(stored.at(-1).content, 'Hey you!');
  assert.equal(stored[0].role, 'user');
  brain.reset();
  assert.equal(fs.existsSync(path.join(dir, 'chat_history.json')), false);
});

await test('brain surfaces API errors without crashing', async () => {
  const dir = path.join(tmp, 'brain-err'); fs.mkdirSync(dir, { recursive: true });
  const brain = createBrain(loadConfig(ROOT), {
    env: { OPENAI_API_KEY: 'k' }, dir,
    fetchImpl: async () => new Response('bad key', { status: 401 }),
  });
  await assert.rejects(() => brain.reply('hi'), /HTTP 401/);
  assert.equal(fs.existsSync(path.join(dir, 'chat_history.json')), false);
});

await test('Groq ASR posts multipart and returns text', async () => {
  let seen = null;
  const asr = createAsr({ asr: 'groq' }, {
    env: { GROQ_API_KEY: 'gk' },
    fetchImpl: async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ text: ' hello there ' }), { status: 200 }); },
  });
  asr.check();
  const text = await asr.transcribe(makeWav());
  assert.equal(text, 'hello there');
  assert.equal(seen.url, GROQ_URL);
  assert.equal(seen.init.headers.Authorization, 'Bearer gk');
  assert.ok(seen.init.body instanceof FormData);
  assert.equal(seen.init.body.get('model'), 'whisper-large-v3-turbo');
});

await test('viewer runs the whole push-to-talk loop', async () => {
  const dir = path.join(tmp, 'viewer'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'avatar.vrm'), 'glTF-fake');
  const cfg = loadConfig(ROOT);
  cfg.vrm_model = 'avatar.vrm';
  const replied = [];
  let reset = 0;
  const viewer = await startViewer({
    cfg, dir, port: 0,
    transcribe: async () => 'hello hana',
    brain: { reply: async (t) => { replied.push(t); return `reply to ${t}`; }, reset: () => { reset++; } },
    tts: { speak: async () => makeWav(320, 16000) },
  });
  try {
    const base = viewer.url;
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /Hold to talk/);
    assert.equal(await (await fetch(`${base}/avatar.vrm`)).text(), 'glTF-fake');

    const said = await (await fetch(`${base}/say`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hi' }) })).json();
    assert.equal(said.heard, 'hi');
    assert.equal(said.reply, 'reply to hi');

    const next = await (await fetch(`${base}/next`)).json();
    assert.match(next.audio, /^\/audio\/voice\.wav\?v=/);
    assert.equal(next.reply, 'reply to hi');
    assert.equal((await (await fetch(`${base}/next`)).json()).audio, null); // handed out once
    const clip = await fetch(`${base}${next.audio}`);
    assert.equal(clip.headers.get('content-type'), 'audio/wav');
    assert.equal((await clip.arrayBuffer()).byteLength, 44 + 320 * 2);
    assert.deepEqual(await (await fetch(`${base}/done`, { method: 'POST' })).json(), { ok: true });

    const heard = await (await fetch(`${base}/listen`, { method: 'POST', body: makeWav() })).json();
    assert.equal(heard.ok, true);
    assert.equal(heard.heard, 'hello hana');
    assert.equal(heard.reply, 'reply to hello hana');
    assert.deepEqual(replied, ['hi', 'hello hana']);

    // Busy lock: a second turn is refused until /done.
    const busyRes = await fetch(`${base}/say`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'again' }) });
    assert.equal(busyRes.status, 409);
    await fetch(`${base}/done`, { method: 'POST' });

    await fetch(`${base}/reset`, { method: 'POST' });
    assert.equal(reset, 1);
    const status = await (await fetch(`${base}/status`)).json();
    assert.equal(status.name, 'Hana');
    assert.equal((await fetch(`${base}/nope`)).status, 404);
    assert.equal((await fetch(`${base}/say`, { method: 'POST', body: '{}' })).status, 400);
  } finally {
    await viewer.close();
    try { fs.rmSync(path.join(ROOT, 'client', 'audio'), { recursive: true, force: true }); } catch { /* nothing to clean */ }
  }
});

try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* temp dir cleanup */ }
if (process.exitCode) console.error('\nwaifu tests failed');
else console.log(`\nall ${passed} waifu tests passed`);
