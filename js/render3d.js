'use strict';
// Renderizador 3D avançado (Three.js r128).
// O mundo orbital é um plano: (x, y) do jogo → (x, 0, z) da cena, com corpos 3D, normal-mapping
// procedural, especularidade oceânica/glacial, sombra nos anéis, luas, cometas, escudo defletor
// e megaestação orbital com hangares magnéticos e anéis duplos.

const GLSL_NOISE = `
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;

const WORLD_VERT = `
varying vec2 vUv; varying vec3 vN; varying vec3 vP; varying vec3 vL; varying vec3 vUp;
void main() {
  vUv = uv; vL = position;
  vUp = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0));
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const PLANET_FRAG = `
uniform sampler2D map; uniform float hasMap; uniform vec3 baseColor; uniform vec3 sunPos; uniform vec3 sunColor;
uniform vec3 atmo; uniform float glow; uniform float cloud; uniform float icy; uniform float nightBio;
varying vec2 vUv; varying vec3 vN; varying vec3 vP; varying vec3 vL; varying vec3 vUp;
void main() {
  vec3 n0 = normalize(vN);
  vec3 L = normalize(sunPos - vP);
  vec3 V = normalize(cameraPosition - vP);
  vec4 tex = hasMap > 0.5 ? texture2D(map, vUv) : vec4(baseColor, 0.55);

  if (cloud > 0.5) {
    float diffC = max(dot(n0, L), 0.0);
    float twi = smoothstep(-0.22, 0.32, dot(n0, L));
    vec3 cCol = tex.rgb * (0.04 + (diffC * 1.05 + twi * 0.14) * sunColor);
    cCol += atmo * twi * (1.0 - diffC) * 0.35;
    gl_FragColor = vec4(cCol, tex.a * (0.24 + twi * 0.76));
    return;
  }

  // Relevo procedural e máscara oceânica a partir do canal alfa (tex.a < 0.18 = oceano líquido)
  float isOcean = hasMap > 0.5 ? (1.0 - step(0.18, tex.a)) : 0.0;
  vec3 n = n0;
  if (hasMap > 0.5 && isOcean < 0.5) {
    vec2 du = vec2(1.0 / 512.0, 0.0);
    vec2 dv = vec2(0.0, 1.0 / 256.0);
    float hC = tex.a;
    float hU = texture2D(map, vec2(fract(vUv.x + du.x), vUv.y)).a;
    float hV = texture2D(map, vec2(vUv.x, clamp(vUv.y + dv.y, 0.002, 0.998))).a;
    vec3 upAxis = normalize(vUp);
    vec3 T = normalize(cross(upAxis, n0) + vec3(1e-5));
    vec3 B = normalize(cross(n0, T));
    float bumpScale = icy > 0.5 ? 3.2 : 2.6;
    n = normalize(n0 + (T * (hC - hU) + B * (hC - hV)) * bumpScale);
  }

  float ndlRaw = dot(n0, L);
  float diff = max(dot(n, L), 0.0) * smoothstep(-0.12, 0.12, ndlRaw);
  float rim = pow(1.0 - max(dot(n0, V), 0.0), 2.8);
  // Espalhamento quente no terminador (crepúsculo planetário)
  float term = smoothstep(-0.2, 0.08, ndlRaw) * (1.0 - smoothstep(0.04, 0.42, ndlRaw));
  vec3 col = tex.rgb * (0.035 + diff * 1.18 * sunColor);
  col += mix(atmo, vec3(1.0, 0.52, 0.25), 0.42) * term * 0.18;

  // Brilho especular solar em mares, geleiras e cristais
  vec3 H = normalize(L + V);
  float specPow = isOcean > 0.5 ? 46.0 : (icy > 0.5 ? 28.0 : 14.0);
  float specStr = isOcean > 0.5 ? 0.62 : (icy > 0.5 ? 0.34 : 0.04);
  float spec = pow(max(dot(n, H), 0.0), specPow) * specStr * smoothstep(-0.02, 0.2, ndlRaw);
  col += sunColor * spec;

  // Espalhamento atmosférico Rayleigh/Mie na borda iluminada
  col += atmo * rim * (0.14 + smoothstep(-0.25, 0.75, ndlRaw) * 0.95) * 0.78;

  // Lado noturno: rios de lava incandescente ou bioluminescência/ruínas
  float night = 1.0 - smoothstep(-0.16, 0.18, ndlRaw);
  if (glow > 0.5) {
    col += tex.rgb * smoothstep(0.5, 0.92, tex.r - tex.b * 0.55) * night * 1.65;
  } else if (nightBio > 0.5 && isOcean < 0.5) {
    float spark = smoothstep(0.66, 0.88, fract(sin(dot(floor(vUv * vec2(140.0, 70.0)), vec2(12.9898, 78.233))) * 43758.5453));
    col += atmo * spark * night * 0.38;
  }

  gl_FragColor = vec4(col, 1.0);
}`;

const ATMO_FRAG = `
uniform vec3 sunPos; uniform vec3 atmo;
varying vec3 vN; varying vec3 vP;
void main() {
  vec3 n = normalize(vN);
  vec3 V = normalize(cameraPosition - vP);
  vec3 L = normalize(sunPos - vP);
  float f = pow(1.0 - abs(dot(n, V)), 2.5);
  float ndl = dot(n, L);
  float lit = smoothstep(-0.38, 0.62, ndl);
  float forward = pow(max(dot(-V, L), 0.0), 4.0) * 0.45;
  vec3 sunset = mix(atmo, vec3(1.0, 0.55, 0.28), clamp((0.25 - abs(ndl)) * 2.0, 0.0, 0.5));
  gl_FragColor = vec4(sunset * f * (lit * 1.45 + forward), 1.0);
}`;

const RING_FRAG = `
uniform sampler2D map; uniform vec3 planetPos; uniform float planetR; uniform vec3 sunPos; uniform vec3 sunColor;
varying vec2 vUv; varying vec3 vP;
void main() {
  vec4 tex = texture2D(map, vUv);
  if (tex.a < 0.01) discard;
  vec3 L = normalize(sunPos - planetPos);
  vec3 rel = vP - planetPos;
  float along = dot(rel, L);
  float perp = length(rel - L * along);
  float shadow = along < 0.0 ? smoothstep(planetR * 0.94, planetR * 1.06, perp) : 1.0;
  vec3 col = tex.rgb * mix(vec3(0.08, 0.09, 0.14), sunColor * 1.12, shadow);
  gl_FragColor = vec4(col, tex.a * 0.95);
}`;

const SUN_FRAG = `
uniform float time; uniform vec3 color;
varying vec3 vN; varying vec3 vP; varying vec3 vL;
${GLSL_NOISE}
void main() {
  vec3 p = normalize(vL);
  float n1 = vnoise(p * 5.5 + time * 0.22);
  float n2 = vnoise(p * 13.0 - time * 0.34);
  float n3 = vnoise(p * 28.0 + time * 0.55);
  float gran = n1 * 0.5 + n2 * 0.32 + n3 * 0.18;
  float spots = smoothstep(0.24, 0.36, n1 * 0.7 + n2 * 0.3);
  vec3 core = mix(color * 0.55, vec3(1.0, 0.99, 0.95), clamp(gran * 0.85 + 0.18, 0.0, 1.0));
  core *= (0.72 + 0.28 * spots);
  float rim = 1.0 - max(dot(normalize(vN), normalize(cameraPosition - vP)), 0.0);
  vec3 c = mix(core, color * 1.25, pow(rim, 1.65) * 0.72);
  gl_FragColor = vec4(c, 1.0);
}`;

const CORONA_FRAG = `
uniform float time; uniform vec3 color;
varying vec2 vUv;
${GLSL_NOISE}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0 || r < 0.26) discard;
  float a = atan(p.y, p.x);
  float rays = vnoise(vec3(cos(a) * 4.5, sin(a) * 4.5, time * 0.35)) * 0.65
             + vnoise(vec3(cos(a) * 11.0, sin(a) * 11.0, -time * 0.5)) * 0.35;
  float fall = pow(clamp(1.0 - (r - 0.28) / 0.72, 0.0, 1.0), 2.3);
  float inner = smoothstep(0.26, 0.34, r);
  float alpha = fall * inner * (0.45 + 0.85 * rays);
  gl_FragColor = vec4(color * alpha * 1.35, 1.0);
}`;

const DISK_FRAG = `
uniform float time; uniform float inner;
varying vec2 vUv;
void main() {
  float r = vUv.x; float a = vUv.y * 6.2831853;
  float t = clamp((r - inner) / (1.0 - inner), 0.0, 1.0);
  float swirl = 0.52 + 0.48 * sin(a * 8.0 - time * 2.8 + t * 18.0) * sin(a * 3.0 + time * 1.4 - t * 8.0);
  float doppler = 0.78 + 0.36 * cos(a + 0.8);
  float photon = exp(-t * 28.0) * 1.35;
  float b = (pow(1.0 - t, 1.75) * swirl + photon) * smoothstep(0.0, 0.045, t) * doppler;
  vec3 c = mix(vec3(0.92, 0.96, 1.0), mix(vec3(1.0, 0.75, 0.38), vec3(0.95, 0.24, 0.06), t), smoothstep(0.0, 0.55, t));
  gl_FragColor = vec4(c * b * 1.65, 1.0);
}`;

const SWIRL_FRAG = `
uniform float time;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p); float a = atan(p.y, p.x);
  float s = sin(a * 5.0 + log(r + 0.001) * 7.5 - time * 3.2);
  float b = smoothstep(1.0, 0.14, r) * (0.45 + 0.55 * s) * smoothstep(0.09, 0.24, r);
  vec3 c = mix(vec3(0.43, 0.89, 1.0), vec3(0.72, 0.52, 1.0), 0.5 + 0.5 * sin(a * 2.0 + time));
  gl_FragColor = vec4(c * b * 1.5, 1.0);
}`;

const SHIELD_FRAG = `
uniform float time; uniform float hit;
varying vec3 vN; varying vec3 vP; varying vec3 vL;
void main() {
  vec3 V = normalize(cameraPosition - vP);
  float rim = pow(1.0 - abs(dot(normalize(vN), V)), 2.1);
  float hex = 0.5 + 0.5 * sin(vL.x * 1.5 + time * 8.0) * sin(vL.z * 1.5 - time * 6.0);
  float a = hit * (rim * 0.85 + hex * 0.25);
  vec3 c = mix(vec3(0.35, 0.88, 1.0), vec3(0.75, 0.58, 1.0), hex * 0.45);
  gl_FragColor = vec4(c * a * 1.4, a);
}`;

const POINT_VERT = `
attribute float size; attribute float alpha; attribute vec3 color;
uniform float pxScale;
varying vec3 vColor; varying float vAlpha;
void main() {
  vColor = color; vAlpha = alpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(size * pxScale / -mv.z, 1.0, 96.0);
  gl_Position = projectionMatrix * mv;
}`;

const POINT_FRAG = `
varying vec3 vColor; varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(vColor * a * vAlpha, 1.0);
}`;

const SKY_VERT = `
attribute float size; attribute float phase; attribute vec3 color;
uniform float time; uniform float dpr;
varying vec3 vColor; varying float vA;
void main() {
  vColor = color;
  vA = 0.62 + 0.38 * sin(time * (0.8 + phase) + phase * 20.0);
  gl_PointSize = size * dpr;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKY_FRAG = `
