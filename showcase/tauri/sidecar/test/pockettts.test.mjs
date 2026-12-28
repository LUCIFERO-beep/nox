import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  POCKET_RATE, POCKET_ID, POCKET_MESSAGES, POCKET_INSTALL, POCKET_VOICE_ID,
  WavPcm, PocketVoice, createPocketService, newVoiceId, pocketConfigYaml, pocketInstallCheck, plain, writePocketConfig,
  getPocketService, pocketStatus, setPocketService,
} from '../pockettts.mjs';
import { createSpeaker, PROVIDERS } from '../speaker.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pocket-test-'));
const mk = (name) => { const d = path.join(tmp, name); fs.mkdirSync(d, { recursive: true }); return d; };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// A file of a logical size without writing its bytes.
const sized = (file, size) => { fs.mkdirSync(path.dirname(file), { recursive: true }); const fd = fs.openSync(file, 'w'); fs.ftruncateSync(fd, size); fs.closeSync(fd); };
const makeInstall = (dir) => {
  sized(path.join(dir, POCKET_INSTALL.binary.file), 22_000_000);
  sized(path.join(dir, POCKET_INSTALL.weights.file), POCKET_INSTALL.weights.size);
  sized(path.join(dir, POCKET_INSTALL.tokenizer.file), POCKET_INSTALL.tokenizer.size);
  sized(path.join(dir, POCKET_INSTALL.voiceRef.file), 6_000_000);
  return dir;
};

// ---------- config + install ----------
{
  const dir = path.join(tmp, 'cfg');
  const yml = pocketConfigYaml(dir);
  assert.doesNotMatch(yml, /hf:\/\//, 'the local config never fetches from the network');
  assert.doesNotMatch(yml, /weights_path_without_voice_cloning/, 'only the clonable model is configured');
  assert.ok(yml.includes(`weights_path: "${path.join(dir, 'model.safetensors').replace(/\\/g, '/')}"`));
  assert.ok(yml.includes(`tokenizer_path: "${path.join(dir, 'tokenizer.json').replace(/\\/g, '/')}"`));
  const file = writePocketConfig(dir);
  assert.equal(fs.readFileSync(file, 'utf8'), yml);
  const again = writePocketConfig(dir);
  assert.equal(again, file);
}
{
  const empty = mk('empty');
  const r = pocketInstallCheck(empty);
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing.sort(), [POCKET_INSTALL.binary.file, POCKET_INSTALL.voiceRef.file, POCKET_INSTALL.weights.file, POCKET_INSTALL.tokenizer.file].sort());
  assert.match(r.message, /not installed/);
  const ok = makeInstall(mk('full'));
  const r2 = pocketInstallCheck(ok);
  assert.equal(r2.ok, true, JSON.stringify(r2));
  assert.equal(r2.message, null);
  // A wrong-sized tokenizer or model is not accepted.
  fs.truncateSync(path.join(ok, POCKET_INSTALL.tokenizer.file), POCKET_INSTALL.tokenizer.size - 1);
  fs.truncateSync(path.join(ok, POCKET_INSTALL.weights.file), POCKET_INSTALL.weights.size - 4);
  assert.deepEqual(pocketInstallCheck(ok).missing.sort(), [POCKET_INSTALL.weights.file, POCKET_INSTALL.tokenizer.file].sort());
}
{
  const id = newVoiceId('My Voice!', 'aizxxen');
  assert.match(id, POCKET_VOICE_ID);
  assert.ok(id.startsWith('aizxxen-my-voice-'));
  assert.notEqual(id, newVoiceId('My Voice!', 'aizxxen'));
  assert.equal(newVoiceId('***', 'look').startsWith('look-voice-'), true);
}

