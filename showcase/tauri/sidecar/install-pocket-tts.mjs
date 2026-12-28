#!/usr/bin/env node
// Installs the local Pocket TTS runtime (Kyutai Pocket TTS, MIT) and the English voice-cloning weights into
// %LOCALAPPDATA%/Nox/models/pocket-tts (or the folder given as the first argument). Everything is verified by
// size and, where published, SHA-256. The official kyutai/pocket-tts model repository is gated on Hugging Face, so
// the weights come from the public byte-identical mirror lunahr/pocket-tts-ungated (same SHA-256 as the official LFS
// object); the tokenizer comes from Kyutai's public pocket-tts-without-voice-cloning repository. ~230 MB downloaded.
//
//   node install-pocket-tts.mjs [targetDir]
//
// Windows x64 only for the standalone binary (the `tar.exe` that ships with Windows 10+ unpacks the release zip).
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { POCKET_INSTALL, pocketInstallCheck, pocketModelsDir, writePocketConfig } from './pockettts.mjs';

const target = path.resolve(process.argv[2] ?? pocketModelsDir());
const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function download(url, file, { size, sha256: want } = {}) {
  const tmp = `${file}.part`;
  fs.rmSync(tmp, { force: true });
  console.log(`  fetching ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`download failed (${res.status}) for ${url}`);
  const hash = createHash('sha256');
  const out = fs.createWriteStream(tmp);
  let got = 0;
  try {
    for await (const chunk of res.body) {
      const b = Buffer.from(chunk);
      got += b.length; hash.update(b);
      if (!out.write(b)) await new Promise((r) => out.once('drain', r));
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
  const digest = hash.digest('hex');
  if (size && got !== size) { fs.rmSync(tmp, { force: true }); throw new Error(`size mismatch for ${path.basename(file)}: got ${got}, expected ${size}`); }
  if (want && digest !== want.toLowerCase()) { fs.rmSync(tmp, { force: true }); throw new Error(`SHA-256 mismatch for ${path.basename(file)}: got ${digest}, expected ${want}`); }
  fs.renameSync(tmp, file);
  console.log(`  saved ${path.basename(file)} (${got} bytes, sha256 ${digest.slice(0, 16)}…)`);
}

function run(exe, args, opts = {}) {
  const r = spawnSync(exe, args, { stdio: 'inherit', ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${path.basename(exe)} ${args[0] ?? ''} exited with ${r.status}`);
}

async function main() {
  if (process.platform !== 'win32') throw new Error('The standalone pocket-tts binary installed here is for Windows x64. On other systems build Kyutai Pocket TTS from source and point Nox at it.');
  fs.mkdirSync(target, { recursive: true });
  console.log(`Installing Pocket TTS into ${target}`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-pocket-'));
  try {
    // 1. Binary from the official release zip.
    const zip = path.join(work, 'pocket-tts.zip');
    await download(POCKET_INSTALL.binary.zip, zip, { sha256: POCKET_INSTALL.binary.zipSha256 });
    const unpack = path.join(work, 'unpack');
    fs.mkdirSync(unpack);
    run('tar', ['-xf', zip, '-C', unpack]);
    const exeSrc = path.join(unpack, ...POCKET_INSTALL.binary.entry.split('/'));
    const licSrc = path.join(path.dirname(exeSrc), POCKET_INSTALL.binary.license);
    if (!fs.existsSync(exeSrc)) throw new Error(`the release zip did not contain ${POCKET_INSTALL.binary.entry}`);
    fs.copyFileSync(exeSrc, path.join(target, POCKET_INSTALL.binary.file));
    if (fs.existsSync(licSrc)) fs.copyFileSync(licSrc, path.join(target, 'LICENSE-pocket-tts.txt'));
    console.log(`  installed pocket-tts.exe (${fs.statSync(path.join(target, POCKET_INSTALL.binary.file)).size} bytes)`);

    // 2. Weights + tokenizer (public, pinned).
    await download(POCKET_INSTALL.weights.url, path.join(target, POCKET_INSTALL.weights.file), { size: POCKET_INSTALL.weights.size, sha256: POCKET_INSTALL.weights.sha256 });
    await download(POCKET_INSTALL.tokenizer.url, path.join(target, POCKET_INSTALL.tokenizer.file), { size: POCKET_INSTALL.tokenizer.size, sha256: POCKET_INSTALL.tokenizer.sha256 });

    // 3. Default built-in voice: Kyutai's public sample, embedded locally (nothing fetched at reply time).
    const wav = path.join(work, POCKET_INSTALL.voiceRef.wav);
    await download(POCKET_INSTALL.voiceRef.url, wav, { sha256: POCKET_INSTALL.voiceRef.wavSha256 });
    const cfg = writePocketConfig(target);
    const voiceOut = path.join(target, POCKET_INSTALL.voiceRef.file);
    fs.rmSync(voiceOut, { force: true });
    run(path.join(target, POCKET_INSTALL.binary.file), ['export-voice', wav, voiceOut, '--config', cfg]);

    // 4. Provenance / attribution beside the files.
    fs.writeFileSync(path.join(target, 'NOTICE.txt'), notice(target), 'utf8');
    const check = pocketInstallCheck(target);
    if (!check.ok) throw new Error(check.message);
    console.log(`Pocket TTS is installed in ${target} (${fs.readdirSync(target).length} entries).`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

function notice(dir) {
  return [
    'Nox local voice: Kyutai Pocket TTS',
    '',
    'Binary: pocket-tts.exe from kyutai-labs/pocket-tts v4.0.1 (standalone Rust server, reports pocket-tts 3.3.0),',
    '  https://github.com/kyutai-labs/pocket-tts/releases/download/v4.0.1/pocket-tts-3.3.0-x86_64-pc-windows-msvc.zip',
    `  zip SHA-256 ${POCKET_INSTALL.binary.zipSha256}`,
    '  Code license: MIT (see LICENSE-pocket-tts.txt). CPU only, no CUDA.',
    '',
    'English weights: languages/english_2026-04/model.safetensors from Kyutai Pocket TTS (CC-BY-4.0).',
    '  The official Hugging Face repository kyutai/pocket-tts is gated; this file was fetched from the public,',
    '  ungated mirror https://huggingface.co/lunahr/pocket-tts-ungated and verified against the official LFS SHA-256.',
    `  SHA-256 ${POCKET_INSTALL.weights.sha256}`,
    '',
    'Tokenizer: languages/english/tokenizer.json from kyutai/pocket-tts-without-voice-cloning, revision 00eac05ed3d16bdc3f6b5d598874019c34a89214.',
    `  SHA-256 ${POCKET_INSTALL.tokenizer.sha256}`,
    '',
    'Default built-in voice: alba-mackenna/casual.wav from kyutai/tts-voices (CC-BY-4.0), embedded locally as',
    '  default.safetensors by `pocket-tts export-voice`. A cloned voice is an embedding made on this computer from',
    '  the user\'s own recording and kept under Nox data (voices/); nothing is uploaded.',
    '',
    `Files in ${dir}: pocket-tts.exe, model.safetensors, tokenizer.json, default.safetensors, config.yaml, NOTICE.txt.`,
  ].join('\n');
}

main().catch((e) => { console.error(`install-pocket-tts: ${e.message}`); process.exit(1); });
