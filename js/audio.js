'use strict';
// Som 100% sintetizado com Web Audio: motor, laser, scanner, ambiente e efeitos.

const Sfx = {
  ctx: null,
  master: null,
  muted: false,
  engineGain: null,
  engineFilter: null,
  laserGain: null,
  laserOsc: null,
  scanGain: null,
  scanOsc: null,
  alarmCd: 0,

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);

    // Ruído branco reutilizável
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // Motor: ruído filtrado
    const eng = ctx.createBufferSource();
    eng.buffer = buf;
    eng.loop = true;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 300;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    eng.connect(this.engineFilter).connect(this.engineGain).connect(this.master);
    eng.start();

    // Vento: ruído em banda — o ar atravessando o casco em reentrada e decolagem
    const wind = ctx.createBufferSource();
    wind.buffer = buf;
    wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.9;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
    wind.start();

    // Jetpack EVA: sopro agudo filtrado
    const jet = ctx.createBufferSource();
    jet.buffer = buf;
    jet.loop = true;
    this.jetFilter = ctx.createBiquadFilter();
    this.jetFilter.type = 'bandpass';
    this.jetFilter.frequency.value = 1350;
    this.jetFilter.Q.value = 1.4;
    this.jetGain = ctx.createGain();
    this.jetGain.gain.value = 0;
    jet.connect(this.jetFilter).connect(this.jetGain).connect(this.master);
    jet.start();

    // Laser: dente-de-serra com vibrato
    this.laserOsc = ctx.createOscillator();
    this.laserOsc.type = 'sawtooth';
    this.laserOsc.frequency.value = 140;
    const vib = ctx.createOscillator();
    vib.frequency.value = 28;
    const vibG = ctx.createGain();
    vibG.gain.value = 18;
    vib.connect(vibG).connect(this.laserOsc.frequency);
    const lf = ctx.createBiquadFilter();
    lf.type = 'lowpass';
    lf.frequency.value = 1400;
    this.laserGain = ctx.createGain();
    this.laserGain.gain.value = 0;
    this.laserOsc.connect(lf).connect(this.laserGain).connect(this.master);
    this.laserOsc.start();
    vib.start();

    // Scanner: senoide que sobe com o progresso
    this.scanOsc = ctx.createOscillator();
    this.scanOsc.type = 'sine';
    this.scanOsc.frequency.value = 440;
    this.scanGain = ctx.createGain();
    this.scanGain.gain.value = 0;
    this.scanOsc.connect(this.scanGain).connect(this.master);
    this.scanOsc.start();

    // Ambiente: acorde grave com filtro que respira
    const pad = ctx.createGain();
    pad.gain.value = 0.05;
    const pf = ctx.createBiquadFilter();
    pf.type = 'lowpass';
    pf.frequency.value = 420;
    pf.Q.value = 4;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 260;
    lfo.connect(lfoG).connect(pf.frequency);
    lfo.start();
    [55, 82.41, 110.3, 164.8].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i % 2 ? 'triangle' : 'sawtooth';
      o.frequency.value = f;
      o.detune.value = (i - 1.5) * 7;
      o.connect(pf);
      o.start();
    });
    pf.connect(pad).connect(this.master);
  },

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
  },

  // A Cratera Calada engole o som: k = 0 (normal) a 1 (quase mudo)
  setSilence(k) {
    if (!this.master || this.muted) return;
    k = clamp(k, 0, 1);
    if (Math.abs(k - (this.silence || 0)) < 0.01) return;
    this.silence = k;
    this.master.gain.setTargetAtTime(0.55 * (1 - k * 0.94), this.ctx.currentTime, 0.4);
  },

  setEngine(level, boost) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(level * (boost ? 0.32 : 0.2), t, 0.06);
    this.engineFilter.frequency.setTargetAtTime(220 + level * (boost ? 900 : 520), t, 0.08);
  },

  setWind(level) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(level * 0.3, t, 0.09);
    this.windFilter.frequency.setTargetAtTime(320 + level * 1400, t, 0.09);
  },

  setJetpack(on) {
    if (!this.ctx || !this.jetGain) return;
    const t = this.ctx.currentTime;
    this.jetGain.gain.setTargetAtTime(on ? 0.11 : 0, t, 0.04);
    this.jetFilter.frequency.setTargetAtTime(on ? 1550 : 900, t, 0.06);
  },

  setLaser(on, hitting) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.laserGain.gain.setTargetAtTime(on ? 0.07 : 0, t, 0.02);
    this.laserOsc.frequency.setTargetAtTime(hitting ? 95 : 140, t, 0.05);
  },

  setScan(on, progress) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // pulso: liga e desliga em ~8 Hz
    const pulse = on ? (Math.sin(t * 50) > 0 ? 0.05 : 0.012) : 0;
    this.scanGain.gain.setTargetAtTime(pulse, t, 0.01);
    this.scanOsc.frequency.setTargetAtTime(380 + progress * 700, t, 0.05);
  },

  tone(freq, dur = 0.12, type = 'sine', vol = 0.15, slideTo = null, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  },

  noise(dur = 0.4, vol = 0.3, freq = 800, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(60, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  },

  pickup() { this.tone(880, 0.08, 'triangle', 0.08, 1320); },
  click() { this.tone(660, 0.05, 'square', 0.04); },
  deny() { this.tone(180, 0.18, 'square', 0.06, 120); },
  buy() { this.tone(520, 0.08, 'triangle', 0.08); this.tone(780, 0.12, 'triangle', 0.08, null, 0.07); },
  hit() { this.noise(0.15, 0.25, 1600); },
  shieldHit() { this.tone(920, 0.14, 'sine', 0.1, 420); this.noise(0.1, 0.12, 2600); },
  missionOk() {
    [440, 554.37, 659.25, 880, 1108.73].forEach((f, i) => this.tone(f, 0.55, 'triangle', 0.1, null, i * 0.08));
  },
  hangarPass() { this.tone(190, 0.45, 'sine', 0.08, 95); this.noise(0.5, 0.08, 900); },
  bump() { this.noise(0.25, 0.35, 500); this.tone(90, 0.2, 'sine', 0.2, 50); },
  explosion(big) { this.noise(big ? 1.6 : 0.6, big ? 0.6 : 0.35, big ? 1200 : 2000); this.tone(big ? 70 : 120, big ? 1.2 : 0.4, 'sine', 0.3, 30); },
  shoot() { this.tone(520, 0.14, 'square', 0.04, 160); },
  dock() { this.tone(300, 0.2, 'sine', 0.1, 600); this.tone(600, 0.3, 'sine', 0.08, 900, 0.18); },
  warp() { this.tone(80, 1.4, 'sawtooth', 0.12, 1600); this.noise(1.4, 0.25, 3000); },
  discovery() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.5, 'sine', 0.09, null, i * 0.09));
  },
  relic() {
    [261.6, 392, 523.25, 622.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 1.6, 'triangle', 0.07, null, i * 0.16));
    this.noise(2.5, 0.12, 4000);
  },
  alarm(dt) {
    this.alarmCd -= dt;
    if (this.alarmCd <= 0) {
      this.alarmCd = 1.1;
      this.tone(880, 0.12, 'square', 0.05);
      this.tone(660, 0.12, 'square', 0.05, null, 0.14);
    }
  },
};
