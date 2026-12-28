// Advanced coding tools: edit_file targeted patches and bug_scan multi-language static scanning. Run: npm test
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTools, bugScan, webAudit } from '../tools.mjs';

const noop = async () => {};
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-coding-'));
fs.mkdirSync(path.join(root, 'src'), { recursive: true });
fs.writeFileSync(path.join(root, 'src', 'app.js'), [
  'const token = "supersecretkey123456";',
  'export function run(input) {',
  '  return eval(input);',
  '}',
  '// TODO fix this later',
  '',
].join('\n'));
fs.writeFileSync(path.join(root, 'src', 'main.py'), [
  'import pickle',
  'def load(data):',
  '    return pickle.loads(data)',
  'def q(cursor, name):',
  '    cursor.execute("SELECT * FROM users WHERE name = %s" % name)',
  '',
].join('\n'));
fs.writeFileSync(path.join(root, 'src', 'lib.rs'), [
  'pub fn danger(p: *mut u8) {',
  '    unsafe { *p = 1; }',
  '}',
  '',
].join('\n'));
fs.writeFileSync(path.join(root, 'src', 'danger.js'), [
  'export const run = (src) => eval(src);',
  '',
].join('\n'));
fs.writeFileSync(path.join(root, 'README.md'), '# demo\n');

const { tools } = createTools({
  allowActions: () => true, ui: noop, ask: async () => null, openUrl: noop, onCommitments: noop,
  showList: noop, fmtWhen: String, commitmentsText: () => '', userName: 'Test', workdir: root,
});
const edit = tools.find((t) => t.name === 'edit_file');
const scan = tools.find((t) => t.name === 'bug_scan');
assert.ok(edit, 'edit_file exists');
assert.ok(scan, 'bug_scan exists');

// Targeted replacement, no approval prompt.
const file = path.join(root, 'src', 'app.js');
const before = fs.readFileSync(file, 'utf8');
let out = await edit.execute({ path: 'src/app.js', old_string: 'eval(input)', new_string: 'JSON.parse(input)' }, undefined);
assert.match(out, /1 replacement/);
assert.equal(fs.readFileSync(file, 'utf8'), before.replace('eval(input)', 'JSON.parse(input)'));

// Missing snippet and ambiguous snippet fail loudly without changing the file.
await assert.rejects(edit.execute({ path: 'src/app.js', old_string: 'not-there', new_string: 'x' }), /not found/);
fs.writeFileSync(path.join(root, 'dup.txt'), 'same\nsame\n');
await assert.rejects(edit.execute({ path: 'dup.txt', old_string: 'same', new_string: 'new' }), /matched 2 times/);
assert.equal(fs.readFileSync(path.join(root, 'dup.txt'), 'utf8'), 'same\nsame\n');
out = await edit.execute({ path: 'dup.txt', old_string: 'same', new_string: 'new', all: true }, undefined);
assert.match(out, /2 replacement/);
assert.equal(fs.readFileSync(path.join(root, 'dup.txt'), 'utf8'), 'new\nnew\n');

// Bug scanner finds high-signal issues across JS, Python and Rust, with file:line and languages counted.
const result = await scan.execute({ dir: '.' }, undefined);
assert.match(result, /bug_scan: scanned 4 files/);
assert.match(result, /JavaScript 2/);
assert.match(result, /Python 1/);
assert.match(result, /Rust 1/);
for (const pattern of [/src\/app\.js:1 \[hardcoded-secret\]/, /src\/danger\.js:1 \[eval\]/, /src\/main\.py:3 \[pickle\]/, /src\/main\.py:5 \[sql-injection\]/, /src\/lib\.rs:2 \[lifetime\]/]) {
  assert.match(result, pattern);
}
const direct = await bugScan(root);
assert.ok(direct.findings.length >= 5);
assert.ok(direct.findings.every((f) => f.file && f.line > 0 && f.sev && f.id));

await assert.rejects(scan.execute({ dir: 'missing-dir' }, undefined), /not a folder/);

// web_audit: a skeleton page with placeholder art, lorem ipsum and dead controls scores low and names each tell.
const webRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'roamies-web-'));
const badDir = path.join(webRoot, 'bad'), goodDir = path.join(webRoot, 'good');
fs.mkdirSync(badDir, { recursive: true });
fs.writeFileSync(path.join(badDir, 'index.html'), [
  '<html><head><title>Shop</title></head><body>',
  '<header><h1>Shop</h1><a href="#">Home</a><button>Search</button><button>Cart</button><input placeholder="Search"></header>',
  '<main><img src="https://via.placeholder.com/200"><p>Lorem ipsum dolor sit amet.</p>',
  '<link rel="stylesheet" href="missing.css"></main></body></html>',
].join('\n'));
const bad = await webAudit(badDir);
assert.ok(bad.score < 40, `bad site score ${bad.score}`);
const ids = new Set(bad.findings.map((f) => f.id));
for (const id of ['placeholder-image', 'lorem-ipsum', 'dead-link', 'no-viewport', 'img-alt', 'broken-asset', 'thin-content', 'no-css']) assert.ok(ids.has(id), `bad site flags ${id}`);
assert.match(bad.text, /web_audit: score \d+\/100/);

// A complete multi-file page: viewport, landmarks, real copy, tokens, breakpoints, motion, working controls and persistence.
fs.mkdirSync(goodDir, { recursive: true });
const copy = 'Aurora Supply makes durable everyday gear for people who work with their hands. '.repeat(30);
fs.writeFileSync(path.join(goodDir, 'index.html'), [
  '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
  '<meta name="description" content="Durable everyday gear."><title>Aurora Supply</title><link rel="stylesheet" href="styles.css"></head><body>',
  '<header><nav><a href="index.html">Home</a><button id="cartBtn">Cart</button></nav></header>',
  `<main><section><h1>Aurora Supply</h1><p>${copy}</p><input id="search" aria-label="Search"><button id="filter">Filter</button></section>`,
  '<section><img src="art.svg" alt="Aurora logo"></section></main><script src="app.js"></script></body></html>',
].join('\n'));
fs.writeFileSync(path.join(goodDir, 'art.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
const rules = Array.from({ length: 28 }, (_, i) => `.card-${i}{padding:${i}px;margin:0;border-radius:var(--radius);background:var(--paper)}`).join('\n');
fs.writeFileSync(path.join(goodDir, 'styles.css'), `:root{--ink:#111;--paper:#fff;--brand:#c50;--radius:8px;--gap:16px}\n@media (min-width:720px){main{display:grid;grid-template-columns:1fr 1fr}}\n@keyframes fade{from{opacity:0}to{opacity:1}}\nbutton{transition:transform .2s ease}\n${rules}\n${'main{padding:var(--gap);color:var(--ink);max-width:1200px;margin:0 auto}'.repeat(20)}`);
fs.writeFileSync(path.join(goodDir, 'app.js'), "document.getElementById('cartBtn').addEventListener('click', () => localStorage.setItem('cart', '1'));\n");
const good = await webAudit(goodDir);
assert.equal(good.findings.filter((f) => f.sev === 'high').length, 0, good.text);
assert.ok(good.score >= 90, good.text);
assert.match(good.text, /No structural, content or wiring problems found/);

fs.rmSync(webRoot, { recursive: true, force: true });
fs.rmSync(root, { recursive: true, force: true });
console.log('coding tools tests: passed');