// ---------- WAV streaming parser ----------
const wav = (pcmBytes) => {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(0x77359400, 4); // placeholder size, as the server sends
  h.write('WAVE', 8, 'latin1'); h.write('fmt ', 12, 'latin1'); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36, 'latin1'); h.writeUInt32LE(0x77359400, 40);
  return Buffer.concat([h, pcmBytes]);
};
{
  const pcm = Buffer.from(Array.from({ length: 101 }, (_, i) => i & 0xff)); // odd byte length
  const all = wav(pcm);
  // One byte at a time: the header and odd PCM bytes must survive every split.
  const w = new WavPcm();
  const got = [];
  for (let i = 0; i < all.length; i++) { const out = w.push(all.subarray(i, i + 1)); if (out.length) got.push(out); }
  assert.equal(Buffer.concat(got).equals(pcm.subarray(0, 100)), true, 'whole samples come out; the dangling half-sample is held back');
  assert.equal(w.bad, false);
  // Extra chunks before data are skipped.
  const extra = Buffer.concat([all.subarray(0, 12), Buffer.from('LIST'), Buffer.from([4, 0, 0, 0]), Buffer.from('abcd'), all.subarray(12)]);
  const w2 = new WavPcm();
  assert.equal(w2.push(extra).equals(pcm.subarray(0, 100)), true);
  const w3 = new WavPcm();
  assert.equal(w3.push(Buffer.from('not a wav file at all')).length, 0);
  assert.equal(w3.bad, true);
  // plain(): voice cues from Fish are not read aloud by Pocket TTS.
  assert.equal(plain('[laughs] Well, hello there.  [warm] '), 'Well, hello there.');
}

// ---------- PocketVoice with a fake server ----------
const okService = (ensure = async () => 'http://127.0.0.1:9999') => ({ ensure });
const streamResponse = (buf, chunk = 7) => {
  const bytes = wav(buf);
  let i = 0;
  return { ok: true, status: 200, body: { getReader: () => ({ read: async () => (i >= bytes.length ? { done: true } : { done: false, value: bytes.subarray(i, i += chunk) }), cancel: async () => {} }) } };
};

{ // Single sentence: streamed PCM out at 24 kHz, then onEnd.
  const pcm = Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 7) & 0xff));
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return streamResponse(pcm, 11); };
  const got = [];
  let ended = 0, failed = 0;
  const v = new PocketVoice({ voice: 'C:/voices/x.safetensors', service: okService(), fetchImpl, onAudio: (p, rate) => got.push({ p: Buffer.from(p), rate }), onEnd: () => ended++, onError: () => failed++ });
  v.open(); v.say('[warm] Hello there.'); v.say('How are you?'); v.end();
  await tick(60);
  assert.equal(ended, 1); assert.equal(failed, 0);
  assert.ok(got.length > 2, 'PCM streams out in chunks as it arrives');
  assert.ok(got.every((g) => g.rate === POCKET_RATE && g.p.length % 2 === 0));
  assert.equal(Buffer.concat(got.map((g) => g.p)).equals(Buffer.concat([pcm, pcm])), true, 'both queued sentences arrive, one request each');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'http://127.0.0.1:9999/tts');
  assert.deepEqual(calls.map((c) => c.init.body), ['text=Hello+there.', 'text=How+are+you%3F']);
}
{ // Two sentences: one request per sentence, in order, second starts after the first ends.
  const order = [];
  const fetchImpl = async (url, init) => {
    const text = new URLSearchParams(init.body).get('text');
    order.push(text);
    await tick(5);
    return streamResponse(Buffer.alloc(text.length * 4, 1), 9);
  };
  let ended = 0, pieces = 0;
  const v = new PocketVoice({ service: okService(), fetchImpl, onAudio: () => pieces++, onEnd: () => ended++, onError: (e) => assert.fail(e.message) });
  v.say('One.'); v.say('Two.'); v.say('Three.'); v.end();
  await tick(120);
  assert.deepEqual(order, ['One.', 'Two.', 'Three.']);
  assert.equal(ended, 1); assert.ok(pieces >= 3);
}
{ // HTTP error → onError with reason 'error', heard false.
  let err = null;
  const fetchImpl = async () => ({ ok: false, status: 500, text: async () => 'boom' });
  const v = new PocketVoice({ service: okService(), fetchImpl, onAudio() {}, onEnd() {}, onError: (e) => { err = e; } });
  v.say('Hi.'); v.end();
  await tick(30);
  assert.equal(err.reason, 'error'); assert.equal(err.heard, false); assert.match(err.message, /HTTP 500\): boom/);
}
{ // No audio before a connection failure → reason offline, never onEnd.
  let err = null, ended = 0;
  const fetchImpl = async () => { throw new TypeError('fetch failed'); };
  const v = new PocketVoice({ service: okService(), fetchImpl, onAudio() {}, onEnd: () => ended++, onError: (e) => { err = e; } });
  v.say('Hi.'); v.end();
  await tick(30);
  assert.equal(err.reason, 'offline'); assert.equal(ended, 0);
  assert.equal(err.message, POCKET_MESSAGES.offline);
}
{ // ensure() failure (not installed) → reason missing, with the install message.
  let err = null;
  const v = new PocketVoice({ service: okService(async () => { throw Object.assign(new Error('missing files'), { reason: 'missing' }); }), fetchImpl: async () => { throw new Error('should not be called'); }, onError: (e) => { err = e; } });
  v.say('Hi.'); v.end();
  await tick(20);
  assert.equal(err.reason, 'missing'); assert.match(err.message, /missing files/);
}
{ // Timeout while waiting for the first byte → reason timeout.
  let err = null;
  const fetchImpl = (url, init) => new Promise((_, reject) => { init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))); });
  const v = new PocketVoice({ service: okService(), fetchImpl, firstTimeout: 25, onError: (e) => { err = e; } });
  v.say('Hi.'); v.end();
  await tick(80);
  assert.equal(err?.reason, 'timeout');
}
{ // abort() is silent; end() with nothing said ends at once.
  let ended = 0, errs = 0, audios = 0;
  const fetchImpl = (url, init) => new Promise((_, reject) => { init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))); });
  const v = new PocketVoice({ service: okService(), fetchImpl, onAudio: () => audios++, onEnd: () => ended++, onError: () => errs++ });
  v.say('Hi.'); v.end();
  await tick(10); v.abort();
  await tick(30);
  assert.equal(audios + ended + errs, 0, 'abort is silent');
  const v2 = new PocketVoice({ service: okService(), fetchImpl, onAudio: () => audios++, onEnd: () => ended++, onError: () => errs++ });
  v2.open(); v2.end();
  await tick(10);
  assert.equal(ended, 1);
}

