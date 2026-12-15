'use strict';
// Texturas procedurais de alta definição (geradas em canvas 2D de forma incremental
// e enviadas à GPU pelo renderizador 3D sem travar quadros).
// O canal alfa do mapa planetário codifica relevo físico + máscara oceânica (< 46 = oceano líquido)
// para permitir normal-mapping procedural e reflexo especular solar nos mares e geleiras.

const Tex = {
  cache: new Map(),
  queue: [],
  pending: new Set(),

  get(id, factory) {
    const c = this.cache.get(id);
    if (c) return c;
    if (!this.pending.has(id)) {
      this.pending.add(id);
      this.queue.push({ id, it: factory() });
    }
    return null;
  },

  pump(budgetMs = 6.5) {
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < budgetMs) {
      const job = this.queue[0];
      const r = job.it.next();
      if (r.done) {
        this.queue.shift();
        this.pending.delete(job.id);
        this.cache.set(job.id, r.value);
      }
    }
  },

  drop(id) {
    this.cache.delete(id);
    this.pending.delete(id);
    this.queue = this.queue.filter(j => j.id !== id);
  },

  clear() {
    this.cache.clear();
    this.pending.clear();
    this.queue.length = 0;
  },
};

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Cor + altura normalizada em um ponto (nx, ny, nz) da esfera unitária; ny é o eixo dos polos.
// Retorna [r, g, b, alphaHeight] onde alphaHeight ∈ [10..255] (< 46 = líquido especular liso).
function planetSurface(p) {
  const N = makeNoise(p.seed);
  const rng = makeRng(p.seed ^ 0x9e3779b9);
  const pal = makePalette(p.type.palette);
  const type = p.typeKey;
  const craters = [];
  if (type === 'rochoso' || type === 'gelado' || type === 'desertico') {
    const n = type === 'rochoso' ? 28 : 12;
    for (let i = 0; i < n; i++) {
      const z = rng.range(-1, 1), a = rng.range(0, TAU), s = Math.sqrt(1 - z * z);
      craters.push([Math.cos(a) * s, z, Math.sin(a) * s, rng.range(0.04, 0.21)]);
    }
  }
  const storms = [];
  if (type === 'gasoso') {
    const ns = rng.int(1, 3);
    for (let i = 0; i < ns; i++) {
      const lon = rng.range(0, TAU), lat = rng.range(-0.5, 0.5);
      storms.push([Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon), rng.range(0.11, 0.23), rng.pick([[215, 95, 62], [245, 220, 185], [160, 110, 85]])]);
    }
  }
  const seaLevel = type === 'exuberante' ? 0.46 : 0.55;
  const bandFreq = rng.range(8, 15);
  const s = 1.75;
  const deep = hexToRgb('#03102a');
  const midSea = hexToRgb(type === 'exuberante' ? '#0d3f66' : '#0d366c');
  const shallow = hexToRgb(type === 'exuberante' ? '#248da8' : '#2c88c4');
  const sand = hexToRgb('#d4be86'), grass = hexToRgb('#3f7334'), highland = hexToRgb('#6d685c');
  const jungleA = hexToRgb('#2d7d32'), jungleB = hexToRgb('#0e3c1e'), savanna = hexToRgb('#6d8c38');

  return function (nx, ny, nz) {
    let col, hVal = 0.5, isWater = false;
    if (type === 'gasoso') {
      const warp = N.fbm(nx * 2.2, ny * 2.2, nz * 2.2, 5);
      const eddy = N.ridged(nx * 5 + warp * 2, ny * 9, nz * 5 - warp * 2, 3);
      let t = 0.5 + 0.5 * Math.sin(ny * bandFreq + warp * 6.2 + eddy * 1.1);
      t = t * 0.72 + N.fbm(nx * 7, ny * 16, nz * 7, 4) * 0.28;
      col = pal(t);
      hVal = 0.42 + t * 0.25 + eddy * 0.12;
      for (const st of storms) {
        const dd = Math.acos(clamp(nx * st[0] + ny * st[1] + nz * st[2], -1, 1));
        const k = dd / st[3];
        if (k < 1) {
          const swirl = 0.5 + 0.5 * Math.sin(k * 16 + warp * 8);
          col = mixRgb(col, st[4], (1 - k * k) * (0.65 + 0.25 * swirl));
          hVal += (1 - k) * 0.18;
        }
      }
      if (p.hueShift) col = hueShift(col, p.hueShift);
    } else if (type === 'oceanico' || type === 'exuberante') {
      const warp = N.fbm(nx * 3.4, ny * 3.4, nz * 3.4, 3) * 0.18;
      const h = N.fbm((nx + warp) * s, (ny + warp) * s, (nz + warp) * s, 6);
      const ridge = N.ridged(nx * 4.2, ny * 4.2, nz * 4.2, 4);
      const polar = Math.abs(ny) + N.noise3(nx * 5, ny * 5, nz * 5) * 0.09;
      if (polar > 0.89) {
        col = [238, 246, 252];
        hVal = 0.62 + ridge * 0.1;
      } else if (h < seaLevel) {
        const u = clamp(h / seaLevel, 0, 1);
        col = u < 0.72 ? mixRgb(deep, midSea, u / 0.72) : mixRgb(midSea, shallow, Math.pow((u - 0.72) / 0.28, 1.5));
        isWater = true;
      } else {
        const lh = clamp((h - seaLevel) / (1 - seaLevel) + ridge * 0.14 - 0.06, 0, 1);
        if (lh < 0.045) {
          col = sand;
        } else if (type === 'exuberante') {
          const humid = N.fbm(nx * 4, ny * 4 + 9, nz * 4, 3);
          col = mixRgb(humid > 0.5 ? jungleA : savanna, jungleB, clamp(lh * 1.9, 0, 1));
        } else {
          col = mixRgb(sand, grass, clamp((lh - 0.03) * 5, 0, 1));
        }
        if (lh > 0.42) col = mixRgb(col, highland, clamp((lh - 0.42) * 2.4, 0, 1));
        if (lh > 0.66) col = mixRgb(col, [240, 244, 249], clamp((lh - 0.66) * 3.2, 0, 1));
        hVal = 0.25 + lh * 0.72;
      }
    } else if (type === 'vulcanico') {
      const base = N.fbm(nx * s, ny * s, nz * s, 5);
      const r = N.ridged(nx * 2.7, ny * 2.7, nz * 2.7, 5);
      col = pal(base);
      hVal = 0.25 + base * 0.65 - (r > 0.78 ? (r - 0.78) * 1.2 : 0);
      if (r > 0.8) {
        const hot = clamp((r - 0.8) * 6.5, 0, 1);
        col = mixRgb(col, [255, 120 + hot * 125, 25 + hot * 60], hot);
      }
    } else if (type === 'gelado') {
      const base = N.fbm(nx * s, ny * s, nz * s, 5);
      const r = N.ridged(nx * 3.3, ny * 3.3, nz * 3.3, 4);
      col = pal(base);
      hVal = 0.35 + base * 0.5 + (r > 0.82 ? -(r - 0.82) * 1.6 : 0);
      if (r > 0.83) col = mixRgb(col, [52, 108, 175], clamp((r - 0.83) * 6, 0, 1));
    } else if (type === 'cristalino') {
      const f = N.fbm(nx * 2.4, ny * 2.4, nz * 2.4, 4);
      const q = Math.floor(f * 8) / 8;
      const facet = N.ridged(nx * 6.5, ny * 6.5, nz * 6.5, 3);
      col = mixRgb(pal(q), pal(clamp(q + 0.15, 0, 1)), facet * 0.45);
      hVal = 0.25 + q * 0.55 + facet * 0.2;
      if (N.noise3(nx * 38, ny * 38, nz * 38) > 0.91) col = mixRgb(col, [245, 238, 255], 0.82);
    } else if (type === 'toxico') {
      const warp = N.fbm(nx * 2.4, ny * 2.4, nz * 2.4, 4);
      const t = 0.5 + 0.5 * Math.sin(ny * 6.5 + warp * 6.5);
      const pool = N.ridged(nx * 3.5, ny * 3.5, nz * 3.5, 3);
      col = pal(t * 0.68 + N.fbm(nx * 5.5, ny * 5.5, nz * 5.5, 4) * 0.32);
      if (pool > 0.86) { col = mixRgb(col, [185, 225, 55], 0.65); isWater = true; }
      hVal = 0.3 + t * 0.5;
    } else if (type === 'desertico') {
      const h = N.fbm(nx * s, ny * s, nz * s, 5);
      const canyon = N.ridged(nx * 2.6, ny * 2.6, nz * 2.6, 4);
      const dune = 0.5 + 0.5 * Math.sin((nx * 3.5 + ny * 9.5 + nz * 2) * 7 + h * 11);
      let v = h * 0.82 + dune * 0.13;
      if (canyon > 0.82) v -= (canyon - 0.82) * 1.4;
      col = pal(v);
      hVal = clamp(0.22 + v * 0.65 + dune * 0.08, 0.2, 1);
    } else {
      const h = N.fbm(nx * s, ny * s, nz * s, 6);
      const r = N.ridged(nx * 3.8, ny * 3.8, nz * 3.8, 3);
      col = pal(h * 0.82 + r * 0.18);
      hVal = 0.22 + h * 0.6 + r * 0.18;
    }

    for (const [cx, cy, cz, cr] of craters) {
      const dd = Math.acos(clamp(nx * cx + ny * cy + nz * cz, -1, 1));
      if (dd < cr) {
        const k = dd / cr;
        if (k > 0.8) {
          const rim = 1 - Math.abs(k - 0.9) / 0.1;
          col = mixRgb(col, [255, 255, 255], 0.2 * rim);
          hVal = clamp(hVal + 0.22 * rim, 0.2, 1);
        } else {
          const bowl = 1 - (k / 0.8) * (k / 0.8);
          col = mixRgb(col, [12, 12, 16], 0.28 * bowl);
          hVal = clamp(hVal - 0.24 * bowl, 0.19, 1);
        }
      }
    }
    const alphaByte = isWater ? 26 : Math.round(clamp(52 + hVal * 203, 52, 255));
    return [col[0], col[1], col[2], alphaByte];
  };
}

