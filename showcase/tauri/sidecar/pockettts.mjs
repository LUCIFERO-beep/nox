// Spoken replies and voice cloning with Kyutai Pocket TTS, running on this computer (no cloud service, no API key).
// The official standalone binary (MIT, github.com/kyutai-labs/pocket-tts v4.0.1) is started as a local server on a
// loopback port; its model config points only at local files under models/pocket-tts. A cloned voice is a .safetensors
// speaker embedding made by `export-voice` from the user's own (or clearly permitted) recording and kept in
// ~/Roamies/Data/voices: nothing about the recording leaves the computer.
// - PocketVoice has the same shape as FishVoice/StudioVoice for speaker.mjs: one /tts request per sentence, streamed
//   back as WAV over HTTP and handed out as raw 16-bit mono PCM at 24 kHz.
// - PocketService owns the server process: it starts it with the voice embedding wanted, restarts it when the default
//   voice changes, and stops it after a few idle minutes.
import { spawn as nodeSpawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { dataPaths } from './datadir.mjs';

export const POCKET_RATE = 24000;
export const POCKET_ID = 'pockettts';
export const POCKET_VERSION = 'v4.0.1';
// What the installer fetches and verifies. The official model repository is gated on Hugging Face; these are
// public byte-identical copies with the pinned SHA-256 sums (model: the 2026-04 full English weights that include the
// speaker encoder voice cloning needs, tokenizer from Kyutai's public tokenizer folder, binary from the release zip).
export const POCKET_INSTALL = {
  binary: {
    file: 'pocket-tts.exe', size: 22080000,
    zip: 'https://github.com/kyutai-labs/pocket-tts/releases/download/v4.0.1/pocket-tts-3.3.0-x86_64-pc-windows-msvc.zip',
    zipSha256: '98753041f2e65744b989776f87bccb93f1f574a08afe1890c5427ec94cd6309c',
    entry: 'pocket-tts-3.3.0-x86_64-pc-windows-msvc/pocket-tts.exe',
    license: 'LICENSE',
  },
  weights: {
    file: 'model.safetensors', size: 219029196, sha256: '473f47d99560bd50eb8b4509d3cacfe7f316ab20bdca86505403a2e6a936a6e9',
    url: 'https://huggingface.co/lunahr/pocket-tts-ungated/resolve/main/languages/english_2026-04/model.safetensors',
  },
  tokenizer: {
    file: 'tokenizer.json', size: 245020, sha256: 'f498428e1eafee50492f7be13dc9bfafcfc12e508cd0eb1b01c92ecd5d8c6687',
    url: 'https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/00eac05ed3d16bdc3f6b5d598874019c34a89214/languages/english/tokenizer.json',
  },
  // The built-in default voice: Kyutai's public alba sample (CC-BY-4.0 voices), exported once with export-voice.
  voiceRef: {
    url: 'https://huggingface.co/kyutai/tts-voices/resolve/main/alba-mackenna/casual.wav',
    wav: 'alba.wav', wavSha256: '46264e83cb99115c3d210260e029117566d9c64f20266d10daa78107759ede3e', file: 'default.safetensors',
  },
};

export const POCKET_MESSAGES = {
  missing: 'The local Pocket TTS voice model is not installed yet.',
  offline: 'The local Pocket TTS voice service is not running.',
  voice: 'That cloned voice file is missing. Clone it again.',
  timeout: 'The local voice took too long to answer.',
  closed: 'The local voice service closed the connection.',
  error: 'The local voice ran into a problem',
  clone: "The local voice model couldn't clone that recording",
};

const pocketError = (reason, message) => Object.assign(new Error(message), { reason, heard: false });

/** Where the Pocket TTS runtime and model files live: models/pocket-tts under the Nox app data. */
export function pocketModelsDir(env = process.env) {
  const root = env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Roamies') : dataPaths().dir;
  return path.join(root, 'models', 'pocket-tts');
}

/** A look's saved cloned voice id: plain letters, digits, dashes and underscores only (no paths). */
export const POCKET_VOICE_ID = /^[a-z0-9][a-z0-9_-]{0,80}$/;

/** A safe, readable id for a new cloned voice: the name in lowercase plus a short random suffix. */
export function newVoiceId(name, look = 'look') {
  const slug = String(name ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'voice';
  const who = String(look ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12) || 'look';
  return `${who}-${slug}-${randomBytes(3).toString('hex')}`;
}

/** The model's config YAML, pointing only at local files (forward slashes, YAML double-quoted). Never touches the network. */
export function pocketConfigYaml(dir) {
  const q = (f) => JSON.stringify(path.join(dir, f).replace(/\\/g, '/'));
  return `# Nox: local Pocket TTS config (Kyutai Pocket TTS, MIT code; CC-BY-4.0 English weights).
# Written by Nox; paths point at the local model files in this folder only.
weights_path: ${q(POCKET_INSTALL.weights.file)}
default_temperature: 0.3

# Replace characters that are absent from the training data.
replace_characters:
  '\u2019': "'"
  '\u2018': "'"

flow_lm:
  insert_bos_before_voice: true
  dtype: float32
  flow:
    depth: 6
    dim: 512
  transformer:
    d_model: 1024
    hidden_scale: 4
    max_period: 10000
    num_heads: 16
    num_layers: 6
  lookup_table:
    dim: 1024
    n_bins: 4000
    tokenizer: tokenizers
    tokenizer_path: ${q(POCKET_INSTALL.tokenizer.file)}

mimi:
  dtype: float32
  sample_rate: 24000
  inner_dim: 32
  outer_dim: 512
  channels: 1
  frame_rate: 12.5
  seanet:
    dimension: 512
    channels: 1
    n_filters: 64
    n_residual_layers: 1
    ratios:
    - 6
    - 5
    - 4
    kernel_size: 7
    residual_kernel_size: 3
    last_kernel_size: 3
    dilation_base: 2
    pad_mode: constant
    compress: 2
  transformer:
    d_model: 512
    num_heads: 8
    num_layers: 2
    layer_scale: 0.01
    context: 250
    dim_feedforward: 2048
    input_dimension: 512
    output_dimensions:
    - 512
  quantizer:
    dimension: 32
    output_dimension: 512
`;
}

/** Writes config.yaml into the model folder (atomically) and returns its path. */
export function writePocketConfig(dir) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'config.yaml'), tmp = `${file}.${process.pid}.tmp`;
  const text = pocketConfigYaml(dir);
  let same = false;
  try { same = readFileSync(file, 'utf8') === text; } catch { /* first run */ }
  if (!same) {
    try { writeFileSync(tmp, text, 'utf8'); renameSync(tmp, file); } catch (e) { rmSync(tmp, { force: true }); throw e; }
  }
  return file;
}

