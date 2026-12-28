// AIZXXEN as a real 3D model (three.js + @pixiv/three-vrm, bundled in vrm-bundle.js): the VRM 1.0 girl
// (VRM1_Constraint_Twist_Sample, (c) 2022 pixiv Inc., MIT) recoloured here into Hana's look - silver-lavender
// hair, sapphire eyes, ice-blue top, royal-blue skirt, silver shoes - plus a crystal flower hair-pin on her
// right and a gem choker, both built as meshes on her head and neck.
//
// R.lookvrm.draw(ctx, x, y, radius, st, level, pen) renders her WebGL frame and paints it with the same
// ice-blue / sakura aura and petals as lookfull.js. It returns false until the model has loaded (and in pen
// mode), so people.js falls back to the 2D reference sprite (lookfull.js) while she loads, then look3d.js.
// Feelings: breathing, idle sway, gaze-following head and eyes, listening tilt, thinking tilt, lip-sync to
// the real voice level, blinking, and the sidekick's acts (wave, hype, motivate, remind, upset) with hops.
// Listening: hand cupped to her ear, head tilted toward the sound, sound arcs pulsing with the mic level,
// a little perk when speech starts, nods on the loud syllables; the touches stay live while she listens.
(() => {
  const R = (window.Roamie = window.Roamie || {});
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const GLW = 1280, GLH = 1700; // offscreen render size (aspect 0.7529; 2.5x sharper for the desktop waifu)
  const BASE_H = 2.75, BASE_R = 44; // full-body height per draw radius, and the default desktop sidekick radius
  const DESKTOP_HFRAC = 0.48, DESKTOP_HMIN = 380, DESKTOP_HMAX = 820; // desktop Hana fills ~half the screen height
  // Deterministic desktop figure height (CSS px), independent of the overlay patch size, so growing her cannot
  // feed back into the patch that clips her. Tiles (panel, about card) never pass `desktop`, so they keep their fit.
  function desktopHeight(radius, viewH) {
    const r = Number(radius) > 0 ? Number(radius) : BASE_R;
    const vh = Number(viewH) > 0 ? Number(viewH) : (typeof innerHeight === 'number' ? innerHeight : 900);
    return clamp(vh * DESKTOP_HFRAC, DESKTOP_HMIN, DESKTOP_HMAX) * clamp(r / BASE_R, 0.25, 1.5);
  }
  let MAX_ANISO = 1;

  let base = '';
  try {
    if (typeof document !== 'undefined') {
      const cs = document.currentScript;
      if (cs && cs.src) base = cs.src.replace(/[^/]*$/, '');
      else base = location.href.replace(/[^/]*$/, '');
      if (base && base[0] !== '/' && !/^[a-z]+:\/\//i.test(base) && !/^file:/i.test(base)) base = location.href.replace(/[^/]*$/, '') + base;
    }
  } catch (_) { base = ''; }

  const S = {
    status: 'idle', // idle | loading | ready | failed
    THREE: null, renderer: null, scene: null, camera: null, vrm: null, canvas: null, lookTarget: null,
    eyeY: 1.45, headY: 1.386, camY: 0.908, camZ: 3.54, last: 0,
    frame: null, react: null,
    // listening skill state: on (eased listen pose), lv (eased mic level), prev, perk (speech-onset perk), clock, lastPerk
    listen: { on: 0, lv: 0, prev: 0, perk: 0, clock: 0, lastPerk: -9 },
    // dance state: { until, start, bpm, moves, moveBeats, style, song, name } or null
    dance: null, hipY0: null,
    cur: { yaw: 0, pitch: 0, roll: 0, spineYaw: 0, spineRoll: 0, spinePitch: 0, rUp: 1.25, rLow: 0, rHand: 0, lUp: -1.25, lLow: 0, lHand: 0,
      rUpY: 0, lUpY: 0, hipsY: 0, rootYaw: 0, hipsYaw: 0, hipsRoll: 0, hipsPitch: 0,
      rLegX: 0, rLegZ: 0, rKnee: 0, rFoot: 0, lLegX: 0, lLegZ: 0, lKnee: 0, lFoot: 0,
      aa: 0, oh: 0, happy: 0, relaxed: 0, sad: 0, angry: 0, surprised: 0, blink: 0 },
    blinkAt: 2.2, blinkPhase: 9,
  };

  // ---------- palette ramps for the texture recolour (l = 0.299r + 0.587g + 0.114b)
  const RAMP = {
    // name -> [lo, hi, dark rgb, light rgb]
    hair: [62, 108, [104, 88, 152], [242, 236, 255]],
    brow: [60, 110, [118, 102, 168], [200, 188, 228]],
    iris: [8, 165, [12, 34, 132], [110, 200, 255]],
    top: [232, 254, [92, 138, 222], [214, 238, 255]],
    skirt: [8, 30, [22, 40, 116], [72, 116, 222]],
    shoe: [12, 255, [44, 58, 122], [230, 240, 255]],
  };
  const which = (name) => {
    if (/^Hair/.test(name)) return 'hair';
    if (/^FaceBrow/.test(name)) return 'brow';
    if (/^EyeIris/.test(name)) return 'iris';
    if (/^Tops/.test(name)) return 'top';
    if (/^Bottoms/.test(name)) return 'skirt';
    if (/^Shoes/.test(name)) return 'shoe';
    return null;
  };

  // Swaps the material's base colour texture for a recoloured canvas texture of the same size, keeping glTF's
  // flipY (false), colour space, channel and wrapping so the UVs land exactly where they did.
  function recolour(THREE, mat, key) {
    const tex = mat.map;
    if (!tex || !tex.image) return;
    const img = tex.image, w = img.width || 0, h = img.height || 0;
    if (!w || !h) return;
    const [lo, hi, d, g] = RAMP[key];
    const span = hi - lo;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const c = cv.getContext('2d');
    c.drawImage(img, 0, 0, w, h);
    try {
      const id = c.getImageData(0, 0, w, h), p = id.data;
      for (let i = 0; i < p.length; i += 4) {
        const r = p[i], gr = p[i + 1], b = p[i + 2];
        const l = 0.299 * r + 0.587 * gr + 0.114 * b;
        if (key === 'iris') {
          if (l < 6) { p[i] = 8; p[i + 1] = 10; p[i + 2] = 22; continue; } // black background stays dark navy
        }
        if (key === 'skirt' && l < 4) continue; // unused texture background
        let t = clamp((l - lo) / span, 0, 1);
        if (key === 'hair') t = Math.pow(t, 0.82);
        if (key === 'iris') t = Math.pow(t, 0.72);
        p[i] = Math.round(lerp(d[0], g[0], t));
        p[i + 1] = Math.round(lerp(d[1], g[1], t));
        p[i + 2] = Math.round(lerp(d[2], g[2], t));
      }
      c.putImageData(id, 0, 0);
    } catch (_) { return; }
    const nt = new THREE.CanvasTexture(cv);
    nt.flipY = tex.flipY; nt.colorSpace = tex.colorSpace; nt.channel = tex.channel;
    nt.wrapS = tex.wrapS; nt.wrapT = tex.wrapT; nt.offset = tex.offset; nt.repeat = tex.repeat;
    nt.magFilter = tex.magFilter; nt.minFilter = tex.minFilter;
    nt.anisotropy = MAX_ANISO;
    nt.name = `${tex.name || (mat.name || '') + '_map'} (Hana)`;
    nt.needsUpdate = true;
    mat.map = nt;
    if (mat.emissiveMap === tex) mat.emissiveMap = nt;
  }

  // ---------- accessories built as meshes: crystal flower hair-pin (her right temple) and the gem choker
  function accessories(THREE, vrm) {
    const rendered = (col, emissive, rough = 0.28, metal = 0.15) => new THREE.MeshStandardMaterial({ color: col, emissive, emissiveIntensity: 0.55, roughness: rough, metalness: metal });
    const petalMat = rendered(0x8fcbff, 0x2f7eff), innerMat = rendered(0xdcf3ff, 0x86c4ff, 0.2, 0.05), goldMat = rendered(0xfff0c2, 0xffd67a, 0.25, 0.55);
    const leafMat = rendered(0x4a7fe2, 0x2a56c8, 0.35, 0.2);
    const sphere = new THREE.SphereGeometry(1, 12, 10);
    const pin = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      const m = new THREE.Mesh(sphere, petalMat);
      m.scale.set(0.0105, 0.0175, 0.0035);
      m.position.set(Math.sin(a) * 0.0135, Math.cos(a) * 0.0135, 0);
      m.rotation.z = -a;
      pin.add(m);
    }
    for (let i = 0; i < 5; i++) {
      const a = ((i + 0.5) / 5) * TAU;
      const m = new THREE.Mesh(sphere, innerMat);
      m.scale.set(0.0072, 0.0115, 0.004);
      m.position.set(Math.sin(a) * 0.0085, Math.cos(a) * 0.0085, 0.0025);
      m.rotation.z = -a;
      pin.add(m);
    }
    const core = new THREE.Mesh(sphere, goldMat); core.scale.set(0.0085, 0.0085, 0.0065); core.position.z = 0.006; pin.add(core);
    for (const s of [-1, 1]) {
      const l = new THREE.Mesh(sphere, leafMat);
      l.scale.set(0.0055, 0.016, 0.0028); l.position.set(s * 0.021, -0.018, -0.002); l.rotation.z = s * 0.75; pin.add(l);
    }
    pin.position.set(-0.074, 0.090, 0.066);
    pin.rotation.set(0.10, -0.36, 0.46);
    pin.scale.setScalar(1.32);
    vrm.humanoid.getNormalizedBoneNode('head').add(pin);

    const bandMat = rendered(0x1c2c70, 0x0d1a52, 0.32, 0.45), trimMat = rendered(0xdbe8ff, 0x9fb8ff, 0.2, 0.8);
    const gemMat = rendered(0x6fb8ff, 0x2f7dff, 0.12, 0.1);
    const choker = new THREE.Group();
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.0345, 0.0042, 10, 28), bandMat); band.rotation.x = Math.PI / 2; choker.add(band);
    for (const dy of [0.0046, -0.0046]) {
      const tr = new THREE.Mesh(new THREE.TorusGeometry(0.0348, 0.0013, 8, 28), trimMat); tr.rotation.x = Math.PI / 2; tr.position.y = dy; choker.add(tr);
    }
    for (let i = 0; i < 7; i++) {
      const a = (-0.9 + i * 0.30);
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.0024, 8, 6), trimMat);
      d.position.set(Math.sin(a) * 0.0345, 0.009 - Math.abs(a) * 0.002, Math.cos(a) * 0.0345); choker.add(d);
    }
    const clasp = new THREE.Mesh(new THREE.OctahedronGeometry(0.0052, 0), trimMat); clasp.scale.set(1, 1.25, 0.55); clasp.position.set(0, -0.002, 0.0355); choker.add(clasp);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.0105, 0), gemMat); gem.scale.set(0.82, 1.42, 0.62); gem.position.set(0, -0.021, 0.038); choker.add(gem);
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.0052, 10, 8), innerMat); drop.position.set(0, -0.021, 0.041); choker.add(drop);
    choker.position.set(0, 0.040, 0.002);
    vrm.humanoid.getNormalizedBoneNode('neck').add(choker);
  }

  function start() {
    S.stage = 'enter';
    const B = window.RoamieVRM;
    if (!B) { S.stage = 'no-bundle'; S.status = 'failed'; return; }
    S.status = 'loading';
    S.stage = 'renderer';
    const THREE = B.THREE;
    S.THREE = THREE;
    const canvas = document.createElement('canvas'); canvas.width = GLW; canvas.height = GLH;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'default' });
    renderer.setPixelRatio(1); renderer.setSize(GLW, GLH, false); renderer.setClearColor(0x000000, 0);
    MAX_ANISO = renderer.capabilities.getMaxAnisotropy?.() || 1;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    S.renderer = renderer; S.canvas = canvas;
    const scene = new THREE.Scene(); S.scene = scene;
    const camera = new THREE.PerspectiveCamera(30, GLW / GLH, 0.05, 20);
    S.camera = camera;
    // studio beauty lighting: soft warm key, ice-blue rim from behind, sakura fill, plus hemisphere
    const key = new THREE.DirectionalLight(0xfff4f8, Math.PI * 0.68); key.position.set(0.7, 1.4, 1.7); scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fd8ff, Math.PI * 0.58); rim.position.set(-1.3, 1.5, -1.1); scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffc1df, Math.PI * 0.24); fill.position.set(1.3, 0.5, 1.0); scene.add(fill);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xa9b8ee, 0.68));
    const look = new THREE.Object3D(); scene.add(look); S.lookTarget = look;

    const loader = new B.GLTFLoader();
    loader.register((parser) => new B.VRMLoaderPlugin(parser));
    S.stage = 'load-vrm';
    loader.loadAsync(base + 'aizxxen-art/hana.vrm').then((gltf) => {
      S.stage = 'vrm-loaded';
      const vrm = gltf.userData.vrm;
      S.vrm = vrm;
      try { B.VRMUtils.rotateVRM0(vrm); } catch (_) { /* already VRM 1.0 facing forward */ }
      try { B.VRMUtils.removeUnnecessaryVertices(gltf.scene); B.VRMUtils.removeUnnecessaryJoints(gltf.scene); } catch (_) { /* optional cleanup */ }
      // recolour the maps (unlit MToon: the base map is the whole look)
      const done = new Set();
      vrm.scene.traverse((o) => {
        const mats = o.isMesh ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
        for (const m of mats) {
          if (!m || done.has(m)) continue; done.add(m);
          const key = which(String(m.name || ''));
          if (key) recolour(THREE, m, key);
          // Beauty pass on MToon: sapphire eye glow, lavender/sky shade tints and glassy rim light on hair and cloth.
          try {
            const col = (prop, hex) => { const c = m[prop]; if (c && typeof c.set === 'function') c.set(hex); else if (c && typeof c.setHex === 'function') c.setHex(hex); };
            if (key === 'hair') {
              col('shadeColorFactor', 0x8176c4); col('rimColorFactor', 0xa9dcff);
              if ('rimLightingMixFactor' in m) m.rimLightingMixFactor = 0.92;
              if ('rimFresnelPowerFactor' in m) m.rimFresnelPowerFactor = 2.6;
              col('parametricRimColorFactor', 0x8fd0ff);
              if ('parametricRimIntensityFactor' in m) m.parametricRimIntensityFactor = 0.42;
              if ('parametricRimFresnelPowerFactor' in m) m.parametricRimFresnelPowerFactor = 4.2;
              col('emissiveFactor', 0x0b0a1c);
            } else if (key === 'top') {
              col('shadeColorFactor', 0x6e90de); col('rimColorFactor', 0xb9e6ff);
              if ('rimLightingMixFactor' in m) m.rimLightingMixFactor = 0.8;
              col('parametricRimColorFactor', 0xaadfff);
              if ('parametricRimIntensityFactor' in m) m.parametricRimIntensityFactor = 0.34;
              if ('parametricRimFresnelPowerFactor' in m) m.parametricRimFresnelPowerFactor = 4.8;
            } else if (key === 'skirt') {
              col('shadeColorFactor', 0x263a8c); col('rimColorFactor', 0x9fc4ff);
              if ('rimLightingMixFactor' in m) m.rimLightingMixFactor = 0.72;
            } else if (key === 'iris') {
              col('emissiveFactor', 0x0a2348);
              if ('emissiveIntensity' in m) m.emissiveIntensity = 1.15;
            } else if (key === 'shoe') {
              col('rimColorFactor', 0xcfe6ff); if ('rimLightingMixFactor' in m) m.rimLightingMixFactor = 0.7;
            }
            if (key && m.outlineColorFactor) col('outlineColorFactor', key === 'hair' ? 0x2a2360 : 0x141a3d);
          } catch (_) { /* older MToon versions keep their defaults */ }
          for (const slot of ['map', 'emissiveMap', 'normalMap', 'alphaMap', 'roughnessMap', 'metalnessMap']) {
            const t = m[slot];
            if (t && 'anisotropy' in t) { t.anisotropy = MAX_ANISO; t.needsUpdate = true; }
          }
          m.needsUpdate = true;
        }
        if (o.isMesh) { o.frustumCulled = false; }
      });
      try { accessories(THREE, vrm); } catch (_) { /* the avatar still shows without them */ }
      scene.add(vrm.scene);
      const head = vrm.humanoid.getNormalizedBoneNode('head');
      const eyeL = vrm.humanoid.getNormalizedBoneNode('leftEye');
      S.headY = head ? head.getWorldPosition(new THREE.Vector3()).y : 1.386;
      S.eyeY = eyeL ? eyeL.getWorldPosition(new THREE.Vector3()).y : S.headY + 0.07;
      if (vrm.lookAt) { try { vrm.lookAt.target = look; } catch (_) { /* no gaze follow */ } }
      // keep the arms at her sides, not in T-pose, on the very first frame; remember the hips height for dance bounce
      const hips0 = vrm.humanoid.getNormalizedBoneNode('hips');
      S.hipY0 = hips0 ? hips0.position.y : null;
      pose(vrm, S.cur);
      vrm.update(1 / 60);
      // full-body frame: feet to hair, footroom below and headroom for raised arms, hops and the hair-pin
      try {
        const box = new THREE.Box3().setFromObject(vrm.scene);
        const bottom = box.min.y - 0.04, top = box.max.y + 0.24;
        S.camY = (bottom + top) / 2;
        S.camZ = (top - bottom) / (2 * Math.tan((camera.fov * Math.PI) / 360));
      } catch (_) { /* keep the default full-body frame */ }
      S.status = 'ready'; S.stage = 'ready';
    }).catch((e) => { S.error = String((e && e.stack) || e); S.stage = 'load-failed'; S.status = 'failed'; });
  }

  // ---------- particles for the 2D aura layer (same hand as lookfull.js)
  function star4(c, x, y, r, rot, color, alpha) {
    c.save(); c.globalAlpha *= alpha; c.translate(x, y); c.rotate(rot); c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8, rr = i % 2 ? r * 0.24 : r;
      c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
    }
    c.closePath(); c.fill(); c.restore();
  }
  function petal(c, x, y, r, rot, color, alpha, flip) {
    c.save(); c.globalAlpha *= alpha; c.translate(x, y); c.rotate(rot); c.scale(flip ? -1 : 1, 1); c.fillStyle = color;
    c.beginPath(); c.moveTo(0, -r);
    c.bezierCurveTo(r * 0.95, -r * 0.75, r * 0.95, r * 0.35, r * 0.12, r * 0.92);
    c.lineTo(0, r * 0.72); c.lineTo(-r * 0.12, r * 0.92);
    c.bezierCurveTo(-r * 0.95, r * 0.35, -r * 0.95, -r * 0.75, 0, -r);
    c.closePath(); c.fill(); c.restore();
  }
  function heart(c, x, y, r, color, alpha) {
    c.save(); c.globalAlpha *= alpha; c.translate(x, y); c.scale(r / 10, r / 10); c.fillStyle = color;
    c.beginPath(); c.moveTo(0, 8); c.bezierCurveTo(-12, -1, -8, -11, 0, -4); c.bezierCurveTo(8, -11, 12, -1, 0, 8); c.closePath(); c.fill();
    c.restore();
  }
  function glow(c, x, y, r, col, alpha) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col); g.addColorStop(0.55, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.save(); c.globalAlpha *= alpha; c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.restore();
  }

  // ---------- pose: write the smoothed state onto the VRM's normalised humanoid bones
  function pose(vrm, q) {
    const h = vrm.humanoid;
    const set = (name, axis, v) => { const b = h.getNormalizedBoneNode(name); if (b) b.rotation[axis] = v; };
    set('head', 'y', q.yaw); set('head', 'x', q.pitch); set('head', 'z', q.roll);
    set('neck', 'y', q.yaw * 0.45); set('neck', 'x', q.pitch * 0.45); set('neck', 'z', q.roll * 0.35);
    set('spine', 'y', q.spineYaw); set('spine', 'z', q.spineRoll); set('spine', 'x', q.spinePitch);
    set('chest', 'y', q.spineYaw * 0.4); set('chest', 'z', q.spineRoll * 0.4);
    // Whole-body dance motion lives on the hips (the common parent of spine and legs) and the leg chain.
    set('hips', 'y', q.hipsYaw); set('hips', 'z', q.hipsRoll); set('hips', 'x', q.hipsPitch);
    const hips = h.getNormalizedBoneNode('hips');
    if (hips && S.hipY0 != null) hips.position.y = S.hipY0 + q.hipsY;
    set('rightUpperArm', 'z', q.rUp); set('rightLowerArm', 'z', q.rLow); set('rightHand', 'z', q.rHand);
    set('leftUpperArm', 'z', q.lUp); set('leftLowerArm', 'z', q.lLow); set('leftHand', 'z', q.lHand);
    // arms slightly forward so the T-pose never shows shoulders flat to camera; dance moves add their own swing
    set('rightUpperArm', 'y', -0.03 - Math.abs(q.rUp - 1.50) * 0.10 + q.rUpY); set('leftUpperArm', 'y', 0.03 + Math.abs(q.lUp + 1.50) * 0.10 + q.lUpY);
    set('rightUpperLeg', 'x', q.rLegX); set('rightUpperLeg', 'z', q.rLegZ); set('rightLowerLeg', 'x', q.rKnee); set('rightFoot', 'x', q.rFoot);
    set('leftUpperLeg', 'x', q.lLegX); set('leftUpperLeg', 'z', q.lLegZ); set('leftLowerLeg', 'x', q.lKnee); set('leftFoot', 'x', q.lFoot);
  }

  // ---------- dance: procedural full-body choreography on the beat. Each move returns target offsets for one beat
  // phase; paint() blends them in and the smoother above eases every joint. This is real VRM animation, not video
  // motion capture: learned dances are recipes (BPM, style, move sequence, notes) replayed on the model.
  const DANCE_MOVES = ['bounce', 'sway', 'step', 'arms', 'clap', 'disco', 'roof', 'wave', 'spin', 'robot'];
  const DANCE_STYLES = {
    groove: ['bounce', 'sway', 'arms', 'step'], kpop: ['step', 'arms', 'disco', 'spin'],
    hiphop: ['bounce', 'step', 'arms', 'roof'], ballet: ['sway', 'wave', 'spin', 'sway'],
    salsa: ['sway', 'step', 'spin', 'clap'], disco: ['disco', 'roof', 'spin', 'disco'],
    robot: ['robot', 'arms', 'robot', 'spin'], wave: ['wave', 'sway', 'arms', 'spin'],
    cute: ['bounce', 'clap', 'step', 'roof'], breakdance: ['robot', 'spin', 'step', 'bounce'],
  };
  function dancePose(move, beat, tg) {
    const bp = beat * Math.PI, s = Math.sin(bp), c = Math.cos(bp), s2 = Math.sin(bp * 0.5);
    const pulse = Math.abs(Math.sin(bp)), spring = Math.abs(Math.sin(bp * 0.5));
    const add = (k, v) => { tg[k] += v; };
    // gentle bounce and head nod keep every move on the beat
    add('hipsY', -0.012 * pulse);
    if (move === 'bounce') {
      add('hipsY', -0.032 * pulse); add('hipsRoll', 0.09 * s2); add('spineRoll', -0.05 * s2);
      add('rUp', 0.34 - 0.22 * pulse); add('lUp', -0.34 + 0.22 * pulse);
      add('rLow', -0.55 - 0.25 * s); add('lLow', 0.55 - 0.25 * s); add('pitch', 0.05 * s);
    } else if (move === 'sway') {
      add('hipsRoll', 0.19 * s2); add('hipsYaw', 0.10 * s); add('spineRoll', -0.12 * s2); add('spineYaw', -0.06 * s);
      add('rUp', 0.35 + 0.2 * s2); add('lUp', -0.35 + 0.2 * s2); add('rLow', -0.55); add('lLow', 0.55);
      add('rLegZ', 0.05 * s2); add('lLegZ', -0.05 * s2); add('yaw', -0.10 * s2); add('roll', -0.06 * s2);
    } else if (move === 'step') {
      const L = Math.max(0, s), R = Math.max(0, -s);
      add('hipsRoll', 0.10 * (L - R)); add('hipsYaw', 0.08 * (L - R)); add('hipsY', -0.022 * pulse);
      add('rLegX', -0.26 * L); add('rKnee', 0.42 * L); add('rFoot', -0.12 * L);
      add('lLegX', -0.26 * R); add('lKnee', 0.42 * R); add('lFoot', -0.12 * R);
      add('rUp', 0.75 - 0.2 * R); add('lUp', -0.75 - 0.2 * L); add('rLow', -0.75 - 0.45 * R); add('lLow', 0.75 + 0.45 * L);
      add('spineRoll', -0.07 * (L - R)); add('spineYaw', -0.08 * s);
    } else if (move === 'arms') {
      const up = 0.5 + 0.5 * s, dn = 0.5 - 0.5 * s;
      add('rUp', 0.55 - 2.25 * up); add('lUp', -0.55 + 2.25 * dn);
      add('rLow', -0.35 - 0.55 * up); add('lLow', 0.35 + 0.55 * dn);
      add('rUpY', -0.12 * up); add('lUpY', 0.12 * dn);
      add('hipsRoll', 0.08 * s2); add('spineRoll', -0.06 * s2); add('hipsY', -0.02 * pulse);
    } else if (move === 'clap') {
      const cl = 0.5 + 0.5 * Math.sin(bp * 2);
      add('rUp', 0.55); add('lUp', -0.55); add('rLow', -1.08 - 0.34 * cl); add('lLow', 1.08 + 0.34 * cl);
      add('rUpY', -0.62); add('lUpY', 0.62); add('hipsY', -0.024 * pulse); add('pitch', 0.05 * s);
      add('spineRoll', 0.06 * s2); add('hipsRoll', -0.05 * s2); add('happy', 0.25);
    } else if (move === 'disco') {
      const sw = beat >= 0 ? (Math.floor(beat / 2) % 2 ? -1 : 1) : 1; // 2 beats per side
      const hi = Math.max(0, sw), lo = Math.max(0, -sw);
      add('rUp', -2.08 * hi + 0.35 * lo); add('rLow', -0.28 * hi - 0.55 * lo);
      add('lUp', 2.08 * lo - 0.35 * hi); add('lLow', 0.28 * lo + 0.55 * hi);
      add('rUpY', -0.25 * hi); add('lUpY', 0.25 * lo);
      add('hipsRoll', 0.13 * sw); add('hipsYaw', -0.10 * sw); add('spineRoll', -0.07 * sw);
      add('rLegZ', 0.10 * lo); add('lLegZ', -0.10 * hi); add('yaw', -0.10 * sw); add('happy', 0.35);
    } else if (move === 'roof') {
      const push = 0.5 - 0.5 * c; // rises on each beat
      add('rUp', -1.05 - 1.15 * push); add('lUp', 1.05 + 1.15 * push);
      add('rLow', -0.25 - 0.45 * push); add('lLow', 0.25 + 0.45 * push);
      add('rUpY', -0.1); add('lUpY', 0.1); add('hipsY', -0.035 * push);
      add('hipsRoll', 0.06 * s2); add('spineRoll', -0.05 * s2); add('pitch', -0.06 * push);
    } else if (move === 'wave') {
      const w = Math.sin(bp * 0.5), w2 = Math.sin(bp * 0.5 + 0.9);
      add('rUp', -2.05 + 0.35 * w); add('lUp', 2.05 + 0.35 * w2);
      add('rLow', -0.25 - 0.35 * w2); add('lLow', 0.25 + 0.35 * w);
      add('rHand', 0.35 * w); add('lHand', -0.35 * w2);
      add('hipsRoll', 0.14 * s2); add('hipsYaw', 0.08 * w); add('spineRoll', -0.10 * s2); add('roll', 0.10 * w);
      add('spineYaw', 0.12 * w2); add('rLegZ', 0.05 * s2); add('lLegZ', -0.05 * s2);
    } else if (move === 'spin') {
      // one full, smooth turn every 4 beats, arms opening out then back in
      const turn = ((beat % 4) + 4) % 4 / 4, open = Math.sin(turn * Math.PI);
      add('hipsYaw', turn * TAU); add('hipsY', -0.03 * pulse);
      add('rUp', 1.50 - 1.30 * open); add('lUp', -1.50 + 1.30 * open);
      add('rLow', 0.16 - 0.22 * open); add('lLow', -0.16 + 0.22 * open);
      add('rUpY', -0.22 * open); add('lUpY', 0.22 * open);
      add('rLegX', -0.10 * open); add('lLegX', -0.10 * open); add('rKnee', 0.18 * open); add('lKnee', 0.18 * open);
      add('hipsRoll', 0.05 * open); add('happy', 0.3 * open);
    } else if (move === 'robot') {
      // quantised steps: stiff arms, head snaps, side lean
      const q = Math.sin(bp) >= 0 ? 1 : -1, q2 = Math.sin(bp * 0.5) >= 0 ? 1 : -1;
      add('hipsYaw', 0.12 * q2); add('hipsRoll', 0.07 * q2); add('spineYaw', 0.10 * q); add('yaw', 0.20 * q); add('roll', 0.06 * q);
      add('rUp', q > 0 ? -0.05 : 0.65); add('rLow', q > 0 ? -0.25 : -1.45);
      add('lUp', q > 0 ? -0.65 : 0.05); add('lLow', q > 0 ? 1.45 : 0.25);
      add('rUpY', -0.12); add('lUpY', 0.12); add('rLegX', -0.08 * q2); add('lLegX', 0.08 * q2);
      add('rKnee', 0.14 * Math.max(0, q2)); add('lKnee', 0.14 * Math.max(0, -q2));
    }
  }
  function updateDance(tg, now, reduced) {
    const d = S.dance;
    if (!d) return 0;
    if (now >= d.until) { S.dance = null; return 0; }
    const el = now - d.start, left = d.until - now;
    const w = reduced ? 0.22 : clamp(el * 3.2, 0, 1) * clamp(left * 2.2, 0, 1);
    const beat = Math.max(0, (now - d.start) * (d.bpm / 60));
    const moveBeats = d.moveBeats || 4;
    const idx = Math.floor(beat / moveBeats) % d.moves.length;
    const move = DANCE_MOVES.includes(d.moves[idx]) ? d.moves[idx] : 'bounce';
    const tmp = { yaw: 0, pitch: 0, roll: 0, spineYaw: 0, spineRoll: 0, spinePitch: 0, rUp: 0, rLow: 0, rHand: 0, lUp: 0, lLow: 0, lHand: 0,
      rUpY: 0, lUpY: 0, hipsY: 0, hipsYaw: 0, hipsRoll: 0, hipsPitch: 0, rLegX: 0, rLegZ: 0, rKnee: 0, rFoot: 0, lLegX: 0, lLegZ: 0, lKnee: 0, lFoot: 0,
      happy: 0, relaxed: 0, aa: 0, oh: 0 };
    if (reduced) { tmp.hipsRoll = 0.035 * Math.sin(beat * Math.PI * 0.5); tmp.spineRoll = -0.025 * Math.sin(beat * Math.PI * 0.5); tmp.happy = 0.18; }
    else dancePose(move, beat % moveBeats, tmp);
    for (const k of Object.keys(tmp)) if (k in tg) tg[k] += tmp[k] * w;
    tg.happy = clamp(Math.max(tg.happy, 0.38 * w + (tmp.happy || 0) * w), 0, 1);
    tg.relaxed = Math.max(tg.relaxed, 0.18 * w);
    tg.spinePitch += (-0.03 + 0.025 * Math.sin(beat * Math.PI)) * w;
    tg.hipsRoll += 0.04 * Math.sin(beat * Math.PI * 0.5) * w * (reduced ? 0 : 1);
    return w;
  }
  function startDance(o = {}) {
    const style = String(o.style || 'groove').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 24) || 'groove';
    const built = DANCE_STYLES[style] || DANCE_STYLES[/ballet|tiktok|idol/.test(style) ? 'kpop' : /hip|street|break/.test(style) ? 'hiphop' : /salsa|latin|tango/.test(style) ? 'salsa' : /robot/.test(style) ? 'robot' : /wave|contemp/.test(style) ? 'wave' : /cute|kawaii/.test(style) ? 'cute' : 'groove'];
    const moves = (Array.isArray(o.moves) ? o.moves : []).map((m) => String(m).toLowerCase()).filter((m) => DANCE_MOVES.includes(m));
    const bpm = clamp(Number(o.bpm) || 112, 60, 190);
    const seconds = clamp(Number(o.seconds) || 24, 4, 180);
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    S.dance = { start: now, until: now + seconds, bpm, style, name: String(o.name || style).slice(0, 60), song: String(o.song || '').slice(0, 120),
      moves: moves.length ? moves : built, moveBeats: Number(o.moveBeats) >= 2 && Number(o.moveBeats) <= 8 ? Number(o.moveBeats) : 4, seconds };
    return { style: S.dance.style, moves: S.dance.moves, bpm, seconds, song: S.dance.song };
  }
  function stopDance() { S.dance = null; }

  // ---------- one frame
  function paint(c, x, y, radius, st, level, f) {
    const q = S.cur, vrm = S.vrm;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    let dt = now - (S.last || now); if (!(dt > 0)) dt = 1 / 60; dt = Math.min(dt, 0.5); S.last = now;
    const reduced = !!st.reduced;
    const t = reduced ? 0 : (st.t || 0);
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

    // listening skills: eased pose weight, smooth mic level, and a "perk" on the first sound of speech
    const heard = clamp(Number(st.heard) || 0, 0, 1);
    const ls = S.listen;
    ls.clock += dt;
    ls.on = reduced ? (listen ? 1 : 0) : lerp(ls.on, listen ? 1 : 0, 1 - Math.exp(-dt * 7));
    ls.lv = reduced ? heard : lerp(ls.lv, heard, 1 - Math.exp(-dt * (heard > ls.lv ? 22 : 6)));
    if (listen && ls.on > 0.2 && heard > 0.045 && ls.prev <= 0.045 && ls.clock - ls.lastPerk > 0.9) {
      ls.perk = 1; ls.lastPerk = ls.clock;
    }
    ls.prev = heard;
    ls.perk = Math.max(0, ls.perk - dt * (reduced ? 1.2 : 3.2));
    const lOn = ls.on, lLv = ls.lv, lPerk = ls.perk, lAmp = clamp(lLv * 1.35, 0, 1);

    // desktop Hana: height comes from the viewport (desktopHeight), not the patch canvas, so she stays large and
    // the patch grows to fit her; panel tiles keep the old fit-to-canvas sizing.
    const H = BASE_H * radius * f, W = H * (GLW / GLH);
    if (st.desktop) S.frame = { H, W };

    // touch reaction: one-shot per body part, independent of the sidekick acts
    const rx = S.react;
    let rOn = 0, rZone = '', rSide = 1, rP = 0;
    if (rx) {
      rx.t += dt;
      if (rx.t >= rx.dur) S.react = null;
      else {
        rP = clamp(rx.t / rx.dur, 0, 1);
        rOn = clamp(rx.t * 9, 0, 1) * clamp((rx.dur - rx.t) * 5, 0, 1);
        rZone = rx.zone; rSide = rx.side || 1;
      }
    }

    // ----- targets
    const tg = { ...q };
    // Dance joints are additive offsets: start every frame from rest, otherwise a held move would accumulate forever.
    tg.rUpY = 0; tg.lUpY = 0; tg.hipsY = 0; tg.hipsYaw = 0; tg.hipsRoll = 0; tg.hipsPitch = 0;
    tg.rLegX = 0; tg.rLegZ = 0; tg.rKnee = 0; tg.rFoot = 0; tg.lLegX = 0; tg.lLegZ = 0; tg.lKnee = 0; tg.lFoot = 0;
    tg.yaw = lx * 0.42 + (think ? 0.16 + 0.03 * Math.sin(t * 1.7) : 0) + (listen ? -0.05 : 0);
    tg.pitch = clamp(ly * 0.26, -0.3, 0.34) + (sleepy > 0.45 ? 0.20 : 0) + sad * 0.14 + (think ? -0.07 : 0);
    tg.roll = 0.025 * Math.sin(t * 0.85) + lx * 0.05 + (listen ? 0.13 : 0) - (think ? 0.15 : 0) + (sleepy > 0.45 ? 0.07 * Math.sin(t * 0.6) + 0.05 : 0) - sad * 0.09 + dizzy * 0.15 * Math.sin(t * 4.2) + (mode === 'talk' ? 0.028 * Math.sin(t * 5.5) * (0.4 + talkOn) : 0);
    tg.spineYaw = lx * 0.12 + (think ? 0.05 : 0);
    tg.spineRoll = 0.012 * Math.sin(t * 0.85) + lx * 0.035 + (listen ? 0.035 : 0) - (think ? 0.03 : 0) - sad * 0.04 + dizzy * 0.07 * Math.sin(t * 3.3) + waveOn * 0.04 * Math.sin(t * 3.6);
    tg.spinePitch = -0.02 + (reduced ? 0 : 0.014 * Math.sin(t * 1.6)) + (sleepy > 0.45 ? 0.05 : 0) + sad * 0.06 - thrilled * 0.035 + (listen ? -0.03 : 0);

    // arms at her sides, then the acts
    tg.rUp = 1.50; tg.rLow = 0.16; tg.rHand = 0;
    tg.lUp = -1.50; tg.lLow = -0.16; tg.lHand = 0;
    // wave: right arm lifted out past her hair, forearm up, hand waving
    if (waveOn > 0.001) {
      tg.rUp = lerp(tg.rUp, 0.12, waveOn); tg.rLow = lerp(tg.rLow, -1.50, waveOn);
      tg.rHand = waveOn * 0.5 * Math.sin(t * 9.5);
    }
    // hype: both arms thrown up in a V
    if (hypeOn > 0.001) {
      tg.rUp = lerp(tg.rUp, -0.85, hypeOn); tg.rLow = lerp(tg.rLow, -0.30, hypeOn);
      tg.lUp = lerp(tg.lUp, 0.85, hypeOn); tg.lLow = lerp(tg.lLow, 0.30, hypeOn);
      tg.rHand = hypeOn * 0.35 * Math.sin(t * 10.2); tg.lHand = -hypeOn * 0.35 * Math.sin(t * 10.2);
    }
    // motivate: right fist pumped up
    if (fistOn > 0.001) {
      tg.rUp = lerp(tg.rUp, -0.90, fistOn); tg.rLow = lerp(tg.rLow, -1.15, fistOn);
      tg.rHand = fistOn * 0.35 * Math.sin(t * 12.4);
    }
    // remind: right arm raised, hand up and still
    if (pointOn > 0.001) { tg.rUp = lerp(tg.rUp, -0.80, pointOn); tg.rLow = lerp(tg.rLow, -1.0, pointOn); }
    // upset: arms drawn in, elbows folded toward her middle
    if (upsetOn > 0.001) { tg.rUp = lerp(tg.rUp, 0.92, upsetOn); tg.rLow = lerp(tg.rLow, 1.55, upsetOn); tg.lUp = lerp(tg.lUp, -0.92, upsetOn); tg.lLow = lerp(tg.lLow, -1.55, upsetOn); }
    if (sleepy > 0.45) { tg.rLow = lerp(tg.rLow, 0.45, sleepy); tg.lLow = lerp(tg.lLow, -0.45, sleepy); }

    // listening: one hand cupped to her ear, head tilted and leaned toward the sound; the other hand rests open.
    // Sound onset lifts her head with a little perk; each loud pulse nods her along with the voice.
    if (lOn > 0.001) {
      const e = lOn, ck = ls.clock;
      const nod = reduced ? 0 : Math.sin(ck * 8.4) * lAmp * 0.032;
      tg.rUp = lerp(tg.rUp, 0.50, e);
      tg.rLow = lerp(tg.rLow, -2.92 + (reduced ? 0 : 0.045 * Math.sin(ck * 2.1)), e);
      tg.rHand = lerp(tg.rHand, 0.42, e);
      tg.lUp = lerp(tg.lUp, -1.45, e);
      tg.lLow = lerp(tg.lLow, -0.20 + (reduced ? 0 : 0.04 * Math.sin(ck * 1.7 + 1)), e);
      tg.lHand = lerp(tg.lHand, 0.0, e);
      tg.yaw += (-0.07 + (reduced ? 0 : 0.045 * lAmp * Math.sin(ck * 3.1))) * e;
      tg.pitch += (-0.045 - 0.085 * lPerk + nod) * e;
      tg.roll += (0.11 + (reduced ? 0 : 0.02 * Math.sin(ck * 1.9))) * e;
      tg.spineYaw += (0.04 + (reduced ? 0 : 0.055 * lAmp * Math.sin(ck * 2.3))) * e;
      tg.spinePitch += (-0.05 - 0.02 * lAmp) * e;
      tg.spineRoll += 0.028 * e;
      tg.relaxed = Math.max(tg.relaxed, 0.44 * e);
      tg.happy = Math.max(tg.happy, 0.10 * e + 0.14 * lPerk * e);
      tg.surprised = Math.max(tg.surprised, 0.55 * lPerk * e);
      tg.oh = Math.max(tg.oh, 0.20 * lPerk * e);
    }

    // face: visemes, eyes and brows
    const wob = 0.72 + 0.28 * Math.abs(Math.sin(t * 9.3 + 1.3 * Math.sin(t * 3.1)));
    tg.aa = clamp(level * 1.0, 0, 0.9) * (0.55 + 0.45 * wob) * (mouth === 'o' || mouth === 'shout' ? 0.25 : 1);
    tg.oh = clamp((mouth === 'shout' ? 0.75 : mouth === 'o' ? 0.6 : 0) + talkOn * 0.22 * (0.5 + 0.5 * Math.sin(t * 4.6)), 0, 0.85);
    tg.happy = clamp(Math.max(happy, thrilled * 0.92, mouth === 'grin' ? 0.8 : 0), 0, 1) * (1 - sad * 0.8);
    tg.relaxed = clamp((listen ? 0.45 : 0) + (talkOn > 0.1 && tg.happy < 0.35 && sad < 0.2 ? 0.3 : 0) + (think ? 0.12 : 0), 0, 1);
    tg.sad = clamp(sad * 0.95 + (sleepy > 0.45 ? 0.15 : 0), 0, 1);
    tg.angry = clamp((brow === 'angry' ? 0.82 : 0) + upsetOn * 0.45, 0, 1) * (1 - thrilled * 0.6) * (sad > 0.05 ? 1 : 0.6 + 0.4 * (brow === 'angry' ? 1 : 0));
    tg.surprised = clamp(surprised * 1.0, 0, 1);
    if (reduced) { tg.sad = Math.min(tg.sad, 0.75); tg.relaxed = Math.min(tg.relaxed, 0.4); }

    // touch reactions: each body part answers differently
    if (rOn > 0.001) {
      const e = rOn;
      if (rZone === 'head') {
        tg.happy = Math.max(tg.happy, 0.82 * e); tg.relaxed = Math.max(tg.relaxed, 0.45 * e);
        tg.roll += 0.11 * e * Math.sin(t * 7.5); tg.pitch += 0.05 * e;
        tg.spineRoll += 0.05 * e * Math.sin(t * 7.5);
      } else if (rZone === 'cheek') {
        tg.surprised = Math.max(tg.surprised, 0.72 * e * (1 - 0.45 * rP));
        tg.yaw += rSide * 0.28 * e; tg.roll += -rSide * 0.12 * e;
        tg.happy = Math.max(tg.happy, 0.35 * e); tg.aa = Math.max(tg.aa, 0.20 * e);
        tg.spineYaw += rSide * 0.07 * e;
      } else if (rZone === 'shoulder') {
        if (rSide >= 0) {
          tg.lUp = lerp(tg.lUp, -0.38 - 0.14 * Math.sin(t * 10), e);
          tg.lLow = lerp(tg.lLow, -0.95, e); tg.lHand = lerp(tg.lHand, -0.35 * e * Math.sin(t * 11), e);
        } else {
          tg.rUp = lerp(tg.rUp, 0.38 + 0.14 * Math.sin(t * 10), e);
          tg.rLow = lerp(tg.rLow, 0.95, e); tg.rHand = lerp(tg.rHand, 0.35 * e * Math.sin(t * 11), e);
        }
        tg.happy = Math.max(tg.happy, 0.62 * e); tg.relaxed = Math.max(tg.relaxed, 0.35 * e);
        tg.yaw += rSide * 0.16 * e; tg.roll += rSide * 0.07 * e;
      } else if (rZone === 'chest') {
        tg.surprised = Math.max(tg.surprised, 0.62 * e * (1 - 0.5 * rP));
        tg.happy = Math.max(tg.happy, 0.42 * e);
        tg.rUp = lerp(tg.rUp, 1.14, e); tg.rLow = lerp(tg.rLow, 1.52, e);
        tg.lUp = lerp(tg.lUp, -1.14, e); tg.lLow = lerp(tg.lLow, -1.52, e);
        tg.spinePitch += 0.05 * e; tg.pitch += 0.06 * e;
      } else if (rZone === 'waist') {
        tg.happy = Math.max(tg.happy, 0.86 * e); tg.relaxed = 0;
        tg.spineRoll += 0.16 * e * Math.sin(t * 22); tg.spineYaw += 0.12 * e * Math.sin(t * 17);
        tg.roll += 0.08 * e * Math.sin(t * 18); tg.pitch += 0.04 * e;
        tg.rUp = lerp(tg.rUp, 1.34 + 0.12 * Math.sin(t * 18), e); tg.lUp = lerp(tg.lUp, -1.34 - 0.12 * Math.sin(t * 18), e);
        tg.rLow = lerp(tg.rLow, 0.55, e); tg.lLow = lerp(tg.lLow, -0.55, e);
        tg.aa = Math.max(tg.aa, 0.34 * e); tg.oh = Math.max(tg.oh, 0.20 * e);
      } else if (rZone === 'hip') {
        tg.happy = Math.max(tg.happy, 0.70 * e);
        tg.spineYaw += 0.24 * e * Math.sin(t * 8); tg.spineRoll += -0.10 * e * Math.sin(t * 8);
        tg.roll += 0.09 * e * Math.sin(t * 8); tg.yaw += 0.10 * e * Math.sin(t * 8);
        tg.rUp = lerp(tg.rUp, 1.14, e); tg.rLow = lerp(tg.rLow, 1.72, e); tg.rHand = lerp(tg.rHand, 0.2 * e, e);
        tg.lUp = lerp(tg.lUp, -1.42, e); tg.lLow = lerp(tg.lLow, 0.12 + 0.12 * Math.sin(t * 8), e);
      } else if (rZone === 'legs') {
        tg.surprised = Math.max(tg.surprised, 0.55 * e * (1 - 0.4 * rP));
        tg.happy = Math.max(tg.happy, 0.30 * e);
        tg.rUp = lerp(tg.rUp, 0.95, e); tg.lUp = lerp(tg.lUp, -0.95, e);
        tg.rLow = lerp(tg.rLow, 0.08 + 0.10 * Math.sin(t * 10), e); tg.lLow = lerp(tg.lLow, -0.08 - 0.10 * Math.sin(t * 10), e);
        tg.roll += 0.13 * e * Math.sin(t * 10); tg.spinePitch += 0.04 * e * Math.sin(t * 10);
        tg.aa = Math.max(tg.aa, 0.18 * e);
      } else if (rZone === 'feet') {
        tg.happy = Math.max(tg.happy, 0.64 * e); tg.relaxed = Math.max(tg.relaxed, 0.30 * e);
        tg.spinePitch += 0.22 * e * Math.sin(Math.PI * rP); tg.pitch += 0.12 * e * Math.sin(Math.PI * rP);
        tg.roll += 0.05 * e;
        tg.rUp = lerp(tg.rUp, 1.28, e); tg.lUp = lerp(tg.lUp, -1.28, e);
        tg.rLow = lerp(tg.rLow, 0.55, e); tg.lLow = lerp(tg.lLow, -0.55, e);
        tg.rHand = lerp(tg.rHand, 0.3 * e, e); tg.lHand = lerp(tg.lHand, -0.3 * e, e);
      }
    }

    // dance choreography: full-body on-beat moves, eased in and out so posing never snaps
    const danceW = updateDance(tg, now, reduced);
    if (danceW > 0.001) {
      tg.happy = clamp(Math.max(tg.happy, 0.42 * danceW), 0, 1);
      tg.surprised = Math.max(0, tg.surprised * (1 - 0.7 * danceW));
      tg.sad = Math.max(0, tg.sad * (1 - 0.7 * danceW));
      tg.angry *= 1 - danceW;
    }

    // blink timer (real time so it also works in reduced motion, gently)
    if (!reduced) {
      S.blinkPhase += dt;
      if (S.blinkPhase > S.blinkAt) {
        S.blinkPhase = 0; S.blinkAt = 2.4 + 2.2 * (0.5 + 0.5 * Math.sin(t * 12.9898 + 4.1414));
      }
      tg.blink = S.blinkPhase < 0.15 ? Math.sin((S.blinkPhase / 0.15) * Math.PI) : 0;
    } else tg.blink = Math.max(0, Math.sin(((now * 0.21) % 1) * Math.PI)) < 0.04 ? 0.85 : 0;

    // smooth toward the targets (snappy when calm/fast acts; reduced motion snaps directions but keeps the act)
    const a = reduced ? 1 : 1 - Math.exp(-dt * (act ? 13 : 9));
    for (const key of Object.keys(q)) {
      if (key === 'blink' && !reduced) { q.blink = tg.blink; continue; }
      if (key === 'aa' || key === 'oh') { q[key] = lerp(q[key], tg[key], 1 - Math.exp(-dt * 26)); continue; }
      q[key] = lerp(q[key], tg[key], a);
    }

    // gaze target in world space (head/eye follow the pointer; thinking looks up and aside)
    const eyeY = S.eyeY, headY = S.headY;
    const lk = S.lookTarget;
    if (lk) {
      if (think) lk.position.set(-0.35 + 0.1 * Math.sin(t * 1.4), eyeY + 0.35, 0.9);
      else lk.position.set(lx * 0.75, eyeY - ly * 0.42, 1.2);
      lk.position.x = lerp(lk.position.x, lk.position.x, 1);
    }
    // camera: full-body figure, head to shoes, with headroom for raised arms and hops
    const cam = S.camera;
    cam.position.set(0, S.camY, S.camZ);
    cam.lookAt(0, S.camY, 0);
    cam.updateProjectionMatrix();

    pose(vrm, q);
    S.dbg = { rUp: q.rUp, lUp: q.lUp, tgUp: tg.rUp, hype: hypeOn, wave: waveOn, fist: fistOn, act, mode: vrm.meta?.metaVersion, nz: vrm.humanoid.getNormalizedBoneNode('rightUpperArm')?.rotation.z, raw: vrm.humanoid.getRawBoneNode?.('rightUpperArm')?.rotation?.z, auto: vrm.humanoid.autoUpdateHumanBones };
    const em = vrm.expressionManager;
    if (em) {
      const set = (n, v) => { try { em.setValue(n, clamp(v, 0, 1)); } catch (_) { /* preset absent */ } };
      const closedEyes = clamp(q.happy * 1.15, 0, 1);
      set('blink', Math.max(q.blink, closedEyes * 0.92, q.sad * 0.25, sleepy > 0.45 ? 0.55 + 0.25 * Math.min(1, q.sad) : 0));
      set('happy', q.happy);
      set('relaxed', q.relaxed);
      set('sad', q.sad);
      set('angry', q.angry);
      set('surprised', q.surprised);
      set('aa', q.aa); set('oh', q.oh);
    }
    vrm.update(dt);
    S.renderer.render(S.scene, cam);

    // ----- 2D layer: aura, petals, stars, hearts in screen space around (x, y)
    const cx = x, cy = y - H * 0.06;
    const auraR = H * (0.62 + 0.03 * Math.sin(t * 1.1) + 0.05 * thrilled - 0.03 * sad);
    const g = c.createRadialGradient(cx, cy, H * 0.02, cx, cy, auraR);
    const hot = sad > 0.3 ? `rgba(120,170,230,${0.24 + 0.08 * sad})` : `rgba(190,236,255,${0.26 + 0.12 * thrilled})`;
    g.addColorStop(0, hot);
    g.addColorStop(0.42, `rgba(255,158,206,${0.17 + 0.08 * thrilled - 0.09 * sad})`);
    g.addColorStop(0.74, 'rgba(128,142,255,0.09)');
    g.addColorStop(1, 'rgba(128,142,255,0)');
    c.save();
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, auraR, 0, TAU); c.fill();

    const U = H / 100; // one percent of her drawn height
    const px = (ux) => cx + ux * U, py = (uy) => cy + uy * U;
    if (!reduced) {
      const petals = [[-40, 0.50, 5.2, '#ff9fc6', 0.5], [38, 0.38, 4.6, '#ffbcd8', 1.9], [-30, 0.62, 3.8, '#ff8fbd', 3.1], [33, 0.55, 4.2, '#ffcbe2', 4.2], [-46, 0.44, 3.4, '#b3dcff', 5.0], [45, 0.66, 3.8, '#ffb0d2', 0.9], [-16, 0.74, 3.3, '#ffd6e8', 2.6], [20, 0.47, 3.3, '#ffa8cc', 5.6]];
      for (let i = 0; i < petals.length; i++) {
        const [uox, sp, pr, col, ph] = petals[i];
        const fall = ((ph * 0.13 + t * sp * 0.18) % 1 + 1) % 1;
        const vx = uox + Math.sin(t * 1.1 + ph * 2.1 + i) * 4 + uox * 0.08 * Math.sin(fall * 5 + ph);
        const vy = -56 + fall * 118;
        const alpha = Math.sin(fall * Math.PI) * (0.72 + 0.2 * thrilled) * (1 - 0.45 * sad);
        if (alpha > 0.03) petal(c, px(vx), py(vy), pr * U, (t * sp + ph) + Math.sin(t * 0.9 + ph) * 0.5, col, alpha, i % 2 === 0);
      }
      const spark = [[-44, -44, '#e4f5ff'], [42, -50, '#ffd0e2'], [47, -22, '#c4d6ff'], [-47, -18, '#bfeaff'], [35, -63, '#fff7e4'], [-31, -60, '#ffe0ee'], [-52, -33, '#dff1ff'], [52, -39, '#ffd9e8'], [24, -67, '#eef8ff'], [-21, -68, '#ffd4e6']];
      for (let i = 0; i < spark.length; i++) {
        const [sx, sy, col] = spark[i];
        const tw = 0.3 + 0.7 * Math.abs(Math.sin(t * 1.25 + i * 1.7));
        star4(c, px(sx + Math.sin(t * 0.8 + i) * 1.2), py(sy), ((i % 2 ? 1.9 : 2.7) * U) * (0.7 + 0.3 * tw) * (1 + 0.25 * thrilled + 0.3 * hypeOn + 0.3 * surprised), t * 0.4 + i, col, tw * 0.92 * (1 - 0.5 * sad));
      }
      if (thrilled > 0.25) {
        for (let i = 0; i < 5; i++) {
          const ph = ((t * 0.42 + i * 0.23) % 1 + 1) % 1;
          const hx = [-36, 34, -24, 29, -6][i] + Math.sin(t * 1.6 + i * 2) * 2.4, hy = -24 - ph * 36;
          heart(c, px(hx), py(hy), (2.2 + (i % 2) * 0.9) * U, i % 2 ? '#ff7fae' : '#9fd8ff', Math.sin(ph * Math.PI) * thrilled * 0.92);
        }
      }
      if (hypeOn > 0.05 || fistOn > 0.05) {
        for (let i = 0; i < 8; i++) {
          const ang = i * (TAU / 8) + t * 1.4, r = (37 + 3.5 * Math.sin(t * 8 + i)) * U;
          star4(c, cx + Math.cos(ang) * r * 0.95, cy - 6 * U + Math.sin(ang) * r * 1.08, (1.8 + 1.1 * (hypeOn + fistOn)) * U, -t * 2 + i, i % 2 ? '#fff3c4' : '#ffd0e4', clamp(hypeOn + fistOn, 0, 1) * 0.9);
        }
      }
      if (dizzy > 0.3) {
        for (let i = 0; i < 4; i++) {
          const ang = t * 4.2 + i * (TAU / 4);
          star4(c, cx + Math.cos(ang) * 23 * U, cy - 33 * U + Math.sin(ang) * 4.5 * U, (2.2 + 0.55 * Math.sin(ang)) * U, ang, i % 2 ? '#fff3b0' : '#ffd0e2', dizzy * (0.55 + 0.45 * Math.sin(ang)));
        }
      }
    }
    c.restore();

    // hop / lean in pixels (act bodies)
    let hop = 0, dxp = 0;
    if (!reduced) {
      hop += Math.sin(t * 1.75) * 0.006 * H;
      if (waveOn > 0.01) { hop -= Math.abs(Math.sin(t * 5.2)) * 0.03 * H * waveOn; dxp += 0.012 * H * waveOn; }
      if (hypeOn > 0.01) hop -= Math.abs(Math.sin(t * 7.6)) * 0.045 * H * hypeOn;
      if (fistOn > 0.01) hop -= Math.abs(Math.sin(t * 6.2)) * 0.032 * H * fistOn;
      if (pointOn > 0.01) dxp += 0.008 * H * pointOn;
      if (upsetOn > 0.01) dxp += 0.008 * H * Math.sin(t * 36) * upsetOn;
      if (sad > 0.01 && upsetOn < 0.01) dxp += 0.003 * H * Math.sin(t * 31) * sad;
      if (dizzy > 0.3) dxp += 0.010 * H * Math.sin(t * 2.6) * dizzy;
      if (surprised > 0.05) hop -= 0.028 * H * surprised * (0.5 + 0.5 * Math.abs(Math.sin(t * 9)));
      if (danceW > 0.01) {
        const db = (now - (S.dance?.start ?? now)) * ((S.dance?.bpm ?? 112) / 60);
        dxp += 0.010 * H * Math.sin(db * Math.PI * 0.5) * danceW;
        hop -= 0.010 * H * Math.abs(Math.sin(db * Math.PI)) * danceW;
      }
      if (lOn > 0.01) {
        // listening: a light sway; a small hop at speech onset; a gentle bounce with the loudest syllables
        dxp += 0.004 * H * Math.sin(t * 1.6) * lOn;
        hop -= Math.sin(lPerk * Math.PI) * 0.022 * H * lOn;
        hop -= 0.004 * H * lAmp * Math.abs(Math.sin(ls.clock * 8.4)) * lOn;
      }
      if (rOn > 0.001) {
        if (rZone === 'head') hop -= Math.abs(Math.sin(t * 8.5)) * 0.018 * H * rOn;
        else if (rZone === 'waist') { dxp += 0.010 * H * Math.sin(t * 21) * rOn; hop -= Math.abs(Math.sin(t * 12)) * 0.012 * H * rOn; }
        else if (rZone === 'hip') dxp += 0.018 * H * Math.sin(t * 7.5) * rOn;
        else if (rZone === 'legs') dxp += 0.022 * H * Math.sin(t * 9) * rOn;
        else if (rZone === 'feet') hop += 0.020 * H * Math.sin(Math.PI * rP) * rOn;
        else if (rZone === 'chest') hop -= 0.008 * H * rOn * (0.5 + 0.5 * Math.sin(t * 10));
      }
    }
    const px0 = cx - W / 2, py0 = cy - H * 0.44;
    c.save();
    c.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in c) c.imageSmoothingQuality = 'high';
    c.globalAlpha = 0.96;
    c.drawImage(S.canvas, px0 + dxp, py0 + hop, W, H);
    c.restore();
    // a star glint on her crystal flower pin (upper-left of her face)
    if (!reduced) {
      const gl = Math.max(0, Math.cos(t * 1.3 + 1)) ** 10;
      if (gl > 0.05) star4(c, px0 + W * 0.335 + dxp, py0 + H * 0.30 + hop, (1.6 + 3.2 * gl) * U, t * 0.6, '#f4fbff', gl * 0.95);
    }
    // listening skill marks: sound arcs at her cupped ear (viewer's left), stronger with the mic level
    if (lOn > 0.003) {
      const ex = px(-6.8) + dxp, ey = py(-22.5) + hop;
      glow(c, ex, ey, (6 + 4.5 * lAmp) * U, 'rgba(150,225,255,0.30)', lOn * (0.34 + 0.30 * lAmp));
      for (let i = 0; i < 3; i++) {
        const beat = reduced ? 0.35 + i * 0.25 : ((ls.clock * (0.85 + 0.7 * lAmp) + i * 0.33) % 1 + 1) % 1;
        const ar = (5.6 + beat * (8.5 + 6.5 * lAmp)) * U;
        const span = 0.62 - 0.10 * beat;
        c.save();
        c.globalAlpha *= lOn * (0.22 + 0.68 * lAmp) * Math.sin(beat * Math.PI);
        c.strokeStyle = i === 1 ? '#ffb9d8' : '#aee8ff';
        c.lineWidth = (1.05 + 0.55 * lAmp) * U;
        c.lineCap = 'round';
        c.beginPath(); c.arc(ex, ey, ar, Math.PI - span, Math.PI + span); c.stroke();
        c.restore();
      }
      if (lPerk > 0.01) {
        const ringR = (6 + (1 - lPerk) * 17) * U;
        c.save(); c.globalAlpha *= lPerk * 0.8; c.strokeStyle = '#fff4c6'; c.lineWidth = 1.5 * U;
        c.beginPath(); c.arc(ex, ey, ringR, Math.PI - 0.75, Math.PI + 0.75); c.stroke(); c.restore();
        for (let i = 0; i < 2; i++) {
          star4(c, px(i ? 6 : -4) + dxp + (i ? 1 : -1) * (3 + 4 * (1 - lPerk)) * U, py(-42 - 6 * (1 - lPerk)) + hop, (1.9 + 0.6 * i) * U, lPerk * 3 + i, i ? '#ffd0e4' : '#e4f6ff', lPerk * 0.95 * lOn);
        }
      }
    }
    // touch reaction marks: one flavour per body part, in front of her
    if (rOn > 0.003) {
      const e = rOn;
      if (rZone === 'head') {
        for (let i = 0; i < 3; i++) {
          const ph = ((rP + i * 0.28) % 1 + 1) % 1;
          heart(c, px([-11, 0, 11][i]) + dxp + Math.sin(t * 3 + i) * 1.5 * U, py(-42 - ph * 9) + hop, (2.2 + (i % 2) * 0.8) * U, i % 2 ? '#ff8fbd' : '#9fd8ff', e * Math.sin(ph * Math.PI) * 0.9);
        }
      } else if (rZone === 'cheek') {
        for (const s of [-1, 1]) {
          c.save(); c.globalAlpha *= e * 0.68;
          const gx = px(s * 3.6) + dxp, gy = py(-20.5) + hop;
          const g = c.createRadialGradient(gx, gy, 0, gx, gy, 2.9 * U);
          g.addColorStop(0, 'rgba(255,130,170,0.8)'); g.addColorStop(0.6, 'rgba(255,150,185,0.35)'); g.addColorStop(1, 'rgba(255,150,185,0)');
          c.fillStyle = g; c.beginPath(); c.ellipse(gx, gy, 3.4 * U, 2.1 * U, 0, 0, TAU); c.fill(); c.restore();
        }
      } else if (rZone === 'shoulder') {
        for (let i = 0; i < 4; i++) {
          const ang = t * 5 + i * (TAU / 4);
          star4(c, px(rSide * 15) + dxp + Math.cos(ang) * 3 * U, py(-29) + hop + Math.sin(ang) * 3 * U, 1.8 * U, ang, i % 2 ? '#ffd0e4' : '#bfeaff', e * (0.5 + 0.5 * Math.sin(ang)));
        }
      } else if (rZone === 'chest') {
        glow(c, px(0) + dxp, py(-6) + hop, (9 + 3 * Math.sin(t * 10)) * U, 'rgba(255,150,190,0.45)', e * 0.55);
        for (let i = 0; i < 2; i++) {
          const ph = ((rP * 1.4 + i * 0.5) % 1 + 1) % 1;
          heart(c, px(0) + dxp + Math.sin(ph * 7 + i) * 2 * U, py(-6 - ph * 10) + hop, (2.0 + ph * 1.2) * U, '#ff9fc6', e * Math.sin(ph * Math.PI) * 0.9);
        }
      } else if (rZone === 'waist') {
        for (let i = 0; i < 4; i++) {
          const s = i % 2 ? 1 : -1;
          star4(c, px(s * (9 + 2 * Math.sin(t * 14 + i))) + dxp, py(0 + i * 2.2) + hop, 1.7 * U, t * 6 * s, i % 2 ? '#fff3c4' : '#ffd0e4', e * 0.85);
        }
      } else if (rZone === 'hip') {
        for (let i = 0; i < 5; i++) {
          const ang = rP * TAU * 1.5 + i * (TAU / 5);
          petal(c, px(Math.cos(ang) * 12) + dxp, py(8 + Math.sin(ang) * 5) + hop, 2.1 * U, ang * 2, i % 2 ? '#ffb0d2' : '#b3dcff', e * 0.85, i % 2 === 0);
        }
      } else if (rZone === 'legs') {
        for (let i = 0; i < 4; i++) {
          const s = i % 2 ? 1 : -1;
          star4(c, px(s * (11 + 2 * Math.sin(t * 9 + i))) + dxp, py(16 + i * 5) + hop, 1.9 * U, t * 4 * s + i, i % 2 ? '#e4f5ff' : '#ffd6e7', e * 0.85);
        }
      } else if (rZone === 'feet') {
        for (let i = 0; i < 6; i++) {
          const s = i % 2 ? 1 : -1, yy = 39 + (i >> 1) * 4;
          star4(c, px(s * (9 + 2 * (i >> 1))) + dxp + Math.sin(t * 6 + i) * 1.2 * U, py(yy) + hop, 2.0 * U, t * 5 + i, i % 3 ? '#e4f5ff' : '#ffd0e4', e * (0.6 + 0.4 * Math.abs(Math.sin(t * 4 + i))));
        }
      }
    }
    // feeling marks drawn in front
    if (sad > 0.05 && !reduced) {
      const tp = (t * 0.42) % 1;
      const tx = px0 + W * 0.60 + dxp, ty = py0 + H * 0.42 + hop + tp * H * 0.10;
      c.save(); c.globalAlpha *= sad * Math.sin(tp * Math.PI) * 0.92; c.fillStyle = '#bfe6ff';
      c.beginPath(); c.moveTo(tx, ty - 1.6 * U); c.bezierCurveTo(tx + 1.7 * U, ty + 0.4 * U, tx + 1.5 * U, ty + 2.2 * U, tx, ty + 2.2 * U); c.bezierCurveTo(tx - 1.5 * U, ty + 2.2 * U, tx - 1.7 * U, ty + 0.4 * U, tx, ty - 1.6 * U); c.fill();
      c.restore();
    }
    if (surprised > 0.05) {
      const pop = 1 + 0.16 * (reduced ? 0 : Math.sin(t * 14));
      c.save(); c.globalAlpha *= surprised; c.translate(px0 + W * 0.87 + dxp, py0 + H * 0.14 + hop); c.scale(pop * U, pop * U); c.rotate(0.12);
      c.fillStyle = '#e8f7ff'; c.strokeStyle = 'rgba(120,170,255,0.95)'; c.lineWidth = 0.8;
      c.beginPath(); c.moveTo(-1.7, -6.8); c.lineTo(1.7, -6.8); c.lineTo(0.8, 0); c.lineTo(-0.8, 0); c.closePath(); c.fill(); c.stroke();
      c.beginPath(); c.arc(0, 3.1, 1.35, 0, TAU); c.fill(); c.stroke(); c.restore();
    }
    if (sleepy > 0.45) {
      c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#dff1ff';
      for (let i = 0; i < 3; i++) {
        const ph = reduced ? (0.25 + i * 0.25) : ((t * 0.32 + i * 0.33) % 1 + 1) % 1;
        const zs = (4.2 + ph * 4.6) * U, za = Math.sin(ph * Math.PI) * clamp((sleepy - 0.45) * 2.2, 0, 1);
        c.save(); c.globalAlpha *= za * 0.92; c.translate(px0 + W * (0.80 + ph * 0.12 + 0.04 * Math.sin(ph * 7 + i)) + dxp, py0 + H * (0.16 - ph * 0.16) + hop); c.rotate(0.18 * Math.sin(ph * 6 + i));
        c.font = `700 ${zs.toFixed(1)}px "Segoe UI", system-ui, sans-serif`; c.fillText('z', 0, 0); c.restore();
      }
      c.restore();
    }
    if (talkOn > 0.08 && !reduced) {
      for (let i = 0; i < 3; i++) {
        const ph = ((t * 0.9 + i * 0.33) % 1 + 1) % 1;
        star4(c, px0 + W * (0.84 + ph * 0.10 + i * 0.02) + dxp, py0 + H * (0.40 - ph * 0.14) + hop, (1.1 + 0.55 * Math.sin(ph * Math.PI)) * U, ph * 3 + i, i % 2 ? '#e4f5ff' : '#ffd6e7', talkOn * Math.sin(ph * Math.PI) * 0.85);
      }
    }
  }

  // ---------- touch zones: map a pointer offset from her body point (m.x, m.y) to a body part
  // Uses the last drawn figure height so the zones follow the full-body framing at any size.
  function zoneAt(dx, dy) {
    const fr = S.frame;
    if (!fr || !fr.H) return null;
    const u = dx / fr.H, v = dy / fr.H + 0.5, au = Math.abs(u);
    if (v < 0.08 || v > 1.02 || au > 0.30) return null;
    if (v < 0.165) return au <= 0.095 ? 'head' : null;
    if (v < 0.30) {
      if (au <= 0.065) return 'cheek';
      if (au <= 0.125) return 'head';
      return au <= 0.23 && v > 0.265 ? 'shoulder' : null;
    }
    if (au >= 0.075 && au <= 0.24 && v < 0.50) return 'shoulder';
    if (v < 0.455) return au <= 0.075 ? 'chest' : null;
    if (v < 0.565) return au <= 0.10 ? 'waist' : null;
    if (v < 0.675) return au <= 0.135 ? 'hip' : null;
    if (v < 0.90) return au <= 0.115 ? 'legs' : null;
    return au <= 0.14 ? 'feet' : null;
  }

  const ZONE_DUR = { head: 1.15, cheek: 1.25, shoulder: 1.35, chest: 1.35, waist: 1.45, hip: 1.5, legs: 1.35, feet: 1.55 };
  function react(zone, side) {
    const z = String(zone || '');
    if (!(z in ZONE_DUR)) return false;
    S.react = { zone: z, t: 0, dur: ZONE_DUR[z], side: side && side < 0 ? -1 : 1 };
    return true;
  }

  function draw(ctx, x, y, radius, st, level, pen) {
    if (pen || S.status !== 'ready' || !S.vrm || !ctx || typeof ctx.drawImage !== 'function') return false;
    try {
      const r = radius || 44;
      const st0 = st || {};
      if (st0.desktop) {
        // The desktop waifu fills ~half the screen regardless of how small the overlay patch used to be.
        ctx.save();
        paint(ctx, x, y, r, st0, level || 0, desktopHeight(r, st0.viewportH) / (BASE_H * r));
        ctx.restore();
        return true;
      }
      let vis = 350;
      try {
        const m = ctx.getTransform && ctx.getTransform();
        if (m && ctx.canvas && ctx.canvas.height) vis = ctx.canvas.height / (Math.hypot(m.a, m.b) || 1) / (r / 100);
      } catch (_) { /* keep the base size */ }
      const f = vis > 430 ? clamp(vis * 0.72, 310, 900) / 310 : 0.94;
      ctx.save();
      paint(ctx, x, y, r, st0, level || 0, f);
      ctx.restore();
      return true;
    } catch (e) { S.error = String((e && e.stack) || e); try { ctx.restore(); } catch (_) { /* ignore */ } return false; }
  }

  R.lookvrm = { draw, zoneAt, react, desktopHeight, dance: startDance, stopDance, moves: DANCE_MOVES, styles: Object.keys(DANCE_STYLES),
    get dancing() { return !!S.dance; }, get danceInfo() { return S.dance ? { ...S.dance, moves: [...S.dance.moves] } : null; },
    get frame() { return S.frame ? { ...S.frame } : null; }, get ready() { return S.status === 'ready'; }, get failed() { return S.status === 'failed'; }, get status() { return S.status; }, get error() { return S.error; }, get info() { return { base, status: S.status, error: S.error, stage: S.stage, booted: S.booted, onload: S.onload, onerror: S.onerror, dbg: S.dbg }; } };

  // Load the three.js + three-vrm bundle, then the VRM itself, after the page has painted its first frame.
  if (typeof document !== 'undefined' && typeof window !== 'undefined' && !window.__ROAMIE_NO_VRM) {
    const boot = () => {
      S.booted = (S.booted || 0) + 1;
      if (window.RoamieVRM) { try { start(); } catch (e) { S.error = String((e && e.stack) || e); S.status = 'failed'; } return; }
      try {
        const sc = document.createElement('script');
        sc.src = base + 'vrm-bundle.js';
        sc.onload = () => { S.onload = (S.onload || 0) + 1; try { start(); } catch (e) { S.error = String((e && e.stack) || e); S.status = 'failed'; } };
        sc.onerror = (e) => { S.onerror = String((e && e.message) || 'error'); S.status = 'failed'; };
        document.head.appendChild(sc);
      } catch (e) { S.error = String((e && e.stack) || e); S.status = 'failed'; }
    };
    if (document.readyState === 'complete') setTimeout(boot, 400);
    else window.addEventListener('load', () => setTimeout(boot, 400), { once: true });
  }
})();
