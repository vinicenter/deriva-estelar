'use strict';
// Interface: HUD, radar, painéis (posto, diário, carta estelar, pausa) e diálogos.

const $ = sel => document.querySelector(sel);

const UI = {
  isTouch: false,
  hudTimer: 0,
  station: null,
  stationTab: 'market',
  journalFilter: 'all',
  journalSel: null,
  dialogOnClose: null,
  pickupAgg: null,
  map: { x: 0, y: 0, scale: 84, drag: null },

  init() {
    this.isTouch = window.matchMedia('(pointer: coarse)').matches;
    this.gauges = {};
    document.querySelectorAll('.gauge').forEach(g => {
      this.gauges[g.dataset.g] = { el: g, bar: g.querySelector('i'), val: g.querySelector('.g-val') };
    });
    this.radar = $('#radar');
    this.radarCtx = this.radar.getContext('2d');

    $('#b-map').addEventListener('click', () => this.openMap());
    $('#b-nav').addEventListener('click', () => Nav.open());
    $('#b-missions')?.addEventListener('click', () => this.openJournal('missions'));
    $('#b-journal').addEventListener('click', () => this.openJournal());
    $('#b-pause').addEventListener('click', () => this.openPause());
    $('#b-cam').addEventListener('click', () => toggleCamera());
    $('#b-zoom-in').addEventListener('click', () => zoomBy(1.25));
    $('#b-zoom-out').addEventListener('click', () => zoomBy(0.8));
    $('#objective').addEventListener('click', () => {
      if (!G.surface && !G.deck && typeof Missions !== 'undefined') Missions.cycleTrack();
    });
    $('#mission-hud')?.addEventListener('click', e => {
      const it = e.target.closest('[data-mid]');
      if (it && typeof Missions !== 'undefined') Missions.track(it.dataset.mid);
    });
    // Sem foco residual: a barra de espaço é o laser, não um clique no botão.
    document.querySelectorAll('.hb').forEach(b => b.addEventListener('click', () => b.blur()));

    document.querySelectorAll('.modal').forEach(m => {
      m.addEventListener('click', e => {
        if (e.target.closest('[data-close]')) this.closeModal();
      });
    });

    // Posto
    $('#station').addEventListener('click', e => {
      const tab = e.target.closest('[data-tab]');
      if (tab) { this.stationTab = tab.dataset.tab; Sfx.click(); this.renderStation(); return; }
      const act = e.target.closest('[data-act]');
      if (act && !act.disabled) this.stationAction(act.dataset.act, act.dataset.arg);
    });

    // Diário
    $('#j-tabs').addEventListener('click', e => {
      const b = e.target.closest('[data-f]');
      if (!b) return;
      this.journalFilter = b.dataset.f;
      this.journalSel = null;
      this.renderJournal();
    });
    $('#j-list').addEventListener('click', e => {
      const li = e.target.closest('[data-i]');
      if (!li) return;
      this.journalSel = +li.dataset.i;
      this.renderJournal();
      if (window.matchMedia('(max-width: 720px)').matches) $('#j-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('#j-detail').addEventListener('click', e => {
      const b = e.target.closest('[data-mact]');
      if (!b || typeof Missions === 'undefined') return;
      const act = b.dataset.mact, id = b.dataset.mid;
      if (act === 'track') Missions.track(id);
      else if (act === 'abandon') { Missions.abandon(id); this.journalSel = null; }
      this.renderJournal();
    });

    // Pausa
    $('#pause').addEventListener('click', e => {
      const a = e.target.closest('[data-p]');
      if (!a) return;
      Sfx.click();
      const k = a.dataset.p;
      if (k === 'resume') this.closeModal();
      else if (k === 'save') writeSave(false);
      else if (k === 'sound') { Sfx.setMuted(!Sfx.muted); this.renderPause(); }
      else if (k === 'phone') { this.closeModal(); Remote.openDialog(); }
      else if (k === 'quality') { Quality.cycle(); this.renderPause(); }
      else if (k === 'music') { Audio2.setMusic(!Audio2.musicOn); this.renderPause(); }
      else if (k === 'voice') { Audio2.setVoice(!Audio2.voiceOn); this.renderPause(); }
      else if (k === 'title') { writeSave(); this.closeModal(); showTitle(); }
    });

    // Diálogo
    $('#dialog').addEventListener('click', e => {
      const b = e.target.closest('[data-btn]');
      if (!b) return;
      const fn = this.dialogButtons[+b.dataset.btn]?.action;
      this.closeModal();
      if (fn) fn();
    });

    $('#discovery').addEventListener('click', e => {
      if (e.target.closest('[data-dclose]')) $('#discovery').hidden = true;
    });

    this.initMap();
  },

  enterGame() {
    $('#title').hidden = true;
    $('#hud').hidden = false;
    $('#touch').hidden = !this.isTouch;
    $('#toasts').innerHTML = '';
    $('#discovery').hidden = true;
    document.body.classList.toggle('touch', this.isTouch);
  },

  // ---- Notificações ----
  toast(text, kind = 'info') {
    const box = $('#toasts');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    box.prepend(el);
    while (box.children.length > 4) box.lastChild.remove();
    setTimeout(() => el.classList.add('out'), 5200);
    setTimeout(() => el.remove(), 5800);
  },

  pickupToast(ore) {
    const now = performance.now();
    if (this.pickupAgg && this.pickupAgg.ore === ore && now - this.pickupAgg.t < 1800 && this.pickupAgg.el.isConnected) {
      this.pickupAgg.n++;
      this.pickupAgg.t = now;
      this.pickupAgg.el.textContent = `+${this.pickupAgg.n} ${ORES[ore].label}`;
      return;
    }
    const box = $('#toasts');
    const el = document.createElement('div');
    el.className = 'toast ore';
    el.style.setProperty('--ore', ORES[ore].color);
    el.textContent = `+1 ${ORES[ore].label}`;
    box.prepend(el);
    while (box.children.length > 4) box.lastChild.remove();
    setTimeout(() => el.classList.add('out'), 2600);
    setTimeout(() => el.remove(), 3200);
    this.pickupAgg = { ore, n: 1, t: now, el };
  },

  // ---- HUD ----
  update(dt) {
    if (!G.S || G.mode === 'title') return;
    if (G.surface) return this.updateSurface(dt);
    if (G.deck) return this.updateDeck(dt);
    const S = G.S, sh = S.ship, st = G.stats;
    if (this.gauges.shield) this.setGauge('shield', sh.shield / st.shieldMax, Math.ceil(sh.shield), sh.shield < st.shieldMax * 0.15);
    this.setGauge('hull', sh.hull / st.hullMax, Math.ceil(sh.hull), sh.hull < st.hullMax * 0.25);
    this.setGauge('fuel', sh.fuel / st.fuelMax, Math.ceil(sh.fuel), sh.fuel < st.fuelMax * 0.15);
    this.setGauge('energy', sh.energy / 100, Math.ceil(sh.energy), sh.energy < 15);
    this.setGauge('heat', sh.heat / 100, Math.round(sh.heat), sh.heat > 75);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.12;
      $('#r-credits').textContent = fmtInt(S.credits);
      $('#r-data').textContent = fmtInt(S.data);
      $('#r-cargo').textContent = `${cargoCount()}/${st.cargoMax}`;
      const sp = Math.hypot(sh.vx, sh.vy);
      $('#r-speed').textContent = `${fmtInt(sp * 12)} km/s`;
      const sec = G.world.sectors.get(World.key(G.csx, G.csy));
      $('#r-sector').textContent = `Setor ${G.csx} · ${G.csy}${sec?.star ? ' · ' + sec.star.name : ''}`;
      this.updateObjective();
      this.updateMissionHud();
      this.updatePrompt(sp);
      this.updateTarget();
    }
    const tp = $('#t-prog');
    if (tp) tp.style.transform = `scaleX(${G.scan.progress})`;
    this.drawRadar();
  },

  // HUD em solo: oxigênio, jetpack, amostras, scanner topográfico e direção da nave/sonda.
  updateSurface(dt) {
    const s = G.surface, S = G.S;
    this.setGauge('o2', s.o2 / 100, Math.ceil(s.o2), s.o2 < 25);
    if (this.gauges.jet) this.setGauge('jet', (s.jet ?? 100) / 100, Math.ceil(s.jet ?? 100), (s.jet ?? 100) < 15);
    this.drawRadar();
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = 0.12;
    $('#r-credits').textContent = fmtInt(S.credits);
    $('#r-data').textContent = fmtInt(S.data);
    $('#r-cargo').textContent = `${cargoCount()}/${G.stats.cargoMax}`;
    $('#sf-s').textContent = `${s.samples.filter(m => m.got).length}/${s.samples.length}`;
    const walking = s.phase === 'walk';
    const hasPod = s.missionPod && !s.missionPod.done;
    const tgt = walking ? (hasPod ? s.missionPod : { x: s.shipX, y: s.shipY }) : Surface.nearestSample(s.shipX, s.shipY);
    const fx = walking ? s.x : s.shipX, fy = walking ? s.y : s.shipY;
    $('#objective').dataset.state = 'surf';
    $('#obj-kicker').textContent = `${walking ? 'Em solo' : 'Em voo'} · ${s.p.name}`;
    $('#obj-text').textContent = {
      walk: hasPod ? 'Sonda da Guilda' : 'Andorinha',
      flight: `${fmtInt(Math.max(0, Surface.shipAgl()))} m · ${fmtInt(s.shipSpeed * 3.6)} km/h`,
      entry: 'Reentrando…',
      descent: 'Pousando…', liftoff: 'Decolando…', takeoff: 'Saindo da atmosfera…',
    }[s.phase];
    $('#obj-dist').textContent = tgt && (walking || s.phase === 'flight') ? `${fmtInt(dist(fx, fy, tgt.x, tgt.y))} m` : '';
    $('#obj-arrow').style.transform = tgt ? `rotate(${angleDiff(s.camYaw, Math.atan2(tgt.y - fy, tgt.x - fx)) - Math.PI / 2}rad)` : 'rotate(-90deg)';
    this.updateMissionHud();
    this.updatePrompt(0);
  },

  // HUD no convés da megaestação: pavimento atual, planta no radar e direção da Doca 01.
  updateDeck(dt) {
    const s = G.deck, S = G.S;
    this.drawRadar();
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = 0.12;
    $('#r-credits').textContent = fmtInt(S.credits);
    $('#r-data').textContent = fmtInt(S.data);
    $('#r-cargo').textContent = `${cargoCount()}/${G.stats.cargoMax}`;
    $('#objective').dataset.state = 'surf';
    $('#obj-kicker').textContent = `${s.st.name} · ${Deck.floorLabel(s.h)}`;
    $('#obj-text').textContent = 'Andorinha · Doca 01';
    $('#obj-dist').textContent = `${fmtInt(dist(s.x, s.y, DECK_PAD.x, DECK_PAD.y))} m`;
    $('#obj-arrow').style.transform = `rotate(${angleDiff(s.camYaw, Math.atan2(DECK_PAD.y - s.y, DECK_PAD.x - s.x)) - Math.PI / 2}rad)`;
    this.updateMissionHud();
    this.updatePrompt(0);
  },

  updateMissionHud() {
    const box = $('#mission-hud');
    if (!box) return;
    const list = G.S?.missions || [];
    if (!list.length) { box.hidden = true; this.lastMHud = ''; return; }
    box.hidden = false;
    const items = [];
    if (G.objective) {
      const isFarol = G.objectiveIdx >= FRAGMENT_COUNT;
      const trObj = !G.S.trackedMission;
      const col = isFarol ? '#6fe3ff' : '#b48cff';
      const title = isFarol ? 'Farol' : `Monólito ${ROMAN[G.objectiveIdx]}`;
      const n = G.S.frags.filter(Boolean).length;
      const sub = isFarol ? 'Coordenadas decifradas' : `Sinal do Farol · ${n}/${FRAGMENT_COUNT}`;
      items.push(`<div class="mh-item ${trObj ? 'tracked' : ''}" data-mid="__objective__" style="--mc:${col}" title="Clique para rastrear na bússola">
        <b><span>${trObj ? '◆ ' : ''}${title}</span><span>${isFarol ? 'FAROL' : 'MONÓLITO'}</span></b>
        <small>${sub}</small>
      </div>`);
    }
    for (const m of list) {
      const meta = MISSION_KINDS[m.kind];
      const tr = G.S.trackedMission === m.id;
      items.push(`<div class="mh-item ${tr ? 'tracked' : ''}" data-mid="${escapeHtml(m.id)}" style="--mc:${meta.color}" title="Clique para ${tr ? 'voltar ao Farol' : 'rastrear na bússola'}">
        <b><span>${tr ? '◆ ' : ''}${escapeHtml(m.title)}</span><span>${meta.badge}</span></b>
        <small>${escapeHtml(Missions.statusText(m))}</small>
      </div>`);
    }
    const html = items.join('');
    if (html !== this.lastMHud) { box.innerHTML = html; this.lastMHud = html; }
  },

  setGauge(k, frac, val, low) {
    const g = this.gauges[k];
    g.bar.style.transform = `scaleX(${clamp(frac, 0, 1)})`;
    if (g.last !== val) { g.val.textContent = val; g.last = val; }
    g.el.classList.toggle('low', !!low);
  },

  updateObjective() {
    const el = $('#objective');
    const S = G.S, sh = S.ship;
    const tm = typeof Missions !== 'undefined' ? Missions.tracked() : null;
    if (tm) {
      const tgt = Missions.targetPos(tm);
      if (tgt) {
        el.dataset.state = 'mission';
        el.style.setProperty('--mc', tgt.color);
        $('#obj-kicker').textContent = `Contrato · ${Missions.statusText(tm)}`;
        $('#obj-text').textContent = tm.title;
        const dx = tgt.x - sh.x, dy = tgt.y - sh.y;
        const d = Math.hypot(dx, dy);
        $('#obj-dist').textContent = d > SECTOR * 0.1 ? `${fmtNum(d / SECTOR, 1)} UA` : `${fmtInt(d * 10)} km`;
        $('#obj-arrow').style.transform = `rotate(${angleDiff(R3.camYaw, Math.atan2(dy, dx)) - Math.PI / 2}rad)`;
        return;
      }
    }
    const so = Story.hudTarget();
    if (so) {
      el.dataset.state = 'mission';
      el.style.setProperty('--mc', '#e8b04a');
      $('#obj-kicker').textContent = 'A Cratera Calada';
      $('#obj-text').textContent = so.label;
      const dx = so.x - sh.x, dy = so.y - sh.y;
      const d = Math.hypot(dx, dy);
      $('#obj-dist').textContent = d > SECTOR * 0.1 ? `${fmtNum(d / SECTOR, 1)} UA` : `${fmtInt(d * 10)} km`;
      $('#obj-arrow').style.transform = `rotate(${angleDiff(R3.camYaw, Math.atan2(dy, dx)) - Math.PI / 2}rad)`;
      return;
    }
    if (!G.objective) {
      el.dataset.state = 'free';
      $('#obj-kicker').textContent = 'Missão cumprida';
      $('#obj-text').textContent = 'Exploração livre';
      $('#obj-dist').textContent = '';
      $('#obj-arrow').style.transform = 'rotate(0deg)';
      return;
    }
    const final = G.objectiveIdx >= FRAGMENT_COUNT;
    const n = S.frags.filter(Boolean).length;
    el.dataset.state = final ? 'farol' : 'frag';
    $('#obj-kicker').textContent = final ? 'Coordenadas decifradas' : `Sinal do Farol · ${n} de ${FRAGMENT_COUNT}`;
    $('#obj-text').textContent = final ? 'Vá até o Farol' : `Monólito ${ROMAN[G.objectiveIdx]}`;
    const dx = G.objective.x - sh.x, dy = G.objective.y - sh.y;
    const d = Math.hypot(dx, dy);
    $('#obj-dist').textContent = d > SECTOR * 0.1 ? `${fmtNum(d / SECTOR, 1)} UA` : `${fmtInt(d * 10)} km`;
    $('#obj-arrow').style.transform = `rotate(${angleDiff(R3.camYaw, Math.atan2(dy, dx)) - Math.PI / 2}rad)`;
  },

  updatePrompt(sp) {
    const el = $('#prompt');
    const T = this.isTouch;
    let html = null;
    const pl = G.nearPlanet;
    if (G.transit) {
      html = G.transit.kind === 'in' ? `Mergulhando em ${escapeHtml(G.transit.p.name)}…`
        : G.transit.kind === 'dock' ? `Atracando em ${escapeHtml(G.transit.p.name)}…`
        : 'Subindo para a órbita…';
    } else if (G.surface) {
      html = Surface.prompt(T);
    } else if (G.deck) {
      html = Deck.prompt(T);
    } else if (Space3D.active) {
      html = Space3D.prompt(T);
    } else if (G.canRescue) {
      html = `${T ? '<kbd>Ação</kbd>' : '<kbd>R</kbd>'} Sem combustível: chamar o reboque da Guilda (custa metade dos créditos)`;
    } else if (G.nearStation) {
      html = sp < 170
        ? `${T ? '<kbd>Ação</kbd>' : '<kbd>F</kbd>'} Atracar em ${escapeHtml(G.nearStation.name)}`
        : `Reduza a velocidade para atracar em ${escapeHtml(G.nearStation.name)}`;
    } else if (pl && canLand(pl) && G.S.scanned[pl.id]) {
      html = sp < 170
        ? `${T ? '<kbd>Ação</kbd>' : '<kbd>F</kbd>'} Pousar em ${escapeHtml(pl.name)}`
        : `Reduza a velocidade para pousar em ${escapeHtml(pl.name)}`;
    } else if (G.scan.target && !G.S.scanned[G.scan.target.id]) {
      const verb = G.scan.target.kind === 'wreck' ? 'vasculhar os destroços' : G.scan.target.kind === 'monolith' ? 'decifrar o monólito' : 'escanear';
      html = G.scanning
        ? `Escaneando… ${Math.floor(G.scan.progress * 100)}%`
        : `${T ? 'Segure <kbd>Scan</kbd>' : 'Segure <kbd>E</kbd>'} para ${verb}`;
    } else if (pl && !canLand(pl)) {
      html = `${escapeHtml(pl.name)} é um gigante gasoso: não há onde pousar`;
    }
    if (html === null) { el.hidden = true; this.lastPrompt = null; return; }
    if (html !== this.lastPrompt) { el.innerHTML = html; this.lastPrompt = html; }
    el.hidden = false;
  },

  updateTarget() {
    const t = G.scan.target;
    const el = $('#target');
    if (!t) { el.hidden = true; return; }
    el.hidden = false;
    const known = G.S.scanned[t.id];
    // Funções, não valores: só o tipo do alvo atual é avaliado (monólitos não têm .type).
    const kinds = {
      planet: () => (known ? t.type.label : 'Planeta'),
      star: () => t.type.label,
      wreck: () => 'Destroços',
      monolith: () => 'Monólito dos Antigos',
      wormhole: () => 'Anomalia espacial',
      ship: () => 'Nave em trânsito',
    };
    const names = {
      planet: () => (known ? t.name : 'Desconhecido'),
      star: () => (known ? t.name : t.catalog),
      wreck: () => t.name,
      monolith: () => `Fragmento ${ROMAN[t.frag]}`,
      wormhole: () => 'Buraco de minhoca',
      ship: () => (known ? `${SHIP_ROLES[t.role].label} ${t.name}` : 'Sinal não identificado'),
    };
    $('#t-kind').textContent = kinds[t.kind]();
    $('#t-name').textContent = names[t.kind]();
    const d = Math.max(0, dist(G.S.ship.x, G.S.ship.y, t.x, t.y) - t.r);
    let status;
    if (known) status = t.kind === 'wreck' ? 'Saqueado' : t.kind === 'monolith' ? 'Decifrado' : 'Catalogado no diário';
    else if (t.kind === 'ship') status = t.role === 'pirata' ? 'Transponder falsificado' : 'Transponder aberto';
    else if (t.kind === 'wreck') status = 'Sinal de carga a bordo';
    else if (t.kind === 'monolith') status = 'Sinal do Farol detectado';
    else status = 'Não catalogado';
    $('#t-status').textContent = `${status} · ${fmtInt(d * 10)} km`;
    el.dataset.known = known ? '1' : '0';
  },

  drawRadar() {
    const c = this.radar, x = this.radarCtx;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const css = c.clientWidth || 150;
    if (c.width !== Math.round(css * dpr)) { c.width = c.height = Math.round(css * dpr); }
    const R = c.width / 2;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, c.width, c.height);
    x.save();
    x.translate(R, R);
    x.beginPath(); x.arc(0, 0, R - 1, 0, TAU); x.clip();
    x.fillStyle = 'rgba(6,10,20,0.78)';
    x.fillRect(-R, -R, 2 * R, 2 * R);
    x.strokeStyle = 'rgba(255,181,71,0.16)';
    x.lineWidth = 1;
    for (const f of [0.33, 0.66]) { x.beginPath(); x.arc(0, 0, R * f, 0, TAU); x.stroke(); }
    x.beginPath(); x.moveTo(-R, 0); x.lineTo(R, 0); x.moveTo(0, -R); x.lineTo(0, R); x.stroke();

    if (G.deck) {
      Deck.drawRadar(x, R, dpr);
      x.restore();
      $('#radar-range').textContent = G.deck.h >= 9.5 ? '3º ANDAR' : G.deck.h >= 3.5 ? '2º ANDAR' : 'TÉRREO';
      return;
    }
    if (G.surface) {
      Surface.drawRadar(x, R, dpr);
      x.restore();
      $('#radar-range').textContent = G.surface.phase === 'walk' ? '190 M' : '320 M';
      return;
    }

    const sh = G.S.ship, range = G.stats.radarRange, sc = (R - 6) / range, t = G.S.time;
    // varredura
    const sw = (performance.now() / 1000 * 1.4) % TAU;
    const gr = x.createConicGradient ? x.createConicGradient(sw, 0, 0) : null;
    if (gr) {
      gr.addColorStop(0, 'rgba(255,181,71,0.22)');
      gr.addColorStop(0.12, 'rgba(255,181,71,0)');
      gr.addColorStop(1, 'rgba(255,181,71,0)');
      x.fillStyle = gr;
      x.fillRect(-R, -R, 2 * R, 2 * R);
    }
    const put = (wx, wy, fn) => {
      const px = (wx - sh.x) * sc, py = (wy - sh.y) * sc;
      if (px * px + py * py > (R - 3) * (R - 3)) return;
      fn(px, py);
    };
    const dot = (px, py, r, col) => { x.fillStyle = col; x.beginPath(); x.arc(px, py, r, 0, TAU); x.fill(); };
    const blink = Math.sin(t * 6) > 0;
    for (const s of G.world.loaded()) {
      if (s.nebula) put(s.nebula.x, s.nebula.y, (px, py) => { x.fillStyle = 'rgba(140,120,255,0.08)'; x.beginPath(); x.arc(px, py, s.nebula.r * sc * 0.8, 0, TAU); x.fill(); });
      for (const a of s.asteroids) put(a.x, a.y, (px, py) => { x.fillStyle = a.ore === 'vazio' ? 'rgba(180,140,255,0.8)' : 'rgba(160,160,170,0.35)'; x.fillRect(px - 0.75 * dpr, py - 0.75 * dpr, 1.5 * dpr, 1.5 * dpr); });
      if (s.star) put(s.star.x, s.star.y, (px, py) => dot(px, py, (s.star.type.blackhole ? 3.5 : 3) * dpr, s.star.type.blackhole ? '#ff9650' : s.star.type.color));
      for (const p of s.planets) put(p.x, p.y, (px, py) => {
        const known = G.S.scanned[p.id];
        dot(px, py, 2 * dpr, known ? 'rgba(200,210,230,0.7)' : '#6fe3ff');
        if (!known && blink) { x.strokeStyle = 'rgba(111,227,255,0.6)'; x.beginPath(); x.arc(px, py, 4.5 * dpr, 0, TAU); x.stroke(); }
      });
      for (const p of s.stations) put(p.x, p.y, (px, py) => { x.fillStyle = '#ffb547'; x.fillRect(px - 3 * dpr, py - 3 * dpr, 6 * dpr, 6 * dpr); });
      for (const a of s.anomalies) put(a.x, a.y, (px, py) => {
        if (a.kind === 'wreck') dot(px, py, 2.2 * dpr, G.S.scanned[a.id] ? 'rgba(154,163,181,0.4)' : '#c9d0dc');
        else if (a.kind === 'monolith') dot(px, py, 3 * dpr, G.S.frags[a.frag] ? 'rgba(180,140,255,0.4)' : '#b48cff');
        else if (a.kind === 'wormhole') { x.strokeStyle = '#b48cff'; x.lineWidth = 1.5 * dpr; x.beginPath(); x.arc(px, py, 3.5 * dpr, 0, TAU); x.stroke(); }
        else if (a.kind === 'farol') dot(px, py, 5 * dpr, '#cdf3ff');
      });
      for (const d of s.drones) put(d.x, d.y, (px, py) => dot(px, py, 2.2 * dpr, d.state === 'chase' || blink ? '#ff5d4f' : 'rgba(255,93,79,0.4)'));
      for (const t of s.traffic || []) put(t.x, t.y, (px, py) => dot(px, py, 1.7 * dpr,
        G.S.scanned[t.id] ? 'rgba(127,212,201,0.4)'
          : t.role === 'pirata' ? '#ff9a3c' : t.role === 'patrulha' ? '#8fb8ff' : '#7fd4c9'));
    }
    // marcadores de missões e objetivo na borda
    if (typeof Missions !== 'undefined') {
      for (const m of G.S.missions || []) {
        const tgt = Missions.targetPos(m);
        if (!tgt) continue;
        const a = Math.atan2(tgt.y - sh.y, tgt.x - sh.x);
        const dd = dist(sh.x, sh.y, tgt.x, tgt.y) * sc;
        const rr = Math.min(R - 7 * dpr, dd);
        x.fillStyle = tgt.color;
        x.save();
        x.translate(Math.cos(a) * rr, Math.sin(a) * rr);
        x.rotate(Math.PI / 4);
        x.fillRect(-2.6 * dpr, -2.6 * dpr, 5.2 * dpr, 5.2 * dpr);
        x.restore();
      }
    }
    if (G.objective) {
      const a = Math.atan2(G.objective.y - sh.y, G.objective.x - sh.x);
      const dd = dist(sh.x, sh.y, G.objective.x, G.objective.y) * sc;
      const rr = Math.min(R - 7 * dpr, dd);
      x.fillStyle = G.objectiveIdx >= FRAGMENT_COUNT ? '#6fe3ff' : '#b48cff';
      x.save();
      x.translate(Math.cos(a) * rr, Math.sin(a) * rr);
      x.rotate(a);
      x.beginPath(); x.moveTo(5 * dpr, 0); x.lineTo(-3 * dpr, -4 * dpr); x.lineTo(-3 * dpr, 4 * dpr); x.closePath(); x.fill();
      x.restore();
    }
    // nave
    x.rotate(sh.a);
    x.fillStyle = '#ffb547';
    x.beginPath(); x.moveTo(6 * dpr, 0); x.lineTo(-4 * dpr, -4 * dpr); x.lineTo(-2 * dpr, 0); x.lineTo(-4 * dpr, 4 * dpr); x.closePath(); x.fill();
    x.restore();
    $('#radar-range').textContent = `${fmtNum(range / SECTOR, 1)} UA`;
  },

  // ---- Cartão de descoberta ----
  discovery(e) {
    const el = $('#discovery');
    el.innerHTML = `
      <button class="d-close" data-dclose aria-label="Fechar">×</button>
      <small class="kicker">${e.kind === 'lore' ? 'Registro recuperado' : 'Nova descoberta'}</small>
      <h3><span class="swatch" style="--c:${e.color}"></span>${escapeHtml(e.name)}</h3>
      <p class="d-sub">${escapeHtml(e.sub)}</p>
      <p class="d-text">${escapeHtml(e.text)}</p>
      <dl class="facts">${e.facts.slice(0, 4).map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>
      ${e.value ? `<p class="d-value">+${fmtInt(e.value)} em dados de exploração</p>` : ''}`;
    el.hidden = false;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
    clearTimeout(this.discTimer);
    this.discTimer = setTimeout(() => { el.hidden = true; }, e.kind === 'lore' ? 16000 : 10000);
  },

  // ---- Painéis ----
  openModal(name) {
    if (document.pointerLockElement) document.exitPointerLock?.();
    document.querySelectorAll('.modal').forEach(m => { m.hidden = m.id !== name; });
    G.modal = name;
    Sfx.setEngine(0);
    Sfx.setLaser(false);
    Sfx.setScan(false, 0);
    for (const k in G.input) if (typeof G.input[k] === 'boolean') G.input[k] = false;
  },

  closeModal() {
    const name = G.modal;
    if (!name) return;
    $('#' + name).hidden = true;
    G.modal = null;
    if (name === 'station' && this.station) { if (!G.deck) undock(this.station); this.station = null; }
    if (name === 'dialog' && this.dialogOnClose) {
      const fn = this.dialogOnClose;
      this.dialogOnClose = null;
      fn();
    }
  },

  dialog({ kicker = '', title, body, buttons = [{ label: 'Fechar', primary: true }], onClose = null, tone = '' }) {
    this.dialogButtons = buttons;
    this.dialogOnClose = onClose;
    $('#dialog').dataset.tone = tone;
    $('#dlg-kicker').textContent = kicker;
    $('#dlg-title').textContent = title;
    $('#dlg-body').innerHTML = body;
    $('#dlg-actions').innerHTML = buttons.map((b, i) => `<button class="btn ${b.primary ? 'primary' : ''}" data-btn="${i}">${b.label}</button>`).join('');
    this.openModal('dialog');
    setTimeout(() => $('#dlg-actions .btn')?.focus(), 30);
  },

  controlsHtml() {
    if (this.isTouch) {
      return `<div class="controls"><h4>Controles por toque</h4><dl>
        <div><dt>Arraste à esquerda</dt><dd>Apontar e acelerar</dd></div>
        <div><dt>Laser</dt><dd>Minerar e se defender</dd></div>
        <div><dt>Scan</dt><dd>Segure perto de planetas e anomalias</dd></div>
        <div><dt>Turbo / Freio</dt><dd>Mais velocidade ou parar</dd></div>
        <div><dt>Ação</dt><dd>Atracar, pousar e chamar reboque</dd></div>
        <div><dt>Celular como controle</dt><dd>Tecla G no computador: botões de Dobra, Salto e Alvo</dd></div>
        <div><dt>Vista</dt><dd>Câmera orbital ou de perseguição</dd></div></dl></div>`;
    }
    return `<div class="controls"><h4>Controles</h4><dl>
      <div><dt>Mouse (clique na tela) ou setas</dt><dd>Arfagem e guinada</dd></div>
      <div><dt><kbd>W</kbd> · <kbd>S</kbd> · <kbd>A</kbd> <kbd>D</kbd></dt><dd>Empuxo · freio · rolagem</dd></div>
      <div><dt><kbd>Shift</kbd></dt><dd>Pós-combustor (gasta mais deutério)</dd></div>
      <div><dt><kbd>Espaço</kbd> ou clique</dt><dd>Laser de mineração (no espaço)</dd></div>
      <div><dt><kbd>E</kbd> segurado</dt><dd>Escanear</dd></div>
      <div><dt><kbd>Tab</kbd></dt><dd>Navegação: lista de planetas, estações, elevadores e estrelas vizinhas, com piloto automático</dd></div>
      <div><dt><kbd>Z</kbd></dt><dd>Liga ou desliga o piloto automático até o alvo</dd></div>
      <div><dt><kbd>T</kbd> · segure <kbd>Y</kbd></dt><dd>Escolher alvo · alinhar com o alvo</dd></div>
      <div><dt><kbd>V</kbd></dt><dd>Motor de dobra (viagem dentro do sistema; freia sozinho ao chegar)</dd></div>
      <div><dt><kbd>B</kbd></dt><dd>Salto entre estrelas (destino: clique no mapa ou próximo monólito)</dd></div>
      <div><dt><kbd>F</kbd> · <kbd>X</kbd></dt><dd>Atracar na estação · ligar/desligar o assistente de voo</dd></div>
      <div><dt>Voo no planeta</dt><dd>Desça abaixo de 45 km para entrar na atmosfera. <kbd>Espaço</kbd> sobe, <kbd>Q</kbd> desce, <kbd>F</kbd> pousa abaixo de 65 m; <kbd>V</kbd> ou clique atira com o canhão de proa; acima de 50 km volta ao espaço</dd></div>
      <div><dt>Em solo</dt><dd><kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> andar, <kbd>Shift</kbd> correr, <kbd>Espaço</kbd> pular / segure para Jetpack EVA, <kbd>E</kbd> coletar, <kbd>F</kbd> embarca</dd></div>
      <div><dt><kbd>M</kbd> · <kbd>K</kbd> · <kbd>J</kbd> · <kbd>T</kbd></dt><dd>Mapa · Missões · Diário · Alternar rastreio</dd></div>
      <div><dt><kbd>C</kbd></dt><dd>Câmera orbital ou de perseguição</dd></div>
      <div><dt>Roda do mouse, <kbd>+</kbd> <kbd>−</kbd></dt><dd>Zoom</dd></div>
      <div><dt><kbd>Esc</kbd> · <kbd>N</kbd></dt><dd>Pausa · Som</dd></div></dl></div>`;
  },

  // ---- Posto / Megaestação ----
  openStation(st, tab = 'market') {
    this.station = st;
    this.stationTab = tab;
    this.rumors = null;
    if (typeof Missions !== 'undefined') Missions.onDockStation(st);
    $('#st-name').textContent = st.name;
    $('#st-greet').textContent = `“${st.greet}”`;
    $('#station [data-close]').textContent = G.deck ? 'Voltar à estação' : 'Desatracar';
    this.openModal('station');
    this.renderStation();
  },

  renderStation() {
    const st = this.station, S = G.S, stats = G.stats;
    document.querySelectorAll('#station [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === this.stationTab));
    $('#st-credits').textContent = `${fmtInt(S.credits)} cr`;
    const rank = guildRank(S.rep || 0);
    const repEl = $('#st-rep');
    if (repEl) repEl.textContent = `${rank.title} · ${fmtInt(S.rep || 0)} Rep`;
    const disc = 1 - rank.discount;
    let html = '';
    if (this.stationTab === 'market') {
      const fuelMissing = Math.ceil(stats.fuelMax - S.ship.fuel);
      const hullMissing = Math.ceil(stats.hullMax - S.ship.hull);
      const unitFuel = +(st.fuelPrice * disc).toFixed(2);
      const unitHull = +(4 * disc).toFixed(2);
      const fuelCost = Math.ceil(fuelMissing * unitFuel);
      const hullCost = Math.ceil(hullMissing * unitHull);
      const ores = Object.keys(ORES).filter(k => S.cargo[k] > 0);
      const total = ores.reduce((a, k) => a + S.cargo[k] * Math.round(ORES[k].price * st.prices[k]), 0);
      const discTag = rank.discount > 0 ? ` · −${Math.round(rank.discount * 100)}% Guilda` : '';
      html += `<div class="grid-2">
        <section class="card">
          <h4>Serviços da doca <small>${escapeHtml(rank.title)}${discTag}</small></h4>
          <div class="row"><div><b>Deutério</b><small>${Math.ceil(S.ship.fuel)} / ${stats.fuelMax} · ${fmtNum(unitFuel, 1)} cr por unidade</small></div>
            <button class="btn sm" data-act="fuel" ${fuelMissing <= 0 || S.credits <= 0 ? 'disabled' : ''}>${fuelMissing <= 0 ? 'Tanque cheio' : `Abastecer · ${fmtInt(Math.min(fuelCost, S.credits))} cr`}</button></div>
          <div class="row"><div><b>Casco & Escudo</b><small>${Math.ceil(S.ship.hull)} / ${stats.hullMax} · ${fmtNum(unitHull, 1)} cr por ponto</small></div>
            <button class="btn sm" data-act="repair" ${hullMissing <= 0 || S.credits <= 0 ? 'disabled' : ''}>${hullMissing <= 0 ? 'Sem avarias' : `Reparar · ${fmtInt(Math.min(hullCost, S.credits))} cr`}</button></div>
          <div class="row"><div><b>Dados de exploração</b><small>A Guilda paga 1 cr por unidade</small></div>
            <button class="btn sm primary" data-act="data" ${S.data <= 0 ? 'disabled' : ''}>${S.data <= 0 ? 'Nada a vender' : `Vender · +${fmtInt(S.data)} cr`}</button></div>
        </section>
        <section class="card">
          <h4>Compra de minérios <small>Porão ${cargoCount()} / ${stats.cargoMax}</small></h4>
          ${ores.length ? ores.map(k => {
            const price = Math.round(ORES[k].price * st.prices[k]);
            const m = st.prices[k];
            const tag = m >= 1.15 ? '<em class="up">alta</em>' : m <= 0.85 ? '<em class="down">baixa</em>' : '';
            return `<div class="row"><div><b><span class="swatch" style="--c:${ORES[k].color}"></span>${ORES[k].label}</b><small>${S.cargo[k]} × ${price} cr ${tag}</small></div>
              <button class="btn sm" data-act="sell" data-arg="${k}">+${fmtInt(S.cargo[k] * price)} cr</button></div>`;
          }).join('') + `<button class="btn primary wide" data-act="sellall">Vender tudo · +${fmtInt(total)} cr</button>`
            : '<p class="empty">O porão está vazio. Use o laser em asteroides para coletar minério.</p>'}
        </section></div>`;
    } else if (this.stationTab === 'missions') {
      this.currentBoard = Missions.boardFor(st);
      const active = S.missions || [];
      html += `<section class="card" style="margin-bottom:12px">
        <h4><span>Carreira na Guilda · ${escapeHtml(rank.title)}</span><small>${fmtInt(S.rep || 0)} Rep${rank.next ? ` · Próximo posto: ${rank.next.title} (${rank.next.rep} Rep)` : ' · Posto Máximo!'}</small></h4>
        <p class="muted" style="margin:0;font-size:0.88rem">Benefícios ativos: <b>${Math.round(rank.discount * 100)}% de desconto</b> em combustível e reparos · <b>+${Math.round(rank.dataBonus * 100)}% em dados</b> científicos. Contratos ativos: <b>${active.length}/${MISSION_MAX}</b>.</p>
      </section>`;
      if (active.length) {
        html += `<h4 class="kicker" style="margin:4px 0 8px">Seus Contratos Ativos</h4><div class="missions-list" style="margin-bottom:16px">` + active.map(m => {
          const meta = MISSION_KINDS[m.kind];
          const canDeliver = Missions.canTurnInMining(m);
          const tr = S.trackedMission === m.id;
          return `<article class="card m-card" style="--mc:${meta.color}">
            <div class="m-head"><span class="m-badge">${meta.label}</span><span class="m-reward">+${fmtInt(m.rewardCr)} cr · +${m.rewardRep} Rep</span></div>
            <h5 class="m-title">${escapeHtml(m.title)}</h5>
            <p class="m-desc">${escapeHtml(m.desc)}</p>
            <div class="m-meta"><span>${escapeHtml(Missions.statusText(m))}</span><span>Setor ${m.sx} · ${m.sy}</span></div>
            <div class="m-actions">
              ${canDeliver ? `<button class="btn sm primary" data-act="turnin-m" data-arg="${escapeHtml(m.id)}">Entregar Minério</button>` : ''}
              <button class="btn sm ${tr && !canDeliver ? 'primary' : ''}" data-act="track-m" data-arg="${escapeHtml(m.id)}">${tr ? '◆ Rastreando' : 'Rastrear'}</button>
              <button class="btn sm" data-act="abandon-m" data-arg="${escapeHtml(m.id)}">Cancelar</button>
            </div>
          </article>`;
        }).join('') + `</div>`;
      }
      html += `<h4 class="kicker" style="margin:4px 0 8px">Quadro de Contratos Disponíveis em ${escapeHtml(st.name)}</h4>`;
      if (this.currentBoard.length) {
        html += `<div class="missions-list">` + this.currentBoard.map((m, idx) => {
          const meta = MISSION_KINDS[m.kind];
          const full = active.length >= MISSION_MAX;
          return `<article class="card m-card" style="--mc:${meta.color}">
            <div class="m-head"><span class="m-badge">${meta.label}</span><span class="m-reward">+${fmtInt(m.rewardCr)} cr · +${m.rewardRep} Rep</span></div>
            <h5 class="m-title">${escapeHtml(m.title)}</h5>
            <p class="m-desc">${escapeHtml(m.desc)}</p>
            <div class="m-meta"><span>Setor ${m.sx} · ${m.sy}</span>${m.rewardData ? `<span>+${m.rewardData} dados</span>` : ''}</div>
            <div class="m-actions">
              <button class="btn sm primary" data-act="accept-m" data-arg="${idx}" ${full ? 'disabled' : ''}>${full ? 'Limite ativo atingido' : 'Aceitar Contrato'}</button>
            </div>
          </article>`;
        }).join('') + `</div>`;
      } else {
        html += `<p class="empty">Todos os contratos atuais desta estação já foram aceitos ou concluídos. Novos chamados chegarão em breve.</p>`;
      }
    } else if (this.stationTab === 'shop') {
      html += '<div class="upgrades">' + Object.entries(UPGRADES).map(([k, u]) => {
        const lvl = S.up[k];
        const max = lvl >= UPGRADE_MAX;
        const cost = max ? 0 : u.cost[lvl];
        const pips = Array.from({ length: UPGRADE_MAX }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
        return `<section class="card up">
          <h4>${u.label}</h4><p>${u.desc}</p>
          <div class="pips" aria-label="Nível ${lvl} de ${UPGRADE_MAX}">${pips}</div>
          <button class="btn sm ${!max && S.credits >= cost ? 'primary' : ''}" data-act="up" data-arg="${k}" ${max || S.credits < cost ? 'disabled' : ''}>${max ? 'Nível máximo' : `Instalar nível ${lvl + 1} · ${fmtInt(cost)} cr`}</button>
        </section>`;
      }).join('') + '</div>';
    } else {
      if (!this.rumors) this.rumors = this.makeRumors(st);
      html += `<div class="grid-2"><section class="card"><h4>Conversas no balcão</h4>${this.rumors.map(r => `<blockquote>${r}</blockquote>`).join('')}</section>
        <section class="card"><h4>Quadro de avisos</h4>${this.tips(st)}</section></div>`;
    }
    $('#st-body').innerHTML = html;
  },

  makeRumors(st) {
    const [sx, sy] = G.world.sectorOf(st.x, st.y);
    const rng = makeRng(hash32(G.S.seed, sx, sy, Math.floor(G.S.time / 120)));
    const found = [];
    for (let i = 0; i < 40 && found.length < 3; i++) {
      const dx = rng.int(-4, 4), dy = rng.int(-4, 4);
      if (!dx && !dy) continue;
      const list = G.world.notable(sx + dx, sy + dy);
      if (!list.length) continue;
      const what = rng.pick(list);
      if (found.some(f => f.what === what)) continue;
      found.push({ what, dx, dy });
    }
    const openers = ['Um piloto jura que viu', 'Dizem por aqui que existe', 'Meu primo cargueiro encontrou', 'Os sensores de longo alcance captaram', 'A última caravana passou por'];
    const out = found.map(f => `${rng.pick(openers)} ${f.what} a ${fmtNum(Math.hypot(f.dx, f.dy), 1)} UA daqui, para o ${compassWord(f.dx, f.dy)} (setor ${sx + f.dx} · ${sy + f.dy}).`);
    if (!out.length) out.push('Ninguém tem novidades. O espaço anda calmo demais.');
    return out;
  },

  tips(st) {
    const best = Object.keys(ORES).sort((a, b) => st.prices[b] - st.prices[a])[0];
    const tips = [
      `Este posto está pagando bem por <b>${ORES[best].label}</b>.`,
      'A coroa das estrelas reabastece o tanque. Melhore os radiadores antes de chegar perto.',
      'Drones sentinela abandonam a perseguição quando você se afasta do ninho.',
      'Planetas exuberantes e oceânicos rendem os melhores dados, principalmente com vida.',
      'Depois de catalogar um planeta rochoso, pouse nele. Amostras de solo valem dados e minério, e há quem tenha achado ruínas lá embaixo.',
      'Ficou sem combustível? A Guilda reboca você de volta por metade dos créditos.',
    ];
    return tips.map(t => `<p class="tip">${t}</p>`).join('');
  },

  stationAction(act, arg) {
    const S = G.S, st = this.station, stats = G.stats;
    const disc = 1 - guildRank(S.rep || 0).discount;
    if (act === 'fuel') {
      const unitFuel = +(st.fuelPrice * disc).toFixed(2);
      const missing = stats.fuelMax - S.ship.fuel;
      const units = Math.min(missing, S.credits / unitFuel);
      S.credits -= Math.ceil(units * unitFuel);
      S.credits = Math.max(0, S.credits);
      S.ship.fuel += units;
      Sfx.buy();
    } else if (act === 'repair') {
      const unitHull = +(4 * disc).toFixed(2);
      const missing = stats.hullMax - S.ship.hull;
      const pts = Math.min(missing, Math.floor(S.credits / unitHull));
      S.credits -= Math.ceil(pts * unitHull);
      S.ship.hull += pts;
      S.ship.shield = stats.shieldMax;
      Sfx.buy();
    } else if (act === 'data') {
      S.credits += S.data;
      this.toast(`Dados vendidos: +${fmtInt(S.data)} créditos.`, 'ok');
      S.data = 0;
      Sfx.buy();
    } else if (act === 'sell' || act === 'sellall') {
      const keys = act === 'sell' ? [arg] : Object.keys(S.cargo);
      let gain = 0;
      for (const k of keys) {
        const qty = S.cargo[k] || 0;
        gain += qty * Math.round(ORES[k].price * st.prices[k]);
        delete S.cargo[k];
        Cloud.trade(st, k, qty);
      }
      S.credits += gain;
      Sfx.buy();
    } else if (act === 'up') {
      const lvl = S.up[arg];
      const cost = UPGRADES[arg].cost[lvl];
      if (lvl >= UPGRADE_MAX || S.credits < cost) { Sfx.deny(); return; }
      S.credits -= cost;
      S.up[arg] = lvl + 1;
      const before = G.stats;
      G.stats = shipStats(S.up);
      if (arg === 'casco') S.ship.hull += G.stats.hullMax - before.hullMax;
      if (arg === 'escudo') S.ship.shield += G.stats.shieldMax - before.shieldMax;
      this.toast(`${UPGRADES[arg].label} melhorado para o nível ${lvl + 1}.`, 'ok');
      Sfx.buy();
    } else if (act === 'accept-m') {
      const m = this.currentBoard?.[+arg];
      if (m) Missions.accept(m);
    } else if (act === 'turnin-m') {
      Missions.turnInMining(arg, st);
    } else if (act === 'track-m') {
      Missions.track(arg);
    } else if (act === 'abandon-m') {
      Missions.abandon(arg);
    }
    this.renderStation();
    writeSave();
  },

  // ---- Diário & Missões ----
  openJournal(filter = null) {
    if (G.mode !== 'play') return;
    if (filter) this.journalFilter = filter;
    this.journalSel = null;
    this.openModal('journal');
    this.renderJournal();
  },

  renderJournal() {
    const S = G.S;
    const f = this.journalFilter;
    document.querySelectorAll('#j-tabs [data-f]').forEach(b => b.classList.toggle('on', b.dataset.f === f));
    const planets = S.log.filter(e => e.kind === 'planet').length;
    const nFrags = S.frags.filter(Boolean).length;
    const rank = guildRank(S.rep || 0);
    $('#j-stats').innerHTML = `
      <div><b>${planets}</b><span>mundos catalogados</span></div>
      <div><b>${S.stats.life}</b><span>com vida</span></div>
      <div><b>${nFrags}/${FRAGMENT_COUNT}</b><span>fragmentos</span></div>
      <div><b>${S.stats.missions || 0}</b><span>contratos cumpridos</span></div>
      <div><b>${fmtInt(S.rep || 0)}</b><span>${escapeHtml(rank.title)}</span></div>
      <div><b>${S.stats.mined}</b><span>asteroides minerados</span></div>
      <div><b>${S.stats.samples || 0}</b><span>amostras de solo</span></div>`;

    if (f === 'caso') {
      const n = Story.items().length;
      if (this.journalSel === null || this.journalSel >= n) this.journalSel = n ? 0 : -1;
      const h = Story.journalHtml(this.journalSel);
      $('#j-list').innerHTML = h.list;
      $('#j-detail').innerHTML = h.detail;
      $('#cmb-go')?.addEventListener('click', e => Story.combine(e.currentTarget.dataset.a, $('#cmb-b').value));
      return;
    }
    if (f === 'missions') {
      const mList = S.missions || [];
      if (!mList.length) {
        $('#j-list').innerHTML = '';
        $('#j-detail').innerHTML = `<p class="empty">Nenhuma missão ativa no momento. Atraque numa estação espacial e acesse o <b>Quadro de Contratos</b> ou converse com os oficiais (★) nos andares da estação.</p>`;
        return;
      }
      if (this.journalSel === null || this.journalSel >= mList.length) this.journalSel = 0;
      $('#j-list').innerHTML = mList.map((m, idx) => {
        const meta = MISSION_KINDS[m.kind];
        const tr = S.trackedMission === m.id;
        return `<li data-i="${idx}" class="${idx === this.journalSel ? 'on' : ''}" tabindex="0">
          <span class="swatch" style="--c:${meta.color}"></span>
          <div><b>${tr ? '◆ ' : ''}${escapeHtml(m.title)}</b><small>${escapeHtml(Missions.statusText(m))}</small></div>
        </li>`;
      }).join('');
      const m = mList[this.journalSel];
      const meta = MISSION_KINDS[m.kind];
      const tr = S.trackedMission === m.id;
      $('#j-detail').innerHTML = `
        <small class="kicker" style="color:${meta.color}">${meta.label} · Setor ${m.sx} · ${m.sy}</small>
        <h3><span class="swatch big" style="--c:${meta.color}"></span>${escapeHtml(m.title)}</h3>
        <p class="d-sub">Contratante: ${escapeHtml(m.patron ? `${m.patron} (${m.originName})` : m.originName)}</p>
        <p class="d-text">${escapeHtml(m.desc)}</p>
        <dl class="facts">
          <div><dt>Status</dt><dd>${escapeHtml(Missions.statusText(m))}</dd></div>
          <div><dt>Coordenadas</dt><dd>Setor ${m.sx} · ${m.sy}</dd></div>
          <div><dt>Pagamento</dt><dd>+${fmtInt(m.rewardCr)} créditos</dd></div>
          <div><dt>Reputação</dt><dd>+${m.rewardRep} Rep da Guilda</dd></div>
        </dl>
        <div class="m-actions" style="margin-top:16px">
          <button class="btn ${tr ? 'primary' : ''}" data-mact="track" data-mid="${escapeHtml(m.id)}">${tr ? '◆ Rastreando na Bússola' : 'Rastrear na Bússola'}</button>
          <button class="btn" data-mact="abandon" data-mid="${escapeHtml(m.id)}">Cancelar Contrato</button>
        </div>`;
      return;
    }
    const list = S.log.map((e, i) => ({ e, i })).filter(({ e }) => f === 'all' || e.kind === f);
    if (!list.length) {
      $('#j-list').innerHTML = '';
      $('#j-detail').innerHTML = `<p class="empty">${S.log.length ? 'Nada nesta categoria ainda.' : 'O diário está em branco. Aproxime-se de um planeta ou estrela e segure E (ou Scan) para registrar sua primeira descoberta.'}</p>`;
      return;
    }
    if (this.journalSel === null || !list.some(x => x.i === this.journalSel)) this.journalSel = list[0].i;
    $('#j-list').innerHTML = list.map(({ e, i }) => `
      <li data-i="${i}" class="${i === this.journalSel ? 'on' : ''}" tabindex="0">
        <span class="swatch" style="--c:${e.color}"></span>
        <div><b>${escapeHtml(e.name)}</b><small>${escapeHtml(e.sub)}</small></div>
        ${e.life && e.life !== 'none' ? '<em class="life">vida</em>' : ''}
      </li>`).join('');
    const e = S.log[this.journalSel];
    $('#j-detail').innerHTML = `
      <small class="kicker">${{ planet: 'Planeta', star: 'Estrela', anomaly: 'Anomalia', lore: 'Registro' }[e.kind]} · Setor ${e.sector[0]} · ${e.sector[1]}</small>
      <h3><span class="swatch big" style="--c:${e.color}"></span>${escapeHtml(e.name)}</h3>
      <p class="d-sub">${escapeHtml(e.sub)}</p>
      <p class="${e.kind === 'lore' ? 'lore' : 'd-text'}">${escapeHtml(e.text)}</p>
      <dl class="facts">${e.facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>
      ${e.value ? `<p class="d-value">${fmtInt(e.value)} em dados</p>` : ''}`;
  },

  // ---- Carta estelar ----
  initMap() {
    const c = $('#map-canvas');
    c.addEventListener('pointerdown', e => {
      c.setPointerCapture(e.pointerId);
      this.map.drag = { x: e.clientX, y: e.clientY, mx: this.map.x, my: this.map.y };
    });
    c.addEventListener('pointermove', e => {
      const d = this.map.drag;
      if (!d) return;
      this.map.x = d.mx - (e.clientX - d.x) / this.map.scale;
      this.map.y = d.my - (e.clientY - d.y) / this.map.scale;
    });
    const end = () => { this.map.drag = null; };
    c.addEventListener('pointerup', e => {
      const d = this.map.drag;
      if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6 && G.S) {
        const r = c.getBoundingClientRect();
        const sx = Math.round(this.map.x + (e.clientX - r.left - r.width / 2) / this.map.scale);
        const sy = Math.round(this.map.y + (e.clientY - r.top - r.height / 2) / this.map.scale);
        G.S.jumpTarget = { sx, sy };
        const dd = Math.hypot(sx - G.csx, sy - G.csy);
        UI.toast(dd ? `Destino do salto: setor ${sx} · ${sy} (${fmtNum(dd * SECTOR_LY, 1)} anos-luz). Feche o mapa e aperte B.` : 'Você já está neste setor.', 'info');
      }
      end();
    });
    c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', e => {
      e.preventDefault();
      this.map.scale = clamp(this.map.scale * (e.deltaY < 0 ? 1.15 : 0.87), 12, 140);
    }, { passive: false });
    $('#map-center').addEventListener('click', () => this.centerMap());
    $('#map-zin').addEventListener('click', () => { this.map.scale = clamp(this.map.scale * 1.25, 12, 140); });
    $('#map-zout').addEventListener('click', () => { this.map.scale = clamp(this.map.scale * 0.8, 12, 140); });
  },

  centerMap() {
    this.map.x = G.S.ship.x / SECTOR;
    this.map.y = G.S.ship.y / SECTOR;
  },

  openMap() {
    if (G.mode !== 'play') return;
    this.centerMap();
    this.openModal('map');
  },

  drawMap() {
    const c = $('#map-canvas');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.fillStyle = '#060a14';
    x.fillRect(0, 0, w, h);
    const m = this.map, sc = m.scale;
    const toS = (sx, sy) => [w / 2 + (sx - m.x) * sc, h / 2 + (sy - m.y) * sc];
    const t = performance.now() / 1000;

    // grade
    x.strokeStyle = 'rgba(255,181,71,0.06)';
    x.lineWidth = 1;
    const gx0 = Math.floor(m.x - w / 2 / sc) - 1, gx1 = Math.ceil(m.x + w / 2 / sc) + 1;
    const gy0 = Math.floor(m.y - h / 2 / sc) - 1, gy1 = Math.ceil(m.y + h / 2 / sc) + 1;
    x.beginPath();
    for (let gx = gx0; gx <= gx1; gx++) { const [px] = toS(gx - 0.5, 0); x.moveTo(px, 0); x.lineTo(px, h); }
    for (let gy = gy0; gy <= gy1; gy++) { const [, py] = toS(0, gy - 0.5); x.moveTo(0, py); x.lineTo(w, py); }
    x.stroke();

    // setores visitados
    x.font = '500 11px "IBM Plex Mono", ui-monospace, monospace';
    x.textAlign = 'center';
    x.textBaseline = 'top';
    for (const [key, v] of Object.entries(G.S.visited)) {
      const [sx, sy] = key.split(',').map(Number);
      if (sx < gx0 || sx > gx1 || sy < gy0 || sy > gy1) continue;
      const [px, py] = toS(sx, sy);
      x.fillStyle = 'rgba(111,227,255,0.045)';
      x.fillRect(px - sc / 2 + 1, py - sc / 2 + 1, sc - 2, sc - 2);
      if (v.c) {
        x.fillStyle = v.c;
        x.beginPath(); x.arc(px, py, Math.max(2, sc * 0.07), 0, TAU); x.fill();
        if (v.bh) { x.strokeStyle = '#ff9650'; x.beginPath(); x.arc(px, py, Math.max(4, sc * 0.12), 0, TAU); x.stroke(); }
      }
      if (v.st) {
        x.fillStyle = '#ffb547';
        x.save(); x.translate(px + sc * 0.2, py - sc * 0.18); x.rotate(Math.PI / 4);
        const s = Math.max(3, sc * 0.06); x.fillRect(-s, -s, 2 * s, 2 * s); x.restore();
      }
      if (v.w) { x.strokeStyle = '#b48cff'; x.lineWidth = 1.5; x.beginPath(); x.arc(px - sc * 0.22, py + sc * 0.2, Math.max(3, sc * 0.06), 0, TAU); x.stroke(); x.lineWidth = 1; }
      if (v.m) { x.fillStyle = '#b48cff'; x.fillRect(px - sc * 0.22 - 2, py - sc * 0.28, 4, Math.max(8, sc * 0.16)); }
      if (v.n && sc >= 64) { x.fillStyle = 'rgba(228,233,242,0.6)'; x.fillText(v.n, px, py + Math.max(6, sc * 0.12)); }
    }

    // Casa
    const [hx, hy] = toS(0, 0);
    x.strokeStyle = 'rgba(255,181,71,0.6)';
    x.beginPath(); x.arc(hx, hy, Math.max(8, sc * 0.3), 0, TAU); x.stroke();

    // Contratos ativos na carta estelar
    if (typeof Missions !== 'undefined') {
      const [sx, sy] = toS(G.S.ship.x / SECTOR, G.S.ship.y / SECTOR);
      for (const ms of G.S.missions || []) {
        const tgt = Missions.targetPos(ms);
        if (!tgt) continue;
        const [mx, my] = toS(tgt.x / SECTOR, tgt.y / SECTOR);
        const isTr = G.S.trackedMission === ms.id;
        x.setLineDash([4, 5]);
        x.strokeStyle = `rgba(${tgt.rgb},${isTr ? 0.65 : 0.28})`;
        x.beginPath(); x.moveTo(sx, sy); x.lineTo(mx, my); x.stroke();
        x.setLineDash([]);
        x.save();
        x.translate(mx, my);
        x.rotate(Math.PI / 4);
        x.fillStyle = tgt.color;
        x.fillRect(-4.5, -4.5, 9, 9);
        x.restore();
        x.fillStyle = tgt.color;
        x.fillText(ms.title.toUpperCase().slice(0, 22), mx, my + 10);
      }
    }

    // Objetivo: região de incerteza do sinal
    if (G.objective) {
      const ox = G.objective.x / SECTOR, oy = G.objective.y / SECTOR;
      const [px, py] = toS(ox, oy);
      const [sx, sy] = toS(G.S.ship.x / SECTOR, G.S.ship.y / SECTOR);
      const col = G.objectiveIdx >= FRAGMENT_COUNT ? '111,227,255' : '180,140,255';
      x.setLineDash([6, 6]);
      x.strokeStyle = `rgba(${col},0.55)`;
      x.beginPath(); x.moveTo(sx, sy); x.lineTo(px, py); x.stroke();
      x.setLineDash([]);
      const pulse = (t % 2) / 2;
      x.strokeStyle = `rgba(${col},${0.8 * (1 - pulse)})`;
      x.beginPath(); x.arc(px, py, sc * (0.2 + pulse * 0.5), 0, TAU); x.stroke();
      x.fillStyle = `rgba(${col},1)`;
      x.beginPath(); x.arc(px, py, 4, 0, TAU); x.fill();
      x.fillText(G.objectiveIdx >= FRAGMENT_COUNT ? 'FAROL' : `MONÓLITO ${ROMAN[G.objectiveIdx]}`, px, py + 10);
    }

    // Nave
    const [px, py] = toS(G.S.ship.x / SECTOR, G.S.ship.y / SECTOR);
    x.save();
    x.translate(px, py);
    x.rotate(G.S.ship.a);
    x.fillStyle = '#ffb547';
    x.beginPath(); x.moveTo(9, 0); x.lineTo(-6, -6); x.lineTo(-3, 0); x.lineTo(-6, 6); x.closePath(); x.fill();
    x.restore();

    if (G.S.jumpTarget) {
      const [jx, jy] = toS(G.S.jumpTarget.sx, G.S.jumpTarget.sy);
      x.strokeStyle = 'rgba(180,140,255,0.95)';
      x.lineWidth = 2;
      x.setLineDash([5, 4]);
      x.beginPath(); x.arc(jx, jy, 14 + Math.sin(t * 4) * 2, 0, TAU); x.stroke();
      const [hx, hy] = toS(G.csx, G.csy);
      x.beginPath(); x.moveTo(hx, hy); x.lineTo(jx, jy); x.stroke();
      x.setLineDash([]);
      x.fillStyle = 'rgba(180,140,255,0.95)';
      x.fillText('DESTINO DO SALTO', jx, jy + 20);
    }
    $('#map-info').textContent = `Setor ${G.csx} · ${G.csy} · ${Object.keys(G.S.visited).length} setores visitados · clique num setor para escolher o destino do salto (B)`;
  },

  // ---- Pausa, morte e final ----
  openPause() {
    if (G.mode !== 'play') return;
    this.openModal('pause');
    this.renderPause();
  },

  renderPause() {
    $('#p-sound').textContent = Sfx.muted ? 'Som: desligado' : 'Som: ligado';
    $('#p-quality').textContent = Quality.label();
    $('#p-music').textContent = `Música: ${Audio2.musicOn ? 'ligada' : 'desligada'}`;
    $('#p-voice').textContent = `Voz do computador: ${Audio2.voiceOn ? 'ligada' : 'desligada'}`;
    $('#p-seed').textContent = `Hash do universo: ${formatSeedHash(G.S.seed)} (${G.S.seed})`;
    $('#p-controls').innerHTML = this.controlsHtml();
  },

  showDeath(cause) {
    const S = G.S;
    const save = readSave();
    const buttons = [];
    if (save) buttons.push({ label: 'Voltar ao último salvamento', primary: true, action: () => startGame(save, false) });
    buttons.push({ label: 'Nova expedição', primary: !save, action: () => newGame() });
    this.dialog({
      kicker: 'Transmissão encerrada',
      title: 'Sinal perdido',
      tone: 'danger',
      body: `<p>${escapeHtml(cause || 'A Andorinha foi destruída.')}</p>
        <dl class="facts">
          <div><dt>Mundos catalogados</dt><dd>${S.log.filter(e => e.kind === 'planet').length}</dd></div>
          <div><dt>Distância percorrida</dt><dd>${fmtNum(S.stats.dist / SECTOR, 1)} UA</dd></div>
          <div><dt>Fragmentos</dt><dd>${S.frags.filter(Boolean).length} de ${FRAGMENT_COUNT}</dd></div>
        </dl>
        <p class="muted">${save ? 'O jogo salva sozinho a cada atracação e a cada 40 segundos de voo.' : 'Não há salvamento disponível neste navegador.'}</p>`,
      buttons,
    });
  },

  showEnding() {
    const S = G.S;
    Sfx.relic();
    G.warpFx = 1.5;
    this.dialog({
      kicker: 'Fim da deriva',
      title: ENDING.title,
      tone: 'relic',
      body: ENDING.text.map(p => `<p class="lore">${p}</p>`).join('') + `
        <dl class="facts">
          <div><dt>Mundos catalogados</dt><dd>${S.log.filter(e => e.kind === 'planet').length}</dd></div>
          <div><dt>Mundos com vida</dt><dd>${S.stats.life}</dd></div>
          <div><dt>Distância percorrida</dt><dd>${fmtNum(S.stats.dist / SECTOR, 1)} UA</dd></div>
          <div><dt>Tempo de missão</dt><dd>${Math.floor(S.time / 60)} min</dd></div>
        </dl>`,
      buttons: [{ label: 'Continuar explorando', primary: true }],
    });
  },
};
