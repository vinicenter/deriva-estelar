'use strict';
// Matemática, aleatoriedade determinística, ruído procedural e cores.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
const dist = (ax, ay, bx, by) => Math.hypot(bx - ax, by - ay);

function angleDiff(a, b) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

// Hash inteiro (murmur3 simplificado) para combinar semente + coordenadas.
function hash32(...nums) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < nums.length; i++) {
    let k = nums[i] | 0;
    k = Math.imul(k, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, 0x1b873593);
    h ^= k;
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function strHash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return h >>> 0;
}

function randomWorldSeed(prev = 0) {
  let seed = 0;
  for (let tries = 0; tries < 8 && (seed === 0 || seed === (prev >>> 0)); tries++) {
    let r = (Math.random() * 4294967296) >>> 0;
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      r = buf[0];
    }
    seed = hash32(r, Date.now() & 0xffffffff, (Math.random() * 4294967296) >>> 0, tries);
  }
  return (seed || 1) >>> 0;
}

function formatSeedHash(seed) {
  const hex = (seed >>> 0).toString(16).toUpperCase().padStart(8, '0');
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeRng(seed) {
  const next = mulberry32(seed);
  return {
    next,
    range: (a, b) => a + (b - a) * next(),
    int: (a, b) => Math.floor(a + (b - a + 1) * next()),
    pick: arr => arr[Math.floor(next() * arr.length)],
    chance: p => next() < p,
    // lista de [item, peso]
    weighted(list) {
      let total = 0;
      for (const [, w] of list) total += w;
      let r = next() * total;
      for (const [item, w] of list) {
        if ((r -= w) <= 0) return item;
      }
      return list[list.length - 1][0];
    },
  };
}

// Ruído de valor 3D com tabela de permutação — rápido o bastante para texturas.
function makeNoise(seed) {
  const rng = makeRng(seed);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) vals[i] = rng.next();

  const lat = (x, y, z) => vals[perm[perm[perm[x & 255] + (y & 255)] + (z & 255)]];

  function noise3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = smooth(xf), v = smooth(yf), w = smooth(zf);
    const x0 = lerp(lat(xi, yi, zi), lat(xi + 1, yi, zi), u);
    const x1 = lerp(lat(xi, yi + 1, zi), lat(xi + 1, yi + 1, zi), u);
    const x2 = lerp(lat(xi, yi, zi + 1), lat(xi + 1, yi, zi + 1), u);
    const x3 = lerp(lat(xi, yi + 1, zi + 1), lat(xi + 1, yi + 1, zi + 1), u);
    return lerp(lerp(x0, x1, v), lerp(x2, x3, v), w);
  }

  function fbm(x, y, z, oct = 4) {
    let s = 0, a = 0.5, f = 1, n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * noise3(x * f, y * f, z * f);
      n += a;
      a *= 0.5;
      f *= 2.03;
    }
    return s / n;
  }

  function ridged(x, y, z, oct = 4) {
    let s = 0, a = 0.5, f = 1, n = 0;
    for (let i = 0; i < oct; i++) {
      s += a * (1 - Math.abs(noise3(x * f, y * f, z * f) * 2 - 1));
      n += a;
      a *= 0.5;
      f *= 2.1;
    }
    return s / n;
  }

  return { noise3, fbm, ridged };
}

// ---- Cores ----
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const mixRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgbStr = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

// stops: [[t, '#hex'], ...] ordenados por t
function makePalette(stops) {
  const parsed = stops.map(([t, h]) => [t, hexToRgb(h)]);
  return function (t) {
    t = clamp(t, 0, 1);
    for (let i = 1; i < parsed.length; i++) {
      if (t <= parsed[i][0]) {
        const [t0, c0] = parsed[i - 1];
        const [t1, c1] = parsed[i];
        return mixRgb(c0, c1, (t - t0) / (t1 - t0 || 1));
      }
    }
    return parsed[parsed.length - 1][1];
  };
}

// Desloca o matiz de uma cor RGB (usado para variar gigantes gasosos).
function hueShift(rgb, deg) {
  const [r, g, b] = rgb.map(v => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  h = (h + deg / 360 + 1) % 1;
  const hue2 = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2(p, q, h + 1 / 3) * 255, hue2(p, q, h) * 255, hue2(p, q, h - 1 / 3) * 255];
}

// ---- Formatação ----
const fmtInt = n => Math.round(n).toLocaleString('pt-BR');
const fmtNum = (n, d = 1) => n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function compassWord(dx, dy) {
  const a = Math.atan2(dy, dx); // y cresce para o "sul"
  const words = ['leste', 'sudeste', 'sul', 'sudoeste', 'oeste', 'noroeste', 'norte', 'nordeste'];
  const i = Math.round(((a + TAU) % TAU) / (TAU / 8)) % 8;
  return words[i];
}