/** Is the runtime + model installed in `dir`? Never throws. { ok, missing, message }. */
export function pocketInstallCheck(dir) {
  const missing = [];
  const need = (file, min, exact) => {
    try {
      const s = statSync(path.join(dir, file));
      if (!s.isFile() || s.size < min || (exact && s.size !== min)) missing.push(file);
    } catch { missing.push(file); }
  };
  need(POCKET_INSTALL.binary.file, 10_000_000);
  need(POCKET_INSTALL.weights.file, POCKET_INSTALL.weights.size, true);
  need(POCKET_INSTALL.tokenizer.file, POCKET_INSTALL.tokenizer.size, true);
  need(POCKET_INSTALL.voiceRef.file, 1_000_000);
  return {
    ok: missing.length === 0, missing, dir,
    message: missing.length ? `The local Pocket TTS voice model is not installed yet (missing ${missing.join(', ')} in ${dir}).` : null,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lastLine = (text) => String(text ?? '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0]?.slice(0, 240) ?? '';

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref?.();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

// Runs a child process to completion, collecting the tail of stderr/stdout. Resolves { code, output }.
function runProcess(spawnImpl, exe, args, { timeout = 120_000, signal } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawnImpl(exe, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch (e) { reject(pocketError('missing', `Could not start the local voice engine: ${e.message}`)); return; }
    let output = '', done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); fn(v); };
    const timer = setTimeout(() => { try { child.kill(); } catch {} finish(reject, pocketError('timeout', 'The local voice engine took too long.')); }, timeout);
    timer.unref?.();
    const onAbort = () => { try { child.kill(); } catch {} finish(reject, pocketError('offline', 'Stopped.')); };
    if (signal) { if (signal.aborted) { onAbort(); return; } signal.addEventListener?.('abort', onAbort, { once: true }); }
    const take = (d) => { output = (output + d.toString()).slice(-2000); };
    child.stdout?.on('data', take); child.stderr?.on('data', take);
    child.once('error', (e) => finish(reject, pocketError('missing', `Could not start the local voice engine: ${e.message}`)));
    child.once('close', (code) => finish(resolve, { code, output }));
  });
}