varying vec3 vColor; varying float vA;
void main() {
  vec2 uv = gl_PointCoord - 0.5;
  float d = length(uv);
  float core = smoothstep(0.5, 0.06, d);
  float crossSpike = max(exp(-abs(uv.x) * 26.0) * exp(-abs(uv.y) * 5.0), exp(-abs(uv.y) * 26.0) * exp(-abs(uv.x) * 5.0)) * 0.35;
  gl_FragColor = vec4(vColor * (core + crossSpike) * vA, 1.0);
}`;

const DUST_VERT = `
uniform vec3 center; uniform vec3 box; uniform float dpr;
varying float vA;
void main() {
  vec3 p = mod(position - center, box) - box * 0.5 + center;
  vA = 1.0 - smoothstep(0.25, 0.5, length((p - center) / box));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = 1.7 * dpr;
  gl_Position = projectionMatrix * mv;
}`;

const DUST_FRAG = `
varying float vA;
void main() { gl_FragColor = vec4(vec3(0.58, 0.68, 0.9) * vA * 0.72, 1.0); }`;

const _rgbCache = new Map();
function rgbOf(str) {
  let c = _rgbCache.get(str);
  if (!c) {
    c = str.startsWith('#') ? hexToRgb(str).map(v => v / 255) : str.split(',').map(v => +v / 255);
    _rgbCache.set(str, c);
  }
  return c;
}

const R3 = {
  ok: false,
  camMode: 'orbit',
  camYaw: -Math.PI / 2,
  groups: new Map(),
  worldRef: null,
  dronePool: [],
  eliteDronePool: [],
  trafficPool: [],

  init(canvas, overlay) {
    if (typeof THREE === 'undefined') return false;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    } catch {
      return false;
    }
    const T = THREE;
    this.canvas = canvas;
    this.overlay = overlay;
    this.octx = overlay.getContext('2d');
    this.renderer.setClearColor(0x03050b, 1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFSoftShadowMap;
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(50, 1, 5, 65000);
    this.v = new T.Vector3();
    this.m4 = new T.Matrix4();
    this.q = new T.Quaternion();
    this.e = new T.Euler();
    this.s3 = new T.Vector3();
    this.col = new T.Color();
    this.up = new T.Vector3(0, 1, 0);

    // Texturas compartilhadas
    const tex = c => new T.CanvasTexture(c);
    this.tGlow = tex(glowCanvas());
    this.tFlare = tex(starFlareCanvas());
    this.tHalo = tex(haloRingCanvas());
    this.tBeam = tex(beamCanvas());
    this.tGlyph = tex(glyphCanvas());
    this.tCompass = tex(compassCanvas());

    // Geometrias compartilhadas
    this.gSphere = new T.SphereGeometry(1, 64, 44);
    this.gSphereLo = new T.SphereGeometry(1, 22, 16);
    const circ = [];
    for (let i = 0; i < 180; i++) { const a = (i / 180) * TAU; circ.push(Math.cos(a), 0, Math.sin(a)); }
    this.gCircle = new T.BufferGeometry();
    this.gCircle.setAttribute('position', new T.Float32BufferAttribute(circ, 3));
    this.shared = new Set([this.gSphere, this.gSphereLo, this.gCircle]);

    // Luzes espaciais
    this.scene.add(new T.AmbientLight(0x283352, 1.05));
    const fill = new T.DirectionalLight(0x88a0d8, 0.35);
    fill.position.set(0.3, 1, 0.2);
    this.scene.add(fill);
    this.sun = new T.PointLight(0xffffff, 1.75, 0, 1);
    this.scene.add(this.sun);

    this.buildSky();
    this.buildDust();
    this.buildShip();
    this.buildAsteroids();
    this.buildPoints();
    this.buildFx();

    this.ok = true;
    this.resize();
    return true;
  },

  resize() {
    if (!this.ok) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth, h = window.innerHeight;
    this.dpr = dpr;
    // a cena 3D usa a resolução do sistema de qualidade (dinâmica); o painel 2D fica nítido
    this.renderer.setPixelRatio(typeof Quality !== 'undefined' ? Quality.pixelRatio() : dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.overlay.width = Math.floor(w * dpr);
    this.overlay.height = Math.floor(h * dpr);
    this.W = this.overlay.width;
    this.H = this.overlay.height;
    this.focal = this.H / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    this.pointMat.uniforms.pxScale.value = this.focal;
    this.skyMat.uniforms.dpr.value = dpr;
    this.dustMat.uniforms.dpr.value = dpr;
  },

  // ---- Céu profundo e Via Láctea ----
  buildSky() {
    const T = THREE;
    const n = 5800, pos = [], col = [], size = [], phase = [];
    const rng = makeRng(99);
    const tints = [[1, 1, 1], [0.74, 0.85, 1], [1, 0.91, 0.76], [1, 0.78, 0.7], [0.8, 0.76, 1], [0.7, 0.95, 1]];
    for (let i = 0; i < n; i++) {
      let x, y, z;
      do { x = rng.range(-1, 1); y = rng.range(-1, 1); z = rng.range(-1, 1); } while (x * x + y * y + z * z > 1 || x * x + y * y + z * z < 0.01);
      if (i % 2 === 0) y *= 0.15;
      else if (i % 5 === 0) y *= 0.35;
      const l = Math.hypot(x, y, z);
      pos.push(x / l, y / l, z / l);
      const t = rng.pick(tints), b = rng.range(0.45, 1);
      col.push(t[0] * b, t[1] * b, t[2] * b);
      size.push(rng.chance(0.05) ? rng.range(2.8, 4.2) : rng.range(1.0, 2.2));
      phase.push(rng.next());
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setAttribute('size', new T.Float32BufferAttribute(size, 1));
    g.setAttribute('phase', new T.Float32BufferAttribute(phase, 1));
    this.skyMat = new T.ShaderMaterial({
      uniforms: { time: { value: 0 }, dpr: { value: 1 } },
      vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
      blending: T.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.sky = new T.Points(g, this.skyMat);
    this.sky.scale.setScalar(28000);
    this.sky.rotation.z = 0.28;
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // Faixa nebulosa galáctica no fundo
    const hues = [[0.32, 0.22, 0.72], [0.12, 0.44, 0.64], [0.62, 0.2, 0.46], [0.18, 0.32, 0.58]];
    this.skyClouds = [];
    for (let i = 0; i < 8; i++) {
      const m = new T.SpriteMaterial({ map: this.tGlow, color: new T.Color(...hues[i % hues.length]), blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.2 });
      const s = new T.Sprite(m);
      const a = rng.range(0, TAU), el = rng.range(-0.85, -0.1);
      s.userData.dir = new T.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
      s.scale.setScalar(rng.range(10000, 19000));
      s.renderOrder = -9;
      this.scene.add(s);
      this.skyClouds.push(s);
    }
  },

  buildDust() {
    const T = THREE;
    const n = 900, pos = [];
    const box = [4400, 1000, 4400];
    for (let i = 0; i < n; i++) pos.push(Math.random() * box[0], Math.random() * box[1], Math.random() * box[2]);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    this.dustMat = new T.ShaderMaterial({
      uniforms: { center: { value: new T.Vector3() }, box: { value: new T.Vector3(...box) }, dpr: { value: 1 } },
      vertexShader: DUST_VERT, fragmentShader: DUST_FRAG,
      blending: T.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.dust = new T.Points(g, this.dustMat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  },

  // ---- Nave de reconhecimento Andorinha (modelo 3D detalhado + escudo defletor) ----
  buildShip() {
    const T = THREE;
    const pts = [[19, 0], [8, -3.5], [2, -6], [-6, -14], [-11, -12.5], [-8.5, -5], [-10.5, 0], [-8.5, 5], [-11, 12.5], [-6, 14], [2, 6], [8, 3.5]];
    const shape = new T.Shape();
    pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
    shape.closePath();
    const geo = new T.ExtrudeGeometry(shape, { depth: 2.6, bevelEnabled: true, bevelThickness: 1.1, bevelSize: 0.85, bevelSegments: 2 });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 1.3, 0);

    const g = new T.Group();
    this.shipHullMat = new T.MeshStandardMaterial({ color: 0x222e4c, metalness: 0.65, roughness: 0.34, emissive: 0x000000 });
    const armorMat = new T.MeshStandardMaterial({ color: 0xcfd8ea, metalness: 0.55, roughness: 0.36 });
    const trimMat = new T.MeshStandardMaterial({ color: 0xffb547, metalness: 0.5, roughness: 0.35, emissive: 0xff9a20, emissiveIntensity: 0.18 });
    const darkMat = new T.MeshStandardMaterial({ color: 0x121828, metalness: 0.7, roughness: 0.45 });

    const hullMesh = new T.Mesh(geo, this.shipHullMat);
    hullMesh.castShadow = true;
    g.add(hullMesh);
    g.add(new T.LineSegments(new T.EdgesGeometry(geo, 28), new T.LineBasicMaterial({ color: 0xffb547, transparent: true, opacity: 0.82 })));

    // Espinha dorsal blindada e faixas da Expedição Colibri
    const spine = new T.Mesh(new T.BoxGeometry(16, 1.5, 3.6), armorMat);
    spine.position.set(0.5, 2.0, 0);
    spine.castShadow = true;
    g.add(spine);
    const nose = new T.Mesh(new T.ConeGeometry(2.0, 7.5, 6), armorMat);
    nose.rotation.z = -Math.PI / 2;
    nose.scale.set(1, 1, 0.62);
    nose.position.set(15.2, 0.5, 0);
    g.add(nose);

    // Cabine com vidro reflexivo e painel interno iluminado
    const dash = new T.Mesh(new T.BoxGeometry(2.6, 0.8, 2.0), new T.MeshBasicMaterial({ color: 0xffb547 }));
    dash.position.set(6.8, 2.1, 0);
    g.add(dash);
    const canopy = new T.Mesh(this.gSphereLo, new T.MeshStandardMaterial({
      color: 0x4ad4ff, metalness: 0.85, roughness: 0.12, emissive: 0x1a6c96, emissiveIntensity: 0.55, transparent: true, opacity: 0.88,
    }));
    canopy.scale.set(5.4, 2.15, 2.5);
    canopy.position.set(5.8, 2.45, 0);
    g.add(canopy);

    // Duas naceles de fusão laterais + estabilizadores inclinados
    for (const sgn of [-1, 1]) {
      const nac = new T.Mesh(new T.CylinderGeometry(1.45, 1.85, 10.5, 12), darkMat);
      nac.rotation.z = Math.PI / 2;
      nac.position.set(-4.8, 0.8, sgn * 5.2);
      nac.castShadow = true;
      g.add(nac);
      const ring = new T.Mesh(new T.TorusGeometry(1.5, 0.22, 8, 16), trimMat);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(0.4, 0.8, sgn * 5.2);
      g.add(ring);
      const intake = new T.Mesh(this.gSphereLo, new T.MeshBasicMaterial({ color: 0x6fe3ff }));
      intake.scale.set(0.5, 1.1, 1.1);
      intake.position.set(0.3, 0.8, sgn * 5.2);
      g.add(intake);
      const fin = new T.Mesh(new T.BoxGeometry(5.5, 0.35, 3.4), armorMat);
      fin.position.set(-7.2, 2.1, sgn * 10.8);
      fin.rotation.x = sgn * 0.52;
      fin.rotation.y = -sgn * 0.18;
      g.add(fin);
    }

    // Antena do scanner quântico no dorso (gira durante escaneamento)
    this.shipDish = new T.Group();
    this.shipDish.position.set(-3.2, 3.0, 0);
    const dishMast = new T.Mesh(new T.CylinderGeometry(0.22, 0.28, 1.0, 8), darkMat);
    this.shipDish.add(dishMast);
    const dishHead = new T.Mesh(new T.CylinderGeometry(1.7, 0.5, 0.55, 12), trimMat);
    dishHead.position.y = 0.65;
    dishHead.rotation.z = -0.35;
    this.shipDish.add(dishHead);
    g.add(this.shipDish);

    // Plumas duplas de propulsão de fusão
    const flameGeo = new T.ConeGeometry(1, 1, 14, 1, true);
    flameGeo.translate(0, 0.5, 0);
    flameGeo.rotateZ(Math.PI / 2);
    this.flameMat = new T.MeshBasicMaterial({ color: 0xffaa50, blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide });
    this.flame = new T.Group();
    for (const z of [-5.2, 0, 5.2]) {
      const fl = new T.Mesh(flameGeo, this.flameMat);
      fl.position.set(z === 0 ? -9.5 : -10.0, z === 0 ? 0.3 : 0.8, z);
      fl.scale.setScalar(z === 0 ? 1 : 0.72);
      this.flame.add(fl);
    }
    g.add(this.flame);

    this.engineGlow = new T.Sprite(new T.SpriteMaterial({ map: this.tFlare, color: 0xffb547, blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
    this.engineGlow.position.set(-10.5, 0.5, 0);
    this.engineGlow.scale.setScalar(22);
    g.add(this.engineGlow);

    this.navR = new T.Mesh(this.gSphereLo, new T.MeshBasicMaterial({ color: 0xff5d4f }));
    this.navG = new T.Mesh(this.gSphereLo, new T.MeshBasicMaterial({ color: 0x7be3a0 }));
    this.navR.scale.setScalar(1.2); this.navG.scale.setScalar(1.2);
    this.navR.position.set(-7.2, 0.9, -13.6);
    this.navG.position.set(-7.2, 0.9, 13.6);
    g.add(this.navR, this.navG);

    g.rotation.order = 'YXZ';
    const holder = new T.Group();
    holder.add(g);
    g.scale.setScalar(1.8);
    this.shipInner = g;

    // Bolha 3D do escudo defletor
    this.shieldMat = new T.ShaderMaterial({
      uniforms: { time: { value: 0 }, hit: { value: 0 } },
      vertexShader: WORLD_VERT, fragmentShader: SHIELD_FRAG,
      blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide,
    });
    this.shieldMesh = new T.Mesh(this.gSphereLo, this.shieldMat);
    this.shieldMesh.scale.set(42, 18, 34);
    this.shieldMesh.visible = false;
    holder.add(this.shieldMesh);

    this.ship = holder;
    this.scene.add(holder);

    // Anel de bússola no plano de voo
    const cg = new T.PlaneGeometry(1, 1);
    cg.rotateX(-Math.PI / 2);
    this.compass = new T.Mesh(cg, new T.MeshBasicMaterial({ map: this.tCompass, transparent: true, opacity: 0.24, depthWrite: false, blending: T.AdditiveBlending }));
    this.compass.scale.setScalar(270);
    this.scene.add(this.compass);
    this.lastA = null;
    this.bank = 0;
  },

  buildAsteroids() {
    const T = THREE;
    const ironMat = new T.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.84, metalness: 0.18 });
    const voidMat = new T.MeshStandardMaterial({ color: 0xffffff, flatShading: true, roughness: 0.25, metalness: 0.38, emissive: 0x6a3cff, emissiveIntensity: 0.65 });
    this.astMeshes = [];
    this.astVoid = [];
    for (let v = 0; v < 4; v++) {
      const g = new T.IcosahedronGeometry(1, 2);
      const pos = g.attributes.position;
      const N = makeNoise(1000 + v);
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const cr = N.ridged(x * 2.2 - v, y * 2.2, z * 2.2, 2) * 0.15;
        const d = 0.72 + N.fbm(x * 1.4 + v * 3, y * 1.4, z * 1.4, 4) * 0.58 - cr;
        pos.setXYZ(i, x * d, y * d * 0.82, z * d);
      }
      g.computeVertexNormals();
      for (const [list, mat, cap] of [[this.astMeshes, ironMat, 900], [this.astVoid, voidMat, 200]]) {
        const im = new T.InstancedMesh(g, mat, cap);
        im.frustumCulled = false;
        for (let i = 0; i < cap; i++) im.setColorAt(i, this.col.set(0xffffff));
        im.instanceColor.needsUpdate = true;
        im.count = 0;
        this.scene.add(im);
        list.push(im);
      }
    }
  },

  buildPoints() {
    const T = THREE;
    const cap = 3200;
    this.ptsCap = cap;
    this.ptsPos = new Float32Array(cap * 3);
    this.ptsCol = new Float32Array(cap * 3);
    this.ptsSize = new Float32Array(cap);
    this.ptsAlpha = new Float32Array(cap);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(this.ptsPos, 3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('color', new T.BufferAttribute(this.ptsCol, 3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('size', new T.BufferAttribute(this.ptsSize, 1).setUsage(T.DynamicDrawUsage));
    g.setAttribute('alpha', new T.BufferAttribute(this.ptsAlpha, 1).setUsage(T.DynamicDrawUsage));
    this.pointMat = new T.ShaderMaterial({
      uniforms: { pxScale: { value: 500 } },
      vertexShader: POINT_VERT, fragmentShader: POINT_FRAG,
      blending: T.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.points = new T.Points(g, this.pointMat);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  },

  buildFx() {
    const T = THREE;
    const cyl = new T.CylinderGeometry(1, 1, 1, 10, 1, true);
    cyl.translate(0, 0.5, 0);
    this.laserCore = new T.Mesh(cyl, new T.MeshBasicMaterial({ color: 0xfff0d0, blending: T.AdditiveBlending, transparent: true, depthWrite: false }));
    this.laserOuter = new T.Mesh(cyl, new T.MeshBasicMaterial({ color: 0xff8c3c, blending: T.AdditiveBlending, transparent: true, opacity: 0.4, depthWrite: false }));
    this.laserHit = new T.Sprite(new T.SpriteMaterial({ map: this.tFlare, color: 0xffc878, blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
    this.scene.add(this.laserCore, this.laserOuter, this.laserHit);

    const lg = new T.BufferGeometry();
    lg.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3));
    this.scanLine = new T.Line(lg, new T.LineDashedMaterial({ color: 0x6fe3ff, dashSize: 18, gapSize: 12, transparent: true, opacity: 0.78 }));
    this.scanLine.frustumCulled = false;
    this.scene.add(this.scanLine);
  },

  sprite(color, scale, opacity = 1, map = this.tGlow) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity }));
    s.scale.setScalar(scale);
    return s;
  },

  // ---- Construção de setores 3D ----
  buildSector(sec) {
    const T = THREE;
    if (typeof Missions !== 'undefined') Missions.syncSector(sec);
    const g = new T.Group();
    const it = { sec, group: g, planets: [], stations: [], anomalies: [], orbits: [], star: null, nebula: [], comet: null };

    if (sec.nebula) {
      const n = sec.nebula;
      const layers = [[-460, 1, 0], [-160, 0.85, 1.2], [140, 0.65, 2.4], [340, 0.45, 3.8]];
      for (const [h, k, rot] of layers) {
        const m = new T.SpriteMaterial({ map: null, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.78 * k, rotation: rot });
        const s = new T.Sprite(m);
        s.position.set(n.x + h * 0.6, h, n.y - h * 0.4);
        s.scale.setScalar(n.r * 2 * (0.82 + k * 0.32));
        s.visible = false;
        g.add(s);
        it.nebula.push(s);
      }
      it.nebulaId = `neb:${sec.key}`;
    }

    const star = sec.star;
    if (star) {
      const st = star.type;
      const sg = new T.Group();
      sg.position.set(star.x, 0, star.y);
      const glowCol = new T.Color(st.glow[0] / 255, st.glow[1] / 255, st.glow[2] / 255);
      const entry = { star, group: sg };
      if (st.blackhole) {
        const eh = new T.Mesh(this.gSphere, new T.MeshBasicMaterial({ color: 0x000000 }));
        eh.scale.setScalar(star.r);
        sg.add(eh);
        const ring = new T.RingGeometry(0.3, 1, 144, 1);
        const uv = ring.attributes.uv, p = ring.attributes.position;
        for (let i = 0; i < uv.count; i++) {
          const x = p.getX(i), y = p.getY(i);
          uv.setXY(i, Math.hypot(x, y), (Math.atan2(y, x) / TAU + 1) % 1);
        }
        entry.diskMat = new T.ShaderMaterial({
          uniforms: { time: { value: 0 }, inner: { value: 0.3 } }, vertexShader: WORLD_VERT, fragmentShader: DISK_FRAG,
          blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide,
        });
        const disk = new T.Mesh(ring, entry.diskMat);
        disk.scale.setScalar(star.r * 3.9);
        disk.rotation.x = -Math.PI / 2 + 0.38;
        sg.add(disk);
        // Arco gravitacional secundário (lente relativística acima/abaixo do horizonte)
        const lens = new T.Mesh(ring, entry.diskMat);
        lens.scale.setScalar(star.r * 2.25);
        lens.rotation.x = 0.25;
        sg.add(lens);
        // Jatos polares relativísticos
        const jCone = new T.ConeGeometry(star.r * 0.55, star.r * 9, 18, 1, true);
        jCone.translate(0, -star.r * 4.5, 0);
        const jMat = new T.MeshBasicMaterial({ map: this.tBeam, color: 0xffb478, blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide, opacity: 0.38 });
        for (const sgn of [-1, 1]) {
          const jet = new T.Mesh(jCone, jMat);
          jet.rotation.x = sgn > 0 ? Math.PI : 0;
          sg.add(jet);
        }
        sg.add(this.sprite(0xffe0b2, star.r * 2.7, 0.92, this.tHalo));
        sg.add(this.sprite(0xff9650, star.r * 10, 0.3));
      } else {
        entry.sunMat = new T.ShaderMaterial({ uniforms: { time: { value: 0 }, color: { value: new T.Color(st.color) } }, vertexShader: WORLD_VERT, fragmentShader: SUN_FRAG });
        const body = new T.Mesh(this.gSphere, entry.sunMat);
        body.scale.setScalar(star.r);
        sg.add(body);

        // Coroa solar animada no plano orbital
        const cPlane = new T.PlaneGeometry(1, 1);
        cPlane.rotateX(-Math.PI / 2);
        entry.coronaMat = new T.ShaderMaterial({
          uniforms: { time: { value: 0 }, color: { value: glowCol } },
          vertexShader: WORLD_VERT, fragmentShader: CORONA_FRAG,
          blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide,
        });
        const corona = new T.Mesh(cPlane, entry.coronaMat);
        corona.scale.setScalar(star.r * 6.2);
        sg.add(corona);

        entry.glowIn = this.sprite(glowCol, star.r * 4.2, 0.95, this.tFlare);
        entry.glowOut = this.sprite(glowCol, star.r * (st.pulsar ? 19 : st.cls === 'DA' ? 13 : 10), 0.42);
        sg.add(entry.glowIn, entry.glowOut);
        if (st.pulsar) {
          const cone = new T.ConeGeometry(170, 2800, 24, 1, true);
          cone.translate(0, -1400, 0);
          const bm = new T.MeshBasicMaterial({ map: this.tBeam, color: 0xaae6ff, blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide, opacity: 0.65 });
          const beams = new T.Group();
          for (const sgn of [1, -1]) {
            const b = new T.Mesh(cone, bm);
            b.rotation.z = sgn * Math.PI / 2;
            beams.add(b);
          }
          sg.add(beams);
          entry.beams = beams;
        }
      }
      g.add(sg);
      it.star = entry;
      it.sunColor = st.blackhole ? new T.Color(0.8, 0.5, 0.28) : glowCol.clone().lerp(new T.Color(1, 1, 1), 0.38);
    }

    for (const p of sec.planets) it.planets.push(this.buildPlanet(p, it, g));

    if (star) {
      for (const o of [...sec.planets, ...sec.stations]) {
        const line = new T.LineLoop(this.gCircle, new T.LineBasicMaterial({ color: o.kind === 'station' ? 0xffb547 : 0x6fe3ff, transparent: true, opacity: 0.12 }));
        line.position.set(star.x, 0, star.y);
        line.scale.setScalar(o.orbitR);
        line.userData.obj = o;
        g.add(line);
        it.orbits.push(line);
      }
    }

    if (sec.comet && star) {
      it.comet = this.buildComet(sec.comet, g);
    }

    for (const st of sec.stations) it.stations.push(this.buildStation(st, g));
    for (const a of sec.anomalies) it.anomalies.push(this.buildAnomaly(a, g));

    this.scene.add(g);
    return it;
  },

  buildComet(cm, parent) {
    const T = THREE;
    const g = new T.Group();
    const core = new T.Mesh(this.gSphereLo, new T.MeshBasicMaterial({ color: 0xeaffff }));
    core.scale.setScalar(cm.r);
    g.add(core);
    const coma = this.sprite(new T.Color(cm.color), cm.r * 7, 0.85, this.tFlare);
    g.add(coma);
    const tailGeo = new T.ConeGeometry(cm.r * 2.4, cm.r * 26, 16, 1, true);
    tailGeo.translate(0, -cm.r * 13, 0);
    tailGeo.rotateZ(Math.PI / 2);
    const ionTail = new T.Mesh(tailGeo, new T.MeshBasicMaterial({
      map: this.tBeam, color: new T.Color(cm.color), blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide, opacity: 0.55,
    }));
    const dustTail = new T.Mesh(tailGeo, new T.MeshBasicMaterial({
      map: this.tBeam, color: 0xffdfb0, blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide, opacity: 0.26,
    }));
    dustTail.rotation.y = 0.14;
    dustTail.scale.set(0.75, 1.35, 1.35);
    g.add(ionTail, dustTail);
    parent.add(g);
    return { cm, group: g };
  },

  buildPlanet(p, it, parent) {
    const T = THREE;
    const pg = new T.Group();
    const star = p.star;
    const sunPos = new T.Vector3(star.x, 0, star.y);
    const atmo = new T.Color(p.type.atmo[0] / 255, p.type.atmo[1] / 255, p.type.atmo[2] / 255);
    const mid = p.type.palette[Math.floor(p.type.palette.length / 2)][1];
    const dInfo = describePlanet(p);
    const isIcy = p.typeKey === 'gelado' || p.typeKey === 'cristalino';
    const hasBioNight = dInfo.life === 'flora' || dInfo.life === 'fauna' || dInfo.life === 'ruins' || p.typeKey === 'cristalino';
    const mat = new T.ShaderMaterial({
      uniforms: {
        map: { value: null }, hasMap: { value: 0 }, baseColor: { value: new T.Color(mid) }, sunPos: { value: sunPos },
        sunColor: { value: it.sunColor }, atmo: { value: atmo },
        glow: { value: p.typeKey === 'vulcanico' ? 1 : 0 }, cloud: { value: 0 },
        icy: { value: isIcy ? 1 : 0 }, nightBio: { value: hasBioNight ? 1 : 0 },
      },
      vertexShader: WORLD_VERT, fragmentShader: PLANET_FRAG,
    });
    const tilt = new T.Group();
    tilt.rotation.z = ((p.seed % 40) - 20) / 100;
    const body = new T.Mesh(this.gSphere, mat);
    body.scale.setScalar(p.r);
    tilt.add(body);
    pg.add(tilt);

    const atmoMat = new T.ShaderMaterial({
      uniforms: { sunPos: { value: sunPos }, atmo: { value: atmo } }, vertexShader: WORLD_VERT, fragmentShader: ATMO_FRAG,
      blending: T.AdditiveBlending, transparent: true, depthWrite: false,
    });
    const atm = new T.Mesh(this.gSphere, atmoMat);
    atm.scale.setScalar(p.r * (p.typeKey === 'rochoso' ? 1.045 : 1.14));
    pg.add(atm);

    let clouds = null;
    if (hasClouds(p)) {
      const cm = mat.clone();
      cm.uniforms.cloud.value = 1;
      cm.transparent = true;
      cm.depthWrite = false;
      clouds = new T.Mesh(this.gSphere, cm);
      clouds.scale.setScalar(p.r * 1.024);
      clouds.visible = false;
      tilt.add(clouds);
    }

    let ringMat = null;
    if (p.rings) {
      const rg = new T.RingGeometry(1.32, 2.35, 144, 1);
      const uv = rg.attributes.uv, pos = rg.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (Math.hypot(pos.getX(i), pos.getY(i)) - 1.32) / 1.03, 0.5);
      const rgb = p.typeKey === 'cristalino' ? [205, 175, 255] : p.typeKey === 'gelado' ? [210, 238, 255] : [234, 212, 180];
      const rt = new T.CanvasTexture(ringCanvas(p.seed, rgb));
      ringMat = new T.ShaderMaterial({
        uniforms: {
          map: { value: rt }, planetPos: { value: new T.Vector3() }, planetR: { value: p.r },
          sunPos: { value: sunPos }, sunColor: { value: it.sunColor },
        },
        vertexShader: WORLD_VERT, fragmentShader: RING_FRAG,
        transparent: true, side: T.DoubleSide, depthWrite: false,
      });
      const ring = new T.Mesh(rg, ringMat);
      ring.scale.setScalar(p.r);
      ring.rotation.x = -Math.PI / 2 + p.ringTilt;
      ring.rotation.y = p.ringRot;
      pg.add(ring);
    }

    // Luas 3D em órbita do planeta
    const moons = [];
    for (const m of p.moons || []) {
      const mm = new T.ShaderMaterial({
        uniforms: {
          map: { value: null }, hasMap: { value: 0 }, baseColor: { value: new T.Color(m.color) },
          sunPos: { value: sunPos }, sunColor: { value: it.sunColor },
          atmo: { value: new T.Color(0.25, 0.28, 0.35) }, glow: { value: 0 }, cloud: { value: 0 }, icy: { value: 0 }, nightBio: { value: 0 },
        },
        vertexShader: WORLD_VERT, fragmentShader: PLANET_FRAG,
      });
      const mesh = new T.Mesh(this.gSphereLo, mm);
      mesh.scale.setScalar(m.r);
      pg.add(mesh);
      const mLine = new T.LineLoop(this.gCircle, new T.LineBasicMaterial({ color: 0x8ea4c8, transparent: true, opacity: 0.08 }));
      mLine.scale.setScalar(m.orbitR);
      mLine.rotation.x = m.tilt;
      pg.add(mLine);
      moons.push({ m, mesh });
    }

    parent.add(pg);
    return { p, group: pg, body, clouds, mat, ringMat, moons, spin: 0.05 + (p.seed % 7) * 0.012, needMap: true };
  },

  // ---- Megaestação Orbital 3D (anéis duplos, hangares gêmeos com escudo magnético, biodomo e torre) ----
  buildStation(st, parent) {
    const T = THREE;
    const g = new T.Group();
    const tilt = new T.Group();
    tilt.rotation.x = 0.34;
    tilt.rotation.z = -0.12;
    g.add(tilt);

    const metal = new T.MeshStandardMaterial({ color: 0xd0d9ea, metalness: 0.65, roughness: 0.32 });
    const dark = new T.MeshStandardMaterial({ color: 0x333f5a, metalness: 0.58, roughness: 0.48 });
    const hull = new T.MeshStandardMaterial({ color: 0x5c6d8e, metalness: 0.6, roughness: 0.4 });
    const panel = new T.MeshStandardMaterial({ color: 0x16294c, metalness: 0.45, roughness: 0.25, emissive: 0x0d234a, emissiveIntensity: 0.7 });
    const winGlow = new T.MeshBasicMaterial({ color: 0xffe0a6 });
    const shieldMat = new T.MeshBasicMaterial({ color: 0x56dcff, transparent: true, opacity: 0.48, blending: T.AdditiveBlending, side: T.DoubleSide, depthWrite: false });

    // Anel habitacional externo principal (R = 78)
    const spin = new T.Group();
    tilt.add(spin);
    const outerRing = new T.Mesh(new T.TorusGeometry(78, 5.8, 12, 72), metal);
    outerRing.rotation.x = Math.PI / 2;
    spin.add(outerRing);
    const winRing = new T.Mesh(new T.TorusGeometry(83.9, 1.1, 6, 72), winGlow);
    winRing.rotation.x = Math.PI / 2;
    spin.add(winRing);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const spoke = new T.Mesh(new T.BoxGeometry(56, 2.8, 3.2), dark);
      spoke.position.set(Math.cos(a) * 48, 0, Math.sin(a) * 48);
      spoke.rotation.y = -a;
      spin.add(spoke);
      if (i % 2 === 0) {
        const pod = new T.Mesh(new T.BoxGeometry(12, 8, 14), hull);
        pod.position.set(Math.cos(a) * 78, 0, Math.sin(a) * 78);
        pod.rotation.y = -a;
        spin.add(pod);
      }
    }

    const lightsA = new T.MeshBasicMaterial({ color: 0xffb547 });
    const lightsB = new T.MeshBasicMaterial({ color: 0x6fe3ff });
    for (let i = 0; i < 16; i++) {
      const l = new T.Mesh(this.gSphereLo, i % 2 ? lightsA : lightsB);
      const a = (i / 16) * TAU;
      l.position.set(Math.cos(a) * 78, 6.4, Math.sin(a) * 78);
      l.scale.setScalar(2.2);
      spin.add(l);
    }

    // Anel centrífugo interno contra-rotativo (R = 44)
    const spin2 = new T.Group();
    tilt.add(spin2);
    const innerRing = new T.Mesh(new T.TorusGeometry(44, 3.4, 10, 56), hull);
    innerRing.rotation.x = Math.PI / 2;
    spin2.add(innerRing);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      const s = new T.Mesh(new T.BoxGeometry(26, 1.8, 2.2), dark);
      s.position.set(Math.cos(a) * 30, 0, Math.sin(a) * 30);
      s.rotation.y = -a;
      spin2.add(s);
    }

    // Torre central multi-andares + cúpula de comando e observatório
    const coreLow = new T.Mesh(new T.CylinderGeometry(20, 23, 26, 24), dark);
    coreLow.position.y = -4;
    tilt.add(coreLow);
    const coreMid = new T.Mesh(new T.CylinderGeometry(15, 18, 30, 24), metal);
    coreMid.position.y = 14;
    tilt.add(coreMid);
    for (const hy of [6, 15, 23]) {
      const wBand = new T.Mesh(new T.CylinderGeometry(16.6, 16.6, 2.0, 24, 1, true), winGlow);
      wBand.position.y = hy;
      tilt.add(wBand);
    }
    const dome = new T.Mesh(new T.SphereGeometry(14.5, 24, 14, 0, TAU, 0, Math.PI / 2),
      new T.MeshBasicMaterial({ color: 0x7cd8ff, transparent: true, opacity: 0.65 }));
    dome.position.y = 29;
    tilt.add(dome);
    const spire = new T.Mesh(new T.CylinderGeometry(0.8, 2.4, 24, 8), metal);
    spire.position.y = 44;
    tilt.add(spire);
    const keel = new T.Mesh(new T.ConeGeometry(10, 32, 12), dark);
    keel.rotation.x = Math.PI;
    keel.position.y = -32;
    tilt.add(keel);

    // Dois Grandes Hangares Espaciais (Sul / Norte) com escudos magnéticos azuis e luzes de aproximação
    const runwayLights = [];
    for (const sgn of [-1, 1]) {
      const hg = new T.Group();
      hg.position.set(0, -4, sgn * 56);
      const bayBox = new T.Mesh(new T.BoxGeometry(38, 15, 34), hull);
      hg.add(bayBox);
      const bayRoof = new T.Mesh(new T.BoxGeometry(42, 2.5, 36), dark);
      bayRoof.position.y = 8.2;
      hg.add(bayRoof);
      // Boca do hangar com escudo magnético brilhante
      const portal = new T.Mesh(new T.PlaneGeometry(31, 10.5), shieldMat);
      portal.position.z = sgn * 17.2;
      hg.add(portal);
      const bayGlow = this.sprite(0x6fe3ff, 34, 0.55);
      bayGlow.position.z = sgn * 18;
      hg.add(bayGlow);
      // Trilho de balizas luminosas de pouso estendendo-se para o espaço
      for (let k = 1; k <= 4; k++) {
        for (const side of [-14, 14]) {
          const bl = new T.Mesh(this.gSphereLo, new T.MeshBasicMaterial({ color: 0xffb547 }));
          bl.scale.setScalar(1.5);
          bl.position.set(side, -3, sgn * (18 + k * 14));
          hg.add(bl);
          runwayLights.push({ mesh: bl, idx: k });
        }
      }
      tilt.add(hg);
    }

    // Painéis solares/radiadores largos Leste-Oeste + Biodomo verde
    for (const sgn of [-1, 1]) {
      const arm = new T.Mesh(new T.BoxGeometry(74, 3, 3.5), dark);
      arm.position.set(sgn * 92, 0, 0);
      tilt.add(arm);
      for (const zOff of [-15, 15]) {
        const pn = new T.Mesh(new T.BoxGeometry(66, 1.4, 20), panel);
        pn.position.set(sgn * 116, 0, zOff);
        tilt.add(pn);
      }
    }
    const bio = new T.Mesh(new T.SphereGeometry(10, 18, 12), new T.MeshBasicMaterial({ color: 0x5be39b, transparent: true, opacity: 0.55 }));
    bio.position.set(0, 10, -44);
    tilt.add(bio);

    const beacon = this.sprite(0x6fe3ff, 88, 0.65, this.tFlare);
    beacon.position.y = 56;
    tilt.add(beacon);

    parent.add(g);
    return { st, group: g, spin, spin2, lightsA, lightsB, runwayLights, beacon };
  },

  buildAnomaly(a, parent) {
    const T = THREE;
    const g = new T.Group();
    g.position.set(a.x, 0, a.y);
    const e = { a, group: g };
    if (a.kind === 'wreck') {
      const isMission = !!a.missionId;
      const mat = new T.MeshStandardMaterial({ color: isMission ? 0x4c4258 : 0x3a3f4c, metalness: 0.55, roughness: 0.65 });
      e.mat = mat;
      const rng = makeRng(strHash(a.id));
      const inner = new T.Group();
      for (let i = 0; i < 6; i++) {
        const piece = new T.Mesh(rng.chance(0.4) ? new T.CylinderGeometry(6, 9, rng.range(18, 38), 8) : new T.BoxGeometry(rng.range(14, 42), rng.range(6, 14), rng.range(10, 24)), mat);
        piece.position.set(rng.range(-42, 42), rng.range(-10, 10), rng.range(-26, 26));
        piece.rotation.set(rng.range(0, TAU), rng.range(0, TAU), rng.range(0, TAU));
        inner.add(piece);
      }
      g.add(inner);
      e.inner = inner;
      e.spark = this.sprite(isMission ? 0xb48cff : 0xffd39a, isMission ? 52 : 30, 0);
      e.spark.position.set(10, 8, 0);
      g.add(e.spark);
    } else if (a.kind === 'wormhole') {
      const pl = new T.PlaneGeometry(1, 1);
      pl.rotateX(-Math.PI / 2);
      e.mat = new T.ShaderMaterial({ uniforms: { time: { value: 0 } }, vertexShader: WORLD_VERT, fragmentShader: SWIRL_FRAG, blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide });
      const disc = new T.Mesh(pl, e.mat);
      disc.scale.setScalar(a.r * 3.7);
      g.add(disc);
      const disc2 = new T.Mesh(pl, e.mat);
      disc2.scale.setScalar(a.r * 2.5);
      disc2.rotation.x = 0.9;
      g.add(disc2);
      e.disc2 = disc2;
      const core = new T.Mesh(this.gSphereLo, new T.MeshBasicMaterial({ color: 0x02030a }));
      core.scale.setScalar(a.r * 0.28);
      g.add(core);
      g.add(this.sprite(0xb48cff, a.r * 5.4, 0.38));
    } else if (a.kind === 'monolith') {
      e.mat = new T.MeshStandardMaterial({ color: 0x07060c, metalness: 0.85, roughness: 0.2, emissive: 0xb48cff, emissiveMap: this.tGlyph, emissiveIntensity: 1.1 });
      const m = new T.Mesh(new T.BoxGeometry(34, 148, 34), e.mat);
      m.rotation.y = 0.4;
      g.add(m);
      e.body = m;
      const edges = new T.LineSegments(new T.EdgesGeometry(m.geometry), new T.LineBasicMaterial({ color: 0xb48cff, transparent: true, opacity: 0.85 }));
      m.add(edges);
      e.edges = edges;
      e.glow = this.sprite(0xb48cff, 540, 0.52);
      g.add(e.glow);
      e.rings = [];
      const rgeo = new T.RingGeometry(0.97, 1, 96, 1);
      rgeo.rotateX(-Math.PI / 2);
      for (let i = 0; i < 3; i++) {
        const r = new T.Mesh(rgeo, new T.MeshBasicMaterial({ color: 0xb48cff, transparent: true, opacity: 0.5, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }));
        g.add(r);
        e.rings.push(r);
      }
    } else if (a.kind === 'farol') {
      const core = new T.Mesh(this.gSphere, new T.ShaderMaterial({
        uniforms: { time: { value: 0 }, color: { value: new T.Color(0x9fe6ff) } }, vertexShader: WORLD_VERT, fragmentShader: SUN_FRAG,
      }));
      core.scale.setScalar(a.r);
      g.add(core);
      e.coreMat = core.material;
      g.add(this.sprite(0xc8f5ff, a.r * 4.4, 0.85, this.tFlare));
      g.add(this.sprite(0x78dcff, a.r * 12, 0.34));
      e.rings = [];
      for (let i = 0; i < 3; i++) {
        const t = new T.Mesh(new T.TorusGeometry(a.r * (1.4 + i * 0.35), 5, 8, 120), new T.MeshBasicMaterial({ color: 0xdcfaff, transparent: true, opacity: 0.55 }));
        t.rotation.set(Math.PI / 2 + i * 0.5, i, 0);
        g.add(t);
        e.rings.push(t);
      }
      const cone = new T.ConeGeometry(260, 6000, 24, 1, true);
      cone.translate(0, -3000, 0);
      const bm = new T.MeshBasicMaterial({ map: this.tBeam, color: 0xc8f5ff, blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide, opacity: 0.35 });
      e.beams = new T.Group();
      for (let i = 0; i < 4; i++) {
        const b = new T.Mesh(cone, bm);
        b.rotation.z = Math.PI / 2;
        const holder = new T.Group();
        holder.rotation.y = (i / 4) * TAU;
        holder.add(b);
        e.beams.add(holder);
      }
      g.add(e.beams);
    }
    parent.add(g);
    return e;
  },

  disposeSector(it) {
    this.scene.remove(it.group);
    const keepMaps = new Set([this.tGlow, this.tFlare, this.tHalo, this.tBeam, this.tGlyph]);
    it.group.traverse(o => {
      if (o.geometry && !o.isSprite && !this.shared.has(o.geometry)) o.geometry.dispose();
      if (o.material) {
        const m = o.material;
        if (m.map && !keepMaps.has(m.map)) m.map.dispose();
        if (m.uniforms?.map?.value) m.uniforms.map.value.dispose();
        m.dispose();
      }
    });
  },

  syncSectors() {
    const world = G.world;
    if (world !== this.worldRef) {
      for (const it of this.groups.values()) this.disposeSector(it);
      this.groups.clear();
      this.worldRef = world;
    }
    if (!world) return;
    for (const [k, it] of this.groups) {
      if (world.sectors.get(k) !== it.sec) {
        this.disposeSector(it);
        this.groups.delete(k);
      }
    }
    for (const [k, s] of world.sectors) if (!this.groups.has(k)) this.groups.set(k, this.buildSector(s));
  },

  // ---- Quadro ----
  render(dt, realTime) {
    if (!this.ok) return;
    const time = G.S ? G.S.time : realTime;
    this.syncSectors();

    const cam = G.cam;
    let D = 1250 / cam.zoom, pitch = 0.98, yawTarget = -Math.PI / 2;
    if (G.mode === 'title') {
      D = 2300; pitch = 0.36; yawTarget = -Math.PI / 2 + realTime * 0.03;
      this.camYaw = yawTarget;
    } else if (this.camMode === 'chase' && G.S) {
      D *= 0.62; pitch = 0.39; yawTarget = G.S.ship.a;
    }
    // Transição para o globo: a câmera desce para trás da nave
    const ov = G.transit && G.transit.cam;
    if (ov && ov.k > 0) {
      D = lerp(D, ov.D, ov.k);
      pitch = lerp(pitch, ov.pitch, ov.k);
      yawTarget = ov.yaw;
    }
    this.camYaw += angleDiff(this.camYaw, yawTarget) * (1 - Math.exp(-dt * (ov && ov.k > 0 ? 6 : 3)));
    let tx = cam.x, ty = cam.y;
    if (cam.shake > 0.1) {
      tx += (Math.random() - 0.5) * cam.shake * 2;
      ty += (Math.random() - 0.5) * cam.shake * 2;
      cam.shake *= 0.9;
    }
    const fx = Math.cos(this.camYaw), fy = Math.sin(this.camYaw);
    const c = this.camera;
    c.position.set(tx - fx * D * Math.cos(pitch), D * Math.sin(pitch), ty - fy * D * Math.cos(pitch));
    if (ov && ov.k > 0) c.lookAt(tx + fx * D * 0.9 * ov.k, D * 0.12 * ov.k, ty + fy * D * 0.9 * ov.k);
    else c.lookAt(tx, 0, ty);
    c.near = Math.max(4, D * 0.03);
    c.far = D + 34000;
    c.updateProjectionMatrix();
    this.D = D;

    this.sky.position.copy(c.position);
    this.skyMat.uniforms.time.value = realTime;
    for (const s of this.skyClouds) s.position.copy(c.position).addScaledVector(s.userData.dir, 24000);
    this.dustMat.uniforms.center.value.set(tx, 0, ty);

    let best = null, bestD = Infinity;
    for (const it of this.groups.values()) {
      if (!it.star) continue;
      const d = dist(tx, ty, it.star.star.x, it.star.star.y);
      if (d < bestD) { bestD = d; best = it; }
    }
    if (best) {
      const s = best.star.star;
      this.sun.position.set(s.x, 0, s.y);
      this.sun.color.copy(best.sunColor);
      this.sun.intensity = (s.type.blackhole ? 0.75 : 1.8) * clamp(1.4 - bestD / 9000, 0.28, 1);
    } else {
      this.sun.intensity = 0.22;
    }

    for (const it of this.groups.values()) this.updateSector(it, dt, time);
    this.updateShip(dt, time);
    this.updateAsteroids();
    this.updateDrones(time);
    this.updateTrafficShips(time);
    this.updatePoints(time);
    this.updateFx(time);

    this.renderer.render(this.scene, c);
    this.drawOverlay(time);
  },

  updateSector(it, dt, time) {
    const T = THREE;
    if (it.star) {
      const e = it.star;
      if (e.sunMat) e.sunMat.uniforms.time.value = time;
      if (e.coronaMat) e.coronaMat.uniforms.time.value = time;
      if (e.diskMat) e.diskMat.uniforms.time.value = time;
      if (e.glowIn) e.glowIn.material.opacity = 0.85 + 0.12 * Math.sin(time * 1.7 + e.star.seed);
      if (e.beams) e.beams.rotation.y = -time * 2.4;
    }
    if (it.nebula.length) {
      const tex = Tex.get(it.nebulaId, () => nebulaJob(it.sec.nebula));
      if (tex && !it.nebulaTex) {
        it.nebulaTex = new T.CanvasTexture(tex);
        for (const s of it.nebula) { s.material.map = it.nebulaTex; s.material.needsUpdate = true; s.visible = true; }
      }
    }
    if (it.comet && it.star) {
      const cm = it.comet.cm, st = it.star.star;
      const th = cm.phase0 + time * cm.speed;
      const lx = Math.cos(th) * cm.a - cm.a * 0.42, ly = Math.sin(th) * cm.b;
      const cr = Math.cos(cm.rot), sr = Math.sin(cm.rot);
      const wx = st.x + lx * cr - ly * sr, wy = st.y + lx * sr + ly * cr;
      it.comet.group.position.set(wx, 0, wy);
      // A cauda aponta sempre para longe da estrela
      const away = Math.atan2(wy - st.y, wx - st.x);
      it.comet.group.rotation.y = -away + Math.PI;
    }
    for (const pl of it.planets) {
      const p = pl.p;
      if (!G.S) [p.x, p.y] = G.world.planetPos(p, time);
      pl.group.position.set(p.x, 0, p.y);
      pl.body.rotation.y = time * pl.spin;
      if (pl.clouds) pl.clouds.rotation.y = time * pl.spin * 1.38;
      if (pl.ringMat) pl.ringMat.uniforms.planetPos.value.set(p.x, 0, p.y);
      for (const mn of pl.moons) {
        const a = mn.m.angle0 + time * mn.m.angVel;
        mn.mesh.position.set(Math.cos(a) * mn.m.orbitR, Math.sin(a) * mn.m.orbitR * Math.sin(mn.m.tilt), Math.sin(a) * mn.m.orbitR * Math.cos(mn.m.tilt));
        mn.mesh.rotation.y = -a;
      }
      if (pl.needMap) {
        const m = Tex.get(p.id, () => planetMapJob(p));
        if (m) {
          pl.needMap = false;
          const t = new T.CanvasTexture(m.map);
          t.anisotropy = 4;
          pl.mat.uniforms.map.value = t;
          pl.mat.uniforms.hasMap.value = 1;
          if (pl.clouds && m.clouds) {
            pl.clouds.material.uniforms.map.value = new T.CanvasTexture(m.clouds);
            pl.clouds.material.uniforms.hasMap.value = 1;
            pl.clouds.visible = true;
          }
        }
      }
    }
    for (const o of it.orbits) {
      const ob = o.userData.obj;
      if (ob.kind !== 'station') {
        const known = G.S?.scanned[ob.id];
        o.material.color.set(known ? 0xa0b4dc : 0x6fe3ff);
        o.material.opacity = known ? 0.08 : 0.13;
      }
    }
    for (const s of it.stations) {
      const st = s.st;
      if (!G.S) [st.x, st.y] = G.world.planetPos(st, time);
      s.group.position.set(st.x, 0, st.y);
      s.spin.rotation.y = time * 0.22;
      s.spin2.rotation.y = -time * 0.36;
      const on = Math.sin(time * 3) > 0;
      s.lightsA.color.set(on ? 0xffb547 : 0x3a2a10);
      s.lightsB.color.set(on ? 0x1a3a4a : 0x6fe3ff);
      // Sequência corrida das balizas de aproximação dos hangares (4→1 para dentro)
      const step = Math.floor((time * 4.5) % 4) + 1;
      for (const rl of s.runwayLights) {
        rl.mesh.material.color.set((5 - rl.idx) === step ? 0xfff0b8 : 0x664014);
      }
      s.beacon.material.opacity = 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(time * 4));
    }
    for (const e of it.anomalies) {
      const a = e.a;
      if (a.kind === 'wreck') {
        e.inner.rotation.y = a.rot + time * 0.05;
        e.inner.rotation.x = Math.sin(time * 0.1 + a.rot) * 0.2;
        const salvaged = G.S?.scanned[a.id];
        e.mat.color.set(salvaged ? 0x262a33 : (a.missionId ? 0x5c4a72 : 0x4a505e));
        const rate = a.missionId ? 5 : 9;
        e.spark.material.opacity = !salvaged && Math.sin(time * rate + a.x) > (a.missionId ? 0.1 : 0.7) ? 0.95 : 0;
      } else if (a.kind === 'wormhole') {
        e.mat.uniforms.time.value = time;
        e.disc2.rotation.y = time * 0.6;
      } else if (a.kind === 'monolith') {
        const done = G.S?.frags[a.frag];
        const pulse = 0.5 + 0.5 * Math.sin(time * 2);
        e.mat.emissiveIntensity = done ? 0.15 : 0.65 + pulse * 0.85;
        e.edges.material.opacity = done ? 0.25 : 0.85;
        e.glow.visible = !done;
        e.glow.material.opacity = 0.3 + pulse * 0.25;
        e.body.position.y = Math.sin(time * 0.8) * 6;
        e.body.rotation.y = 0.4 + time * 0.1;
        e.rings.forEach((r, i) => {
          const k = (time * 0.4 + i / 3) % 1;
          r.visible = !done;
          r.scale.setScalar(70 + k * 430);
          r.material.opacity = (1 - k) * 0.5;
        });
      } else if (a.kind === 'farol') {
        e.coreMat.uniforms.time.value = time;
        e.rings.forEach((r, i) => { r.rotation.z = time * (0.2 + i * 0.13); });
        e.beams.rotation.y = time * 0.15;
      }
    }
  },

  updateShip(dt, time) {
    const show = G.S && G.mode === 'play';
    this.ship.visible = show;
    this.compass.visible = show;
    if (!show) { this.lastA = null; return; }
    const sh = G.S.ship;
    const turn = this.lastA === null || dt <= 0 ? 0 : angleDiff(this.lastA, sh.a) / dt;
    this.lastA = sh.a;
    this.bank = lerp(this.bank, clamp(-turn * 0.24, -0.75, 0.75), 1 - Math.exp(-dt * 6));
    this.ship.position.set(sh.x, 0, sh.y);
    this.shipInner.rotation.y = -sh.a;
    this.shipInner.rotation.x = this.bank;
    this.shipInner.position.y = Math.sin(time * 1.6) * 1.5;
    if (this.shipDish) this.shipDish.rotation.y += dt * (G.scanning ? 7.5 : 0.9);

    const thrust = G.thrusting ? (G.boosting ? 1.65 : 1) : 0;
    this.flame.visible = thrust > 0;
    if (thrust > 0) {
      this.flame.children.forEach((fl, idx) => {
        const sc = idx === 1 ? 1 : 0.72;
        fl.scale.set((14 + Math.random() * 6) * thrust * sc, 3.2 * sc, 3.2 * sc);
      });
    }
    this.flameMat.color.set(G.boosting ? 0x6fe3ff : 0xffaa50);
    this.engineGlow.material.color.set(G.boosting ? 0x6fe3ff : 0xffb547);
    this.engineGlow.material.opacity = 0.35 + thrust * 0.55;
    this.engineGlow.scale.setScalar(16 + thrust * 14);
    const blink = Math.sin(time * 5) > 0;
    this.navR.visible = blink;
    this.navG.visible = blink;
    this.shipHullMat.emissive.setRGB(G.flash > 0 ? G.flash * 3 : 0, 0, 0);

    const sHit = G.shieldFx || 0;
    this.shieldMesh.visible = sHit > 0.01;
    if (this.shieldMesh.visible) {
      this.shieldMat.uniforms.time.value = time;
      this.shieldMat.uniforms.hit.value = Math.min(1, sHit * 2.2);
      this.shieldMesh.rotation.y = -sh.a;
    }

    this.compass.position.set(sh.x, -6, sh.y);
  },

  updateAsteroids() {
    const counts = [0, 0, 0, 0], vcounts = [0, 0, 0, 0];
    const cx = G.cam.x, cy = G.cam.y, maxD = this.D * 2.4 + 1500;
    const grey = [0.24, 0.22, 0.2];
    for (const s of G.world.loaded()) {
      for (const a of s.asteroids) {
        if (Math.abs(a.x - cx) > maxD || Math.abs(a.y - cy) > maxD) continue;
        if (a.v3 === undefined) a.v3 = Math.floor(a.shape[0] * 1000) % 4;
        const isVoid = a.ore === 'vazio';
        const list = isVoid ? this.astVoid : this.astMeshes;
        const cnt = isVoid ? vcounts : counts;
        const im = list[a.v3];
        const i = cnt[a.v3];
        if (i >= im.instanceMatrix.count) continue;
        cnt[a.v3]++;
        this.e.set(a.rot * 0.6, a.rot, a.rot * 0.3);
        this.q.setFromEuler(this.e);
        this.v.set(a.x, 0, a.y);
        this.s3.set(a.r * a.shape[1], a.r * a.shape[2], a.r * a.shape[3]);
        this.m4.compose(this.v, this.q, this.s3);
        im.setMatrixAt(i, this.m4);
        const oc = rgbOf(ORES[a.ore].color);
        const k = isVoid ? 0.15 : 0.5;
        let r = lerp(oc[0], grey[0], k), g = lerp(oc[1], grey[1], k), b = lerp(oc[2], grey[2], k);
        if (a.flash > 0) { r = lerp(r, 1, 0.6); g = lerp(g, 1, 0.6); b = lerp(b, 1, 0.6); }
        im.setColorAt(i, this.col.setRGB(r, g, b));
      }
    }
    for (let v = 0; v < 4; v++) {
      for (const [im, n] of [[this.astMeshes[v], counts[v]], [this.astVoid[v], vcounts[v]]]) {
        im.count = n;
        im.instanceMatrix.needsUpdate = true;
        im.instanceColor.needsUpdate = true;
      }
    }
  },

  makeDrone(elite = false) {
    const T = THREE;
    const g = new T.Group();
    const geo = new T.OctahedronGeometry(1, 0);
    const mat = new T.MeshStandardMaterial({ color: elite ? 0x2c1018 : 0x1a0e10, metalness: 0.65, roughness: 0.35, emissive: 0x000000 });
    const body = new T.Mesh(geo, mat);
    body.scale.set(elite ? 23 : 16, elite ? 8 : 6, elite ? 17 : 12);
    g.add(body);
    const edges = new T.LineSegments(new T.EdgesGeometry(geo), new T.LineBasicMaterial({ color: elite ? 0xffb547 : 0xff5d4f }));
    edges.scale.copy(body.scale);
    g.add(edges);
    if (elite) {
      const wingMat = new T.MeshStandardMaterial({ color: 0x421420, metalness: 0.7, roughness: 0.3 });
      for (const sgn of [-1, 1]) {
        const w = new T.Mesh(new T.BoxGeometry(16, 1.4, 10), wingMat);
        w.position.set(-4, 0, sgn * 16);
        w.rotation.y = -sgn * 0.35;
        g.add(w);
      }
    }
    const eye = this.sprite(elite ? 0xffaa33 : 0xff5d4f, elite ? 38 : 26, 1);
    eye.position.set(elite ? 7 : 4, 3, 0);
    g.add(eye);
    this.scene.add(g);
    return { g, mat, eye };
  },

  updateDrones(time) {
    let n = 0, ne = 0;
    for (const s of G.world.loaded()) {
      for (const d of s.drones) {
        if (Math.abs(d.x - G.cam.x) > this.D * 2.5 || Math.abs(d.y - G.cam.y) > this.D * 2.5) continue;
        let m;
        if (d.elite) {
          if (!this.eliteDronePool[ne]) this.eliteDronePool.push(this.makeDrone(true));
          m = this.eliteDronePool[ne++];
        } else {
          if (!this.dronePool[n]) this.dronePool.push(this.makeDrone(false));
          m = this.dronePool[n++];
        }
        m.g.visible = true;
        m.g.position.set(d.x, Math.sin(time * 2 + d.phase) * 6, d.y);
        m.g.rotation.y = -d.a;
        m.mat.emissive.setRGB(d.flash > 0 ? 1 : 0, d.flash > 0 ? 1 : 0, d.flash > 0 ? 1 : 0);
        m.eye.material.opacity = d.state === 'chase' ? 1 : 0.4 + 0.3 * Math.sin(time * 3 + d.phase);
      }
    }
    for (let i = n; i < this.dronePool.length; i++) this.dronePool[i].g.visible = false;
    for (let i = ne; i < this.eliteDronePool.length; i++) this.eliteDronePool[i].g.visible = false;
  },

  // Modelos 3D detalhados de naves NPC (reutilizados no espaço e nos hangares da estação!).
  buildNpcShipModel(role, withSprites = true) {
    const T = THREE;
    const g = new T.Group();
    const hull = new T.MeshStandardMaterial({ color: 0x627398, metalness: 0.58, roughness: 0.4 });
    const darkM = new T.MeshStandardMaterial({ color: 0x20283c, metalness: 0.62, roughness: 0.48 });
    const glass = new T.MeshBasicMaterial({ color: 0x7be8ff });
    let glowC = 0xffb547, tail = -14.5;
    if (role === 'cargueiro') {
      const body = new T.Mesh(new T.BoxGeometry(25, 5.2, 7.6), hull);
      body.castShadow = true;
      g.add(body);
      const prow = new T.Mesh(new T.BoxGeometry(5, 3.6, 5.8), hull);
      prow.position.set(13.5, -0.4, 0);
      g.add(prow);
      const bridge = new T.Mesh(new T.BoxGeometry(5.5, 3.6, 5.4), darkM);
      bridge.position.set(9.2, 3.8, 0);
      g.add(bridge);
      const win = new T.Mesh(new T.BoxGeometry(0.6, 1.1, 4.4), glass);
      win.position.set(12.0, 4.1, 0);
      g.add(win);
      const contCols = [0xffb547, 0x6fe3ff, 0x7be3a0];
      for (let i = 0; i < 3; i++) {
        for (const sgn of [-1, 1]) {
          const c = new T.Mesh(new T.BoxGeometry(5.8, 3.4, 3.2),
            new T.MeshStandardMaterial({ color: contCols[(i + (sgn > 0 ? 1 : 0)) % 3], roughness: 0.6, metalness: 0.25 }));
          c.position.set(-1.5 - i * 6.3, 0.4, sgn * 3.8);
          c.castShadow = true;
          g.add(c);
        }
      }
      for (const z of [-2.6, 2.6]) {
        const eng = new T.Mesh(new T.CylinderGeometry(1.1, 1.5, 3.4, 10), darkM);
        eng.rotation.z = Math.PI / 2;
        eng.position.set(-13.5, 0, z);
        g.add(eng);
      }
      tail = -15.5;
    } else if (role === 'mineradora') {
      const body = new T.Mesh(new T.BoxGeometry(17, 5.4, 6.4), hull);
      body.castShadow = true;
      g.add(body);
      const cab = new T.Mesh(new T.BoxGeometry(4, 2.2, 4.2), glass);
      cab.position.set(5.5, 3.0, 0);
      g.add(cab);
      const drill = new T.Mesh(new T.ConeGeometry(2.4, 7.5, 10), darkM);
      drill.rotation.z = -Math.PI / 2;
      drill.position.set(12.2, 0, 0);
      g.add(drill);
      for (const z of [-4.5, 4.5]) {
        const tank = new T.Mesh(new T.CylinderGeometry(1.8, 1.8, 8, 10), new T.MeshStandardMaterial({ color: 0xd98a55, metalness: 0.4, roughness: 0.5 }));
        tank.rotation.z = Math.PI / 2;
        tank.position.set(-2.5, 0, z);
        g.add(tank);
      }
      glowC = 0xff8a5c;
      tail = -9.5;
    } else if (role === 'patrulha') {
      const body = new T.Mesh(new T.ConeGeometry(3.4, 20, 6), hull);
      body.rotation.z = -Math.PI / 2;
      body.scale.set(1, 1, 0.58);
      body.castShadow = true;
      g.add(body);
      const can = new T.Mesh(this.gSphereLo, glass);
      can.scale.set(3.2, 1.1, 1.4);
      can.position.set(3, 1.5, 0);
      g.add(can);
      for (const z of [-6.5, 6.5]) {
        const fin = new T.Mesh(new T.BoxGeometry(7, 0.55, 4.8), darkM);
        fin.position.set(-4, 0, z);
        g.add(fin);
      }
      glowC = 0xff5d4f;
      tail = -10.5;
    } else if (role === 'pirata') {
      const dark = new T.MeshStandardMaterial({ color: 0x35242e, metalness: 0.68, roughness: 0.36 });
      const body = new T.Mesh(new T.ConeGeometry(2.9, 17, 4), dark);
      body.rotation.z = -Math.PI / 2;
      body.scale.set(1, 1, 0.52);
      g.add(body);
      for (const z of [-4.8, 4.8]) {
        const fin = new T.Mesh(new T.BoxGeometry(5.5, 0.5, 3.4), dark);
        fin.position.set(-3, -0.6, z);
        fin.rotation.x = z > 0 ? -0.4 : 0.4;
        g.add(fin);
      }
      glowC = 0xff4433;
      tail = -9.5;
    } else if (role === 'sucateiro') {
      const body = new T.Mesh(new T.BoxGeometry(15, 5.2, 6.4), hull);
      body.castShadow = true;
      g.add(body);
      const arm = new T.Mesh(new T.BoxGeometry(9.5, 0.8, 0.8), darkM);
      arm.position.set(8, 3.3, 0);
      arm.rotation.z = -0.5;
      g.add(arm);
      if (withSprites) {
        const lamp = this.sprite(0xffe9a0, 2.6, 0.9);
        lamp.position.set(11.8, 0.9, 0);
        g.add(lamp);
      }
      glowC = 0xffc46b;
      tail = -8.5;
    } else { // batedor / correio
      const body = new T.Mesh(new T.SphereGeometry(4.2, 16, 12), hull);
      body.scale.set(1.6, 0.85, 1.05);
      body.castShadow = true;
      g.add(body);
      const can = new T.Mesh(this.gSphereLo, glass);
      can.scale.set(2.4, 1.1, 1.6);
      can.position.set(4.2, 1.2, 0);
      g.add(can);
      for (const sgn of [-1, 1]) {
        const wing = new T.Mesh(new T.BoxGeometry(5, 0.4, 4.5), darkM);
        wing.position.set(-1.5, 0, sgn * 5.2);
        g.add(wing);
      }
      const mast = new T.Mesh(new T.CylinderGeometry(0.16, 0.16, 6.5, 6), darkM);
      mast.position.set(-4.5, 3, 0);
      g.add(mast);
      const dish = new T.Mesh(new T.SphereGeometry(1.5, 10, 6, 0, TAU, 0, Math.PI / 2), darkM);
      dish.position.set(-4.5, 6.2, 0);
      dish.rotation.x = Math.PI;
      g.add(dish);
      glowC = 0x6fe3ff;
      tail = -7;
    }
    let glow = null, nav = null;
    if (withSprites) {
      glow = this.sprite(glowC, 9.5, 0.85, this.tFlare);
      glow.position.set(tail, 0, 0);
      g.add(glow);
      nav = this.sprite(role === 'patrulha' ? 0xff5d4f : 0x7be3a0, 2.8, 0.8);
      nav.position.set(4, 3.8, 0);
      g.add(nav);
    }
    g.rotation.order = 'YXZ';
    return { g, glow, nav, role, tail, glowC };
  },

  makeNpcShip(role) {
    const m = this.buildNpcShipModel(role, true);
    this.scene.add(m.g);
    return m;
  },

  updateTrafficShips(time) {
    const used = new Set();
    const get = role => {
      for (const m of this.trafficPool) if (!used.has(m) && m.role === role) { used.add(m); return m; }
      const m = this.makeNpcShip(role);
      this.trafficPool.push(m);
      used.add(m);
      return m;
    };
    for (const s of G.world.loaded()) {
      for (const t of s.traffic || []) {
        if (Math.abs(t.x - G.cam.x) > this.D * 2.5 || Math.abs(t.y - G.cam.y) > this.D * 2.5) continue;
        const m = get(t.role);
        m.g.visible = true;
        m.g.position.set(t.x, Math.sin(time * 1.4 + t.seed % 7) * 3, t.y);
        m.g.rotation.y = -t.a;
        const thrust = t.dwell > 0 ? 0 : clamp(Math.hypot(t.vx, t.vy) / t.speed, 0, 1);
        m.glow.material.opacity = 0.2 + 0.7 * thrust;
        m.nav.material.opacity = Math.sin(time * 4 + t.seed % 11) > 0.3 ? 0.9 : 0.12;
      }
    }
    for (const m of this.trafficPool) if (!used.has(m)) m.g.visible = false;
  },

  updatePoints(time) {
    const P = this.ptsPos, C = this.ptsCol, S = this.ptsSize, A = this.ptsAlpha, cap = this.ptsCap;
    let n = 0;
    const put = (x, y, z, rgb, size, alpha) => {
      if (n >= cap) return;
      P[n * 3] = x; P[n * 3 + 1] = y; P[n * 3 + 2] = z;
      C[n * 3] = rgb[0]; C[n * 3 + 1] = rgb[1]; C[n * 3 + 2] = rgb[2];
      S[n] = size; A[n] = alpha;
      n++;
    };
    for (const p of G.particles) {
      const a = p.life / p.max;
      put(p.x, p.z || 0, p.y, rgbOf(p.color), p.size * 3.2 * (0.5 + a * 0.5), a);
    }
    for (const b of G.bolts) {
      const col = b.elite ? [1, 0.65, 0.2] : [1, 0.36, 0.3];
      put(b.x, 0, b.y, col, b.elite ? 36 : 30, 0.75);
      put(b.x, 0, b.y, [1, 0.9, 0.82], 11, 1);
    }
    for (const p of G.pickups) {
      const blinkA = p.life < 5 ? (Math.sin(time * 20) > 0 ? 1 : 0.3) : 1;
      put(p.x, 4, p.y, rgbOf(ORES[p.ore].color), 26, 0.45 * blinkA);
      put(p.x, 4, p.y, [1, 1, 1], 7, 0.9 * blinkA);
    }
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    for (const k of ['position', 'color', 'size', 'alpha']) g.attributes[k].needsUpdate = true;
  },

  updateFx(time) {
    const L = G.laser;
    const on = G.mode === 'play' && L.on && !G.modal;
    this.laserCore.visible = this.laserOuter.visible = on;
    this.laserHit.visible = on && L.hit;
    if (on) {
      const dx = L.x2 - L.x1, dy = L.y2 - L.y1, len = Math.hypot(dx, dy) || 1;
      this.v.set(dx / len, 0, dy / len);
      this.q.setFromUnitVectors(this.up, this.v);
      for (const [m, w] of [[this.laserCore, 1.7], [this.laserOuter, 5.8]]) {
        m.position.set(L.x1, 0, L.y1);
        m.quaternion.copy(this.q);
        m.scale.set(w, len, w);
      }
      this.laserHit.position.set(L.x2, 0, L.y2);
      this.laserHit.scale.setScalar(42 + Math.random() * 22);
    }
    const t = G.scan.target;
    this.scanLine.visible = !!(G.mode === 'play' && G.scanning && t);
    if (this.scanLine.visible) {
      const sh = G.S.ship;
      const pos = this.scanLine.geometry.attributes.position;
      pos.setXYZ(0, sh.x, 0, sh.y);
      pos.setXYZ(1, t.x, 0, t.y);
      pos.needsUpdate = true;
      this.scanLine.computeLineDistances();
    }
  },

  // ---- Camada 2D: rótulos, alvos, marcadores de missão e efeitos de tela ----
  project(x, y, h = 0) {
    this.v.set(x, h, y).project(this.camera);
    return { sx: (this.v.x + 1) / 2 * this.W, sy: (1 - this.v.y) / 2 * this.H, behind: this.v.z > 1 };
  },

  screenR(x, y, r) {
    const d = this.camera.position.distanceTo(this.v.set(x, 0, y));
    return (r * this.focal) / Math.max(1, d);
  },

  drawEdgeArrow(x, wx, wy, pad, rgba, tag = '') {
    const W = this.W, H = this.H, dpr = this.dpr;
    const p = this.project(wx, wy);
    const inside = !p.behind && p.sx > pad && p.sx < W - pad && p.sy > pad && p.sy < H - pad;
    if (inside) return p;
    let dx = p.sx - W / 2, dy = p.sy - H / 2;
    if (p.behind) { dx = -dx; dy = -dy; }
    const ang = Math.atan2(dy, dx);
    const k = Math.min((W / 2 - pad) / Math.abs(Math.cos(ang) || 1e-6), (H / 2 - pad) / Math.abs(Math.sin(ang) || 1e-6));
    const ax = W / 2 + Math.cos(ang) * k;
    const ay = H / 2 + Math.sin(ang) * k;
    x.save();
    x.translate(ax, ay);
    x.rotate(ang);
    x.fillStyle = rgba;
    x.beginPath();
    x.moveTo(14 * dpr, 0); x.lineTo(-6 * dpr, -9 * dpr); x.lineTo(-2 * dpr, 0); x.lineTo(-6 * dpr, 9 * dpr);
    x.closePath();
    x.fill();
    x.restore();
    if (tag) {
      x.save();
      x.fillStyle = rgba;
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      const lx = clamp(ax - Math.cos(ang) * 28 * dpr, 56 * dpr, W - 56 * dpr);
      const ly = clamp(ay - Math.sin(ang) * 22 * dpr, 24 * dpr, H - 24 * dpr);
      x.fillText(tag, lx, ly);
      x.restore();
    }
    return null;
  },

  drawOverlay(time) {
    const x = this.octx, W = this.W, H = this.H, dpr = this.dpr;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, W, H);
    if (!G.S || !G.world) return;
    // Durante o mergulho para o globo, a vista fica limpa (sem rótulos do mapa)
    if (G.transit && G.transit.cam && G.transit.cam.k > 0.15) return;
    const onScreen = p => !p.behind && p.sx > -100 && p.sx < W + 100 && p.sy > -100 && p.sy < H + 100;

    // Rótulos
    x.textAlign = 'center';
    x.textBaseline = 'top';
    x.font = `500 ${11 * dpr}px "IBM Plex Mono", ui-monospace, monospace`;
    const label = (wx, wy, r, text, color) => {
      const p = this.project(wx, wy);
      if (!onScreen(p)) return;
      const rp = this.screenR(wx, wy, r);
      if (rp > H * 0.6) return;
      x.fillStyle = color;
      x.fillText(text, p.sx, p.sy + rp + 8 * dpr);
    };
    const far = this.D * 2.2;
    const near = o => Math.abs(o.x - G.cam.x) < far && Math.abs(o.y - G.cam.y) < far;
    for (const s of G.world.loaded()) {
      for (const p of s.planets) {
        if (!near(p)) continue;
        const known = G.S.scanned[p.id];
        label(p.x, p.y, p.r * (p.rings ? 1.6 : 1.1), known ? p.name.toUpperCase() : 'NÃO CATALOGADO', known ? 'rgba(228,233,242,0.82)' : 'rgba(111,227,255,0.85)');
      }
      for (const st of s.stations) if (near(st)) label(st.x, st.y, 105, st.name.toUpperCase(), 'rgba(255,181,71,0.92)');
      if (s.star && near(s.star)) label(s.star.x, s.star.y, s.star.r * 1.3, G.S.scanned[s.star.id] ? s.star.name.toUpperCase() : s.star.type.label.toUpperCase(), 'rgba(228,233,242,0.6)');
      for (const a of s.anomalies) {
        if (!near(a)) continue;
        if (a.kind === 'wreck') {
          const txt = G.S.scanned[a.id] ? 'DESTROÇOS SAQUEADOS' : (a.missionId ? 'SINAL SOS · CAIXA-PRETA' : 'DESTROÇOS · SINAL FRACO');
          const col = G.S.scanned[a.id] ? 'rgba(154,163,181,0.5)' : (a.missionId ? 'rgba(180,140,255,0.95)' : 'rgba(190,198,212,0.9)');
          label(a.x, a.y, 55, txt, col);
        } else if (a.kind === 'monolith') {
          const isTrackedObj = G.mode === 'play' && !(typeof Missions !== 'undefined' && Missions.tracked()) && G.objectiveIdx === a.frag;
          if (!isTrackedObj) label(a.x, a.y, 80, G.S.frags[a.frag] ? 'MONÓLITO DECIFRADO' : 'MONÓLITO DOS ANTIGOS', 'rgba(180,140,255,0.95)');
        }
        else if (a.kind === 'wormhole') label(a.x, a.y, a.r * 1.6, 'BURACO DE MINHOCA', 'rgba(180,140,255,0.85)');
      }
    }

    // Alvo do scanner
    const t = G.scan.target;
    if (t && G.mode === 'play') {
      const p = this.project(t.x, t.y);
      if (onScreen(p)) {
        const known = G.S.scanned[t.id];
        const r = this.screenR(t.x, t.y, t.r) + 14 * dpr;
        const c = 12 * dpr;
        x.strokeStyle = known ? 'rgba(160,175,200,0.6)' : t.kind === 'monolith' ? 'rgba(180,140,255,0.95)' : 'rgba(111,227,255,0.95)';
        x.lineWidth = 1.6 * dpr;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          x.beginPath();
          x.moveTo(p.sx + sx * r, p.sy + sy * (r - c));
          x.lineTo(p.sx + sx * r, p.sy + sy * r);
          x.lineTo(p.sx + sx * (r - c), p.sy + sy * r);
          x.stroke();
        }
        if (G.scanning) {
          x.strokeStyle = 'rgba(111,227,255,0.95)';
          x.lineWidth = 3 * dpr;
          x.beginPath();
          x.arc(p.sx, p.sy, r + 6 * dpr, -Math.PI / 2, -Math.PI / 2 + TAU * G.scan.progress);
          x.stroke();
        }
      }
    }

    // Marcadores de missões e objetivo rastreado (Monólito / Farol)
    const pad = 46 * dpr;
    const drawTrackedObjective = () => {
      if (!G.objective) return;
      const isFarol = G.objectiveIdx >= FRAGMENT_COUNT;
      const col = isFarol ? 'rgba(111,227,255,0.95)' : 'rgba(180,140,255,0.95)';
      const title = isFarol ? 'FAROL' : `MONÓLITO ${ROMAN[G.objectiveIdx]}`;
      const p = this.drawEdgeArrow(x, G.objective.x, G.objective.y, pad, col, title);
      if (p && !p.behind && p.sx > pad && p.sx < W - pad && p.sy > pad && p.sy < H - pad) {
        const rr = (10 + 2.5 * Math.sin(time * 4)) * dpr;
        x.strokeStyle = col;
        x.lineWidth = 1.9 * dpr;
        x.beginPath();
        x.moveTo(p.sx, p.sy - rr); x.lineTo(p.sx + rr, p.sy); x.lineTo(p.sx, p.sy + rr); x.lineTo(p.sx - rr, p.sy);
        x.closePath();
        x.stroke();
        const pulse = (time * 0.7) % 1;
        x.strokeStyle = isFarol ? `rgba(111,227,255,${0.65 * (1 - pulse)})` : `rgba(180,140,255,${0.65 * (1 - pulse)})`;
        x.lineWidth = 1.3 * dpr;
        x.beginPath();
        x.arc(p.sx, p.sy, rr + pulse * 18 * dpr, 0, TAU);
        x.stroke();
        const d = dist(G.S.ship.x, G.S.ship.y, G.objective.x, G.objective.y);
        const dTxt = d > SECTOR * 0.1 ? `${fmtNum(d / SECTOR, 1)} UA` : `${fmtInt(d * 10)} km`;
        x.fillStyle = col;
        x.fillText(`${title} · ${dTxt}`, p.sx, p.sy + rr + 8 * dpr);
      }
    };
    if (G.mode === 'play' && typeof Missions !== 'undefined') {
      const tracked = Missions.tracked();
      for (const m of G.S.missions || []) {
        const tgt = Missions.targetPos(m);
        if (!tgt) continue;
        const isTr = tracked && tracked.id === m.id;
        const col = `rgba(${tgt.rgb},0.92)`;
        const p = isTr ? this.drawEdgeArrow(x, tgt.x, tgt.y, pad, col) : this.project(tgt.x, tgt.y);
        if (p && !p.behind && p.sx > pad && p.sx < W - pad && p.sy > pad && p.sy < H - pad) {
          const rr = (8 + 2 * Math.sin(time * 4)) * dpr;
          x.strokeStyle = col;
          x.lineWidth = 1.8 * dpr;
          x.beginPath();
          x.moveTo(p.sx, p.sy - rr); x.lineTo(p.sx + rr, p.sy); x.lineTo(p.sx, p.sy + rr); x.lineTo(p.sx - rr, p.sy);
          x.closePath();
          x.stroke();
          x.fillStyle = col;
          x.fillText(`MISSÃO · ${tgt.label.toUpperCase()}`, p.sx, p.sy + rr + 6 * dpr);
        }
      }
      if (!tracked && G.objective) drawTrackedObjective();
    } else if (G.mode === 'play' && G.objective) {
      drawTrackedObjective();
    }

    // Efeitos de tela
    if (G.warpFx > 0) {
      x.fillStyle = `rgba(200,230,255,${Math.min(0.85, G.warpFx * 0.7)})`;
      x.fillRect(0, 0, W, H);
    }
    if (G.shieldFx > 0) {
      const gr = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      gr.addColorStop(0, 'rgba(90,220,255,0)');
      gr.addColorStop(1, `rgba(90,220,255,${Math.min(0.32, G.shieldFx * 0.45)})`);
      x.fillStyle = gr;
      x.fillRect(0, 0, W, H);
    }
    if (G.flash > 0) {
      x.fillStyle = `rgba(255,60,40,${G.flash * 0.5})`;
      x.fillRect(0, 0, W, H);
    }
    if (G.mode === 'play' && G.S.ship.heat > 55) {
      const a = (G.S.ship.heat - 55) / 65 * 0.45;
      const gr = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
      gr.addColorStop(0, 'rgba(255,90,30,0)');
      gr.addColorStop(1, `rgba(255,90,30,${a})`);
      x.fillStyle = gr;
      x.fillRect(0, 0, W, H);
    }
    if (G.veil > 0) {
      x.fillStyle = `rgba(${G.veilRgb},${Math.min(1, G.veil)})`;
      x.fillRect(0, 0, W, H);
    }
  },
};
