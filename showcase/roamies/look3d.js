// AIZXXEN: the maker's look, painted as a semi-realistic, animated anime portrait (her own palette, not the theme's).
// One drawing routine for every place a look shows (desktop buddy, setup guide, panel tiles, About):
// R.look3d.draw(ctx, x, y, radius, st, level, pen) paints her in a 200-unit box centred on (x, y) and returns
// true; in pen mode (the pointer) it declines so people.js falls back to its simple vector face.
// Ash-gold hair in a high side ponytail with a black/red tie, ruby eyes, peach skin, black choker with a silver
// ring and chain, charcoal halter top, navy off-shoulder jacket with red piping, a bandage on her right shoulder.
(() => {
  const R = (window.Roamie = window.Roamie || {});
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mix = (a, b, k) => a + (b - a) * k;
  const paths = new Map();
  const P = (d) => { let p = paths.get(d); if (!p) { p = new Path2D(d); paths.set(d, p); } return p; };

  // ---------------------------------------------------------------- paint helpers
  function fill(c, d, style, stroke, lw, alpha) {
    c.save(); if (alpha != null) c.globalAlpha *= alpha;
    c.fillStyle = style; c.fill(P(d));
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw ?? 2; c.lineJoin = 'round'; c.stroke(P(d)); }
    c.restore();
  }
  function line(c, d, style, lw, alpha, cap) {
    c.save(); if (alpha != null) c.globalAlpha *= alpha;
    c.strokeStyle = style; c.lineWidth = lw; c.lineCap = cap || 'round'; c.lineJoin = 'round';
    c.stroke(P(d)); c.restore();
  }
  function grade(c, x0, y0, x1, y1, stops) {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    for (const [o, col] of stops) g.addColorStop(o, col);
    return g;
  }
  function bloom(c, x0, y0, r0, x1, y1, r1, stops) {
    const g = c.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (const [o, col] of stops) g.addColorStop(o, col);
    return g;
  }
  // Soft ellipse patch (airbrushed shadow / highlight). Uses a radial falloff so no hard edges.
  function soft(c, x, y, rx, ry, col, alpha, inner) {
    c.save(); c.globalAlpha *= alpha;
    c.translate(x, y); c.scale(1, ry / rx);
    c.fillStyle = bloom(c, 0, 0, 0, 0, 0, rx, [[0, col], [inner ?? 0.55, col], [1, 'rgba(0,0,0,0)']]);
    c.beginPath(); c.arc(0, 0, rx, 0, TAU); c.fill();
    c.restore();
  }
  function star4(c, x, y, r, rot, color, alpha) {
    c.save(); c.globalAlpha *= alpha; c.translate(x, y); c.rotate(rot); c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8, rr = i % 2 ? r * 0.26 : r;
      c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
    }
    c.closePath(); c.fill(); c.restore();
  }
  function heart(c, x, y, r, color, alpha) {
    c.save(); c.globalAlpha *= alpha; c.translate(x, y); c.scale(r / 10, r / 10);
    c.fillStyle = color;
    c.beginPath(); c.moveTo(0, 8); c.bezierCurveTo(-12, -1, -8, -11, 0, -4); c.bezierCurveTo(8, -11, 12, -1, 0, 8); c.closePath(); c.fill();
    c.restore();
  }

  // ---------------------------------------------------------------- palette
  const H = { deep: '#8f5a2c', base: '#d9a052', light: '#f3cd83', shine: '#fff7d8', line: '#74481f' };
  const S = { hi: '#fff3e8', light: '#ffe4d2', base: '#ffd6bf', warm: '#f8bfa4', shade: '#e59e88', deep: '#c57a68', line: '#99584a' };
  const J = { deep: '#0d1628', base: '#1f3357', mid: '#2c4877', light: '#5175ad', edge: '#080e1b' };
  const RED = '#e6293d', RED_D = '#8c1322', RED_L = '#ff7780', INK = '#241019', SILVER = '#e3e7f2';

  // ---------------------------------------------------------------- arm (only during acts)
  // theta: 0 = hanging down, ~2.5 = raised up and out. kind: open palm, point, fist.
  function arm(c, side, theta, kind, t, alpha) {
    c.save(); c.globalAlpha *= clamp(alpha, 0, 1);
    c.translate(side * 58, 86); c.scale(side, 1); c.rotate(-theta);
    // puffy jacket sleeve, soft cel + airbrush shading
    const sleeve = 'M-17 -6C-22 8 -21 28 -15 44L15 44C21 28 22 8 17 -6C7 -12 -7 -12 -17 -6Z';
    fill(c, sleeve, grade(c, -18, 0, 18, 0, [[0, J.light], [0.28, J.mid], [0.62, J.base], [1, J.deep]]), J.edge, 2.4);
    c.save(); c.clip(P(sleeve));
    soft(c, -6, 14, 16, 24, 'rgba(160,195,255,0.5)', 0.5);
    soft(c, 14, 26, 12, 20, 'rgba(4,8,20,0.75)', 0.7);
    // folds
    line(c, 'M-14 16C-6 20 6 20 15 15M-15 28C-5 33 7 32 16 27', 'rgba(5,9,22,0.55)', 2.2);
    line(c, 'M-12 19C-5 22 5 22 12 18', 'rgba(150,185,245,0.3)', 1.6);
    c.restore();
    // red cuff with piping
    fill(c, 'M-15 36C-5 39 5 39 15 36L15 45L-15 45Z', grade(c, 0, 36, 0, 45, [[0, RED_L], [0.4, RED], [1, RED_D]]), RED_D, 1.8);
    line(c, 'M-13 39C-4 42 4 42 13 39', 'rgba(255,210,210,0.6)', 1.4);
    // forearm
    fill(c, 'M-8 44L8 44L6.5 62L-6.5 62Z', grade(c, -8, 44, 8, 62, [[0, S.light], [0.6, S.base], [1, S.warm]]), S.line, 2);
    soft(c, 4, 54, 9, 12, 'rgba(197,122,104,0.55)', 0.6);
    if (kind === 'point') {
      fill(c, 'M-9 60C-11 66 -9 71 -3 72L5 72C6 67 4 61 1 60Z', S.base, S.line, 2);
      fill(c, 'M-4 66L2 65L3 89C1 92 -4 91 -4 88Z', S.base, S.line, 2);
    } else if (kind === 'fist') {
      fill(c, 'M-11 60C-13 67 -11 75 -5 77L6 77C11 75 12 67 10 60Z', S.base, S.line, 2);
      line(c, 'M-6 67L6 67M-5 71L5 71', S.line, 1.5, 0.65);
      soft(c, -3, 65, 9, 7, 'rgba(255,255,255,0.45)', 0.6);
    } else {
      fill(c, 'M-10 59C-13 65 -13 72 -9 76L9 76C13 72 13 65 10 59Z', grade(c, -10, 58, 10, 76, [[0, S.hi], [1, S.base]]), S.line, 2);
      for (const [fx, fr] of [[-8, -0.17], [-3, -0.05], [2.5, 0.06], [8, 0.2]]) {
        c.save(); c.translate(fx, 62); c.rotate(fr + 0.06 * Math.sin(t * 9));
        fill(c, 'M-3 2C-3.6 -8 -3 -14 0 -17C3 -14 3.6 -8 3 2Z', grade(c, 0, -17, 0, 2, [[0, S.hi], [1, S.base]]), S.line, 1.9);
        c.restore();
      }
      c.save(); c.translate(-10, 66); c.rotate(-0.78 + 0.2 * Math.sin(t * 9));
      fill(c, 'M1 1C-7 -3 -12 1 -13 6C-9 8 -3 6 1 4Z', S.base, S.line, 1.9); c.restore();
    }
    c.restore();
  }

  // ---------------------------------------------------------------- ponytail
  function ponytail(c, t, lx, act, actA, sway) {
    const dur = 3.1, on = act === 'hype' ? clamp(actA * 6, 0, 1) * clamp((dur - actA) * 6, 0, 1) : 0;
    const swing = sway + 0.07 * lx + 0.2 * on * Math.sin(t * 7.5);
    c.save(); c.translate(46, -58); c.rotate(swing);
    // ribbon tails behind the tail
    fill(c, 'M-10 6C-2 2 8 4 12 8L8 50L-2 42L-14 54Z', grade(c, 0, 6, 0, 54, [[0, RED_L], [0.4, RED], [1, RED_D]]), RED_D, 2);
    fill(c, 'M-12 8L-2 10L-8 40L-20 30Z', grade(c, 0, 8, 0, 40, [[0, '#2a2534'], [1, '#0a0810']]), '#050408', 2);
    // tail silhouette
    const tail = 'M-20 4C-2 -32 36 -52 62 -34C82 -18 68 10 78 34C86 54 102 58 90 96C74 76 60 66 54 44C40 20 44 -8 20 -12C6 -14 -6 -8 -20 4Z';
    fill(c, tail, grade(c, -10, -36, 74, 88, [[0, H.shine], [0.16, H.light], [0.42, H.base], [0.72, H.light], [1, H.deep]]), H.line, 2.6);
    c.save(); c.clip(P(tail));
    // depth shading inside the tail
    soft(c, 34, 8, 44, 52, 'rgba(116,72,31,0.55)', 0.6);
    soft(c, 86, 70, 24, 34, 'rgba(116,72,31,0.6)', 0.55);
    soft(c, 56, -38, 42, 20, 'rgba(255,250,225,0.6)', 0.7);
    // strand after strand
    for (const [d, w, a] of [
      ['M52 2C46 24 60 50 82 70', 2.6, 0.75], ['M24 -24C44 -22 56 -4 60 18', 2.4, 0.7], ['M12 -4C28 8 36 28 40 50', 2.4, 0.7],
      ['M66 -22C74 0 66 26 76 46', 2, 0.5], ['M0 -16C18 -30 40 -42 58 -32', 2, 0.45],
      ['M48 -34C64 -24 66 -2 64 14', 3, 0.55], ['M72 38C78 54 86 66 88 82', 2.2, 0.6], ['M32 -10C40 2 46 16 50 32', 1.8, 0.5],
    ]) line(c, d, a > 0.65 ? 'rgba(255,236,190,0.85)' : H.deep, w, a);
    // glossy band across the upper sweep
    fill(c, 'M-10 -10C12 -34 42 -44 60 -30C46 -34 24 -22 10 -4C0 8 0 18 2 28C-8 14 -12 -2 -10 -10Z',
      grade(c, 0, -34, 28, 12, [[0, H.shine], [0.55, 'rgba(255,247,216,0.85)'], [1, 'rgba(255,247,216,0)']]), null, 1, 0.9);
    fill(c, 'M42 24C54 38 62 56 72 74C62 64 50 50 44 36Z', grade(c, 42, 24, 72, 74, [[0, 'rgba(255,247,216,0.9)'], [1, 'rgba(255,247,216,0)']]));
    c.restore();
    // loose wisps at the end
    line(c, 'M86 78C92 88 94 96 98 104M66 66C72 78 76 86 82 96M54 50C60 62 62 72 66 84', H.line, 1.8, 0.55);
    c.restore();
  }

  // ---------------------------------------------------------------- eye
  // cx,cy: centre; st opens/closes it; opts: happy (closed upward arc), sleepy, wide, lx,ly, mode, t, reduced, side
  function eye(c, cx, cy, st, o) {
    const { open, happy, sleepy, wide, lx, ly, mode, t, reduced, side } = o;
    c.save(); c.translate(cx, cy);
    if (happy) {
      // closed, smiling: thick curved lash line with a faint lower lid
      line(c, 'M-16 4C-9 -7 9 -7 16 4', INK, 4.6);
      line(c, 'M14 -2L22 -7M8 -6L12 -12', INK, 2.8);
      line(c, 'M-13 7C-8 10 8 10 13 7', 'rgba(190,112,108,0.55)', 1.8);
      c.restore(); return;
    }
    if (clamp(open, 0, 1) < 0.16) {
      line(c, 'M-16 0C-9 8 9 8 16 0', INK, 4.4);
      line(c, 'M15 -2L21 -5', INK, 2.8);
      line(c, 'M-13 6C-6 9 5 9 10 7', 'rgba(190,112,108,0.5)', 1.7);
      c.restore(); return;
    }
    const sy = clamp(open, 0.16, 1) * (wide > 0.5 ? 1.08 : 1) * (sleepy > 0.5 ? 0.62 : 1);
    const dx = lx * 3.4 + (mode === 'think' ? 2.2 : 0), dy = ly * 2.6 + (mode === 'think' ? -2 : 0);
    c.save(); c.scale(1, sy);
    // shadowed socket warmth around the eye
    soft(c, 0, -2, 26, 24, 'rgba(229,158,136,0.55)', 0.55);
    // sclera: almond, barely tinted at the top
    const scl = 'M-16.5 0C-15.5 -12 -7 -18.5 1.5 -18.5C12 -18 17.5 -9 18 0.5C17 10 9.5 16 0 16C-9.5 15.5 -15 9 -16.5 0Z';
    fill(c, scl, grade(c, 0, -18, 0, 16, [[0, '#d9d2e6'], [0.32, '#fbf9ff'], [0.75, '#ffffff'], [1, '#f2e9f0']]), '#56283a', 1.6);
    c.save(); c.clip(P(scl));
    c.save(); c.translate(dx, dy);
    // --- iris: deep ruby rim, glowing crimson core, golden light pooling below
    const iris = 'M0 1C-11.5 1 -11.8 -14.5 0 -15.6C11.8 -14.5 11.5 1 0 1Z';
    c.save(); c.beginPath(); c.ellipse(0, 0.6, 11.6, 15.4, 0, 0, TAU);
    c.fillStyle = bloom(c, 0, 9, 1, 0, 0.6, 18, [[0, '#ffd48a'], [0.22, '#ff9458'], [0.45, '#f03548'], [0.74, '#b3152c'], [0.92, '#6e0a1a'], [1, '#3f0510']]);
    c.fill(); c.clip();
    // radial fibres
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * TAU + 0.1, r0 = 2.4 + (i % 3) * 0.7, r1 = 9 + (i % 4);
      c.strokeStyle = i % 2 ? 'rgba(255,214,160,0.38)' : 'rgba(110,8,24,0.42)';
      c.lineWidth = i % 2 ? 0.9 : 1.1;
      c.beginPath(); c.moveTo(Math.cos(a) * r0, 1.2 + Math.sin(a) * r0 * 1.25);
      c.lineTo(Math.cos(a + 0.06) * r1, 1.2 + Math.sin(a + 0.06) * r1 * 1.3); c.stroke();
    }
    // golden crescent light at the bottom
    c.fillStyle = bloom(c, 0, 12.5, 0.5, 0, 12.5, 9, [[0, 'rgba(255,236,170,0.95)'], [0.55, 'rgba(255,170,110,0.55)'], [1, 'rgba(255,170,110,0)']]);
    c.beginPath(); c.ellipse(0, 12.6, 8.6, 4.8, 0, 0, TAU); c.fill();
    // pupil with a soft edge
    c.fillStyle = bloom(c, 0, 2, 0.3, 0, 2.4, 7.6, [[0, '#0d0206'], [0.6, '#20060f'], [1, 'rgba(42,10,26,0.78)']]);
    c.beginPath(); c.ellipse(0, 1.8, 4.5, 6.8, 0, 0, TAU); c.fill();
    // upper lid shadow falling on the iris
    c.fillStyle = grade(c, 0, -16, 0, 1, [[0, 'rgba(28,6,20,0.62)'], [0.5, 'rgba(36,8,24,0.24)'], [1, 'rgba(36,8,24,0)']]);
    c.fillRect(-14, -18, 28, 22);
    // limbal ring
    c.strokeStyle = 'rgba(54,5,14,0.85)'; c.lineWidth = 1.8; c.beginPath(); c.ellipse(0, 0.6, 11.4, 15.2, 0, 0, TAU); c.stroke();
    c.restore();
    // catchlights: the big soft window, the small bounce, a pin glint
    c.save(); c.translate(-5.4, -7.4); c.rotate(-0.38);
    c.fillStyle = 'rgba(255,255,255,0.97)'; c.beginPath(); c.ellipse(0, 0, 4.4, 5.4, 0, 0, TAU); c.fill();
    c.fillStyle = 'rgba(255,244,236,0.55)'; c.beginPath(); c.ellipse(0.8, 0.6, 6.4, 7.2, 0, 0, TAU); c.fill(); c.restore();
    c.fillStyle = 'rgba(255,255,255,0.95)'; c.beginPath(); c.ellipse(5.6, 5.8, 2.6, 2.2, 0.4, 0, TAU); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.85)'; c.beginPath(); c.arc(-1.2, -12.2, 1.2, 0, TAU); c.fill();
    if (!reduced) {
      const gl = Math.max(0, Math.cos(t * 1.55 + cx * 0.3)) ** 9;
      if (gl > 0.04) star4(c, 6.4, -10.2, 1.4 + 4.4 * gl, t * 0.6, '#fffbe6', gl);
    }
    c.restore(); // iris translate
    // inner corner tear duct and reflected light along the lower lid
    c.fillStyle = 'rgba(233,140,140,0.55)'; c.beginPath(); c.ellipse(-side * 14.4, 3.6, 2.4, 1.8, 0, 0, TAU); c.fill();
    line(c, 'M-12 11.5C-6 14.6 5 14.8 12 11', 'rgba(255,255,255,0.5)', 1.6);
    c.restore(); // clip
    // lash line: darkest and thickest at the outer corner, tapering inward
    c.save(); c.scale(side, 1);
    line(c, 'M-16.6 2C-16.4 -11 -7.4 -19.4 2 -19.2C11 -19 17.6 -11.4 20 -4.6', INK, 4.8);
    line(c, 'M18.4 -8.2L25.4 -12.4', INK, 3);
    line(c, 'M14.2 -15L18.4 -21.4', INK, 2.6);
    line(c, 'M8.6 -18.6L10.6 -24', INK, 2.2);
    // little lower lashes
    line(c, 'M10 13.6L13 17M4 15.6L5.4 19', 'rgba(70,30,40,0.65)', 1.4);
    c.restore();
    c.restore(); // vertical scale
    // double eyelid fold and a soft pink under-eye line (aegyo-sal)
    line(c, 'M-14.6 -21.4C-7 -27.6 7 -28.4 16.6 -22.4', 'rgba(162,88,80,0.72)', 1.6);
    line(c, 'M-10 18.6C-4 21 4 21 10 18.4', 'rgba(226,150,140,0.42)', 2.2);
    c.restore();
  }

  // ---------------------------------------------------------------- lips
  function lips(c, st, k) {
    const { happy, mode, brow, act } = k;
    let m = st.mouth || null;
    const glossy = (a, b) => grade(c, 0, a, 0, b, [[0, '#c9526a'], [0.45, '#b13c55'], [1, '#8a2740']]);
    const cornersUp = happy > 0.5 || m === 'grin' || act === 'motivate' || act === 'hype';
    if (mode === 'talk' || m === 'talk1' || m === 'talk2' || m === 'shout') {
      const lv = clamp(k.level || 0, 0, 1);
      const open = mode === 'talk' ? (lv > 0.08 ? 0.35 + lv * 0.6 : 0.12) : (m === 'shout' ? 0.9 : m === 'talk2' ? 0.8 : 0.5);
      const rx = 7 + 3.2 * open, ry = 2.2 + 8.6 * open, y0 = 25;
      // lips framing the opening
      fill(c, `M-${rx + 3} ${y0 - 3}C-${rx * 0.55} ${y0 - 6.4} -${rx * 0.2} ${y0 - 6.6} 0 ${y0 - 4.6}C${rx * 0.2} ${y0 - 6.6} ${rx * 0.55} ${y0 - 6.4} ${rx + 3} ${y0 - 3}C${rx + 1.6} ${y0 - 1.4} ${rx + 1.2} ${y0 - 0.6} ${rx + 0.8} ${y0 + 0.4}L-${rx + 0.8} ${y0 + 0.4}C-${rx + 1.2} ${y0 - 0.6} -${rx + 1.6} ${y0 - 1.4} -${rx + 3} ${y0 - 3}Z`, glossy(y0 - 7, y0 + 1));
      // the mouth itself
      c.fillStyle = grade(c, 0, y0 - 1, 0, y0 + ry * 2, [[0, '#3c0a17'], [0.5, '#641426'], [1, '#8f2a3c']]);
      c.beginPath(); c.ellipse(0, y0 + ry - 0.4, rx, ry, 0, 0, TAU); c.fill();
      c.strokeStyle = '#4c0d1c'; c.lineWidth = 2; c.stroke();
      c.save(); c.clip();
      c.fillStyle = '#f08a96'; c.beginPath(); c.ellipse(0, y0 + ry * 2.1, rx * 0.7, ry * 0.72, 0, 0, TAU); c.fill();
      if (open > 0.3) { c.fillStyle = 'rgba(255,255,255,0.95)'; c.beginPath(); c.ellipse(0, y0 + 0.4, rx * 0.66, ry * 0.2 + 0.6, 0, 0, TAU); c.fill(); }
      c.restore();
      // lower lip under the opening
      fill(c, `M-${rx + 0.6} ${y0 + ry * 1.9}C-${rx * 0.5} ${y0 + ry * 2.5} ${rx * 0.5} ${y0 + ry * 2.5} ${rx + 0.6} ${y0 + ry * 1.9}C${rx * 0.5} ${y0 + ry * 2.85} -${rx * 0.5} ${y0 + ry * 2.85} -${rx + 0.6} ${y0 + ry * 1.9}Z`, glossy(y0 + ry * 2, y0 + ry * 2.9));
      return;
    }
    if (cornersUp) {
      // open smile: lips drawn around a dark mouth with teeth and tongue
      const d = 'M-14.5 21.5C-7.5 22.8 7.5 22.8 14.5 21.5C13 33 7 39.6 0 39.6C-7 39.6 -13 33 -14.5 21.5Z';
      c.save(); c.fillStyle = grade(c, 0, 22, 0, 40, [[0, '#52101f'], [0.6, '#7c2033'], [1, '#9c3145']]); c.fill(P(d)); c.clip(P(d));
      c.fillStyle = '#f5909a'; c.beginPath(); c.ellipse(0, 38, 10, 7, 0, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.96)'; c.beginPath(); c.ellipse(0, 23.2, 11, 3.2, 0, 0, TAU); c.fill();
      c.restore();
      // upper lip (cupid's bow), lower lip
      fill(c, 'M-15.4 21.4C-11 16.2 -6.4 15.2 -3.4 16.2C-1.6 15.6 1.6 15.6 3.4 16.2C6.4 15.2 11 16.2 15.4 21.4C11.6 22.8 8 23.4 4 23.2L0 22.6L-4 23.2C-8 23.4 -11.6 22.8 -15.4 21.4Z', glossy(15, 23), '#7a2136', 1.4);
      fill(c, 'M-14 22.2C-8.6 23 8.6 23 14 22.2C12.6 31.6 7 40.2 0 40.2C-7 40.2 -12.6 31.6 -14 22.2Z', 'rgba(0,0,0,0)', '#7a2136', 2.4);
      fill(c, 'M-9.4 21C-5 19.4 5 19.4 9.4 21C5.6 22 0 22.2 -1.4 21.6L-3 22.4C-5.4 22 0 22.2 -9.4 21Z', 'rgba(255,255,255,0.22)');
      // lower lip highlight
      c.save(); c.translate(1.2, 32.6); c.rotate(-0.06); c.fillStyle = 'rgba(255,235,236,0.62)'; c.beginPath(); c.ellipse(0, 0, 5.2, 1.7, 0, 0, TAU); c.fill(); c.restore();
      return;
    }
    if (m === 'o') {
      fill(c, 'M-8 23C-4 19 4 19 8 23C11 29 8 36 0 36C-8 36 -11 29 -8 23Z', grade(c, 0, 19, 0, 36, [[0, '#5c1224'], [1, '#9a2d41']]), '#5c1424', 2);
      fill(c, 'M-4.6 23C-2 21.6 2 21.6 4.6 23C3.4 24.2 -3.4 24.2 -4.6 23Z', 'rgba(255,255,255,0.85)');
      return;
    }
    if (m === 'frown' || brow === 'angry' || act === 'upset') {
      // small tense mouth, corners turned down, glossy lower lip
      fill(c, 'M-8.5 27.6C-5 25.8 -2.4 25.8 0 26.6C2.4 25.8 5 25.8 8.5 27.6C6.6 31 3 32 -0 32C-3 32 -6.6 31 -8.5 27.6Z', glossy(26, 32), '#7a2136', 1.6);
      line(c, 'M-9.4 29.4C-6 28 -3 27.6 0 28C3 27.6 6 28 9.4 29.4', '#6d1c2e', 2.6);
      soft(c, -1.4, 30.6, 4, 1.4, 'rgba(255,240,240,0.6)', 0.7);
      return;
    }
    if (m === 'flat') {
      fill(c, 'M-8 25C-4 23.4 4 23.4 8 25C6 28.4 3 29 0 29C-3 29 -6 28.4 -8 25Z', glossy(23, 29), '#7a2136', 1.4);
      line(c, 'M-9 25.6C-4 26.6 4 26.6 9 25.6', '#6d1c2e', 2.2);
      return;
    }
    // resting: a soft closed smile with full, glossy lips
    fill(c, 'M-11 24.4C-7.6 20.4 -4.2 19.6 -2 20.6C-1 20.2 1 20.2 2 20.6C4.2 19.6 7.6 20.4 11 24.4C7.6 25 4 25.2 0 24.6C-4 25.2 -7.6 25 -11 24.4Z',
      grade(c, 0, 19, 0, 25, [[0, '#d2657c'], [0.6, '#bb4760'], [1, '#9d3149']]), '#7a2136', 1.2);
    fill(c, 'M-10 24.8C-5 25.6 5 25.6 10 24.8C8.2 30.6 4.4 33.4 0 33.4C-4.4 33.4 -8.2 30.6 -10 24.8Z',
      grade(c, 0, 24, 0, 33, [[0, '#c9566e'], [0.5, '#b9425c'], [1, '#8f2a44']]), '#7a2136', 1.6);
    line(c, 'M-10.4 24.9C-5 26 5 26 10.4 24.9', '#5e1628', 2.3);
    c.save(); c.translate(1, 29); c.rotate(-0.05); c.fillStyle = 'rgba(255,238,238,0.7)'; c.beginPath(); c.ellipse(0, 0, 4.2, 1.5, 0, 0, TAU); c.fill(); c.restore();
    soft(c, 0, 35.6, 8, 2.2, 'rgba(214,130,118,0.5)', 0.6);
  }

  // ---------------------------------------------------------------- one full frame of her
  function paint(c, st) {
    const t = st.reduced ? 0 : (st.t || 0);
    const lx = clamp(st.look?.[0] ?? 0, -1, 1), ly = clamp(st.look?.[1] ?? 0, -1, 1);
    const mode = st.mode || null, act = st.act || null, actA = st.actA || 0;
    const happy = clamp(st.happy || 0, 0, 1), sleepy = clamp(st.sleepy || 0, 0, 1);
    const open = clamp(st.open ?? 1, 0, 1), wide = st.wide || 0, brow = st.brow || null, voice = clamp(st.voice || 0, 0, 1);
    const dur = act === 'hype' ? 2.8 : act === 'upset' ? 3.4 : 3.1;
    const env = (name) => (act === name ? clamp(actA * 7, 0, 1) * clamp((dur - actA) * 7, 0, 1) : 0);
    const waveOn = env('wave'), hypeOn = env('hype'), pointOn = env('remind'), fistOn = env('motivate'), upsetOn = env('upset');
    const wink = !st.reduced && act === 'wave' ? Math.max(0, 1 - Math.abs(clamp(actA / dur, 0, 1) - 0.42) * 7) : 0;

    // ---- aura: a rose / gold / violet halo, drifting bokeh and sparkles (her own colourful light)
    c.fillStyle = bloom(c, 2, -14, 4, 2, -14, 140, [[0, 'rgba(255,214,150,0.42)'], [0.3, 'rgba(255,126,150,0.24)'], [0.64, 'rgba(130,112,255,0.14)'], [1, 'rgba(130,112,255,0)']]);
    c.fillRect(-150, -150, 300, 300);
    if (!st.reduced) {
      for (let i = 0; i < 5; i++) {
        const a = i * 1.31 + t * (0.16 + i * 0.03), rx = 58 + i * 11, ry = 44 + i * 7;
        const bx = Math.cos(a) * rx, by = -22 + Math.sin(a) * ry - ((t * 5 + i * 31) % 30);
        soft(c, bx, by, 9 + (i % 2) * 5, 9 + (i % 2) * 5, i % 2 ? 'rgba(255,190,150,0.9)' : 'rgba(255,150,190,0.85)', 0.16 + 0.08 * (i % 3), 0.4);
      }
    }
    const spark = [[-84, -68, '#ffe9a8'], [78, -90, '#ffc4d2'], [92, -32, '#b9c8ff'], [-90, -16, '#ffd7a0'], [68, -60, '#fff4cf'], [-62, -98, '#ffd0e0'], [-36, -104, '#fff1c2']];
    for (let i = 0; i < spark.length; i++) {
      const [sx, sy, col] = spark[i];
      const tw = 0.3 + 0.7 * Math.abs(Math.sin(t * 1.25 + i * 1.7));
      const drift = st.reduced ? 0 : Math.sin(t * 0.8 + i) * 3;
      star4(c, sx, sy + drift, (i % 2 ? 5 : 7.5) * (0.7 + 0.3 * tw) + (happy > 0.5 ? 1.5 : 0) + hypeOn * 2, t * 0.4 + i, col, tw * 0.9);
    }

    // ---- body: upright breathing while the head moves
    const breath = st.reduced ? 0 : Math.sin(t * 1.5) * 0.75;
    c.save(); c.translate(0, breath * 0.4);
    // neck with the chin's shadow across its top
    const neck = 'M-12.5 18L12.5 18L14 64C8 72 -8 72 -14 64Z';
    fill(c, neck, grade(c, 0, 20, 0, 72, [[0, S.shade], [0.4, S.warm], [0.75, S.base], [1, S.warm]]), S.line, 2.2);
    c.save(); c.clip(P(neck));
    soft(c, 0, 24, 20, 13, 'rgba(160,84,74,0.8)', 0.85, 0.5);
    soft(c, -3, 56, 9, 12, 'rgba(255,255,255,0.3)', 0.6);
    c.restore();
    // shoulders and collarbones
    const shoulders = 'M-84 116C-84 86 -66 68 -40 63L-12 56L12 56L40 63C66 68 84 86 84 116Z';
    fill(c, shoulders, grade(c, 0, 56, 0, 114, [[0, S.base], [0.45, S.light], [0.82, S.base], [1, 'rgba(248,191,164,0)']]), S.line, 2.4);
    c.save(); c.clip(P(shoulders));
    // collarbone: a soft shadow line with a highlight above it
    line(c, 'M-44 72C-32 76 -18 80 -6 79M44 72C32 76 18 80 6 79', 'rgba(197,122,104,0.65)', 2.2);
    line(c, 'M-42 69C-31 73 -19 76 -8 76M42 69C31 73 19 76 8 76', 'rgba(255,255,255,0.4)', 2);
    soft(c, 0, 84, 7, 5, 'rgba(197,122,104,0.5)', 0.5);
    // shoulders: warm light from the left, cooler shade on the right
    soft(c, -46, 78, 28, 20, 'rgba(255,242,228,0.6)', 0.65);
    soft(c, 62, 92, 30, 26, 'rgba(197,122,104,0.7)', 0.55);
    // delicate scrape marks beside the bandage (her right shoulder)
    line(c, 'M-67 61L-62 66M-63 57L-57 64M-70 67L-66 71', '#e6293d', 2.2, 0.85);
    c.restore();
    // bandage: two strips crossing, soft shadow under them
    c.save(); c.translate(-53, 73); c.rotate(-0.52);
    c.fillStyle = 'rgba(120,60,50,0.28)'; c.beginPath(); c.roundRect(-19, -5, 38, 17, 3); c.fill();
    c.fillStyle = grade(c, -18, -7, 18, 7, [[0, '#fffdf6'], [1, '#ece0c8']]); c.strokeStyle = '#bfae90'; c.lineWidth = 1.6;
    c.beginPath(); c.roundRect(-18, -7, 36, 14, 2.5); c.fill(); c.stroke();
    c.fillStyle = grade(c, -6, -17, 6, 17, [[0, '#ffffff'], [1, '#f2e8d4']]);
    c.beginPath(); c.roundRect(-6, -17, 12, 34, 2.5); c.fill(); c.stroke();
    c.fillStyle = 'rgba(206,192,166,0.6)'; for (let i = -4; i <= 4; i += 3.2) { c.fillRect(i, -15, 1.2, 3); c.fillRect(i, 12, 1.2, 3); }
    c.restore();

    // charcoal halter top, plunging neckline, shading and drape
    const top = 'M-42 65C-31 74 -14 78 0 70C14 78 31 74 42 65L50 116L-50 116Z';
    fill(c, top, grade(c, 0, 64, 0, 114, [[0, '#413c4f'], [0.42, '#33303f'], [0.8, '#252330'], [1, 'rgba(37,35,48,0)']]), '#14111c', 2.4);
    c.save(); c.clip(P(top));
    soft(c, -20, 88, 20, 26, 'rgba(150,140,190,0.35)', 0.6);
    soft(c, 28, 98, 22, 26, 'rgba(8,6,16,0.6)', 0.6);
    // fabric folds falling from the neckline
    line(c, 'M-26 78C-22 90 -20 100 -20 112M22 78C20 90 20 100 22 112M-6 76C-4 90 -4 102 -6 112', 'rgba(10,8,18,0.5)', 2.2);
    line(c, 'M-24 82C-21 90 -19 98 -19 104M24 82C22 90 22 96 22 102', 'rgba(255,255,255,0.12)', 1.6);
    // sheen across the bust
    c.save(); c.translate(-4, 92); c.rotate(-0.12); c.fillStyle = 'rgba(255,255,255,0.14)'; c.beginPath(); c.ellipse(0, 0, 13, 22, 0, 0, TAU); c.fill(); c.restore();
    c.restore();
    line(c, 'M-42 65C-31 74 -14 78 0 70C14 78 31 74 42 65', 'rgba(255,255,255,0.32)', 2.2);
    line(c, 'M-41 68C-31 76.6 -14 80.6 0 72.8C14 80.6 31 76.6 41 68', 'rgba(8,6,14,0.6)', 2.2);

    // choker: black band with a silver ring and chain (swings a little with the body)
    const swing = st.reduced ? 0 : Math.sin(t * 1.7) * 0.06 + breath * 0.01;
    c.save(); c.translate(0, 38); c.rotate(swing); c.translate(0, -38);
    c.fillStyle = 'rgba(120,60,50,0.35)'; c.beginPath(); c.ellipse(0, 53, 18, 5, 0, 0, TAU); c.fill();
    fill(c, 'M-16.5 37C-6 42.4 6 42.4 16.5 37L17.5 50C6 55.6 -6 55.6 -17.5 50Z', grade(c, -17, 38, 17, 54, [[0, '#3a3546'], [0.35, '#191621'], [0.7, '#221e2a'], [1, '#3c3748']]), '#050408', 2.1);
    line(c, 'M-13 41.4C-5 44.6 5 44.6 13 41.4', 'rgba(255,255,255,0.3)', 1.8);
    c.strokeStyle = SILVER; c.lineWidth = 2.6; c.beginPath(); c.arc(0, 52.6, 5, 0, TAU); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 0.9; c.beginPath(); c.arc(-0.6, 52, 4.4, Math.PI * 0.9, Math.PI * 1.5); c.stroke();
    c.strokeStyle = SILVER; c.lineWidth = 2.1;
    for (const [cy, rx] of [[60.6, 2.8], [66.4, 2.8], [72.2, 2.8]]) { c.beginPath(); c.ellipse(0, cy, rx, 3.3, 0, 0, TAU); c.stroke(); }
    c.strokeStyle = '#eef1fa'; c.lineWidth = 2.6; c.beginPath(); c.arc(0, 80.4, 4.8, 0, TAU); c.stroke();
    c.fillStyle = '#fbfcff'; c.beginPath(); c.arc(-1.3, 79, 1.3, 0, TAU); c.fill();
    c.restore();

    // navy jacket, slipped off the shoulders: soft folds, red piping, zipper pull
    for (const s of [-1, 1]) {
      c.save(); c.scale(s, 1);
      const slv = 'M-104 118C-106 90 -94 70 -68 63C-52 59 -40 65 -36 79C-32 93 -38 104 -42 118Z';
      fill(c, slv, grade(c, -102, 68, -40, 110, [[0, J.light], [0.3, J.mid], [0.62, J.base], [0.88, J.deep], [1, 'rgba(13,22,40,0)']]), J.edge, 2.6);
      c.save(); c.clip(P(slv));
      soft(c, -72, 78, 30, 18, 'rgba(150,188,255,0.5)', 0.5);
      soft(c, -52, 104, 26, 22, 'rgba(3,6,16,0.7)', 0.65);
      line(c, 'M-92 86C-86 94 -82 104 -80 114M-76 74C-70 82 -66 92 -64 102M-56 68C-52 74 -50 80 -50 86', 'rgba(4,8,20,0.6)', 2.2);
      line(c, 'M-90 88C-85 95 -82 101 -80 107M-74 77C-69 83 -66 89 -64 95', 'rgba(160,190,250,0.28)', 1.6);
      c.restore();
      // red piping along the top edge of the dropped jacket
      line(c, 'M-68 63.6C-53 60 -41 66 -37 79', RED, 5.4);
      line(c, 'M-67 61.2C-53 57.8 -42 63.8 -38 76', RED_L, 1.8, 0.85);
      line(c, 'M-46 110C-44 100 -44 90 -46 82', RED, 4.2);
      // zip pull + small red button
      c.save(); c.translate(-56, 100); c.rotate(0.2);
      c.fillStyle = SILVER; c.strokeStyle = '#8d93a6'; c.lineWidth = 1.2; c.beginPath(); c.roundRect(-2.4, 0, 4.8, 9, 1.6); c.fill(); c.stroke();
      c.restore();
      c.fillStyle = RED_L; c.beginPath(); c.arc(-60, 82, 2.4, 0, TAU); c.fill();
      line(c, 'M-62 81C-60 79.6 -58 79.6 -56 81', 'rgba(255,220,220,0.6)', 1.2);
      c.restore();
    }

    // arms (acts only), drawn over the jacket
    if (waveOn > 0.01) arm(c, 1, 2.5 + 0.16 * Math.sin(t * 9), 'open', t, waveOn);
    if (hypeOn > 0.01) { arm(c, 1, 2.55 + 0.1 * Math.sin(t * 10), 'open', t, hypeOn); arm(c, -1, 2.55 - 0.1 * Math.sin(t * 10), 'open', t, hypeOn); }
    if (pointOn > 0.01) arm(c, 1, 2.38 + 0.04 * Math.sin(t * 5), 'point', t, pointOn);
    if (fistOn > 0.01) arm(c, 1, 2.2 + 0.08 * Math.sin(t * 8), 'fist', t, fistOn);
    c.restore(); // breath

    // ---- head group: tilts, nods and bobs as one piece
    const tilt = 0.022 * Math.sin(t * 1.15) + 0.05 * lx + (mode === 'listen' ? -0.06 : mode === 'think' ? 0.055 : 0) + 0.028 * happy - 0.04 * upsetOn + 0.05 * waveOn * Math.sin(t * 4.5);
    const bob = (st.reduced ? 0 : Math.sin(t * 1.7 + 0.6) * 1.5) + (mode === 'listen' ? -1.4 : 0) - (hypeOn ? Math.abs(Math.sin(t * 7)) * 5 * hypeOn : 0);
    c.save(); c.translate(0, 36); c.rotate(tilt); c.translate(0, -36 + bob);

    ponytail(c, t, lx, act, actA, 0.09 * Math.sin(t * 1.9 + 0.3) + tilt * 0.6);

    // back hair: a deep gold silhouette behind the face and jaw
    fill(c, 'M-64 -16C-78 -76 50 -102 68 -44C76 -18 64 0 48 20C36 26 -36 26 -48 20C-64 0 -74 -8 -64 -16Z',
      grade(c, 0, -88, 0, 26, [[0, H.light], [0.32, H.base], [0.7, H.deep], [1, '#6e4420']]), H.line, 2.5);
    c.save(); c.clip(P('M-64 -16C-78 -76 50 -102 68 -44C76 -18 64 0 48 20C36 26 -36 26 -48 20C-64 0 -74 -8 -64 -16Z'));
    soft(c, 52, -24, 22, 36, 'rgba(110,68,32,0.7)', 0.6);
    line(c, 'M58 -52C66 -34 62 -10 52 8M64 -40C70 -24 68 -6 60 10', H.deep, 2, 0.55);
    c.restore();

    // ears, mostly hidden by the side locks
    for (const s of [-1, 1]) {
      c.save(); c.scale(s, 1);
      fill(c, 'M51 -2C60 -8 65 4 60 14C57 21 51 20 48 14Z', grade(c, 50, -6, 62, 20, [[0, S.base], [1, S.warm]]), S.line, 2);
      line(c, 'M55 2C58 6 57 12 54 14', 'rgba(197,122,104,0.7)', 1.6);
      c.restore();
    }

    // ---- face: warm gradient, airbrushed light and shade, crisp outline
    const jaw = 'M-52 -16C-55 -62 36 -82 54 -44C59 -30 57 -12 51 2C46 20 33 34 2 42C-31 36 -45 22 -49 4C-56 -12 -54 -12 -52 -16Z';
    fill(c, jaw, bloom(c, -14, -8, 4, -2, -6, 92, [[0, S.hi], [0.34, S.light], [0.66, S.base], [0.9, S.warm], [1, S.shade]]), S.line, 2.4);
    c.save(); c.clip(P(jaw));
    // fringe's soft cast shadow over the forehead
    c.fillStyle = grade(c, 0, -56, 0, -18, [[0, 'rgba(170,92,86,0.55)'], [0.6, 'rgba(190,110,98,0.28)'], [1, 'rgba(190,110,98,0)']]);
    c.fillRect(-64, -64, 128, 50);
    // right side of the face in gentle shade
    c.fillStyle = grade(c, 14, 0, 62, 14, [[0, 'rgba(229,158,136,0)'], [0.6, 'rgba(229,158,136,0.45)'], [1, 'rgba(197,122,104,0.7)']]);
    c.fillRect(10, -36, 58, 84);
    // forehead and cheekbone light
    soft(c, -16, -30, 26, 12, 'rgba(255,255,255,0.5)', 0.65);
    soft(c, -24, 8, 15, 10, 'rgba(255,250,244,0.55)', 0.6);
    soft(c, 26, 6, 12, 8, 'rgba(255,246,238,0.4)', 0.55);
    // jaw underside shade for volume
    c.fillStyle = grade(c, 0, 22, 0, 46, [[0, 'rgba(197,122,104,0)'], [1, 'rgba(176,98,86,0.55)']]);
    c.fillRect(-60, 22, 120, 26);
    c.restore();

    // blush: a soft rose bloom with delicate hatching
    for (const s of [-1, 1]) {
      soft(c, s * 33, 12, 18, 11, 'rgba(255,118,138,0.72)', 0.62, 0.45);
      for (let i = 0; i < 3; i++) line(c, `M${s * (27 + i * 4)} ${8 + i * 0.6}L${s * (30 + i * 4)} ${15 + i * 0.4}`, 'rgba(226,86,108,0.6)', 1.6, 0.85 - i * 0.14);
    }

    // eyes
    const happyEyes = happy > 0.5 && open > 0.2;
    const opt = { open, happy: happyEyes, sleepy, wide, lx, ly, mode, t, reduced: st.reduced };
    eye(c, -25, -6, st, { ...opt, side: -1 });
    eye(c, 25, -6, st, { ...opt, happy: happyEyes || wink > 0.6, open: wink > 0.6 ? 0 : open, side: 1 });

    // nose: a tiny warm shadow, the bridge light and the tip
    soft(c, -1.6, 4, 4.2, 6.4, 'rgba(255,255,255,0.5)', 0.6);
    line(c, 'M1 8.4C2.6 10.4 2.2 12.4 0 13.4', 'rgba(178,96,82,0.5)', 2);
    soft(c, -2, 10.6, 5.4, 4.2, 'rgba(255,250,244,0.45)', 0.6);
    soft(c, 2.4, 13.2, 3.6, 2.6, 'rgba(170,86,76,0.4)', 0.7);

    // lips
    lips(c, st, { happy, level: Math.max(voice, clamp(st.level || 0, 0, 1)), mode, brow, act });

    // ---- front hair: side locks, ahoge, crown, fringe, shine band
    const gold = grade(c, -62, -86, 60, 20, [[0, H.shine], [0.2, H.light], [0.55, H.base], [0.82, H.light], [1, H.deep]]);
    // long side locks framing the cheeks, with a soft inner shadow line
    fill(c, 'M-60 -16C-78 -48 -78 -6 -68 18C-64 34 -66 50 -56 64C-62 46 -56 32 -58 14C-60 0 -59 -10 -60 -16Z', gold, H.line, 2.4);
    fill(c, 'M60 -16C78 -48 78 -6 68 18C64 34 66 50 56 64C62 46 56 32 58 14C60 0 59 -10 60 -16Z', gold, H.line, 2.4);
    line(c, 'M-68 4C-68 20 -62 36 -59 50M68 4C68 20 62 36 59 50', H.deep, 1.8, 0.55);
    line(c, 'M-71 8C-70 18 -66 28 -63 36M72 8C71 18 67 28 64 36', H.light, 1.6, 0.75);
    // ahoge: one curling strand with a thinner companion
    fill(c, 'M-4 -86C-10 -104 8 -114 20 -102C10 -103 2 -96 6 -84Z', grade(c, 0, -114, 0, -84, [[0, H.shine], [1, H.light]]), H.line, 2.2);
    fill(c, 'M13 -90C19 -103 32 -103 36 -94C29 -98 23 -95 21 -86Z', grade(c, 0, -103, 0, -86, [[0, H.light], [1, H.base]]), H.line, 2);
    // crown
    const crown = 'M-63 -6C-80 -58 -44 -94 2 -92C58 -94 86 -58 68 -6C66 -26 58 -44 46 -54C20 -68 -28 -66 -48 -46C-58 -36 -62 -20 -63 -6Z';
    fill(c, crown, gold, H.line, 2.6);
    c.save(); c.clip(P(crown));
    soft(c, 46, -34, 24, 34, 'rgba(122,76,34,0.6)', 0.55);
    soft(c, -24, -74, 30, 16, 'rgba(255,252,232,0.75)', 0.7);
    for (let i = 0; i < 9; i++) {
      const x0 = -48 + i * 12;
      line(c, `M${x0} -86C${x0 - 4 + lx * 2} -70 ${x0 - 10} -46 ${x0 - 14} -22`, i % 2 ? 'rgba(255,246,214,0.5)' : 'rgba(143,90,44,0.35)', 1.6);
    }
    // angel-ring shine band
    c.fillStyle = grade(c, -52, -78, 48, -52, [[0, 'rgba(255,250,226,0)'], [0.22, 'rgba(255,252,236,0.95)'], [0.55, 'rgba(255,244,205,0.85)'], [1, 'rgba(255,244,205,0)']]);
    c.beginPath(); c.ellipse(-2, -68, 54, 7.6, -0.16, 0, TAU); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.62)'; c.beginPath(); c.ellipse(-2, -71, 40, 2.6, -0.16, 0, TAU); c.fill();
    c.restore();
    // fringe: parted, feathered tips ending above the brows, a few longer strands between the eyes
    const fringe = 'M-61 -14C-68 -38 -54 -58 -34 -66C-10 -76 30 -74 50 -58C62 -48 67 -32 63 -14' +
      'C58 -10 54 -8 50 -10C48 -20 46 -28 42 -34C41 -26 38 -19 33 -15C31 -24 28 -33 22 -40C20 -29 15 -20 8 -15' +
      'C8 -24 6 -34 2 -42C-2 -30 -8 -20 -16 -15C-16 -23 -18 -32 -22 -40C-26 -29 -32 -20 -40 -15' +
      'C-42 -22 -46 -30 -50 -36C-53 -28 -56 -22 -58 -14C-59 -14 -60 -14 -61 -14Z';
    fill(c, fringe, grade(c, -58, -72, 58, -8, [[0, H.light], [0.35, H.base], [0.62, H.light], [0.85, H.base], [1, H.deep]]), H.line, 2.5);
    c.save(); c.clip(P(fringe));
    // strand separation shadows and glossy strands
    for (const [d, col, w, a] of [
      ['M-52 -30C-48 -52 -30 -68 -8 -72', H.deep, 2.3, 0.6], ['M-8 -40C-2 -56 8 -70 24 -74', H.deep, 2.3, 0.6],
      ['M16 -32C26 -50 40 -60 54 -56', H.deep, 2.3, 0.55], ['M-34 -22C-36 -38 -34 -52 -28 -64', H.deep, 1.9, 0.55],
      ['M6 -20C4 -36 4 -50 8 -64', H.deep, 1.9, 0.55], ['M38 -22C36 -38 36 -50 40 -62', H.deep, 1.9, 0.55],
      ['M-44 -36C-40 -52 -28 -64 -14 -70', 'rgba(255,250,224,0.85)', 1.9, 0.9], ['M22 -68C34 -62 44 -52 50 -40', 'rgba(255,250,224,0.8)', 1.9, 0.9],
      ['M-20 -52C-15 -62 -8 -68 -1 -71', 'rgba(255,250,224,0.7)', 1.6, 0.85],
    ]) line(c, d, col, w, a);
    c.restore();
    // loose flyaway strands at the crown
    line(c, 'M-40 -78C-48 -86 -58 -86 -66 -80M36 -80C46 -90 58 -88 66 -80M-2 -92C-2 -102 8 -106 16 -104', H.line, 1.6, 0.6);
    // brows over the fringe so her mood always reads
    for (const s of [-1, 1]) {
      c.save(); c.translate(s * 25.5, -30.5);
      const raise = brow === 'raised' ? -4.4 : 0;
      const tiltB = brow === 'angry' || brow === 'determined' || upsetOn > 0.3 ? 0.26 : brow === 'sad' ? -0.26 : 0;
      c.rotate(tiltB * s); c.translate(0, raise + (mode === 'think' ? -1 : 0));
      c.strokeStyle = '#7c4d26'; c.lineWidth = 3.8; c.lineCap = 'round';
      c.stroke(P('M-14 2C-7 -2.6 5 -3.6 14 -1'));
      c.strokeStyle = 'rgba(255,228,180,0.45)'; c.lineWidth = 1.1; c.stroke(P('M-11 0.6C-5 -2.2 4 -2.8 10 -1.4'));
      c.restore();
    }
    // hair tie: black band with a red stripe and a silver stud, where the tail leaves the crown
    c.save(); c.translate(45, -60); c.rotate(0.52);
    fill(c, 'M-19 -9.6L19 -9.6L21 9.6L-17 9.6Z', grade(c, 0, -10, 0, 10, [[0, '#3e394a'], [0.5, '#16131d'], [1, '#2a2533']]), '#050408', 2.1);
    fill(c, 'M-18 -2.4L20 -2.4L20 2.8L-17 2.8Z', grade(c, 0, -2.4, 0, 2.8, [[0, RED_L], [0.5, RED], [1, RED_D]]));
    line(c, 'M-15 -6.4L15 -6.4', 'rgba(255,255,255,0.2)', 1.4);
    c.fillStyle = SILVER; c.beginPath(); c.arc(13, 6, 1.8, 0, TAU); c.fill();
    c.restore();

    // ---- foreground: hearts and stars when she is thrilled or hyped
    if (happy > 0.4 || hypeOn > 0.1 || act === 'motivate') {
      const boost = Math.max(happy, hypeOn, env('motivate'));
      for (let i = 0; i < 4; i++) {
        const a = i * 1.7 + t * 0.7, r = 64 + i * 9 + Math.sin(t * 2 + i) * 4;
        const hx = Math.cos(a) * r + 6, hy = -32 + Math.sin(a) * r * 0.62 - (st.reduced ? 0 : (((t * 9 + i * 13) % 22)));
        const fade = clamp(0.55 + 0.45 * Math.sin(t * 3 + i * 2), 0, 1) * boost;
        if (i % 2) heart(c, hx, hy, 7 + (i % 3) * 2, i % 4 ? '#ff5d7a' : '#ff8fa3', fade);
        else star4(c, hx, hy, 6 + (i % 2) * 3, t + i, '#ffe27a', fade);
      }
    }
    c.restore(); // head group
  }

  function draw(ctx, x, y, radius, st, level, pen) {
    if (pen || !ctx || typeof ctx.save !== 'function') return false;
    try {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(radius / 100, radius / 100);
      ctx.translate(-4, 6); ctx.scale(0.84, 0.84);
      ctx.lineCap = ctx.lineJoin = 'round';
      paint(ctx, st || {});
      ctx.restore();
      return true;
    } catch (e) { try { ctx.restore(); } catch (_) { /* ignore */ } }
    return false;
  }

  R.look3d = { draw };
})();
