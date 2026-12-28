#!/usr/bin/env node
// Talk to Hana: hold the mic button (or Space) in the avatar page, speak, release.
//   your voice -> asr -> text -> llm -> her reply -> tts -> her voice -> viewer -> avatar lip-sync
// Run:  node showcase/waifu/main.mjs
//       node showcase/waifu/main.mjs --tts sovits
//       node showcase/waifu/main.mjs --asr groq --port 8080
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, loadEnv } from './src/config.mjs';
import { createAsr } from './src/asr.mjs';
import { createBrain } from './src/llm.mjs';
import { createTts } from './src/tts.mjs';
import { startViewer } from './src/viewer.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--asr' || a === '--tts' || a === '--port') {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      out[a.slice(2)] = v;
    } else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`Unknown option: ${a}`);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log('Usage: node showcase/waifu/main.mjs [--asr groq|local] [--tts fish|sovits] [--port 8080]');
  process.exit(0);
}

try {
  const cfg = loadConfig(DIR);
  cfg.asr = args.asr || cfg.asr || 'groq';
  cfg.tts = args.tts || cfg.tts || 'fish';
  if (args.port !== undefined) {
    const p = Number(args.port);
    if (!Number.isInteger(p) || p < 0 || p > 65535) throw new Error(`Bad --port: ${args.port}`);
  }

  // .env beside the config first, then the repo root's .env if present.
  const env = loadEnv([path.join(DIR, '.env'), path.resolve(DIR, '..', '..', '.env')], { ...process.env });

  if (!cfg.base_url) cfg.base_url = env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  if (env.OPENAI_BASE_URL && cfg.base_url === 'https://api.openai.com/v1') cfg.base_url = env.OPENAI_BASE_URL.replace(/\/+$/, '');

  const asr = createAsr(cfg, { env, log: console.log });
  const brain = createBrain(cfg, { env, dir: DIR, log: console.log });
  const tts = createTts(cfg, { env, dir: DIR, log: console.log });

  if (!env.OPENAI_API_KEY) throw new Error(`OPENAI_API_KEY is missing. Add it to .env (needed for the LLM, model ${cfg.model}).`);
  asr.check();
  tts.check();

  const viewer = await startViewer({
    cfg, dir: DIR,
    transcribe: (wav) => asr.transcribe(wav),
    brain,
    tts,
    log: console.log,
    port: args.port !== undefined ? Number(args.port) : 8080,
  });

  console.log(`\n=== ${cfg.name}  |  model: ${cfg.model}  |  ears: ${cfg.asr}  |  voice: ${cfg.tts} ===`);
  console.log(`[viewer] avatar: ${cfg.vrm_model}`);
  console.log(`[viewer] avatar page: ${viewer.url}  (open it, click once, then hold Talk or Space)`);

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    console.log(`\nBye!`);
    await viewer.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
} catch (e) {
  console.error(`[setup] ${e.message}`);
  process.exit(1);
}
