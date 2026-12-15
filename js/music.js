'use strict';
// Áudio de bordo: mixagem (compressor + reverberação), trilha generativa adaptativa,
// sons contínuos de reentrada, dobra e elevador, efeitos de evento e a voz do computador.
// Tudo sintetizado na hora (Web Audio), sem arquivos: leve e sem downloads.

const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);

// Climas da trilha: tônica, escala, acordes (graus), duração do acorde, brilho, sinos e pulso
const MOODS = {
  title:    { root: 50, scale: [0, 2, 3, 5, 7, 9, 10], prog: [0, 5, 3, 4], dur: 9, bright: 900, bells: 0.45, pulse: 0, vol: 0.9 },
  space:    { root: 50, scale: [0, 2, 3, 5, 7, 9, 10], prog: [0, 6, 5, 3], dur: 10, bright: 750, bells: 0.35, pulse: 0, vol: 0.75 },
  warp:     { root: 52, scale: [0, 2, 4, 6, 7, 9, 11], prog: [0, 1, 4, 5], dur: 5, bright: 1800, bells: 0.9, pulse: 0.25, vol: 0.85 },
  danger:   { root: 45, scale: [0, 1, 3, 5, 7, 8, 10], prog: [0, 1, 0, 6], dur: 4, bright: 1300, bells: 0.15, pulse: 1, vol: 0.9 },
  planet:   { root: 55, scale: [0, 2, 4, 5, 7, 9, 11], prog: [0, 4, 5, 3], dur: 9, bright: 1100, bells: 0.5, pulse: 0, vol: 0.65 },
  flight:   { root: 53, scale: [0, 2, 4, 6, 7, 9, 11], prog: [0, 2, 4, 5], dur: 7, bright: 1400, bells: 0.4, pulse: 0.15, vol: 0.7 },
  station:  { root: 57, scale: [0, 2, 4, 5, 7, 9, 11], prog: [0, 3, 4, 3], dur: 8, bright: 1000, bells: 0.55, pulse: 0, vol: 0.55 },
  elevator: { root: 48, scale: [0, 2, 4, 7, 9], prog: [0, 3, 4, 2], dur: 12, bright: 850, bells: 0.6, pulse: 0, vol: 0.7 },
};

