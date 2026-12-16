'use strict';
// Superfície planetária 3D de nova geração:
// • Terreno expandido com normais analíticas suaves, textura procedural de microdetalhe + bump-map por bioma e sombras reais
// • Oceanos de água, rios de lava e mares ácidos animados por shaders customizados (ondas, Fresnel e reflexo solar)
// • Céu alienígena com planetas-irmãos/luas em fase crescente, anéis equatoriais e auroras polares animadas
// • Flora alienígena rica, colunas geológicas, gêiseres ativos, rebanhos terrestres e arraias voadoras
// • Sondas científicas 3D de missões da Guilda + Ruínas antigas
// • Traje EVA com Propulsor Jetpack e scanner topográfico no radar.

const SURF_SIZE = 1500;     // lado da malha principal de terreno (m)
const SURF_SEG = 192;       // células por lado
const SURF_STEP = SURF_SIZE / SURF_SEG;
const SURF_RECENTER = 75;
const PROP_CELL = 10;
const PROP_RADIUS = 330;
const SAMPLE_COUNT = 4;
const O2_TIME = 240;
const TAKEOFF_TIME = 6.4;
const BOARD_DIST = 12;
const FLY_SPEED = 48;
const FLY_BOOST = 92;
const LAND_ALT = 65;
const LAND_SPEED = 24;
const CEILING = 400;
const ENTRY_ALT = 960;
const ENTRY_END = 235;
const ENTRY_TIME = 5.4;
const SKY_T0 = 115;
const SKY_T1 = 580;
const CLOUD_ALT = 340;
const EXIT_RISE = 740;
const LAND_WHY = {
  liquid: 'Não dá para pousar sobre líquido',
  steep: 'Terreno inclinado demais para pousar',
  ruins: 'Perto demais das estruturas para pousar',
};
const COLLECT_DIST = 3.5;

const SURF_SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SURF_SKY_FRAG = `
uniform vec3 zenith; uniform vec3 horizon; uniform vec3 sunDir; uniform vec3 sunCol;
uniform float sunSize; uniform float haze; uniform float stars; uniform float bh; uniform float time;
uniform vec3 ringN; uniform float ringOn; uniform vec3 ringCol;
varying vec3 vDir;
float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  vec3 col = mix(horizon, zenith, pow(up, 0.48));
  float sd = dot(d, sunDir);
  float disc = smoothstep(1.0 - sunSize * 1.25, 1.0 - sunSize, sd);
  col += sunCol * (pow(max(sd, 0.0), 5.0) * 0.3 * haze + pow(max(sd, 0.0), 80.0) * 0.55);
  // Faixa de brilho crepuscular perto do horizonte solar
  float hGlow = pow(1.0 - clamp(abs(d.y), 0.0, 1.0), 5.0) * pow(max(sd, 0.0), 2.0) * haze * 0.25;
  col += mix(sunCol, vec3(1.0, 0.55, 0.28), 0.4) * hGlow;
  vec3 cell = floor(d * 270.0);
  float s = h3(cell);
  float tw = 0.65 + 0.35 * sin(time * 2.0 + s * 60.0);
  col += vec3(step(0.997, s) * stars * tw * smoothstep(-0.02, 0.2, d.y)) * (1.0 - disc);
  if (bh > 0.5) {
    col = mix(col, vec3(0.0), disc);
    col += sunCol * smoothstep(1.0 - sunSize * 2.3, 1.0 - sunSize * 1.08, sd) * (1.0 - disc) * 1.6;
  } else {
    col = mix(col, sunCol * 1.45 + 0.35, disc);
  }
  if (ringOn > 0.5 && d.y > 0.0) {
    float dn = dot(d, ringN);
    if (dn < -0.0001) {
      float t = -ringN.y / dn;
      float r = length(d * t + vec3(0.0, 1.0, 0.0));
      float band = smoothstep(1.35, 1.42, r) * (1.0 - smoothstep(2.15, 2.25, r)) * (0.55 + 0.45 * sin(r * 44.0));
      band *= 1.0 - 0.85 * step(1.78, r) * step(r, 1.85);
      col = mix(col, ringCol, band * 0.82 * smoothstep(0.0, 0.08, d.y));
    }
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const AURORA_FRAG = `
uniform float time; uniform vec3 colA; uniform vec3 colB; uniform float fade;
varying vec2 vUv;
void main() {
  float wave = sin(vUv.x * 18.8495 + time * 0.45) * 0.5 + sin(vUv.x * 43.982 - time * 0.7) * 0.5;
  float curtains = 0.45 + 0.55 * sin(vUv.x * 81.68 + wave * 3.0 + time * 0.9);
  float vert = smoothstep(0.0, 0.22, vUv.y) * pow(1.0 - vUv.y, 1.7);
  float a = vert * curtains * 0.38 * fade;
  vec3 c = mix(colA, colB, clamp(vUv.y * 1.3 + wave * 0.2, 0.0, 1.0));
  gl_FragColor = vec4(c * a * 1.6, a);
}`;

const LIQUID_VERT = `
uniform float time; uniform float kind; uniform vec2 uQc; uniform float uRc;
varying vec3 vW; varying vec2 vUv; varying vec2 vFl;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vFl = wp.xz;
  { vec2 r2 = wp.xz - uQc; wp.y -= dot(r2, r2) / (2.0 * uRc); }
  if (kind < 0.5) {
    float w1 = sin(wp.x * 0.08 + time * 1.6) * cos(wp.z * 0.07 - time * 1.2) * 0.28;
    float w2 = sin((wp.x + wp.z) * 0.19 - time * 2.3) * 0.11;
    wp.y += w1 + w2;
  } else {
    wp.y += sin(wp.x * 0.06 + time * 0.9) * cos(wp.z * 0.06 + time * 0.7) * 0.14;
  }
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const LIQUID_FRAG = `
uniform float time; uniform float kind; uniform vec3 baseCol; uniform vec3 deepCol;
uniform vec3 sunDir; uniform vec3 sunCol; uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
uniform vec2 liqC; uniform float liqHalf; uniform vec3 skyCol;
uniform sampler2D uDepth; uniform vec2 uDepthC; uniform float uDepthSize;
varying vec3 vW; varying vec2 vFl;
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1,0)), f.x), mix(hash2(i + vec2(0,1)), hash2(i + vec2(1,1)), f.x), f.y);
}
void main() {
  vec3 V = normalize(cameraPosition - vW);
  float distCam = length(cameraPosition - vW);
  vec3 col;
  float alpha = 0.88;

  if (kind < 0.5) {
    // Oceano: ondas que somem com a distância (sem serrilhado visto do alto), corpo escuro,
    // reflexo do céu por Fresnel (Schlick, água) e brilho do sol. Mesma física da água dos anéis.
    float px = max(length(fwidth(vFl)), 1e-3);
    float wk = 1.0 - smoothstep(0.6, 3.0, px);
    vec2 p = vW.xz * 0.22;
    float nx = sin(p.x * 1.7 + time * 2.1) * 0.08 + cos(p.y * 2.3 - time * 1.7) * 0.06 + (noise2(p * 1.8 + time * 0.4) - 0.5) * 0.08;
    float nz = cos(p.y * 1.9 + time * 1.8) * 0.08 + sin(p.x * 2.1 + time * 1.4) * 0.06 + (noise2(p * 1.8 - time * 0.35) - 0.5) * 0.08;
    vec2 q = vW.xz * 0.012;
    float sx = (noise2(q + time * 0.02) - 0.5) * 0.06, sz = (noise2(q.yx - time * 0.017 + 7.0) - 0.5) * 0.06;
    vec3 N = normalize(vec3(nx * wk + sx, 1.0, nz * wk + sz));
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    float diff = max(dot(N, sunDir), 0.0);
    vec3 H = normalize(sunDir + V);
    float rough = mix(0.35, 0.08, wk);
    float spec = pow(max(dot(N, H), 0.0), 2.0 / (rough * rough)) * (1.0 / (rough * rough * 3.14159)) * 0.25;
    col = deepCol * (0.15 + 0.6 * diff) * sunCol;
    // profundidade sob a água (do terreno de perto): raso fica claro e transparente, e quebra espuma na beira
    vec2 duv = (vFl - uDepthC) / uDepthSize + 0.5;
    float depth = 8.0;
    if (duv.x > 0.0 && duv.x < 1.0 && duv.y > 0.0 && duv.y < 1.0) depth = texture2D(uDepth, duv).r * 8.0;
    float shallow = 1.0 - smoothstep(0.0, 4.0, depth);
    col = mix(col, deepCol * 2.2 * sunCol + vec3(0.0, 0.03, 0.025) * sunCol, shallow * 0.55);
    col = mix(col, skyCol, fres);
    col += sunCol * spec * fres * 4.0;
    float fn = noise2(vW.xz * 0.35 + time * 0.3) * 0.6 + noise2(vW.xz * 1.3 - time * 0.5) * 0.4;
    float band = 1.0 - smoothstep(0.0, 1.1, depth);
    float surf = band * smoothstep(0.35, 0.8, fn + 0.35 * sin(depth * 7.0 - time * 2.4));
    surf += (1.0 - smoothstep(0.0, 0.25, depth)) * 0.6;
    col = mix(col, vec3(0.9, 0.92, 0.95) * (sunCol * 0.32 + skyCol * 1.1), clamp(surf, 0.0, 0.9));
    alpha = max(mix(0.5, 0.94, smoothstep(0.0, 2.5, depth)), clamp(surf, 0.0, 0.9));
  } else if (kind < 1.5) {
    // Lava incandescente com crosta escura e veios convectivos
    vec2 p = vW.xz * 0.055 + vec2(time * 0.03, time * 0.018);
    float n1 = noise2(p * 2.2) * 0.6 + noise2(p * 5.4 - time * 0.08) * 0.4;
    float cracks = smoothstep(0.42, 0.72, n1);
    vec3 crust = vec3(0.09, 0.03, 0.02);
    vec3 magma = mix(vec3(1.0, 0.28, 0.04), vec3(1.0, 0.86, 0.32), smoothstep(0.5, 0.88, n1));
    col = mix(crust, magma, cracks);
    alpha = 1.0;
  } else {
    // Mar de ácido sulfúrico com redemoinhos cáusticos
    vec2 p = vW.xz * 0.09;
    float n = noise2(p * 2.0 + time * 0.22) * 0.6 + noise2(p * 4.5 - time * 0.3) * 0.4;
    vec3 N = normalize(vec3((n - 0.5) * 0.2, 1.0, (0.5 - n) * 0.2));
    float spec = pow(max(dot(N, normalize(sunDir + V)), 0.0), 32.0) * 0.55;
    col = mix(vec3(0.28, 0.36, 0.06), vec3(0.82, 0.92, 0.26), smoothstep(0.3, 0.78, n)) + sunCol * spec;
    alpha = 0.92;
  }

  float fogF = smoothstep(fogNear, fogFar, distCam);
  col = mix(col, fogColor, fogF);
  alpha *= 1.0 - smoothstep(0.72, 0.97, max(abs(vFl.x - liqC.x), abs(vFl.y - liqC.y)) / liqHalf + (noise2(vFl / 45.0) - 0.5) * 0.12);
  gl_FragColor = vec4(col, alpha);
}`;

const SKY_BODY_FRAG = `
uniform vec3 sunDir; uniform vec3 baseCol; uniform vec3 bandCol; uniform vec3 skyHaze;
varying vec3 vN; varying vec3 vL;
void main() {
  vec3 n = normalize(vN);
  float diff = smoothstep(-0.08, 0.85, dot(n, sunDir));
  float bands = 0.5 + 0.5 * sin(vL.y * 14.0 + sin(vL.x * 5.0) * 0.6);
  vec3 surf = mix(baseCol, bandCol, bands * 0.55);
  vec3 lit = surf * diff * 1.25;
  // O lado noturno da lua funde-se de modo realista com o céu atmosférico
  float alpha = clamp(diff * 0.92 + 0.06, 0.0, 0.95);
  gl_FragColor = vec4(mix(skyHaze * 0.2, lit, diff), alpha);
}`;

const SURF_WX_VERT = `
uniform vec3 center; uniform vec3 box; uniform vec3 vel; uniform float time; uniform float size; uniform float pxScale;
varying float vA;
void main() {
  vec3 p = position + vel * time;
  p = mod(p - center, box) - box * 0.5 + center;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vA = 1.0 - smoothstep(0.3, 0.5, length((p - center) / box));
  gl_PointSize = clamp(size * pxScale / -mv.z, 1.0, 24.0);
  gl_Position = projectionMatrix * mv;
}`;

const SURF_WX_FRAG = `
uniform vec3 color; varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5);
  gl_FragColor = vec4(color * smoothstep(0.5, 0.0, d) * vA, 1.0);
}`;

// Relevo geológico enriquecido por classe de planeta, em metros.
function terrainSpec(p) {
  const N = makeNoise(p.seed ^ 0x5f3759df);
  const fb = (x, y, s, o) => N.fbm(x * s + 11.3, y * s - 7.1, 0.37, o);
  const rd = (x, y, s, o) => N.ridged(x * s - 3.7, y * s + 5.9, 1.91, o);
  const fine = (x, y) => (N.noise3(x * 0.12, y * 0.12, 4.2) - 0.5) * 1.15;
  let height, liquid = null;
  switch (p.typeKey) {
    case 'oceanico':
      height = (x, y) => {
        const cont = (fb(x, y, 0.0024, 5) - 0.5) * 155 - 3;
        const cliffs = rd(x, y, 0.0085, 3) ** 3 * 22;
        return cont + (cont > 2 ? cliffs : 0) + fine(x, y);
      };
      liquid = { level: 0, kind: 'water' };
      break;
    case 'exuberante':
      height = (x, y) => {
        const base = (fb(x, y, 0.0028, 5) - 0.5) * 115 + 10;
        const hills = rd(x, y, 0.009, 4) ** 2 * 18;
        return base + hills + fine(x, y) * 0.85;
      };
      liquid = { level: 0, kind: 'water' };
      break;
    case 'desertico':
      height = (x, y) => {
        const b = fb(x, y, 0.0023, 4);
        // crista levemente arredondada: a quina perfeita virava escada na malha de 7,8 m
        const sn = Math.sin(x * 0.075 + y * 0.025 + b * 9.5);
        const dunes = (1 - Math.sqrt(sn * sn + 0.05)) / (1 - Math.sqrt(0.05)) * 7.5;
        // Mesetas tabulares esculpidas pelo vento
        const mesaRaw = fb(x + 400, y - 300, 0.004, 3);
        // encosta da meseta larga o bastante para a malha de 7,8 m (estreita, o contorno virava escada)
        const mesa = smooth(clamp((mesaRaw - 0.6) / 0.15, 0, 1)) * 28;
        return (b - 0.5) * 75 + dunes + mesa + fine(x, y) * 0.5;
      };
      break;
    case 'gelado':
      height = (x, y) => (fb(x, y, 0.0028, 4) - 0.5) * 78 + rd(x, y, 0.0085, 4) ** 3 * 56 + fine(x, y);
      break;
    case 'vulcanico':
      height = (x, y) => (fb(x, y, 0.0032, 4) - 0.5) * 96 + rd(x, y, 0.0068, 4) ** 2 * 58 + fine(x, y);
      liquid = { level: -12, kind: 'lava' };
      break;
    case 'toxico':
      height = (x, y) => (fb(x, y, 0.0036, 4) - 0.5) * 68 + rd(x, y, 0.011, 3) ** 2 * 14 + fine(x, y) * 1.4;
      liquid = { level: -6, kind: 'acid' };
      break;
    case 'cristalino':
      height = (x, y) => {
        const t = ((fb(x, y, 0.0028, 4) - 0.5) * 112) / 7.5;
        const f = t - Math.floor(t);
        return (Math.floor(t) + smooth(clamp((f - 0.68) / 0.32, 0, 1))) * 7.5 + fine(x, y) * 0.4;
      };
      break;
    default:
      height = (x, y) => {
        const base = (fb(x, y, 0.0028, 5) - 0.5) * 88 + rd(x, y, 0.011, 4) ** 2 * 24;
        return base + fine(x, y) * 1.3;
      };
  }
  return { N, height, liquid };
}

// Detalhe do chão visto do alto (anéis de terreno): cor natural, variação em várias escalas, rocha nas
// encostas, relevo fino por derivadas e água que reflete o céu. Tudo no pixel, sem custo de geometria.
const GROUND_DETAIL_GLSL = GLSL_NOISE + `
uniform vec3 uSky; uniform vec3 uRock; uniform vec3 uDeep; uniform float uWater;
uniform vec3 uTintA; uniform vec3 uTintB; uniform vec3 uCity; uniform float uDune; uniform float uDuneK; uniform vec3 uCrater;
varying float vWet; varying vec3 vUpV; varying float vHgt;
float gN(vec2 p) { return vnoise(vec3(mod(p, 256.0), 0.5)); }
float gWet = 0.0;
// vWet traz a altura acima do nível do líquido; a linha d'água é decidida por pixel, com ruído na borda
float calcWet() {
  float px = max(length(fwidth(vFlat)), 1e-3);
  float e = (gN(vFlat / 140.0) - 0.5) * 6.0 + (gN(vFlat / 31.0 + 9.0) - 0.5) * 2.0 * (1.0 - smoothstep(4.0, 12.0, px));
  float w = clamp(px * 0.02, 0.4, 3.0);
  gWet = 1.0 - smoothstep(-w, w, vWet + e);
  return gWet;
}
void groundDetail(inout vec3 n, inout vec3 alb) {
  float px = max(length(fwidth(vFlat)), 1e-3);
  float lum = dot(alb, vec3(0.2126, 0.7152, 0.0722));
  // terra de verdade reflete pouco (albedo ~0,1 a 0,25): mais escura, saturação contida
  alb = mix(vec3(lum), alb, 1.2) * 0.62;
  float v = 0.0, a = 0.5, f = 1.0 / 900.0;
  for (int i = 0; i < 6; i++) {
    float fade = 1.0 - smoothstep(0.15, 0.5, f * px);
    v += (gN(vFlat * f + float(i) * 17.0) - 0.5) * a * fade;
    f *= 2.7; a *= 0.62;
  }
  alb *= 1.0 + v * 1.1;
  // manchas de bioma: mata/solo escuro (A) e campo seco ou salina (B), em escalas de km a centenas de metros
  float dry = 1.0 - gWet;
  float mA = smoothstep(0.42, 0.62, gN(vFlat / 5200.0 + 3.0) * 0.7 + gN(vFlat / 900.0 + 11.0) * 0.3);
  float mB = smoothstep(0.5, 0.7, gN(vFlat / 7400.0 - 6.0) * 0.65 + gN(vFlat / 1300.0 + 2.0) * 0.35);
  alb = mix(alb, alb * uTintA, mA * 0.85 * dry);
  alb = mix(alb, uTintB * (0.85 + v), mB * 0.6 * dry * (1.0 - mA * 0.7));
  // chão da cidade: piso de concreto com ruas entre os lotes (72 m) e avenidas largas (360 m)
  if (uCity.z > 0.0) {
    vec2 cp = vFlat - uCity.xy;
    float cr = length(cp);
    float cityK = (1.0 - smoothstep(uCity.z * 0.92, uCity.z * 1.04, cr)) * smoothstep(150.0, 200.0, cr) * dry;
    if (cityK > 0.0) {
      vec2 st = abs(fract((cp + 36.0) / 72.0) - 0.5) * 72.0;
      vec2 av = abs(fract(cp / 360.0 + 0.5) - 0.5) * 360.0;
      float aw = max(px * 0.7, 0.5);
      float street = 1.0 - smoothstep(5.0, 5.0 + aw, min(st.x, st.y));
      float avenue = 1.0 - smoothstep(13.0, 13.0 + aw, min(av.x, av.y));
      float lane = (1.0 - smoothstep(0.25, 0.25 + aw, abs(min(av.x, av.y) - 0.0))) * avenue;
      vec3 conc = vec3(0.085, 0.083, 0.08) * (0.9 + v);
      vec3 asph = vec3(0.035, 0.037, 0.04);
      vec3 urb = mix(conc, asph, max(street, avenue));
      urb = mix(urb, vec3(0.45, 0.4, 0.25), lane * 0.6);
      alb = mix(alb, urb, cityK);
    }
  }
  // Cratera Calada: fundo de crosta de sal rachada, paredes escurecidas, borda clara
  float cFloor = 0.0;
  if (uCrater.z > 0.0) {
    float ct = length(vFlat - uCrater.xy) / uCrater.z;
    if (ct < 1.5) {
      cFloor = 1.0 - smoothstep(0.45, 0.68, ct);
      float wall = smoothstep(0.45, 0.68, ct) * (1.0 - smoothstep(0.92, 1.12, ct));
      float cell = abs(gN(vFlat / 14.0) - gN(vFlat / 14.0 + 31.0));
      float crack = 1.0 - smoothstep(0.02, 0.06 + px * 0.004, cell);
      vec3 salt = vec3(0.4, 0.38, 0.35) * (0.9 + v * 0.6);
      alb = mix(alb, mix(salt, salt * 0.35, crack * 0.8), cFloor * dry);
      alb = mix(alb, alb * vec3(0.5, 0.4, 0.38), wall * 0.75);
    }
  }
  float up = dot(n, normalize(vUpV));
  float rockK = smoothstep(0.88, 0.7, up) * (1.0 - gWet);
  // penhasco: camadas de sedimento pela altura, onduladas, com frestas escuras
  float strata = 0.78 + 0.28 * sin(vHgt * 1.35 + gN(vFlat / 35.0) * 5.0) - 0.22 * smoothstep(0.82, 0.97, gN(vec2(vHgt * 2.1, (vFlat.x + vFlat.y) / 9.0)));
  alb = mix(alb, uRock * (0.85 + v) * strata, rockK);
  // raso fica mais claro (fundo de areia aparecendo), fundo fica escuro
  alb = mix(alb, mix(uDeep, uDeep * 2.2 + vec3(0.0, 0.012, 0.01), smoothstep(-10.0, 0.0, vWet)), gWet * 0.92);
  // relevo fino por derivada de pixel: só onde a onda tem vários pixels (senão vira quadriculado 2x2)
  float hb = 0.0; a = 1.0; f = 1.0 / 60.0;
  for (int i = 0; i < 3; i++) {
    float fade = 1.0 - smoothstep(0.04, 0.14, f * px);
    hb += gN(vFlat * f + 40.0 + float(i) * 7.0) * a / f * fade * 0.06;
    f *= 2.6; a *= 0.5;
  }
  // dunas na malha distante (a malha grossa não desenha a onda de 80 m: o relevo vem só da luz)
  if (uDune * uDuneK > 0.0) {
    float ph = vFlat.x * 0.075 + vFlat.y * 0.025 + gN(vFlat * 0.0023) * 9.5;
    float sn = sin(ph);
    float fd = 1.0 - smoothstep(0.05, 0.18, px / 80.0);
    hb += (1.0 - sqrt(sn * sn + 0.05)) * 7.5 * fd * uDune * uDuneK * dry * (1.0 - cFloor);
  }
  // grão fino (só no ladrilho de perto): pedrisco e ondulações de 8 m a 0,6 m, somem antes de serrilhar
  if (uDuneK < 0.5) {
    float fa = 0.18; float ff = 1.0 / 8.0;
    for (int i = 0; i < 4; i++) {
      float fade = 1.0 - smoothstep(0.05, 0.16, ff * px);
      hb += (gN(vFlat * ff + 70.0 + float(i) * 13.0) - 0.5) * fa * fade;
      ff *= 2.4; fa *= 0.5;
    }
  }
  hb *= (1.0 - gWet * 0.95) * (1.0 + rockK);
  vec2 dH = clamp(vec2(dFdx(hb), dFdy(hb)), vec2(-0.6 * px), vec2(0.6 * px));
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  n = normalize(abs(det) * n - sign(det) * (dH.x * r1 + dH.y * r2));
}
vec3 waterSky(vec3 n) {
  float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(n, normalize(vViewPosition)), 0.0, 1.0), 5.0);
  return uSky * F * gWet * uWater;
}`;

