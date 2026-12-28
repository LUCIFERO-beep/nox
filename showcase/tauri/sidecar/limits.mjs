// Unavailable models: when a platform says "you've hit your limit", or its sign-in or key stopped working, or it can't
// be reached, or the model is gone from the account, the app notes it, moves to the next model they set up (the one
// for the job, then the default, then up to two backups, in order, skipping any on an unavailable platform), and goes
// back when it's free again. Pure pieces here; the turn itself is handled in sidekick.mjs (the failed request is
// retried on the next model, with a handoff note).

const MIN = 60_000, HOUR = 60 * MIN;
// How long a platform is left alone when the error doesn't say when it resets.
export const COOLDOWN = { limit: 5 * MIN, credit: 60 * MIN, busy: 2 * MIN, auth: 10 * MIN, missing: 30 * MIN, down: 2 * MIN };

const CREDIT = /insufficient[_ ]quota|credit balance|billing|payment required|\b402\b|out of credits?/i;
// Gemini's rate limits mention billing too (#144): those are limits, not an empty account.
const GEMINI_LIMIT = /^(?![^]*insufficient_quota)[^]*check your plan and billing details/i; // OpenAI's empty account says it too, with insufficient_quota
const LIMIT = /usage.?limit|rate.?limit|\b429\b|too many requests|limit (?:has been |was )?(?:reached|exceeded|hit)|hit your (?:usage )?limit|you(?:'ve| have) (?:reached|hit)|exceeded (?:your|the) (?:current )?(?:quota|limit)|quota|resource.?exhausted|tokens? per (?:minute|day)|requests? per (?:minute|day)/i;
const BUSY = /overloaded|\b529\b|\b503\b|service unavailable|at capacity|capacity/i;
// Not a limit, but the platform can't be used right now.
const AUTH = /\b40[13]\b|unauthori[sz]ed|forbidden|invalid[_ ](?:x-)?api[_ -]?key|authentication|not signed in|signed out|token (?:has )?expired|expired token|permission denied/i;
const MISSING = /\b404\b|model[_ ]not[_ ]found|does not exist|no such model|unknown model|unsupported model|not (?:available|supported) (?:on|for|with) (?:your|this)|no longer (?:available|supported)/i;
const DOWN = /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|fetch failed|network error|socket hang up|\b50[024]\b|bad gateway|gateway time-?out|internal server error/i;

// Each error in the chain as text, with the fields that carry the news (status, code…).
function textOf(err) {
  if (err == null) return '';
  if (typeof err !== 'object') return String(err);
  const parts = [];
  for (let e = err, n = 0; e != null && n < 4; e = e.cause, n++) {
    if (typeof e !== 'object') { parts.push(String(e)); break; }
    parts.push(`${e.message ?? ''} ${['status', 'statusCode', 'code', 'reason', 'type'].map((k) => (e[k] != null && typeof e[k] !== 'object' ? `${k}=${e[k]}` : '')).join(' ')}`);
  }
  return parts.join(' <- ');
}

const UNIT = (u) => (/^h/i.test(u) ? HOUR : /^m(?!s|illi)/i.test(u) ? MIN : /^(ms|milli)/i.test(u) ? 1 : 1000);

/** When the platform says it resets (epoch ms), or null: a retry-after header, "try again in 20 minutes", "resets 3pm". */
export function resetAt(err, text, now = Date.now()) {
  const h = err?.headers ?? err?.response?.headers;
  const ra = (typeof h?.get === 'function' ? h.get('retry-after') : h?.['retry-after']) ?? err?.retryAfter;
  if (ra != null && ra !== '') {
    const n = Number(ra);
    if (Number.isFinite(n)) return now + n * 1000;
    const d = Date.parse(String(ra));
    if (Number.isFinite(d)) return d;
  }
  let m = /try again in (\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?)\b/i.exec(text);
  if (m) return now + Number(m[1]) * UNIT(m[2]);
  m = /(?:please )?retry in (\d+(?:\.\d+)?)\s*(ms|s|m|h)\b/i.exec(text); // Gemini: "Please retry in 37.5s."
  if (m) return now + Number(m[1]) * UNIT(m[2]);
  m = /retry[- ]after[:=\s]+(\d+)/i.exec(text);
  if (m) return now + Number(m[1]) * 1000;
  m = /resets?\s+in\s+(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)\b/i.exec(text);
  if (m) return now + Number(m[1]) * UNIT(m[2]);
  m = /resets?\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(text);
  if (m) {
    let hr = Number(m[1]); const min = Number(m[2] ?? 0), ap = m[3]?.toLowerCase();
    if (hr <= 24 && min < 60 && (ap || m[2] || hr > 12)) {
      if (ap === 'pm' && hr < 12) hr += 12;
      if (ap === 'am' && hr === 12) hr = 0;
      const d = new Date(now); d.setHours(hr % 24, min, 0, 0);
      if (d.getTime() <= now) d.setDate(d.getDate() + 1);
      return d.getTime();
    }
  }
  return null;
}

/**
 * Does this error mean the model can't be used for now? { kind, until } or null for any other error. kind: 'limit' and
 * 'credit' (their quota: `until` is when it resets), 'busy' (overloaded), 'auth' (sign-in or key not working),
 * 'missing' (that model isn't on the account), 'down' (can't be reached). until: epoch ms, kept between 30 s and a day.
 */
export function limitFrom(err, now = Date.now()) {
  const text = textOf(err);
  if (!text) return null;
  const kind = GEMINI_LIMIT.test(text) ? 'limit' : CREDIT.test(text) ? 'credit' : LIMIT.test(text) ? 'limit' : BUSY.test(text) ? 'busy' : AUTH.test(text) ? 'auth' : MISSING.test(text) ? 'missing' : DOWN.test(text) ? 'down' : null;
  if (!kind) return null;
  const at = resetAt(err, text, now) ?? now + COOLDOWN[kind];
  return { kind, until: Math.min(now + 24 * HOUR, Math.max(now + 30_000, at)) };
}

/** Why, in a few words, for telling the user (and the model taking over). */
export const becauseOf = (kind) => ({
  limit: 'it has reached its usage limit', credit: "its account is out of credit", busy: "it's overloaded",
  auth: "its sign-in or key isn't working", missing: "that model isn't available on the account", down: "it can't be reached",
}[kind] ?? 'it is unavailable');
/** Is it the user's quota (their limit, or out of credit) as opposed to a platform fault? */
export const isQuota = (kind) => kind === 'limit' || kind === 'credit';

/** The platforms (key: the provider) and single models (key: 'provider:model') that can't be used now, until when. */
export function createLimits({ now = () => Date.now() } = {}) {
  const until = new Map(), kinds = new Map();
  const live = () => { const t = now(); for (const [k, v] of until) if (v <= t) { until.delete(k); kinds.delete(k); } };
  return {
    mark(key, ms, kind = 'limit') { if (ms >= (until.get(key) ?? 0)) { until.set(key, ms); kinds.set(key, kind); } },
    isLimited(key) { live(); return until.has(key); },
    until(key) { live(); return until.get(key) ?? null; },
    kind(key) { live(); return kinds.get(key) ?? null; },
    clear(key) { until.delete(key); kinds.delete(key); },
    list() { live(); return [...until].map(([key, ms]) => ({ key, until: ms, kind: kinds.get(key) })); },
    /** { until, kind } for a pick ({ provider, spec }) that's unavailable (its model first, else its platform), or null. */
    infoFor(p) { live(); const key = until.has(p.spec) ? p.spec : until.has(p.provider) ? p.provider : null; return key ? { key, until: until.get(key), kind: kinds.get(key) } : null; },
  };
}

// Gemini's free tier meters input tokens per model per minute (GenerateContentInputTokensPerModelPerMinute): a 429
// on one model says nothing about the others. Preferred order, fast tool models first; the free-tier probe against
// the live API showed the paid-only/retired ones below answer 429 limit 0 or 404, so they are never rotation targets.
export const GEMINI_MODEL_ORDER = [
  'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite-preview', 'gemini-3-flash-preview',
  'gemini-flash-lite-latest', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.6-flash', 'gemini-4-hydrogen',
];
// Coding and design work starts on the strongest free Gemini flash models rather than the lite chat default, then
// falls back through the rest of the free rotation. All of these answered 200 on the free-tier probe.
export const GEMINI_AGENT_ORDER = [
  'gemini-3-flash-preview', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-flash-latest',
  'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite-preview', 'gemini-flash-lite-latest',
];
export const GEMINI_NO_FREE = new Set([
  'gemini-4-carbon', 'gemini-4-neon', 'gemini-3.1-pro-preview', 'gemini-3.1-pro-preview-customtools', 'gemini-2.5-pro',
  'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-flash-image', 'gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts',
]);

/** The Gemini models to try after `current`: the preferred order minus `current`, then any other free-tier runnable id. */
export function geminiRotation(current, runnableIds, order = GEMINI_MODEL_ORDER) {
  const ids = (runnableIds ?? []).filter((id) => typeof id === 'string' && id && !GEMINI_NO_FREE.has(id));
  const have = new Set(ids.filter((id) => id !== current));
  const out = order.filter((id) => have.has(id));
  const seen = new Set([...out, current]);
  for (const id of ids) if (!seen.has(id)) { seen.add(id); out.push(id); }
  return out;
}

/** Which failure record a limit belongs to: one model for Gemini rate limits and any missing model; else provider. */
export function limitKey(provider, model, kind) {
  if (kind === 'missing') return `${provider}:${model}`;
  if (provider === 'gemini' && kind !== 'auth' && kind !== 'credit' && kind !== 'down') return `${provider}:${model}`;
  return provider;
}

/** How long (ms) until the first pick in `order` is free again; Infinity if none is on a short quota limit. */
export function nextFreeIn(order, limits, now = Date.now()) {
  let best = Infinity;
  const seen = new Set();
  for (const p of order) {
    if (!p || seen.has(p.spec)) continue;
    seen.add(p.spec);
    const info = limits.infoFor(p);
    if (!info) return 0;
    if (info.kind === 'limit') best = Math.min(best, Math.max(0, info.until - now));
  }
  return best;
}

/** The first of `order` (picks with a provider) whose platform is free; `skipped` are the limited ones before it. */
export function firstFree(order, limits) {
  const seen = new Set(), skipped = [];
  for (const p of order) {
    if (!p || seen.has(p.spec)) continue;
    seen.add(p.spec);
    if (limits.isLimited(p.provider) || limits.isLimited(p.spec)) { skipped.push(p); continue; }
    return { pick: p, skipped };
  }
  return { pick: null, skipped };
}

/** "4:10 pm", or "tomorrow 9:00 am" past midnight: for telling the user when it resets. */
export function untilWords(ms, now = Date.now()) {
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms), n = new Date(now);
  const h = d.getHours() % 12 || 12, t = `${h}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`;
  const sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  return sameDay ? t : `tomorrow ${t}`;
}
