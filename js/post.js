'use strict';
// Pipeline HDR da cena planetária: cena → espalhamento atmosférico físico (Rayleigh + Mie, usando a
// profundidade de cada pixel) → efeitos próximos (chamas, plasma) → bloom → tonemapping ACES + gama.
// O mesmo cálculo serve para ver o planeta da órbita e o céu de dentro: não há troca de cena na reentrada.

const FS_VERT = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const ATMO_POST_FRAG = `
uniform sampler2D tColor; uniform sampler2D tDepth; uniform sampler2D tFx;
uniform mat4 projInv; uniform mat4 camWorld; uniform vec3 camPos;
uniform vec3 planetC; uniform float R; uniform float Ra;
uniform vec3 betaR; uniform float betaM; uniform vec3 mieTint; uniform float HR; uniform float HM; uniform float mieG;
uniform vec3 sunDir; uniform vec3 sunRad; uniform float sunCos; uniform float density; uniform float on;
varying vec2 vUv;

vec2 sph(vec3 o, vec3 d, float r) {
  float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c;
  if (h < 0.0) return vec2(1e20, -1e20);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

void main() {
  vec3 scene = texture2D(tColor, vUv).rgb;
  float z = texture2D(tDepth, vUv).x;
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 vp = projInv * vec4(ndc, z * 2.0 - 1.0, 1.0);
  vp.xyz /= vp.w;
  vec4 far4 = projInv * vec4(ndc, 1.0, 1.0);
  vec3 dirV = normalize(far4.xyz / far4.w);
  vec3 rd = normalize((camWorld * vec4(dirV, 0.0)).xyz);
  bool sky = z >= 0.99999;
  float dist = sky ? 1e20 : length(vp.xyz);

  vec3 o = camPos - planetC;
  vec2 ta = sph(o, rd, Ra);
  vec2 tp = sph(o, rd, R);
  if (tp.x > 0.0) dist = min(dist, tp.x);
  float t0 = max(ta.x, 0.0), t1 = min(ta.y, dist);
  float mu = dot(rd, sunDir);

  vec3 col = scene;
  if (on > 0.5 && t1 > t0) {
    const int N = ATMO_N; const int NL = ATMO_NL;
    float ds = (t1 - t0) / float(N);
    // começo de cada pixel deslocado um pouco: troca as faixas dos passos por um grão invisível
    // ruído de gradiente entrelaçado (em vez de ruído branco): o olho quase não vê o grão
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float jit = 0.5 + (ign - 0.5) * 0.3;
    vec3 sumR = vec3(0.0), sumM = vec3(0.0);
    float odR = 0.0, odM = 0.0;
    vec3 bM = vec3(betaM) * mieTint;
    for (int i = 0; i < N; i++) {
      vec3 p = o + rd * (t0 + (float(i) + jit) * ds);
      float h = length(p) - R;
      float dR = exp(-h / HR) * density * ds, dM = exp(-h / HM) * density * ds;
      odR += dR; odM += dM;
      vec2 tl = sph(p, sunDir, Ra);
      // sombra do planeta com penumbra (o sol tem tamanho): sem degrau entre um passo e outro
      float bs = dot(p, sunDir);
      float dc = length(p - sunDir * bs);
      float lightK = bs > 0.0 ? 1.0 : smoothstep(R * 0.985, R * 1.01, dc);
      if (lightK <= 0.0) continue;
      float dl = tl.y / float(NL);
      float lR = 0.0, lM = 0.0;
      for (int j = 0; j < NL; j++) {
        float hl = length(p + sunDir * ((float(j) + 0.5) * dl)) - R;
        lR += exp(-hl / HR) * dl; lM += exp(-hl / HM) * dl;
      }
      vec3 tau = betaR * (odR + lR * density) + bM * 1.1 * (odM + lM * density);
      vec3 att = exp(-tau);
      sumR += att * dR * lightK; sumM += att * dM * lightK;
    }
    float pR = 0.0596831 * (1.0 + mu * mu);
    float g2 = mieG * mieG;
    float pM = 0.1193662 * ((1.0 - g2) * (1.0 + mu * mu)) / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * mieG * mu, 1.5));
    // espalhamento múltiplo aproximado: a luz que já foi espalhada uma vez clareia o céu (sem ele o céu fica escuro demais)
    // (no chão o caminho é curto e o reforço deixaria a paisagem lavada: só o céu recebe tudo)
    float ms = sky ? 1.0 : 0.35;
    vec3 inscatter = sunRad * (sumR * betaR * (pR * (1.0 + 0.9 * ms) + 0.012 * ms) + sumM * bM * (pM + 0.02 * ms));
    vec3 viewT = exp(-(betaR * odR + bM * 1.1 * odM));
    // o olho se adapta ao céu claro: estrelas e Via Láctea somem de dia e voltam no crepúsculo
    float skyL = dot(inscatter, vec3(0.2126, 0.7152, 0.0722));
    float bgK = sky && tp.x < 0.0 ? 1.0 / (1.0 + skyL * 300.0) : 1.0;
    col = scene * viewT * bgK + inscatter;
    if (sky && tp.x < 0.0 && mu > sunCos) col += sunRad * viewT * 9.0 * smoothstep(sunCos, sunCos + (1.0 - sunCos) * 0.35, mu);
  } else if (sky && tp.x < 0.0 && mu > sunCos) {
    col += sunRad * 9.0 * smoothstep(sunCos, sunCos + (1.0 - sunCos) * 0.35, mu);
  }
  // efeitos próximos (chamas, plasma) somados aqui mesmo: um passe de tela cheia a menos
  col += max(texture2D(tFx, vUv).rgb, vec3(0.0));
  gl_FragColor = vec4(col, 1.0);
}`;

