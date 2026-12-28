// HANA as a real 3D model: the new Girl2 mesh (hana/models/girl2.glb, palette in vertex colours + the per-vertex
// look sidecar girl2-look.bin), rendered with three.js (the bundle lookvrm.js loads: window.RoamieVRM) and painted
// with the same shader as the Hana companion app - procedural anime face (eyes with catch-lights, brows, blush
// hatch, lips, voice-driven mouth), head turning about the neck through her per-vertex head weights, and the
// studio rig (hemisphere fill, warm key, two mood-tinted rim lights, soft environment).
//
// R.lookhana.draw(ctx, x, y, radius, st, level, pen) works in the same 100-unit grid as lookfull.js: her whole
// figure stands 310 units tall from the top of her hair (-164) to her feet (+146), surrounded by the ice-blue /
// sakura aura, petals and stars. It returns false until the model has loaded (and in pen mode), so people.js
// falls back to the 2D reference sprite (lookfull.js) while she loads, then the drawn portrait (look3d.js).
// Feelings: breathing, idle sway, gaze-following head turn, listening tilt, thinking tilt, lip-sync to the real
// voice level, blinking, and the sidekick's acts (wave, hype, motivate, remind, upset) with hops and head beats.
(() => {
  const R = (window.Roamie = window.Roamie || {});
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const GLW = 640, GLH = 850; // offscreen render size (aspect 0.7529)
  const PX_PER_UNIT = 1 / 310; // one 100-unit-grid unit in world space (her figure is 1.0 world tall)

  let base = '';
  try {
    if (typeof document !== 'undefined') {
      const cs = document.currentScript;
      if (cs && cs.src) base = cs.src.replace(/[^/]*$/, '');
      else base = location.href.replace(/[^/]*$/, '');
      if (base && base[0] !== '/' && !/^[a-z]+:\/\//i.test(base) && !/^file:/i.test(base)) base = location.href.replace(/[^/]*$/, '') + base;
    }
  } catch (_) { base = ''; }

  const MODEL_URL = 'aizxxen-art/hana.glb';
  const LOOK_URL = 'aizxxen-art/hana-look.bin';

  const S = {
    status: 'idle', // idle | loading | ready | failed
    stage: '', error: '', booted: 0, onload: 0, onerror: '',
    THREE: null, renderer: null, scene: null, camera: null, model: null, canvas: null,
    pivot: null, rig: null, hemi: null, key: null, rimA: null, rimB: null, fill: null,
    rimACol: null, rimBCol: null, cTmp: null, blinkAt: 2.2, blinkPhase: 0, last: 0,
    cur: { nod: 0.02, yaw: 0, roll: 0.03, lean: 0, bounce: 0, sway: 0, blush: 0.28, smile: 0.6, open: 0, blink: 0, droop: 0, browR: 0.1, browT: 0.05, wide: 0, squint: 0.4, bright: 1, warm: 0, blue: 0 },
  };

  // ---- the Girl2 shader (from hana/src/avatar.js): head-weight vertex turn + procedural face in the fragment stage
  const VERT_PARS = `
    attribute vec4 aLook;
    uniform mat3 uHeadR;
    uniform vec3 uHeadP;
    varying float vClass;
    varying vec3 vObjPos;
  `;
  const VERT_BODY = `
    vObjPos = position;
    vClass = aLook.x;
    {
      vec3 hp = position - uHeadP;
      vec3 turned = uHeadP + uHeadR * hp;
      transformed = mix(transformed, turned, aLook.y / 255.0);
    }
  `;
  const FRAG_PARS = `
    uniform float uTime, uOpen, uSmile, uBlush, uBlink, uDroop, uBrowR, uBrowT, uWide, uSquint;
    varying float vClass;
    varying vec3 vObjPos;
    float sm(float a, float b, float x) { return smoothstep(a, b, x); }
    float inv(float a, float b, float x) { return 1.0 - smoothstep(a, b, x); }
    vec3 C(float r, float g, float b) { return pow(vec3(r, g, b), vec3(2.2)); }
    // one anime eye at lateral centre c.x, vertical centre c.y. mir=+1 when the outer corner is toward +Z.
    vec3 paintEye(vec3 col, vec2 p, vec2 c, float mir) {
      vec2 q = p - c;
      float a = q.x * mir;
      float hw = 0.0132 + 0.0014 * uWide;
      float hh = 0.0108 + 0.0016 * uWide;
      float u = a / hw;
      float v = q.y / hh;
      float vTop = 1.03 - 1.30 * uDroop - 0.50 * uSquint;
      vTop = mix(vTop, -1.30, uBlink);
      float vBot = -0.98 + 0.62 * max(uSquint, 0.0) + 0.30 * uDroop + 0.35 * uBlink;
      // sclera opening: ellipse clipped between the lids
      float inside = inv(0.86, 1.0, length(vec2(u, v))) * inv(vTop - 0.05, vTop + 0.08, v) * sm(vBot - 0.08, vBot + 0.05, v);
      vec3 eye = C(0.96, 0.95, 1.0);
      eye = mix(eye, C(0.74, 0.78, 0.94), sm(0.25, 1.0, v) * 0.55);
      // iris, drawn in un-mirrored coords so the highlights sit on the same side of both eyes
      vec2 ip = vec2(u * mir, v + 0.03);
      float rI = length(vec2(ip.x / 0.60, ip.y / 0.66));
      float inIris = inv(0.90, 1.02, rI);
      vec3 iris = mix(C(0.09, 0.16, 0.52), C(0.20, 0.48, 0.92), sm(-0.55, 0.30, ip.y));
      iris = mix(iris, C(0.50, 0.86, 1.0), sm(0.05, 0.62, ip.y) * inv(0.55, 0.72, abs(ip.x)));
      iris = mix(iris, C(0.04, 0.06, 0.24), sm(0.80, 0.98, rI));
      float rP = length(vec2(ip.x / 0.23, (ip.y - 0.01) / 0.34));
      iris = mix(iris, C(0.03, 0.04, 0.13), inv(0.72, 1.0, rP));
      float hi = inv(0.13, 0.20, length(vec2(ip.x + 0.24, ip.y - 0.30)));
      float hi2 = inv(0.06, 0.11, length(vec2(ip.x - 0.26, ip.y + 0.26)));
      iris = mix(iris, vec3(1.0), max(hi, hi2 * 0.85));
      eye = mix(eye, iris, inIris);
      col = mix(col, eye, inside);
      // upper lash line (follows the lid, becomes the closed-lid line during a blink)
      float arc = sqrt(max(0.0, 1.0 - 0.82 * u * u));
      float vl = vTop * arc;
      float lash = inv(0.02, 0.15, abs(v - vl)) * inv(0.90, 1.12, abs(u));
      float wing = inv(0.0, 0.10, abs(v - (vl + 0.22 * (u - 0.95)))) * sm(0.80, 0.95, u) * inv(1.05, 1.45, u) * (1.0 - sm(0.2, 0.6, uBlink));
      lash = max(lash, wing * 0.9);
      col = mix(col, C(0.07, 0.05, 0.13), clamp(lash, 0.0, 1.0) * 0.95);
      // soft lower lash hint
      float low = inv(0.0, 0.06, abs(v - (vBot - 0.02) * sqrt(max(0.0, 1.0 - 0.9 * u * u))));
      low *= inv(0.25, 0.85, abs(u)) * (1.0 - sm(0.2, 0.6, uBlink));
      col = mix(col, C(0.20, 0.14, 0.25), low * 0.35 * inside);
      // brow
      float vb = 1.56 + uBrowR * 0.42 + uBrowT * 0.24 * (-u) - 0.12 * u * u;
      float brow = inv(0.035, 0.12, abs(v - vb)) * inv(0.62, 1.05, abs(u + 0.05));
      col = mix(col, C(0.42, 0.38, 0.60), brow * 0.72);
      return col;
    }
  `;
  const FRAG_BODY = `
    {
      if (vClass < 0.5) {
        vec3 q = vObjPos;
        vec2 p = vec2(q.z, q.y);
        float fm = sm(0.040, 0.054, q.x) * inv(0.060, 0.070, abs(q.z)) * sm(0.842, 0.852, q.y) * inv(0.938, 0.952, q.y);
        if (fm > 0.001) {
          vec3 skinTone = diffuseColor.rgb;
          // blush on both cheeks (with a little across the nose)
          vec2 bL = (p - vec2(0.033, 0.886)) / vec2(0.0145, 0.0085);
          vec2 bR = (p - vec2(-0.031, 0.885)) / vec2(0.0145, 0.0085);
          vec2 bM = (p - vec2(0.001, 0.889)) / vec2(0.010, 0.006);
          float blush = exp(-dot(bL, bL)) + exp(-dot(bR, bR)) + 0.35 * exp(-dot(bM, bM));
          diffuseColor.rgb = mix(diffuseColor.rgb, C(1.0, 0.40, 0.55), clamp(blush, 0.0, 1.0) * uBlush * 0.58);
          // blush hatching: three short diagonal strokes per cheek (anime shorthand)
          float hatch = 0.0;
          for (int i = 0; i < 3; i++) {
            float o = (float(i) - 1.0) * 0.0055;
            vec2 hl = p - vec2(0.033 + o, 0.8850);
            hatch += inv(0.0004, 0.0012, abs(hl.x - hl.y * 0.55)) * sm(-0.0005, 0.0015, hl.y) * inv(0.0040, 0.0052, hl.y);
            vec2 hr = p - vec2(-0.031 + o, 0.8840);
            hatch += inv(0.0004, 0.0012, abs(hr.x - hr.y * 0.55)) * sm(-0.0005, 0.0015, hr.y) * inv(0.0040, 0.0052, hr.y);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, C(1.0, 0.62, 0.72), clamp(hatch, 0.0, 1.0) * 0.22 * clamp(uBlush * 1.3, 0.0, 1.0));
          // eyes
          diffuseColor.rgb = paintEye(diffuseColor.rgb, p, vec2(0.0265, 0.9045), 1.0);
          diffuseColor.rgb = paintEye(diffuseColor.rgb, p, vec2(-0.0245, 0.9040), -1.0);
          // lips
          vec2 lp = (p - vec2(0.0012, 0.8738)) / vec2(0.0090, 0.0039);
          float lip = inv(0.70, 1.05, length(lp));
          diffuseColor.rgb = mix(diffuseColor.rgb, C(0.90, 0.48, 0.55), lip * 0.42);
          // smile dimples at the corners
          vec2 dp = vec2((abs(p.x - 0.0012) - 0.0082) / 0.0017, (p.y - (0.8738 + 0.0012 * uSmile)) / 0.0016);
          float dim = exp(-dot(dp, dp));
          diffuseColor.rgb *= 1.0 - 0.28 * dim * clamp(uSmile, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, C(1.0, 0.34, 0.52), dim * 0.25 * clamp(uBlush, 0.0, 1.0));
          // mouth interior opens with the voice
          float mo = clamp(uOpen, 0.0, 1.0);
          float mw = 0.0068 * (0.72 + 0.28 * sm(0.0, 0.4, mo));
          vec2 mp = (p - vec2(0.0012, 0.8731 - 0.0003 * mo + 0.0004 * max(uSmile, 0.0))) / vec2(mw, 0.00035 + 0.0046 * mo);
          float mouth = inv(0.62, 1.0, length(mp)) * sm(0.03, 0.22, mo);
          vec3 inside = mix(C(0.24, 0.06, 0.11), C(0.10, 0.02, 0.05), sm(-0.7, 0.5, mp.y));
          float tongue = sm(-0.90, -0.20, mp.y) * inv(-0.05, 0.45, mp.y) * inv(0.55, 0.85, abs(mp.x));
          inside = mix(inside, C(0.78, 0.36, 0.44), tongue);
          diffuseColor.rgb = mix(diffuseColor.rgb, inside, mouth * 0.94);
          // darken the top lip edge slightly while open
          float edge = inv(0.0, 0.0022, abs(p.y - (0.8742 + 0.0015 * max(uSmile, 0.0)))) * inv(0.0055, 0.0085, abs(p.x - 0.0012));
          diffuseColor.rgb *= 1.0 - 0.25 * edge * sm(0.05, 0.3, mo);
          diffuseColor.rgb = mix(skinTone, diffuseColor.rgb, fm);
        }
      }
    }
  `;

  const HEAD_PIVOT = { x: 0.0, y: 0.845, z: 0.0 };
  const U = {
    uTime: { value: 0 }, uOpen: { value: 0 }, uSmile: { value: 0.6 }, uBlush: { value: 0.28 }, uBlink: { value: 0 },
    uDroop: { value: 0 }, uBrowR: { value: 0.1 }, uBrowT: { value: 0.05 }, uWide: { value: 0 }, uSquint: { value: 0.4 },
    uHeadR: { value: null }, uHeadP: { value: null },
  };

  function patchMaterial(mat) {
    if (!mat || mat.userData.hanaPatched) return;
    mat.userData.hanaPatched = true;
    mat.vertexColors = true;
    mat.roughness = 0.62;
    mat.metalness = 0.0;
    mat.envMapIntensity = 0.5;
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, U);
      shader.vertexShader = VERT_PARS + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY);
      shader.fragmentShader = FRAG_PARS + '\n' + shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAG_BODY);
    };
    mat.customProgramCacheKey = () => 'hana-girl2-v6';
    mat.needsUpdate = true;
  }

  // A small studio environment for the PMREM generator: cool ceiling softbox, warm side window, violet back
  // wall and a soft front fill - gives the white dress and silver hair something to reflect.
  function makeEnv(THREE, renderer) {
    try {
      const pm = new THREE.PMREMGenerator(renderer);
      const es = new THREE.Scene();
      es.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial({ color: 0x1c2a44, side: THREE.BackSide })));
      const panel = (w, h, r, g, b, x, y, z, rx, ry) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
        m.material.color.setRGB(r, g, b);
        m.position.set(x, y, z); m.rotation.set(rx, ry, 0);
        es.add(m);
      };
      panel(4.2, 2.6, 3.0, 3.1, 3.6, 0, 4.8, 0, Math.PI / 2, 0);        // ceiling softbox
      panel(2.2, 3.6, 2.4, 1.7, 1.3, 4.9, 1.4, 0.4, 0, -Math.PI / 2);    // warm side window
      panel(2.2, 2.6, 0.7, 1.6, 2.8, -4.9, 1.0, 0.6, 0, Math.PI / 2);   // cool fill
      panel(3.2, 2.2, 1.8, 0.9, 1.7, 0, 1.2, -4.9, 0, 0);               // violet-pink back
      panel(3.0, 2.0, 1.0, 1.2, 1.7, 0, 0.6, 4.9, 0, Math.PI);          // soft front
      const tex = pm.fromScene(es, 0.04).texture;
      pm.dispose();
      return tex;
    } catch (_) { return null; }
  }

  function start() {
    S.stage = 'enter';
    const B = window.RoamieVRM;
    if (!B) { S.stage = 'no-bundle'; S.status = 'failed'; return; }
    S.status = 'loading';
    S.stage = 'renderer';
    const THREE = B.THREE;
    S.THREE = THREE;
    S.rimACol = new THREE.Color('#7fd8ff'); S.rimBCol = new THREE.Color('#6aa8ff'); S.cTmp = new THREE.Color();
    U.uHeadR.value = new THREE.Matrix3(); U.uHeadP.value = new THREE.Vector3(HEAD_PIVOT.x, HEAD_PIVOT.y, HEAD_PIVOT.z);

    const canvas = document.createElement('canvas'); canvas.width = GLW; canvas.height = GLH;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'default' });
    renderer.setPixelRatio(1); renderer.setSize(GLW, GLH, false); renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    S.renderer = renderer; S.canvas = canvas;
    const scene = new THREE.Scene(); S.scene = scene;
    const env = makeEnv(THREE, renderer);
    if (env) scene.environment = env;
    const camera = new THREE.PerspectiveCamera(30, GLW / GLH, 0.02, 30);
    S.camera = camera;

    // Hana's studio rig: hemisphere fill, warm key, two mood-tinted rim lights behind, soft front fill.
    S.hemi = new THREE.HemisphereLight(0xc6d6ff, 0x3a2c62, 1.0); scene.add(S.hemi);
    S.key = new THREE.DirectionalLight(0xfff1e2, 1.55); S.key.position.set(1.1, 1.5, 2.0); scene.add(S.key);
    S.rimA = new THREE.PointLight(0x7fd8ff, 5.5, 6, 2); S.rimA.position.set(-1.25, 0.55, -0.75); scene.add(S.rimA);
    S.rimB = new THREE.PointLight(0x6aa8ff, 4.0, 6, 2); S.rimB.position.set(1.3, -0.05, -0.7); scene.add(S.rimB);
    S.fill = new THREE.DirectionalLight(0x9db8ff, 0.55); S.fill.position.set(-0.7, 0.25, 1.2); scene.add(S.fill);

    // pivot at the feet (world y = -0.5): the whole figure leans, hops and sways about that point
    const pivot = new THREE.Group(); pivot.position.y = -0.5; scene.add(pivot); S.pivot = pivot;
    const rig = new THREE.Group(); rig.position.y = 0.5; pivot.add(rig); S.rig = rig;

    S.stage = 'load-model';
    const loader = new B.GLTFLoader();
    Promise.all([
      loader.loadAsync(base + MODEL_URL),
      fetch(base + LOOK_URL).then((r) => { if (!r.ok) throw new Error('look flags ' + r.status); return r.arrayBuffer(); }),
    ]).then(([gltf, lookBuf]) => {
      S.stage = 'model-loaded';
      const flags = new Uint8Array(lookBuf);
      let mesh = null;
      gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
      if (!mesh) throw new Error('no mesh in ' + MODEL_URL);
      const geo = mesh.geometry;
      if (flags.length !== geo.attributes.position.count * 4) {
        throw new Error(`look flags size mismatch: ${flags.length} vs ${geo.attributes.position.count * 4}`);
      }
      geo.setAttribute('aLook', new THREE.BufferAttribute(flags, 4, false));
      mesh.frustumCulled = false;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) patchMaterial(m);
      // native +X (her face) -> world +Z, feet at y = -0.5
      const holder = new THREE.Group();
      holder.rotation.y = -Math.PI / 2;
      holder.position.y = -0.5;
      holder.add(gltf.scene);
      rig.add(holder);
      S.model = mesh;
      S.status = 'ready'; S.stage = 'ready';
    }).catch((e) => { S.error = String((e && e.stack) || e); S.stage = 'load-failed'; S.status = 'failed'; });
  }

  // ---------- particles for the 2D layer (same hand as lookfull.js / lookvrm.js)
  function star4(c, x, y, r, rot, color, alpha) {
    c.save(); c.globalAlpha *= alpha; c.translate(x, y); c.rotate(rot); c.fillStyle = color;
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8, rr = i % 2 ? r * 0.24 : r;
      c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr);
    }
    c.closePath(); c.fill(); c.restore();
  }
  function glow(c, x, y, r, col, alpha) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, col); g.addColorStop(0.55, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.save(); c.globalAlpha *= alpha; c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); c.restore();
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
  function drop(c, x, y, r, color, alpha) {
    c.save(); c.globalAlpha *= alpha; c.fillStyle = color; c.translate(x, y);
    c.beginPath(); c.moveTo(0, -r); c.bezierCurveTo(r * 0.9, r * 0.1, r * 0.85, r, 0, r); c.bezierCurveTo(-r * 0.85, r, -r * 0.9, r * 0.1, 0, -r); c.closePath(); c.fill();
    c.restore();
  }

  let _eu = null, _mat4 = null;

  // Everything inside paint works in the lookfull.js 100-unit grid: her figure stands from y = -164 (hair top) to
  // y = +146 (feet) at x = 0, the canvas has already been translated to (x, y), scaled by radius/100 and f.
  function paint(c, st, level, f, k) {
    const q = S.cur, THREE = S.THREE;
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

    // ================= 3D frame =================
    // targets for the shader face, head turn and body
    const tg = {
      nod: 0.02 + ly * 0.10 + (think ? 0.06 : 0) + (sleepy > 0.45 ? 0.12 : 0) + sad * 0.13 - thrilled * 0.035 - (listen ? 0.02 : 0) + (fistOn * Math.sin(t * 12.4) * 0.02),
      yaw: lx * 0.22 + (think ? -0.20 + 0.035 * Math.sin(t * 1.7) : 0) + (listen ? 0.06 : 0) + waveOn * 0.10 * Math.sin(t * 2.6),
      roll: 0.02 * Math.sin(t * 0.85) + lx * 0.06 + (listen ? 0.12 : 0) - (think ? 0.12 : 0) + (sleepy > 0.45 ? 0.07 * Math.sin(t * 0.6) + 0.04 : 0) - sad * 0.08 + dizzy * 0.15 * Math.sin(t * 4.2) + (mode === 'talk' ? 0.028 * Math.sin(t * 5.5) * (0.4 + talkOn) : 0) + waveOn * 0.13 * Math.sin(t * 3.6),
      blush: clamp(0.28 + 0.34 * Math.max(happy, thrilled) + 0.16 * (listen ? 1 : 0) + 0.1 * waveOn - 0.16 * sad - 0.14 * sleepy, 0, 1),
      smile: clamp(0.58 + 0.36 * Math.max(happy, thrilled, fistOn) + 0.12 * waveOn - 0.72 * sad + (mouth === 'grin' ? 0.3 : 0) + (mouth === 'frown' ? -0.9 : 0) - (mouth === 'o' || mouth === 'shout' ? 0.22 : 0) - (sleepy > 0.45 ? 0.5 : 0) - (surprised > 0.3 ? 0.35 : 0) + (think ? -0.15 : 0) + (listen ? 0.06 : 0), -1, 1),
      open: 0, blink: 0,
      droop: clamp((sleepy > 0.45 ? 0.56 : 0.03) + sad * 0.3 + (listen ? 0.06 : 0) - (think ? 0.08 : 0) - thrilled * 0.04, -0.2, 0.75),
      browR: clamp(0.10 + 0.26 * Math.max(happy, thrilled) + 0.5 * surprised + 0.2 * (brow === 'raised' ? 1 : 0) + (think ? 0.25 : 0) - 0.75 * sad - (brow === 'determined' ? 0.4 : 0), -1, 1),
      browT: clamp(0.05 + 0.5 * sad + 0.12 * (listen ? 1 : 0) + 0.15 * (brow === 'raised' ? 1 : 0) - (brow === 'angry' ? 0.9 : 0) - (brow === 'determined' ? 0.6 : 0) - 0.15 * thrilled, -1, 1),
      wide: clamp(surprised * 0.95 + (mouth === 'o' ? 0.35 : 0) + (think ? 0.08 : 0) + (listen ? 0.1 : 0), 0, 1),
      squint: clamp(Math.max(q.smile, 0) * 0.72 + thrilled * 0.1, 0, 1),
      bright: clamp(1.0 + 0.16 * thrilled - 0.2 * sad - 0.32 * sleepy + 0.06 * waveOn, 0.55, 1.3),
      warm: clamp(Math.max(happy, thrilled) * 0.85 - sad * 0.2, 0, 1),
      blue: clamp(Math.max(sad, sleepy), 0, 1),
    };
    // voice-driven mouth (same flutter shape as the Hana app)
    const wob = 0.55 + 0.45 * Math.sin(t * 27.0 + Math.sin(t * 6.5) * 2.0);
    const flutter = talkOn > 0.02 ? (0.10 + 0.16 * (0.5 + 0.5 * Math.sin(t * 13.0))) * (0.4 + 0.6 * talkOn) + 0.62 * talkOn * wob : 0;
    tg.open = clamp(flutter + (mouth === 'o' ? 0.5 : 0) + (mouth === 'shout' ? 0.72 : 0) + (mouth === 'talk1' ? 0.32 : 0) + (mouth === 'talk2' ? 0.55 : 0) + surprised * 0.22, 0, 1);

    // blink timer (real time, so it also ticks in reduced motion - gently)
    if (!reduced) {
      S.blinkPhase += dt;
      if (S.blinkPhase > S.blinkAt) { S.blinkPhase = 0; S.blinkAt = 2.4 + 2.2 * (0.5 + 0.5 * Math.sin(t * 12.9898 + 4.1414)); }
      tg.blink = S.blinkPhase < 0.16 ? Math.sin((S.blinkPhase / 0.16) * Math.PI) : 0;
      if (sleepy > 0.45) S.blinkAt = Math.max(S.blinkAt, S.blinkPhase + 0.7);
    } else tg.blink = (Math.sin(now * 1.3) > 0.985) ? 0.85 : 0;

    const a = reduced ? 1 : 1 - Math.exp(-dt * (act ? 13 : 9));
    for (const key of ['nod', 'yaw', 'roll', 'blush', 'smile', 'droop', 'browR', 'browT', 'wide', 'squint', 'bright', 'warm', 'blue']) q[key] = lerp(q[key], tg[key], a);
    for (const key of ['open', 'blink', 'squint']) q[key] = lerp(q[key], tg[key], 1 - Math.exp(-dt * 26));

    // whole-figure motion, in grid units (same motion the sprite does in lookfull.js)
    let rot = 0.014 * Math.sin(t * 1.25) + 0.03 * lx;
    let dx = lx * 2.2 + 1.2 * Math.sin(t * 0.7);
    let hop = 0, sx = 1, sy = 1;
    if (!reduced) {
      const breathe = Math.sin(t * 1.75);
      sy *= 1 + 0.008 * breathe; sx *= 1 - 0.006 * breathe;
      hop -= 1.4 * (0.5 + 0.5 * Math.sin(t * 1.75 + 0.7));
    }
    if (listen) rot += 0.03;
    else if (think) { rot -= 0.032; dx -= 1.2; }
    else if (mode === 'talk') { rot += 0.012 * Math.sin(t * 9) * (0.4 + talkOn); hop -= 1.2 * talkOn; }
    rot += 0.018 * happy;
    if (sleepy > 0.5) { rot += 0.022 * Math.sin(t * 0.8); hop += 1.2; sy *= 0.985; }
    if (sad > 0.01) { sy *= 1 - 0.02 * sad; rot -= 0.022 * sad; dx -= 0.8 * sad; }
    if (waveOn > 0.01) { hop -= Math.abs(Math.sin(t * 5.2)) * 7 * waveOn; rot += 0.055 * Math.sin(t * 3.6) * waveOn; dx += 2.6 * waveOn; }
    if (hypeOn > 0.01) { hop -= Math.abs(Math.sin(t * 7.6)) * 13 * hypeOn; rot += 0.03 * Math.sin(t * 7.6) * hypeOn; }
    if (fistOn > 0.01) { hop -= Math.abs(Math.sin(t * 6.2)) * 9 * fistOn; rot += 0.022 * Math.sin(t * 6.2) * fistOn; }
    if (pointOn > 0.01) { rot -= 0.022 * pointOn; dx += 1.6 * pointOn; }
    if (upsetOn > 0.01) { dx += 2 * Math.sin(t * 36) * upsetOn; rot -= 0.03 * upsetOn; hop -= 1.2 * upsetOn; }
    if (sad > 0.01 && !upsetOn) dx += 0.5 * Math.sin(t * 31) * sad;
    if (dizzy > 0.3) { rot += 0.03 * Math.sin(t * 3.3) * dizzy; dx += 1.6 * Math.sin(t * 2.6) * dizzy; }
    if (surprised > 0.05) hop -= 4.5 * surprised * (reduced ? 0.4 : 0.5 + 0.5 * Math.abs(Math.sin(t * 9)));
    const pulse = 1 + (thrilled > 0.05 && !reduced ? 0.006 * Math.sin(t * 7.5) * thrilled : 0);

    if (!_eu) { _eu = new THREE.Euler(0, 0, 0, 'YXZ'); _mat4 = new THREE.Matrix4(); }
    // fixed camera, slight three-quarter angle: the whole figure fits with a little air above her hair and under
    // her feet (visible world height 1.11 x width 0.84, figure 1.0)
    const cam = S.camera;
    cam.position.set(0.25, 0.04 + (reduced ? 0 : Math.sin(t * 0.23) * 0.003), 2.10);
    cam.lookAt(0, 0, 0);
    S.pivot.position.set(dx * PX_PER_UNIT, -0.5 - hop * PX_PER_UNIT, 0);
    S.pivot.rotation.z = -rot;
    S.rig.scale.set(sx * pulse, sy * pulse, sx * pulse);

    // head rotation about the neck (YXZ euler: yaw about +Y, nod about +X, roll about +Z)
    _eu.set(q.roll, q.yaw, q.nod, 'YXZ');
    _mat4.makeRotationFromEuler(_eu);
    U.uHeadR.value.setFromMatrix4(_mat4);
    U.uTime.value = t; U.uOpen.value = q.open; U.uSmile.value = q.smile; U.uBlush.value = q.blush; U.uBlink.value = q.blink;
    U.uDroop.value = q.droop; U.uBrowR.value = q.browR; U.uBrowT.value = q.browT; U.uWide.value = q.wide; U.uSquint.value = q.squint;

    // lights breathe with the mood; the rims warm up when happy and cool down when sad or sleepy
    const glowAmt = 1 + 0.08 * Math.sin(t * 2.1);
    S.rimA.intensity = (3.6 + 2.0 * q.bright) * glowAmt;
    S.rimB.intensity = (2.6 + 1.6 * q.bright) * (0.9 + 0.1 * Math.sin(t * 1.3 + 1));
    S.hemi.intensity = 0.62 + 0.26 * q.bright;
    S.key.intensity = 0.95 + 0.5 * q.bright;
    S.fill.intensity = 0.34 + 0.2 * q.bright;
    S.rimA.color.copy(S.rimACol).lerp(S.cTmp.set('#ffd36e'), q.warm * 0.85).lerp(S.cTmp.set('#7f9cff'), q.blue * 0.55);
    S.rimB.color.copy(S.rimBCol).lerp(S.cTmp.set('#ff8fd0'), q.warm * 0.85).lerp(S.cTmp.set('#8fa8d8'), q.blue * 0.55);

    S.renderer.render(S.scene, cam);

    // ================= 2D layer in the 100-unit grid =================
    c.save();
    if (f && f !== 1) c.scale(f, f);

    // backdrop aura: ice-blue core, sakura pink bloom, periwinkle rim (as lookfull.js)
    const auraR = 126 + 7 * Math.sin(t * 1.1) + 12 * thrilled - 8 * sad;
    const g = c.createRadialGradient(0, -14, 4, 0, -14, auraR);
    const hot = sad > 0.3 ? `rgba(120,170,230,${0.30 + 0.10 * sad})` : `rgba(190,236,255,${0.32 + 0.14 * thrilled})`;
    g.addColorStop(0, hot);
    g.addColorStop(0.36, `rgba(255,158,206,${0.22 + 0.10 * thrilled - 0.12 * sad})`);
    g.addColorStop(0.68, 'rgba(128,142,255,0.12)');
    g.addColorStop(1, 'rgba(128,142,255,0)');
    c.fillStyle = g; c.beginPath(); c.arc(0, -14, auraR, 0, TAU); c.fill();

    // drifting bokeh lights behind her
    if (!reduced) {
      for (let i = 0; i < 6; i++) {
        const ang = i * 1.31 + t * (0.14 + i * 0.025), rx = 74 + (i % 3) * 12, ry = 84 + (i % 2) * 10;
        const bx = Math.cos(ang) * rx, by = -34 + Math.sin(ang) * ry - ((t * 6 + i * 41) % 52);
        glow(c, bx, by, 11 + (i % 2) * 5, i % 2 ? 'rgba(176,228,255,0.85)' : 'rgba(255,168,206,0.82)', 0.18 + 0.07 * (i % 3));
      }
    }

    // sakura petals drifting down around her (behind the figure)
    const petals = [[-118, 0.50, 11, '#ffc3da', 0.5], [112, 0.38, 10, '#ffd7e6', 1.9], [-84, 0.62, 8, '#ffb0cf', 3.1], [96, 0.55, 9, '#ffe3ee', 4.2], [-132, 0.44, 7, '#c8e6ff', 5.0], [130, 0.66, 8, '#ffd0e3', 0.9], [-48, 0.74, 7, '#ffe9f2', 2.6], [58, 0.47, 7, '#ffc6dc', 5.6]];
    for (let i = 0; i < petals.length; i++) {
      const [px, sp, pr, col, ph] = petals[i];
      const fall = reduced ? 0.35 : ((ph * 0.13 + t * sp * 0.18) % 1 + 1) % 1;
      const py = -196 + fall * 330;
      const wob2 = Math.sin((reduced ? 0 : t * 1.1) + ph * 2.1 + i) * (reduced ? 0 : 10) + px * 0.08 * Math.sin(fall * 5 + ph);
      const alpha = Math.sin(fall * Math.PI) * (0.78 + 0.2 * thrilled) * (1 - 0.45 * sad);
      if (alpha < 0.03) continue;
      petal(c, px + wob2, py, pr, (reduced ? 0.4 : t * sp + ph) + Math.sin(t * 0.9 + ph) * 0.5, col, alpha, (i % 2) === 0);
    }

    // twinkling stars around her silhouette
    const spark = [[-128, -132, '#e4f5ff'], [122, -150, '#ffd0e2'], [134, -62, '#c4d6ff'], [-136, -52, '#bfeaff'], [100, -186, '#fff7e4'], [-86, -176, '#ffe0ee'], [-148, -96, '#dff1ff'], [148, -112, '#ffd9e8'], [64, -196, '#eef8ff'], [-58, -198, '#ffd4e6']];
    for (let i = 0; i < spark.length; i++) {
      const [sx0, sy0, col] = spark[i];
      const tw = 0.3 + 0.7 * Math.abs(Math.sin(t * 1.25 + i * 1.7));
      const drift = reduced ? 0 : Math.sin(t * 0.8 + i) * 3;
      star4(c, sx0, sy0 + drift, (i % 2 ? 5 : 7.5) * (0.7 + 0.3 * tw) + 1.5 * thrilled + 2 * hypeOn + 2 * surprised, t * 0.4 + i, col, tw * 0.92 * (1 - 0.5 * sad));
    }
    // little hearts floating up when she is happy, cheering or motivated
    if (thrilled > 0.25 && !reduced) {
      for (let i = 0; i < 5; i++) {
        const ph = ((t * 0.42 + i * 0.23) % 1 + 1) % 1;
        const hx = [-104, 100, -70, 84, -16][i] + Math.sin(t * 1.6 + i * 2) * 6, hy = -70 - ph * 104;
        heart(c, hx, hy, 6 + (i % 2) * 2.5, i % 2 ? '#ff7fae' : '#9fd8ff', Math.sin(ph * Math.PI) * thrilled * 0.92);
      }
    }
    // action accents around the figure: star burst ring when hyped or motivated
    if (hypeOn > 0.05 || fistOn > 0.05) {
      for (let i = 0; i < 8; i++) {
        const ang = i * (TAU / 8) + t * 1.4, r = 104 + 10 * Math.sin(t * 8 + i);
        star4(c, Math.cos(ang) * r * 0.95, -40 + Math.sin(ang) * r * 1.08, 5 + 3 * (hypeOn + fistOn), -t * 2 + i, i % 2 ? '#fff3c4' : '#ffd0e4', clamp(hypeOn + fistOn, 0, 1) * 0.9);
      }
    }
    if (waveOn > 0.05) {
      for (let i = 0; i < 6; i++) {
        const ang = -0.55 + i * 0.34 + 0.16 * Math.sin(t * 6), r = 112 + 8 * Math.sin(t * 5 + i);
        star4(c, Math.cos(ang) * r, -102 + Math.sin(ang) * r * 0.78, 4.8 + 2 * Math.sin(t * 9 + i), t * 1.5 + i, i % 2 ? '#e8f7ff' : '#ffe0ee', waveOn * 0.9);
      }
    }
    if (pointOn > 0.05) {
      glow(c, 80, -140, 22, 'rgba(190,235,255,0.9)', 0.44 * pointOn);
      star4(c, 80, -140, 8 + 2 * Math.sin(t * 8), t, '#f2fbff', pointOn);
    }

    // ---- the 3D frame: her figure with its feet at y = +146 and the hair top at y = -164 (canvas picture 344 units tall)
    const PW = 344 * (GLW / GLH), PX = -PW / 2, PY = -164 - (344 - 310) / 2;
    c.save();
    c.shadowColor = sad > 0.3 ? 'rgba(120,170,255,0.45)' : `rgba(174,222,255,${0.55 + 0.2 * thrilled})`;
    c.shadowBlur = 9 * k * (f || 1) + 3;
    if (sad > 0.3) c.filter = 'saturate(0.86)';
    c.drawImage(S.canvas, PX, PY, PW, 344);
    c.restore();

    // a star glint at her ice-blue flower hair-pin (on her left, screen right)
    if (!reduced) {
      const gl = Math.max(0, Math.cos(t * 1.3 + 1)) ** 10;
      if (gl > 0.05) star4(c, 27 + dx * 0.6, -118 + hop * 0.8, 4 + 7 * gl, t * 0.6, '#f4fbff', gl * 0.95);
    }

    // ---- feeling marks drawn in front (same places as lookfull.js)
    if (sad > 0.05) {
      const tp = reduced ? 0.4 : (t * 0.42) % 1;
      drop(c, 29 + dx, -96 + hop + tp * 28, 5.2, '#bfe6ff', sad * Math.sin(tp * Math.PI) * 0.95);
      drop(c, 29 + dx, -96 + hop + tp * 28, 1.9, '#ffffff', sad * Math.sin(tp * Math.PI) * 0.8);
      c.save(); c.globalAlpha *= sad * 0.9; c.translate(-78 + dx * 0.5, -160 + hop * 0.5 - 3 * Math.sin(t * 3)); c.fillStyle = '#9fb4d8';
      c.beginPath(); c.arc(-9, 2, 9, 0, TAU); c.arc(0, -4, 11, 0, TAU); c.arc(10, 2, 9, 0, TAU); c.rect(-9, 2, 19, 8); c.fill(); c.restore();
    }
    if (dizzy > 0.3 && !reduced) {
      for (let i = 0; i < 4; i++) {
        const ang = t * 4.2 + i * (TAU / 4);
        star4(c, Math.cos(ang) * 66, -136 + Math.sin(ang) * 12, 6 + 1.5 * Math.sin(ang), ang, i % 2 ? '#fff3b0' : '#ffd0e2', dizzy * (0.55 + 0.45 * Math.sin(ang)));
      }
    }
    if (surprised > 0.05) {
      const pop = 1 + 0.16 * (reduced ? 0 : Math.sin(t * 14));
      c.save(); c.globalAlpha *= surprised; c.translate(88 + dx * 0.5, -156 + hop * 0.5); c.scale(pop, pop); c.rotate(0.12);
      c.fillStyle = '#e8f7ff'; c.strokeStyle = 'rgba(120,170,255,0.95)'; c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(-5, -20); c.lineTo(5, -20); c.lineTo(2.4, 0); c.lineTo(-2.4, 0); c.closePath(); c.fill(); c.stroke();
      c.beginPath(); c.arc(0, 9, 4, 0, TAU); c.fill(); c.stroke(); c.restore();
    }
    if (sleepy > 0.45) {
      c.save(); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#dff1ff';
      for (let i = 0; i < 3; i++) {
        const ph = reduced ? (0.25 + i * 0.25) : ((t * 0.32 + i * 0.33) % 1 + 1) % 1;
        const zs = 13 + ph * 14, za = Math.sin(ph * Math.PI) * clamp((sleepy - 0.45) * 2.2, 0, 1);
        c.save(); c.globalAlpha *= za * 0.92; c.translate(72 + ph * 26 + 5 * Math.sin(ph * 7 + i), -140 - ph * 44); c.rotate(0.18 * Math.sin(ph * 6 + i));
        c.font = `700 ${zs.toFixed(1)}px "Segoe UI", system-ui, sans-serif`; c.fillText('z', 0, 0); c.restore();
      }
      c.restore();
    }
    if (talkOn > 0.08 && !reduced) {
      for (let i = 0; i < 3; i++) {
        const ph = ((t * 0.9 + i * 0.33) % 1 + 1) % 1;
        star4(c, 62 + ph * 26 + i * 5, -108 - ph * 34, 3.2 + 1.6 * Math.sin(ph * Math.PI), ph * 3 + i, i % 2 ? '#e4f5ff' : '#ffd6e7', talkOn * Math.sin(ph * Math.PI) * 0.85);
      }
    }
    c.restore();
  }

  function draw(ctx, x, y, radius, st, level, pen) {
    if (pen || S.status !== 'ready' || !ctx || typeof ctx.drawImage !== 'function') return false;
    try {
      const r = radius || 44;
      // Visible canvas height in sprite units: in a small tile (panel avatar, About card) the figure fits the
      // frame; on a roomy canvas (desktop buddy, guide) she is drawn about 72% of the visible height, up to 2.9x.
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
      paint(ctx, st || {}, level || 0, f, k);
      ctx.restore();
      return true;
    } catch (e) { try { ctx.restore(); } catch (_) { /* ignore */ } S.error = String((e && e.stack) || e); return false; }
  }

  R.lookhana = {
    draw,
    get ready() { return S.status === 'ready'; },
    get failed() { return S.status === 'failed'; },
    get status() { return S.status; },
    get error() { return S.error; },
    get info() { return { base, status: S.status, error: S.error, stage: S.stage, booted: S.booted, onload: S.onload, onerror: S.onerror }; },
  };

  // Load the three.js bundle (shared with lookvrm.js), then the Girl2 model and its look flags, after the
  // page has painted its first frame.
  if (typeof document !== 'undefined' && typeof window !== 'undefined' && !window.__ROAMIE_NO_HANA) {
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