const hasClouds = p => p.typeKey === 'oceanico' || p.typeKey === 'exuberante' || p.typeKey === 'toxico' || p.typeKey === 'gelado';

// Mapa equirretangular de alta definição compatível com as UVs de THREE.SphereGeometry.
function* planetMapJob(p) {
  const big = p.typeKey === 'gasoso';
  const W = big ? 1024 : 1024, H = W / 2;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const surf = planetSurface(p);
  for (let py = 0; py < H; py++) {
    const theta = ((py + 0.5) / H) * Math.PI;
    const st = Math.sin(theta), ct = Math.cos(theta);
    for (let px = 0; px < W; px++) {
      const phi = ((px + 0.5) / W) * TAU;
      const col = surf(-Math.cos(phi) * st, ct, Math.sin(phi) * st);
      const i = (py * W + px) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = col[3];
    }
    if (py % 4 === 3) yield;
  }
  ctx.putImageData(img, 0, 0);

  let clouds = null;
  if (hasClouds(p)) {
    const CW = 768, CH = 384;
    clouds = makeCanvas(CW, CH);
    const cctx = clouds.getContext('2d');
    const cimg = cctx.createImageData(CW, CH);
    const cd = cimg.data;
    const N = makeNoise(p.seed + 77);
    const isTox = p.typeKey === 'toxico';
    const isIce = p.typeKey === 'gelado';
    const crgb = isTox ? [222, 232, 138] : isIce ? [232, 244, 255] : [255, 255, 255];
    for (let py = 0; py < CH; py++) {
      const theta = ((py + 0.5) / CH) * Math.PI;
      const st = Math.sin(theta), ct = Math.cos(theta);
      for (let px = 0; px < CW; px++) {
        const phi = ((px + 0.5) / CW) * TAU;
        const x = -Math.cos(phi) * st, y = ct, z = Math.sin(phi) * st;
        const w = N.fbm(x * 2.1, y * 2.1, z * 2.1, 3) * 0.55;
        const v = N.fbm((x + w) * 3.4 + 11, (y + w * 0.5) * (isTox ? 6.5 : 4.1) + 5, (z - w) * 3.4, 5);
        const i = (py * CW + px) * 4;
        cd[i] = crgb[0]; cd[i + 1] = crgb[1]; cd[i + 2] = crgb[2];
        const thresh = isTox ? 0.43 : isIce ? 0.58 : 0.5;
        cd[i + 3] = clamp((v - thresh) * (isTox ? 2.6 : 3.3), 0, isTox ? 0.78 : 0.92) * 255;
      }
      if (py % 6 === 5) yield;
    }
    cctx.putImageData(cimg, 0, 0);
  }
  return { map: c, clouds };
}

