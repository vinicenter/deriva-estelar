'use strict';
// Céu profundo do espaço 3D: Via Láctea com bojo, nuvens de estrelas e faixas de poeira escura,
// nebulosas de emissão e um fundo de estrelas não resolvidas. O shader é caro, por isso é desenhado
// uma vez por sistema num cubemap HDR (as cores passam pelo tonemapping como o resto da cena).
// O plano galáctico é o mesmo em todo o universo; as nebulosas próximas mudam com o setor.

const SKYBOX_VERT = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const SKYBOX_FRAG = GLSL_NOISE + `
uniform mat3 gal; uniform float seed;
uniform vec4 neb[6]; uniform vec3 nebCol[6]; uniform vec4 nebK[6];
varying vec3 vDir;

float fbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
  return s;
}
float fbm3(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.07 + vec3(4.1, 1.3, 7.7); a *= 0.5; }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 g = gal * d;                       // referencial galáctico: y = norte galáctico, +x = centro
  vec3 so = vec3(seed * 0.17, seed * 0.11, -seed * 0.13);

  // Via Láctea: faixa fina com bojo largo na direção do centro
  float cen = max(g.x, 0.0);
  float bulge = pow(cen, 6.0);
  float warp = (fbm3(g * 2.4 + so) - 0.5) * 0.06;
  float lat = g.y + warp;
  float width = 0.045 + 0.11 * bulge;
  float band = exp(-pow(lat / width, 2.0));
  float wide = exp(-pow(lat / (width * 2.6), 2.0));
  float halo = exp(-pow(g.y / 0.4, 2.0)) * bulge;
  float clouds = fbm(g * 8.0 + so);
  float knots = pow(fbm(g * 22.0 - so), 3.0);
  float fine = fbm3(g * 60.0 - so);
  float lum = band * (0.15 + 2.2 * clouds * clouds * clouds + 2.5 * knots + 0.3 * fine) + wide * 0.18 * clouds;
  lum *= 0.75 + 2.4 * bulge;
  lum += halo * 0.1;

  // Faixas de poeira: uma fenda escura no meio do plano e filamentos que saem dela
  float dw = fbm3(g * 18.0 + so * 2.0);
  float rift = exp(-pow((lat - 0.004) / (0.012 + 0.035 * bulge), 2.0));
  float fil = smoothstep(0.42, 0.68, fbm(g * 9.0 + vec3(dw * 1.2) + so));
  float dust = max(rift * smoothstep(0.3, 0.6, fbm3(g * 6.0 + so)), fil * exp(-pow(lat / (width * 1.1), 2.0)));
  lum *= 1.0 - 0.92 * clamp(dust, 0.0, 1.0);

  vec3 warm = vec3(1.0, 0.78, 0.55), cool = vec3(0.7, 0.8, 1.0);
  vec3 col = mix(cool, warm, clamp(bulge * 1.6 + (clouds - 0.5) * 0.9, 0.0, 1.0)) * lum * 0.045;

  // Estrelas não resolvidas: um grão fino, mais denso dentro da faixa
  float sg = vnoise(d * 1100.0 + so);
  float sg2 = vnoise(d * 520.0 - so);
  col += vec3(0.85, 0.9, 1.0) * (pow(sg, 22.0) * 0.5 + pow(sg2, 30.0) * 0.8) * (0.25 + 2.5 * band * (1.0 - 0.8 * dust));

  // Nebulosas: emissão com filamentos e glóbulos escuros
  for (int i = 0; i < 6; i++) {
    vec4 n = neb[i];
    if (n.w <= 0.0) continue;
    float a = acos(clamp(dot(d, n.xyz), -1.0, 1.0)) / n.w;
    if (a > 1.8) continue;
    vec3 q = d / n.w + vec3(float(i) * 7.3);
    float shape = fbm(q * 1.6);
    float m = smoothstep(1.45, 0.1, a + (shape - 0.5) * 1.3);
    float fil = fbm(q * 4.0 + vec3(shape * 1.5));
    float em = m * (0.25 + 1.6 * pow(fil, 2.2));
    float dk = smoothstep(0.52, 0.7, fbm3(q * 3.2 - 5.0)) * m;
    vec3 c2 = mix(nebCol[i], nebK[i].rgb, smoothstep(0.35, 0.75, fil));
    col += c2 * em * nebK[i].w;
    col *= 1.0 - 0.7 * dk;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const Skybox = {
  rt: null,
  key: null,

  // Plano galáctico inclinado ~62° em relação à eclíptica de cada sistema (como no Sol real)
  galQ() {
    if (!this._q) this._q = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.08, 0.55, 0.2));
    return this._q;
  },

  init(renderer) {
    const T = THREE;
    this.r = renderer;
    this.scene = new T.Scene();
    const n = (_, k) => Array.from({ length: 6 }, () => (k === 4 ? new T.Vector4() : new T.Vector3()));
    this.mat = new T.ShaderMaterial({
      uniforms: {
        gal: { value: new T.Matrix3() }, seed: { value: 0 },
        neb: { value: n(0, 4) }, nebCol: { value: n(0, 3) }, nebK: { value: n(0, 4) },
      },
      vertexShader: SKYBOX_VERT, fragmentShader: SKYBOX_FRAG, side: T.BackSide, depthWrite: false, depthTest: false,
    });
    this.mesh = new T.Mesh(new T.SphereGeometry(10, 64, 32), this.mat);
    this.scene.add(this.mesh);
    const m4 = new T.Matrix4().makeRotationFromQuaternion(this.galQ().clone().invert());
    this.mat.uniforms.gal.value.setFromMatrix4(m4);
  },

  size() {
    const lvl = typeof Quality !== 'undefined' ? Quality.level : 1;
    return [512, 1024, 1536][lvl] || 1024;
  },

  // Desenha (ou reaproveita) o céu de um setor e devolve a textura cúbica
  build(world, sec) {
    const T = THREE;
    if (!this.r) return null;
    const size = this.size();
    const key = `${world.seed}:${sec.sx}:${sec.sy}:${size}`;
    if (this.rt && this.key === key) return this.rt.texture;
    if (!this.rt || this.rt.width !== size) {
      if (this.rt) this.rt.dispose();
      this.rt = new T.WebGLCubeRenderTarget(size, {
        type: (typeof Post !== 'undefined' && Post.type) || T.UnsignedByteType,
        format: T.RGBAFormat, generateMipmaps: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter,
      });
      this.cam = new T.CubeCamera(0.1, 100, this.rt);
      this.scene.add(this.cam);
    }
    this.key = key;
    const u = this.mat.uniforms;
    u.seed.value = (world.seed % 1000) * 0.37;

    // Nebulosas: algumas fixas no céu do universo (perto do plano galáctico) e uma próxima se o setor tem nebulosa
    const rng = makeRng(hash32(world.seed, 7, 77));
    const gq = this.galQ();
    const pal = [
      [[1.0, 0.22, 0.32], [1.0, 0.55, 0.45]],   // hidrogênio (vermelho rosado)
      [[0.18, 0.62, 0.75], [0.55, 0.9, 0.95]],  // oxigênio (verde-água)
      [[0.32, 0.42, 1.0], [0.7, 0.78, 1.0]],    // reflexão (azul)
      [[0.95, 0.4, 0.2], [1.0, 0.75, 0.5]],     // poeira quente
    ];
    const hueIdx = h => (h >= 300 || h < 20 ? 0 : h < 120 ? 3 : h < 210 ? 1 : 2);
    let k = 0;
    const put = (dir, rad, pi, power) => {
      if (k >= 6) return;
      u.neb.value[k].set(dir.x, dir.y, dir.z, rad);
      u.nebCol.value[k].set(...pal[pi][0]);
      u.nebK.value[k].set(...pal[pi][1], power);
      k++;
    };
    for (let i = 0; i < 4; i++) {
      const lon = rng.range(-Math.PI, Math.PI), lat = rng.range(-0.12, 0.12);
      const dir = new T.Vector3(Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat)).applyQuaternion(gq);
      put(dir, rng.range(0.06, 0.16), rng.int(0, 3), rng.range(0.012, 0.03));
    }
    // nebulosas dos setores vizinhos aparecem pequenas, na direção deles
    const cands = [];
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const s2 = dx || dy ? world.peekSector(sec.sx + dx, sec.sy + dy) : sec;
      if (s2 && s2.nebula) cands.push({ dx, dy, n: s2.nebula, d: Math.hypot(dx, dy) });
    }
    cands.sort((a, b) => a.d - b.d);
    for (const c of cands) {
      if (k >= 6) break;
      const here = c.d === 0;
      const dir = here ? new T.Vector3(0.3, 0.25, 0.9).applyAxisAngle(new T.Vector3(0, 1, 0), (c.n.seed % 628) / 100).normalize()
        : new T.Vector3(c.dx, ((c.n.seed % 100) / 100 - 0.5) * 0.6, c.dy).normalize();
      put(dir, here ? 0.55 : 0.22 / c.d, hueIdx(c.n.hue), here ? 0.06 : 0.035 / c.d);
    }
    for (; k < 6; k++) u.neb.value[k].w = 0;

    const prev = this.r.getRenderTarget();
    this.cam.update(this.r, this.scene);
    this.r.setRenderTarget(prev);
    return this.rt.texture;
  },
};
