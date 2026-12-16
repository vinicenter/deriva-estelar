'use strict';
// Globo planetário em escala real para o voo contínuo órbita ↔ solo.
// O planeta é uma esfera de verdade (PR metros). A física da nave roda no referencial do planeta
// (origem no centro). A região de pouso usa a superfície plana detalhada de surface.js, presa num
// "ponto-âncora" da esfera por projeção azimutal equidistante. A cada quadro tudo é desenhado num
// referencial local tangente ao ponto sob a nave, com o solo plano e o globo coincidindo ali.

const PR = 240000;          // raio do planeta (m): grande o bastante para o horizonte ficar baixo perto do chão
const HS = 5000;            // altura de escala da atmosfera (m): o céu continua azul até ~15 km
const HS_REF = 1200;        // altura de escala em que os coeficientes de espalhamento foram afinados
const ATMO_H = 40000;       // topo visual da atmosfera (m), 8 alturas de escala (abaixo da saída para o espaço)
const GLOBE_CLOUD = 3200;   // altitude da camada de nuvens (m)
const LOCK_ALT = 9000;      // abaixo disso a superfície detalhada é presa ao globo
const UNLOCK_ALT = 12500;   // acima disso ela é solta (e some)
const ARRIVE_ALT = 20000;   // altitude de chegada vinda do espaço
const EXIT_ALT = 50000;     // acima disso, subindo, a nave volta ao espaço 3D (acima da entrada, em 45 km)

// Esfera de nuvens um pouco inflada: as facetas ficam sempre por fora da esfera verdadeira (raio 1),
// assim todo pixel que deveria ver nuvem tem fragmento, e o shader acha o ponto exato por interseção.
function cloudSphereGeo(w, h) {
  const k = Math.cos(Math.PI / w) * Math.cos(Math.PI / (2 * h));
  return new THREE.SphereGeometry(1 / (k * 0.998), w, h);
}

const GLOBE_VERT = `
varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec3 vO; varying vec3 vCamO;
void main() {
  vUv = uv; vO = position;
  // câmera no espaço do objeto (escala uniforme): as nuvens acham a esfera exata por pixel
  mat3 m3 = mat3(modelMatrix);
  vec3 rel = cameraPosition - modelMatrix[3].xyz;
  vCamO = vec3(dot(m3[0], rel), dot(m3[1], rel), dot(m3[2], rel)) / dot(m3[0], m3[0]);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const GLOBE_FRAG = GLSL_NOISE + `
uniform sampler2D map; uniform float hasMap; uniform vec3 baseColor;
uniform vec3 sunDir; uniform vec3 sunIrr; uniform vec3 extinct; uniform float density;
uniform float glow; uniform float icy; uniform float nightBio; uniform float cityLights; uniform vec3 cityCol;
uniform float tileOn; uniform vec2 tileC; uniform float tileHalf; uniform float seed; uniform vec2 uQ; uniform float Rp;
varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec3 vO;

float airMass(float mu) {
  float z = degrees(acos(clamp(mu, -1.0, 1.0)));
  return 1.0 / (max(mu, 0.0) + 0.15 * pow(max(93.885 - z, 0.05), -1.253));
}