function* nebulaJob(n) {
  const size = 256;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const N = makeNoise(n.seed);
  const base = hueShift([85, 145, 255], n.hue - 225);
  const alt = hueShift([255, 105, 195], n.hue - 225);
  const core = hueShift([190, 240, 255], n.hue - 225);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / size * 2 - 1, ny = y / size * 2 - 1;
      const rr = Math.sqrt(nx * nx + ny * ny);
      const warp = N.fbm(nx * 1.8, ny * 1.8, 2.1, 3) * 0.45;
      const f = N.fbm((nx + warp) * 2.4 + 3, (ny - warp) * 2.4 + 7, 0.5, 5);
      const fil = N.ridged(nx * 3.2 + warp, ny * 3.2, 1.3, 4);
      const fall = clamp(1 - rr, 0, 1);
      const a = clamp((f * 0.7 + fil * 0.42 - 0.36) * 2.0, 0, 1) * fall * fall;
      let col = mixRgb(base, alt, N.fbm(nx * 1.6, ny * 1.6, 4.2, 3));
      if (fil > 0.78) col = mixRgb(col, core, (fil - 0.78) * 2.8);
      const i = (y * size + x) * 4;
      d[i] = col[0] * a; d[i + 1] = col[1] * a; d[i + 2] = col[2] * a; d[i + 3] = 255;
    }
    if (y % 20 === 19) yield;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ---- Texturas pequenas e compartilhadas ----
