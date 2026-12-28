// AIZXXEN companion model: the AI's own appearance, cut from her reference portrait (silver-lavender flowing
// hair, sapphire eyes, blue hair-pin, ice-blue gown with white lace, crystal flower choker, sakura night).
// R.lookfull.draw(ctx, x, y, radius, st, level, pen) fits her whole figure in a 3.1 * radius tall box centred
// on (x, y). It returns false until the sprite has loaded (or in pen mode), so people.js falls back to the
// drawn portrait (look3d.js) in the meantime.
// Feelings and actions: breathing, idle sway, gaze-led lean, listening tilt, thinking tilt, talking bob, hops
// and shakes for the sidekick's acts (wave, hype, motivate, remind, upset); sakura petals, ice-blue aura,
// twinkling stars and hearts when she is happy, a tear and trembling when she is sad, orbiting stars when
// dizzy, drifting z's when sleepy, a "!" pop when surprised. Reduced motion holds her still.
(() => {
  const R = (window.Roamie = window.Roamie || {});
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ASPECT = 0.7641; // sprite width / height (978 x 1280)

  const img = new Image();
  img.decoding = 'async';
  let ready = false, failed = false;
  img.onload = () => { ready = true; };
  img.onerror = () => { failed = true; };
  try {
    let base = '';
    if (typeof document !== 'undefined') {
      const cs = document.currentScript;
      if (cs && cs.src) base = cs.src.replace(/[^/]*$/, '');
      else base = location.href.replace(/[^/]*$/, '');
      if (base && base[0] !== '/' && !/^[a-z]+:\/\//i.test(base) && !/^file:/i.test(base)) base = location.href.replace(/[^/]*$/, '') + base;
    }
    img.src = base + 'aizxxen-art/aizxxen-full.webp';
  } catch (_) { failed = true; }

  // ---------- little particles (local space: x right, y down, a 100-unit box for every 1.0 of radius)
  function star4(c, x, y, r, rot, color, alpha) {
    c.save(); c.globalAlpha *= alpha; c.translate(x, y); c.rotate(rot); c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8, rr = i % 2 ? r * 0.24 : r;
      c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
    }
    c.closePath(); c.fill(); c.restore();
  }
  function heart(c, x, y, r, color, alpha) {
    c.save(); c.globalAlpha *= alpha; c.translate(x, y); c.scale(r / 10, r / 10); c.fillStyle = color;
    c.beginPath(); c.moveTo(0, 8); c.bezierCurveTo(-12, -1, -8, -11, 0, -4); c.bezierCurveTo(8, -11, 12, -1, 0, 8); c.closePath(); c.fill();
    c.restore();
  }
  // a sakura petal: notch at the wide tip, tapering to the stem
  function petal(c, x, y, r, rot, color, alpha, flip) {
    c.save(); c.globalAlpha *= alpha; c.translate(x, y); c.rotate(rot); c.scale(flip ? -1 : 1, 1); c.fillStyle = color;
    c.beginPath(); c.moveTo(0, -r);
    c.bezierCurveTo(r * 0.95, -r * 0.75, r * 0.95, r * 0.35, r * 0.12, r * 0.92);
    c.lineTo(0, r * 0.72); c.lineTo(-r * 0.12, r * 0.92);
    c.bezierCurveTo(-r * 0.95, r * 0.35, -r * 0.95, -r * 0.75, 0, -r);
    c.closePath(); c.fill(); c.restore();
  }
  function glow(c, x, y, r, col, alpha) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col); g.addColorStop(0.55, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.save(); c.globalAlpha *= alpha; c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.restore();
  }
  function drop(c, x, y, r, color, alpha) {
    c.save(); c.globalAlpha *= alpha; c.fillStyle = color; c.translate(x, y);
    c.beginPath(); c.moveTo(0, -r); c.bezierCurveTo(r * 0.9, r * 0.1, r * 0.85, r, 0, r); c.bezierCurveTo(-r * 0.85, r, -r * 0.9, r * 0.1, 0, -r); c.closePath(); c.fill();
    c.restore();
  }

  // f != 1 resizes the whole composition for roomy canvases (desktop buddy, setup guide).
  function paint(c, st, level, radius, f) {
    const t = st.reduced ? 0 : (st.t || 0);
    const lx = clamp(st.look?.[0] ?? 0, -1, 1), ly = clamp(st.look?.[1] ?? 0, -1, 1);
    const mode = st.mode || null, act = st.act || null, actA = st.actA || 0;
    const happy = clamp(st.happy || 0, 0, 1), sleepy = clamp(st.sleepy || 0, 0, 1);
    const dizzy = clamp(st.dizzy || 0, 0, 1), wide = clamp(st.wide || 0, 0, 1);
    const mouth = st.mouth || null, brow = st.brow || null;
    const dur = act === 'hype' ? 2.8 : act === 'upset' ? 3.4 : 3.1;
    const env = (name) => (act === name ? clamp(actA * 7, 0, 1) * clamp((dur - actA) * 7, 0, 1) : 0);
    const waveOn = env('wave'), hypeOn = env('hype'), pointOn = env('remind'), fistOn = env('motivate'), upsetOn = env('upset');
    const thrilled = clamp(Math.max(happy, hypeOn, env('motivate'), mouth === 'grin' ? 0.8 : 0), 0, 1);
    const sad = clamp(Math.max(upsetOn, mouth === 'frown' || brow === 'angry' ? 0.75 : 0), 0, 1) * (1 - thrilled);
    const surprised = clamp(Math.max(wide > 0.55 ? 0.7 : 0, mouth === 'shout' ? 0.9 : 0), 0, 1) * (1 - thrilled);
    const talkOn = mode === 'talk' ? clamp(level || 0, 0, 1) : 0;
    const listen = mode === 'listen', think = mode === 'think';

    // work in a 100-unit grid (base figure height 310 units, width 310 * ASPECT), then scale to radius and room factor
    const k = radius / 100;
    c.save();
    if (f && f !== 1) c.scale(f, f);

    // ---- backdrop aura: ice-blue core, sakura pink bloom, periwinkle rim; warms to gold-white when thrilled,
    //      cools to steel blue when sad
    const auraR = 126 + 7 * Math.sin(t * 1.1) + 12 * thrilled - 8 * sad;
    const g = c.createRadialGradient(0, -14, 4, 0, -14, auraR);
    const hot = sad > 0.3 ? `rgba(120,170,230,${0.30 + 0.10 * sad})` : `rgba(190,236,255,${0.32 + 0.14 * thrilled})`;
    g.addColorStop(0, hot);
    g.addColorStop(0.36, `rgba(255,158,206,${0.22 + 0.10 * thrilled - 0.12 * sad})`);
    g.addColorStop(0.68, 'rgba(128,142,255,0.12)');
    g.addColorStop(1, 'rgba(128,142,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(0, -14, auraR, 0, TAU); c.fill();

    // drifting bokeh lights behind her
    if (!st.reduced) {
      for (let i = 0; i < 6; i++) {
        const a = i * 1.31 + t * (0.14 + i * 0.025), rx = 74 + (i % 3) * 12, ry = 84 + (i % 2) * 10;
        const bx = Math.cos(a) * rx, by = -34 + Math.sin(a) * ry - ((t * 6 + i * 41) % 52);
        glow(c, bx, by, 11 + (i % 2) * 5, i % 2 ? 'rgba(176,228,255,0.85)' : 'rgba(255,168,206,0.82)', 0.18 + 0.07 * (i % 3));
      }
    }

    // ---- sakura petals drifting down around her (behind the figure)
    const petals = [[-118, 0.50, 11, '#ffc3da', 0.5], [112, 0.38, 10, '#ffd7e6', 1.9], [-84, 0.62, 8, '#ffb0cf', 3.1], [96, 0.55, 9, '#ffe3ee', 4.2], [-132, 0.44, 7, '#c8e6ff', 5.0], [130, 0.66, 8, '#ffd0e3', 0.9], [-48, 0.74, 7, '#ffe9f2', 2.6], [58, 0.47, 7, '#ffc6dc', 5.6]];
    for (let i = 0; i < petals.length; i++) {
      const [px, sp, pr, col, ph] = petals[i];
      const fall = st.reduced ? 0.35 : ((ph * 0.13 + t * sp * 0.18) % 1 + 1) % 1;
      const py = -196 + fall * 330;
      const wob = Math.sin((st.reduced ? 0 : t * 1.1) + ph * 2.1 + i) * (st.reduced ? 0 : 10) + px * 0.08 * Math.sin(fall * 5 + ph);
      const px2 = px + wob;
      const alpha = Math.sin(fall * Math.PI) * (0.78 + 0.2 * thrilled) * (1 - 0.45 * sad);
      if (alpha < 0.03) continue;
      petal(c, px2, py, pr, (st.reduced ? 0.4 : t * sp + ph) * 1.0 + Math.sin(t * 0.9 + ph) * 0.5, col, alpha, (i % 2) === 0);
    }

    // twinkling stars around her silhouette (mostly outside the hair so they read against the dark app theme)
    const spark = [[-128, -132, '#e4f5ff'], [122, -150, '#ffd0e2'], [134, -62, '#c4d6ff'], [-136, -52, '#bfeaff'], [100, -186, '#fff7e4'], [-86, -176, '#ffe0ee'], [-148, -96, '#dff1ff'], [148, -112, '#ffd9e8'], [64, -196, '#eef8ff'], [-58, -198, '#ffd4e6']];
    for (let i = 0; i < spark.length; i++) {
      const [sx, sy, col] = spark[i];
      const tw = 0.3 + 0.7 * Math.abs(Math.sin(t * 1.25 + i * 1.7));
      const drift = st.reduced ? 0 : Math.sin(t * 0.8 + i) * 3;
      star4(c, sx, sy + drift, (i % 2 ? 5 : 7.5) * (0.7 + 0.3 * tw) + 1.5 * thrilled + 2 * hypeOn + 2 * surprised, t * 0.4 + i, col, tw * 0.92 * (1 - 0.5 * sad));
    }
    // little hearts floating up when she is happy, cheering or motivated
    if (thrilled > 0.25 && !st.reduced) {
      for (let i = 0; i < 5; i++) {
        const ph = ((t * 0.42 + i * 0.23) % 1 + 1) % 1;
        const hx = [-104, 100, -70, 84, -16][i] + Math.sin(t * 1.6 + i * 2) * 6, hy = -70 - ph * 104;
        const fade = Math.sin(ph * Math.PI) * thrilled;
        heart(c, hx, hy, 6 + (i % 2) * 2.5, i % 2 ? '#ff7fae' : '#9fd8ff', fade * 0.92);
      }
    }
    // action accents around the figure: star burst ring when hyped or motivated
    if (hypeOn > 0.05 || fistOn > 0.05) {
      for (let i = 0; i < 8; i++) {
        const a = i * (TAU / 8) + t * 1.4, r = 104 + 10 * Math.sin(t * 8 + i);
        star4(c, Math.cos(a) * r * 0.95, -40 + Math.sin(a) * r * 1.08, 5 + 3 * (hypeOn + fistOn), -t * 2 + i, i % 2 ? '#fff3c4' : '#ffd0e4', clamp(hypeOn + fistOn, 0, 1) * 0.9);
      }
    }
    if (waveOn > 0.05) {
      // a cheeky arc of sparkles over her raised side when she waves
      for (let i = 0; i < 6; i++) {
        const a = -0.55 + i * 0.34 + 0.16 * Math.sin(t * 6), r = 112 + 8 * Math.sin(t * 5 + i);
        star4(c, Math.cos(a) * r, -102 + Math.sin(a) * r * 0.78, 4.8 + 2 * Math.sin(t * 9 + i), t * 1.5 + i, i % 2 ? '#e8f7ff' : '#ffe0ee', waveOn * 0.9);
      }
    }
    if (pointOn > 0.05) {
      glow(c, 80, -140, 22, 'rgba(190,235,255,0.9)', 0.44 * pointOn);
      star4(c, 80, -140, 8 + 2 * Math.sin(t * 8), t, '#f2fbff', pointOn);
    }
    // ---- her body: pivot at the hem, bottom of the figure at y = +146 units
    const feetY = 146, H = 310, W = H * ASPECT, top = -164;
    let rot = 0.014 * Math.sin(t * 1.25) + 0.03 * lx;
    let dx = lx * 2.2 + 1.2 * Math.sin(t * 0.7);
    let hop = 0, sx = 1, sy = 1;
    if (!st.reduced) {
      const breathe = Math.sin(t * 1.75);
      sy *= 1 + 0.008 * breathe; sx *= 1 - 0.006 * breathe;
      hop -= 1.4 * (0.5 + 0.5 * Math.sin(t * 1.75 + 0.7));
    }
    if (listen) rot += 0.03;                       // leans in
    else if (think) { rot -= 0.032; dx -= 1.2; }   // tilts away, pondering
    else if (mode === 'talk') { rot += 0.012 * Math.sin(t * 9) * (0.4 + talkOn); hop -= 1.2 * talkOn; }
    rot += 0.018 * happy;
    if (sleepy > 0.5) { rot += 0.022 * Math.sin(t * 0.8); hop += 1.2; sy *= 0.985; }
    if (sad > 0.01) { sy *= 1 - 0.02 * sad; rot -= 0.022 * sad; dx -= 0.8 * sad; }
    // acts
    if (waveOn > 0.01) { hop -= Math.abs(Math.sin(t * 5.2)) * 7 * waveOn; rot += 0.055 * Math.sin(t * 3.6) * waveOn; dx += 2.6 * waveOn; }
    if (hypeOn > 0.01) { hop -= Math.abs(Math.sin(t * 7.6)) * 13 * hypeOn; rot += 0.03 * Math.sin(t * 7.6) * hypeOn; }
    if (fistOn > 0.01) { hop -= Math.abs(Math.sin(t * 6.2)) * 9 * fistOn; rot += 0.022 * Math.sin(t * 6.2) * fistOn; }
    if (pointOn > 0.01) { rot -= 0.022 * pointOn; dx += 1.6 * pointOn; }
    if (upsetOn > 0.01) { dx += 2 * Math.sin(t * 36) * upsetOn; rot -= 0.03 * upsetOn; hop -= 1.2 * upsetOn; }
    if (sad > 0.01 && !upsetOn) dx += 0.5 * Math.sin(t * 31) * sad;         // a small tremble
    if (dizzy > 0.3) { rot += 0.03 * Math.sin(t * 3.3) * dizzy; dx += 1.6 * Math.sin(t * 2.6) * dizzy; }
    if (surprised > 0.05) { hop -= 4.5 * surprised * (st.reduced ? 0.4 : 0.5 + 0.5 * Math.abs(Math.sin(t * 9))); }

    const pulse = 1 + (thrilled > 0.05 && !st.reduced ? 0.006 * Math.sin(t * 7.5) * thrilled : 0);
    c.save();
    c.translate(dx, feetY + hop);
    c.rotate(rot);
    c.scale(sx * pulse, sy * pulse);
    // cool silver-blue rim glow behind the cut-out, then the sprite itself
    c.save();
    c.shadowColor = sad > 0.3 ? 'rgba(120,170,255,0.45)' : `rgba(174,222,255,${0.55 + 0.2 * thrilled})`;
    c.shadowBlur = 13 * k * (f || 1) + 4;
    if (sad > 0.3) c.filter = 'saturate(0.86)';
    c.drawImage(img, -W / 2, top - feetY, W, H);
    c.restore();
    c.restore();

    // a star glint at her blue flower hair-pin
    if (!st.reduced) {
      const gl = Math.max(0, Math.cos(t * 1.3 + 1)) ** 10;
      if (gl > 0.05) star4(c, -18 + dx * 0.4, -131 + hop, 4 + 8 * gl, t * 0.6, '#f4fbff', gl * 0.95);
    }

    // ---- feeling marks drawn in front
    // sad: a tear sliding down her cheek, and a little storm puff above her head
    if (sad > 0.05) {
      const tp = st.reduced ? 0.4 : (t * 0.42) % 1;
      drop(c, 29 + dx, -96 + hop + tp * 28, 5.2, '#bfe6ff', sad * Math.sin(tp * Math.PI) * 0.95);
      drop(c, 29 + dx, -96 + hop + tp * 28, 1.9, '#ffffff', sad * Math.sin(tp * Math.PI) * 0.8);
      c.save(); c.globalAlpha *= sad * 0.9; c.translate(-78 + dx * 0.5, -160 + hop * 0.5 - 3 * Math.sin(t * 3)); c.fillStyle = '#9fb4d8';
      c.beginPath(); c.arc(-9, 2, 9, 0, TAU); c.arc(0, -4, 11, 0, TAU); c.arc(10, 2, 9, 0, TAU); c.rect(-9, 2, 19, 8); c.fill(); c.restore();
    }
    // dizzy: a ring of little stars circling her head
    if (dizzy > 0.3 && !st.reduced) {
      for (let i = 0; i < 4; i++) {
        const a = t * 4.2 + i * (TAU / 4);
        star4(c, Math.cos(a) * 66, -136 + Math.sin(a) * 12, 6 + 1.5 * Math.sin(a), a, i % 2 ? '#fff3b0' : '#ffd0e2', dizzy * (0.55 + 0.45 * Math.sin(a)));
      }
    }

    // surprised: a bright "!" pop over her shoulder
    if (surprised > 0.05) {
      const pop = 1 + 0.16 * (st.reduced ? 0 : Math.sin(t * 14));
      c.save(); c.globalAlpha *= surprised; c.translate(88 + dx * 0.5, -156 + hop * 0.5); c.scale(pop, pop); c.rotate(0.12);
      c.fillStyle = '#e8f7ff'; c.strokeStyle = 'rgba(120,170,255,0.95)'; c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(-5, -20); c.lineTo(5, -20); c.lineTo(2.4, 0); c.lineTo(-2.4, 0); c.closePath(); c.fill(); c.stroke();
      c.beginPath(); c.arc(0, 9, 4, 0, TAU); c.fill(); c.stroke(); c.restore();
    }
    // sleepy: drifting z's
    if (sleepy > 0.45) {
      c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#dff1ff';
      for (let i = 0; i < 3; i++) {
        const ph = st.reduced ? (0.25 + i * 0.25) : ((t * 0.32 + i * 0.33) % 1 + 1) % 1;
        const zs = 13 + ph * 14, za = Math.sin(ph * Math.PI) * clamp((sleepy - 0.45) * 2.2, 0, 1);
        c.save(); c.globalAlpha *= za * 0.92; c.translate(72 + ph * 26 + 5 * Math.sin(ph * 7 + i), -140 - ph * 44); c.rotate(0.18 * Math.sin(ph * 6 + i));
        c.font = `700 ${zs.toFixed(1)}px "Segoe UI", system-ui, sans-serif`; c.fillText('z', 0, 0); c.restore();
      }
      c.restore();
    }
    // talking: little notes of light rising beside her
    if (talkOn > 0.08 && !st.reduced) {
      for (let i = 0; i < 3; i++) {
        const ph = ((t * 0.9 + i * 0.33) % 1 + 1) % 1;
        star4(c, 62 + ph * 26 + i * 5, -108 - ph * 34, 3.2 + 1.6 * Math.sin(ph * Math.PI), ph * 3 + i, i % 2 ? '#e4f5ff' : '#ffd6e7', talkOn * Math.sin(ph * Math.PI) * 0.85);
      }
    }
    c.restore();
  }

  function draw(ctx, x, y, radius, st, level, pen) {
    if (pen || !ready || failed || !ctx || typeof ctx.drawImage !== 'function') return false;
    try {
      const r = radius || 44;
      // How tall is the visible canvas in sprite units? In a small tile (panel avatar, About card) the figure
      // fits the frame; on a roomy canvas (desktop buddy, guide) she is drawn much larger: about 72% of the
      // visible height, up to 2.9x the base size.
      let vis = 350;
      try {
        const m = ctx.getTransform && ctx.getTransform();
        if (m && ctx.canvas && ctx.canvas.height) vis = ctx.canvas.height / (Math.hypot(m.a, m.b) || 1) / (r / 100);
      } catch (_) { /* keep the base size */ }
      const f = vis > 430 ? clamp(vis * 0.72, 310, 900) / 310 : 0.94;
      ctx.save();
      ctx.translate(x, y);
      const k = r / 100;
      ctx.scale(k, k);
      ctx.lineCap = ctx.lineJoin = 'round';
      paint(ctx, st || {}, level || 0, r, f);
      ctx.restore();
      return true;
    } catch (e) { try { ctx.restore(); } catch (_) { /* ignore */ } return false; }
  }

  R.lookfull = { draw, get ready() { return ready; } };
})();