void main() {
  // Onde o terreno detalhado existe, o globo some por baixo dele
  if (tileOn > 0.5 && vW.y > -Rp * 0.5) {
    vec2 rel = vW.xz - uQ;
    float dh = length(rel);
    if (dh < Rp * 0.98) {
      vec2 fl = uQ + (dh > 1.0 ? rel * (asin(dh / Rp) * Rp / dh) : rel);
      if (max(abs(fl.x - tileC.x), abs(fl.y - tileC.y)) < tileHalf) discard;
    }
  }
  // leitura deformada por ruído: costas e relevo ficam orgânicos abaixo do tamanho do texel
  vec3 so0 = vec3(seed * 0.013, seed * 0.007, -seed * 0.011);
  vec2 wuv = vUv + (vec2(vnoise(vO * 160.0 + so0), vnoise(vO * 160.0 - so0 + 3.1)) - 0.5) * vec2(1.6 / 1024.0, 1.6 / 512.0)
               + (vec2(vnoise(vO * 520.0 + so0), vnoise(vO * 520.0 - so0)) - 0.5) * vec2(0.6 / 1024.0, 0.6 / 512.0);
  vec4 tex = hasMap > 0.5 ? texture2D(map, wuv) : vec4(baseColor, 0.55);
  vec3 alb = hasMap > 0.5 ? pow(tex.rgb, vec3(2.2)) : baseColor;
  float ocean = hasMap > 0.5 ? 1.0 - step(0.18, tex.a) : 0.0;

  // Detalhe procedural em várias oitavas que somem quando ficam menores que um pixel
  float px = length(fwidth(vO));
  float det = 0.0, amp = 0.5, f = 24.0;
  vec3 so = vec3(seed * 0.013, seed * 0.007, -seed * 0.011);
  for (int i = 0; i < OCT; i++) {
    float fade = 1.0 - smoothstep(0.18, 0.9, f * px);
    det += (vnoise(vO * f + so) - 0.5) * amp * fade;
    f *= 2.13; amp *= 0.52;
  }
  alb *= 1.0 + det * (ocean > 0.5 ? 0.25 : 1.15);
  if (ocean > 0.5) alb = alb * vec3(0.16, 0.25, 0.36);
  alb = max(alb, vec3(0.0));

  vec3 N0 = normalize(vN);
  vec3 N = N0;
  if (ocean < 0.5) {
    float h = det * 900.0 + tex.a * 2200.0;
    vec3 dpx = dFdx(vW), dpy = dFdy(vW);
    float dhx = dFdx(h), dhy = dFdy(h);
    vec3 r1 = cross(dpy, N0), r2 = cross(N0, dpx);
    float dt = dot(dpx, r1);
    vec3 grad = sign(dt) * (dhx * r1 + dhy * r2);
    N = normalize(abs(dt) * N0 - grad * (icy > 0.5 ? 0.6 : 0.85));
  }

  vec3 V = normalize(cameraPosition - vW);
  float mu0 = dot(N0, sunDir);
  vec3 Tsun = exp(-extinct * density * airMass(mu0));
  float lit = smoothstep(-0.04, 0.06, mu0);
  float diff = max(dot(N, sunDir), 0.0) * lit;
  vec3 col = alb * sunIrr * Tsun * diff;
  // Céu difuso (iluminação de preenchimento pela atmosfera)
  col += alb * sunIrr * 0.045 * density * smoothstep(-0.2, 0.3, mu0) * (vec3(0.45, 0.6, 1.0));
  col += alb * 0.0025;

  vec3 H = normalize(sunDir + V);
  float NV = max(dot(N, V), 0.0);
  float fres = 0.02 + 0.98 * pow(1.0 - NV, 5.0);
  if (ocean > 0.5) {
    // Oceano: brilho do sol estreito e normalizado (energia conservada) + reflexo do céu nas bordas
    float shin = 320.0 * (1.0 - 0.5 * smoothstep(0.5, 2.0, px * 400.0));
    float spec = (shin + 8.0) / 25.13 * pow(max(dot(N, H), 0.0), shin) * fres;
    col += sunIrr * Tsun * lit * min(spec, 1.2);
    col += sunIrr * Tsun * lit * fres * 0.035 * density * vec3(0.35, 0.55, 1.0);
  } else {
    float specS = icy > 0.5 ? 0.5 : 0.04;
    float specP = icy > 0.5 ? 60.0 : 28.0;
    col += sunIrr * Tsun * lit * pow(max(dot(N, H), 0.0), specP) * specS * fres * 4.0;
  }

  float night = 1.0 - smoothstep(-0.12, 0.08, mu0);
  if (glow > 0.5) col += pow(tex.rgb, vec3(2.2)) * smoothstep(0.5, 0.92, tex.r - tex.b * 0.55) * night * 2.4;
  else if (nightBio > 0.5 && ocean < 0.5) {
    float spark = smoothstep(0.7, 0.9, vnoise(vO * 900.0 + so));
    col += vec3(0.2, 0.9, 0.8) * spark * night * 0.12 * (1.0 - smoothstep(0.3, 1.0, px * 900.0));
  }
  if (cityLights > 0.0 && ocean < 0.5 && night > 0.001) {
    // Cidades: aglomeradas perto da costa e nas terras baixas, ligadas por estradas;
    // o detalhe fino some (vira um brilho médio) quando fica menor que um pixel
    float coast = 1.0 - smoothstep(0.18, 0.42, tex.a);
    float lat = abs(normalize(vO).y);
    float region = smoothstep(0.55, 0.8, vnoise(vO * 7.0 + so * 3.0)) * (0.25 + 0.75 * coast) * (1.0 - smoothstep(0.55, 0.85, lat));
    // metrópoles: pontos pequenos e brilhantes; o resto é um salpicado fraco de cidades menores
    float m0 = vnoise(vO * 55.0 - so);
    float lodA = 1.0 - smoothstep(0.3, 1.0, px * 55.0);
    float metro = mix(0.03, pow(smoothstep(0.62, 0.92, m0), 2.0), lodA);
    float t0 = vnoise(vO * 240.0 + so * 2.0);
    float lodB = 1.0 - smoothstep(0.3, 1.0, px * 240.0);
    float towns = mix(0.05, smoothstep(0.7, 0.95, t0), lodB);
    float roads = 1.0 - smoothstep(0.0, 0.035, abs(vnoise(vO * 26.0 + so) - 0.5));
    roads *= mix(0.08, 0.6, 1.0 - smoothstep(0.3, 1.0, px * 80.0));
    float lights = region * (metro * 1.6 + towns * 0.35 + roads * 0.06);
    vec3 cc = mix(cityCol, vec3(1.0, 0.9, 0.75), clamp(metro, 0.0, 1.0) * 0.5);
    col += cc * lights * night * cityLights * 1.4;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const CLOUD_FRAG = GLSL_NOISE + `
uniform sampler2D cmap; uniform float hasMap; uniform vec3 sunDir; uniform vec3 sunIrr; uniform vec3 extinct;
uniform float density; uniform float cover; uniform vec3 tint; uniform float time; uniform float seed; uniform vec3 planetC; uniform float Rc;
varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec3 vO; varying vec3 vCamO;
float airMass(float mu) {
  float z = degrees(acos(clamp(mu, -1.0, 1.0)));
  return 1.0 / (max(mu, 0.0) + 0.15 * pow(max(93.885 - z, 0.05), -1.253));
}
vec2 cUv;
float cov(vec3 o, float px) {
  vec2 wuv = cUv + (vec2(vnoise(o * 90.0 + seed), vnoise(o * 90.0 - seed + 5.0)) - 0.5) * vec2(2.5 / 768.0, 2.5 / 384.0);
  float macro = hasMap > 0.5 ? texture2D(cmap, wuv).a : smoothstep(0.35, 0.8, vnoise(o * 3.0 + seed) * 0.7 + vnoise(o * 7.0 - seed) * 0.3);
  float d = 0.0, amp = 0.5, f = 30.0;
  vec3 drift = vec3(time * 0.0006, 0.0, time * 0.0004);
  for (int i = 0; i < COCT; i++) {
    float fade = 1.0 - smoothstep(0.2, 0.9, f * px);
    d += (vnoise(o * f + drift * f * 0.1 + seed) - 0.5) * amp * fade;
    f *= 2.2; amp *= 0.55;
  }
  return clamp((macro * cover - 0.12 + d * 0.9) * 1.6, 0.0, 1.0);
}
void main() {
  // A malha da esfera é facetada: num planeta grande, perto da camada, a faceta fica centenas de metros
  // abaixo da esfera verdadeira e vira uma parede branca. O ponto certo vem da interseção exata do raio.
  vec3 o = vO;
  vec3 rd = normalize(vO - vCamO);
  float b = dot(vCamO, rd), cc = dot(vCamO, vCamO) - 1.0, hh = b * b - cc;
  float hitD = 1e9;
  if (hh > 0.0) {
    float t = cc < 0.0 ? -b + sqrt(hh) : -b - sqrt(hh);
    if (t > 0.0) { o = vCamO + rd * t; hitD = t * Rc; }
  }
  // colado na camada, a nuvem de perto vista de raspão vira uma parede: ela some perto da câmera
  // (o branco de estar dentro da nuvem é feito na tela, em surface.js)
  float camH = (length(vCamO) - 1.0) * Rc;
  float nearK = 1.0 - smoothstep(150.0, 700.0, abs(camH));
  float nearFade = mix(1.0, smoothstep(300.0, 2500.0, hitD), nearK);
  o = normalize(o);
  float phi = atan(o.z, -o.x);
  cUv = vec2(phi < 0.0 ? phi / 6.2831853 + 1.0 : phi / 6.2831853, 1.0 - acos(clamp(o.y, -1.0, 1.0)) / 3.1415927);
  float px = length(fwidth(o));
  float c = cov(o, px);
  if (c < 0.01) discard;
  vec3 N = normalize(vN);
  float mu = dot(N, sunDir);
  vec3 Tsun = exp(-extinct * density * airMass(mu) * 0.55);
#if CSHADOW
  float sh = cov(o + sunDir * 0.0025, px * 4.0);
#else
  float sh = c * 0.8;
#endif
  bool below = length(cameraPosition - planetC) < Rc;
  float lit = smoothstep(-0.08, 0.12, mu);
  float shade = below ? mix(1.0, 0.32, c) : mix(1.0, 0.55, sh);
  vec3 col = tint * 0.82 * sunIrr * Tsun * lit * (0.25 + 0.75 * max(mu * 0.6 + 0.4, 0.0)) * shade;
  col += tint * sunIrr * 0.04 * smoothstep(-0.25, 0.25, mu);
  gl_FragColor = vec4(col, c * 0.94 * nearFade);
}`;

const RING_PF_FRAG = `
uniform sampler2D map; uniform vec3 sunDir; uniform vec3 sunIrr; uniform vec3 planetC; uniform float R;
varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying vec3 vO;
void main() {
  vec4 t = texture2D(map, vUv);
  vec3 o = vW - planetC;
  float b = dot(o, sunDir), c = dot(o, o) - R * R, h = b * b - c;
  float shadow = (h > 0.0 && -b - sqrt(h) > 0.0) ? 0.06 : 1.0;
  vec3 col = pow(t.rgb, vec3(2.2)) * sunIrr * (0.35 + 0.65 * abs(dot(normalize(vN), sunDir))) * shadow;
  gl_FragColor = vec4(col, t.a * 0.92);
}`;

const Globe = {
  R: PR,
  locked: false,

  // ---- Referencial: âncora e projeção azimutal equidistante ----
  setAnchor(n) {
    const T = THREE;
    this.nA = (this.nA || new T.Vector3()).copy(n).normalize();
    const pole = Math.abs(this.nA.y) > 0.98 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0);
    this.eA = (this.eA || new T.Vector3()).crossVectors(pole, this.nA).normalize();
    this.tA = (this.tA || new T.Vector3()).crossVectors(this.eA, this.nA).normalize();
  },

  proj(n) {
    const c = clamp(n.dot(this.nA), -1, 1);
    const th = Math.acos(c);
    const wx = n.x - c * this.nA.x, wy = n.y - c * this.nA.y, wz = n.z - c * this.nA.z;
    const sl = Math.hypot(wx, wy, wz);
    if (sl < 1e-12) return [0, 0];
    const k = (PR * th) / sl;
    return [k * (wx * this.eA.x + wy * this.eA.y + wz * this.eA.z), k * (wx * this.tA.x + wy * this.tA.y + wz * this.tA.z)];
  },

  unproj(x, y, out) {
    const r = Math.hypot(x, y);
    if (r < 1e-9) return out.copy(this.nA);
    const th = r / PR, s = Math.sin(th) / r, c = Math.cos(th);
    return out.set(
      c * this.nA.x + s * (x * this.eA.x + y * this.tA.x),
      c * this.nA.y + s * (x * this.eA.y + y * this.tA.y),
      c * this.nA.z + s * (x * this.eA.z + y * this.tA.z),
    ).normalize();
  },

  // Referencial de desenho tangente ao ponto (qx, qy) da superfície plana.
  frameAt(qx, qy) {
    const T = THREE;
    this.qx = qx; this.qy = qy;
    const nQ = this.unproj(qx, qy, this.nQ || (this.nQ = new T.Vector3()));
    const n1 = this.unproj(qx + 1, qy, this.tmpA || (this.tmpA = new T.Vector3()));
    const ex = (this.ex || (this.ex = new T.Vector3())).subVectors(n1, nQ);
    ex.addScaledVector(nQ, -ex.dot(nQ)).normalize();
    const ez = (this.ez || (this.ez = new T.Vector3())).crossVectors(ex, nQ).normalize();
    const M = this.M || (this.M = new T.Matrix4());
    M.set(ex.x, ex.y, ex.z, 0, nQ.x, nQ.y, nQ.z, 0, ez.x, ez.y, ez.z, 0, 0, 0, 0, 1);
    (this.qM || (this.qM = new T.Quaternion())).setFromRotationMatrix(M);
    (this.qMi || (this.qMi = new T.Quaternion())).copy(this.qM).invert();
  },

  // Ponto do referencial do planeta → referencial de desenho
  toDisplay(P, out) {
    const nQ = this.nQ;
    const dx = P.x - PR * nQ.x, dy = P.y - PR * nQ.y, dz = P.z - PR * nQ.z;
    return out.set(
      dx * this.ex.x + dy * this.ex.y + dz * this.ex.z + this.qx,
      dx * nQ.x + dy * nQ.y + dz * nQ.z,
      dx * this.ez.x + dy * this.ez.y + dz * this.ez.z + this.qy,
    );
  },
  dirToDisplay(v, out) { return out.copy(v).applyQuaternion(this.qM); },
  dirToPF(v, out) { return out.copy(v).applyQuaternion(this.qMi); },
  fromDisplay(D, out) {
    const v = this.tmpB || (this.tmpB = new THREE.Vector3());
    v.set(D.x - this.qx, D.y, D.z - this.qy).applyQuaternion(this.qMi);
    return out.copy(this.nQ).multiplyScalar(PR).add(v);
  },

  // ---- Atmosfera do planeta ----
  atmoFor(p, d) {
    const k = p.typeKey;
    const press = d.pressure || 0;
    // ar rarefeito escurece o céu de verdade; atmosferas densas saturam (Vênus fica em 6× a Terra)
    const density = press < 0.002 ? 0 : press < 1 ? press : clamp(Math.pow(press, 0.6), 1, 6);
    const a = p.type.atmo.map(v => v / 255);
    const mx = Math.max(...a, 1e-3);
    const tint = a.map(v => Math.pow(v / mx, 2.2));
    // Rayleigh: dependência ~λ⁻⁴ (céu azul) misturada com a cor da atmosfera do planeta
    const earth = [0.18, 0.42, 1.0];
    const w = ['oceanico', 'exuberante', 'gelado', 'rochoso', 'cristalino'].includes(k) ? 0.25 : 0.65;
    const betaR = earth.map((e, i) => Math.pow(e, 1 - w) * Math.pow(Math.max(0.05, tint[i]), w) * 1.5e-4);
    const haze = { desertico: 3.2, vulcanico: 7, toxico: 9, gelado: 1.4, cristalino: 1.2 }[k] || 1;
    const mieTint = k === 'toxico' ? [1, 1.05, 2.4] : k === 'vulcanico' ? [1, 1.35, 1.9] : k === 'desertico' ? [1, 1.15, 1.45] : [1, 1, 1];
    return {
      // atmosfera mais alta com a mesma espessura óptica: a cor do céu ao nível do chão não muda
      density, betaR: betaR.map(b => b * HS_REF / HS), betaM: 1.6e-5 * haze * HS_REF / HS, mieTint, HR: HS, HM: HS * 0.22, mieG: k === 'toxico' ? 0.6 : 0.78,
    };
  },

  // Transmitância do Sol até um ponto (referencial do planeta), para a cor da luz direta
  sunTransmit(P, out) {
    const A = this.atmo, sd = this.sunPF;
    const r = P.length();
    const mu = P.dot(sd) / r;
    // Sombra do planeta (com transição suave no terminador)
    const b = P.dot(sd), c = r * r - PR * PR, h = b * b - c;
    let shadow = 1;
    if (h > 0 && -b - Math.sqrt(h) > 0) {
      const closest = Math.sqrt(Math.max(0, r * r - b * b));
      shadow = clamp((closest - PR * 0.985) / (PR * 0.015), 0, 1);
    }
    if (!A.density) return out.set(shadow, shadow, shadow);
    const Ra = PR + ATMO_H;
    const hA = b * b - (r * r - Ra * Ra);
    const tEnd = hA > 0 ? -b + Math.sqrt(hA) : 0;
    let oR = 0, oM = 0;
    const n = 10, ds = tEnd / n;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) * ds;
      const x = P.x + sd.x * t, y = P.y + sd.y * t, z = P.z + sd.z * t;
      const hh = Math.hypot(x, y, z) - PR;
      oR += Math.exp(-hh / A.HR) * ds;
      oM += Math.exp(-hh / A.HM) * ds;
    }
    void mu;
    const tr = i => Math.exp(-(A.betaR[i] * oR + A.betaM * 1.1 * A.mieTint[i] * oM) * A.density) * shadow;
    return out.set(tr(0), tr(1), tr(2));
  },

  // ---- Construção ----
  build(scene, p, d, opts) {
    const T = THREE;
    this.p = p;
    this.d = d;
    this.atmo = this.atmoFor(p, d);
    this.group = new T.Group();
    scene.add(this.group);
    this.locked = false;
    this.sunPF = opts.sunPF.clone().normalize();
    this.globeQ = opts.globeQ ? opts.globeQ.clone() : new T.Quaternion();
    const st = p.star.type;
    const sunRgb = st.blackhole ? [255, 160, 110] : mixRgb(st.glow, [255, 255, 255], 0.45);
    this.sunLin = new T.Color(...sunRgb.map(v => v / 255)).convertSRGBToLinear();
    this.sunIrr = this.sunLin.clone().multiplyScalar(st.blackhole ? 1.4 : 3.1);
    this.sunRad = this.sunLin.clone().multiplyScalar(st.blackhole ? 4 : 10); // ≈ irradiância × π: o chão usa albedo × irradiância sem 1/π
    const A = this.atmo;
    const extinct = new T.Vector3(...A.betaR.map((b, i) => b * A.HR + A.betaM * 1.1 * A.mieTint[i] * A.HM));

    const civ = p.civ || 0;
    const tex = Tex.cache.get(p.id);
    const mid = p.type.palette[Math.floor(p.type.palette.length / 2)][1];
    this.globeMat = new T.ShaderMaterial({
      uniforms: {
        map: { value: null }, hasMap: { value: 0 }, baseColor: { value: new T.Color(mid).convertSRGBToLinear() },
        sunDir: { value: new T.Vector3(0, 1, 0) }, sunIrr: { value: this.sunIrr }, extinct: { value: extinct },
        density: { value: A.density }, glow: { value: p.typeKey === 'vulcanico' ? 1 : 0 },
        icy: { value: p.typeKey === 'gelado' || p.typeKey === 'cristalino' ? 1 : 0 },
        nightBio: { value: ['flora', 'fauna', 'ruins'].includes(d.life) ? 1 : 0 },
        cityLights: { value: civ >= 1 ? 0.35 + civ * 0.3 : 0 }, cityCol: { value: new T.Color(1.0, 0.72, 0.38) },
        tileOn: { value: 0 }, tileC: { value: new T.Vector2() }, tileHalf: { value: 0 }, seed: { value: (p.seed % 997) + 1 },
        uQ: { value: new T.Vector2() }, Rp: { value: PR },
      },
      vertexShader: GLOBE_VERT, fragmentShader: GLOBE_FRAG,
    });
    this.globeMat.extensions = { derivatives: true };
    this.globeMat.userData.lin = true;
    if (tex) this.setMap(tex);
    this.globeMat.defines = qualityDefines();
    const seg = Quality.p.globeSeg;
    this.globe = new T.Mesh(new T.SphereGeometry(1, seg, seg / 2), this.globeMat);
    this.globe.frustumCulled = false;
    this.group.add(this.globe);

    // Camada de nuvens
    this.cloudMat = null;
    this.clouds = null;
    this.sampler = null;
    this.mapPix = null;
    this.cloudCov = null;
    const cloudy = hasClouds(p) || (A.density > 0.5 && p.typeKey !== 'cristalino');
    if (cloudy) {
      const tint = p.typeKey === 'toxico' ? [0.86, 0.9, 0.5] : p.typeKey === 'vulcanico' ? [0.42, 0.38, 0.36] : p.typeKey === 'desertico' ? [0.92, 0.78, 0.6] : [1, 1, 1];
      this.cloudMat = new T.ShaderMaterial({
        uniforms: {
          cmap: { value: null }, hasMap: { value: 0 }, sunDir: { value: new T.Vector3() }, sunIrr: { value: this.sunIrr },
          extinct: { value: extinct }, density: { value: A.density }, cover: { value: p.typeKey === 'toxico' ? 1.25 : 1 },
          tint: { value: new T.Vector3(...tint) }, time: { value: 0 }, seed: { value: (p.seed % 613) * 0.37 },
          planetC: { value: new T.Vector3() }, Rc: { value: PR + GLOBE_CLOUD },
        },
        vertexShader: GLOBE_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false, side: T.DoubleSide,
      });
      this.cloudMat.extensions = { derivatives: true };
      this.cloudMat.userData.lin = true;
      if (tex && tex.clouds) this.setCloudMap(tex.clouds);
      this.cloudMat.defines = qualityDefines();
      this.clouds = new T.Mesh(cloudSphereGeo(Math.round(seg * 0.7), Math.round(seg * 0.35)), this.cloudMat);
      this.clouds.frustumCulled = false;
      this.clouds.renderOrder = 2;
      this.group.add(this.clouds);
      this.cloudQ = new T.Quaternion();
    }

    // Anéis
    this.ring = null;
    if (p.rings) {
      const rg = new T.RingGeometry(1.32, 2.35, 256, 1);
      const uv = rg.attributes.uv, pos = rg.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (Math.hypot(pos.getX(i), pos.getY(i)) - 1.32) / 1.03, 0.5);
      const rgb = p.typeKey === 'cristalino' ? [205, 175, 255] : p.typeKey === 'gelado' ? [210, 238, 255] : [234, 212, 180];
      this.ringMat = new T.ShaderMaterial({
        uniforms: { map: { value: new T.CanvasTexture(ringCanvas(p.seed, rgb)) }, sunDir: { value: new T.Vector3() }, sunIrr: { value: this.sunIrr }, planetC: { value: new T.Vector3() }, R: { value: PR } },
        vertexShader: GLOBE_VERT, fragmentShader: RING_PF_FRAG, transparent: true, depthWrite: false, side: T.DoubleSide,
      });
      this.ringMat.userData.lin = true;
      this.ring = new T.Mesh(rg, this.ringMat);
      this.ring.frustumCulled = false;
      this.ringPFQ = new T.Quaternion().setFromEuler(new T.Euler(-Math.PI / 2 + p.ringTilt, p.ringRot, 0));
      this.group.add(this.ring);
    }

    // Luas em escala
    this.moons = [];
    const k = PR / p.r;
    for (const m of p.moons || []) {
      const mm = new T.Mesh(new T.SphereGeometry(1, 64, 32), new T.MeshStandardMaterial({ color: new T.Color(m.color), roughness: 0.95, metalness: 0 }));
      mm.scale.setScalar(m.r * k);
      mm.frustumCulled = false;
      this.group.add(mm);
      this.moons.push({ m, mesh: mm, k, pf: new T.Vector3() });
    }

    // Céu estrelado (fixo no referencial do planeta)
    this.starMat = R3.skyMat.clone();
    this.starMat.uniforms.dpr.value = R3.dpr || 1;
    this.starMat.userData.lin = true;
    // Estrelas mais fracas que no mapa espacial: o céu diurno as apaga, a exposição noturna as revela
    if (!this.starGeo) {
      this.starGeo = R3.sky.geometry.clone();
      const ca = this.starGeo.attributes.color.array;
      for (let i = 0; i < ca.length; i++) ca[i] *= 0.3;
    }
    this.stars = new T.Points(this.starGeo, this.starMat);
    this.stars.scale.setScalar(5.5e5);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -10;
    this.group.add(this.stars);

    this.tmpV = new T.Vector3();
    this.tmpQ = new T.Quaternion();
    this.sunD = new T.Vector3();
    this.planetC = new T.Vector3();
    this.cloudPix = null;
    this.mapPix = null;
  },

  setMap(m) {
    const t = new THREE.CanvasTexture(m.map);
    t.anisotropy = 8;
    this.globeMat.uniforms.map.value = t;
    this.globeMat.uniforms.hasMap.value = 1;
  },
  setCloudMap(c) {
    if (!this.cloudMat) return;
    this.cloudMat.uniforms.cmap.value = new THREE.CanvasTexture(c);
    this.cloudMat.uniforms.hasMap.value = 1;
    try {
      const x = c.getContext('2d');
      this.cloudPix = { w: c.width, h: c.height, d: x.getImageData(0, 0, c.width, c.height).data };
    } catch { this.cloudPix = null; }
  },

  ensureMapPix() {
    if (this.mapPix) return this.mapPix;
    const m = Tex.cache.get(this.p.id);
    if (!m) return null;
    try { this.mapPix = { w: m.map.width, h: m.map.height, d: m.map.getContext('2d').getImageData(0, 0, m.map.width, m.map.height).data }; } catch { return null; }
    return this.mapPix;
  },

  // Amostrador do mapa do planeta em coordenadas da superfície plana (âncora congelada no momento da chamada).
  // Devolve (x, y, canal) → valor bilinear 0..255. canal 3 = relevo (alfa; < 46 é mar).
  makeSampler() {
    const P = this.ensureMapPix();
    if (!P) return null;
    const nA = this.nA.clone(), eA = this.eA.clone(), tA = this.tA.clone();
    const qi = this.globeQ.clone().invert();
    const v = new THREE.Vector3();
    const W = P.w, H = P.h, D = P.d;
    // leitura torcida por ruído (até ~2 km): a costa deixa de seguir a grade de pixels do mapa
    const WN = makeNoise((this.p.seed * 31) ^ 0x68e31da4);
    const kw = 1 / 5200;
    let lx = NaN, ly = NaN, ux = 0, uy = 0;
    return (sx, sy, ch) => {
      if (sx !== lx || sy !== ly) {
        lx = sx; ly = sy;
        ux = sx + (WN.fbm(sx * kw + 3.7, sy * kw - 1.9, 0.5, 4) - 0.5) * 4200;
        uy = sy + (WN.fbm(sx * kw - 6.1, sy * kw + 4.4, 2.5, 4) - 0.5) * 4200;
      }
      const x = ux, y = uy;
      const r = Math.hypot(x, y);
      if (r < 1e-6) v.copy(nA);
      else {
        const th = r / PR, sn = Math.sin(th) / r, c = Math.cos(th);
        v.set(c * nA.x + sn * (x * eA.x + y * tA.x), c * nA.y + sn * (x * eA.y + y * tA.y), c * nA.z + sn * (x * eA.z + y * tA.z));
      }
      v.applyQuaternion(qi);
      const l = v.length();
      const theta = Math.acos(clamp(v.y / l, -1, 1));
      let phi = Math.atan2(v.z, -v.x);
      if (phi < 0) phi += TAU;
      const fx = (phi / TAU) * W - 0.5, fy = (theta / Math.PI) * H - 0.5;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const xa = ((x0 % W) + W) % W, xb = (xa + 1) % W;
      const ya = clamp(y0, 0, H - 1), yb = clamp(y0 + 1, 0, H - 1);
      const g = (xx, yy) => D[(yy * W + xx) * 4 + ch];
      return (g(xa, ya) * (1 - tx) + g(xb, ya) * tx) * (1 - ty) + (g(xa, yb) * (1 - tx) + g(xb, yb) * tx) * ty;
    };
  },

  // Relevo = grandes formas do mapa do planeta + detalhe procedural local.
  makeMacro(base, liquid) {
    const smp = this.makeSampler();
    this.sampler = smp;
    const mtn = this.makeMountains(liquid);
    // mapa ainda carregando: sem continentes, mas a cratera da história existe do mesmo jeito
    if (!smp) return this.feature ? (x, y) => { const cr = mtn.crater(x, y); return base(x, y) * (1 - 0.85 * mtn.floor) + cr; } : base;
    return (x, y) => {
      // o mapa tem ~1,5 km por pixel: sem ruído, a costa vira escada de pixels
      const a = smp(x, y, 3) / 255 + mtn.coast(x, y);
      let m;
      if (liquid) m = a < 0.18 ? (a / 0.18 - 1) * 150 - 8 : ((a - 0.18) / 0.82) * 230 + 4;
      else m = (a - 0.5) * 240;
      const cr = mtn.crater(x, y);
      return m + mtn(x, y, a) + cr + base(x, y) * 0.55 * (1 - 0.85 * mtn.floor);
    };
  },

  // Cordilheiras em escala de planeta: ruído enrugado no ponto da esfera (não depende da âncora),
  // mais altas no interior dos continentes e em faixas regionais. Sem isso a terra firme não passa de ~230 m.
  makeMountains(liquid) {
    const p = this.p, k = p.typeKey;
    const amp = { rochoso: 2300, gelado: 1900, vulcanico: 1700, cristalino: 1600, oceanico: 1500, exuberante: 1200, toxico: 1100, desertico: 950 }[k] ?? 1400;
    const N = makeNoise((p.seed * 7919) ^ 0x2545f491);
    const nA = this.nA.clone(), eA = this.eA.clone(), tA = this.tA.clone();
    const qi = this.globeQ.clone().invert();
    const v = new THREE.Vector3();
    const kReg = PR / 52000, kRid = PR / 7000, kWarp = PR / 20000, kCoast = PR / 2600;
    const dir = (x, y) => {
      const r = Math.hypot(x, y);
      if (r < 1e-6) v.copy(nA);
      else {
        const th = r / PR, sn = Math.sin(th) / r, c = Math.cos(th);
        v.set(c * nA.x + sn * (x * eA.x + y * tA.x), c * nA.y + sn * (x * eA.y + y * tA.y), c * nA.z + sn * (x * eA.z + y * tA.z));
      }
      return v.applyQuaternion(qi);
    };
    let lx = NaN, ly = NaN;
    const at = (x, y) => { if (x !== lx || y !== ly) { dir(x, y); lx = x; ly = y; } return v; };
    const f = (x, y, a) => {
      at(x, y);
      // onde pode haver serra: faixas regionais, e no mundo com mar só longe da costa
      let mask = smooth(clamp((N.fbm(v.x * kReg + 3.1, v.y * kReg - 7.7, v.z * kReg + 1.3, 3) - 0.4) / 0.24, 0, 1));
      if (liquid) mask *= smooth(clamp((a - 0.22) / 0.3, 0, 1));
      if (mask <= 0.002) return 0;
      // as cristas serpenteiam: o domínio é torcido por um ruído largo
      const w = (N.noise3(v.x * kWarp, v.y * kWarp, v.z * kWarp) - 0.5) * 1.6;
      const rr = N.ridged(v.x * kRid + w, v.y * kRid - w, v.z * kRid + w * 0.5, 5);
      return Math.pow(rr, 2.4) * amp * 1.5 * mask;
    };
    // Cratera de história (Globe.feature, direção no referencial do planeta): bacia com borda alta
    const feat = this.feature;
    const cm = feat ? feat.n.clone().applyQuaternion(qi) : null;
    f.floor = 0; // 1 no fundo plano da cratera (sem dunas), 0 fora
    f.crater = (x, y) => {
      f.floor = 0;
      if (!cm) return 0;
      at(x, y);
      const d = Math.acos(clamp(v.x * cm.x + v.y * cm.y + v.z * cm.z, -1, 1)) * PR;
      const t = d / feat.r;
      if (t > 1.8) return 0;
      f.floor = 1 - smooth(clamp((t - 0.5) / 0.45, 0, 1));
      const bowl = t < 1 ? -240 * Math.pow(1 - t * t, 1.2) : 0;
      return bowl + 90 * Math.exp(-(((t - 1) / 0.2) ** 2));
    };
    f.coast = (x, y) => {
      at(x, y);
      return (N.fbm(v.x * kCoast - 5.3, v.y * kCoast + 2.2, v.z * kCoast + 8.1, 4) - 0.5) * 0.2;
    };
    return f;
  },

  // Cor média do mapa do planeta num ponto (linear), para a borda da superfície detalhada se fundir ao globo
  mapColorAt(nPF) {
    const m = Tex.cache.get(this.p.id);
    if (!m) return null;
    if (!this.mapPix) {
      try { this.mapPix = { w: m.map.width, h: m.map.height, d: m.map.getContext('2d').getImageData(0, 0, m.map.width, m.map.height).data }; } catch { return null; }
    }
    const o = this.tmpV.copy(nPF).normalize().applyQuaternion(this.tmpQ.copy(this.globeQ).invert());
    const theta = Math.acos(clamp(o.y, -1, 1));
    let phi = Math.atan2(o.z, -o.x);
    if (phi < 0) phi += TAU;
    const P = this.mapPix, cx = Math.floor((phi / TAU) * P.w), cy = Math.floor((theta / Math.PI) * P.h);
    let r = 0, g = 0, b = 0, n = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const px = (cx + i + P.w) % P.w, py = clamp(cy + j, 0, P.h - 1), k = (py * P.w + px) * 4;
      r += P.d[k]; g += P.d[k + 1]; b += P.d[k + 2]; n++;
    }
    return new THREE.Color(r / n / 255, g / n / 255, b / n / 255).convertSRGBToLinear();
  },

  // Cobertura de nuvens (0..1) sobre um ponto do referencial do planeta — para atravessar nuvens
  cloudAt(Ppf) {
    if (!this.cloudMat) return 0;
    if (!this.cloudPix) return 0.5;
    const o = this.tmpV.copy(Ppf).normalize().applyQuaternion(this.tmpQ.copy(this.globeQ).invert());
    const theta = Math.acos(clamp(o.y, -1, 1));
    let phi = Math.atan2(o.z, -o.x);
    if (phi < 0) phi += TAU;
    const px = Math.floor((phi / TAU) * this.cloudPix.w) % this.cloudPix.w;
    const py = Math.min(this.cloudPix.h - 1, Math.floor((theta / Math.PI) * this.cloudPix.h));
    return this.cloudPix.d[(py * this.cloudPix.w + px) * 4 + 3] / 255;
  },

  // Posiciona tudo no referencial de desenho atual.
  update(camera, time, tile) {
    if (!this.globeMat.uniforms.hasMap.value) {
      const m = Tex.get(this.p.id, () => planetMapJob(this.p));
      if (m) { this.setMap(m); if (m.clouds) this.setCloudMap(m.clouds); }
    }
    const pc = this.planetC.set(this.qx, -PR, this.qy);
    this.dirToDisplay(this.sunPF, this.sunD);
    const qG = this.tmpQ.copy(this.qM).multiply(this.globeQ);
    this.globe.position.copy(pc);
    this.globe.quaternion.copy(qG);
    this.globe.scale.setScalar(PR);
    const gu = this.globeMat.uniforms;
    gu.sunDir.value.copy(this.sunD);
    gu.tileOn.value = tile ? 1 : 0;
    if (tile) { gu.tileC.value.set(tile.x, tile.y); gu.tileHalf.value = tile.half; gu.uQ.value.set(this.qx, this.qy); }
    if (this.clouds) {
      this.cloudQ.setFromAxisAngle(this.tmpV.set(0, 1, 0), time * 0.0009);
      this.clouds.position.copy(pc);
      this.clouds.quaternion.copy(this.qM).multiply(this.globeQ).multiply(this.cloudQ);
      this.clouds.scale.setScalar(PR + GLOBE_CLOUD);
      const cu = this.cloudMat.uniforms;
      cu.sunDir.value.copy(this.sunD);
      cu.time.value = time;
      cu.planetC.value.copy(pc);
    }
    if (this.ring) {
      this.ring.position.copy(pc);
      this.ring.quaternion.copy(this.qM).multiply(this.ringPFQ);
      this.ring.scale.setScalar(PR);
      this.ringMat.uniforms.sunDir.value.copy(this.sunD);
      this.ringMat.uniforms.planetC.value.copy(pc);
    }
    for (const mo of this.moons) {
      const m = mo.m, a = m.angle0 + G.S.time * m.angVel;
      mo.pf.set(Math.cos(a) * m.orbitR, Math.sin(a) * m.orbitR * Math.sin(m.tilt), Math.sin(a) * m.orbitR * Math.cos(m.tilt)).multiplyScalar(mo.k);
      this.toDisplay(mo.pf, mo.mesh.position);
    }
    this.stars.position.copy(camera.position);
    this.stars.quaternion.copy(this.qM);
    this.starMat.uniforms.time.value = time;
  },

  atmoUniforms() {
    const A = this.atmo;
    return {
      // tempestade de sal (Globe.storm 0..1): muito mais poeira no ar, a visão cai para poucas centenas de metros
      planetC: this.planetC, R: PR, Ra: PR + ATMO_H, betaR: A.betaR, betaM: A.betaM * (1 + (this.storm || 0) * 140), mieTint: A.mieTint,
      HR: A.HR, HM: A.HM, mieG: A.mieG, sunDir: this.sunD,
      sunRad: [this.sunRad.r, this.sunRad.g, this.sunRad.b], sunCos: 0.99985, density: A.density,
    };
  },

  dispose() {
    if (!this.group) return;
    this.group.traverse(o => {
      if (o.geometry && o !== this.stars) o.geometry.dispose();
      if (o.material) {
        if (o.material.uniforms) for (const k in o.material.uniforms) { const v = o.material.uniforms[k].value; if (v && v.isTexture) v.dispose(); }
        o.material.dispose();
      }
    });
    this.group.parent?.remove(this.group);
    this.group = null;
  },
};

// Constantes de qualidade injetadas nos shaders de planeta e nuvem
function qualityDefines() {
  const p = Quality.p;
  return { OCT: p.oct, COCT: p.coct, CSHADOW: p.cshadow };
}

// Troca de nível de qualidade em tempo real: recompila os shaders já criados
Quality.onChange(() => {
  const mats = [Globe.globeMat, Globe.cloudMat];
  if (typeof Space3D !== 'undefined' && Space3D.bodies) for (const b of Space3D.bodies) mats.push(b.mat, b.cloudMat);
  for (const m of mats) if (m && m.defines) { m.defines = qualityDefines(); m.needsUpdate = true; }
});
