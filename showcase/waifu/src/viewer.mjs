// Her body: one small local HTTP server for the avatar page and the push-to-talk loop.
//   GET  /                 avatar page (client/index.html)
//   GET  /avatar.vrm       her VRM model (shared with Roamies)
//   GET  /audio/voice.wav  her latest voice clip
//   GET  /next             { audio, heard, reply } while a clip waits to be played
//   POST /done             the page finished playing the clip; the next turn may start
//   POST /listen           raw WAV body from the browser mic -> transcribe -> reply -> voice
//   POST /say              { text } typed turn -> reply -> voice
//   POST /reset            clear chat history
//   GET  /status           { name, busy, heard, reply, error }
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLIENT = path.resolve(HERE, '..', 'client');
const MAX_AUDIO = 20 * 1024 * 1024;
const MAX_TEXT = 2000;
const CLIP_WATCHDOG_MS = 60_000;

const readBody = (req, limit) => new Promise((resolve, reject) => {
  const chunks = [];
  let total = 0;
  req.on('data', (c) => {
    total += c.length;
    if (total > limit) { reject(Object.assign(new Error('Request too large.'), { status: 413 })); req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});

const json = (res, status, value) => {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
};

const sendFile = (res, file, type) => {
  let data;
  try { data = fs.readFileSync(file); } catch { json(res, 404, { error: 'Not found' }); return; }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Cache-Control': 'no-store' });
  res.end(data);
};

/**
 * Start the avatar server. transcribe(wav) -> text, brain.reply(text) -> reply, tts.speak(text) -> WAV Buffer.
 * Returns { server, port, url, close } once listening.
 */
export async function startViewer({ cfg, dir, transcribe, brain, tts, log = () => {}, port = 8080, host = '127.0.0.1' }) {
  const avatarPath = path.resolve(dir, cfg.vrm_model || '');
  if (!cfg.vrm_model || !fs.existsSync(avatarPath)) {
    throw new Error(`Avatar not found: ${avatarPath}. Check vrm_model in character_config.yaml.`);
  }
  const audioDir = path.join(CLIENT, 'audio');
  const voiceFile = path.join(audioDir, 'voice.wav');
  fs.mkdirSync(audioDir, { recursive: true });

  const state = { busy: false, heard: '', reply: '', error: null, clip: null, handed: false, watchdog: null };
  const clearWatchdog = () => { if (state.watchdog) { clearTimeout(state.watchdog); state.watchdog = null; } };

  // One turn: text -> brain -> voice clip on disk. Caller holds the busy lock.
  async function runTurn(text) {
    const reply = await brain.reply(text);
    const wav = await tts.speak(reply);
    fs.writeFileSync(voiceFile, wav);
    state.heard = text;
    state.reply = reply;
    state.clip = `/audio/voice.wav?v=${Date.now()}`;
    state.handed = false;
    clearWatchdog();
    // If no page is open to say /done, release the lock instead of sitting busy forever.
    state.watchdog = setTimeout(() => { state.busy = false; state.clip = null; state.handed = false; log('[viewer] clip was never played; releasing lock'); }, CLIP_WATCHDOG_MS);
    state.watchdog.unref?.();
    return { heard: text, reply };
  }

  const failTurn = (e) => {
    state.busy = false;
    state.error = String(e.message || e);
    clearWatchdog();
    state.clip = null;
    state.handed = false;
  };

  // Caller holds state.busy. Runs the whole text -> brain -> voice pipeline.
  async function lockedTurn(clean) {
    try { return await runTurn(clean); } catch (e) { failTurn(e); throw e; }
  }

  async function turn(text) {
    if (state.busy) throw Object.assign(new Error('Still busy with the last turn.'), { status: 409 });
    const clean = String(text ?? '').trim().slice(0, MAX_TEXT);
    if (!clean) throw Object.assign(new Error('Say something first.'), { status: 400 });
    state.busy = true;
    state.error = null;
    return await lockedTurn(clean);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const route = `${req.method} ${url.pathname}`;
    try {
      if (route === 'GET /') return sendFile(res, path.join(CLIENT, 'index.html'), 'text/html; charset=utf-8');
      if (route === 'GET /avatar.vrm') return sendFile(res, avatarPath, 'application/octet-stream');
      if (route === 'GET /audio/voice.wav') return sendFile(res, voiceFile, 'audio/wav');
      if (route === 'GET /next') {
        if (state.clip && !state.handed) {
          state.handed = true;
          return json(res, 200, { audio: state.clip, heard: state.heard, reply: state.reply });
        }
        return json(res, 200, { audio: null });
      }
      if (route === 'GET /status') {
        return json(res, 200, { name: cfg.name, busy: state.busy, heard: state.heard, reply: state.reply, error: state.error });
      }
      if (route === 'POST /done') {
        clearWatchdog();
        state.busy = false; state.clip = null; state.handed = false;
        return json(res, 200, { ok: true });
      }
      if (route === 'POST /reset') {
        if (state.busy) return json(res, 409, { error: 'Still busy with the last turn.' });
        brain.reset();
        state.heard = ''; state.reply = ''; state.error = null;
        return json(res, 200, { ok: true });
      }
      if (route === 'POST /say') {
        if (state.busy) return json(res, 409, { error: 'Still busy with the last turn.' });
        const raw = await readBody(req, MAX_TEXT * 4 + 1024);
        let text;
        try { text = JSON.parse(raw.toString('utf8') || '{}').text; } catch { return json(res, 400, { error: 'Expected JSON { text }.' }); }
        state.error = null;
        const out = await turn(text);
        return json(res, 200, { ok: true, ...out });
      }
      if (route === 'POST /listen') {
        if (state.busy) return json(res, 409, { error: 'Still busy with the last turn.' });
        const wav = await readBody(req, MAX_AUDIO);
        state.busy = true;
        state.error = null;
        let text;
        try { text = await transcribe(wav); }
        catch (e) { failTurn(e); throw e; }
        text = String(text ?? '').trim().slice(0, MAX_TEXT);
        if (!text) {
          state.busy = false;
          return json(res, 200, { ok: false, heard: '', error: 'heard nothing, try again' });
        }
        const out = await lockedTurn(text);
        return json(res, 200, { ok: true, ...out });
      }
      return json(res, 404, { error: 'Not found' });
    } catch (e) {
      const status = e.status || 500;
      state.error = String(e.message || e);
      log(`[viewer] ${route} -> ${status}: ${state.error}`);
      if (!res.headersSent) json(res, status, { error: state.error });
      else res.end();
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', (e) => reject(e.code === 'EADDRINUSE' ? new Error(`Port ${port} is busy (is the waifu already running?).`) : e));
    server.listen(port, host, resolve);
  });
  const actualPort = server.address().port;
  const close = () => new Promise((resolve) => { clearWatchdog(); server.close(() => resolve()); server.closeAllConnections?.(); });
  return { server, port: actualPort, url: `http://${host}:${actualPort}`, close };
}
