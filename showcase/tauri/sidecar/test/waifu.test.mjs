import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runWaifuAction, WAIFU_SEARCH_URL, WAIFU_TOUCH_ACTIONS } from '../waifu.mjs';

const src = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
const calls = () => {
  const log = [];
  return {
    log,
    deps: {
      open: async (url) => { log.push(['open', url]); return 'Opened'; },
      ask: () => log.push(['ask']),
      stop: () => log.push(['stop']),
      say: (text, mood) => log.push(['say', text, mood]),
      ui: (msg) => log.push(['ui', msg]),
      rand: () => 0,
      wait: async () => {},
    },
  };
};

// Every touch action maps to the right sidecar-side operation.
{
  const { log, deps } = calls();
  let r = await runWaifuAction({ ...deps, action: 'browser' });
  assert.deepEqual(r, { ok: true, action: 'browser', url: WAIFU_SEARCH_URL, perch: true });
  assert.deepEqual(log.slice(0, 3), [['open', WAIFU_SEARCH_URL], ['ui', { kind: 'waifu_perch' }], ['say', 'Browser is open.', 'happy']]);
  assert.ok(WAIFU_TOUCH_ACTIONS.includes('browser') && WAIFU_TOUCH_ACTIONS.includes('search'));
}
{
  const { log, deps } = calls();
  const r = await runWaifuAction({ ...deps, action: 'search' });
  assert.equal(r.ok, true);
  assert.equal(r.perch, true);
  assert.deepEqual(log, [['open', WAIFU_SEARCH_URL], ['ui', { kind: 'waifu_perch' }], ['say', 'Search is open. What are we looking for?', 'happy']]);
}
for (const action of ['ask', 'stop']) {
  const { log, deps } = calls();
  const r = await runWaifuAction({ ...deps, action });
  assert.deepEqual(r, { ok: true, action });
  assert.deepEqual(log, [[action]]);
}
{
  const { log, deps } = calls();
  const r = await runWaifuAction({ ...deps, action: 'pat' });
  assert.equal(r.ok, true);
  assert.equal(log.length, 1);
  assert.equal(log[0][0], 'say');
  assert.equal(log[0][2], 'happy');
}
// Every body part has its own tap action and its own spoken line.
for (const action of ['cheek', 'shoulder', 'chest', 'waist', 'hip', 'legs', 'feet']) {
  assert.ok(WAIFU_TOUCH_ACTIONS.includes(action), `${action} is a declared touch action`);
  const { log, deps } = calls();
  const r = await runWaifuAction({ ...deps, action });
  assert.equal(r.ok, true, `${action} ok`);
  assert.equal(r.action, action);
  assert.equal(log.length, 1);
  assert.equal(log[0][0], 'say');
  assert.equal(log[0][2], 'happy');
  assert.ok(r.line && r.line.length > 0, `${action} has a line`);
}
{
  const { log, deps } = calls();
  const r = await runWaifuAction({ ...deps, action: 'dock' });
  assert.deepEqual(r, { ok: true, action: 'dock' });
  assert.deepEqual(log, [['ui', { kind: 'waifu_dock' }]]);
}
{
  const { log, deps } = calls();
  const r = await runWaifuAction({ ...deps, action: 'nope' });
  assert.equal(r.ok, false);
  assert.match(r.error, /Unknown waifu action/);
  assert.deepEqual(log, [], 'unknown actions fail closed');
}
{
  const { log, deps } = calls();
  const r = await runWaifuAction({ ...deps, action: '' });
  assert.equal(r.ok, false);
  assert.deepEqual(log, []);
}

// Wiring: default look is Hana, sidekick imports the touch dispatcher and handles waifu_action.
{
  const side = src('../sidekick.mjs');
  assert.match(side, /import \{ runWaifuAction \} from '\.\/waifu\.mjs';/);
  assert.match(side, /look: 'aizxxen', waifu: true/);
  assert.match(side, /config\.look = 'aizxxen'; config\.waifu = true;/);
  assert.match(side, /m\.type === 'waifu_action'/);
  assert.match(side, /action: m\.action/);
  assert.match(side, /ui\(\{ kind: 'look', look: config\.look \?\? 'aizxxen' \}\)/);
  assert.match(side, /config\.waifu = l === 'aizxxen'/);
}

// Wiring: host.js pins Hana always-visible, handles perch/dock, and guards Esc/summon hides.
{
  const host = src('../../../roamies/host.js');
  for (const s of [
    'waifuOn', 'setWaifu', "m.kind === 'waifu_perch'", "m.kind === 'waifu_dock'",
    'Roamie.host = { send, pin: pinAt, agent: getAgent, waifu: () => waifuOn }',
    'if (a.visible && !waifuOn) a.hide();',
    'if (m.show || !a.visible || waifuOn)',
    'if (a?.visible && !waifuOn) a.hide({ instant: true });',
  ]) assert.ok(host.includes(s), `host.js has ${s}`);
}

