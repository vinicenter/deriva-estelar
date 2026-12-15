'use strict';
// Vegetação rasteira perto do jogador: tufos de capim instanciados que balançam com o vento.
// Só existe num raio de ~40 m em volta de quem anda ou de quem voa baixo; é refeita quando ele se afasta.
// Leve para a TV: um único InstancedMesh, poucas lâminas por tufo e nenhum alfa.

const FLORA_TYPES = {
  oceanico: { density: 0.85, col: [78, 124, 50], dry: [138, 132, 74], h: [0.35, 0.8] },
  exuberante: { density: 1, col: [56, 116, 44], dry: [96, 126, 52], h: [0.5, 1.1] },
  toxico: { density: 0.45, col: [140, 142, 52], dry: [120, 110, 46], h: [0.3, 0.6] },
  rochoso: { density: 0.18, col: [128, 120, 84], dry: [150, 136, 96], h: [0.2, 0.4] },
  desertico: { density: 0.08, col: [158, 136, 86], dry: [176, 150, 98], h: [0.25, 0.45] },
};

const Flora = {
  mesh: null,
  R: 40,
  STEP: 1.25,
  cx: 1e9, cy: 1e9,

  build(surf, p) {
    this.dispose();
    const cfg = FLORA_TYPES[p.typeKey];
    if (!cfg) return;
    const T = THREE;
    this.cfg = cfg;
    this.surf = surf;
    this.N = makeNoise(p.seed ^ 0x1f10a);
    // tufo: 9 lâminas afiladas, de base mais escura para ponta clara. Cada lâmina tem as duas faces
    // (triângulo repetido ao contrário), todas com a normal para cima: o capim recebe a luz como o chão
    const pos = [], col = [], nor = [];
    const rng = makeRng(p.seed ^ 0x77);
    for (let b = 0; b < 9; b++) {
      const a = rng.range(0, TAU), r = rng.range(0, 0.16), lean = rng.range(0.1, 0.5), h = rng.range(0.6, 1), w = rng.range(0.05, 0.09);
      const bx = Math.cos(a) * r, bz = Math.sin(a) * r, dx = Math.cos(a) * lean * h, dz = Math.sin(a) * lean * h;
      const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
      const A = [bx - px, 0, bz - pz], Bv = [bx + px, 0, bz + pz], C = [bx + dx, h, bz + dz];
      pos.push(...A, ...Bv, ...C, ...Bv, ...A, ...C);
      for (let k = 0; k < 2; k++) col.push(0.66, 0.7, 0.56, 0.66, 0.7, 0.56, 0.86, 0.92, 0.66);
      for (let k = 0; k < 6; k++) nor.push(0, 1, 0);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
    const U = { uTime: { value: 0 } };
    m.userData.uTime = U.uTime;
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
          float gust = sin(uTime * 0.6 + ip.x * 0.03) * 0.5 + 0.5;
          float w = (sin(uTime * 1.7 + ip.x * 0.21 + ip.z * 0.17) * 0.14 + sin(uTime * 3.3 + ip.x * 0.7) * 0.05) * (0.5 + gust);
          float k = position.y * position.y;
          transformed.x += w * k;
          transformed.z += w * 0.6 * k;
        }`);
    };
    m.customProgramCacheKey = () => 'flora2';
    const n = Math.ceil(((2 * this.R) / this.STEP) ** 2);
    const im = new T.InstancedMesh(g, m, n);
    // a cor por tufo precisa existir com o tamanho cheio antes de zerar a contagem
    im.instanceColor = new T.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    im.count = 0;
    im.frustumCulled = false;
    im.receiveShadow = true;
    this.mesh = im;
    this.mat = m;
    this.cx = this.cy = 1e9;
    return im;
  },

  // Recoloca os tufos em volta de (x, y) quando o centro anda mais de 10 m
  update(x, y, show, time) {
    if (!this.mesh) return;
    this.mesh.visible = show;
    this.mat.userData.uTime.value = time;
    if (!show || Math.hypot(x - this.cx, y - this.cy) < 10) return;
    this.cx = x; this.cy = y;
    const S = this.surf, N = this.N, cfg = this.cfg, R = this.R, st = this.STEP;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    const lv = S.level, x0 = Math.floor((x - R) / st), y0 = Math.floor((y - R) / st), nn = Math.ceil((2 * R) / st);
    let n = 0;
    for (let j = 0; j < nn; j++) for (let i = 0; i < nn; i++) {
      const gx = x0 + i, gy = y0 + j;
      // posição e sorteio fixos por célula do mundo: o capim não "pula" quando a grade se move
      const hsh = (Math.imul(gx, 73856093) ^ Math.imul(gy, 19349663)) >>> 0;
      const r1 = (hsh % 1000) / 1000, r2 = ((hsh >>> 10) % 1000) / 1000, r3 = ((hsh >>> 20) % 1000) / 1000;
      const wx = (gx + r1) * st, wy = (gy + r2) * st;
      if (Math.hypot(wx - x, wy - y) > R) continue;
      const patch = N.noise3(wx * 0.045, wy * 0.045, 3.3) * 0.75 + N.noise3(wx * 0.2, wy * 0.2, 7.1) * 0.25;
      if (patch > 0.35 + cfg.density * 0.45 * (0.6 + r3 * 0.4)) continue;
      if (S.atBase && Math.hypot(wx, wy) < 205) continue; // nada sobre a laje do elevador
      const h = S.groundAt(wx, wy);
      if (isFinite(lv) && h < lv + 2.6) continue; // praia e beira d'água ficam sem capim
      const slope = Math.abs(S.groundAt(wx + 1, wy) - h) + Math.abs(S.groundAt(wx, wy + 1) - h);
      if (slope > 0.9) continue;
      // verde vivo nas manchas fechadas, palha nas bordas e nos tufos isolados
      const dryK = Math.min(1, Math.max(0, (patch - 0.38) * 2.5 + r2 * 0.2));
      const k = (0.8 + r3 * 0.3) * 1.15;
      c.setRGB(lerp(cfg.col[0], cfg.dry[0], dryK) / 255 * k, lerp(cfg.col[1], cfg.dry[1], dryK) / 255 * k, lerp(cfg.col[2], cfg.dry[2], dryK) / 255 * k);
      const s = cfg.h[0] + (cfg.h[1] - cfg.h[0]) * r3;
      q.setFromAxisAngle(up, r1 * TAU);
      m4.compose(pos.set(wx, h - 0.05, wy), q, sc.set(s * (0.8 + r2 * 0.5), s, s * (0.8 + r2 * 0.5)));
      this.mesh.setMatrixAt(n, m4);
      this.mesh.setColorAt(n, c);
      if (++n >= this.mesh.instanceMatrix.count) break;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  },

  dispose() {
    if (this.mesh) {
      this.mesh.parent?.remove(this.mesh);
      this.mesh.geometry.dispose();
      this.mesh.material.dispose();
    }
    this.mesh = null;
    this.mat = null;
  },
};