const ADD_FX_FRAG = `
uniform sampler2D tBase; uniform sampler2D tFx;
varying vec2 vUv;
void main() {
  vec4 f = texture2D(tFx, vUv);
  // todos os efeitos próximos são aditivos (luz): somam ao fundo
  gl_FragColor = vec4(texture2D(tBase, vUv).rgb + max(f.rgb, vec3(0.0)), 1.0);
}`;

const BRIGHT_FRAG = `
uniform sampler2D tIn; uniform float threshold;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tIn, vUv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float k = max(l - threshold, 0.0) / max(l, 1e-4);
  gl_FragColor = vec4(min(c * k, vec3(60.0)), 1.0);
}`;

const DOWN_FRAG = `
uniform sampler2D tIn; uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec3 a = texture2D(tIn, vUv + texel * vec2(-1.0, -1.0)).rgb;
  vec3 b = texture2D(tIn, vUv + texel * vec2(1.0, -1.0)).rgb;
  vec3 c = texture2D(tIn, vUv + texel * vec2(-1.0, 1.0)).rgb;
  vec3 d = texture2D(tIn, vUv + texel * vec2(1.0, 1.0)).rgb;
  vec3 e = texture2D(tIn, vUv).rgb;
  gl_FragColor = vec4((a + b + c + d) * 0.125 + e * 0.5, 1.0);
}`;

const UP_FRAG = `
uniform sampler2D tIn; uniform sampler2D tPrev; uniform vec2 texel; uniform float k;
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tIn, vUv + texel * vec2(-1.0, 0.0)).rgb + texture2D(tIn, vUv + texel * vec2(1.0, 0.0)).rgb
         + texture2D(tIn, vUv + texel * vec2(0.0, -1.0)).rgb + texture2D(tIn, vUv + texel * vec2(0.0, 1.0)).rgb;
  gl_FragColor = vec4(texture2D(tPrev, vUv).rgb + s * 0.25 * k, 1.0);
}`;