const Audio2 = {
  ready: false,
  musicOn: true,
  voiceOn: true,
  mood: null,
  nextChord: 0,
  chordI: 0,
  nextBell: 0,
  nextPulse: 0,
  prev: {},

  init() {
    const ctx = Sfx.ctx;
    if (this.ready || !ctx) return;
    try {
      this.musicOn = localStorage.getItem('deriva-music') !== '0';
      this.voiceOn = localStorage.getItem('deriva-voice') !== '0';
    } catch { /* armazenamento indisponível */ }
    // Cadeia final: master → compressor → saída (níveis estáveis, sem estourar)
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -16; this.comp.knee.value = 12; this.comp.ratio.value = 3.5;
    this.comp.attack.value = 0.005; this.comp.release.value = 0.22;
    Sfx.master.disconnect();
    Sfx.master.connect(this.comp).connect(ctx.destination);

    // Reverberação de sala grande (resposta ao impulso gerada)
    const len = Math.floor(ctx.sampleRate * 2.6), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    this.verb = ctx.createConvolver();
    this.verb.buffer = ir;
    this.verbIn = ctx.createGain();
    this.verbIn.gain.value = 0.9;
    this.verbIn.connect(this.verb).connect(Sfx.master);

    // Barramento da música
    this.mus = ctx.createGain();
    this.mus.gain.value = this.musicOn ? 0.17 : 0;
    this.musLP = ctx.createBiquadFilter();
    this.musLP.type = 'lowpass';
    this.musLP.frequency.value = 900;
    this.mus.connect(this.musLP);
    this.musLP.connect(Sfx.master);
    this.musLP.connect(this.verbIn);
    // Eco dos sinos
    this.echo = ctx.createDelay(1.5);
    this.echo.delayTime.value = 0.42;
    this.echoFb = ctx.createGain();
    this.echoFb.gain.value = 0.38;
    this.echo.connect(this.echoFb).connect(this.echo);
    this.echo.connect(this.mus);

    // Sons contínuos
    const loop = (type, freq, q, gainTo = Sfx.master) => {
      const src = ctx.createBufferSource();
      src.buffer = Sfx.noiseBuf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(gainTo);
      src.start();
      return { f, g };
    };
    this.reentry = loop('lowpass', 420, 0.7);           // rugido grave do plasma
    this.reentryHi = loop('bandpass', 2400, 0.8);       // chiado do ar ionizado
    this.elev = loop('bandpass', 180, 6);               // zumbido do cabo
    // Zumbido do motor de dobra: dois osciladores com batimento + filtro que varre
    this.warpOscA = ctx.createOscillator(); this.warpOscA.type = 'sawtooth'; this.warpOscA.frequency.value = 55;
    this.warpOscB = ctx.createOscillator(); this.warpOscB.type = 'sawtooth'; this.warpOscB.frequency.value = 55.7;
    this.warpF = ctx.createBiquadFilter(); this.warpF.type = 'lowpass'; this.warpF.frequency.value = 300; this.warpF.Q.value = 6;
    this.warpG = ctx.createGain(); this.warpG.gain.value = 0;
    this.warpOscA.connect(this.warpF); this.warpOscB.connect(this.warpF);
    this.warpF.connect(this.warpG).connect(Sfx.master);
    this.warpG.connect(this.verbIn);
    this.warpOscA.start(); this.warpOscB.start();
    this.ready = true;
  },

  setMusic(on) {
    this.musicOn = on;
    try { localStorage.setItem('deriva-music', on ? '1' : '0'); } catch { /* armazenamento indisponível */ }
    if (this.mus) this.mus.gain.setTargetAtTime(on ? 0.17 : 0, Sfx.ctx.currentTime, 0.5);
  },

  setVoice(on) {
    this.voiceOn = on;
    try { localStorage.setItem('deriva-voice', on ? '1' : '0'); } catch { /* armazenamento indisponível */ }
  },

  // ---- Trilha generativa ----
  voice(freq, t, dur, type, vol, dest, detune = 0) {
    const ctx = Sfx.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    const g = ctx.createGain();
    const a = Math.min(2.2, dur * 0.35), r = Math.min(3, dur * 0.5);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.setValueAtTime(vol, t + dur - r);
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  },

  bell(freq, t, vol) {
    const ctx = Sfx.ctx;
    const o = ctx.createOscillator(), m = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    m.type = 'sine'; m.frequency.value = freq * 2.01; mg.gain.value = freq * 0.6;
    m.connect(mg).connect(o.frequency);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 3.2);
    o.connect(g);
    g.connect(this.mus);
    g.connect(this.echo);
    o.start(t); m.start(t);
    o.stop(t + 3.3); m.stop(t + 3.3);
  },

  pickMood() {
    if (G.mode === 'title') return 'title';
    if (G.deck) return 'station';
    if (G.surface) {
      const ph = G.surface.phase;
      if (ph === 'elevator') return 'elevator';
      if (ph === 'flight' || ph === 'catapult') return 'flight';
      return 'planet';
    }
    if (typeof Space3D !== 'undefined' && Space3D.active && Space3D.s) {
      const s = Space3D.s;
      if (s.elev) return 'elevator';
      if (s.warp.on || s.jump) return 'warp';
      const st = G.stats, sh = G.S.ship;
      if ((Space3D.drones || []).some(d => d.state === 'chase') || sh.hull < st.hullMax * 0.3) return 'danger';
    }
    return 'space';
  },

  updateMusic() {
    const ctx = Sfx.ctx, now = ctx.currentTime;
    const mood = this.pickMood();
    if (mood !== this.mood) {
      this.mood = mood;
      this.nextChord = Math.max(now + 0.1, Math.min(this.nextChord, now + 1.2));
      this.chordI = 0;
    }
    const M = MOODS[mood];
    this.musLP.frequency.setTargetAtTime(M.bright, now, 1.5);
    if (!this.musicOn) return;
    // Acordes (pad + baixo)
    if (now + 0.25 >= this.nextChord) {
      const t = Math.max(now, this.nextChord), dur = M.dur;
      const deg = M.prog[this.chordI++ % M.prog.length];
      const sc = M.scale, n = sc.length;
      const note = k => M.root + sc[(deg + k) % n] + 12 * Math.floor((deg + k) / n);
      const v = 0.05 * M.vol;
      for (const k of [0, 2, 4, 6]) {
        const f = NOTE(note(k));
        this.voice(f, t, dur + 1.5, 'triangle', v, this.mus);
        this.voice(f, t, dur + 1.5, 'sawtooth', v * 0.35, this.mus, (k % 2 ? 7 : -7));
      }
      this.voice(NOTE(note(0) - 24), t, dur + 1, 'sine', 0.09 * M.vol, this.mus);
      this.chord = { deg, note };
      this.nextChord = t + dur;
    }
    // Sinos esparsos na escala
    if (this.chord && now >= this.nextBell) {
      if (Math.random() < M.bells) {
        const k = [0, 2, 4, 7, 9][Math.floor(Math.random() * 5)];
        this.bell(NOTE(this.chord.note(k) + 24), now + 0.05, 0.05 * M.vol);
      }
      this.nextBell = now + 0.6 + Math.random() * 2.2;
    }
    // Pulso grave em perigo e na dobra
    if (M.pulse > 0 && this.chord && now + 0.2 >= this.nextPulse) {
      const t = Math.max(now, this.nextPulse);
      const f = NOTE(this.chord.note(0) - 12);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06 * M.pulse * M.vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(g).connect(this.mus);
      o.start(t); o.stop(t + 0.22);
      this.nextPulse = t + (mood === 'danger' ? 0.25 : 0.5);
    }
  },

  // ---- Efeitos de evento ----
  sweep(f0, f1, dur, vol, type = 'sawtooth', verb = 0.5) {
    const ctx = Sfx.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.type = 'lowpass'; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(5000, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.3);
    o.connect(f).connect(g).connect(Sfx.master);
    if (verb) { const s = ctx.createGain(); s.gain.value = verb; g.connect(s).connect(this.verbIn); }
    o.start(t); o.stop(t + dur + 0.35);
  },

  boom(vol = 0.5, freq = 70) {
    const ctx = Sfx.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq * 2, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + 1.2);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    o.connect(g).connect(Sfx.master);
    g.connect(this.verbIn);
    o.start(t); o.stop(t + 1.5);
    Sfx.noise(0.9, vol * 0.5, 300);
  },

  chime(ok = true) {
    const ctx = Sfx.ctx, t = ctx.currentTime;
    (ok ? [72, 76, 79] : [72, 66]).forEach((n, i) => this.bell(NOTE(n), t + i * 0.09, 0.05));
  },

  // ---- Voz do computador de bordo ----
  say(text, key = text) {
    if (!this.voiceOn || Sfx.muted || !window.speechSynthesis) return;
    const now = performance.now();
    this.said ||= {};
    if (this.said[key] && now - this.said[key] < 9000) return;
    this.said[key] = now;
    try {
      const u = new SpeechSynthesisUtterance(text);
      const vs = speechSynthesis.getVoices();
      const v = vs.find(x => /pt[-_]BR/i.test(x.lang)) || vs.find(x => /^pt/i.test(x.lang));
      if (v) u.voice = v;
      u.lang = 'pt-BR';
      u.rate = 1.07; u.pitch = 0.82; u.volume = 0.55;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch { /* sem síntese de voz */ }
  },

  // ---- Por quadro: lê o estado do jogo e ajusta tudo ----
  update(dt) {
    if (!Sfx.ctx || Sfx.ctx.state !== 'running') return;
    if (!this.ready) this.init();
    if (!this.ready) return;
    const now = Sfx.ctx.currentTime, P = this.prev;
    this.updateMusic();

    // Reentrada: rugido proporcional ao plasma
    const s = G.surface;
    const heat = s && s.phase === 'flight' ? s.heat || 0 : 0;
    this.reentry.g.gain.setTargetAtTime(heat * 0.55, now, 0.15);
    this.reentry.f.frequency.setTargetAtTime(200 + heat * 600, now, 0.2);
    this.reentryHi.g.gain.setTargetAtTime(heat * heat * 0.12, now, 0.15);

    // Elevador: zumbido grave do cabo
    const sp = typeof Space3D !== 'undefined' && Space3D.active ? Space3D.s : null;
    const inElev = (s && s.phase === 'elevator') || (sp && sp.elev);
    const ev = inElev ? (s ? s.elevV : sp.elev.v) || 0 : 0;
    this.elev.g.gain.setTargetAtTime(inElev ? 0.08 + Math.min(0.12, ev / 30000) : 0, now, 0.4);
    this.elev.f.frequency.setTargetAtTime(120 + Math.min(500, ev / 8), now, 0.5);

    // Motor de dobra: zumbido que sobe com a velocidade
    const w = sp ? sp.warp : null;
    const wk = w && w.on ? clamp(Math.log10(Math.max(w.speed, 1) / 3000) / 5, 0, 1) : sp && sp.jump ? 0.6 + Math.min(0.4, sp.jump.t / 8) : 0;
    this.warpG.gain.setTargetAtTime(wk > 0 ? 0.05 + wk * 0.1 : 0, now, 0.3);
    this.warpF.frequency.setTargetAtTime(200 + wk * 2600, now, 0.4);
    this.warpOscA.frequency.setTargetAtTime(45 + wk * 40, now, 0.5);
    this.warpOscB.frequency.setTargetAtTime(45.8 + wk * 41.5, now, 0.5);

    // Eventos (bordas de estado)
    const cur = {
      spool: !!(w && w.spool > 0), warp: !!(w && w.on), jump: !!(sp && sp.jump), tunnel: !!(sp && sp.jump && sp.jump.tunnel),
      reentry: heat > 0.3, gcas: !!(s && s.gcas), cat: !!(s && s.phase === 'catapult'), walk: !!(s && s.phase === 'walk'),
      elev: !!inElev, deck: !!G.deck, hullLow: !!(G.S && G.stats && G.S.ship.hull < G.stats.hullMax * 0.25 && G.mode === 'play'),
      fuelLow: !!(G.S && G.stats && G.S.ship.fuel < G.stats.fuelMax * 0.15 && G.mode === 'play'),
      sys: sp && Space3D.sec ? Space3D.sec.key : null,
    };
    if (cur.spool && !P.spool) { this.sweep(60, 420, 1.5, 0.12); this.say('Motor de dobra carregando.', 'spool'); }
    if (cur.warp && !P.warp) { this.boom(0.35, 55); }
    if (!cur.warp && P.warp) { this.sweep(500, 60, 0.9, 0.12); this.boom(0.25, 45); this.say('Saindo da dobra.', 'drop'); }
    if (cur.jump && !P.jump) { this.sweep(40, 900, 5, 0.14, 'sawtooth', 0.8); this.say('Salto de dobra iniciado. Mantenha o rumo.', 'jump'); }
    if (cur.tunnel && !P.tunnel) this.boom(0.6, 40);
    if (!cur.jump && P.jump) { this.boom(0.45, 50); this.chime(true); }
    if (cur.reentry && !P.reentry) this.say('Reentrada atmosférica.', 'reentry');
    if (cur.gcas && !P.gcas) { this.chime(false); this.say('Arremeter!', 'gcas'); }
    if (cur.cat && !P.cat) { this.sweep(80, 2400, 6.5, 0.16, 'square', 0.6); this.say('Catapulta: lançamento em três, dois, um.', 'cat'); }
    if (!cur.cat && P.cat) this.boom(0.5, 60);
    if (cur.walk && !P.walk) this.say('Pouso concluído.', 'land');
    if (cur.elev && !P.elev) { this.chime(true); this.say('Cabine acoplada ao cabo do elevador.', 'elev'); }
    if (cur.deck && !P.deck) this.chime(true);
    if (cur.hullLow && !P.hullLow) this.say('Atenção: integridade do casco crítica.', 'hull');
    if (cur.fuelLow && !P.fuelLow) this.say('Combustível baixo.', 'fuel');
    if (cur.sys && P.sys && cur.sys !== P.sys) this.chime(true);
    this.prev = cur;
  },
};
