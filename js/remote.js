'use strict';
// Celular como controle: o jogo abre uma sala no servidor local (server.mjs), mostra um QR code
// com o endereço da página de controle e recebe manches e botões pela rede Wi-Fi.

const REMOTE_BTNS = ['thrust', 'brake', 'boost', 'laser', 'scan', 'down'];

const Remote = {
  ws: null,
  code: null,
  pads: 0,
  lan: null,
  port: null,
  wanted: false,     // o jogador pediu para parear (reconecta sozinho se cair)
  retry: 0,
  axes: { lx: 0, ly: 0, rx: 0, ry: 0 },
  btn: {},
  lastFlash: 0,
  lastShield: 0,
  hudTimer: 0,
  lastHud: '',
  status: 'off',     // 'off' | 'connecting' | 'ready' | 'paired' | 'unavailable'

  init() {
    G.input.axes = this.axes;
    try {
      const c = sessionStorage.getItem('deriva-remote-room');
      if (c) { this.code = c; this.wanted = true; this.connect(); }
    } catch { /* armazenamento indisponível */ }
  },

  // O controle só funciona quando o jogo é servido pelo server.mjs (precisa da ponte WebSocket).
  served() {
    return location.protocol === 'http:' || location.protocol === 'https:';
  },

  async fetchInfo() {
    if (this.lan) return true;
    try {
      const r = await fetch('/api/info', { cache: 'no-store' });
      if (!r.ok) return false;
      const j = await r.json();
      this.lan = j.lan || [];
      this.port = j.port;
      return true;
    } catch {
      return false;
    }
  },

  connect() {
    if (!this.served() || (this.ws && this.ws.readyState <= 1)) return;
    this.status = 'connecting';
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws?role=game${this.code ? `&room=${this.code}` : ''}`);
    this.ws = ws;
    ws.onmessage = e => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      this.onMessage(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.pads = 0;
      this.release();
      this.status = this.wanted ? 'connecting' : 'off';
      this.refreshDialog();
      if (this.wanted) setTimeout(() => this.connect(), Math.min(5000, 600 * ++this.retry));
    };
    ws.onerror = () => {
      if (!this.lan) this.status = 'unavailable';
    };
  },

  onMessage(m) {
    switch (m.t) {
      case 'room':
        this.code = m.code;
        this.pads = m.pads || 0;
        this.retry = 0;
        this.status = this.pads ? 'paired' : 'ready';
        try { sessionStorage.setItem('deriva-remote-room', m.code); } catch { /* armazenamento indisponível */ }
        this.refreshDialog();
        break;
      case 'pad': {
        const had = this.pads;
        this.pads = m.pads;
        this.status = this.pads ? 'paired' : 'ready';
        if (m.on && !had) {
          if (typeof UI !== 'undefined' && UI.toast) UI.toast('Celular conectado como controle.', 'ok');
          Sfx.init();
          this.send({ t: 'buzz', ms: [40, 60, 40] });
          this.lastHud = '';
          if (G.modal === 'dialog' && this.dialogOpen) UI.closeModal();
        } else if (!m.on && !this.pads) {
          this.release();
          if (typeof UI !== 'undefined' && UI.toast) UI.toast('Celular desconectado.', 'bad');
        }
        this.refreshDialog();
        break;
      }
      case 's':
        this.axes.lx = clamp(+m.lx || 0, -1, 1);
        this.axes.ly = clamp(+m.ly || 0, -1, 1);
        this.axes.rx = clamp(+m.rx || 0, -1, 1);
        this.axes.ry = clamp(+m.ry || 0, -1, 1);
        this.applyStick();
        break;
      case 'b':
        this.press(m.k, !!m.on);
        break;
    }
  },

  send(obj) {
    if (this.ws && this.ws.readyState === 1 && this.pads) this.ws.send(JSON.stringify(obj));
  },

  // Manche esquerdo do celular = mesmo comportamento do manche de toque da tela.
  applyStick() {
    const { lx, ly } = this.axes;
    const mag = Math.min(1, Math.hypot(lx, ly));
    G.input.stickAngle = mag > 0.18 ? Math.atan2(ly, lx) + R3.camYaw + Math.PI / 2 : null;
    G.input.stickMag = mag;
  },

  release() {
    this.axes.lx = this.axes.ly = this.axes.rx = this.axes.ry = 0;
    G.input.stickAngle = null;
    G.input.stickMag = 0;
    for (const k of REMOTE_BTNS) if (this.btn[k]) { this.btn[k] = false; G.input[k] = false; }
  },

  press(k, on) {
    Sfx.init();
    if (REMOTE_BTNS.includes(k)) {
      this.btn[k] = on;
      if (G.modal) { G.input[k] = false; return; }
      G.input[k] = on;
      return;
    }
    if (!on) return;
    // Botões de toque único
    if (G.modal) {
      if (Nav.isOpen && G.modal === 'dialog') {
        if (k === 'target') { Nav.move(1); return; }
        if (k === 'nav') { UI.closeModal(); return; }
      }
      if (k === 'act' || k === 'pause') {
        if (G.modal === 'dialog') {
          const b = $('#dlg-actions .btn.primary') || $('#dlg-actions .btn');
          if (b) b.click(); else UI.closeModal();
        } else if (!(G.modal === 'dialog' && G.mode === 'dead')) UI.closeModal();
      } else if ((k === 'map' && G.modal === 'map') || (k === 'missions' && G.modal === 'journal')) UI.closeModal();
      return;
    }
    if (G.mode === 'title') {
      if (k === 'act' || k === 'pause') {
        const b = !$('#btn-continue').hidden ? $('#btn-continue') : $('#btn-new');
        b.click();
      }
      return;
    }
    if (G.mode !== 'play') return;
    switch (k) {
      case 'act': act(); break;
      case 'pause': UI.openPause(); break;
      case 'map': UI.openMap(); break;
      case 'missions': UI.openJournal('missions'); break;
      case 'journal': UI.openJournal('all'); break;
      case 'cam': toggleCamera(); break;
      case 'track': if (!G.surface && !G.deck && typeof Missions !== 'undefined') Missions.cycleTrack(); break;
      case 'rescue': if (G.canRescue) rescue(); break;
      case 'zoomIn': zoomBy(1.2); break;
      case 'zoomOut': zoomBy(0.83); break;
      case 'assist': if (typeof Flight !== 'undefined' && Flight.toggleAssist) Flight.toggleAssist(); break;
      case 'warp': if (Space3D.active) Space3D.toggleWarp(); break;
      case 'jump': if (Space3D.active) Space3D.startJump(); break;
      case 'target': if (Space3D.active) Space3D.cycleTarget(); break;
      case 'nav': Nav.open(); break;
      case 'auto': Nav.toggle(); break;
    }
  },

  // Chamado a cada quadro: manche direito gira a câmera, vibração em impactos, HUD do celular.
  update(dt) {
    if (!this.pads) return;
    const { rx, ry } = this.axes;
    const s = G.surface || G.deck;
    if (!G.modal && s && (s.phase === 'walk' || s.phase === 'flight') && (Math.abs(rx) > 0.08 || Math.abs(ry) > 0.08)) {
      if (!(G.surface && s.phase === 'flight' && typeof Flight !== 'undefined' && Flight.active)) {
        s.yawOff += rx * 2.4 * dt;
        s.pitch = clamp(s.pitch + ry * 1.6 * dt, G.deck ? -1.3 : -0.35, 1.25);
      }
    } else if (!G.modal && !s && Math.abs(ry) > 0.2) {
      G.cam.targetZoom = clamp(G.cam.targetZoom * Math.exp(-ry * dt * 1.2), 0.3, 1.6);
    }
    // A câmera pode girar com o manche parado: recalcula a direção no mundo a cada quadro.
    if (Math.hypot(this.axes.lx, this.axes.ly) > 0.18) this.applyStick();

    if (G.flash > this.lastFlash + 0.05) this.send({ t: 'buzz', ms: Math.round(40 + G.flash * 200) });
    this.lastFlash = G.flash;
    const sh = G.shieldFx || 0;
    if (sh > this.lastShield + 0.1) this.send({ t: 'buzz', ms: 35 });
    this.lastShield = sh;

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.25;
      const hud = this.hudState();
      const j = JSON.stringify(hud);
      if (j !== this.lastHud) { this.lastHud = j; this.send(hud); }
    }
  },

  // Contexto enviado ao celular: rótulos dos botões e medidores.
  hudState() {
    let mode = 'menu';
    if (G.mode === 'title') mode = 'title';
    else if (G.mode === 'dead') mode = 'menu';
    else if (G.modal) mode = 'menu';
    else if (G.surface) mode = G.surface.phase === 'walk' ? 'walk' : 'flight';
    else if (G.deck) mode = 'deck';
    else if (G.mode === 'play') mode = 'space';
    const L = {
      space: { thrust: 'Empuxo', laser: 'Laser', scan: 'Scan', boost: 'Turbo', brake: 'Freio', down: '—', act: 'Atracar / Reboque' },
      flight: { thrust: 'Empuxo', laser: 'Subir', scan: 'Escanear', boost: 'Turbo', brake: 'Ré / Freio', down: 'Descer', act: 'Pousar' },
      walk: { thrust: 'Andar', laser: 'Pular / Jet', scan: 'Coletar', boost: 'Correr', brake: 'Recuar', down: '—', act: 'Embarcar' },
      deck: { thrust: 'Andar', laser: 'Pular', scan: 'Conversar', boost: 'Correr', brake: 'Recuar', down: '—', act: 'Usar' },
      menu: { thrust: '—', laser: '—', scan: '—', boost: '—', brake: '—', down: '—', act: 'Confirmar' },
      title: { thrust: '—', laser: '—', scan: '—', boost: '—', brake: '—', down: '—', act: 'Jogar' },
    }[mode];
    const S = G.S, st = G.stats;
    const out = { t: 'hud', mode, labels: L };
    if (S && st && G.mode === 'play') {
      out.hull = Math.round((S.ship.hull / st.hullMax) * 100);
      out.fuel = Math.round((S.ship.fuel / st.fuelMax) * 100);
      out.shield = Math.round((S.ship.shield / st.shieldMax) * 100);
      if (G.surface && G.surface.phase === 'walk') out.o2 = Math.round(G.surface.o2);
      if (Space3D.active) out.assist = Flight.assist;
      else if (typeof Flight !== 'undefined' && Flight.active && Flight.hudForPad) Object.assign(out, Flight.hudForPad());
    }
    return out;
  },

  controllerUrl() {
    const isLocal = /^(localhost|127\.|\[::1\])/.test(location.hostname);
    const host = !isLocal ? location.host : this.lan && this.lan.length ? `${this.lan[0]}:${this.port || location.port}` : null;
    if (!host || !this.code) return null;
    return `${location.protocol}//${host}/controller.html?room=${this.code}`;
  },

  // ---- Diálogo de pareamento com QR code ----
  async openDialog() {
    this.dialogOpen = true;
    if (!this.served()) {
      this.showDialog();
      return;
    }
    this.wanted = true;
    const ok = await this.fetchInfo();
    if (!ok) { this.status = 'unavailable'; this.showDialog(); return; }
    this.connect();
    this.showDialog();
  },

  dialogBody() {
    if (!this.served() || this.status === 'unavailable') {
      return `<p>Para usar o celular como controle, o jogo precisa rodar pelo servidor local, que faz a ponte pela rede Wi-Fi.</p>
        <p>Feche esta aba e, na pasta do jogo, rode:</p><p class="mono qr-cmd">node server.mjs</p>
        <p>Depois abra <b class="mono">http://localhost:8000</b> e aperte <kbd>G</kbd> de novo.</p>`;
    }
    const url = this.controllerUrl();
    if (!url) return '<p class="mono">Abrindo a sala de pareamento…</p>';
    let qrSvg = '';
    if (typeof qrcode === 'function') {
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      qrSvg = qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
    }
    const state = this.pads
      ? `<p class="qr-state on">● ${this.pads === 1 ? 'Celular conectado' : `${this.pads} celulares conectados`}</p>`
      : '<p class="qr-state">○ Aguardando o celular…</p>';
    return `<div class="qr-wrap">
        <div class="qr-code">${qrSvg || '<p>Não foi possível carregar o gerador de QR code. Digite o endereço abaixo no celular.</p>'}</div>
        <div class="qr-info">
          <p>Aponte a câmera do celular para o código. O celular precisa estar <b>no mesmo Wi-Fi</b> deste computador.</p>
          <p class="mono qr-url">${escapeHtml(url)}</p>
          <p>Código da sala: <b class="mono qr-room">${this.code}</b></p>
          ${state}
          <p class="muted">Dica: deite o celular na horizontal. Manche esquerdo pilota, manche direito gira a câmera.</p>
        </div>
      </div>`;
  },

  showDialog() {
    UI.dialog({
      kicker: 'Controle sem fio', title: 'Controle pelo celular', body: this.dialogBody(),
      buttons: [{ label: 'Pronto', primary: true }],
      onClose: () => { this.dialogOpen = false; },
    });
  },

  refreshDialog() {
    if (!this.dialogOpen || G.modal !== 'dialog') return;
    $('#dlg-body').innerHTML = this.dialogBody();
  },
};