// ---------- PocketService: clone + server lifecycle with a fake process ----------
class FakeChild extends EventEmitter {
  constructor() { super(); this.stdout = new EventEmitter(); this.stderr = new EventEmitter(); this.exitCode = null; this.signalCode = null; this.killed = false; }
  kill() { this.killed = true; setImmediate(() => { this.signalCode = 'SIGTERM'; this.emit('exit', null, 'SIGTERM'); }); }
}
const fakeSpawn = (mode, calls) => (exe, args) => {
  calls.push({ exe, args });
  const c = new FakeChild();
  if (args[0] === 'export-voice') {
    const [, , out, tmpOut] = [null, ...args];
    setImmediate(() => {
      if (mode === 'cloneOk') fs.writeFileSync(tmpOut, Buffer.alloc(600_000, 9));
      c.stderr.emit('data', Buffer.from(mode === 'cloneOk' ? 'INFO: ok\n' : 'ERROR: bad audio format\n'));
      c.emit('close', mode === 'cloneOk' ? 0 : 1);
    });
  }
  return c;
};

{ // status before anything is installed; ensure refuses with a clear reason.
  const dir = mk('svc-missing');
  const svc = createPocketService({ dir, voicesDir: mk('v0'), spawnImpl: fakeSpawn('cloneOk', []), fetchImpl: async () => ({ ok: true }) });
  assert.equal(svc.status().ok, false);
  await assert.rejects(() => svc.ensure(), (e) => e.reason === 'missing' && /not installed/.test(e.message));
  assert.equal(svc.running, false);
  await assert.rejects(() => svc.clone({ title: 'x', audio: path.join(tmp, 'nope.wav') }), (e) => e.reason === 'missing');
}
{ // clone: writes the embedding into voicesDir, and rejects missing/tiny recordings.
  const dir = makeInstall(mk('svc-clone'));
  const voicesDir = mk('v1');
  const calls = [];
  const svc = createPocketService({ dir, voicesDir, spawnImpl: fakeSpawn('cloneOk', calls), fetchImpl: async () => ({ ok: true }), readyTimeout: 2000 });
  const src = path.join(tmp, 'me.wav');
  fs.writeFileSync(src, Buffer.alloc(10_000, 3));
  const r = await svc.clone({ title: 'My voice', audio: src, look: 'aizxxen' });
  assert.match(r.id, POCKET_VOICE_ID); assert.ok(r.id.startsWith('aizxxen-my-voice-'));
  assert.equal(r.name, 'My voice'); assert.equal(r.bytes, 600_000);
  assert.equal(path.dirname(r.file), path.resolve(voicesDir));
  assert.equal(fs.statSync(r.file).size, 600_000);
  assert.equal(fs.existsSync(`${r.file}.part`), false);
  const call = calls.find((c) => c.args[0] === 'export-voice');
  assert.ok(call);
  assert.equal(call.exe, path.join(dir, POCKET_INSTALL.binary.file));
  assert.equal(call.args[1], path.resolve(src));
  assert.equal(call.args[3], '--config');
  assert.equal(call.args[4], path.join(dir, 'config.yaml'));
  assert.ok(fs.existsSync(path.join(dir, 'config.yaml')));
  assert.equal(svc.voicePathFor(r), r.file);
  assert.equal(svc.voicePathFor(null), svc.defaultVoice());
  assert.throws(() => svc.voiceFile('../escape'), (e) => e.reason === 'voice');
  // Missing audio path.
  await assert.rejects(() => svc.clone({ title: 'x', audio: path.join(tmp, 'nope.wav') }), (e) => e.reason === 'clone' && /not found/i.test(e.message));
  // Recording too small to be speech.
  const tiny = path.join(tmp, 'tiny.wav'); fs.writeFileSync(tiny, Buffer.alloc(400));
  await assert.rejects(() => svc.clone({ title: 'x', audio: tiny }), (e) => e.reason === 'clone' && /too small/i.test(e.message));
  // Failure from export-voice: reason clone, no leftover .part, no voice file.
  const bad = createPocketService({ dir, voicesDir, spawnImpl: fakeSpawn('cloneFail', []), fetchImpl: async () => ({ ok: true }) });
  await assert.rejects(() => bad.clone({ title: 'x', audio: src }), (e) => e.reason === 'clone' && /bad audio format/.test(e.message));
  assert.equal(fs.readdirSync(voicesDir).filter((f) => f.includes('x-')).length, 0);
  // forget removes only inside voicesDir.
  await svc.forget(r);
  assert.equal(fs.existsSync(r.file), false);
  await svc.forget('../outside'); // never throws, never deletes outside
}
{ // ensure() starts the server once, reuses it, and restarts when the voice changes.
  const dir = makeInstall(mk('svc-run'));
  const voicesDir = mk('v2');
  const calls = [];
  const logs = [];
  let healthy = true;
  const svc = createPocketService({
    dir, voicesDir, spawnImpl: fakeSpawn('cloneOk', calls), log: (k, d) => logs.push([k, d]), readyTimeout: 3000,
    fetchImpl: async (url, init) => { assert.match(url, /\/health$/); return { ok: healthy, signal: init.signal }; },
  });
  const src = path.join(tmp, 'v.wav'); fs.writeFileSync(src, Buffer.alloc(8000, 1));
  const clone = await svc.clone({ title: 'V', audio: src });
  const a = await svc.ensure();
  assert.equal(a, svc.base);
  assert.equal(svc.running, true);
  const [exe, args] = [calls.at(-1).exe, calls.at(-1).args];
  assert.equal(exe, path.join(dir, 'pocket-tts.exe'));
  assert.deepEqual(args.slice(0, 2), ['serve', '--config']);
  assert.equal(args[2], path.join(dir, 'config.yaml'));
  assert.deepEqual(args.slice(3, 5), ['--default-voice', svc.defaultVoice()]);
  assert.ok(args.includes('--host') && args.includes('127.0.0.1') && args.includes('--port'));
  const started = calls.length;
  const b = await svc.ensure(svc.defaultVoice());
  assert.equal(b, a, 'same voice reuses the running server');
  assert.equal(calls.length, started);
  const c = await svc.ensure(clone.file);
  assert.notEqual(c, a, 'a different voice restarts the server on it');
  assert.equal(calls.length, started + 1);
  assert.equal(path.basename(svc.voice), path.basename(clone.file));
  assert.equal(svc.status().running, true);
  assert.equal(svc.status().ok, true);
  assert.deepEqual(logs.filter(([k]) => k === 'pockettts_started').length, 2);
  await svc.ensure(path.join(voicesDir, 'missing.safetensors')).then(() => assert.fail('should reject'), (e) => assert.equal(e.reason, 'voice'));
  await svc.stop();
  assert.equal(svc.running, false);
  assert.equal(svc.base, null);
}
{ // A server that exits while loading → offline with the engine's last line.
  const dir = makeInstall(mk('svc-dead'));
  const spawnImpl = (exe, args) => {
    const c = new FakeChild();
    setImmediate(() => { c.stderr.emit('data', Buffer.from('ERROR: weights corrupt\n')); c.exitCode = 1; c.emit('exit', 1, null); });
    return c;
  };
  const svc = createPocketService({ dir, voicesDir: mk('v3'), spawnImpl, fetchImpl: async () => { throw new Error('refused'); }, readyTimeout: 1500 });
  await assert.rejects(() => svc.ensure(), (e) => e.reason === 'offline' && /weights corrupt/.test(e.message));
  assert.equal(svc.running, false);
}
{ // Module-level instance: the speaker's PocketVoice and the sidekick share one service.
  const svc = createPocketService({ dir: mk('svc-shared'), voicesDir: mk('v4'), spawnImpl: fakeSpawn('cloneOk', []), fetchImpl: async () => ({ ok: true }) });
  setPocketService(svc);
  assert.equal(getPocketService(), svc);
  assert.equal(pocketStatus().ok, false);
  setPocketService(null);
}

