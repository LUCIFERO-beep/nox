// Hana waifu touch layer. The desktop overlay's canvas drag handler is bypassed while Hana is the
// active look, and pointer gestures on her body become waifu_action messages to the sidecar:
//   tap a body part          -> that part's own reaction (head pat, cheek, shoulder, chest, waist, hip, legs, feet)
//   body double tap          -> browser (open browser and perch on the search bar)
//   swipe up                 -> search  (open search and perch on the search bar)
//   swipe right              -> ask     (open the ask bar)
//   swipe down               -> stop    (stop the current reply / voice)
//   swipe left / dock action -> dock    (back to the bottom-right corner)
//   long press               -> ask
// Only active when host.js has waifu mode on (look === 'aizxxen').
(() => {
  const ZONE_ACTIONS = ['head', 'cheek', 'shoulder', 'chest', 'waist', 'hip', 'legs', 'feet'];
  const ACTIONS = ['browser', 'search', 'ask', 'stop', 'pat', 'dock', ...ZONE_ACTIONS.filter((z) => z !== 'head')];
  const ZONE_SEND = { head: 'pat', cheek: 'cheek', shoulder: 'shoulder', chest: 'chest', waist: 'waist', hip: 'hip', legs: 'legs', feet: 'feet' };
  const TAP_SLOP = 26;
  const DOUBLE_TAP_MS = 320;
  const LONG_PRESS_MS = 560;
  let press = null, pendingTap = null;

  const host = () => window.Roamie?.host;
  const send = (action) => {
    if (!ACTIONS.includes(action)) return false;
    const h = host();
    if (!h?.send) return false;
    h.send({ type: 'waifu_action', action });
    return true;
  };
  const isStage = (target) => target && target.tagName === 'CANVAS';

  const cancelPending = () => { if (pendingTap) { clearTimeout(pendingTap); pendingTap = null; } };
  const endPress = () => {
    if (press?.timer) clearTimeout(press.timer);
    press = null;
  };

  const onDown = (e) => {
    const h = host();
    if (!h?.waifu?.() || (e.button != null && e.button !== 0) || !isStage(e.target)) return;
    const a = h.agent?.();
    if (!a?.visible) return;
    const p = a.pos;
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    const vrm = window.Roamie?.lookvrm;
    let zone = vrm?.zoneAt ? vrm.zoneAt(dx, dy) : null;
    if (!zone) {
      if (Math.hypot(dx, dy) > p.r * 1.55) return;
      zone = dy < -p.r * 0.1 ? 'head' : 'chest';
    }
    const side = dx < 0 ? -1 : 1;

    // Capture before core.js sees the press so Hana does not get flung while she is touch-driven.
    e.preventDefault();
    e.stopImmediatePropagation();
    const now = performance.now();
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, t: now, zone, side, done: false, timer: null, double: false };
    // A second press inside the double-tap window cancels the pending single-tap reaction (head pats stay pats).
    if (zone !== 'head' && pendingTap && now - pendingTap.at <= DOUBLE_TAP_MS) {
      clearTimeout(pendingTap.timer);
      press.double = true;
    }
    try { e.target.setPointerCapture?.(e.pointerId); } catch { /* pointer capture is optional */ }
    press.timer = setTimeout(() => {
      if (!press || press.done) return;
      press.done = true;
      send('ask');
    }, LONG_PRESS_MS);
  };

  const onMove = (e) => {
    if (!press || e.pointerId !== press.id || press.done) return;
    const dx = e.clientX - press.x, dy = e.clientY - press.y;
    if (Math.hypot(dx, dy) < TAP_SLOP) return;
    press.done = true;
    if (press.timer) clearTimeout(press.timer);
    const action = Math.abs(dx) > Math.abs(dy)
      ? (dx > 0 ? 'ask' : 'dock')
      : (dy < 0 ? 'search' : 'stop');
    send(action);
  };

  const onUp = (e) => {
    if (!press || e.pointerId !== press.id) return;
    const p = press, dx = e.clientX - p.x, dy = e.clientY - p.y;
    const quick = performance.now() - p.t < LONG_PRESS_MS;
    endPress();
    if (p.done || !quick || Math.hypot(dx, dy) >= TAP_SLOP) return;

    const action = ZONE_SEND[p.zone] || 'pat';
    if (action === 'pat') { cancelPending(); window.Roamie?.lookvrm?.react?.('head', p.side); send('pat'); return; }
    if (p.double) { cancelPending(); send('browser'); return; }
    cancelPending();
    const tap = p;
    // React on the spot (no sidecar round trip); the sidecar's line follows once the double-tap window closes.
    window.Roamie?.lookvrm?.react?.(tap.zone, tap.side);
    pendingTap = { at: tap.t, timer: setTimeout(() => { pendingTap = null; send(action); }, DOUBLE_TAP_MS) };
  };

  const onCancel = () => { endPress(); };

  addEventListener('pointerdown', onDown, true);
  addEventListener('pointermove', onMove, true);
  addEventListener('pointerup', onUp, true);
  addEventListener('pointercancel', onCancel, true);
  addEventListener('blur', onCancel);

  window.RoamieWaifu = { actions: ACTIONS.slice(), zones: ZONE_ACTIONS.slice(), act: send };
})();