function surfaceColor(p, spec, life) {
  const k = p.typeKey, N = spec.N;
  const pal = makePalette(p.type.palette);
  const lv = spec.liquid ? spec.liquid.level : -999;
  const wetSand = hexToRgb('#8f7d56'), sand = hexToRgb('#d4be84'), grass = hexToRgb('#487d36');
  const jungle = hexToRgb('#1f5e26'), jungle2 = hexToRgb('#449432'), moss = hexToRgb('#5ea868');
  const rock = hexToRgb('#6a655e'), darkRock = hexToRgb('#3e3a36'), snow = [240, 246, 252], mats = [205, 102, 68];
  return (x, y, h, steep) => {
    const n = N.noise3(x * 0.045, y * 0.045, 8.8);
    const strata = 0.5 + 0.5 * Math.sin(h * 0.55 + n * 2.5);
    let c;
    switch (k) {
      case 'oceanico': case 'exuberante': {
        const above = h - lv;
        if (above < 0.7) c = wetSand;
        else if (above < 2.2) c = mixRgb(wetSand, sand, (above - 0.7) / 1.5);
        else c = k === 'exuberante' ? mixRgb(mixRgb(jungle, jungle2, n), moss, strata * 0.25) : mixRgb(grass, sand, n * 0.32);
        if (steep > 0.5) c = mixRgb(c, mixRgb(darkRock, rock, strata), clamp((steep - 0.5) * 1.2, 0, 0.9));
        if (above > 1150 + n * 160) c = mixRgb(c, snow, clamp((above - 1150 - n * 160) / 90, 0, 1));
        break;
      }
      case 'gelado':
        c = pal(0.6 + n * 0.4);
        if (steep > 0.5) c = mixRgb(c, [58, 114, 178], clamp((steep - 0.5) * 2.1, 0, 0.88));
        break;
      case 'vulcanico':
        c = pal(0.22 + n * 0.62);
        if (steep > 0.75) c = mixRgb(c, [24, 18, 16], 0.5);
        if (h - lv < 2.4) c = mixRgb(c, [255, 115, 28], clamp(1 - (h - lv) / 2.4, 0, 1) * 0.9);
        break;
      case 'cristalino': {
        const layer = ((Math.floor((h + 75) / 7.5) % 5) + 5) % 5;
        c = pal(clamp(layer / 5 + n * 0.22, 0, 1));
        if (steep > 0.85) c = mixRgb(c, [225, 210, 255], 0.45);
        break;
      }
      case 'toxico':
        c = pal(0.32 + n * 0.56);
        if (h - lv < 1.8) c = mixRgb(c, [145, 170, 32], 0.55);
        break;
      case 'desertico':
        c = pal(0.34 + n * 0.42 + clamp(h / 120, -0.2, 0.22));
        if (steep > 0.45) c = mixRgb(c, mixRgb(pal(0.15), pal(0.75), strata), clamp((steep - 0.45) * 1.0, 0, 0.7));
        break;
      default:
        c = pal(0.28 + n * 0.56 + clamp(h / 200, -0.15, 0.15));
        if (steep > 0.58) c = mixRgb(c, mixRgb(pal(0.12), pal(0.55), strata * 0.5), 0.65);
    }
    if (life === 'micro' && spec.liquid && h - lv > 0 && h - lv < 1.3) c = mixRgb(c, mats, 0.55);
    return c;
  };
}

function propSpec(p, life) {
  const k = p.typeKey;
  const alive = life === 'flora' || life === 'fauna';
  const lush = k === 'exuberante' || (k === 'oceanico' && (alive || life === 'ruins'));
  return {
    rock: { rochoso: 0.22, desertico: 0.13, oceanico: 0.07, exuberante: 0.05, gelado: 0.1, vulcanico: 0.18, toxico: 0.14, cristalino: 0.06 }[k] ?? 0.1,
    tree: lush ? (k === 'exuberante' ? 0.33 : 0.16) : 0,
    glow: alive && !lush ? 0.12 : lush ? 0.06 : 0,
    crystal: k === 'cristalino' ? 0.18 : k === 'rochoso' || k === 'gelado' ? 0.015 : 0,
    spire: k === 'gelado' ? 0.08 : 0,
    pillar: k === 'desertico' ? 0.04 : k === 'rochoso' ? 0.025 : 0,
    vent: k === 'vulcanico' ? 0.032 : k === 'toxico' ? 0.026 : k === 'gelado' ? 0.018 : 0,
  };
}