/**
 * The local Pocket TTS server + voice cloner.
 * dir: where pocket-tts.exe, model.safetensors, tokenizer.json and default.safetensors live.
 * voicesDir: where cloned .safetensors voices are kept.
 */
export function createPocketService({
  dir = pocketModelsDir(), voicesDir, spawnImpl = nodeSpawn, fetchImpl = fetch,
  readyTimeout = 30_000, idleMs = 180_000, cloneTimeout = 180_000, log = () => {},
} = {}) {
  if (!voicesDir) voicesDir = path.join(dataPaths().dir, 'voices');
  let child = null, exited = false, port = 0, currentVoice = null, logTail = '', idleTimer = null, chain = Promise.resolve();

  const exe = () => path.join(dir, POCKET_INSTALL.binary.file);
  const defaultVoice = () => path.join(dir, POCKET_INSTALL.voiceRef.file);
  const base = () => `http://127.0.0.1:${port}`;

  function voiceFile(entry) {
    const id = typeof entry === 'string' ? entry : entry?.id;
    if (typeof id !== 'string' || !POCKET_VOICE_ID.test(id)) throw pocketError('voice', 'That cloned voice is not valid.');
    return path.join(voicesDir, `${id}.safetensors`);
  }

  /** Resolve a look's saved voice entry to the embedding file to run with: the clone, else the built-in voice. */
  function voicePathFor(entry) {
    if (!entry) return defaultVoice();
    return voiceFile(entry);
  }

  function clearIdle() { if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; } }
  function touch() {
    clearIdle();
    if (idleMs > 0) { idleTimer = setTimeout(() => { idleTimer = null; stop().catch(() => {}); }, idleMs); idleTimer.unref?.(); }
    return base();
  }

  function dead() { return !child || exited || child.exitCode !== null || child.signalCode != null; }

  async function stop() {
    clearIdle();
    const c = child;
    child = null; exited = true; currentVoice = null; port = 0;
    if (!c || c.exitCode !== null || c.signalCode != null) return;
    await new Promise((resolve) => {
      const done = () => { clearTimeout(t); resolve(); };
      const t = setTimeout(() => { try { c.kill('SIGKILL'); } catch {} done(); }, 1500); t.unref?.();
      c.once('exit', done);
      try { c.kill(); } catch { done(); }
    });
  }
  // Synchronous best-effort kill for process exit.
  function stopSync() { clearIdle(); try { child?.kill(); } catch {} child = null; exited = true; currentVoice = null; port = 0; }

  function status() {
    const install = pocketInstallCheck(dir);
    const running = !dead() && !!port;
    return {
      ok: install.ok, installed: install.ok, missing: install.missing, message: install.message, dir,
      running, base: running ? base() : null, voice: currentVoice ? path.basename(currentVoice) : null,
    };
  }

  async function start(voice) {
    const install = pocketInstallCheck(dir);
    if (!install.ok) throw pocketError('missing', install.message);
    if (!existsSync(voice) || statSync(voice).size < 100_000) throw pocketError('voice', POCKET_MESSAGES.voice);
    if (!dead() && currentVoice === voice && port) {
      // Still answering? If it died quietly, fall through and start it again.
      try {
        const r = await fetchImpl(`${base()}/health`, { signal: AbortSignal.timeout(2000) });
        if (r.ok) return touch();
      } catch { /* restart below */ }
    }
    await stop();
    const cfg = writePocketConfig(dir);
    const p = await freePort();
    child = spawnImpl(exe(), ['serve', '--config', cfg, '--default-voice', voice, '--host', '127.0.0.1', '--port', String(p)], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    exited = false; port = p; currentVoice = voice; logTail = '';
    const mine = child;
    const take = (d) => { if (child === mine) logTail = (logTail + d.toString()).slice(-2000); };
    child.stderr?.on('data', take); child.stdout?.on('data', take);
    child.once('error', (e) => { if (child === mine) { exited = true; logTail += `\n${e.message}`; } });
    child.once('exit', () => { if (child === mine) exited = true; });
    const deadline = Date.now() + readyTimeout;
    while (Date.now() < deadline) {
      if (dead() || child !== mine) {
        const why = lastLine(logTail);
        await stop();
        throw pocketError('offline', `The local voice service stopped while starting${why ? `: ${why}` : '.'}`);
      }
      await sleep(100);
      try {
        const r = await fetchImpl(`${base()}/health`, { signal: AbortSignal.timeout(1500) });
        if (r.ok) { log('pockettts_started', { ms: Date.now() - (deadline - readyTimeout), voice: path.basename(voice) }); return touch(); }
      } catch { /* still loading */ }
    }
    const why = lastLine(logTail);
    await stop();
    throw pocketError('timeout', `The local voice service took too long to start${why ? `: ${why}` : '.'}`);
  }

  /** Starts (or reuses) the loopback server with this voice embedding. Serialized; resolves its base URL. */
  function ensure(voice) {
    const want = voice ? path.resolve(voice) : defaultVoice();
    const run = () => start(want);
    const p = chain.then(run, run);
    chain = p.then(() => {}, () => {});
    return p;
  }

  /**
   * Clones a voice on this computer from a recording: export-voice writes a speaker embedding (.safetensors).
   * look is only used to make a readable, unique file id. Returns { id, name, file, bytes, at }.
   */
  async function clone({ title, audio, look = 'look', signal } = {}) {
    const install = pocketInstallCheck(dir);
    if (!install.ok) throw pocketError('missing', install.message);
    const name = String(title ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) throw pocketError('clone', 'A cloned voice needs a short name.');
    const src = audio ? path.resolve(String(audio)) : '';
    let st = null;
    try { st = statSync(src); } catch { /* missing */ }
    if (!audio || !st?.isFile()) throw pocketError('clone', 'The recording file was not found. It needs to be a local audio file (wav, mp3, m4a, ogg or flac).');
    if (st.size < 2000) throw pocketError('clone', 'That recording is too small to clone a voice from. 10 to 30 seconds of clear speech works best.');
    const cfg = writePocketConfig(dir);
    await fs.mkdir(voicesDir, { recursive: true });
    const id = newVoiceId(name, look);
    const out = voiceFile(id), tmp = `${out}.part`;
    await fs.rm(tmp, { force: true });
    const r = await runProcess(spawnImpl, exe(), ['export-voice', src, tmp, '--config', cfg], { timeout: cloneTimeout, signal });
    try {
      if (r.code !== 0) {
        const why = lastLine(r.output);
        throw pocketError('clone', `${POCKET_MESSAGES.clone}${why ? `: ${why}` : '.'}`);
      }
      let size = 0;
      try { size = statSync(tmp).size; } catch { /* missing */ }
      if (size < 500_000) throw pocketError('clone', `${POCKET_MESSAGES.clone}: the engine wrote no usable voice.`);
      await fs.rename(tmp, out);
      return { id, name, file: out, bytes: size, at: new Date().toISOString() };
    } catch (e) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
  }

  /** Deletes a cloned voice embedding (best effort; only inside voicesDir). */
  async function forget(entry) {
    try { const f = voiceFile(entry); if (path.dirname(f) === path.resolve(voicesDir)) await fs.rm(f, { force: true }); } catch { /* invalid or already gone */ }
  }

  return { dir, voicesDir, exe, defaultVoice, voiceFile, voicePathFor, ensure, stop, stopSync, touch, status, clone, forget, get running() { return !dead() && !!port; }, get base() { return port ? base() : null; }, get voice() { return currentVoice; } };
}