const COMPOSITE_FRAG = `
uniform sampler2D tIn; uniform sampler2D tBloom; uniform float exposure; uniform float bloom;
uniform float time; uniform float heat; uniform float vignette; uniform float flash; uniform float fade;
uniform vec2 sunUV; uniform float sunVis; uniform vec3 sunCol; uniform float aspect; uniform float sunSize;
uniform vec3 wb;
varying vec2 vUv;
// Brilho do sol na lente: halo, raios da abertura, risco horizontal e fantasmas dos elementos ópticos
vec3 lensGlare(vec2 uv) {
  vec2 dv = (uv - sunUV) * vec2(aspect, 1.0);
  float r = length(dv);
  float k = sunSize;
  float glow = exp(-r * 14.0 / k) * 0.4 + exp(-r * 4.0 / k) * 0.035 + 0.0004 / (r * r + 0.0004) * 0.3;
  float a = atan(dv.y, dv.x);
  float spikes = pow(abs(cos(a * 3.0 + 0.3)), 260.0);
  glow += spikes * exp(-r * 16.0 / k) * 0.25;
  float streak = exp(-abs(dv.y) * 420.0) * exp(-abs(dv.x) * 3.5) * 0.07;
  vec3 c = sunCol * (glow + streak);
  // fantasmas: espelhados pelo centro da tela, mais fortes quando o sol está perto do centro
  vec2 axis = vec2(0.5) - sunUV;
  float central = 1.0 - smoothstep(0.2, 0.9, length(axis));
  vec3 gh = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float t = float(i) == 0.0 ? 0.55 : float(i) == 1.0 ? 1.25 : float(i) == 2.0 ? 1.55 : float(i) == 3.0 ? 2.1 : 2.6;
    float rad = float(i) == 0.0 ? 0.03 : float(i) == 1.0 ? 0.07 : float(i) == 2.0 ? 0.025 : float(i) == 3.0 ? 0.12 : 0.05;
    vec3 tint = float(i) == 0.0 ? vec3(0.9, 0.6, 0.3) : float(i) == 1.0 ? vec3(0.3, 0.6, 1.0) : float(i) == 2.0 ? vec3(0.6, 1.0, 0.6) : float(i) == 3.0 ? vec3(0.5, 0.4, 1.0) : vec3(1.0, 0.5, 0.4);
    vec2 gc = sunUV + axis * t;
    float gd = length((uv - gc) * vec2(aspect, 1.0)) / rad;
    float disk = smoothstep(1.0, 0.85, gd) * (0.5 + 0.5 * gd * gd);
    gh += tint * disk;
  }
  c += sunCol * gh * 0.008 * central;
  return c * sunVis;
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float h12(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 uv = vUv;
  // Onda de choque: o ar superaquecido distorce a imagem nas bordas
  if (heat > 0.01) {
    vec2 c = uv - 0.5;
    float r = length(c);
    uv += c / max(r, 1e-3) * sin(r * 60.0 - time * 22.0) * 0.0025 * heat * smoothstep(0.15, 0.7, r);
  }
  vec3 c = texture2D(tIn, uv).rgb + texture2D(tBloom, uv).rgb * bloom;
  if (sunVis > 0.001) c += lensGlare(vUv);
  c *= exposure * wb;
  c = aces(c);
  c = pow(c, vec3(1.0 / 2.2));
  vec2 q = vUv - 0.5;
  c *= 1.0 - vignette * dot(q, q) * 1.6;
  c = mix(c, vec3(1.0, 0.45, 0.18), heat * 0.18 * smoothstep(0.25, 0.75, length(q)));
  c = mix(c, vec3(1.0, 0.2, 0.15), flash);
  c *= fade;
  c += (h12(vUv * 1000.0 + time) - 0.5) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}`;