// ---------- speaker with Pocket TTS (local, no key, no Fish fallback) ----------
{
  const made = [];
  class FakePocket {
    constructor(o) { Object.assign(this, o); this.said = []; this.ended = false; this.aborted = false; this.state = 'new'; made.push(this); }
    open() { this.state = 'open'; return this; }
    say(s) { this.said.push(s); }
    end() { this.ended = true; if (this._audio) for (const c of this._audio) this.onAudio(c, POCKET_RATE); this.onEnd?.(); }
    abort() { this.aborted = true; this.state = 'done'; }
  }
  const out = [], problems = [], logs = [];
  const sp = createSpeaker({
    emit: (m) => out.push(m), onProblem: (p) => problems.push(p), log: (k, d) => logs.push([k, d]),
    providers: { pockettts: { ...PROVIDERS.pockettts, Voice: FakePocket, status: async () => ({ ok: true, installed: true, running: true }) } },
  });
  assert.equal(sp.start(), null, 'no Fish key: Fish does not speak');
  sp.setProvider('pockettts');
  assert.equal(sp.provider, 'pockettts');
  assert.equal(sp.on, true, 'local provider is on with no key');
  sp.setLocalVoice('C:/voices/hana.safetensors');
  assert.equal(sp.localVoice, 'C:/voices/hana.safetensors');
  assert.deepEqual(sp.localOpts(), { early: true, cap: 0 }, 'Pocket TTS speaks the whole reply, with a short first chunk');
  const st = await sp.checkLocal();
  assert.equal(st.ok, true);
  const check = logs.find(([k]) => k === 'pockettts_status');
  assert.ok(check && check[1].ok === true);
  assert.equal(sp.local.ok, true);
  made.length = 0;
  const r = sp.start();
  assert.ok(r);
  assert.equal(made.length, 1);
  assert.equal(made[0].voice, 'C:/voices/hana.safetensors');
  assert.equal(r.beat(), false, 'no Fish beats in a local provider');
  r.say('Hello [laughs] there.');
  r.say('Second one.');
  r.end();
  assert.deepEqual(made[0].said, ['Hello [laughs] there.', 'Second one.']);
  assert.equal(made[0].ended, true);
  const end = out.find((m) => m.kind === 'speech' && m.end);
  assert.ok(end);
  const start = logs.find(([k]) => k === 'speech_start');
  assert.equal(start[1].provider, 'pockettts');
  assert.equal(start[1].voice, 'C:/voices/hana.safetensors');
  // A failure before any audio reports the local problem and stays text: no Fish key is consulted, nothing is retried.
  problems.length = 0; out.length = 0;
  const r2 = sp.start();
  made.at(-1).onError(Object.assign(new Error('The local Pocket TTS voice model is not installed yet.'), { reason: 'missing', heard: false }));
  assert.equal(problems.length, 1);
  assert.equal(problems[0].provider, 'pockettts');
  assert.match(problems[0].message, /not installed/);
  assert.equal(sp.local.ok, false);
  assert.deepEqual(sp.localOpts(), { early: true, cap: 0 });
  // Switching to Fish (with no key) turns the local provider off cleanly: no voice without a key.
  sp.setProvider('fish');
  assert.equal(sp.provider, 'fish');
  assert.equal(sp.on, false);
  assert.equal(sp.start(), null);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log('pockettts tests: passed');
