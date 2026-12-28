// Dance recipes: learned choreography as data (BPM, style, move sequence, notes), replayed by Hana's VRM
// dance engine in roamies/lookvrm.js. This is real procedural full-body animation, not pixel motion capture
// from a video; recipes can be taught by the user, fetched from a described tutorial, or built from a style.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { roamiesRoot, writeJson } from './store.mjs';
import { slugOf } from './skills.mjs';

export const DANCES_DIR = path.join(roamiesRoot(), 'Dances');
export const DANCE_MOVES = ['bounce', 'sway', 'step', 'arms', 'clap', 'disco', 'roof', 'wave', 'spin', 'robot'];
export const DANCE_STYLES = {
  groove: ['bounce', 'sway', 'arms', 'step'], kpop: ['step', 'arms', 'disco', 'spin'],
  hiphop: ['bounce', 'step', 'arms', 'roof'], ballet: ['sway', 'wave', 'spin', 'sway'],
  salsa: ['sway', 'step', 'spin', 'clap'], disco: ['disco', 'roof', 'spin', 'disco'],
  robot: ['robot', 'arms', 'robot', 'spin'], wave: ['wave', 'sway', 'arms', 'spin'],
  cute: ['bounce', 'clap', 'step', 'roof'], breakdance: ['robot', 'spin', 'step', 'bounce'],
};
const STYLE_WORDS = [
  [/k-?pop|idol|tiktok|challenge/, 'kpop'], [/hip.?hop|street|break|house/, 'hiphop'],
  [/ballet|contemp|lyrical|ballroom|waltz/, 'ballet'], [/salsa|latin|tango|bachata|merengue/, 'salsa'],
  [/disco|funk|groove|party/, 'disco'], [/robot|popping|locking/, 'robot'],
  [/wave|waacking|vogue/, 'wave'], [/cute|kawaii|anime|happy|momo/, 'cute'],
];
const DEFAULT_BPM = { groove: 108, kpop: 122, hiphop: 96, ballet: 88, salsa: 104, disco: 118, robot: 104, wave: 100, cute: 126, breakdance: 100 };

const cleanName = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const normStyle = (s) => {
  const t = String(s ?? '').toLowerCase();
  for (const [re, name] of STYLE_WORDS) if (re.test(t)) return name;
  return 'groove';
};
const normMoves = (moves, extraText = '') => {
  const raw = Array.isArray(moves) ? moves : String(moves ?? '').split(/[\s,>|/]+/);
  const out = raw.map((m) => String(m).toLowerCase().trim()).filter((m) => DANCE_MOVES.includes(m));
  if (out.length < 2 && extraText) {
    for (const m of DANCE_MOVES) if (new RegExp(`\\b${m}\\b`, 'i').test(extraText) && !out.includes(m)) out.push(m);
  }
  return out.slice(0, 24);
};
const fileOf = (slug) => path.join(DANCES_DIR, `${slug}.json`);

/** Every learned dance, newest first. */
export function listDances() {
  let names = [];
  try { names = readdirSync(DANCES_DIR).filter((n) => n.endsWith('.json')); } catch { return []; }
  const out = [];
  for (const f of names) {
    try {
      const d = JSON.parse(readFileSync(path.join(DANCES_DIR, f), 'utf8'));
      if (d && d.slug && Array.isArray(d.moves)) out.push(d);
    } catch { /* skip damaged recipes */ }
  }
  return out.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

/** One learned dance by name/slug, or by exact song title (case-insensitive). */
export function findDance(name) {
  const q = slugOf(name);
  if (!q) return null;
  const all = listDances();
  return all.find((d) => d.slug === q || slugOf(d.name) === q) ?? all.find((d) => slugOf(d.song) === q) ?? null;
}

/** Save a learned dance recipe. name: routine name; song: optional song title; moves: ordered move names or text. */
export async function learnDance({ name, song = '', style = '', bpm = null, moves = [], notes = '', source = '', seconds = 24 }) {
  const title = cleanName(name || song || `${normStyle(style)} dance`, 60);
  const slug = slugOf(title);
  if (!slug) throw new Error('A dance needs a short name, like "Sakura Step".');
  const st = normStyle(`${style} ${notes} ${title}`);
  const mv = normMoves(moves, `${notes} ${style}`);
  const list = mv.length >= 2 ? mv : [...(DANCE_STYLES[st] ?? DANCE_STYLES.groove)];
  const bp = bpm == null || bpm === '' ? DEFAULT_BPM[st] ?? 110 : Number(bpm);
  if (!Number.isFinite(bp) || bp < 60 || bp > 190) throw new Error('BPM must be between 60 and 190.');
  const dur = clamp(Number(seconds) || 24, 8, 180);
  const now = Date.now();
  const had = existsSync(fileOf(slug));
  const recipe = { slug, name: title, style: st, song: cleanName(song, 120), bpm: Math.round(bp), moves: list,
    moveBeats: 4, seconds: Math.round(dur), notes: cleanName(notes, 600), source: cleanName(source, 300), learnedAt: now, updatedAt: now };
  await writeJson(fileOf(slug), recipe);
  return { ...recipe, created: !had };
}

/** The recipe to perform: learned routine first (by style/name/song), else a built-in style with optional BPM. */
export function resolveDance({ style = '', song = '', name = '', bpm = null, moves = null, seconds = 24, notes = '' } = {}) {
  const learned = findDance(name) || findDance(style) || (song ? findDance(song) : null)
    || listDances().find((d) => song && d.song && (d.song.toLowerCase().includes(String(song).toLowerCase()) || String(song).toLowerCase().includes(d.song.toLowerCase())));
  const rawStyle = String(style || learned?.style || '').toLowerCase();
  const m = /(\d{2,3})\s*bpm/.exec(rawStyle) || /(\d{2,3})\s*bpm/.exec(String(notes));
  const wantBpm = bpm != null && bpm !== '' ? Number(bpm) : m ? Number(m[1]) : null;
  const st = learned?.style ?? (DANCE_STYLES[slugOf(rawStyle)] ? slugOf(rawStyle) : normStyle(rawStyle || notes));
  const mv = normMoves(moves, `${notes} ${rawStyle}`);
  const base = DANCE_STYLES[st] ?? DANCE_STYLES.groove;
  return {
    style: st, name: learned?.name || cleanName(name || style || 'Dance', 60), song: cleanName(song || learned?.song || '', 120),
    bpm: clamp(Number.isFinite(wantBpm) && wantBpm ? wantBpm : (learned?.bpm ?? DEFAULT_BPM[st] ?? 110), 60, 190),
    moves: mv.length ? mv : (learned?.moves?.length ? learned.moves : base),
    moveBeats: learned?.moveBeats ?? 4, seconds: clamp(Number(seconds) || learned?.seconds || 24, 4, 180), learned: !!learned,
  };
}

/** One line each for the live-state memory and the model. */
export const danceIndex = (list = listDances()) => list.map((d) => `- ${d.slug}: ${d.style}, ${d.bpm} BPM${d.song ? `, song "${d.song}"` : ''}; moves ${d.moves.join(' > ')}${d.notes ? `; notes: ${d.notes}` : ''}`).join('\n');