function glowCanvas() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.16, 'rgba(255,255,255,0.62)');
  g.addColorStop(0.42, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return c;
}

// Reflexo estelar anamórfico + pontas de difração.
function starFlareCanvas() {
  const S = 256, H = S / 2, c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(H, H, 0, H, H, H);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.45)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.06)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const spike = (rot, len, w, op) => {
    ctx.save();
    ctx.translate(H, H);
    ctx.rotate(rot);
    const lg = ctx.createLinearGradient(-len, 0, len, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.5, `rgba(255,255,255,${op})`);
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.ellipse(0, 0, len, w, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  };
  spike(0, H * 0.96, 3.2, 0.72);
  spike(Math.PI / 2, H * 0.78, 2.4, 0.5);
  spike(Math.PI / 4, H * 0.46, 1.4, 0.25);
  spike(-Math.PI / 4, H * 0.46, 1.4, 0.25);
  return c;
}

function haloRingCanvas() {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 28, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.2, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return c;
}

// Faixas radiais finas dos anéis planetários (u = raio interno → externo).
function ringCanvas(seed, rgb) {
  const W = 512, c = makeCanvas(W, 4);
  const ctx = c.getContext('2d');
  const N = makeNoise(seed);
  const alt = hueShift(rgb, 18);
  for (let x = 0; x < W; x++) {
    const t = x / (W - 1);
    const fine = 0.5 + 0.5 * Math.sin(t * 140 + N.noise3(t * 20, 1, 1) * 5);
    let a = N.fbm(t * 11, 0.5, 0.5, 5) * 0.8 + fine * 0.2;
    a = clamp((a - 0.28) * 1.65, 0, 1) * Math.sin(t * Math.PI) * 0.92;
    if (t > 0.57 && t < 0.635) a *= 0.06; // divisão de Cassini
    if (t > 0.81 && t < 0.83) a *= 0.18;  // lacuna de Encke
    const col = mixRgb(rgb, alt, fine * 0.5);
    ctx.fillStyle = `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${a})`;
    ctx.fillRect(x, 0, 1, 4);
  }
  return c;
}

// Degradê ao longo do comprimento (feixes de pulsar, jatos relativísticos e Farol).
function beamCanvas() {
  const c = makeCanvas(4, 128);
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  return c;
}

function glyphCanvas() {
  const c = makeCanvas(64, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 64, 256);
  ctx.fillStyle = '#fff';
  const rng = makeRng(31);
  for (let i = 0; i < 14; i++) {
    const y = 14 + i * 16;
    const w = 10 + rng.int(0, 4) * 8;
    ctx.fillRect(32 - w / 2, y, w, 4);
    if (rng.chance(0.5)) ctx.fillRect(32 - 2, y - 6, 4, 6);
    if (rng.chance(0.35)) {
      ctx.beginPath();
      ctx.arc(32 + (rng.chance(0.5) ? -w / 2 - 4 : w / 2 + 4), y + 2, 2.2, 0, TAU);
      ctx.fill();
    }
  }
  return c;
}

// Anel de bússola desenhado no plano de voo em volta da nave.
function compassCanvas() {
  const S = 512, c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  ctx.translate(S / 2, S / 2);
  ctx.strokeStyle = 'rgba(255,181,71,0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, S * 0.46, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(111,227,255,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, 0, S * 0.34, 0, TAU);
  ctx.stroke();
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    const long = i % 18 === 0, mid = i % 6 === 0;
    const r0 = S * (long ? 0.395 : mid ? 0.43 : 0.445), r1 = S * 0.46;
    ctx.strokeStyle = long ? 'rgba(255,181,71,0.95)' : 'rgba(255,181,71,0.65)';
    ctx.lineWidth = long ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,181,71,1)';
  ctx.beginPath();
  ctx.moveTo(0, -S * 0.5);
  ctx.lineTo(-12, -S * 0.465);
  ctx.lineTo(12, -S * 0.465);
  ctx.closePath();
  ctx.fill();
  return c;
}