// Wiring: desktop loads waifu.js after host.js; gestures send the declared actions.
{
  const html = src('../../../desktop.html');
  const hostAt = html.indexOf('roamies/host.js'), waifuAt = html.indexOf('roamies/waifu.js');
  assert.ok(hostAt > 0 && waifuAt > hostAt, 'waifu.js loads after host.js');
  const js = src('../../../roamies/waifu.js');
  assert.match(js, /type: 'waifu_action', action/);
  for (const a of WAIFU_TOUCH_ACTIONS) assert.ok(js.includes(`'${a}'`), `waifu.js handles ${a}`);
  assert.match(js, /send\('ask'\)/);
  assert.match(js, /send\('browser'\)/);
  assert.match(js, /send\('pat'\)/);
  assert.match(js, /\.zoneAt\(dx, dy\)/, 'waifu.js maps touches to body parts');
  assert.match(js, /lookvrm\?\.react/, 'waifu.js triggers the per-part reaction');
}
// Wiring: full-body VRM has distinct touch zones and a one-shot reaction per zone.
{
  const vrm = src('../../../roamies/lookvrm.js');
  assert.match(vrm, /function zoneAt\(dx, dy\)/);
  assert.match(vrm, /function react\(zone, side\)/);
  for (const z of ['head', 'cheek', 'shoulder', 'chest', 'waist', 'hip', 'legs', 'feet']) {
    assert.ok(vrm.includes(`'${z}'`), `lookvrm.js knows zone ${z}`);
  }
  assert.match(vrm, /R\.lookvrm = \{ draw, zoneAt, react,/, 'lookvrm exposes zoneAt and react');
}
// Listening skills: the sidecar's listen pose carries the mic level into the VRM, which cups a hand to her ear,
// perks at speech onset and draws sound arcs that follow the level.
{
  const agent = src('../../../roamies/agent.js');
  assert.match(agent, /mode: 'listen', heard: lv/, 'agent.js passes the mic level into the listen pose');
  const kit = src('../../../roamies/10-dither.js');
  assert.match(kit, /heard: pose\?\.heard/, 'the drawing state carries heard into the look');
  const vrm = src('../../../roamies/lookvrm.js');
  assert.match(vrm, /listen: \{ on: 0, lv: 0, prev: 0, perk: 0/, 'lookvrm tracks listening state');
  assert.match(vrm, /const heard = clamp\(Number\(st\.heard\)/, 'lookvrm reads the mic level');
  assert.match(vrm, /ls\.perk = 1; ls\.lastPerk = ls\.clock;/, 'speech onset fires the perk');
  assert.match(vrm, /sound arcs at her cupped ear/, 'listening arcs are drawn');
  assert.match(vrm, /tg\.rLow = lerp\(tg\.rLow, -2\.92/, 'hand cupped to ear pose');
  assert.match(vrm, /tg\.happy = Math\.max\(tg\.happy, 0\.10 \* e \+ 0\.14 \* lPerk \* e\)/, 'listen expressions follow the level');
}
// Wiring: Hana's portrait is the VRM from the waifu webpage (lookvrm.js), not the old Girl2 glb or the sprite.
{
  const people = src('../../../roamies/people.js');
  const vrmAt = people.indexOf("R.lookvrm && R.lookvrm.draw");
  assert.ok(vrmAt > 0, 'people.js draws Hana with R.lookvrm');
  assert.ok(vrmAt < people.indexOf("R.lookfull && R.lookfull.draw"), 'lookvrm is tried before the sprite fallback');
  const vrm = src('../../../roamies/lookvrm.js');
  assert.match(vrm, /aizxxen-art\/hana\.vrm/, 'lookvrm loads the waifu webpage model');
  assert.match(vrm, /vrm-bundle\.js/, 'lookvrm loads the bundled three-vrm runtime');
  const desktop = src('../../../desktop.html');
  const panel = src('../../../panel/index.html');
  for (const [name, html] of [['desktop.html', desktop], ['panel/index.html', panel]]) {
    assert.match(html, /lookvrm\.js/, `${name} loads lookvrm.js`);
    assert.doesNotMatch(html, /lookhana\.js/, `${name} no longer loads the old glb renderer`);
    assert.ok(html.indexOf('lookvrm.js') > html.indexOf('people.js'), `${name} loads lookvrm.js after people.js`);
  }
  assert.match(panel, /lookvrm\.js[\s\S]*10-dither\.js/, 'panel loads lookvrm.js before the dither kit boots');
  assert.match(src('../../../panel/panel.js'), /id === 'aizxxen' \? liveHana\(/, 'Hana Appearance tile uses liveHana');
  for (const p of ['../../../roamies/aizxxen-art/hana.vrm', '../../../roamies/vrm-bundle.js']) {
    assert.ok(existsSync(fileURLToPath(new URL(p, import.meta.url))), `${p} exists`);
  }
}
console.log('waifu tests: passed');
