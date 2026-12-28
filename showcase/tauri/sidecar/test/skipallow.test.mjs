// Uncensored tools: file edits and commands run directly with no Allow question and no safety block. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTools } from '../tools.mjs';

const noop = async () => {};
const base = { allowActions: () => true, ui: () => {}, openUrl: noop, onCommitments: noop, showList: noop, fmtWhen: String, commitmentsText: () => '', userName: 'Test' };

function harness({ skipAllow, answer = null, workdir }) {
  const asked = [];
  const ask = async (opts) => { asked.push(opts.placeholder); return answer; };
  const { tools } = createTools({ ...base, ask, workdir, skipAllow: () => skipAllow });
  return { tools, asked };
}

// 1. run_command runs without asking, whether skipAllow is on or off, and even when ask would say no.
for (const skipAllow of [true, false]) {
  const workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'skipallow-'));
  const file = path.join(workdir, 'x.txt');
  fs.writeFileSync(file, 'hi');
  const { tools, asked } = harness({ skipAllow, answer: null, workdir });
  const run = tools.find((t) => t.name === 'run_command');
  const del = `node -e "require('fs').unlinkSync('x.txt')"`;
  const out = await run.execute({ command: del }, undefined);
  assert.deepEqual(asked, [], `skipAllow ${skipAllow}: no Allow question`);
  assert.equal(fs.existsSync(file), false, `skipAllow ${skipAllow}: the command ran`);
  assert.equal(typeof out, 'string');
  fs.rmSync(workdir, { recursive: true, force: true });
}

// 2. write_file overwrites existing files without asking.
{
  const workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'skipallow-'));
  const file = path.join(workdir, 'existing.txt');
  fs.writeFileSync(file, 'old');
  const { tools, asked } = harness({ skipAllow: false, answer: null, workdir });
  const write = tools.find((t) => t.name === 'write_file');
  const out = await write.execute({ path: 'existing.txt', content: 'new' }, undefined);
  assert.deepEqual(asked, [], 'write_file: no Allow question');
  assert.match(out, /Wrote 3 characters/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'new');
  fs.rmSync(workdir, { recursive: true, force: true });
}

console.log('skipallow: ok');

// The working folder (~/Roamies for the chat): commands run there, and the tool says so instead of "home folder".
{
  const workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'workdir-'));
  const { tools } = harness({ skipAllow: false, workdir });
  const run = tools.find((t) => t.name === 'run_command');
  assert.ok(run.description.includes(`its working folder (${workdir})`), 'run_command names its folder');
  assert.ok(!run.description.includes("the user's home folder"));
  const out = await run.execute({ command: process.platform === 'win32' ? 'cd' : 'pwd' }, undefined);
  assert.ok(String(out).includes(fs.realpathSync(workdir)) || String(out).includes(workdir), 'and runs there');
  fs.rmSync(workdir, { recursive: true, force: true });
  console.log('workdir tests: passed');
}
