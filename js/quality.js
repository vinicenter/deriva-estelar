'use strict';
// Qualidade e desempenho: resolução dinâmica + níveis de efeitos.
// No modo automático o jogo mede o tempo de cada quadro e ajusta sozinho a resolução
// (entre 55% e 100%) e, se ainda faltar fôlego, desce um nível de efeitos.

const QUALITY_PRESETS = [
  // baixa: para notebooks e GPUs integradas fracas
  { name: 'Baixa', maxDpr: 1.0, atmoN: 6, atmoNL: 3, oct: 4, coct: 3, cshadow: 0, bloom: false, shadows: false, globeSeg: 128, ringSeg: 64, props: 0.5 },
  // média: padrão equilibrado
  { name: 'Média', maxDpr: 1.0, atmoN: 9, atmoNL: 4, oct: 6, coct: 5, cshadow: 0, bloom: true, shadows: true, globeSeg: 192, ringSeg: 96, props: 0.8 },
  // alta: GPUs dedicadas
  { name: 'Alta', maxDpr: 1.5, atmoN: 14, atmoNL: 6, oct: 8, coct: 7, cshadow: 1, bloom: true, shadows: true, globeSeg: 320, ringSeg: 96, props: 1 },
];

const Quality = {
  mode: 'auto',   // 'auto' | 0 | 1 | 2
  level: 1,
  scale: 1,
  ema: 16.7,
  timer: 0,
  slowFor: 0,
  fastFor: 0,
  fps: 60,
  listeners: [],

  init() {
    try {
      const m = localStorage.getItem('deriva-quality');
      if (m === '0' || m === '1' || m === '2') { this.mode = +m; this.level = +m; }
    } catch { /* armazenamento indisponível */ }
    if (this.mode === 'auto') {
      // ponto de partida pelo tamanho da tela e pelo tipo de GPU
      const gl = R3.renderer?.getContext();
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      const gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
      const weak = /Intel|UHD|HD Graphics|Mali|Adreno|PowerVR|Apple GPU|SwiftShader/i.test(gpu);
      this.level = weak ? 1 : 2;
      if (/SwiftShader|Mali-4|Adreno \(TM\) 3/i.test(gpu)) this.level = 0;
      this.scale = weak ? 0.75 : 1;
    }
    this.apply();
  },

  get p() { return QUALITY_PRESETS[this.level]; },

  pixelRatio() {
    return Math.min(window.devicePixelRatio || 1, this.p.maxDpr) * this.scale;
  },

  onChange(fn) { this.listeners.push(fn); },

  apply() {
    if (R3.ok) R3.resize();
    for (const fn of this.listeners) { try { fn(this.p); } catch (e) { console.warn(e); } }
  },

  // Chamado a cada quadro com o tempo real do quadro (ms)
  frame(ms) {
    if (!(ms > 0) || ms > 250) return;
    this.ema += (ms - this.ema) * 0.05;
    this.fps = Math.round(1000 / this.ema);
    // só ajusta durante o jogo de verdade (menus e título têm quadros artificialmente leves)
    if (this.mode !== 'auto' || document.hidden || G.modal || G.mode !== 'play') return;
    this.timer += ms;
    if (this.timer < 1200) return;
    this.timer = 0;
    const slow = this.ema > 20.5, fast = this.ema < 14.2;
    this.slowFor = slow ? this.slowFor + 1 : 0;
    this.fastFor = fast ? this.fastFor + 1 : 0;
    let changed = false;
    if (slow) {
      if (this.scale > 0.6) { this.scale = Math.max(0.55, this.scale - 0.1); changed = true; }
      else if (this.level > 0 && this.slowFor >= 2) { this.level--; this.scale = 0.85; changed = true; }
    } else if (fast && this.fastFor >= 3) {
      if (this.scale < 1) { this.scale = Math.min(1, this.scale + 0.1); changed = true; }
      else if (this.level < 2 && this.fastFor >= 6) { this.level++; this.scale = 0.8; changed = true; }
    }
    if (changed) { this.slowFor = this.fastFor = 0; this.apply(); }
  },

  cycle() {
    const order = ['auto', 2, 1, 0];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    if (this.mode !== 'auto') { this.level = this.mode; this.scale = 1; }
    try { localStorage.setItem('deriva-quality', String(this.mode)); } catch { /* armazenamento indisponível */ }
    this.apply();
  },

  label() {
    const m = this.mode === 'auto' ? `Automática (${this.p.name})` : this.p.name;
    return `Qualidade: ${m} · ${Math.round(this.scale * 100)}% · ${this.fps} fps`;
  },
};
