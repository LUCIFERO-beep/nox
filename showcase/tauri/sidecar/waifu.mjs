// Waifu touch actions: the desktop Hana's touch and swipe gestures arrive as {type:'waifu_action', action}
// and land here. Every action that opens or controls something goes through the same helpers as the chat
// sidekick (open uses the `open` tool's safety check, ask opens the normal ask bar, stop runs the normal menu
// stop), so touch cannot bypass the app's safety rules.

export const WAIFU_TOUCH_ACTIONS = ['browser', 'search', 'ask', 'stop', 'pat', 'cheek', 'shoulder', 'chest', 'waist', 'hip', 'legs', 'feet', 'dock'];

// Per-body-part tap lines: the touch layer sends one action per zone, and each zone answers in its own way.
export const WAIFU_ZONE_LINES = {
  cheek: ['Hey! No poking my cheek.', 'Eep! My cheek is not a button.', 'Pfft, that tickles, you know.'],
  shoulder: ['Hm? Something on my shoulder?', 'Oh! You startled me.', 'A little tap goes a long way.'],
  chest: ['My heart skipped a beat there.', 'Careful with that, it is fragile.', 'Oh! You nearly got me.'],
  waist: ['Ack! Not the waist, I am ticklish!', 'H-hey! That tickles!', 'Stop it, I cannot breathe!'],
  hip: ['Hands off the skirt, mister.', 'Oh? Feeling bold today.', 'Tsk, keep it polite.'],
  legs: ['Whoa, careful, I will topple over.', 'Hey! I am standing here.', 'Ticklish knees, watch it.'],
  feet: ['Eep, do not poke my shoes.', 'My shoes are not a toy!', 'Hey, watch the hem!'],
};

// Where the browser lands. Google's search page is one URL for both "open the browser" and "search": on a
// blank search page she perches on the search bar; a search query can be typed right into it.
export const WAIFU_SEARCH_URL = 'https://www.google.com/';

const PAT_LINES = [
  'Ehehe, that tickles.',
  'Careful, you will mess up my hair.',
  'Pat pat. I needed that.',
  'Mmm, right there. Thanks.',
];

/**
 * Run one touch action. Dependencies are injected so the dispatch stays testable without a browser.
 * @param {object} o
 * @param {string} o.action one of WAIFU_TOUCH_ACTIONS
 * @param {(url: string) => Promise<any>} o.open open a URL through the sidekick's open tool
 * @param {() => any} o.ask open the normal ask bar (type to ask)
 * @param {() => any} o.stop stop the current reply / voice
 * @param {(text: string, mood?: string) => any} o.say short line from the app
 * @param {(msg: object) => any} o.ui send an overlay UI message
 * @param {() => number} [o.rand] RNG for the pat lines
 * @param {(ms: number) => Promise<any>} [o.wait] delay helper (tests pass an immediate one)
 */
export async function runWaifuAction({ action, open, ask, stop, say, ui, rand = Math.random, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  const name = String(action ?? '').toLowerCase();
  if (!WAIFU_TOUCH_ACTIONS.includes(name)) return { ok: false, error: `Unknown waifu action: ${name || '(empty)'}` };

  if (name === 'browser' || name === 'search') {
    await open(WAIFU_SEARCH_URL);
    // The browser comes forward asynchronously. Wait one beat, then tell the overlay to perch her on the
    // search bar (top centre), so she lands on the browser and not on whatever was open before.
    await wait(700);
    ui({ kind: 'waifu_perch' });
    say(name === 'search' ? 'Search is open. What are we looking for?' : 'Browser is open.', 'happy');
    return { ok: true, action: name, url: WAIFU_SEARCH_URL, perch: true };
  }

  if (name === 'ask') {
    ask();
    return { ok: true, action: name };
  }

  if (name === 'stop') {
    stop();
    return { ok: true, action: name };
  }

  if (name === 'pat') {
    const i = Math.min(PAT_LINES.length - 1, Math.max(0, Math.floor(rand() * PAT_LINES.length)));
    say(PAT_LINES[i], 'happy');
    return { ok: true, action: name, line: PAT_LINES[i] };
  }

  if (Object.hasOwn(WAIFU_ZONE_LINES, name)) {
    const lines = WAIFU_ZONE_LINES[name];
    const i = Math.min(lines.length - 1, Math.max(0, Math.floor(rand() * lines.length)));
    say(lines[i], 'happy');
    return { ok: true, action: name, line: lines[i] };
  }

  // dock: put her back in the default bottom-right corner, off the search bar.
  ui({ kind: 'waifu_dock' });
  return { ok: true, action: name };
}