// ---------- the app-wide instance (speaker.mjs' PocketVoice and the sidekick's tools share it) ----------
let service = null;
export function setPocketService(s) { service = s; }
export function getPocketService() { return service; }
export function pocketStatus() {
  return service ? service.status() : { ok: false, installed: false, missing: [], message: POCKET_MESSAGES.missing, running: false, base: null, voice: null };
}

/** Voice cues ([warm], [laughing]) are Fish Audio's; Pocket TTS would read them out. */
export const plain = (text) => String(text ?? '').replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Pulls 16-bit PCM out of a streamed WAV: skips RIFF chunks until the "data" chunk, then passes every byte after it
 * (the server's data size is a placeholder, the stream ends when the response ends). Carries an odd byte across chunks.
 */
export class WavPcm {
  constructor() { this.header = Buffer.alloc(0); this.streaming = false; this.odd = null; this.bad = false; }
  push(chunk) {
    let b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (!this.streaming) {
      this.header = Buffer.concat([this.header, b]);
      const h = this.header;
      if (h.length >= 12 && (h.toString('latin1', 0, 4) !== 'RIFF' || h.toString('latin1', 8, 12) !== 'WAVE')) { this.bad = true; return Buffer.alloc(0); }
      let off = 12;
      for (;;) {
        if (h.length < off + 8) return Buffer.alloc(0);
        const id = h.toString('latin1', off, off + 4), size = h.readUInt32LE(off + 4);
        if (id === 'data') { this.streaming = true; b = h.subarray(off + 8); this.header = Buffer.alloc(0); break; }
        const next = off + 8 + size + (size & 1);
        if (h.length < next) return Buffer.alloc(0);
        off = next;
      }
    }
    if (this.odd != null) { const c = Buffer.allocUnsafe(b.length + 1); c[0] = this.odd; b.copy(c, 1); b = c; this.odd = null; }
    if (b.length & 1) { this.odd = b[b.length - 1]; b = b.subarray(0, b.length - 1); }
    return b;
  }
}

/**
 * One reply's voice through the local Pocket TTS server, the same shape as FishVoice/StudioVoice: say() sentences
 * as needed, then end(); abort() stops at once and silently. onAudio(Uint8Array, 24000) gets 16-bit mono PCM;
 * onEnd() after the last audio; onError(err) with err.reason and err.heard instead of onEnd on failure.
 */
export class PocketVoice {
  constructor({ voice = null, service: svc = null, fetchImpl = fetch, onAudio, onEnd, onError, firstTimeout = 45_000, sentenceTimeout = 25_000, openTimeout = 35_000 }) {
    Object.assign(this, { voice, svc, fetchImpl, onAudio, onEnd, onError, firstTimeout, sentenceTimeout, openTimeout });
    this.rate = POCKET_RATE;
    this.queue = []; // sentences waiting for the one before them
    this.state = 'new'; // new -> opening -> open -> done
    this.busy = false;
    this.ending = false;
    this.heard = false;
    this.sent = 0;
    this.base = null;
    this.controller = null;
    this.timer = null;
    this.onAbort = null;
    this.oddCarry = null;
  }

  open() {
    if (this.state !== 'new') return this;
    this.state = 'opening';
    const s = this.svc ?? getPocketService();
    if (!s) { this.fail('missing', POCKET_MESSAGES.missing); return this; }
    let p;
    try { p = Promise.resolve(s.ensure(this.voice)); } catch (e) { p = Promise.reject(e); }
    this.limitTimer(this.openTimeout, 'timeout');
    p.then((base) => {
      this.clear();
      if (this.state !== 'opening') return;
      this.base = base; this.state = 'open'; this.pump();
    }, (e) => {
      this.clear();
      if (this.state === 'done') return;
      const reason = e?.reason && POCKET_MESSAGES[e.reason] !== undefined ? e.reason : 'offline';
      this.fail(reason, e?.message || POCKET_MESSAGES[reason]);
    });
    return this;
  }

  say(text) {
    if (this.state === 'done' || this.ending) return;
    const t = plain(text);
    if (!t) return;
    if (this.state === 'new') this.open();
    this.queue.push(t);
    this.pump();
  }

  end() {
    if (this.state === 'done' || this.ending) return;
    this.ending = true;
    if (this.state === 'new') { this.state = 'done'; this.onEnd?.(); return; }
    this.pump();
  }

  abort() { this.close(); }

  pump() {
    if (this.state !== 'open' || this.busy || this.state === 'done') return;
    const text = this.queue.shift();
    if (text == null) { if (this.ending) this.finish(); return; }
    this.busy = true;
    this.run(text).catch((e) => {
      if (this.state === 'done') return;
      this.fail(e?.reason ?? 'error', e?.message);
    });
  }

  async run(text) {
    const controller = new AbortController();
    this.controller = controller;
    let timedOut = false;
    const limit = this.sent ? this.sentenceTimeout : this.firstTimeout;
    this.sent++;
    const arm = () => { this.clear(); this.timer = setTimeout(() => { timedOut = true; controller.abort(); }, limit); this.timer.unref?.(); };
    arm();
    let res;
    try {
      res = await this.fetchImpl(`${this.base}/tts`, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ text }).toString(), signal: controller.signal,
      });
    } catch (e) {
      this.clear();
      if (this.state === 'done') return;
      if (timedOut) throw pocketError('timeout', POCKET_MESSAGES.timeout);
      this.svc?.invalidate?.();
      throw pocketError('offline', POCKET_MESSAGES.offline);
    }
    if (this.state === 'done') return;
    if (!res.ok) {
      this.clear();
      const detail = await res.text().catch(() => '');
      throw pocketError('error', `${POCKET_MESSAGES.error} (HTTP ${res.status})${detail ? `: ${detail.replace(/\s+/g, ' ').slice(0, 200)}` : ''}`);
    }
    const wav = new WavPcm();
    const reader = res.body?.getReader?.();
    if (!reader) { this.clear(); throw pocketError('error', POCKET_MESSAGES.error); }
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (this.state === 'done') { try { await reader.cancel(); } catch {} return; }
        arm(); // data is flowing: push the timeout out
        const pcm = wav.push(value);
        if (wav.bad) throw pocketError('error', 'The local voice sent audio in an unknown format.');
        if (pcm.length) {
          const whole = this.whole(pcm);
          if (whole.length) { this.heard = true; this.onAudio?.(whole, POCKET_RATE); }
        }
      }
    } catch (e) {
      this.clear();
      if (this.state === 'done') return;
      if (e?.reason) throw e;
      if (timedOut) throw pocketError('timeout', POCKET_MESSAGES.timeout);
      throw pocketError('closed', POCKET_MESSAGES.closed);
    }
    this.clear();
    if (this.state === 'done') return;
    this.busy = false; this.controller = null;
    this.pump();
  }

  // PCM samples are 2 bytes; the streamed WAV can split a sample across chunks.
  whole(b) {
    let x = b;
    if (this.oddCarry != null) { const c = Buffer.allocUnsafe(x.length + 1); c[0] = this.oddCarry; x.copy(c, 1); x = c; this.oddCarry = null; }
    if (x.length & 1) { this.oddCarry = x[x.length - 1]; x = x.subarray(0, x.length - 1); }
    return x;
  }

  limitTimer(ms, reason) { this.clear(); this.timer = setTimeout(() => this.fail(reason), ms); this.timer.unref?.(); }
  arm(ms, reason) { this.limitTimer(ms, reason); }
  clear() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } }

  close() {
    if (this.state === 'done') return;
    this.state = 'done'; this.clear();
    this.queue.length = 0;
    try { this.controller?.abort(); } catch { /* already over */ }
    this.controller = null;
  }

  finish() { if (this.state === 'done') return; this.state = 'done'; this.clear(); this.onEnd?.(); }

  fail(reason, detail) {
    if (this.state === 'done') return;
    const heard = this.heard;
    this.close();
    let msg = POCKET_MESSAGES[reason] ?? POCKET_MESSAGES.error;
    if (reason === 'missing' && detail) msg = detail; // the install check already says exactly what is missing
    else if (detail && detail !== msg && (reason === 'error' || reason === 'timeout' || reason === 'offline' || reason === 'voice')) msg = detail;
    const err = new Error(msg);
    err.reason = reason; err.heard = heard;
    this.onError?.(err);
  }
}