const Post = {
  ok: false,
  // Balanço de branco para a luz de uma estrela (cor linear): 80% de correção, brilho preservado
  wbFor(col, out) {
    const lum = 0.2126 * col.r + 0.7152 * col.g + 0.0722 * col.b, k = 0.8;
    out = out || [1, 1, 1];
    out[0] = Math.pow(lum / Math.max(col.r, 0.05), k);
    out[1] = Math.pow(lum / Math.max(col.g, 0.05), k);
    out[2] = Math.pow(lum / Math.max(col.b, 0.05), k);
    return out;
  },

  init(renderer) {
    const T = THREE;
    this.r = renderer;
    const gl = renderer.getContext();
    this.webgl2 = renderer.capabilities.isWebGL2;
    const canHalf = this.webgl2 && !!gl.getExtension('EXT_color_buffer_float');
    this.type = canHalf ? T.HalfFloatType : T.UnsignedByteType;
    this.quadScene = new T.Scene();
    this.quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    const mk = (frag, uniforms) => new T.ShaderMaterial({ uniforms, vertexShader: FS_VERT, fragmentShader: frag, depthTest: false, depthWrite: false });
    this.mAtmo = mk(ATMO_POST_FRAG, {
      tColor: { value: null }, tDepth: { value: null }, tFx: { value: null }, projInv: { value: new T.Matrix4() }, camWorld: { value: new T.Matrix4() },
      camPos: { value: new T.Vector3() }, planetC: { value: new T.Vector3() }, R: { value: 1 }, Ra: { value: 1 },
      betaR: { value: new T.Vector3() }, betaM: { value: 0 }, mieTint: { value: new T.Vector3(1, 1, 1) }, HR: { value: 1 }, HM: { value: 1 },
      mieG: { value: 0.76 }, sunDir: { value: new T.Vector3(0, 1, 0) }, sunRad: { value: new T.Vector3(1, 1, 1) },
      sunCos: { value: 0.9998 }, density: { value: 1 }, on: { value: 1 },
    });
    this.mAtmo.defines = { ATMO_N: Quality.p.atmoN, ATMO_NL: Quality.p.atmoNL };
    Quality.onChange(p => { this.mAtmo.defines = { ATMO_N: p.atmoN, ATMO_NL: p.atmoNL }; this.mAtmo.needsUpdate = true; });
    this.mFx = mk(ADD_FX_FRAG, { tBase: { value: null }, tFx: { value: null } });
    this.mBright = mk(BRIGHT_FRAG, { tIn: { value: null }, threshold: { value: 1.0 } });
    this.mDown = mk(DOWN_FRAG, { tIn: { value: null }, texel: { value: new T.Vector2() } });
    this.mUp = mk(UP_FRAG, { tIn: { value: null }, tPrev: { value: null }, texel: { value: new T.Vector2() }, k: { value: 1 } });
    this.mComp = mk(COMPOSITE_FRAG, {
      tIn: { value: null }, tBloom: { value: null }, exposure: { value: 1 }, wb: { value: new T.Vector3(1, 1, 1) }, bloom: { value: 0.55 }, time: { value: 0 },
      heat: { value: 0 }, vignette: { value: 0.35 }, flash: { value: 0 }, fade: { value: 1 },
      sunUV: { value: new T.Vector2() }, sunVis: { value: 0 }, sunCol: { value: new T.Vector3() }, aspect: { value: 1 }, sunSize: { value: 1 },
    });
    this.w = this.h = 0;
    this.ok = true;
  },

  makeTargets(w, h) {
    const T = THREE;
    for (const t of [this.rtScene, this.rtFx, this.rtAtmo, this.rtMix, ...(this.mips || []), ...(this.ups || [])]) if (t) t.dispose();
    if (this.depthTex) this.depthTex.dispose();
    const opt = { type: this.type, format: T.RGBAFormat, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false };
    this.depthTex = new T.DepthTexture(w, h);
    this.depthTex.type = this.webgl2 ? T.UnsignedIntType : T.UnsignedShortType;
    this.depthTex.format = T.DepthFormat;
    this.rtScene = new T.WebGLRenderTarget(w, h, { ...opt, depthBuffer: true });
    this.rtScene.depthTexture = this.depthTex;
    this.rtFx = new T.WebGLRenderTarget(w, h, { ...opt, depthBuffer: true });
    this.rtFx.depthTexture = this.depthTex; // mesma profundidade: chamas e plasma ficam atrás do que estiver na frente
    this.rtAtmo = new T.WebGLRenderTarget(w, h, opt);
    this.rtMix = new T.WebGLRenderTarget(w, h, opt);
    this.mips = [];
    this.ups = [];
    let mw = w, mh = h;
    for (let i = 0; i < 6; i++) {
      mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1);
      this.mips.push(new T.WebGLRenderTarget(mw, mh, opt));
      this.ups.push(new T.WebGLRenderTarget(mw, mh, opt));
    }
    this.w = w; this.h = h;
  },

  pass(mat, target) {
    this.quad.material = mat;
    this.r.setRenderTarget(target);
    this.r.render(this.quadScene, this.quadCam);
  },

  // atmo: { planetC, R, Ra, betaR[3], betaM, mieTint[3], HR, HM, mieG, sunDir, sunRad[3], sunCos, density }
  render(scene, camera, atmo, fx = {}) {
    const r = this.r;
    const size = r.getDrawingBufferSize(this.tmpV || (this.tmpV = new THREE.Vector2()));
    if (size.x !== this.w || size.y !== this.h) this.makeTargets(size.x, size.y);
    const prevAuto = r.autoClear;

    // 1) Cena principal (camada 0)
    camera.layers.set(0);
    r.autoClear = true;
    r.setRenderTarget(this.rtScene);
    r.setClearColor(0x000000, 1);
    r.render(scene, camera);

    // 2) Efeitos próximos (camada 1), com o mesmo buffer de profundidade
    camera.layers.set(1);
    r.setRenderTarget(this.rtFx);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    r.autoClear = false;
    const bg = scene.background; scene.background = null;
    r.render(scene, camera);
    scene.background = bg;
    r.autoClear = true;
    camera.layers.set(0);
    r.setClearColor(0x000000, 1);

    // 3) Atmosfera
    const u = this.mAtmo.uniforms;
    u.tColor.value = this.rtScene.texture;
    u.tDepth.value = this.depthTex;
    u.tFx.value = this.rtFx.texture;
    u.projInv.value.copy(camera.projectionMatrixInverse);
    u.camWorld.value.copy(camera.matrixWorld);
    u.camPos.value.setFromMatrixPosition(camera.matrixWorld);
    u.on.value = atmo && atmo.density > 1e-4 ? 1 : 0;
    if (atmo) {
      u.planetC.value.copy(atmo.planetC);
      u.R.value = atmo.R; u.Ra.value = atmo.Ra;
      u.betaR.value.set(...atmo.betaR); u.betaM.value = atmo.betaM; u.mieTint.value.set(...atmo.mieTint);
      u.HR.value = atmo.HR; u.HM.value = atmo.HM; u.mieG.value = atmo.mieG;
      u.sunDir.value.copy(atmo.sunDir); u.sunRad.value.set(...atmo.sunRad); u.sunCos.value = atmo.sunCos;
      u.density.value = atmo.density;
    }
    this.pass(this.mAtmo, this.rtMix);

    // 5) Bloom em cadeia de mipmaps (desligado na qualidade baixa)
    const useBloom = Quality.p.bloom;
    let prev = this.rtMix;
    if (useBloom) {
    this.mBright.uniforms.tIn.value = this.rtMix.texture;
    this.mBright.uniforms.threshold.value = fx.threshold ?? 1.0;
    this.pass(this.mBright, this.mips[0]);
    for (let i = 1; i < this.mips.length; i++) {
      this.mDown.uniforms.tIn.value = this.mips[i - 1].texture;
      this.mDown.uniforms.texel.value.set(1 / this.mips[i - 1].width, 1 / this.mips[i - 1].height);
      this.pass(this.mDown, this.mips[i]);
    }
    const n = this.mips.length;
    prev = this.mips[n - 1];
    for (let i = n - 2; i >= 0; i--) {
      this.mUp.uniforms.tIn.value = prev.texture;
      this.mUp.uniforms.tPrev.value = this.mips[i].texture;
      this.mUp.uniforms.texel.value.set(1 / prev.width, 1 / prev.height);
      this.mUp.uniforms.k.value = 1.0;
      this.pass(this.mUp, this.ups[i]);
      prev = this.ups[i];
    }
    }

    // 6) Composição final na tela
    const c = this.mComp.uniforms;
    c.tIn.value = this.rtMix.texture;
    c.tBloom.value = prev.texture;
    c.exposure.value = fx.exposure ?? 1;
    // balanço de branco: o olho se acostuma com a cor da estrela (sol amarelado não deixa o céu verde)
    if (fx.wb) c.wb.value.set(fx.wb[0], fx.wb[1], fx.wb[2]); else c.wb.value.set(1, 1, 1);
    c.bloom.value = useBloom ? fx.bloom ?? 0.5 : 0;
    c.time.value = (fx.time ?? 0) % 1000;
    c.heat.value = fx.heat ?? 0;
    c.flash.value = fx.flash ?? 0;
    c.fade.value = fx.fade ?? 1;
    const sun = fx.sun;
    c.sunVis.value = sun ? sun.vis : 0;
    if (sun) { c.sunUV.value.set(sun.uv[0], sun.uv[1]); c.sunCol.value.set(...sun.col); c.sunSize.value = sun.size; }
    c.aspect.value = this.w / Math.max(1, this.h);
    this.pass(this.mComp, null);
    r.autoClear = prevAuto;
  },

  // As cores do jogo foram escritas para a tela (sRGB). Para a iluminação física, viram lineares.
  linearize(root) {
    const lin = c => { if (c && c.isColor) c.convertSRGBToLinear(); };
    root.traverse(o => {
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats) {
        if (!m || m.userData.lin) continue;
        m.userData.lin = true;
        if (m.isShaderMaterial) {
          for (const k in m.uniforms) lin(m.uniforms[k].value);
          continue;
        }
        const prev = m.onBeforeCompile;
        m.onBeforeCompile = (sh, r) => {
          if (prev) prev.call(m, sh, r);
          const f = sh.fragmentShader;
          if (f.includes('#include <color_fragment>')) {
            sh.fragmentShader = f.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(2.2));');
          } else if (f.includes('#include <map_fragment>')) {
            sh.fragmentShader = f.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = pow(max(diffuseColor.rgb, vec3(0.0)), vec3(2.2));');
          }
          sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance = pow(max(totalEmissiveRadiance, vec3(0.0)), vec3(2.2));');
        };
        const prevKey = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
        m.customProgramCacheKey = () => prevKey() + '|lin';
        m.needsUpdate = true;
      }
    });
  },

  // Põe um objeto (e filhos) na camada de efeitos próximos
  fxLayer(o) {
    o.traverse(c => c.layers.set(1));
  },
};

// Dissolução entre cenas: congela o último quadro numa tela por cima e o desvanece.
const Fade = {
  pending: null,
  request(fn) { this.pending = fn; },
  // Chamado logo depois de desenhar o quadro, enquanto o buffer do WebGL ainda tem a imagem.
  flush(canvas, overlay) {
    const fn = this.pending;
    if (!fn) return;
    this.pending = null;
    let c = this.cv;
    if (!c) {
      c = this.cv = document.createElement('canvas');
      c.id = 'fade';
      c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;opacity:0';
      canvas.after(c);
    }
    c.width = canvas.width;
    c.height = canvas.height;
    const x = c.getContext('2d');
    try {
      x.drawImage(canvas, 0, 0);
      if (overlay) x.drawImage(overlay, 0, 0, c.width, c.height);
    } catch { /* sem captura: troca direta */ }
    c.style.transition = 'none';
    c.style.opacity = '1';
    fn();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      c.style.transition = 'opacity 0.85s ease-out';
      c.style.opacity = '0';
    }));
  },
};