const Surface = {
  scene: null,
  view: 'third',
  drag: null,
  job: null,

  bind(canvas) {
    canvas.addEventListener('pointerdown', e => {
      if ((!G.surface && !G.deck) || G.modal) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ponteiro já liberado */ }
    });
    canvas.addEventListener('pointermove', e => {
      const d = this.drag, s = G.surface || G.deck;
      if (!d || d.id !== e.pointerId || !s) return;
      if (s.phase !== 'walk') return;
      s.yawOff += (e.clientX - d.x) * 0.006;
      s.pitch = clamp(s.pitch + (e.clientY - d.y) * 0.004, G.deck ? -1.3 : -0.35, 1.25);
      d.x = e.clientX;
      d.y = e.clientY;
    });
    const end = e => { if (this.drag && this.drag.id === e.pointerId) this.drag = null; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  },

  // ---- Pouso e decolagem ----
  enter(p, arr) {
    const S = G.S;
    const d = describePlanet(p);
    const spec = terrainSpec(p);
    this.spec = spec;
    this.seed = p.seed;
    this.pType = p.typeKey;
    this.groundU = null; // uniformes do chão são por planeta
    this.level = spec.liquid ? spec.liquid.level : -Infinity;
    this.color = surfaceColor(p, spec, d.life);
    this.props = propSpec(p, d.life);
    this.activeVents = [];
    S.samples ||= {};
    const H = spec.height, lv = this.level;
    const dry = (x, y, m = 1.2) => H(x, y) > lv + m;
    const flat = (x, y) => Math.abs(H(x + 6, y) - H(x - 6, y)) + Math.abs(H(x, y + 6) - H(x, y - 6)) < 4.2;
    const rng = makeRng(hash32(p.seed, 4711));

    const sx = 0, sy = 0;
    const shipA = rng.range(0, TAU);
    const s = {
      p, d, phase: 'flight', t: 0, flightT: 0, landed: false, lz: null,
      shipX: sx, shipY: sy, shipA, shipZ: 0, shipSpeed: 30, shipVh: 0, shipBank: 0, thrust: 0, bumpCd: 0,
      x: sx, y: sy, h: 0, vh: 0, vx: 0, vy: 0, a: shipA, onGround: true, jumpHeld: false,
      jet: 100, jetting: false,
      o2: 100, camYaw: shipA, yawOff: 0, pitch: 0.85, walk: 0, stepSin: 0,
      collectI: -1, collectP: 0, podP: 0, hazard: null, warned: new Set(),
      samples: [], ruins: null, missionPod: null, fauna: [], fliers: [],
      skyShips: [], skyTimer: 8 + Math.random() * 15,
      entry: { u: 0, atmo: d.pressure >= 0.12 },
      entryHeat: 0, pitchOv: 0, shake: 0, fovK: 0, cloudWipe: 0, cinema: 1, cinemaCur: 1,
      lastZ: 0, ringT: 1, toZ0: 0, ventTimer: 0,
    };

    this.build(s, rng);
    G.surface = s;
    this.job = this.terrainJob(0, 0);
    for (let r = this.job.next(); ; r = this.job.next()) if (r.done) { this.job = null; this.commitTerrain(r.value); break; }
    this.setupGlobe(s, arr);

    this.setHud(true);
    this.setTouchLabels('flight');
    $('#sf-g').textContent = `${fmtNum(d.g, 2)} g`;
    $('#sf-t').textContent = `${d.temp} °C`;
    G.warpFx = 0;
    Sfx.setEngine(0.6, false);
    UI.toast((typeof Missions !== 'undefined' && Missions.planetMissionFor(p))
      ? `Aproximação de ${p.name}: sinal da Sonda da Guilda captado na superfície!`
      : `Aproximação de ${p.name}. Você está no controle: mire a atmosfera e desça.`, 'info');
  },

  // Monta o globo em escala real, a nave nova e o pipeline físico de luz.
  setupGlobe(s, arr) {
    const T = THREE;
    Globe.build(this.scene, s.p, s.d, arr);
    Flight.arrive(s, arr);
    this.elevNT = arr.nT ? arr.nT.clone().normalize() : null;
    // Tarsa: a Cratera Calada fica 38 km a leste da base do elevador (direção fixa no planeta)
    Globe.feature = null;
    this.fenda = null;
    this.craterH = -200;
    if (s.p.story === 'tarsa' && this.elevNT) {
      const n = this.elevNT, ref = Math.abs(n.y) > 0.9 ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0);
      const e = new T.Vector3().crossVectors(ref, n).normalize(), th = 38000 / PR;
      Globe.feature = { n: n.clone().multiplyScalar(Math.cos(th)).addScaledVector(e, Math.sin(th)).normalize(), r: 1600 };
      Globe.feature.east = e.clone().addScaledVector(Globe.feature.n, -e.dot(Globe.feature.n)).normalize();
      this.fenda = this.buildFenda();
      this.scene.add(this.fenda);
    }
    this.atBase = false;
    this.tether = null;
    this.cityNight = null;
    this.baseClimber = null;
    this.termNight = null;
    this.cat = null;
    this.baseH = undefined;
    this.rideClimber = null;
    this.elevBeacons = [];
    if (this.elevNT) {
      this.tether = ElevatorArt.tether(EXIT_ALT + 20000);
      this.scene.add(this.tether);
      this.elevBeacons.push(this.tether.userData.beaconMat);
      // cabine que leva a nave pelo cabo (a da base fica estacionada no pórtico)
      this.rideClimber = ElevatorArt.climber();
      this.rideClimber.visible = false;
      this.scene.add(this.rideClimber);
      this.elevBeacons.push(this.rideClimber.userData.beaconMat);
    }
    if (arr.elevator && this.elevNT) {
      s.phase = 'elevator';
      s.elevDir = -1;
      s.elevV = 1500;
      s.elevH = s.P.length() - PR;
      Flight.active = false;
      Globe.setAnchor(this.elevNT);
    }
    this.scene.fog = null;
    // o mesmo céu profundo do espaço (a atmosfera o apaga de dia e o deixa aparecer à noite e no alto)
    this.scene.background = Skybox.rt ? Skybox.rt.texture : null;
    if (this.skyDome) this.skyDome.visible = false;
    if (this.skirt) this.skirt.visible = false;
    if (this.skyBodies) for (const c of this.skyBodies.children) c.visible = !!(this.auroraMat && c.material === this.auroraMat);
    if (this.liquid) this.liquid.scale.setScalar(SURF_SIZE / (SURF_SIZE * 2.4));
    if (this.liqMat) { this.liqMat.uniforms.fogNear.value = 1e8; this.liqMat.uniforms.fogFar.value = 1e9; }
    if (this.spk) Post.fxLayer(this.spk);
    if (this.jet) Post.fxLayer(this.jet);
    if (this.jetGlow) Post.fxLayer(this.jetGlow);
    for (const o of [this.plasma, this.plasmaCone]) if (o) o.visible = false;
    const M = Flight.model;
    this.scene.add(M.fx, M.plasmaG, M.plasmaLight);
    Post.linearize(this.scene);
    this.curveScene(this.groundG);
    this.buildRings();
    const flora = Flora.build(this, s.p);
    if (flora) { this.groundG.add(flora); Post.linearize(flora); this.curveScene(flora); }
    this.dayK = 1;
    s.cinema = 0; s.cinemaCur = 0;
    this.camera.far = 6.5e5;
    this.camera.updateProjectionMatrix();
    this.tmpC = new T.Color();
    this.tmpT = new T.Vector3();
    this.tmpP = new T.Vector3();
  },

  // A superfície detalhada acaba de ser presa ao globo (a nave desceu abaixo de LOCK_ALT).
  onLock() {
    const s = G.surface;
    // O relevo passa a seguir os continentes e mares do mapa do planeta em volta do ponto de pouso
    this.baseHeight ||= this.spec.height;
    this.spec.height = Globe.makeMacro(this.baseHeight, this.spec.liquid);
    if (this.atBase) {
      const H0 = this.spec.height, lv = this.level;
      const hb = (this.baseH = Math.max(H0(0, 0), (isFinite(lv) ? lv : -1e9) + 8, -400));
      this.spec.height = (x, y) => {
        const d = Math.hypot(x, y);
        const h = H0(x, y);
        return d > 3200 ? h : lerp(hb, h, smooth(clamp((d - 450) / 2750, 0, 1)));
      };
    }
    this.placeContent(s);
    if (Globe.feature) {
      const [cx, cy] = Globe.proj(Globe.feature.n);
      this.craterH = this.spec.height(cx, cy);
      this.ensureGroundU().uCrater.value.set(cx, cy, Globe.feature.r);
    }
    if (this.atBase && s.p.story === 'tarsa') Story.once('arrive_base', { planet: 'tarsa' });
    this.job = null;
    this.hs = null;
    this.gcx = this.gcy = 1e9;
    this.terrain.visible = false;
    this.tileReady = false;
    for (const L of this.rings || []) { L.job = null; L.ready = false; L.mesh.visible = false; }
    this.pumpTerrain(30);
  },

  setGround(on) {
    this.groundOn = on;
    if (this.groundG) this.groundG.visible = on;
  },

  // Saída para o espaço: a nave cruzou EXIT_ALT subindo.
  exitToSpace() {
    const s = G.surface;
    if (!s || s.exiting) return;
    s.exiting = true;
    const p = s.p, P = s.P, V = s.V;
    if (Space3D.ready) {
      const P0 = P.clone(), V0 = V.clone(), Q0 = s.Q.clone();
      Fade.request(() => {
        this.leave();
        G.veil = 0;
        Space3D.resumeFromSurface(p, P0, V0, Q0, !!s.elevUp);
        UI.toast(`Órbita alta alcançada. ${p.name} fica para trás.`, 'info');
        writeSave();
      });
      return;
    }
    Fade.request(() => {
      const sh = G.S.ship;
      let dx = P.x, dy = P.z;
      const l = Math.hypot(dx, dy) || 1;
      dx /= l; dy /= l;
      sh.x = p.x + dx * (p.r + 70);
      sh.y = p.y + dy * (p.r + 70);
      const vx = V.x, vy = V.z, vl = Math.hypot(vx, vy) || 1;
      sh.a = Math.atan2(vy, vx);
      sh.vx = dx * 60 + (vx / vl) * 40;
      sh.vy = dy * 60 + (vy / vl) * 40;
      G.cam.x = sh.x;
      G.cam.y = sh.y;
      this.leave();
      G.veil = 0;
      G.transit = { kind: 'out', p, t: 0, z0: G.cam.targetZoom, cam: { D: 90, pitch: 0.2, yaw: sh.a, k: 1 } };
      UI.toast(`Órbita alta alcançada. ${p.name} fica para trás.`, 'info');
      writeSave();
    });
  },

  // Monta a região de pouso em volta do ponto sob a nave (chamado quando a superfície se prende ao globo).
  placeContent(s) {
    const T = THREE, S = G.S, p = s.p, d = s.d;
    if (this.contentG) {
      this.contentG.traverse(o => { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o.material && !o.isSprite) o.material.dispose?.(); });
      this.contentG.parent?.remove(this.contentG);
    }
    s.samples = []; s.ruins = null; s.missionPod = null; s.fauna = []; s.fliers = [];
    this.craterClues = null;
    this.fixedColliders = [{ x: 1e9, y: 1e9, r: 0 }];
    const H = this.spec.height, lv = this.level;
    const dry = (x, y, m = 1.2) => H(x, y) > lv + m;
    const flat = (x, y) => Math.abs(H(x + 6, y) - H(x - 6, y)) + Math.abs(H(x, y + 6) - H(x, y - 6)) < 4.2;
    const rng = makeRng(hash32(p.seed, 4711));
    let sx = 0, sy = 0;
    search: for (let r = 0; r <= 7000; r += r < 900 ? 24 : 90) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * TAU;
        const x = Math.cos(a) * r, y = Math.sin(a) * r;
        if (dry(x, y, 2) && flat(x, y)) { sx = x; sy = y; break search; }
        if (r === 0) break;
      }
    }
    const dryNear = (cx, cy, a, r0, m = 0.9) => {
      let r = r0;
      for (let k = 0; k < 16; k++) {
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
        if (dry(x, y, m)) return [x, y];
        r = k % 2 ? r * 0.78 : r * 1.22 + 12;
      }
      return [cx + Math.cos(a) * 20, cy + Math.sin(a) * 20];
    };

    s.lz = { x: sx, y: sy };
    const saved = S.samples[p.id] || [];
    const base = SURFACE_SAMPLES[p.typeKey];
    const bio = BIO_SAMPLES[d.life];
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const [x, y] = dryNear(sx, sy, (i / SAMPLE_COUNT) * TAU + rng.range(-0.45, 0.45), rng.range(55, 215));
      const isBio = i === 1 && bio;
      s.samples.push({ x, y, kind: isBio ? 'bio' : 'geo', label: isBio ? bio : base.label, got: !!saved[i] });
    }
    if (d.life === 'ruins') {
      const [x, y] = dryNear(sx, sy, rng.range(0, TAU), rng.range(125, 185), 2);
      s.ruins = { x, y, lore: p.seed % RUIN_LORE.length };
      s.samples.push({ x: x + 9, y, kind: 'relic', label: 'Relíquia dos construtores', got: !!saved[SAMPLE_COUNT] });
    }

    // Sonda Científica de Missão (Expedição Planetária ativa neste planeta!)
    const activeMis = typeof Missions !== 'undefined' ? Missions.planetMissionFor(p) : null;
    if (activeMis) {
      const [px, py] = dryNear(sx, sy, rng.range(0, TAU), rng.range(95, 150), 1.6);
      s.missionPod = { x: px, y: py, missionId: activeMis.id, title: activeMis.title, done: false };
    }

    // Fauna terrestre
    if (d.life === 'fauna') {
      const [hx, hy] = dryNear(sx, sy, rng.range(0, TAU), rng.range(60, 110), 1.5);
      const hue = rng.range(0, 360);
      for (let i = 0; i < 8; i++) {
        const a = rng.range(0, TAU), r = rng.range(0, 28);
        s.fauna.push({
          x: hx + Math.cos(a) * r, y: hy + Math.sin(a) * r, a: rng.range(0, TAU), hx, hy,
          tx: hx, ty: hy, wait: rng.range(0, 4), phase: rng.range(0, TAU), size: rng.range(0.85, 1.6),
          speed: rng.range(1.7, 3.2), color: hueShift([120, 195, 165], hue + rng.range(-25, 25)),
        });
      }
    }
    // Arraias celestes voadoras em mundos com fauna ou atmosfera viva
    if (d.life === 'fauna' || p.typeKey === 'exuberante' || (p.typeKey === 'oceanico' && d.life !== 'none')) {
      const hue = rng.range(0, 360);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + rng.range(-0.3, 0.3);
        s.fliers.push({
          cx: sx + rng.range(-90, 90), cy: sy + rng.range(-90, 90),
          r: rng.range(55, 130), alt: rng.range(26, 58),
          ang: a, angV: (rng.chance(0.5) ? 1 : -1) * rng.range(0.11, 0.22),
          phase: rng.range(0, TAU), size: rng.range(1.4, 2.6),
          color: hueShift([95, 215, 235], hue + rng.range(-30, 30)),
        });
      }
    }

    const before = new Set(this.scene.children);
    if (this.atBase) this.buildBase(s);
    this.buildSamples(s);
    if (s.missionPod) this.buildMissionPod(s);
    if (s.ruins) this.buildRuins(s);
    if (s.fauna.length) this.buildFauna(s);
    if (s.fliers.length) this.buildFliers(s);
    this.contentG = new T.Group();
    for (const o of this.scene.children.filter(o => !before.has(o))) this.contentG.add(o);
    this.groundG.add(this.contentG);
    Post.linearize(this.contentG);
    this.curveScene(this.contentG);
  },


  // ---- Curvatura do planeta em tudo o que está no chão (queda d²/2R em relação ao ponto sob a nave) ----
  curveScene(root) {
    const U = this.curveU;
    root.traverse(o => {
      if (!o.isMesh || o.isSprite) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m || m.isShaderMaterial || m.userData.curved || m.userData.ring) continue;
        m.userData.curved = true;
        const prev = m.onBeforeCompile;
        m.onBeforeCompile = (sh, r) => {
          if (prev) prev.call(m, sh, r);
          if (!sh.vertexShader.includes('#include <project_vertex>')) return;
          sh.uniforms.uQc = U.uQc; sh.uniforms.uRc = U.uRc;
          sh.vertexShader = 'uniform vec2 uQc; uniform float uRc;\n' + sh.vertexShader.replace('#include <project_vertex>', `
            vec4 mvPosition = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              mvPosition = instanceMatrix * mvPosition;
            #endif
            mvPosition = modelMatrix * mvPosition;
            { vec2 cvR2 = mvPosition.xz - uQc; mvPosition.y -= dot(cvR2, cvR2) / (2.0 * uRc); }
            mvPosition = viewMatrix * mvPosition;
            gl_Position = projectionMatrix * mvPosition;`);
        };
        const prevKey = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
        m.customProgramCacheKey = () => prevKey() + '|curve';
        m.needsUpdate = true;
      }
    });
  },

  // Uniformes do detalhe de chão, compartilhados pelo ladrilho de perto e pelos anéis
  ensureGroundU() {
    if (this.groundU) return this.groundU;
    const T = THREE, liq = this.spec.liquid;
    const lin = c => new T.Color(c[0] / 255, c[1] / 255, c[2] / 255).convertSRGBToLinear();
    const rk = this.color(0, 0, 60, 1.2);
    const deep = !liq ? [8, 26, 44] : liq.kind === 'lava' ? [235, 96, 28] : liq.kind === 'acid' ? [92, 112, 30] : [6, 24, 42];
    this.deepSRGB = deep;
    const k = this.pType;
    const TA = { oceanico: [0.45, 0.62, 0.4], exuberante: [0.42, 0.58, 0.38], desertico: [0.72, 0.56, 0.44], rochoso: [0.6, 0.6, 0.63],
      gelado: [0.8, 0.9, 1.0], vulcanico: [0.36, 0.3, 0.3], toxico: [0.62, 0.7, 0.42], cristalino: [0.82, 0.72, 1.0] }[k] || [0.6, 0.6, 0.6];
    const TB = { oceanico: [128, 118, 72], exuberante: [96, 112, 52], desertico: [214, 205, 190], rochoso: [150, 140, 125],
      gelado: [235, 240, 248], vulcanico: [90, 70, 60], toxico: [170, 170, 80], cristalino: [210, 200, 240] }[k] || [150, 140, 125];
    return (this.groundU = {
      uSky: { value: new T.Color(0.2, 0.3, 0.5) }, uRock: { value: lin(rk) }, uDeep: { value: lin(deep) },
      uWater: { value: liq && liq.kind === 'water' ? 1 : 0.15 },
      uTintA: { value: new T.Vector3(...TA) }, uTintB: { value: lin(TB) },
      uCity: { value: new T.Vector3(0, 0, 0) },
      uCrater: { value: new T.Vector3(0, 0, 0) },
      uDune: { value: k === 'desertico' ? 1 : 0 },
    });
  },

  // ---- Anéis de terreno em resolução decrescente até o horizonte (curvatura exata da esfera) ----
  buildRings() {
    const T = THREE;
    this.rings = [];
    this.ensureGroundU();
    const defs = [[6000, 96], [24000, 96], [96000, 96]];
    defs.forEach(([size, n], li) => {
      const N1 = n + 1, step = size / n;
      const pos = new Float32Array(N1 * N1 * 3), nor = new Float32Array(N1 * N1 * 3), col = new Float32Array(N1 * N1 * 3);
      for (let j = 0; j < N1; j++) for (let i = 0; i < N1; i++) {
        const o = (j * N1 + i) * 3;
        pos[o] = (i - n / 2) * step; pos[o + 2] = (j - n / 2) * step; nor[o + 1] = 1;
      }
      const idx = new Uint32Array(n * n * 6);
      let q = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const a = j * N1 + i, b = a + 1, c = a + N1, d = c + 1;
        idx[q++] = a; idx[q++] = c; idx[q++] = d; idx[q++] = a; idx[q++] = d; idx[q++] = b;
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
      g.setAttribute('normal', new T.BufferAttribute(nor, 3).setUsage(T.DynamicDrawUsage));
      g.setAttribute('color', new T.BufferAttribute(col, 3).setUsage(T.DynamicDrawUsage));
      g.setAttribute('aWet', new T.BufferAttribute(new Float32Array(N1 * N1), 1).setUsage(T.DynamicDrawUsage));
      g.setAttribute('aSun', new T.BufferAttribute(new Float32Array(N1 * N1).fill(1), 1).setUsage(T.DynamicDrawUsage));
      g.setIndex(new T.BufferAttribute(idx, 1));
      const U = {
        uQ: this.curveU.uQc, uC: { value: new T.Vector2() }, uHalf: { value: size / 2 }, uR: { value: PR },
        uOuter: { value: li === defs.length - 1 ? 1 : 0 }, uIn: { value: new T.Vector2() }, uInHalf: { value: 0 },
        uDrop: { value: step * 0.18 }, uDuneK: { value: 1 },
      };
      const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
      mat.userData.ring = true;
      mat.extensions = { derivatives: true };
      Object.assign(U, this.groundU);
      mat.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, U);
        sh.vertexShader = 'uniform vec2 uQ; uniform vec2 uC; uniform float uHalf; uniform float uR; uniform float uOuter; varying vec2 vFlat; attribute float aWet; varying float vWet; varying vec3 vUpV; attribute float aSun; varying float vSun; uniform vec2 uIn; uniform float uInHalf; uniform float uDrop; varying float vHgt;\n' + sh.vertexShader
          .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
            vec2 cvRel = (position.xz + uC) - uQ;
            float cvD = length(cvRel);
            float cvTh = cvD / uR;
            vec2 cvDir = cvD > 1e-3 ? cvRel / cvD : vec2(0.0);
            float cvS = sin(cvTh), cvCo = cos(cvTh);
            vUpV = normalize(normalMatrix * vec3(cvDir.x * cvS, cvCo, cvDir.y * cvS));
            objectNormal = normalize(objectNormal + vec3(cvDir.x * cvS, cvCo - 1.0, cvDir.y * cvS) * objectNormal.y);`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            vWet = aWet; vSun = aSun; vHgt = transformed.y;
            vFlat = position.xz + uC;
            float cvT = max(abs(position.x), abs(position.z)) / uHalf;
            float cvH = mix(transformed.y, 0.0, uOuter * smoothstep(0.86, 1.0, cvT));
            // embaixo da malha mais fina (que se desfaz por cima), o anel afunda um pouco: sem briga de profundidade
            if (uInHalf > 0.0) {
              float inE = max(abs(vFlat.x - uIn.x), abs(vFlat.y - uIn.y)) / (uInHalf / 0.72);
              cvH -= uDrop * (1.0 - smoothstep(1.0, 1.08, inE));
            }
            float cvRR = uR + cvH;
            transformed.xz = (uQ - uC) + cvDir * cvRR * cvS;
            transformed.y = cvRR * cvCo - uR;`);
        sh.fragmentShader = 'uniform vec2 uIn; uniform float uInHalf; varying vec2 vFlat; varying float vSun; uniform vec2 uC; uniform float uHalf; uniform float uOuter;\n' + sh.fragmentShader
          .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directDiffuse *= vSun; reflectedLight.directSpecular *= vSun;')
          .replace('#include <common>', '#include <common>\n' + GROUND_DETAIL_GLSL)
          .replace('void main() {', `void main() {
  if (uInHalf > 0.0 && max(abs(vFlat.x - uIn.x), abs(vFlat.y - uIn.y)) < uInHalf) discard;
  // a borda de cada anel se desfaz em manchas sobre o anel de fora: sem divisa reta entre resoluções
  if (uOuter < 0.5) {
    float re = max(abs(vFlat.x - uC.x), abs(vFlat.y - uC.y)) / uHalf;
    float rf = smoothstep(0.74, 0.97, re);
    if (rf > 0.0 && rf > gN(vFlat / (uHalf * 0.06)) * 0.65 + gN(vFlat / (uHalf * 0.016) + 5.0) * 0.35) discard;
  }`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.07, calcWet() * uWater);')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  groundDetail(normal, diffuseColor.rgb);')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += waterSky(normal);');
      };
      mat.customProgramCacheKey = () => 'ring14';
      const mesh = new T.Mesh(g, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.groundG.add(mesh);
      Post.linearize(mesh);
      this.rings.push({ size, n, step, mesh, U, job: null, ready: false, cx: 1e9, cy: 1e9 });
    });
  },

  *ringJob(L, cx, cy) {
    const n = L.n, N1 = n + 1, st = L.step, H = this.spec.height, lv = this.level, liq = this.spec.liquid;
    const smp = Globe.sampler;
    const hs = new Float32Array(N1 * N1), col = new Float32Array(N1 * N1 * 3), nor = new Float32Array(N1 * N1 * 3);
    const wetA = new Float32Array(N1 * N1);
    const fx0 = Globe.qx, fy0 = Globe.qy;
    const x0 = cx - L.size / 2, y0 = cy - L.size / 2;
    for (let j = 0; j < N1; j++) {
      for (let i = 0; i < N1; i++) hs[j * N1 + i] = H(x0 + i * st, y0 + j * st);
      if (j % 6 === 5) yield;
    }
    for (let j = 0; j < N1; j++) {
      for (let i = 0; i < N1; i++) {
        const k = j * N1 + i;
        const hL = hs[i > 0 ? k - 1 : k], hR = hs[i < n ? k + 1 : k], hD = hs[j > 0 ? k - N1 : k], hU = hs[j < n ? k + N1 : k];
        const dhx = hR - hL, dhy = hU - hD, span = 2 * st;
        const nl = Math.hypot(dhx, span, dhy);
        const wx = x0 + i * st, wy = y0 + j * st;
        const wet = liq && hs[k] < lv;
        let c;
        if (wet) {
          c = this.color(wx, wy, lv + 0.3, 0);
          nor[k * 3] = 0; nor[k * 3 + 1] = 1; nor[k * 3 + 2] = 0;
        } else {
          c = this.color(wx, wy, hs[k], Math.hypot(dhx, dhy) / span);
          nor[k * 3] = -dhx / nl; nor[k * 3 + 1] = span / nl; nor[k * 3 + 2] = -dhy / nl;
        }
        wetA[k] = liq ? clamp(hs[k] - lv, -60, 60) : 60;
        if (smp) {
          // a mistura com a cor do mapa depende só da distância (não da borda de cada anel): sem divisa reta entre anéis
          const e = smooth(clamp((Math.max(Math.abs(wx - fx0), Math.abs(wy - fy0)) - 20000) / 28000, 0, 1));
          const t = wet ? 0.12 + 0.6 * e : 0.28 + 0.72 * e;
          c = mixRgb(c, [smp(wx, wy, 0), smp(wx, wy, 1), smp(wx, wy, 2)], t);
        }
        const dk = 0.78; // mesmo escurecimento médio da textura de microdetalhe do ladrilho
        col[k * 3] = (c[0] / 255) * dk; col[k * 3 + 1] = (c[1] / 255) * dk; col[k * 3 + 2] = (c[2] / 255) * dk;
        if (wet) hs[k] = lv;
      }
      if (j % 8 === 7) yield;
    }
    // Sombra dos morros: de cada vértice, anda na direção do sol pela grade de alturas e vê se algo tapa
    const sunA = new Float32Array(N1 * N1).fill(1);
    const sd = Globe.sunD;
    const sh = Math.hypot(sd.x, sd.z);
    if (sd.y > 0.0 && sh > 1e-3 && sd.y / sh < 1.2) {
      const ux = sd.x / sh, uy = sd.z / sh, tanE = sd.y / sh;
      const hAt = (fx, fy) => {
        const i0 = Math.floor(fx), j0 = Math.floor(fy);
        if (i0 < 0 || j0 < 0 || i0 >= n || j0 >= n) return -1e9;
        const tx = fx - i0, ty = fy - j0, k0 = j0 * N1 + i0;
        return (hs[k0] * (1 - tx) + hs[k0 + 1] * tx) * (1 - ty) + (hs[k0 + N1] * (1 - tx) + hs[k0 + N1 + 1] * tx) * ty;
      };
      for (let j = 0; j < N1; j++) {
        for (let i = 0; i < N1; i++) {
          const k = j * N1 + i, h0 = hs[k];
          let vis = 1, d = 1;
          for (let q = 0; q < 22 && vis > 0; q++) {
            const hk = hAt(i + ux * d, j + uy * d);
            if (hk < -1e8) break;
            const clear = h0 + d * st * tanE - hk;
            vis = Math.min(vis, clamp(clear / (d * st * 0.035) + 0.5, 0, 1));
            d *= 1.22; d += 0.3;
          }
          sunA[k] = vis;
        }
        if (j % 12 === 11) yield;
      }
    }
    return { cx, cy, hs, col, nor, wetA, sunA };
  },

  commitRing(L, { cx, cy, hs, col, nor, wetA, sunA }) {
    const g = L.mesh.geometry, pos = g.attributes.position;
    g.attributes.aSun.array.set(sunA); g.attributes.aSun.needsUpdate = true;
    g.attributes.aWet.array.set(wetA); g.attributes.aWet.needsUpdate = true;
    for (let k = 0; k < hs.length; k++) pos.array[k * 3 + 1] = hs[k];
    pos.needsUpdate = true;
    g.attributes.color.array.set(col); g.attributes.color.needsUpdate = true;
    g.attributes.normal.array.set(nor); g.attributes.normal.needsUpdate = true;
    L.mesh.position.set(cx, 0, cy);
    L.U.uC.value.set(cx, cy);
    L.cx = cx; L.cy = cy;
    L.ready = true;
    L.mesh.visible = true;
  },

  pumpRings(budgetMs = 3) {
    if (!this.rings) return;
    const t0 = performance.now();
    const fx = Globe.qx, fy = Globe.qy;
    for (const L of this.rings) {
      if (!L.job) {
        const snap = L.step * 4;
        if (L.ready && Math.max(Math.abs(fx - L.cx), Math.abs(fy - L.cy)) < L.step * 8) continue;
        L.job = this.ringJob(L, Math.round(fx / snap) * snap, Math.round(fy / snap) * snap);
      }
      while (performance.now() - t0 < budgetMs) {
        const r = L.job.next();
        if (r.done) { L.job = null; this.commitRing(L, r.value); break; }
      }
      if (performance.now() - t0 >= budgetMs) return;
    }
  },


  // ---- Civilizações: base do elevador, cidade e catapulta ----
  buildBase(s) {
    const T = THREE, hb = this.baseH, H = this.spec.height, lv = this.level, p = s.p;
    s.lz = { x: 0, y: 60 };
    const g = new T.Group();
    const conc = new T.MeshStandardMaterial({ color: 0x9aa3b4, roughness: 0.8, metalness: 0.2 });
    const dark = new T.MeshStandardMaterial({ color: 0x2a3142, roughness: 0.6, metalness: 0.5 });
    const glow = new T.MeshStandardMaterial({ color: 0x6fe3ff, emissive: 0x6fe3ff, emissiveIntensity: 1.2 });
    // base do elevador: laje hexagonal, torre de ancoragem, pórtico, terminais e cabine (js/elevator.js)
    const EB = ElevatorArt.base(hb, p, this.ensureGroundU());
    g.add(EB.group);
    this.baseClimber = EB.climber;
    this.termNight = EB.night;
    this.elevBeacons = (this.elevBeacons || []).concat(EB.beaconMats);
    for (const c of EB.colliders) { this.colliders?.push(c); this.fixedColliders.push(c); }

    // Cidade: quadras com avenidas, prédios de vários tipos, vidro de dia e janelas acesas à noite
    const CT = ElevatorArt.city(hb, p, H, lv, {
      groundU: this.ensureGroundU(),
      skip: (bx, by) => p.civ >= 3 && bx > 0 && Math.abs(by) < 160, // corredor da catapulta
    });
    g.add(CT.group);
    this.cityNight = CT.mat.userData.uNight;
    this.ensureGroundU().uCity.value.set(0, 0, CT.radius);

    // Catapulta eletromagnética (nível 3): trilho de 20 km subindo até 9 km de altitude
    this.cat = null;
    if (p.civ >= 3) {
      const L0 = 200, Lh = 20000, topH = 9000;
      const ang = Math.atan2(topH - hb, Lh);
      const L = Math.hypot(Lh, topH - hb);
      const rail = new T.Mesh(new T.BoxGeometry(1, 1, 1), dark);
      rail.scale.set(L, 6, 18);
      rail.position.set(L0 + Lh / 2, hb + (topH - hb) / 2, 0);
      rail.rotation.z = ang;
      g.add(rail);
      for (const zz of [-8, 8]) {
        const strip = new T.Mesh(new T.BoxGeometry(1, 1, 1), glow);
        strip.scale.set(L, 1, 1.2);
        strip.position.set(L0 + Lh / 2, hb + (topH - hb) / 2 + 3.6, zz);
        strip.rotation.z = ang;
        g.add(strip);
      }
      for (let u = 1000; u < Lh; u += 1250) {
        const xh = L0 + u, top = hb + (u / Lh) * (topH - hb), gh = H(xh, 0);
        const py = new T.Mesh(new T.CylinderGeometry(8, 14, 1, 8), conc);
        py.scale.y = Math.max(1, top - gh);
        py.position.set(xh, gh + (top - gh) / 2, 0);
        g.add(py);
      }
      this.cat = { L0, Lh, topH, ang, L };
    }
    this.scene.add(g);
  },

  baseDialog() {
    const s = G.surface, p = s.p;
    const buttons = [{ label: 'Subir pelo elevador', primary: true, action: () => this.boardElevator() }];
    // Tarsa: Ilva espera na laje e a Casa Dorn tem salão na base
    if (p.story === 'tarsa') {
      buttons.push({ label: 'Falar com Ilva Brannam', action: () => setTimeout(() => Story.talkTo('Ilva Brannam'), 60) });
      buttons.push({ label: 'Salão da Casa Dorn', action: () => setTimeout(() => Story.talkTo('Casimir Dorn'), 60) });
    }
    if (p.civ >= 3 && this.cat) buttons.push({ label: 'Lançar pela catapulta', action: () => this.startCatapult() });
    buttons.push({ label: 'Decolar com a nave', action: () => this.board() });
    buttons.push({ label: 'Ficar em solo' });
    UI.dialog({
      kicker: p.civName, title: `Base do elevador · ${p.name}`,
      body: `<p>A cabine sobe ${fmtInt(ANCHOR_ALT / 1000)} km pelo cabo até o terminal orbital, sem gastar combustível. A Guilda acopla a Andorinha à cabine para você.</p>` +
        (p.civ >= 3 ? '<p>A catapulta eletromagnética acelera a nave a 3 km/s num trilho de 20 km e a solta a 9 km de altitude, já a caminho do espaço. O impulso deixa o próximo salto entre estrelas pela metade do preço.</p>' : ''),
      buttons,
    });
  },

  boardElevator() {
    const s = G.surface;
    s.phase = 'elevator';
    s.elevDir = 1;
    s.elevV = 0;
    s.elevH = (this.baseH ?? 0) + 0.5;
    s.o2 = 100;
    Sfx.setJetpack(false);
    Sfx.dock();
  },

  updateElevator(dt) {
    const s = G.surface, nT = this.elevNT, c = Flight.readInput(dt);
    const gnd = this.atBase && Globe.locked ? this.baseH ?? 0 : 0;
    const vt = clamp((s.elevH - gnd) * 0.1 + 20, 20, 3500) * (c.thrust ? 3 : 1);
    s.elevV += (vt - s.elevV) * (1 - Math.exp(-dt * 1.5));
    s.elevH += s.elevDir * s.elevV * dt;
    if (!Globe.locked && s.elevH < LOCK_ALT) {
      Globe.setAnchor(nT);
      Globe.locked = true;
      this.atBase = true;
      this.onLock();
    }
    // a nave vai pendurada no braço da cabine, 20 m ao lado do cabo (o cabo pode não estar na âncora)
    const [ex, ey] = Globe.proj(nT);
    s.shipX = ex; s.shipY = ey - 20; s.shipA = 0;
    s.shipZ = s.elevH;
    s.shipSpeed = 0; s.shipVh = 0; s.shipBank = 0; s.pitchOv = 0;
    // estado para a volta ao espaço
    s.P.copy(nT).multiplyScalar(PR + s.elevH + FL.CLEAR);
    s.V.copy(nT).multiplyScalar(s.elevDir * s.elevV);
    Flight.orient(s.Q, new THREE.Vector3(0, 1, 0).cross(nT).normalize(), nT);
    s.agl = s.elevH - gnd;
    s.camYaw += angleDiff(s.camYaw, 0.6) * (1 - Math.exp(-dt));
    R3.camYaw = s.camYaw;
    s.pitch = lerp(s.pitch, 0.25, 1 - Math.exp(-dt));
    Sfx.setEngine(0.2);
    Sfx.setWind(clamp(Flight.density(s.elevH) * s.elevV / 600, 0, 0.6));
    if (s.elevDir < 0 && s.elevH <= gnd + 0.3) {
      s.shipZ = gnd;
      s.phase = 'descent';
      s.shipZ = gnd + 0.5;
      UI.toast(`Chegada à base da ${s.p.civName}.`, 'ok');
    } else if (s.elevDir > 0 && s.elevH > EXIT_ALT) {
      s.elevUp = true;
      this.exitToSpace();
    }
  },

  startCatapult() {
    const s = G.surface;
    s.phase = 'catapult';
    s.catU = 0;
    s.catV = 0;
    s.o2 = 100;
    Sfx.setJetpack(false);
    Sfx.warp();
    UI.toast('Catapulta carregada. Segure firme: 23 G por alguns segundos!', 'info');
  },

  updateCatapult(dt) {
    const s = G.surface, C = this.cat;
    s.catV = Math.min(3000, s.catV + 225 * dt);
    s.catU += s.catV * dt;
    const hb = this.baseH ?? 0;
    const u = Math.min(s.catU, C.L);
    s.shipX = C.L0 + Math.cos(C.ang) * u;
    s.shipY = 0;
    s.shipZ = hb + 7 + Math.sin(C.ang) * u;
    s.shipA = 0;
    s.pitchOv = C.ang;
    s.shipBank = 0;
    s.shake = 2 + (s.catV / 3000) * 4;
    s.camYaw += angleDiff(s.camYaw, 0) * (1 - Math.exp(-dt * 3));
    R3.camYaw = s.camYaw;
    s.pitch = lerp(s.pitch, 0.18, 1 - Math.exp(-dt * 2));
    Sfx.setEngine(0.6 + s.catV / 6000, true);
    if (s.catU >= C.L) {
      // Solta a nave: daqui em diante é voo livre
      Globe.frameAt(s.shipX, s.shipY);
      const n = Globe.unproj(s.shipX, s.shipY, new THREE.Vector3());
      Flight.initState(s);
      s.P.copy(n).multiplyScalar(PR + s.shipZ + FL.CLEAR);
      const dD = new THREE.Vector3(Math.cos(C.ang), Math.sin(C.ang), 0);
      const dPF = Globe.dirToPF(dD, new THREE.Vector3()).normalize();
      s.V.copy(dPF).multiplyScalar(s.catV);
      Flight.orient(s.Q, dPF, n);
      s.catT = 0;
      s.phase = 'flight';
      s.pitchOv = 0;
      Flight.active = true;
      G.S.catBoost = true;
      UI.toast('Lançada! O escudo da catapulta protege o casco do atrito. Próximo salto pela metade do deutério.', 'ok');
    }
  },

  shipAgl() {
    const s = G.surface;
    return s.shipZ - Math.max(this.groundAt(s.shipX, s.shipY), this.spec.liquid ? this.level : -Infinity);
  },

  landSpot(x, y) {
    if (this.spec.liquid && this.groundAt(x, y) < this.level + 1) return 'liquid';
    const H = this.spec.height;
    if (Math.abs(H(x + 6, y) - H(x - 6, y)) + Math.abs(H(x, y + 6) - H(x, y - 6)) > 5.4) return 'steep';
    const R = G.surface.ruins;
    if (R && dist(x, y, R.x, R.y) < 26) return 'ruins';
    const P = G.surface.missionPod;
    if (P && dist(x, y, P.x, P.y) < 12) return 'ruins';
    return null;
  },

  tryLand() {
    const s = G.surface;
    if (this.shipAgl() > LAND_ALT) return UI.toast(`Desça abaixo de ${LAND_ALT} m de altitude para pousar.`, 'bad');
    if (s.shipSpeed > LAND_SPEED) return UI.toast('Reduza a velocidade para pousar.', 'bad');
    const why = this.landSpot(s.shipX, s.shipY);
    if (why) return UI.toast(`${LAND_WHY[why]}.`, 'bad');
    s.phase = 'descent';
    s.t = 0;
    s.shipSpeed = s.hs || 0;
    Flight.active = false;
    Flight.releaseMouse();
    Sfx.dock();
  },

  touchdown() {
    const s = G.surface;
    s.phase = 'walk';
    s.shipSpeed = s.shipVh = 0;
    s.jet = 100;
    s.jetting = false;
    this.fixedColliders[0] = { x: s.shipX, y: s.shipY, r: 6 };
    this.scatter(this.gcx, this.gcy);
    const side = s.shipA + Math.PI / 2;
    s.x = s.shipX + Math.cos(side) * 9;
    s.y = s.shipY + Math.sin(side) * 9;
    s.h = this.groundAt(s.x, s.y);
    s.vx = s.vy = s.vh = 0;
    s.a = s.camYaw = side;
    s.yawOff = 0;
    s.warned.delete('o2');
    s.warned.delete('liq');
    Sfx.setEngine(0);
    Sfx.bump();
    s.shake = Math.max(s.shake, 4);
    this.dustBurst();
    this.setTouchLabels('walk');
    UI.toast(s.landed ? 'Pouso concluído.' : `Pouso concluído em ${s.p.name}. Segure Espaço no ar para acionar o Propulsor EVA!`, 'ok');
    s.landed = true;
  },

  board() {
    const s = G.surface;
    s.phase = 'liftoff';
    s.t = 0;
    s.o2 = 100;
    s.jet = 100;
    s.jetting = false;
    s.collectP = 0;
    s.podP = 0;
    s.yawOff = angleDiff(s.shipA, s.camYaw);
    Sfx.setScan(false, 0);
    Sfx.setJetpack(false);
    Sfx.dock();
    this.dustBurst();
  },

  startTakeoff() {
    const s = G.surface;
    s.phase = 'takeoff';
    s.t = 0;
    s.toZ0 = s.shipZ;
    s.lastZ = s.shipZ;
    s.cinema = 1;
    G.veilRgb = '3,6,16';
    UI.toast('Deixando a atmosfera…', 'info');
  },

  finishTakeoff() {
    const s = G.surface, p = s.p, sh = G.S.ship;
    const a = Math.atan2(sh.y - p.y, sh.x - p.x);
    sh.x = p.x + Math.cos(a) * (p.r + 75);
    sh.y = p.y + Math.sin(a) * (p.r + 75);
    sh.a = a;
    sh.vx = Math.cos(a) * 60;
    sh.vy = Math.sin(a) * 60;
    G.cam.x = sh.x;
    G.cam.y = sh.y;
    G.cam.zoom = 2.5;
    G.veil = 1;
    this.leave();
    G.transit = { kind: 'out', p, t: 0, z0: 2.5 };
    G.warpFx = 0.9;
    UI.toast(`Decolagem concluída. ${p.name} fica para trás.`, 'info');
    writeSave();
  },

  leave() {
    Flight.active = false;
    Flight.releaseMouse();
    Hunter.abort();
    if (Globe.group) Globe.dispose();
    Globe.feature = null;
    Globe.storm = 0;
    this.storm = 0;
    Sfx.setSilence(0);
    if (this.era === 'passado') this.setEra('presente');
    this.ghosts = null;
    Flora.dispose();
    if (this.scene) this.dispose();
    this.job = null;
    this.drag = null;
    if (G.surface) {
      G.surface = null;
      this.setHud(false);
    }
    Sfx.setEngine(0);
    Sfx.setScan(false, 0);
    Sfx.setWind(0);
    Sfx.setJetpack(false);
  },

  act() {
    const s = G.surface;
    if (s.phase === 'walk' && this.atBase && dist(s.x, s.y, 0, -16) < 24) return this.baseDialog();
    if (s.phase === 'walk' && dist(s.x, s.y, s.shipX, s.shipY) < BOARD_DIST) this.board();
    else if (s.phase === 'flight') this.tryLand();
  },

  toggleView() {
    this.view = this.view === 'third' ? 'first' : 'third';
    const walking = G.surface.phase === 'walk';
    UI.toast(this.view === 'first' ? (walking ? 'Visão pelo capacete.' : 'Visão da cabine.') : (walking ? 'Câmera atrás do traje.' : 'Câmera atrás da nave.'), 'info');
  },

  setHud(on) {
    document.body.classList.toggle('on-surface', on);
    $('#surf').hidden = !on;
    if (!on) this.setTouchLabels(null);
  },

  setTouchLabels(mode) {
    const labels = {
      flight: { scan: 'Descer', laser: 'Subir', brake: 'Freio', boost: 'Turbo', act: 'Pousar' },
      walk: { scan: 'Coletar', laser: 'Pulo/Jet', brake: 'Recuar', boost: 'Correr', act: 'Nave' },
      deck: { scan: 'Conversar', laser: 'Pular', brake: 'Recuar', boost: 'Correr', act: 'Ação' },
    }[mode];
    document.querySelectorAll('#touch-btns [data-k]').forEach(b => {
      b.dataset.lbl ||= b.textContent;
      b.textContent = labels ? labels[b.dataset.k] : b.dataset.lbl;
    });
    const hint = $('.stick-hint');
    hint.dataset.lbl ||= hint.textContent;
    hint.textContent = mode === 'walk' || mode === 'deck' ? 'Arraste para andar' : hint.dataset.lbl;
  },

  nearestSample(x, y) {
    const s = G.surface;
    if (s.missionPod && !s.missionPod.done) return s.missionPod;
    let best = null, bd = Infinity;
    for (const m of s.samples) {
      if (m.got || m.kind === 'clue') continue;
      const d = dist(x, y, m.x, m.y);
      if (d < bd) { bd = d; best = m; }
    }
    return best;
  },

  // ---- Terreno com normais analíticas suaves e UVs fixadas no mundo ----
  groundAt(x, y) {
    const u = (x - this.gcx) / SURF_STEP + SURF_SEG / 2, v = (y - this.gcy) / SURF_STEP + SURF_SEG / 2;
    const i = Math.floor(u), j = Math.floor(v);
    if (!this.hs || i < 0 || j < 0 || i >= SURF_SEG || j >= SURF_SEG) return this.spec.height(x, y);
    const n = SURF_SEG + 1, fx = u - i, fy = v - j, hs = this.hs;
    const ha = hs[j * n + i], hb = hs[j * n + i + 1], hc = hs[(j + 1) * n + i], hd = hs[(j + 1) * n + i + 1];
    return fy >= fx ? ha + (hd - hc) * fx + (hc - ha) * fy : ha + (hb - ha) * fx + (hd - hb) * fy;
  },

  *terrainJob(cx, cy) {
    const n = SURF_SEG + 1, H = this.spec.height;
    const smp = Globe.locked ? Globe.sampler : null;
    const hs = new Float32Array(n * n);
    const col = new Float32Array(n * n * 3);
    const nor = new Float32Array(n * n * 3);
    const uvs = new Float32Array(n * n * 2);
    const x0 = cx - SURF_SIZE / 2, y0 = cy - SURF_SIZE / 2;
    for (let j = 0; j < n; j++) {
      const wy = y0 + j * SURF_STEP;
      for (let i = 0; i < n; i++) {
        const wx = x0 + i * SURF_STEP;
        const k = j * n + i;
        hs[k] = H(wx, wy);
        uvs[k * 2] = wx / 16;
        uvs[k * 2 + 1] = wy / 16;
      }
      if (j % 6 === 5) yield;
    }
    const span = 2 * SURF_STEP;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const hL = i > 0 ? hs[k - 1] : H(x0 - SURF_STEP, y0 + j * SURF_STEP);
        const hR = i < n - 1 ? hs[k + 1] : H(x0 + n * SURF_STEP, y0 + j * SURF_STEP);
        const hD = j > 0 ? hs[k - n] : H(x0 + i * SURF_STEP, y0 - SURF_STEP);
        const hU = j < n - 1 ? hs[k + n] : H(x0 + i * SURF_STEP, y0 + n * SURF_STEP);
        const dhx = hR - hL, dhy = hU - hD;
        const nl = Math.hypot(dhx, span, dhy);
        nor[k * 3] = -dhx / nl;
        nor[k * 3 + 1] = span / nl;
        nor[k * 3 + 2] = -dhy / nl;

        const steep = Math.hypot(dhx, dhy) / span;
        let c = this.color(x0 + i * SURF_STEP, y0 + j * SURF_STEP, hs[k], steep);
        if (smp) c = mixRgb(c, [smp(x0 + i * SURF_STEP, y0 + j * SURF_STEP, 0), smp(x0 + i * SURF_STEP, y0 + j * SURF_STEP, 1), smp(x0 + i * SURF_STEP, y0 + j * SURF_STEP, 2)], 0.28);
        col[k * 3] = c[0] / 255;
        col[k * 3 + 1] = c[1] / 255;
        col[k * 3 + 2] = c[2] / 255;
      }
      if (j % 8 === 7) yield;
    }
    return { cx, cy, hs, col, nor, uvs };
  },

  pumpTerrain(budgetMs = 3.5) {
    const s = G.surface;
    if (!this.job) {
      const walking = s.phase === 'walk';
      const fx = walking ? s.x : s.shipX, fy = walking ? s.y : s.shipY;
      if (Math.max(Math.abs(fx - this.gcx), Math.abs(fy - this.gcy)) < SURF_RECENTER) return;
      this.job = this.terrainJob(Math.round(fx / SURF_STEP) * SURF_STEP, Math.round(fy / SURF_STEP) * SURF_STEP);
    }
    if (s.phase !== 'walk') budgetMs = Math.max(budgetMs, Quality.level >= 2 ? 4 : 2.5);
    const t0 = performance.now();
    while (performance.now() - t0 < budgetMs) {
      const r = this.job.next();
      if (r.done) {
        this.job = null;
        this.commitTerrain(r.value);
        return;
      }
    }
  },

  commitTerrain({ cx, cy, hs, col, nor, uvs }) {
    const n = SURF_SEG + 1;
    const pos = this.tGeo.attributes.position;
    for (let k = 0; k < n * n; k++) pos.array[k * 3 + 1] = hs[k];
    pos.needsUpdate = true;
    this.tGeo.attributes.color.array.set(col);
    this.tGeo.attributes.color.needsUpdate = true;
    this.tGeo.attributes.normal.array.set(nor);
    this.tGeo.attributes.normal.needsUpdate = true;
    this.tGeo.attributes.uv.array.set(uvs);
    this.tGeo.attributes.uv.needsUpdate = true;
    this.terrain.position.set(cx, 0, cy);
    if (this.skirt) this.skirt.position.set(cx, this.spec.liquid ? this.level - 3 : -14, cy);
    this.hs = hs;
    this.gcx = cx;
    if (this.tileU) this.tileU.uTileC.value.set(cx, cy);
    this.gcy = cy;
    this.tileReady = true;
    if (this.terrain) this.terrain.visible = true;
    if (this.liquid) {
      this.liquid.position.set(cx, this.level, cy);
      this.liqMat.uniforms.liqC.value.set(cx, cy);
      this.liqMat.uniforms.uDepth.value = this.depthTex(hs);
      this.liqMat.uniforms.uDepthC.value.set(cx, cy);
    }
    this.scatter(cx, cy);
  },

  // ---- Cratera Calada: pistas físicas no chão (achadas a pé com o scanner) e a trilha de pegadas ----
  // Posições no referencial da cratera: leste = direção que vem da base do elevador
  craterPoint(de, dn) {
    const F = Globe.feature, n = F.n, e = F.east, nn = this.v3c || (this.v3c = new THREE.Vector3());
    nn.crossVectors(n, e);
    const d = n.clone().addScaledVector(e, de / PR).addScaledVector(nn, dn / PR).normalize();
    return Globe.proj(d);
  },

  buildCraterClues(s) {
    const T = THREE, H = this.spec.height;
    const found = new Set((Story.st && Story.st.clues || []).map(c => c.id));
    const g = new T.Group();
    const dark = new T.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.95 });
    const metal = new T.MeshStandardMaterial({ color: 0x4a4e55, metalness: 0.7, roughness: 0.45 });
    const at = (de, dn, lift = 0) => { const [x, y] = this.craterPoint(de, dn); return { x, y, h: H(x, y) + lift }; };
    // trilha de pegadas: da borda leste até a Fenda, alternando pé esquerdo e direito
    const pts = [];
    for (let k = 0; k <= 920; k++) {
      const t = k / 920, de = 1420 - t * 1300, dn = 60 * (1 - t) + Math.sin(t * 9) * 22 * (1 - t);
      pts.push([de, dn + (k % 2 ? 0.22 : -0.22)]);
    }
    const prints = new T.InstancedMesh(new T.CylinderGeometry(0.15, 0.17, 0.05, 8).scale(1, 1, 2.3), new T.MeshStandardMaterial({ color: 0x1e1612, roughness: 1 }), pts.length);
    const m4 = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(1, 1, 1), pos = new T.Vector3(), up = new T.Vector3(0, 1, 0);
    pts.forEach(([de, dn], i) => {
      const p = at(de, dn);
      p.h = this.groundAt(p.x, p.y) + 0.09; // acima da superfície desenhada (a malha de perto interpola diferente)
      const nx = pts[Math.min(i + 2, pts.length - 1)];
      const p2 = at(nx[0], nx[1]);
      q.setFromAxisAngle(up, -Math.atan2(p2.y - p.y, p2.x - p.x) + Math.PI / 2);
      prints.setMatrixAt(i, m4.compose(pos.set(p.x, p.h, p.y), q, sc));
    });
    g.add(prints);
    // objetos de cada pista
    const item = (id, label, de, dn, build) => {
      const p = at(de, dn);
      const prop = build(p);
      g.add(prop);
      if (found.has(id)) return;
      const m = { kind: 'clue', story: id, label, x: p.x, y: p.y, got: false, prop };
      const mg = new T.Group();
      m.core = new T.Mesh(new T.OctahedronGeometry(0.22, 0), new T.MeshBasicMaterial({ color: 0xe8b04a }));
      mg.add(m.core);
      mg.add(R3.sprite(0xe8b04a, 1.6, 0.7));
      m.group = mg;
      g.add(mg);
      s.samples.push(m);
    };
    item('pouso', 'Marcas de pouso', 1480, 180, p => {
      const o = new T.Group();
      for (const [dx, dy] of [[-3.2, -2], [3.2, -2], [0, 3.6]]) {
        const d = new T.Mesh(new T.CylinderGeometry(1.6, 1.9, 0.3, 16), dark);
        d.position.set(p.x + dx, H(p.x + dx, p.y + dy) - 0.1, p.y + dy);
        o.add(d);
      }
      const skid = new T.Mesh(new T.BoxGeometry(14, 0.12, 0.8), dark);
      skid.position.set(p.x - 9, H(p.x - 9, p.y) + 0.02, p.y);
      o.add(skid);
      return o;
    });
    item('emblema', 'Lasca de casco', 1530, 262, p => {
      const o = new T.Group();
      const shard = new T.Mesh(new T.BoxGeometry(1.8, 0.08, 1.1), metal);
      shard.position.set(p.x, p.h + 0.25, p.y);
      shard.rotation.set(0.5, 0.8, 0.3);
      const crest = new T.Mesh(new T.CircleGeometry(0.28, 12), new T.MeshStandardMaterial({ color: 0x8a6a2a, emissive: 0x3a2a08, metalness: 0.6 }));
      crest.position.set(0, 0.05, 0);
      crest.rotation.x = -Math.PI / 2;
      shard.add(crest);
      o.add(shard);
      return o;
    });
    item('radio', 'Rádio de salineiro', 1380, -120, p => {
      const o = new T.Group();
      const box = new T.Mesh(new T.BoxGeometry(0.45, 0.25, 0.3), new T.MeshStandardMaterial({ color: 0x6a5a40, roughness: 0.8 }));
      box.position.set(p.x, p.h + 0.12, p.y);
      box.rotation.y = 0.7;
      const ant = new T.Mesh(new T.CylinderGeometry(0.01, 0.01, 0.6, 4), metal);
      ant.position.set(0.15, 0.4, 0);
      ant.rotation.z = 0.3;
      box.add(ant);
      const led = new T.Mesh(new T.SphereGeometry(0.035, 6, 4), new T.MeshBasicMaterial({ color: 0xff3020 }));
      led.position.set(-0.12, 0.14, 0.16);
      box.add(led);
      o.userData.led = led;
      o.add(box);
      this.radioLed = led;
      return o;
    });
    item('bota', 'Bota de salineiro', 650, 30, p => {
      const o = new T.Group();
      const leg = new T.Mesh(new T.CylinderGeometry(0.11, 0.12, 0.32, 10), new T.MeshStandardMaterial({ color: 0x3a3028, roughness: 0.9 }));
      leg.position.set(p.x, p.h + 0.16, p.y);
      leg.rotation.z = 1.35;
      const foot = new T.Mesh(new T.BoxGeometry(0.3, 0.1, 0.13), leg.material);
      foot.position.set(0.12, -0.1, 0);
      leg.add(foot);
      const cr = new T.Mesh(new T.OctahedronGeometry(0.09, 0), new T.MeshStandardMaterial({ color: 0x1a0a2a, emissive: 0x6a3aff, emissiveIntensity: 1.4 }));
      cr.position.set(0, 0.17, 0);
      cr.scale.set(1, 1.8, 1);
      leg.add(cr);
      o.add(leg);
      return o;
    });
    Post.linearize(g);
    this.curveScene(g);
    this.contentG.add(g);
    this.craterClues = g;
  },

  // Figuras do eco (fantasmas azulados) ou da outra época (pessoas de verdade) em volta da Fenda
  showGhosts(kind) {
    const T = THREE;
    if (this.ghosts) { this.fenda?.remove(this.ghosts); this.ghosts = null; }
    if (!kind || !this.fenda) return;
    const g = new T.Group();
    const echo = kind === 'eco';
    const mat = c => echo
      ? new T.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.45, blending: T.AdditiveBlending, depthWrite: false })
      : new T.MeshStandardMaterial({ color: c, roughness: 0.8 });
    const person = (x, z, c, h = 1.8, ry = 0) => {
      const p = new T.Group();
      const body = new T.Mesh(new T.CylinderGeometry(0.24 * h / 1.8, 0.3 * h / 1.8, h * 0.62, 10), mat(c));
      body.position.y = h * 0.55;
      const head = new T.Mesh(new T.SphereGeometry(0.13 * h, 12, 8), mat(c));
      head.position.y = h * 0.95;
      const coat = new T.Mesh(new T.CylinderGeometry(0.3 * h / 1.8, 0.42 * h / 1.8, h * 0.5, 10, 1, true), mat(c));
      coat.position.y = h * 0.38;
      p.add(body, head, coat);
      p.position.set(x, 0, z);
      p.rotation.y = ry;
      p.scale.setScalar(3.2); // visível de longe: a Cratera é enorme
      g.add(p);
      return p;
    };
    if (echo) {
      person(-6, 26, 0x8fd8ff);                 // Davi correndo para a Fenda
      person(-14, 70, 0x6f86a8); person(4, 74, 0x6f86a8); // homens de casaco cinza
      person(10, -22, 0xd8b0ff, 1.9, Math.PI);  // a figura com o casaco da Andorinha, do outro lado
    } else {
      person(-14, 18, 0x6e5a44);                // Davi, agora Tomas
      person(12, 14, 0x2c3a5c, 1.85);           // Iara Senn, casaco da Andorinha
      const fire = R3.sprite(0xff9a3c, 9, 0.9);
      fire.position.set(-2, 2, 22);
      g.add(fire);
    }
    g.userData.t0 = performance.now();
    g.userData.echo = echo;
    Post.linearize(g);
    this.ghosts = g;
    this.fenda.add(g);
  },

  // A outra época: Tarsa 40 anos antes, sem elevador nem cidade, luz mais velha
  setEra(era) {
    this.era = era;
    const past = era === 'passado';
    const c = R3.renderer && R3.renderer.domElement;
    if (c) c.style.filter = past ? 'sepia(0.38) saturate(0.78) contrast(1.06) brightness(0.96)' : '';
    for (const o of [this.tether, this.rideClimber, this.contentG]) if (o) o.visible = !past;
    UI.toast(past ? 'Tarsa · 40 anos antes' : 'De volta ao presente', 'info');
  },

  // A Fenda no fundo da Cratera Calada: um rasgo vertical escuro com borda violeta que tremula
  buildFenda() {
    const T = THREE, g = new T.Group();
    const m = new T.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float time; varying vec2 vUv;
        void main() {
          float x = abs(vUv.x - 0.5) * 2.0, y = vUv.y;
          float wob = sin(y * 23.0 + time * 1.3) * 0.02 + sin(y * 7.0 - time * 0.7) * 0.03;
          float w = 0.34 * (1.0 - pow(abs(y * 2.0 - 1.0), 2.5)) + wob;
          if (w <= 0.0) discard;
          float core = 1.0 - smoothstep(w * 0.5, w, x);
          float edge = (1.0 - smoothstep(w, w * 2.4, x)) - core;
          float a = clamp(core * 0.95 + edge * 0.7, 0.0, 1.0);
          if (a < 0.01) discard;
          vec3 col = mix(vec3(0.5, 0.32, 1.0) * (2.2 + sin(time * 3.0 + y * 9.0) * 0.6) * edge, vec3(0.004, 0.0, 0.01), core);
          gl_FragColor = vec4(col, a);
        }`,
      transparent: true, depthWrite: false, side: T.DoubleSide,
    });
    m.userData.lin = true;
    for (const r of [0, Math.PI / 2]) {
      const p = new T.Mesh(new T.PlaneGeometry(80, 320), m);
      p.position.y = 150;
      p.rotation.y = r;
      p.frustumCulled = false;
      g.add(p);
    }
    g.userData.mat = m;
    return g;
  },

  // Profundidade da água sobre o terreno de perto (0..8 m em 0..255), para a espuma e o raso
  depthTex(hs) {
    const n = SURF_SEG + 1;
    if (!this.dTex) {
      this.dTex = new THREE.DataTexture(new Uint8Array(n * n * 4).fill(255), n, n, THREE.RGBAFormat);
      this.dTex.magFilter = this.dTex.minFilter = THREE.LinearFilter;
      this.dTex.needsUpdate = true;
    }
    if (hs) {
      const d = this.dTex.image.data, lv = this.level;
      for (let k = 0; k < n * n; k++) d[k * 4] = Math.max(0, Math.min(255, ((lv - hs[k]) / 8) * 255));
      this.dTex.needsUpdate = true;
    }
    return this.dTex;
  },

  // Textura procedural ladrilhável de microdetalhe + bump-map de superfície por bioma!
  makeDetailTex(p) {
    const S = 128, c = makeCanvas(S, S), ctx = c.getContext('2d');
    const img = ctx.createImageData(S, S), dd = img.data;
    const N = makeNoise(p.seed ^ 0x27d4eb2d);
    const k = p.typeKey;
    for (let y = 0; y < S; y++) {
      const b = (y / S) * TAU;
      for (let x = 0; x < S; x++) {
        const a = (x / S) * TAU;
        // Amostragem toroidal 4D aproximada para repetição 100% sem costuras
        const tx = Math.cos(a) * 2.1, ty = Math.sin(a) * 2.1, tz = Math.cos(b) * 2.1 + Math.sin(b) * 1.4;
        let v;
        if (k === 'desertico') {
          v = 0.5 + 0.5 * Math.sin(y * 0.49 + N.fbm(tx, ty, tz, 3) * 4.5);
        } else if (k === 'cristalino') {
          v = Math.floor(N.ridged(tx * 1.5, ty * 1.5, tz * 1.5, 3) * 6) / 6;
        } else if (k === 'gelado') {
          const cr = N.ridged(tx * 1.8, ty * 1.8, tz * 1.8, 4);
          v = cr > 0.82 ? 0.35 : 0.75 + cr * 0.25;
        } else {
          v = N.fbm(tx * 1.7, ty * 1.7, tz * 1.7, 4);
        }
        const g = clamp(Math.round(196 + (v - 0.5) * 96), 120, 255);
        const i = (y * S + x) * 4;
        dd[i] = g; dd[i + 1] = g; dd[i + 2] = g; dd[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c;
  },

  scatter(cx, cy) {
    const P = this.props, lv = this.level, s = G.surface || this.building;
    const cells = Math.ceil(PROP_RADIUS / PROP_CELL);
    const ci0 = Math.round(cx / PROP_CELL), cj0 = Math.round(cy / PROP_CELL);
    const counts = {};
    for (const k in this.inst) counts[k] = 0;
    const colliders = (this.colliders = this.fixedColliders.slice());
    this.activeVents = [];
    const col = this.col;
    const put = (key, x, h, y, sx, sy, sz, ry, tilt, rgb) => {
      const im = this.inst[key];
      if (!im || counts[key] >= im.instanceMatrix.count) return;
      const i = counts[key]++;
      this.e.set(tilt, ry, tilt * 0.6);
      this.q.setFromEuler(this.e);
      this.v.set(x, h, y);
      this.s3.set(sx, sy, sz);
      this.m4.compose(this.v, this.q, this.s3);
      im.setMatrixAt(i, this.m4);
      if (rgb) im.setColorAt(i, col.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255));
    };
    const kinds = ['rock', 'tree', 'glow', 'crystal', 'spire', 'pillar', 'vent'];
    const pal = this.pal, treePal = this.treePal, crysPal = this.crysPal;
    const wet = this.spec.liquid?.kind === 'water';
    const rockRgb = t => (wet ? mixRgb([92, 88, 80], [146, 138, 124], t) : mixRgb(pal(0.2 + t * 0.45), [40, 40, 44], 0.25));
    for (let dj = -cells; dj <= cells; dj++) {
      for (let di = -cells; di <= cells; di++) {
        if (di * di + dj * dj > cells * cells) continue;
        const r = makeRng(hash32(this.seed, ci0 + di, cj0 + dj, 77));
        const x = (ci0 + di + r.next()) * PROP_CELL, y = (cj0 + dj + r.next()) * PROP_CELL;
        const roll = r.next(), sc = r.next(), ry = r.next() * TAU, tilt = (r.next() - 0.5) * 0.3, hue = r.next();
        let kind = null, acc = 0;
        for (const k of kinds) { acc += P[k] || 0; if (roll < acc) { kind = k; break; } }
        if (!kind) continue;
        if (dist(x, y, s.shipX, s.shipY) < 11) continue;
        if (s.ruins && dist(x, y, s.ruins.x, s.ruins.y) < 25) continue;
        if (s.missionPod && dist(x, y, s.missionPod.x, s.missionPod.y) < 10) continue;
        const h = this.groundAt(x, y);
        if (h < lv + 0.4) continue;
        if (kind === 'rock') {
          const z = 0.35 + sc * sc * sc * 3.6;
          put('rock', x, h - z * 0.24, y, z * (0.82 + hue * 0.5), z * 0.72, z, ry, tilt * 2, rockRgb(hue));
          if (z > 0.85) colliders.push({ x, y, r: z * 0.85 });
        } else if (kind === 'tree') {
          const th = 4.2 + sc * 7.8, cr = 1.8 + sc * 2.6;
          const tc = treePal[Math.floor(hue * treePal.length)];
          put('trunk', x, h - 0.2, y, 1 + sc * 0.55, th, 1 + sc * 0.55, ry, tilt * 0.3);
          put('crown', x, h + th, y, cr * 1.15, cr * (0.65 + hue * 0.45), cr * 1.15, ry, 0, tc);
          // Segunda copa lateral + fruto bioluminescente em árvores maiores
          if (sc > 0.45) {
            const ox = Math.cos(ry) * cr * 0.65, oy = Math.sin(ry) * cr * 0.65;
            put('crown', x + ox, h + th * 0.72, y + oy, cr * 0.72, cr * 0.5, cr * 0.72, ry + 1, 0, tc);
          }
          colliders.push({ x, y, r: 0.55 });
        } else if (kind === 'glow') {
          const sh = 0.7 + sc * 2.1, cr = 0.42 + sc * 0.72;
          put('stalk', x, h - 0.05, y, 1 + sc * 0.4, sh, 1 + sc * 0.4, ry, tilt * 0.3);
          put('cap', x, h + sh, y, cr * 1.2, cr * 0.75, cr * 1.2, ry, tilt * 0.3, hueShift([85, 230, 255], hue * 80 - 40));
        } else if (kind === 'crystal') {
          const z = 0.7 + sc * sc * 4.5;
          const cc = crysPal[Math.floor(hue * crysPal.length)];
          put('crystal', x, h - z * 0.28, y, z * 0.36, z * 1.75, z * 0.36, ry, tilt * 2.4, cc);
          if (sc > 0.5) put('crystal', x + 0.45 * z, h - z * 0.3, y - 0.3 * z, z * 0.24, z * 1.1, z * 0.24, ry + 1.2, -tilt * 3, cc);
          if (z > 1) colliders.push({ x, y, r: z * 0.45 });
        } else if (kind === 'spire') {
          const z = 1.2 + sc * sc * 4.8;
          put('spire', x, h - 0.3, y, z * 0.46, z * 2.7, z * 0.46, ry, tilt);
          colliders.push({ x, y, r: z * 0.42 });
        } else if (kind === 'pillar') {
          const z = 2.2 + sc * sc * 6.5, rad = 0.9 + hue * 1.2;
          put('pillar', x, h - 0.4, y, rad, z, rad, ry, tilt * 0.4, rockRgb(hue * 0.6));
          colliders.push({ x, y, r: rad * 0.95 });
        } else if (kind === 'vent') {
          const z = 1.5 + sc * 2.6;
          put('vent', x, h - 0.4, y, z, z * 0.95, z, ry, 0);
          put('magma', x, h - 0.52 + z * 0.95, y, z * 0.25, z * 0.14, z * 0.25, 0, 0);
          colliders.push({ x, y, r: z * 0.82 });
          if (dist(x, y, cx, cy) < 160 && this.activeVents.length < 16) {
            this.activeVents.push({ x, h: h + z * 0.9, y });
          }
        }
      }
    }
    for (const k in this.inst) {
      const im = this.inst[k];
      im.count = counts[k];
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  },

  // ---- Construção da cena planetária 3D ----
  skyParams(p, d) {
    const atmo = p.type.atmo.map(v => v / 255);
    const k = p.typeKey;
    const st = p.star.type;
    const sun = mixRgb(st.glow, [255, 255, 255], 0.4).map(v => v / 255);
    const pal = makePalette(p.type.palette);
    const ground = pal(0.5).map(v => (v / 255) * 0.45);
    let o;
    if (d.pressure < 0.12) {
      o = { zenith: [0.004, 0.006, 0.014], horizon: atmo.map(v => v * 0.12 + 0.016), fogNear: 180, fogFar: 540, haze: 0.15, stars: 1, sunI: 1.75, hemiI: 0.52 };
    } else if (k === 'toxico') {
      o = { zenith: [0.38, 0.38, 0.11], horizon: [0.76, 0.72, 0.34], fogNear: 18, fogFar: 240, haze: 1, stars: 0, sunI: 0.9, hemiI: 0.78 };
    } else if (k === 'vulcanico') {
      o = { zenith: [0.13, 0.045, 0.03], horizon: [0.52, 0.22, 0.1], fogNear: 50, fogFar: 340, haze: 0.85, stars: 0.18, sunI: 1.05, hemiI: 0.58 };
    } else {
      const thick = clamp((d.pressure - 0.12) / 2, 0, 1);
      o = {
        zenith: mixRgb(atmo, [0.04, 0.11, 0.28], 0.48).map(v => v * 0.78),
        horizon: mixRgb(atmo, [1, 1, 1], 0.42),
        fogNear: lerp(120, 55, thick), fogFar: lerp(540, 380, thick), haze: 0.72, stars: k === 'gelado' || k === 'cristalino' ? 0.25 : 0.04, sunI: 1.2, hemiI: 0.55,
      };
    }
    o.sun = st.blackhole ? [1, 0.55, 0.25] : sun;
    if (st.blackhole) o.sunI *= 0.45;
    o.ground = ground;
    o.hemiSky = mixRgb(mixRgb(o.horizon, o.zenith, 0.4).map(v => Math.min(1, v * 1.3)), [0.42, 0.45, 0.52], 0.45);
    return o;
  },

  build(s, rng) {
    const T = THREE, p = s.p, d = s.d;
    this.building = s;
    const scene = (this.scene = new T.Scene());
    this.curveU = { uQc: { value: new T.Vector2() }, uRc: { value: PR } };
    this.camera = new T.PerspectiveCamera(62, 1, 0.1, 3600);
    this.v = new T.Vector3();
    this.v2 = new T.Vector3();
    this.m4 = new T.Matrix4();
    this.q = new T.Quaternion();
    this.e = new T.Euler();
    this.s3 = new T.Vector3();
    this.col = new T.Color();
    this.resize();
    const sky = (this.sky = this.skyParams(p, d));
    const horizon = new T.Color(...sky.horizon);
    scene.fog = new T.Fog(horizon, sky.fogNear, sky.fogFar);
    this.pal = makePalette(p.type.palette);

    // Céu + Anéis Equatoriais
    const el = rng.range(0.36, 0.95), az = rng.range(0, TAU);
    this.sunDir = new T.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
    const ang = clamp((p.star.r / p.orbitR) * 0.25, 0.012, 0.06);
    const lat = 0.25 + (p.seed % 50) / 100;
    const ringRgb = p.typeKey === 'cristalino' ? [205, 175, 255] : p.typeKey === 'gelado' ? [210, 238, 255] : [234, 212, 180];
    this.skyMat = new T.ShaderMaterial({
      uniforms: {
        zenith: { value: new T.Color(...sky.zenith) }, horizon: { value: horizon.clone() }, sunDir: { value: this.sunDir },
        sunCol: { value: new T.Color(...sky.sun) }, sunSize: { value: 1 - Math.cos(ang) }, haze: { value: sky.haze },
        stars: { value: sky.stars }, bh: { value: p.star.type.blackhole ? 1 : 0 }, time: { value: 0 },
        ringN: { value: new T.Vector3(0, Math.sin(lat), Math.cos(lat)) }, ringOn: { value: p.rings ? 1 : 0 },
        ringCol: { value: new T.Color(...ringRgb.map(v => (v / 255) * 0.85)) },
      },
      vertexShader: SURF_SKY_VERT, fragmentShader: SURF_SKY_FRAG, side: T.BackSide, depthWrite: false,
    });
    this.skyDome = new T.Mesh(new T.SphereGeometry(2200, 32, 16), this.skyMat);
    this.skyDome.renderOrder = -2;
    this.skyDome.frustumCulled = false;
    scene.add(this.skyDome);

    // Luas e Planetas-Irmãos gigantes pendurados no céu alienígena (iluminados em fase crescente!)
    this.skyBodies = new T.Group();
    this.skyBodies.renderOrder = -1;
    const [psx, psy] = G.world.sectorOf(p.star.x, p.star.y);
    const sysSec = G.world.peekSector(psx, psy);
    const siblings = sysSec.planets.filter(x => x.id !== p.id);
    const bodiesToBuild = [];
    if (p.moons && p.moons.length) {
      bodiesToBuild.push({ r: 95, col: p.moons[0].color, band: '#e6edf8', rings: false, el: rng.range(0.32, 0.72), az: az + rng.range(1.2, 2.6) });
    }
    if (siblings.length) {
      const sib = siblings.reduce((a, b) => (!a || b.r > a.r ? b : a), null);
      const sp0 = sib.type.palette[1][1], sp1 = sib.type.palette[sib.type.palette.length - 1][1];
      bodiesToBuild.push({ r: sib.typeKey === 'gasoso' ? 145 : 75, col: sp0, band: sp1, rings: sib.rings, seed: sib.seed, el: rng.range(0.24, 0.58), az: az - rng.range(1.3, 2.5) });
    }
    for (const sb of bodiesToBuild) {
      const distSky = 1550;
      const bx = Math.cos(sb.el) * Math.cos(sb.az) * distSky;
      const by = Math.sin(sb.el) * distSky;
      const bz = Math.cos(sb.el) * Math.sin(sb.az) * distSky;
      const bMat = new T.ShaderMaterial({
        uniforms: {
          sunDir: { value: this.sunDir },
          baseCol: { value: new T.Color(sb.col) },
          bandCol: { value: new T.Color(sb.band) },
          skyHaze: { value: horizon },
        },
        vertexShader: WORLD_VERT, fragmentShader: SKY_BODY_FRAG,
        transparent: true, depthWrite: false, fog: false,
      });
      const bm = new T.Mesh(new T.SphereGeometry(sb.r, 32, 22), bMat);
      bm.position.set(bx, by, bz);
      this.skyBodies.add(bm);
      if (sb.rings) {
        const rt = new T.CanvasTexture(ringCanvas(sb.seed || 77, [220, 210, 190]));
        const rm = new T.Mesh(new T.RingGeometry(sb.r * 1.35, sb.r * 2.2, 64, 1),
          new T.MeshBasicMaterial({ map: rt, transparent: true, opacity: 0.72, side: T.DoubleSide, depthWrite: false, fog: false }));
        rm.position.copy(bm.position);
        rm.rotation.set(-Math.PI / 2 + 0.45, 0.3, 0.2);
        this.skyBodies.add(rm);
      }
    }
    scene.add(this.skyBodies);

    // Auroras polares animadas em mundos gelados, cristalinos, oceânicos e exuberantes
    this.auroraMat = null;
    if (['gelado', 'cristalino', 'exuberante', 'oceanico'].includes(p.typeKey)) {
      const aCols = p.typeKey === 'cristalino' ? [0xb48cff, 0x6fe3ff] : p.typeKey === 'gelado' ? [0x58f2b8, 0x7b8cff] : [0x62f5a8, 0x4ad4ff];
      this.auroraMat = new T.ShaderMaterial({
        uniforms: {
          time: { value: 0 },
          colA: { value: new T.Color(aCols[0]) },
          colB: { value: new T.Color(aCols[1]) },
          fade: { value: 1 },
        },
        vertexShader: WORLD_VERT, fragmentShader: AURORA_FRAG,
        blending: T.AdditiveBlending, transparent: true, side: T.DoubleSide, depthWrite: false, fog: false,
      });
      const aGeo = new T.CylinderGeometry(1150, 1320, 380, 72, 1, true);
      const aurora = new T.Mesh(aGeo, this.auroraMat);
      aurora.position.y = 520;
      aurora.renderOrder = -1;
      this.skyBodies.add(aurora);
    }

    // Luzes + Sombras Dinâmicas Suaves acompanhando o jogador/nave!
    const sunLight = (this.sunLight = new T.DirectionalLight(new T.Color(...sky.sun), sky.sunI));
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 260;
    const scR = 68;
    sunLight.shadow.camera.left = -scR; sunLight.shadow.camera.right = scR;
    sunLight.shadow.camera.top = scR; sunLight.shadow.camera.bottom = -scR;
    sunLight.shadow.bias = -0.0012;
    // com sol rasante o terreno ondulado gera degraus de sombra (acne): desloca a amostra pela normal
    sunLight.shadow.normalBias = 0.35;
    scene.add(sunLight);
    scene.add(sunLight.target);

    this.hemi = new T.HemisphereLight(new T.Color(...sky.hemiSky), new T.Color(...sky.ground), sky.hemiI);
    scene.add(this.hemi);

    this.cZen = new T.Color(...sky.zenith);
    this.cHor = horizon.clone();
    this.cZenSp = new T.Color(0.004, 0.006, 0.014);
    this.cHorSp = new T.Color(0.01, 0.013, 0.024);
    this.sunSize0 = this.skyMat.uniforms.sunSize.value;
    this.skyK = -1;

    // Terreno com normais suaves, UVs mundiais, microdetalhe procedural + bump-map e recebimento de sombras
    const n = SURF_SEG + 1;
    const pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 3), uvs = new Float32Array(n * n * 2);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const o = (j * n + i) * 3;
        pos[o] = (i - SURF_SEG / 2) * SURF_STEP;
        pos[o + 2] = (j - SURF_SEG / 2) * SURF_STEP;
        nor[o + 1] = 1;
      }
    }
    const idx = new Uint32Array(SURF_SEG * SURF_SEG * 6);
    let q = 0;
    for (let j = 0; j < SURF_SEG; j++) {
      for (let i = 0; i < SURF_SEG; i++) {
        const a = j * n + i, b = a + 1, c = a + n, dd = c + 1;
        idx[q++] = a; idx[q++] = c; idx[q++] = dd;
        idx[q++] = a; idx[q++] = dd; idx[q++] = b;
      }
    }
    const tg = (this.tGeo = new T.BufferGeometry());
    tg.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
    tg.setAttribute('normal', new T.BufferAttribute(nor, 3).setUsage(T.DynamicDrawUsage));
    tg.setAttribute('color', new T.BufferAttribute(col, 3).setUsage(T.DynamicDrawUsage));
    tg.setAttribute('uv', new T.BufferAttribute(uvs, 2).setUsage(T.DynamicDrawUsage));
    tg.setIndex(new T.BufferAttribute(idx, 1));

    const icy = p.typeKey === 'gelado' || p.typeKey === 'cristalino';
    this.detailTex = new T.CanvasTexture(this.makeDetailTex(p));
    this.detailTex.wrapS = this.detailTex.wrapT = T.RepeatWrapping;
    this.detailTex.anisotropy = 4;

    this.terrain = new T.Mesh(tg, new T.MeshStandardMaterial({
      vertexColors: true,
      map: this.detailTex,
      roughness: icy ? 0.36 : 0.88,
      metalness: p.typeKey === 'cristalino' ? 0.22 : 0.04,
    }));
    this.terrain.receiveShadow = true;
    this.terrain.frustumCulled = false;
    {
      // mesma cor natural, variação larga, rocha e relevo fino dos anéis: sem emenda visível entre os dois
      const tm = this.terrain.material, GU = this.ensureGroundU();
      this.tileU = { uTileC: { value: new T.Vector2() }, uTileHalf: { value: SURF_SIZE / 2 }, uDuneK: { value: 0 } };
      const TU = this.tileU;
      tm.extensions = { derivatives: true };
      tm.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, GU, TU);
        sh.vertexShader = 'varying vec2 vFlat; varying float vWet; varying vec3 vUpV; varying float vHgt;\n' + sh.vertexShader
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            vFlat = (modelMatrix * vec4(transformed, 1.0)).xz; vWet = 60.0; vHgt = transformed.y;
            vUpV = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));`);
        sh.fragmentShader = 'varying vec2 vFlat; uniform vec2 uTileC; uniform float uTileHalf;\n' + sh.fragmentShader
          .replace('#include <common>', '#include <common>\n' + GROUND_DETAIL_GLSL)
          .replace('void main() {', `void main() {
  // a borda do ladrilho se desfaz em manchas irregulares sobre o anel de baixo: nada de quadrado
  {
    float tEdge = max(abs(vFlat.x - uTileC.x), abs(vFlat.y - uTileC.y)) / uTileHalf;
    float tFade = smoothstep(0.72, 0.97, tEdge);
    if (tFade > 0.0 && tFade > gN(vFlat / 90.0) * 0.75 + gN(vFlat / 30.0 + 5.0) * 0.25) discard;
  }`)
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  groundDetail(normal, diffuseColor.rgb);');
      };
      tm.customProgramCacheKey = () => 'tileG10';
    }
    scene.add(this.terrain);

    // Anel de horizonte distante para nunca mostrar borda do terreno em grandes altitudes
    const skCol = this.pal(0.45).map(v => v / 255);
    const skGeo = new T.RingGeometry(SURF_SIZE * 0.48, 3200, 48, 1);
    skGeo.rotateX(-Math.PI / 2);
    this.skirt = new T.Mesh(skGeo, new T.MeshLambertMaterial({ color: new T.Color(...skCol) }));
    this.skirt.frustumCulled = false;
    scene.add(this.skirt);

    this.hs = null;
    this.gcx = this.gcy = 0;

    // Oceano, lava ou ácido com shader animado customizado!
    this.liquid = null;
    this.liqMat = null;
    const liq = this.spec.liquid;
    if (liq) {
      const g = new T.PlaneGeometry(SURF_SIZE * 2.4, SURF_SIZE * 2.4, 88, 88);
      g.rotateX(-Math.PI / 2);
      const kindNum = liq.kind === 'lava' ? 1 : liq.kind === 'acid' ? 2 : 0;
      const baseC = p.typeKey === 'exuberante' ? [0.12, 0.55, 0.64] : [0.1, 0.42, 0.68];
      const deepC = p.typeKey === 'exuberante' ? [0.03, 0.19, 0.3] : [0.02, 0.12, 0.28];
      this.liqMat = new T.ShaderMaterial({
        uniforms: {
          time: { value: 0 }, kind: { value: kindNum },
          baseCol: { value: new T.Color(...baseC) },
          // mesma cor de fundo da água dos anéis (em sRGB: a cena converte os uniformes para linear)
          deepCol: { value: liq.kind === 'water' ? (this.ensureGroundU(), new T.Color(...this.deepSRGB.map(v => v / 255))) : new T.Color(...deepC) },
          sunDir: { value: this.sunDir },
          sunCol: { value: new T.Color(...sky.sun) },
          fogColor: { value: scene.fog.color },
          fogNear: { value: scene.fog.near },
          fogFar: { value: scene.fog.far },
          uQc: this.curveU.uQc, uRc: this.curveU.uRc,
          liqC: { value: new T.Vector2() }, liqHalf: { value: SURF_SIZE / 2 }, skyCol: this.ensureGroundU().uSky,
          uDepth: { value: this.depthTex(null) }, uDepthC: { value: new T.Vector2() }, uDepthSize: { value: SURF_SIZE },
        },
        vertexShader: LIQUID_VERT, fragmentShader: LIQUID_FRAG,
        transparent: true,
      });
      this.liquid = new T.Mesh(g, this.liqMat);
      this.liquid.frustumCulled = false;
      this.liquid.renderOrder = 1; // sempre antes da camada de nuvens
      scene.add(this.liquid);
    }

    // Objetos espalhados (instanciados com projeção de sombras)
    this.inst = {};
    const P = this.props;
    const addInst = (key, geo, mat, cap, colored, shadow = true) => {
      const im = new T.InstancedMesh(geo, mat, cap);
      im.frustumCulled = false;
      im.castShadow = shadow;
      im.receiveShadow = shadow;
      if (colored) {
        for (let i = 0; i < cap; i++) im.setColorAt(i, this.col.set(0xffffff));
        im.instanceColor.needsUpdate = true;
      }
      im.count = 0;
      scene.add(im);
      this.inst[key] = im;
    };
    {
      // pedra: esfera mais fina deformada em três escalas, achatada e com faces de quebra (não um poliedro de 80 faces)
      const g = new T.IcosahedronGeometry(1, 3);
      const pa = g.attributes.position, N = makeNoise(p.seed + 5);
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
        let k = 0.72 + N.noise3(x * 1.3 + 3, y * 1.3, z * 1.3) * 0.5 + (N.noise3(x * 3.7, y * 3.7 + 9, z * 3.7) - 0.5) * 0.22 + (N.noise3(x * 9, y * 9, z * 9 + 4) - 0.5) * 0.06;
        // faces de quebra: planos que cortam a pedra
        const cut = Math.max(0, x * 0.6 + y * 0.5 - 0.55) + Math.max(0, -z * 0.7 + y * 0.3 - 0.6);
        k -= cut * 0.6;
        pa.setXYZ(i, x * k, Math.max(y * k * 0.72, -0.35), z * k);
      }
      g.computeVertexNormals();
      addInst('rock', g, new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), 1100, true);
    }
    if (P.tree) {
      const tg2 = new T.CylinderGeometry(0.18, 0.36, 1, 7);
      tg2.translate(0, 0.5, 0);
      addInst('trunk', tg2, new T.MeshStandardMaterial({ color: 0x4d3626, flatShading: true, roughness: 0.9 }), 1100, false);
      // copa: bolhas de folhagem (esfera deformada em duas escalas), sombreado liso
      const cg = new T.IcosahedronGeometry(1, 2), ca = cg.attributes.position, CN = makeNoise(p.seed + 23);
      for (let i = 0; i < ca.count; i++) {
        const x = ca.getX(i), y = ca.getY(i), z = ca.getZ(i);
        const k = 0.82 + (CN.noise3(x * 2.2 + 1, y * 2.2, z * 2.2) - 0.5) * 0.45 + (CN.noise3(x * 6, y * 6 + 3, z * 6) - 0.5) * 0.12;
        ca.setXYZ(i, x * k, y * k * (y < 0 ? 0.7 : 1), z * k);
      }
      cg.computeVertexNormals();
      addInst('crown', cg, new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), 1600, true);
      this.treePal = p.typeKey === 'exuberante'
        ? [[36, 118, 52], [62, 152, 56], [28, 96, 68], [72, 162, 96], [38, 134, 118]]
        : [[58, 134, 72], [82, 154, 62], [48, 115, 92]];
    }
    if (P.glow) {
      const sg = new T.CylinderGeometry(0.06, 0.1, 1, 6);
      sg.translate(0, 0.5, 0);
      addInst('stalk', sg, new T.MeshStandardMaterial({ color: 0x3a5e62, roughness: 0.75 }), 550, false, false);
      addInst('cap', new T.SphereGeometry(1, 12, 6, 0, TAU, 0, Math.PI / 1.8), new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0x3890b8, emissiveIntensity: 1.15, roughness: 0.35 }), 550, true, false);
    }
    if (P.crystal) {
      const cg = new T.CylinderGeometry(0.05, 0.85, 1, 6);
      cg.translate(0, 0.5, 0);
      addInst('crystal', cg, new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0x482688, emissiveIntensity: 0.78, flatShading: true, roughness: 0.14, metalness: 0.35, transparent: true, opacity: 0.93 }), 950, true);
      this.crysPal = [[165, 120, 255], [90, 220, 240], [230, 210, 255], [120, 95, 235]];
    }
    if (P.spire) {
      const g = new T.ConeGeometry(1, 1, 6);
      g.translate(0, 0.5, 0);
      addInst('spire', g, new T.MeshStandardMaterial({ color: 0xd4ebff, flatShading: true, roughness: 0.25, metalness: 0.15 }), 450, false);
    }
    if (P.pillar) {
      // pilar de rocha erodido: camadas que avançam e recuam, topo irregular
      const g = new T.CylinderGeometry(0.75, 1.05, 1, 14, 10);
      g.translate(0, 0.5, 0);
      const pa = g.attributes.position, N = makeNoise(p.seed + 11);
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), a = Math.atan2(z, x);
        const layer = Math.sin(y * 22 + N.noise3(a, y * 3, 1) * 3) * 0.06;
        const k = 1 + layer + (N.noise3(Math.cos(a) * 2, y * 4, Math.sin(a) * 2) - 0.5) * 0.35;
        pa.setXYZ(i, x * k, y > 0.99 ? 1 - N.noise3(x * 3, 2, z * 3) * 0.12 : y, z * k);
      }
      g.computeVertexNormals();
      addInst('pillar', g, new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), 300, true);
    }
    if (P.vent) {
      const g = new T.ConeGeometry(1, 1, 8);
      g.translate(0, 0.5, 0);
      const vc = p.typeKey === 'gelado' ? 0x8fb4d8 : 0x241a16;
      const mc = p.typeKey === 'toxico' ? 0xd8e65a : p.typeKey === 'gelado' ? 0x9fe8ff : 0xff7a2a;
      addInst('vent', g, new T.MeshStandardMaterial({ color: vc, flatShading: true, roughness: 0.9 }), 180, false);
      addInst('magma', new T.SphereGeometry(1, 10, 6), new T.MeshBasicMaterial({ color: mc }), 180, false, false);
    }

    // Nave Andorinha em voo atmosférico / pousada
    const shipG = (this.ship = new T.Group());
    const body = Flight.buildShip().root;
    body.position.set(0, FL.CLEAR, 0);
    this.rearFlames = [];
    shipG.add(body);
    this.shipBody = body;
    const own = (this.own = new T.Group());
    this.gear = new T.Group();
    own.add(this.gear);
    const legMat = new T.MeshStandardMaterial({ color: 0x3a4560, metalness: 0.5, roughness: 0.5 });
    const legGeo = new T.CylinderGeometry(0.14, 0.2, 2, 6);
    legGeo.translate(0, 1, 0);
    for (const [lx, lz] of [[4, 0], [-3.5, -3.6], [-3.5, 3.6]]) {
      const leg = new T.Mesh(legGeo, legMat);
      leg.position.set(lx, -0.1, lz);
      this.gear.add(leg);
    }
    const jet = new T.ConeGeometry(1, 1, 14, 1, true);
    jet.rotateX(Math.PI);
    jet.translate(0, -0.5, 0);
    this.jet = new T.Mesh(jet, new T.MeshBasicMaterial({ color: 0xffaa50, blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide }));
    this.jet.position.y = 1.4;
    own.add(this.jet);
    this.jetGlow = R3.sprite(0xffb547, 14, 0.8);
    this.jetGlow.position.y = 0.5;
    own.add(this.jetGlow);
    this.plasma = R3.sprite(0xff8a3c, 30, 0);
    this.plasma.position.set(2, 0.5, 0);
    own.add(this.plasma);
    const pcGeo = new T.ConeGeometry(1, 1, 14, 1, true);
    pcGeo.translate(0, 0.5, 0);
    pcGeo.rotateZ(Math.PI / 2);
    this.plasmaCone = new T.Mesh(pcGeo, new T.MeshBasicMaterial({ color: 0xffb060, blending: T.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide }));
    this.plasmaCone.position.set(-9, 1.4, 0);
    own.add(this.plasmaCone);
    this.plasmaLight = new T.PointLight(0xff9a4a, 0, 110);
    this.plasmaLight.position.set(0, 4, 0);
    own.add(this.plasmaLight);
    const rGeo = new T.RingGeometry(0.55, 1, 48);
    rGeo.rotateX(-Math.PI / 2);
    this.ring = new T.Mesh(rGeo, new T.MeshBasicMaterial({ color: 0xcbb27a, blending: T.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide }));
    this.ring.visible = false;
    scene.add(this.ring);
    shipG.add(own);
    shipG.rotation.y = -s.shipA;
    scene.add(shipG);
    this.fixedColliders = [{ x: s.shipX, y: s.shipY, r: 6 }];

    this.buildAstronaut();
    this.buildSamples(s);
    if (s.missionPod) this.buildMissionPod(s);
    if (s.ruins) this.buildRuins(s);
    if (s.fauna.length) this.buildFauna(s);
    if (s.fliers.length) this.buildFliers(s);
    this.buildWeather(p, d);
    this.buildSparks();
    // Tudo o que é da região de pouso fica num grupo que só aparece com a superfície presa ao globo
    this.groundG = new T.Group();
    for (const o of scene.children.filter(o => !o.isLight && o !== shipG && o !== sunLight.target && o !== this.spk && o !== this.skyDome)) this.groundG.add(o);
    scene.add(this.groundG);
    this.groundOn = true;
  },

  buildAstronaut() {
    const T = THREE;
    const g = new T.Group();
    const suit = new T.MeshStandardMaterial({ color: 0xe8ecf2, roughness: 0.55, metalness: 0.08 });
    const dark = new T.MeshStandardMaterial({ color: 0x262e40, roughness: 0.65 });
    const amber = new T.MeshStandardMaterial({ color: 0xffb547, emissive: 0xffb547, emissiveIntensity: 0.55 });
    const visor = new T.MeshStandardMaterial({ color: 0x0a1828, metalness: 0.92, roughness: 0.12, emissive: 0x6fe3ff, emissiveIntensity: 0.35 });
    const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, parent = g) => {
      const m = new T.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    const sph = new T.SphereGeometry(1, 16, 12);
    add(new T.CylinderGeometry(0.3, 0.27, 0.66, 12), suit, 0, 1.08, 0);
    add(sph, suit, 0, 0.74, 0, 0.29, 0.17, 0.25);
    add(sph, suit, 0, 1.62, 0, 0.26, 0.26, 0.26);
    add(sph, visor, 0.11, 1.63, 0, 0.18, 0.15, 0.2);
    // Mochila de suporte vital + bocais duplos do Propulsor EVA Jetpack
    add(new T.BoxGeometry(0.25, 0.52, 0.44), dark, -0.29, 1.12, 0);
    for (const nz of [-0.14, 0.14]) {
      add(new T.CylinderGeometry(0.045, 0.07, 0.14, 8), dark, -0.34, 0.82, nz);
    }
    add(new T.BoxGeometry(0.05, 0.08, 0.3), amber, 0.29, 1.2, 0);

    // Chamas azuis dos bocais do Jetpack (visíveis durante voo EVA em solo)
    const jCone = new T.ConeGeometry(0.08, 0.55, 8, 1, true);
    jCone.rotateX(Math.PI);
    jCone.translate(0, -0.27, 0);
    const jMat = new T.MeshBasicMaterial({ color: 0x6fe3ff, blending: T.AdditiveBlending, transparent: true, opacity: 0.85, depthWrite: false, side: T.DoubleSide });
    this.evaFlames = new T.Group();
    for (const nz of [-0.14, 0.14]) {
      const jf = new T.Mesh(jCone, jMat);
      jf.position.set(-0.34, 0.76, nz);
      this.evaFlames.add(jf);
    }
    this.evaFlames.visible = false;
    g.add(this.evaFlames);

    const limb = (y, z, w, len, mat) => {
      const pivot = new T.Group();
      pivot.position.set(0, y, z);
      const geo = new T.BoxGeometry(w, len, w);
      geo.translate(0, -len / 2, 0);
      const m = new T.Mesh(geo, mat);
      m.castShadow = true;
      pivot.add(m);
      g.add(pivot);
      return pivot;
    };
    this.legs = [limb(0.72, 0.13, 0.17, 0.72, suit), limb(0.72, -0.13, 0.17, 0.72, suit)];
    this.arms = [limb(1.36, 0.38, 0.13, 0.6, suit), limb(1.36, -0.38, 0.13, 0.6, suit)];
    for (const leg of this.legs) add(new T.BoxGeometry(0.28, 0.12, 0.2), dark, 0.04, -0.68, 0, 1, 1, 1, leg);
    this.astro = g;
    this.scene.add(g);
    const sg = new T.CircleGeometry(0.55, 18);
    sg.rotateX(-Math.PI / 2);
    this.shadow = new T.Mesh(sg, new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    this.scene.add(this.shadow);
  },

  buildSamples(s) {
    const T = THREE;
    const core = new T.OctahedronGeometry(0.45, 0);
    const beam = new T.CylinderGeometry(0.1, 0.1, 44, 6, 1, true);
    beam.translate(0, 22, 0);
    const colors = { geo: 0x6fe3ff, bio: 0x7be3a0, relic: 0xb48cff };
    for (const m of s.samples) {
      const g = new T.Group();
      const c = colors[m.kind];
      m.core = new T.Mesh(core, new T.MeshBasicMaterial({ color: c }));
      m.core.scale.set(1, 1.5, 1);
      g.add(m.core);
      g.add(new T.Mesh(beam, new T.MeshBasicMaterial({ color: c, blending: T.AdditiveBlending, transparent: true, opacity: m.kind === 'relic' ? 0.42 : 0.26, depthWrite: false, fog: false })));
      g.add(R3.sprite(c, m.kind === 'relic' ? 6.5 : 3.8, 0.9));
      m.group = g;
      g.visible = !m.got;
      this.scene.add(g);
    }
  },

  // Sonda Científica / Cápsula Perdida da Guilda (Missão de Expedição Planetária)
  buildMissionPod(s) {
    const T = THREE, P = s.missionPod, h = this.spec.height(P.x, P.y);
    const g = new T.Group();
    g.position.set(P.x, h, P.y);
    const metal = new T.MeshStandardMaterial({ color: 0xd6e0f0, metalness: 0.65, roughness: 0.35 });
    const dark = new T.MeshStandardMaterial({ color: 0x26324a, metalness: 0.6, roughness: 0.5 });
    const solar = new T.MeshStandardMaterial({ color: 0x163868, metalness: 0.5, roughness: 0.25, emissive: 0x0a2244 });

    const body = new T.Mesh(new T.CylinderGeometry(1.1, 1.45, 2.2, 12), metal);
    body.position.y = 1.05;
    body.rotation.z = 0.16;
    body.castShadow = true;
    g.add(body);
    const cap = new T.Mesh(new T.SphereGeometry(1.1, 14, 10, 0, TAU, 0, Math.PI / 2), dark);
    cap.position.set(-0.18, 2.1, 0);
    cap.rotation.z = 0.16;
    g.add(cap);
    for (const sgn of [-1, 1]) {
      const wing = new T.Mesh(new T.BoxGeometry(2.6, 0.08, 1.1), solar);
      wing.position.set(sgn * 2.1, 1.3 + sgn * 0.2, 0);
      wing.rotation.z = 0.16 + sgn * 0.12;
      wing.castShadow = true;
      g.add(wing);
    }
    const mast = new T.Mesh(new T.CylinderGeometry(0.06, 0.08, 2.2, 6), dark);
    mast.position.set(-0.3, 3.1, 0);
    g.add(mast);

    // Feixe luminoso esmeralda de socorro subindo 65 m no céu
    const beamG = new T.CylinderGeometry(0.18, 0.18, 65, 8, 1, true);
    beamG.translate(0, 32.5, 0);
    P.beam = new T.Mesh(beamG, new T.MeshBasicMaterial({ color: 0x7be3a0, blending: T.AdditiveBlending, transparent: true, opacity: 0.42, depthWrite: false, fog: false }));
    g.add(P.beam);
    P.beacon = R3.sprite(0x7be3a0, 5.5, 0.95);
    P.beacon.position.set(-0.3, 4.2, 0);
    g.add(P.beacon);

    P.group = g;
    this.fixedColliders.push({ x: P.x, y: P.y, r: 2.1 });
    this.scene.add(g);
  },

  buildRuins(s) {
    const T = THREE, R = s.ruins, H = this.spec.height;
    const rng = makeRng(hash32(this.seed, 31));
    const stone = new T.MeshStandardMaterial({ color: new T.Color(...mixRgb(this.pal(0.8), [150, 145, 135], 0.6).map(v => v / 255)), flatShading: true, roughness: 0.88 });
    const glyph = new T.MeshStandardMaterial({ color: 0x15121c, emissive: 0xb48cff, emissiveMap: R3.tGlyph, emissiveIntensity: 1.3, roughness: 0.35, metalness: 0.55 });
    const g = new T.Group();
    const box = (w, h, d, x, y, mat = stone, ry = 0, rz = 0) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
      m.position.set(x, H(x, y) + h / 2 - 0.8, y);
      m.rotation.set(0, ry, rz);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const base = H(R.x, R.y);
    [[15, 2.4], [10.6, 2.4], [6.4, 2.4]].forEach(([w, h], i) => {
      const m = new T.Mesh(new T.BoxGeometry(w, h, w), stone);
      m.position.set(R.x, base - 0.8 + h / 2 + i * h, R.y);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    });
    const ob = new T.Mesh(new T.BoxGeometry(1.7, 12, 1.7), glyph);
    ob.position.set(R.x, base - 0.8 + 3 * 2.4 + 6.0, R.y);
    ob.castShadow = true;
    g.add(ob);
    this.obelisk = ob;
    // Anel energético flutuante em torno do obelisco
    this.ruinRing = new T.Mesh(new T.TorusGeometry(3.4, 0.08, 8, 48), new T.MeshBasicMaterial({ color: 0xb48cff, transparent: true, opacity: 0.75 }));
    this.ruinRing.position.set(R.x, base + 11.5, R.y);
    this.ruinRing.rotation.x = Math.PI / 2;
    g.add(this.ruinRing);

    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU, x = R.x + Math.cos(a) * 18, y = R.y + Math.sin(a) * 18;
      if (rng.chance(0.28)) {
        const m = box(1.6, 1.6, rng.range(6, 9), x, y, stone, -a + rng.range(-0.4, 0.4));
        m.position.y = H(x, y) + 0.3;
      } else {
        box(1.6, rng.range(5, 11.5), 1.6, x, y, stone, rng.range(0, 1), rng.range(-0.08, 0.08));
        this.fixedColliders.push({ x, y, r: 1.2 });
      }
    }
    for (const sgn of [1, -1]) {
      const ax = R.x + sgn * 30, ay = R.y + rng.range(-6, 6);
      for (const o of [-3, 3]) {
        box(1.4, 7, 1.4, ax, ay + o);
        this.fixedColliders.push({ x: ax, y: ay + o, r: 1.1 });
      }
      const top = new T.Mesh(new T.BoxGeometry(1.6, 1.4, 8.6), stone);
      top.position.set(ax, Math.max(H(ax, ay - 3), H(ax, ay + 3)) + 6.9, ay);
      top.castShadow = true;
      g.add(top);
    }
    this.fixedColliders.push({ x: R.x, y: R.y, r: 7.6 });
    this.scene.add(g);
  },

  buildFauna(s) {
    const T = THREE;
    const sph = new T.SphereGeometry(1, 14, 10);
    const legGeo = new T.BoxGeometry(0.12, 0.9, 0.12);
    legGeo.translate(0, -0.45, 0);
    for (const f of s.fauna) {
      const mat = new T.MeshStandardMaterial({ color: new T.Color(...f.color.map(v => v / 255)), roughness: 0.55 });
      const dark = new T.MeshStandardMaterial({ color: new T.Color(...f.color.map(v => v / 510)), roughness: 0.8 });
      const g = new T.Group();
      const body = new T.Mesh(sph, mat);
      body.scale.set(1.25, 0.52, 0.68);
      body.castShadow = true;
      g.add(body);
      const crest = new T.Mesh(new T.ConeGeometry(0.18, 0.7, 5), dark);
      crest.position.set(0.3, 0.6, 0);
      crest.rotation.z = 0.4;
      g.add(crest);
      const head = new T.Mesh(sph, mat);
      head.scale.set(0.4, 0.33, 0.33);
      head.position.set(1.22, 0.22, 0);
      g.add(head);
      for (const z of [-0.11, 0.11]) {
        const eye = new T.Mesh(sph, new T.MeshBasicMaterial({ color: 0xffe6a0 }));
        eye.scale.setScalar(0.065);
        eye.position.set(1.54, 0.31, z);
        g.add(eye);
      }
      f.legs = [];
      for (let i = 0; i < 6; i++) {
        const leg = new T.Group();
        leg.position.set(-0.7 + (i % 3) * 0.7, -0.2, i < 3 ? 0.42 : -0.42);
        leg.add(new T.Mesh(legGeo, dark));
        g.add(leg);
        f.legs.push(leg);
      }
      g.scale.setScalar(f.size);
      f.g = g;
      this.scene.add(g);
    }
  },

  // Arraias voadoras alienígenas planando em bandos pelo céu
  buildFliers(s) {
    const T = THREE;
    const wingGeo = new T.BoxGeometry(1.1, 0.08, 2.2);
    wingGeo.translate(0, 0, 1.1);
    for (const fl of s.fliers) {
      const g = new T.Group();
      const mat = new T.MeshStandardMaterial({
        color: new T.Color(...fl.color.map(v => v / 255)),
        emissive: new T.Color(...fl.color.map(v => v / 900)),
        roughness: 0.45,
      });
      const core = new T.Mesh(new T.SphereGeometry(0.65, 12, 8), mat);
      core.scale.set(1.8, 0.35, 0.7);
      g.add(core);
      const tail = new T.Mesh(new T.ConeGeometry(0.12, 2.4, 6), mat);
      tail.rotation.z = Math.PI / 2;
      tail.position.x = -1.9;
      g.add(tail);
      const wL = new T.Group(), wR = new T.Group();
      const mL = new T.Mesh(wingGeo, mat);
      const mR = new T.Mesh(wingGeo, mat);
      mR.scale.z = -1;
      wL.add(mL); wR.add(mR);
      g.add(wL, wR);
      g.scale.setScalar(fl.size);
      fl.g = g; fl.wL = wL; fl.wR = wR;
      this.scene.add(g);
    }
  },

  buildWeather(p, d) {
    const T = THREE;
    const lush = p.typeKey === 'exuberante' || d.life === 'flora' || d.life === 'fauna';
    const W = {
      gelado: [[0.9, 0.95, 1], [0.9, -1.7, 0.4], 0.12, 1200],
      desertico: [[0.58, 0.44, 0.3], [5.5, 0.3, 1.6], 0.085, 800],
      vulcanico: [[1, 0.45, 0.15], [0.4, 1.9, 0.3], 0.11, 700],
      toxico: [[0.52, 0.58, 0.2], [0.3, -4.2, 0.2], 0.065, 950],
      cristalino: [[0.65, 0.52, 1], [0, 0.24, 0], 0.075, 550],
    }[p.typeKey] || (lush ? [[0.42, 0.92, 0.72], [0.2, 0.42, 0.1], 0.095, 600] : [[0.32, 0.32, 0.35], [0.5, 0, 0.2], 0.05, 320]);
    const [color, vel, size, n] = W;
    const box = [64, 32, 64], pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = Math.random() * box[0]; pos[i * 3 + 1] = Math.random() * box[1]; pos[i * 3 + 2] = Math.random() * box[2]; }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    this.wxMat = new T.ShaderMaterial({
      uniforms: {
        center: { value: new T.Vector3() }, box: { value: new T.Vector3(...box) }, vel: { value: new T.Vector3(...vel) },
        time: { value: 0 }, size: { value: size }, pxScale: { value: this.focal }, color: { value: new T.Color(...color) },
      },
      vertexShader: SURF_WX_VERT, fragmentShader: SURF_WX_FRAG, blending: T.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.weather = new T.Points(g, this.wxMat);
    this.weather.frustumCulled = false;
    this.scene.add(this.weather);
    this.wxCol0 = new T.Color(...color);
  },

  buildClouds(s, rng) {
    const T = THREE;
    this.cloudAlt = CLOUD_ALT;
    const g = (this.clouds = new T.Group());
    const tint = new T.Color(...mixRgb([255, 255, 255], this.sky.horizon.map(v => v * 255), 0.35).map(v => v / 255));
    for (let i = 0; i < 38; i++) {
      const m = new T.SpriteMaterial({ map: R3.tGlow, color: tint, transparent: true, opacity: rng.range(0.32, 0.64), depthWrite: false, fog: true, rotation: rng.range(0, TAU) });
      const sp = new T.Sprite(m);
      sp.position.set(s.shipX + rng.range(-850, 850), this.cloudAlt + rng.range(-28, 28), s.shipY + rng.range(-850, 850));
      sp.scale.set(rng.range(200, 460), rng.range(40, 88), 1);
      g.add(sp);
    }
    this.scene.add(g);
  },

  buildSparks() {
    const T = THREE, N = (this.spkN = 360);
    const g = new T.BufferGeometry();
    this.spkPos = new Float32Array(N * 3);
    this.spkVel = new Float32Array(N * 3);
    this.spkCol = new Float32Array(N * 3);
    this.spkSize = new Float32Array(N);
    this.spkAlp = new Float32Array(N);
    this.spkLife = new Float32Array(N);
    this.spkMax = new Float32Array(N);
    this.spkI = 0;
    g.setAttribute('position', new T.BufferAttribute(this.spkPos, 3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('color', new T.BufferAttribute(this.spkCol, 3).setUsage(T.DynamicDrawUsage));
    g.setAttribute('size', new T.BufferAttribute(this.spkSize, 1).setUsage(T.DynamicDrawUsage));
    g.setAttribute('alpha', new T.BufferAttribute(this.spkAlp, 1).setUsage(T.DynamicDrawUsage));
    this.spkMat = new T.ShaderMaterial({
      uniforms: { pxScale: { value: this.focal || 500 } },
      vertexShader: POINT_VERT, fragmentShader: POINT_FRAG,
      blending: T.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.spk = new T.Points(g, this.spkMat);
    this.spk.frustumCulled = false;
    this.scene.add(this.spk);
  },

  spawnSpk(x, y, z, vx, vy, vz, life, size, r, g_, b) {
    const i = (this.spkI = (this.spkI + 1) % this.spkN);
    this.spkPos[i * 3] = x; this.spkPos[i * 3 + 1] = y; this.spkPos[i * 3 + 2] = z;
    this.spkVel[i * 3] = vx; this.spkVel[i * 3 + 1] = vy; this.spkVel[i * 3 + 2] = vz;
    this.spkCol[i * 3] = r; this.spkCol[i * 3 + 1] = g_; this.spkCol[i * 3 + 2] = b;
    this.spkSize[i] = size;
    this.spkLife[i] = this.spkMax[i] = life;
    this.spkAlp[i] = 1;
  },

  updateSparks(dt) {
    for (let i = 0; i < this.spkN; i++) {
      if (this.spkLife[i] <= 0) { this.spkAlp[i] = 0; continue; }
      this.spkLife[i] -= dt;
      this.spkAlp[i] = Math.max(0, this.spkLife[i] / this.spkMax[i]);
      this.spkPos[i * 3] += this.spkVel[i * 3] * dt;
      this.spkPos[i * 3 + 1] += this.spkVel[i * 3 + 1] * dt;
      this.spkPos[i * 3 + 2] += this.spkVel[i * 3 + 2] * dt;
      this.spkVel[i * 3 + 1] += 18 * dt;
    }
    const at = this.spk.geometry.attributes;
    at.position.needsUpdate = at.color.needsUpdate = at.size.needsUpdate = at.alpha.needsUpdate = true;
  },

  dustBurst() {
    const s = G.surface;
    s.ringT = 0.001;
    const g = this.groundAt(s.shipX, s.shipY);
    this.ring.position.set(s.shipX, g + 0.4, s.shipY);
    const c = this.color(s.shipX, s.shipY, g, 0);
    this.ring.material.color.setRGB(Math.min(1, c[0] / 180), Math.min(1, c[1] / 180), Math.min(1, c[2] / 180));
    for (let i = 0; i < 28; i++) {
      const a = Math.random() * TAU, sp = 7 + Math.random() * 18;
      this.spawnSpk(s.shipX + Math.cos(a) * 2.5, g + 1.2, s.shipY + Math.sin(a) * 2.5,
        Math.cos(a) * sp, 2 + Math.random() * 7, Math.sin(a) * sp,
        0.7 + Math.random() * 0.8, 2.4, Math.min(1, c[0] / 200), Math.min(1, c[1] / 200), Math.min(1, c[2] / 200));
    }
  },

  applySky() {
    const s = G.surface;
    if (!s || !this.skyMat || !this.scene.fog) return;
    const k = clamp((s.shipZ - SKY_T0) / (SKY_T1 - SKY_T0), 0, 1);
    if (k === this.skyK) return;
    this.skyK = k;
    const u = this.skyMat.uniforms;
    u.zenith.value.copy(this.cZen).lerp(this.cZenSp, k);
    u.horizon.value.copy(this.cHor).lerp(this.cHorSp, k);
    u.stars.value = lerp(this.sky.stars, 1, k);
    u.haze.value = lerp(this.sky.haze, 0.02, k);
    u.sunSize.value = this.sunSize0 * (1 - k * 0.5);
    const f = this.scene.fog;
    f.color.copy(this.cHor).lerp(this.cHorSp, k);
    f.near = lerp(this.sky.fogNear, 700, k);
    f.far = lerp(this.sky.fogFar, 3000, k);
    if (this.liqMat) {
      this.liqMat.uniforms.fogColor.value.copy(f.color);
      this.liqMat.uniforms.fogNear.value = f.near;
      this.liqMat.uniforms.fogFar.value = f.far;
    }
    if (this.auroraMat) this.auroraMat.uniforms.fade.value = 1 - k * 0.6;
    this.hemi.intensity = lerp(this.sky.hemiI, 0.1, k);
    if (this.wxMat) this.wxMat.uniforms.color.value.copy(this.wxCol0).multiplyScalar(1 - k * 0.85);
  },

  resize() {
    if (!this.camera) return;
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.focal = (h * Math.min(2, window.devicePixelRatio || 1)) / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
    if (this.wxMat) this.wxMat.uniforms.pxScale.value = this.focal;
    if (this.spkMat) this.spkMat.uniforms.pxScale.value = this.focal;
  },

  setFov(f) {
    const cam = this.camera;
    if (!cam || Math.abs(cam.fov - f) < 0.01) return;
    cam.fov = f;
    cam.updateProjectionMatrix();
    this.focal = (window.innerHeight * Math.min(2, window.devicePixelRatio || 1)) / 2 / Math.tan((f * Math.PI) / 360);
    if (this.wxMat) this.wxMat.uniforms.pxScale.value = this.focal;
    if (this.spkMat) this.spkMat.uniforms.pxScale.value = this.focal;
  },

  dispose() {
    const keep = new Set([R3.tGlow, R3.tFlare, R3.tHalo, R3.tBeam, R3.tGlyph]);
    if (this.ship && this.shipBody) this.ship.remove(this.shipBody);
    this.scene.traverse(o => {
      if (o.geometry && !o.isSprite && !R3.shared.has(o.geometry)) o.geometry.dispose();
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats) {
        if (m.map && !keep.has(m.map)) m.map.dispose();
        if (m.bumpMap && !keep.has(m.bumpMap) && m.bumpMap !== m.map) m.bumpMap.dispose();
        m.dispose();
      }
    });
    this.scene = null;
    this.building = null;
    this.obelisk = null;
    this.ruinRing = null;
    this.hs = null;
    this.inst = null;
    this.wxMat = null;
    this.skyMat = null;
    this.skyBodies = null;
    this.auroraMat = null;
    this.liqMat = null;
    this.detailTex = null;
    this.sunLight = null;
    this.hemi = null;
    this.clouds = null;
    this.cloudAlt = null;
    this.spk = null;
    this.spkMat = null;
    this.plasma = null;
    this.plasmaCone = null;
    this.plasmaLight = null;
    this.ring = null;
    this.skirt = null;
    this.skyProto = null;
    this.activeVents = [];
  },

  // ---- Simulação ----
  update(dt) {
    const s = G.surface;
    if (s.exiting) return; // saindo para o espaço: congela até a dissolução
    s.t += dt;
    G.warpFx = Math.max(0, G.warpFx - dt);
    G.flash = Math.max(0, G.flash - dt);
    G.veil = Math.max(0, G.veil - dt * 1.15);
    // orçamento de CPU por quadro para gerar terreno (menor em qualidades mais leves)
    if (Globe.locked) { const hi = Quality.level >= 2; this.pumpTerrain(hi ? 3 : 2); this.pumpRings(hi ? 2 : 1.2); }
    this.updateFauna(dt);
    this.updateFliers(dt);
    this.updateVents(dt);
    this.updateSkyTraffic(dt);

    s.shake = Math.max(0, s.shake - dt * 5);
    s.cloudWipe = Math.max(0, s.cloudWipe - dt * 1.7);
    s.cinemaCur = lerp(s.cinemaCur, s.cinema ? 1 : 0, 1 - Math.exp(-dt * 3));
    if (s.phase !== 'entry') s.entryHeat = Math.max(0, s.entryHeat - dt * 2.2);
    if (s.phase !== 'entry' && s.phase !== 'takeoff' && s.pitchOv !== 0) {
      s.pitchOv = Math.abs(s.pitchOv) < 0.02 ? 0 : s.pitchOv * Math.exp(-dt * 5);
    }

    // caçada da Casa Dorn (Tarsa, depois da confissão de Varga)
    Hunter.maybeStart(s);
    if (Hunter.on) Hunter.update(dt);
    if (s.phase === 'flight') { s.flightT += dt; Flight.update(dt); return; }
    if (s.phase === 'descent' || s.phase === 'liftoff') { this.updateGear(dt); return; }
    if (s.phase === 'elevator') { this.updateElevator(dt); return; }
    if (s.phase === 'catapult') { this.updateCatapult(dt); return; }

    const inp = G.input, d = s.d;
    const lv = this.level, liq = this.spec.liquid;
    const stick = inp.stickAngle !== null && inp.stickMag > 0.2;
    let mx = 0, my = 0;
    if (stick) {
      s.a += clamp(angleDiff(s.a, inp.stickAngle), -9 * dt, 9 * dt);
      const m = clamp((inp.stickMag - 0.2) / 0.6, 0, 1);
      mx = Math.cos(inp.stickAngle) * m;
      my = Math.sin(inp.stickAngle) * m;
    } else {
      if (inp.left) s.a -= 2.6 * dt;
      if (inp.right) s.a += 2.6 * dt;
      const f = (inp.thrust ? 1 : 0) - (inp.brake ? 0.6 : 0);
      mx = Math.cos(s.a) * f;
      my = Math.sin(s.a) * f;
    }
    const moving = mx !== 0 || my !== 0;
    const swim = liq && liq.kind === 'water' && this.groundAt(s.x, s.y) < lv - 1.2;
    const walkMult = G.stats?.walkMult || 1;
    const speed = (swim ? 2.8 : inp.boost ? 10.4 : 5.7) * (s.jetting ? 1.22 : 1) * walkMult;
    const kAcc = 1 - Math.exp(-dt * (s.onGround || swim ? 10 : 2.2));
    s.vx = lerp(s.vx, mx * speed, kAcc);
    s.vy = lerp(s.vy, my * speed, kAcc);

    if (moving && !this.drag) s.yawOff *= Math.exp(-dt * 1.2);
    s.camYaw += angleDiff(s.camYaw, s.a + s.yawOff) * (1 - Math.exp(-dt * (stick ? 0.8 : 4)));
    R3.camYaw = s.camYaw;

    // Pulo + Propulsor EVA Jetpack ao manter Espaço segurado no ar!
    const jetCap = G.stats?.jetFuelMax || 100;
    if (inp.laser && !s.jumpHeld && (s.onGround || swim)) {
      s.vh = swim ? 3.2 : 5.6;
      s.onGround = false;
      s.jumpHeld = true;
    } else if (inp.laser && !s.onGround && !swim && s.jet > 2 && s.vh < 9.5) {
      s.jetting = true;
      const thrustAcc = 9.8 * d.g + 12.5;
      s.vh = Math.min(9.5, s.vh + thrustAcc * dt);
      s.jet = Math.max(0, s.jet - (34 * 100 / jetCap) * dt);
      if (Math.random() < 0.7) {
        const bx = s.x - Math.cos(s.a) * 0.34, by = s.y - Math.sin(s.a) * 0.34;
        this.spawnSpk(bx, s.h + 0.7, by, (Math.random() - 0.5) * 2, -8 - Math.random() * 4, (Math.random() - 0.5) * 2, 0.25, 1.5, 0.4, 0.88, 1);
      }
    } else {
      s.jetting = false;
    }
    if (!inp.laser) {
      s.jumpHeld = false;
      s.jetting = false;
    }
    if (s.onGround || !inp.laser) {
      s.jet = Math.min(100, s.jet + (s.onGround ? 52 : 16) * dt);
    }
    Sfx.setJetpack(s.jetting);

    const ox = s.x, oy = s.y, oldG = this.groundAt(ox, oy);
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    const step = Math.hypot(s.x - ox, s.y - oy);
    const ng = this.groundAt(s.x, s.y);
    if (step > 0 && s.onGround && ng - oldG > step * 1.65 + 0.08) {
      s.x = ox; s.y = oy;
      s.vx *= 0.3; s.vy *= 0.3;
    }
    for (const c of this.colliders) {
      const dx = s.x - c.x, dy = s.y - c.y, dd = Math.hypot(dx, dy), min = c.r + 0.35;
      if (dd < min && dd > 0.001) { s.x = c.x + (dx / dd) * min; s.y = c.y + (dy / dd) * min; }
    }

    const g = 9.8 * d.g;
    s.vh -= g * dt;
    s.h += s.vh * dt;
    let floor = this.groundAt(s.x, s.y);
    if (liq && liq.kind === 'water') floor = Math.max(floor, lv - 1.2);
    if (s.h <= floor) {
      if (!s.onGround && s.vh < -6.5) Sfx.noise(0.12, 0.12, 500);
      s.h = floor;
      s.vh = 0;
      s.onGround = true;
      s.jetting = false;
    } else if (s.h > floor + 0.05) {
      s.onGround = false;
    }

    const sp = Math.hypot(s.vx, s.vy);
    s.walk += sp * dt * 1.9;
    const sn = Math.sin(s.walk);
    if (s.onGround && sp > 1 && Math.sign(sn) !== Math.sign(s.stepSin)) Sfx.noise(0.07, swim ? 0.03 : 0.04 + (inp.boost ? 0.03 : 0), swim ? 900 : 420);
    s.stepSin = sn;

    // Oxigênio (escalado pela melhoria do Traje EVA!) e perigos ambientais
    const o2Mult = G.stats?.o2Mult || 1;
    let rate = 100 / (O2_TIME * o2Mult);
    if (hostileWorld(s.p, d)) rate *= s.p.typeKey === 'toxico' ? 2.1 : s.p.typeKey === 'vulcanico' ? 1.75 : 1.45;
    if (inp.boost && moving) rate *= 1.35;
    s.hazard = null;
    if (liq && liq.kind !== 'water' && s.h < lv + 0.25) {
      s.hazard = liq.kind === 'lava' ? 'Saia da lava! O traje não aguenta esse calor.' : 'Saia do ácido! Ele está corroendo o traje.';
      rate += 16;
      if (!s.warned.has('liq')) { s.warned.add('liq'); UI.toast(s.hazard, 'bad'); G.flash = 0.25; }
      G.flash = Math.max(G.flash, 0.08);
    }
    s.o2 = Math.max(0, s.o2 - rate * dt);
    if (s.o2 < 25 || s.hazard) Sfx.alarm(dt);
    if (s.o2 < 25 && !s.warned.has('o2')) { s.warned.add('o2'); UI.toast('Oxigênio abaixo de 25%. Volte para a Andorinha.', 'bad'); }
    if (s.o2 <= 0) {
      const sh = G.S.ship;
      sh.hull = Math.max(1, sh.hull - G.stats.hullMax * 0.1);
      UI.toast('O oxigênio acabou. O piloto automático buscou você, e a nave levou avarias na pressa.', 'bad');
      s.x = s.shipX; s.y = s.shipY;
      this.board();
      return;
    }

    // Recuperação de Sonda de Missão OU coleta de amostras
    const pod = s.missionPod;
    const nearPod = pod && !pod.done && dist(s.x, s.y, pod.x, pod.y) < 4.5;
    if (nearPod) {
      s.collectI = -1;
      s.collectP = 0;
      if (inp.scan) {
        s.podP += dt / 1.8;
        if (s.podP >= 1) {
          s.podP = 0;
          pod.done = true;
          if (pod.beam) pod.beam.visible = false;
          if (typeof Missions !== 'undefined') Missions.onProbeRecovered(pod.missionId);
        }
      } else {
        s.podP = Math.max(0, s.podP - dt);
      }
      Sfx.setScan(inp.scan, s.podP);
      this.applySky();
      return;
    }
    s.podP = 0;

    let best = -1, bestD = COLLECT_DIST;
    s.samples.forEach((m, i) => {
      if (m.got) return;
      const dd = dist(s.x, s.y, m.x, m.y);
      if (dd < bestD) { bestD = dd; best = i; }
    });
    if (best !== s.collectI) { s.collectI = best; s.collectP = 0; }
    const collecting = best >= 0 && inp.scan;
    if (collecting) {
      s.collectP += dt / (s.samples[best].kind === 'relic' ? 2.4 : 1.5);
      if (s.collectP >= 1) {
        s.collectP = 0;
        this.collect(s.samples[best], best);
        s.collectI = -1;
      }
    } else {
      s.collectP = Math.max(0, s.collectP - dt);
    }
    Sfx.setScan(collecting, s.collectP);
    this.applySky();
  },

  updateVents(dt) {
    const s = G.surface;
    if (!this.activeVents.length) return;
    s.ventTimer -= dt;
    if (s.ventTimer > 0) return;
    s.ventTimer = 0.09;
    const v = this.activeVents[Math.floor(Math.random() * this.activeVents.length)];
    const k = s.p.typeKey;
    const col = k === 'gelado' ? [0.7, 0.92, 1] : k === 'toxico' ? [0.75, 0.9, 0.25] : [1, 0.48, 0.14];
    this.spawnSpk(
      v.x + (Math.random() - 0.5) * 0.6, v.h, v.y + (Math.random() - 0.5) * 0.6,
      (Math.random() - 0.5) * 2.2, 7 + Math.random() * 8, (Math.random() - 0.5) * 2.2,
      0.8 + Math.random() * 0.7, 2.6, col[0], col[1], col[2]
    );
  },

  updateFliers(dt) {
    const s = G.surface;
    for (const fl of s.fliers) {
      fl.ang += fl.angV * dt;
      fl.phase += dt * 3.2;
      fl.x = fl.cx + Math.cos(fl.ang) * fl.r;
      fl.y = fl.cy + Math.sin(fl.ang) * fl.r;
      fl.z = Math.max(this.groundAt(fl.x, fl.y) + 14, fl.alt + Math.sin(fl.phase * 0.5) * 4);
      fl.heading = fl.ang + (fl.angV > 0 ? Math.PI / 2 : -Math.PI / 2);
    }
  },

  updateEntry(dt) {
    const s = G.surface, e = s.entry;
    e.u = clamp(s.t / ENTRY_TIME, 0, 1);
    const u = e.u;
    const heat = e.atmo ? smooth(clamp((u - 0.05) / 0.25, 0, 1)) * (1 - smooth(clamp((u - 0.55) / 0.3, 0, 1))) : 0;
    s.entryHeat = heat;
    s.shipVh = lerp(-290, -14, smooth(clamp(u / 0.85, 0, 1)));
    s.shipZ += s.shipVh * dt;
    const hv = lerp(95, 20, smooth(u));
    s.shipX += Math.cos(s.shipA) * hv * dt;
    s.shipY += Math.sin(s.shipA) * hv * dt;
    s.shipSpeed = hv;
    s.pitchOv = lerp(-0.6, 0, smooth(u));
    s.pitch = lerp(0.85, 0.3, smooth(u));
    s.camYaw += angleDiff(s.camYaw, s.shipA) * (1 - Math.exp(-dt * 2.2));
    R3.camYaw = s.camYaw;
    s.shake = 1 + heat * 6.5;
    s.fovK = 0.25 + heat * 0.75;
    if (heat > 0.03) {
      const n = Math.ceil(heat * 4);
      const bx = s.shipX - Math.cos(s.shipA) * 7, by = s.shipY - Math.sin(s.shipA) * 7;
      for (let i = 0; i < n; i++) {
        this.spawnSpk(bx + (Math.random() - 0.5) * 3, s.shipZ + 1 + Math.random() * 2, by + (Math.random() - 0.5) * 3,
          -Math.cos(s.shipA) * (40 + Math.random() * 70), 14 + Math.random() * 30, -Math.sin(s.shipA) * (40 + Math.random() * 70),
          0.3 + Math.random() * 0.4, 2.4, 1, 0.45 + Math.random() * 0.3, 0.15);
      }
    }
    if (this.cloudAlt && (s.lastZ - this.cloudAlt) * (s.shipZ - this.cloudAlt) < 0) {
      s.cloudWipe = 1;
      Sfx.noise(0.8, 0.28, 1100);
    }
    s.lastZ = s.shipZ;
    Sfx.setEngine(0.6 + heat * 0.4, false);
    Sfx.setWind(e.atmo ? 0.15 + heat * 0.8 : 0.1);
    if (s.shipZ - this.groundAt(s.shipX, s.shipY) <= ENTRY_END || u >= 1) this.finishEntry();
  },

  finishEntry() {
    const s = G.surface;
    s.phase = 'flight';
    s.flightT = 0;
    s.shipVh = -8;
    s.fovK = 0;
    s.cinema = 0;
    Sfx.setWind(0.12);
    UI.toast(`Controle assumido. Voe livremente e, abaixo de ${LAND_ALT} m, aperte ${UI.isTouch ? 'Pousar' : 'F'} para descer.`, 'info');
  },

  updateTakeoff(dt) {
    const s = G.surface;
    const u = clamp(s.t / TAKEOFF_TIME, 0, 1);
    s.shipZ = s.toZ0 + EXIT_RISE * u * u * u;
    s.shipSpeed = lerp(24, 92, u);
    s.shipX += Math.cos(s.shipA) * s.shipSpeed * dt;
    s.shipY += Math.sin(s.shipA) * s.shipSpeed * dt;
    s.pitchOv = lerp(0.12, 0.55, smooth(u));
    s.pitch = lerp(s.pitch, 0.12, 1 - Math.exp(-dt * 1.5));
    s.thrust = 1;
    s.shake = 4.5 * (1 - u) + 0.8;
    s.fovK = 0.3 + u * 0.45;
    G.veil = Math.max(G.veil, smooth(clamp((u - 0.7) / 0.3, 0, 1)));
    s.camYaw += angleDiff(s.camYaw, s.shipA + s.yawOff) * (1 - Math.exp(-dt * 2));
    R3.camYaw = s.camYaw;
    Sfx.setEngine(0.75 + u * 0.25, u > 0.55);
    Sfx.setWind((1 - u) * 0.35);
    if (this.cloudAlt && (s.lastZ - this.cloudAlt) * (s.shipZ - this.cloudAlt) < 0) {
      s.cloudWipe = 1;
      Sfx.noise(0.8, 0.28, 1100);
    }
    s.lastZ = s.shipZ;
    if (u >= 1) this.finishTakeoff();
  },

  updateFlight(dt) {
    const s = G.surface, inp = G.input;
    s.flightT += dt;
    s.bumpCd = Math.max(0, s.bumpCd - dt);
    const stick = inp.stickAngle !== null && inp.stickMag > 0.2;
    const prevA = s.shipA;
    let thrust;
    if (stick) {
      s.shipA += clamp(angleDiff(s.shipA, inp.stickAngle), -1.6 * dt, 1.6 * dt);
      thrust = clamp((inp.stickMag - 0.2) / 0.6, 0, 1);
    } else {
      if (inp.left) s.shipA -= 1.5 * dt;
      if (inp.right) s.shipA += 1.5 * dt;
      thrust = inp.thrust ? 1 : 0;
    }
    const max = inp.boost ? FLY_BOOST : FLY_SPEED;
    if (thrust > 0) s.shipSpeed += (max * thrust - s.shipSpeed) * (1 - Math.exp(-dt * 0.9));
    else s.shipSpeed *= Math.exp(-dt * 0.35);
    if (inp.brake) s.shipSpeed *= Math.exp(-dt * 2.5);
    s.thrust = thrust;

    const climb = (inp.laser ? 1 : 0) - (inp.down || inp.scan ? 1 : 0);
    s.shipVh = lerp(s.shipVh, climb * 24, 1 - Math.exp(-dt * 3));
    s.shipX += Math.cos(s.shipA) * s.shipSpeed * dt;
    s.shipY += Math.sin(s.shipA) * s.shipSpeed * dt;
    s.shipZ += s.shipVh * dt;
    const floor = Math.max(this.groundAt(s.shipX, s.shipY), this.spec.liquid ? this.level : -Infinity) + 3;
    if (s.shipZ < floor) {
      if (floor - s.shipZ > 0.6 && s.shipSpeed > 20 && s.bumpCd <= 0) {
        s.bumpCd = 0.8;
        s.shipSpeed *= 0.55;
        G.flash = 0.15;
        Sfx.bump();
      }
      s.shipZ = floor;
      s.shipVh = Math.max(0, s.shipVh);
    }

    const turn = dt > 0 ? angleDiff(prevA, s.shipA) / dt : 0;
    s.shipBank = lerp(s.shipBank, clamp(-turn * 0.35, -0.6, 0.6), 1 - Math.exp(-dt * 5));
    if (s.shipSpeed > 5 && !this.drag) s.yawOff *= Math.exp(-dt * 0.8);
    s.camYaw += angleDiff(s.camYaw, s.shipA + s.yawOff) * (1 - Math.exp(-dt * (stick ? 1.2 : 3)));
    R3.camYaw = s.camYaw;
    Sfx.setEngine(0.35 + thrust * 0.65, inp.boost && thrust > 0);

    if (this.shipAgl() > CEILING) this.startTakeoff();
  },

  updateGear(dt) {
    const s = G.surface;
    const g = this.groundAt(s.shipX, s.shipY);
    s.shipSpeed *= Math.exp(-dt * 4);
    s.shipX += Math.cos(s.shipA) * s.shipSpeed * dt;
    s.shipY += Math.sin(s.shipA) * s.shipSpeed * dt;
    s.shipBank = lerp(s.shipBank, 0, 1 - Math.exp(-dt * 4));
    s.shipVh = 0;
    s.thrust = 0;
    s.pitch = lerp(s.pitch, s.phase === 'descent' ? 0.55 : 0.4, 1 - Math.exp(-dt * 2));
    s.camYaw += angleDiff(s.camYaw, s.shipA + s.yawOff) * (1 - Math.exp(-dt * 2));
    R3.camYaw = s.camYaw;
    Sfx.setEngine(0.6);
    if (s.phase === 'descent') {
      s.shipZ -= Math.max(3, (s.shipZ - g) * 1.3) * dt;
      if (s.shipZ <= g) {
        s.shipZ = g;
        this.touchdown();
      }
    } else {
      s.shipZ += (s.t < 0.4 ? 4 : 14) * dt;
      if (s.shipZ - g > 22) {
        s.phase = 'flight';
        s.flightT = 0;
        Flight.fromGround(s);
        this.setTouchLabels('flight');
      }
    }
  },

  collect(m, i) {
    const S = G.S, s = G.surface, p = s.p;
    m.got = true;
    m.group.visible = false;
    if (m.kind === 'clue') {
      if (m.prop) m.prop.userData.found = true;
      Sfx.discovery();
      Story.sync('found', { id: m.story });
      return;
    }
    (S.samples[p.id] ||= [])[i] = 1;
    S.stats.samples = (S.stats.samples || 0) + 1;
    const rankBonus = 1 + guildRank(S.rep || 0).dataBonus;
    if (m.kind === 'relic') {
      const L = RUIN_LORE[s.ruins.lore];
      const val = Math.round(600 * rankBonus);
      S.data += val;
      const entry = {
        id: `relic:${p.id}`, kind: 'lore', name: L.title, sub: `Ruínas em ${p.name}`, color: '#b48cff',
        sector: G.world.sectorOf(p.x, p.y), value: val, text: L.text,
        facts: [['Origem', `Ruínas em ${p.name}`], ['Classe do mundo', p.type.label]],
      };
      S.log.unshift({ ...entry, t: S.time });
      UI.discovery(entry);
      Sfx.relic();
    } else {
      const value = Math.round((45 + s.d.value * 0.22 + (m.kind === 'bio' ? 125 : 0)) * rankBonus);
      S.data += value;
      const ore = SURFACE_SAMPLES[p.typeKey].ore;
      const got = Math.max(0, Math.min(2, G.stats.cargoMax - cargoCount()));
      if (got > 0) S.cargo[ore] = (S.cargo[ore] || 0) + got;
      UI.toast(`${m.label}: +${fmtInt(value)} em dados${got > 0 ? ` e ${got} × ${ORES[ore].label}` : ' (porão cheio)'}.`, 'ok');
      Sfx.discovery();
    }
    if (s.samples.every(x => x.got)) UI.toast(`Todas as amostras de ${p.name} foram coletadas.`, 'info');
    writeSave();
  },

  updateFauna(dt) {
    const s = G.surface;
    for (const f of s.fauna) {
      const dp = dist(f.x, f.y, s.x, s.y);
      let tx = f.tx, ty = f.ty, speed = f.speed;
      if (dp < 9 && s.phase === 'walk') {
        tx = f.x + (f.x - s.x) * 2;
        ty = f.y + (f.y - s.y) * 2;
        speed *= 2.2;
      } else if (dist(f.x, f.y, f.tx, f.ty) < 1.5) {
        f.wait -= dt;
        speed = 0;
        if (f.wait <= 0) {
          const a = Math.random() * TAU, r = Math.random() * 32;
          f.tx = f.hx + Math.cos(a) * r;
          f.ty = f.hy + Math.sin(a) * r;
          if (this.groundAt(f.tx, f.ty) < this.level + 0.5) { f.tx = f.hx; f.ty = f.hy; }
          f.wait = 2 + Math.random() * 5;
        }
      }
      if (speed > 0) {
        f.a += angleDiff(f.a, Math.atan2(ty - f.y, tx - f.x)) * Math.min(1, dt * 4);
        const nx = f.x + Math.cos(f.a) * speed * dt, ny = f.y + Math.sin(f.a) * speed * dt;
        if (this.groundAt(nx, ny) > this.level + 0.3) { f.x = nx; f.y = ny; }
        f.phase += speed * dt * 4;
      }
      f.moving = speed > 0;
    }
  },

  prompt(touch) {
    const s = G.surface;
    if (!s) return null;
    if (s.phase === 'flight') {
      const agl = s.agl ?? 1e9;
      if (agl <= LAND_ALT && Globe.locked) {
        if (s.shipSpeed > LAND_SPEED) return 'Reduza a velocidade para pousar (solte o empuxo: o assistente paira)';
        const why = this.landSpot(s.shipX, s.shipY);
        return why ? LAND_WHY[why] : `${touch ? '<kbd>Pousar</kbd>' : '<kbd>F</kbd>'} Pousar aqui · ou desça devagar até tocar o solo`;
      }
      if (s.flightT < 14) {
        return touch
          ? 'Manche: arfagem e rolagem · <kbd>Turbo</kbd> empuxo · <kbd>Subir</kbd> <kbd>Descer</kbd> VTOL'
          : 'Clique para usar o mouse · <kbd>W</kbd> empuxo · <kbd>S</kbd> freio · <kbd>A</kbd> <kbd>D</kbd> rolagem · setas · <kbd>Espaço</kbd>/<kbd>Q</kbd> VTOL · <kbd>X</kbd> assistente';
      }
      return null;
    }
    if (s.phase === 'elevator') return s.elevDir < 0 ? 'Descendo pelo cabo do elevador… segure <kbd>W</kbd> para acelerar a cabine' : 'Subindo pelo cabo do elevador… segure <kbd>W</kbd> para acelerar a cabine';
    if (s.phase === 'catapult') return `Catapulta eletromagnética: ${fmtInt(s.catV || 0)} m/s`;
    if (s.phase === 'walk' && this.atBase && dist(s.x, s.y, 0, -16) < 24) return `${touch ? '<kbd>Nave</kbd>' : '<kbd>F</kbd>'} Cabine do elevador${s.p.civ >= 3 ? ' e catapulta' : ''}`;
    if (s.phase !== 'walk') return null;
    if (s.hazard) return s.hazard;
    if (s.missionPod && !s.missionPod.done && dist(s.x, s.y, s.missionPod.x, s.missionPod.y) < 4.5) {
      return s.podP > 0 && G.input.scan
        ? `Extraindo telemetria da Sonda… ${Math.floor(s.podP * 100)}%`
        : `${touch ? 'Segure <kbd>Coletar</kbd>' : 'Segure <kbd>E</kbd>'} para resgatar telemetria da Sonda da Guilda`;
    }
    const m = s.samples[s.collectI];
    if (m) {
      return s.collectP > 0 && G.input.scan
        ? `Coletando: ${escapeHtml(m.label)}… ${Math.floor(s.collectP * 100)}%`
        : `${touch ? 'Segure <kbd>Coletar</kbd>' : 'Segure <kbd>E</kbd>'} para coletar: ${escapeHtml(m.label)}`;
    }
    if (dist(s.x, s.y, s.shipX, s.shipY) < BOARD_DIST) return `${touch ? '<kbd>Nave</kbd>' : '<kbd>F</kbd>'} Embarcar e voar`;
    if (s.o2 < 25) return 'Oxigênio baixo: volte para a Andorinha';
    return null;
  },

  makeSkyship() {
    if (this.skyProto) return this.skyProto.clone();
    const T = THREE, g = new T.Group();
    const hull = new T.MeshStandardMaterial({ color: 0x5a6a8c, metalness: 0.5, roughness: 0.5 });
    const darkM = new T.MeshStandardMaterial({ color: 0x232b40, metalness: 0.6, roughness: 0.5 });
    g.add(new T.Mesh(new T.BoxGeometry(6, 1.4, 1.8), hull));
    const cont = new T.Mesh(new T.BoxGeometry(2.4, 1, 1.4), new T.MeshStandardMaterial({ color: 0xffb547, roughness: 0.7 }));
    cont.position.set(-2.4, 0, 0);
    g.add(cont);
    const bridge = new T.Mesh(new T.BoxGeometry(1.6, 0.9, 1.2), darkM);
    bridge.position.set(2.4, 0.9, 0);
    g.add(bridge);
    const glow = R3.sprite(0x6fe3ff, 2.4, 0.9);
    glow.position.set(-3.4, 0, 0);
    g.add(glow);
    const nav = R3.sprite(0xff5d4f, 1.1, 0.8);
    nav.position.set(0, 1.1, 0);
    g.add(nav);
    g.visible = false;
    this.scene.add(g);
    this.skyProto = g;
    return g.clone();
  },

  updateSkyTraffic(dt) {
    const s = G.surface;
    s.skyTimer -= dt;
    if (s.skyTimer <= 0) {
      s.skyTimer = 22 + Math.random() * 32;
      const dir = Math.random() * TAU, alt = 160 + Math.random() * 240, sp = 70 + Math.random() * 60;
      const n = Math.random() < 0.3 ? 2 + Math.floor(Math.random() * 2) : 1;
      const off = (Math.random() - 0.5) * 700;
      for (let i = 0; i < n; i++) {
        const ox = off + i * 30, back = 1700 + i * 80;
        const m = this.makeSkyship();
        m.visible = true;
        s.skyShips.push({
          x: s.x - Math.cos(dir) * back - Math.sin(dir) * ox,
          y: s.y - Math.sin(dir) * back + Math.cos(dir) * ox,
          z: alt + i * 14, dx: Math.cos(dir), dy: Math.sin(dir), speed: sp + i * 4, g: m, ttl: 70,
        });
        this.scene.add(m);
      }
      if (alt < 300) Sfx.noise(1.5, 0.05, 320);
    }
    for (let i = s.skyShips.length - 1; i >= 0; i--) {
      const k = s.skyShips[i];
      k.x += k.dx * k.speed * dt;
      k.y += k.dy * k.speed * dt;
      k.ttl -= dt;
      k.g.position.set(k.x, k.z, k.y);
      k.g.rotation.y = -Math.atan2(k.dy, k.dx);
      if (k.ttl <= 0 || dist(k.x, k.y, s.x, s.y) > 2600) {
        this.scene.remove(k.g);
        s.skyShips.splice(i, 1);
      }
    }
  },

  // ---- Quadro ----
  render(dt, realTime) {
    const s = G.surface;
    if (!s || !this.scene) return;
    const cam = this.camera;
    const flying = s.phase === 'flight';
    const M = Flight.model;
    if (!flying) {
      const walking0 = s.phase === 'walk';
      if (s.phase !== 'elevator' && s.phase !== 'catapult') Globe.locked = true;
      Globe.frameAt(walking0 ? s.x : s.shipX, walking0 ? s.y : s.shipY);
      this.ship.position.set(s.shipX, s.shipZ, s.shipY);
      this.ship.rotation.set(0, -s.shipA, 0);
      this.shipBody.position.set(0, FL.CLEAR, 0);
      this.shipBody.rotation.set(s.shipBank, 0, s.pitchOv || clamp(s.shipVh * 0.012, -0.25, 0.25));
      this.own.position.y = 0;
      this.ship.visible = true;
      this.gear.visible = true;
      M.plumeMat.uniforms.power.value = 0;
      for (let i = 1; i < M.plumes.length; i += 2) M.plumes[i].material.opacity = 0;
      for (const vg of M.vtolGlows) vg.material.opacity = walking0 ? 0 : 0.75;
      M.plasmaG.visible = false;
      M.plasmaLight.intensity = 0;
      M.fx.position.set(s.shipX, s.shipZ + FL.CLEAR, s.shipY);
      M.fx.quaternion.copy(this.ship.quaternion);
    } else {
      this.own.position.y = -FL.CLEAR;
      this.gear.visible = !!s.gearOut;
      Flight.place(s, cam, dt, realTime);
    }
    Globe.dirToDisplay(Globe.sunPF, Globe.sunD);
    this.sunDir.copy(Globe.sunD);
    if (this.tether) {
      const foot = this.v.copy(this.elevNT).multiplyScalar(PR + (this.atBase ? this.baseH ?? 0 : 0));
      Globe.toDisplay(foot, this.tether.position);
      this.tether.quaternion.setFromUnitVectors(this.v2.set(0, 1, 0), Globe.dirToDisplay(this.elevNT, this.v));
      // na subida e na descida a nave vai presa na cabine; a cabine da base some enquanto isso
      const riding = s.phase === 'elevator';
      if (this.rideClimber) {
        this.rideClimber.visible = riding;
        if (riding) {
          const at = this.v.copy(this.elevNT).multiplyScalar(PR + s.elevH - 14);
          Globe.toDisplay(at, this.rideClimber.position);
          this.rideClimber.quaternion.copy(this.tether.quaternion);
        }
      }
      if (this.baseClimber) this.baseClimber.visible = !riding;
      for (const m of this.elevBeacons) if (m) m.uniforms.time.value = realTime;
    }
    if (this.cityNight) this.cityNight.value = clamp(1 - (this.dayK ?? 1) * 1.6, 0, 1);
    if (this.termNight) this.termNight.value = clamp(1 - (this.dayK ?? 1) * 1.6, 0, 1);
    this.setGround(Globe.locked);

    const retro = s.phase === 'entry' && s.entry && !s.entry.atmo;
    const lift = s.phase === 'descent' || s.phase === 'liftoff' || s.phase === 'takeoff' || retro;
    this.jet.visible = this.jetGlow.visible = lift;
    if (lift) {
      this.jet.scale.set(1.3, 4 + Math.random() * 2.5 + (s.phase === 'takeoff' ? s.t * 2 : 0), 1.3);
      this.jet.material.color.set(retro ? 0x7ab8ff : 0xffaa50);
      this.jetGlow.material.color.set(retro ? 0x9ac8ff : 0xffb547);
      this.jetGlow.material.opacity = 0.6 + Math.random() * 0.3;
    }
    const boost = G.input.boost && s.thrust > 0;
    const showRear = flying && s.thrust > 0;
    for (const rf of this.rearFlames) {
      rf.visible = showRear;
      if (showRear) rf.scale.set((9 + Math.random() * 4) * s.thrust * (boost ? 1.6 : 1), 2.1, 2.1);
    }
    if (showRear) R3.flameMat.color.set(boost ? 0x6fe3ff : 0xffaa50);

    const heat = s.entryHeat || 0;
    const hot = heat > 0.02;
    this.plasma.visible = this.plasmaCone.visible = hot;
    if (hot) {
      this.plasma.material.opacity = heat * (0.55 + Math.random() * 0.3);
      this.plasma.scale.setScalar(22 + heat * 20 + Math.random() * 4);
      this.plasmaCone.material.opacity = heat * 0.7;
      this.plasmaCone.scale.set(8 + heat * 26, 5 + heat * 3, 5 + heat * 3);
    }
    this.plasmaLight.intensity = heat * 2;

    if (s.ringT < 1) {
      s.ringT += dt * 1.1;
      const rk = clamp(s.ringT, 0, 1);
      this.ring.visible = true;
      this.ring.scale.setScalar(lerp(4, 34, rk));
      this.ring.material.opacity = (1 - rk) * 0.5;
    } else if (this.ring) this.ring.visible = false;

    // Astronauta + Propulsor EVA Jetpack
    const walking = s.phase === 'walk';
    const a = this.astro;
    a.visible = walking && this.view === 'third';
    this.shadow.visible = walking;
    if (walking) {
      a.position.set(s.x, s.h, s.y);
      a.rotation.y = -s.a;
      if (this.evaFlames) {
        this.evaFlames.visible = !!s.jetting;
        if (s.jetting) this.evaFlames.scale.set(1, 0.8 + Math.random() * 0.55, 1);
      }
      const sp = Math.hypot(s.vx, s.vy);
      const swing = s.onGround ? Math.sin(s.walk) * Math.min(1, sp / 5) * 0.7 : 0.35;
      this.legs[0].rotation.z = swing;
      this.legs[1].rotation.z = s.onGround ? -swing : -0.2;
      this.arms[0].rotation.z = -swing * 0.8;
      this.arms[1].rotation.z = s.onGround ? swing * 0.8 : 0.5;
      const gnd = this.groundAt(s.x, s.y);
      this.shadow.position.set(s.x, Math.max(gnd, this.spec.liquid?.kind === 'water' ? this.level : -Infinity) + 0.06, s.y);
      this.shadow.scale.setScalar(clamp(1 - (s.h - gnd) * 0.08, 0.35, 1));
    }

    // Reposiciona o frustum de sombra da estrela centrado no jogador/nave
    if (this.sunLight) {
      const fx = walking ? s.x : s.shipX, fz = walking ? s.y : s.shipY, fh = walking ? s.h : s.shipZ;
      this.sunLight.target.position.set(fx, fh, fz);
      this.sunLight.position.set(fx + this.sunDir.x * 110, fh + this.sunDir.y * 110, fz + this.sunDir.z * 110);
    }

    if (!flying) {
      // Câmera
      if (!walking && this.view === 'first' && flying) {
        const lp = s.pitch - 0.06;
        cam.position.set(s.shipX + Math.cos(s.shipA) * 4, s.shipZ + 2.6, s.shipY + Math.sin(s.shipA) * 4);
        this.v.set(cam.position.x + Math.cos(s.camYaw) * Math.cos(lp), cam.position.y - Math.sin(lp), cam.position.z + Math.sin(s.camYaw) * Math.cos(lp));
        cam.lookAt(this.v);
      } else if (!walking) {
        const D = 16.8 / G.cam.targetZoom, el = s.pitch;
        const th = s.shipZ + 2.5;
        cam.position.set(s.shipX - Math.cos(s.camYaw) * D * Math.cos(el), th + D * Math.sin(el), s.shipY - Math.sin(s.camYaw) * D * Math.cos(el));
        cam.position.y = Math.max(cam.position.y, this.groundAt(cam.position.x, cam.position.z) + 2);
        cam.lookAt(s.shipX, th, s.shipY);
      } else if (this.view === 'first') {
        const lp = s.pitch - 0.3;
        cam.position.set(s.x, s.h + 1.65, s.y);
        this.v.set(s.x + Math.cos(s.camYaw) * Math.cos(lp), s.h + 1.65 - Math.sin(lp), s.y + Math.sin(s.camYaw) * Math.cos(lp));
        cam.lookAt(this.v);
      } else {
        const D = 5.2 / G.cam.targetZoom, el = s.pitch;
        const tx = s.x, ty = s.y, th = s.h + 1.5;
        cam.position.set(tx - Math.cos(s.camYaw) * D * Math.cos(el), th + D * Math.sin(el), ty - Math.sin(s.camYaw) * D * Math.cos(el));
        const floor = this.groundAt(cam.position.x, cam.position.z) + 0.6;
        if (cam.position.y < floor) cam.position.y = floor;
        const sdx = cam.position.x - s.shipX, sdy = cam.position.z - s.shipY, sd = Math.hypot(sdx, sdy);
        if (sd < 8 && cam.position.y < this.groundAt(s.shipX, s.shipY) + 5) {
          const k = 8 / Math.max(sd, 0.01);
          cam.position.x = s.shipX + sdx * k;
          cam.position.z = s.shipY + sdy * k;
        }
        cam.lookAt(tx, th, ty);
      }

      if (s.shake > 0.01) {
        cam.rotation.x += (Math.random() - 0.5) * s.shake * 0.004;
        cam.rotation.y += (Math.random() - 0.5) * s.shake * 0.004;
        cam.rotation.z += (Math.random() - 0.5) * s.shake * 0.002;
      }
      this.setFov(lerp(cam.fov, 62 + (s.fovK || 0) * 13, 1 - Math.exp(-dt * 4)));
    }
    this.updateSparks(dt);

    this.skyDome.position.copy(cam.position);
    this.skyBodies.position.copy(cam.position);
    this.skyMat.uniforms.time.value = realTime;
    if (this.auroraMat) {
      this.auroraMat.uniforms.time.value = realTime;
      // aurora só à noite e perto do solo
      const night = clamp((0.35 - (this.dayK ?? 1)) / 0.3, 0, 1) * clamp((2500 - (s.agl ?? s.shipZ ?? 0)) / 1500, 0, 1);
      this.auroraMat.uniforms.fade.value = night;
    }
    this.wxMat.uniforms.time.value = realTime;
    this.wxMat.uniforms.center.value.copy(cam.position);
    if (this.liqMat) this.liqMat.uniforms.time.value = realTime;
    {
      const walking = s.phase === 'walk';
      Flora.update(walking ? s.x : s.shipX, walking ? s.y : s.shipY, Globe.locked && (walking || (s.agl ?? 999) < 120), realTime);
    }

    for (const m of s.samples) {
      if (m.got) continue;
      m.group.position.set(m.x, this.groundAt(m.x, m.y) + 0.9, m.y);
      m.core.rotation.y = realTime * 1.4;
      m.core.position.y = Math.sin(realTime * 2 + m.x) * 0.15;
    }
    if (s.missionPod && !s.missionPod.done && s.missionPod.beacon) {
      s.missionPod.beacon.material.opacity = 0.4 + 0.55 * (0.5 + 0.5 * Math.sin(realTime * 6));
    }
    for (const f of s.fauna) {
      f.g.position.set(f.x, this.groundAt(f.x, f.y) + 1.05 * f.size + (f.moving ? Math.abs(Math.sin(f.phase)) * 0.08 : 0), f.y);
      f.g.rotation.y = -f.a;
      f.legs.forEach((leg, i) => { leg.rotation.z = f.moving ? Math.sin(f.phase + (i % 2) * Math.PI) * 0.5 : 0; });
    }
    for (const fl of s.fliers) {
      fl.g.position.set(fl.x, fl.z, fl.y);
      fl.g.rotation.y = -fl.heading;
      const flap = Math.sin(fl.phase) * 0.42;
      fl.wL.rotation.x = flap;
      fl.wR.rotation.x = -flap;
    }
    if (this.obelisk) this.obelisk.material.emissiveIntensity = 0.85 + 0.5 * Math.sin(realTime * 1.6);
    if (this.ruinRing) {
      this.ruinRing.rotation.z = realTime * 0.7;
      this.ruinRing.position.y = this.spec.height(s.ruins.x, s.ruins.y) + 11.5 + Math.sin(realTime * 1.4) * 0.5;
    }

    // Luz física: Sol atenuado pela atmosfera na posição da câmera, céu difuso e exposição
    cam.near = flying ? clamp((s.agl ?? 100) * 0.002, 0.12, 4) : 0.1;
    cam.far = 6.5e5;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const camPF = Globe.fromDisplay(cam.position, this.tmpP);
    const Tr = Globe.sunTransmit(camPF, this.tmpT);
    const camAlt = camPF.length() - PR;
    if (Globe.feature && this.fenda) {
      const fn = Globe.feature.n;
      Globe.toDisplay(this.v.copy(fn).multiplyScalar(PR + this.craterH - 4), this.fenda.position);
      this.fenda.quaternion.setFromUnitVectors(this.v2.set(0, 1, 0), Globe.dirToDisplay(fn, this.v));
      this.fenda.userData.mat.uniforms.time.value = realTime;
      const dC = Math.acos(clamp(this.v.copy(camPF).normalize().dot(fn), -1, 1)) * PR;
      Sfx.setSilence((1 - smooth(clamp((dC - 1300) / 1300, 0, 1))) * (1 - smooth(clamp((camAlt - this.craterH - 1500) / 2000, 0, 1))));
      const after = ['cratera', 'guilda', 'ilva2', 'eco', 'outro_lado', 'fenda'];
      if (Globe.locked && !this.craterClues && this.contentG && Story.step && after.includes(Story.step)) this.buildCraterClues(s);
      if (this.radioLed) this.radioLed.visible = Math.sin(realTime * 6) > 0;
      // tempestade de sal na primeira descida à Cratera: o ar enche de poeira até achar as marcas de pouso
      const stormOn = Story.step === 'cratera' && dC < 7000 && !(Story.st.clues || []).some(c => c.id === 'pouso');
      this.storm = (this.storm || 0) + ((stormOn ? 1 : 0) - (this.storm || 0)) * Math.min(1, dt * 0.35);
      Globe.storm = this.storm;
      if (this.storm > 0.05) Sfx.setWind(Math.max(0.15, this.storm * 0.75));
      const low = s.phase === 'walk' || (s.agl ?? 999) < 250;
      if (dC < 1500 && low) Story.once('crater', { planet: 'tarsa' });
      if (Story.step === 'eco' && dC < 350 && (s.phase === 'walk' || (s.agl ?? 999) < 150)) Story.once('echo');
      if (Story.step === 'fenda' && dC < 170 && (s.phase === 'walk' || (s.agl ?? 999) < 90)) Story.once('enter_fenda');
      // o eco some aos poucos e tremula; as pessoas da outra época ficam
      if (this.ghosts && this.ghosts.userData.echo) {
        const age = (performance.now() - this.ghosts.userData.t0) / 1000;
        const k = Math.max(0, 1 - age / 40) * (0.75 + 0.25 * Math.sin(realTime * 9));
        this.ghosts.traverse(o => { if (o.material) o.material.opacity = 0.45 * k; });
        if (age > 40) this.showGhosts(null);
      }
    }
    const day = clamp((Tr.x + Tr.y + Tr.z) / 3, 0, 1);
    this.dayK = day;
    const SL = Globe.sunLin;
    this.sunLight.color.setRGB(SL.r * Tr.x, SL.g * Tr.y, SL.b * Tr.z);
    this.sunLight.intensity = p_sunI(s.p);
    if (this.liqMat) this.liqMat.uniforms.sunCol.value.copy(this.sunLight.color).multiplyScalar(this.sunLight.intensity);
    this.sunLight.castShadow = Quality.p.shadows;
    const A = Globe.atmo;
    const dens = A.density * Math.exp(-Math.max(camAlt, 0) / A.HR);
    const bmax = Math.max(...A.betaR);
    const skyK = 0.5 * clamp(dens, 0, 1.4) * smooth(clamp(day * 1.4 + 0.05, 0, 1)) + 0.015;
    this.hemi.color.setRGB(A.betaR[0] / bmax, A.betaR[1] / bmax, A.betaR[2] / bmax).multiplyScalar(skyK);
    this.hemi.groundColor.setRGB(0.2, 0.18, 0.16).multiplyScalar(day * 0.7 + 0.015);
    if (this.groundU) this.groundU.uSky.value.copy(this.hemi.color).multiplyScalar(0.9);
    this.hemi.intensity = 1;
    this.curveU.uQc.value.set(Globe.qx, Globe.qy);
    // o anel de perto continua por baixo da faixa de borda do ladrilho, onde o ladrilho se desfaz
    let inner = this.tileReady ? { x: this.gcx, y: this.gcy, half: (SURF_SIZE / 2) * 0.7 } : null;
    for (const L of this.rings || []) {
      L.U.uInHalf.value = inner ? inner.half : 0;
      if (inner) L.U.uIn.value.set(inner.x, inner.y);
      if (L.ready) inner = { x: L.cx, y: L.cy, half: (L.size / 2) * 0.72 };
    }
    Globe.update(cam, realTime, Globe.locked ? inner : null);
    // o olho se acostuma com a cor da estrela: sol amarelado não deixa o céu verde
    const wb = s.p.star.type.blackhole ? null : (this.wb = Post.wbFor(Globe.sunLin, this.wb));
    Hunter.render();
    Post.render(this.scene, cam, Globe.atmoUniforms(), {
      exposure: 1 + (1 - day) * 2.4, bloom: 0.32, heat: flying ? s.heat || 0 : 0, time: realTime, wb,
    });
    this.drawOverlay(realTime);
  },

  // ---- Scanner Topográfico de Superfície no Radar ----
  drawRadar(x, R, dpr) {
    const s = G.surface;
    if (!s) return;
    const walking = s.phase === 'walk';
    const fx = walking ? s.x : s.shipX, fy = walking ? s.y : s.shipY;
    const fa = walking ? s.a : s.shipA;
    const range = walking ? 190 : 320;
    const sc = (R - 6 * dpr) / range;
    const toP = (wx, wy) => [(wx - fx) * sc, (wy - fy) * sc];

    // Amostragem leve da linha d'água/relevo ao redor
    if (this.spec.liquid) {
      x.fillStyle = this.spec.liquid.kind === 'lava' ? 'rgba(255,110,40,0.16)' : 'rgba(111,227,255,0.12)';
      const step = range / 9;
      for (let gy = -8; gy <= 8; gy++) {
        for (let gx = -8; gx <= 8; gx++) {
          if (gx * gx + gy * gy > 68) continue;
          const wx = fx + gx * step, wy = fy + gy * step;
          if (this.groundAt(wx, wy) < this.level) {
            x.fillRect(gx * step * sc - 2 * dpr, gy * step * sc - 2 * dpr, 4 * dpr, 4 * dpr);
          }
        }
      }
    }

    const dot = (wx, wy, rad, col) => {
      const [px, py] = toP(wx, wy);
      const d = Math.hypot(px, py);
      const clampR = R - 5 * dpr;
      const kx = d > clampR ? (px / d) * clampR : px;
      const ky = d > clampR ? (py / d) * clampR : py;
      x.fillStyle = col;
      x.beginPath(); x.arc(kx, ky, rad * dpr, 0, TAU); x.fill();
    };

    for (const f of s.fauna) dot(f.x, f.y, 1.6, 'rgba(123,227,160,0.55)');
    for (const m of s.samples) if (!m.got) dot(m.x, m.y, 2.8, m.kind === 'relic' ? '#b48cff' : m.kind === 'bio' ? '#7be3a0' : '#6fe3ff');
    if (s.ruins) dot(s.ruins.x, s.ruins.y, 3.6, '#b48cff');
    if (s.missionPod && !s.missionPod.done) dot(s.missionPod.x, s.missionPod.y, 3.8, '#7be3a0');
    if (walking) dot(s.shipX, s.shipY, 3.6, '#ffb547');

    x.save();
    x.rotate(fa);
    x.fillStyle = '#ffb547';
    x.beginPath();
    x.moveTo(5.5 * dpr, 0); x.lineTo(-4 * dpr, -3.5 * dpr); x.lineTo(-2 * dpr, 0); x.lineTo(-4 * dpr, 3.5 * dpr);
    x.closePath();
    x.fill();
    x.restore();
  },

  drawOverlay(time) {
    const x = R3.octx, W = R3.W, H = R3.H, dpr = R3.dpr, s = G.surface, cam = this.camera;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, W, H);
    const proj = (wx, wh, wy) => {
      this.v2.set(wx, wh, wy).project(cam);
      return { sx: (this.v2.x + 1) / 2 * W, sy: (1 - this.v2.y) / 2 * H, behind: this.v2.z > 1 };
    };
    const walking = s.phase === 'walk';
    if (s.phase === 'flight') Flight.drawHud(x, W, H, dpr, cam, time);
    Hunter.drawHud(x, W, H, dpr, cam);
    if (walking || (s.phase === 'flight' && Globe.locked)) {
      const fx = walking ? s.x : s.shipX, fy = walking ? s.y : s.shipY;
      x.textAlign = 'center';
      x.textBaseline = 'top';
      x.font = `500 ${11 * dpr}px "IBM Plex Mono", ui-monospace, monospace`;
      const pad = 40 * dpr;
      const marker = (wx, wh, wy, label, color, edge) => {
        const p = proj(wx, wh, wy);
        const inside = !p.behind && p.sx > pad && p.sx < W - pad && p.sy > pad && p.sy < H - pad;
        if (inside) {
          const r = 6 * dpr;
          x.strokeStyle = color;
          x.lineWidth = 1.6 * dpr;
          x.beginPath();
          x.moveTo(p.sx, p.sy - r); x.lineTo(p.sx + r, p.sy); x.lineTo(p.sx, p.sy + r); x.lineTo(p.sx - r, p.sy);
          x.closePath();
          x.stroke();
          x.fillStyle = color;
          x.fillText(label, p.sx, p.sy + r + 5 * dpr);
          return p;
        }
        if (!edge) return null;
        let dx = p.sx - W / 2, dy = p.sy - H / 2;
        if (p.behind) { dx = -dx; dy = -dy; }
        const ang = Math.atan2(dy, dx);
        const k = Math.min((W / 2 - pad) / Math.abs(Math.cos(ang) || 1e-6), (H / 2 - pad) / Math.abs(Math.sin(ang) || 1e-6));
        x.save();
        x.translate(W / 2 + Math.cos(ang) * k, H / 2 + Math.sin(ang) * k);
        x.rotate(ang);
        x.fillStyle = color;
        x.beginPath();
        x.moveTo(11 * dpr, 0); x.lineTo(-5 * dpr, -7 * dpr); x.lineTo(-2 * dpr, 0); x.lineTo(-5 * dpr, 7 * dpr);
        x.closePath();
        x.fill();
        x.restore();
        return null;
      };
      if (Globe.feature && s.p.story === 'tarsa') {
        const [cx, cy] = Globe.proj(Globe.feature.n), d = dist(fx, fy, cx, cy);
        const want = Story.poi === 'cratera';
        if (want || d < 8000) marker(cx, this.groundAt(cx, cy) + 90, cy, `CRATERA CALADA · ${d > 1000 ? `${fmtNum(d / 1000, 1)} KM` : `${fmtInt(d)} M`}`, 'rgba(232,176,74,0.95)', want);
      }
      const tags = { geo: 'AMOSTRA', bio: 'AMOSTRA BIO', relic: 'RELÍQUIA' };
      const cols = { geo: 'rgba(111,227,255,0.95)', bio: 'rgba(123,227,160,0.95)', relic: 'rgba(180,140,255,0.95)' };
      tags.clue = 'ALGO NO CHÃO'; cols.clue = 'rgba(232,176,74,0.95)';
      s.samples.forEach((m, i) => {
        if (m.got) return;
        const d = dist(fx, fy, m.x, m.y);
        if (m.kind === 'clue' && d > 45) return; // pista se acha andando, não pela bússola
        const p = marker(m.x, this.groundAt(m.x, m.y) + 2.2, m.y, `${d < 12 || m.kind !== 'clue' ? m.label.toUpperCase() : tags[m.kind]} · ${fmtInt(d)} M`, cols[m.kind], m.kind !== 'clue');
        if (p && walking && i === s.collectI && s.collectP > 0) {
          x.strokeStyle = cols[m.kind];
          x.lineWidth = 3 * dpr;
          x.beginPath();
          x.arc(p.sx, p.sy, 14 * dpr, -Math.PI / 2, -Math.PI / 2 + TAU * s.collectP);
          x.stroke();
        }
      });

      if (s.missionPod && !s.missionPod.done) {
        const dp = dist(fx, fy, s.missionPod.x, s.missionPod.y);
        const pm = marker(s.missionPod.x, this.groundAt(s.missionPod.x, s.missionPod.y) + 3.8, s.missionPod.y, `★ SONDA DA GUILDA · ${fmtInt(dp)} M`, 'rgba(123,227,160,0.98)', true);
        if (pm && walking && s.podP > 0) {
          x.strokeStyle = 'rgba(123,227,160,0.98)';
          x.lineWidth = 3 * dpr;
          x.beginPath();
          x.arc(pm.sx, pm.sy, 15 * dpr, -Math.PI / 2, -Math.PI / 2 + TAU * s.podP);
          x.stroke();
        }
      }

      if (!walking && s.lz && !s.landed) marker(s.lz.x, this.groundAt(s.lz.x, s.lz.y) + 6, s.lz.y, `ZONA DE POUSO · ${fmtInt(dist(fx, fy, s.lz.x, s.lz.y))} M`, 'rgba(255,181,71,0.95)', true);
      if (s.ruins) marker(s.ruins.x, this.groundAt(s.ruins.x, s.ruins.y) + 22, s.ruins.y, `RUÍNAS · ${fmtInt(dist(fx, fy, s.ruins.x, s.ruins.y))} M`, 'rgba(180,140,255,0.75)', !walking);
      const ds = dist(s.x, s.y, s.shipX, s.shipY);
      if (walking && ds > 12) marker(s.shipX, this.groundAt(s.shipX, s.shipY) + 5, s.shipY, `ANDORINHA · ${fmtInt(ds)} M`, 'rgba(255,181,71,0.95)', true);
    }

    if (G.warpFx > 0) {
      x.fillStyle = `rgba(200,230,255,${Math.min(0.85, G.warpFx * 0.7)})`;
      x.fillRect(0, 0, W, H);
    }
    if (G.flash > 0) {
      x.fillStyle = `rgba(255,60,40,${G.flash * 0.5})`;
      x.fillRect(0, 0, W, H);
    }
    if (s.entryHeat > 0.02) {
      const a = s.entryHeat * (0.38 + Math.random() * 0.16);
      const gr = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.72);
      gr.addColorStop(0, 'rgba(255,120,40,0)');
      gr.addColorStop(1, `rgba(255,110,35,${a})`);
      x.fillStyle = gr;
      x.fillRect(0, 0, W, H);
    }
    if (s.inCloud > 0.02) {
      x.fillStyle = `rgba(228,236,248,${Math.min(0.88, s.inCloud * 0.95)})`;
      x.fillRect(0, 0, W, H);
    }
    if (s.cloudWipe > 0.01) {
      const gr = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.08, W / 2, H / 2, Math.max(W, H) * 0.75);
      gr.addColorStop(0, `rgba(235,242,252,${s.cloudWipe * 0.85})`);
      gr.addColorStop(1, 'rgba(235,242,252,0)');
      x.fillStyle = gr;
      x.fillRect(0, 0, W, H);
    }
    const cin = s.cinemaCur || 0;
    if (cin > 0.01) {
      const bh = H * 0.075 * cin;
      x.fillStyle = `rgba(2,3,8,${Math.min(1, cin * 1.4)})`;
      x.fillRect(0, 0, W, bh);
      x.fillRect(0, H - bh, W, bh);
    }
    if (s.o2 < 25 && s.phase === 'walk') {
      const a = (1 - s.o2 / 25) * 0.4 * (0.6 + 0.4 * Math.sin(time * 4));
      const gr = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
      gr.addColorStop(0, 'rgba(255,60,40,0)');
      gr.addColorStop(1, `rgba(255,60,40,${a})`);
      x.fillStyle = gr;
      x.fillRect(0, 0, W, H);
    }
    if (G.veil > 0) {
      x.fillStyle = `rgba(${G.veilRgb},${Math.min(1, G.veil)})`;
      x.fillRect(0, 0, W, H);
    }
  },
};

function p_sunI(p) {
  const st = p.star.type;
  return st.blackhole ? 1.3 : st.pulsar ? 2.2 : 3.1;
}

function hostileWorld(p, d) {
  return p.typeKey === 'toxico' || p.typeKey === 'vulcanico' || d.temp > 150 || d.temp < -150;
}
