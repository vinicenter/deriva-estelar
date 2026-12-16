'use strict';
// História (lado do jogo): o servidor (worker/src/story.js) guarda a trama, o passo do jogador e as pistas.
// Aqui só se mostram as cenas que ele manda, o objetivo no HUD, as pistas no diário e os marcadores,
// e se avisam os acontecimentos (pousou na base de Tarsa, chegou à Cratera...). Sem servidor, não há história.

const Story = {
  st: null,
  shown: new Set(),
  sent: new Set(),
  wait: 0,

  get objective() { return this.st && this.st.objective; },
  get poi() { return this.st && this.st.poi; },

  async sync(kind = 'sync', data = {}) {
    if (!Cloud.on) return null;
    const r = await Cloud.req('POST', '/api/player/story', { kind, data });
    if (r) this.apply(r);
    return r;
  },

  // Acontecimento que só precisa ser mandado uma vez por sessão (ex.: chegou à Cratera)
  once(kind, data = {}) {
    const k = `${kind}:${JSON.stringify(data)}`;
    if (this.sent.has(k)) return;
    this.sent.add(k);
    this.sync(kind, data);
  },

  reset() {
    this.st = null;
    this.shown.clear();
    this.sent.clear();
  },

  apply(r) {
    this.st = r;
    for (const t of r.toasts || []) UI.toast(t, 'ok');
    if (UI.journalFilter === 'caso' && G.modal === 'journal') UI.renderJournal();
  },

  // Chamado a cada quadro: abre a próxima cena quando o jogador está livre (sem janela, sem transição)
  tick(dt) {
    if (!this.st || G.mode !== 'play' || G.modal || G.transit) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    const sc = (this.st.scenes || []).find(s => !this.shown.has(s.id));
    if (sc) this.showScene(sc);
  },

  showScene(sc) {
    this.shown.add(sc.id);
    const chat = sc.chat && sc.npc ? `
      <div class="npc-chat">
        <div class="npc-log"></div>
        <form class="npc-form"><input class="npc-in" maxlength="200" autocomplete="off" placeholder="Pergunte algo a ${escapeHtml(sc.npc.split(' ')[0])}…"><button class="btn" type="submit">Falar</button></form>
      </div>` : '';
    UI.dialog({
      kicker: sc.kicker || 'A Cratera Calada', title: sc.title || '', tone: 'story',
      body: sc.body.map(p => `<p class="lore">${escapeHtml(p)}</p>`).join('') + chat,
      buttons: [{ label: 'Continuar', primary: true }],
      onClose: () => { this.sync('scene_seen', { scene: sc.id }); this.wait = 1.5; },
    });
    if (chat) this.bindChat(sc.npc);
    Sfx.discovery();
  },

  // Conversa com um personagem da história: o servidor monta quem ele é e o que pode contar
  bindChat(npc) {
    const form = $('#dlg-body .npc-form'), input = $('#dlg-body .npc-in'), log = $('#dlg-body .npc-log');
    if (!form) return;
    const hist = [];
    const add = (from, text) => {
      const p = document.createElement('p');
      p.className = from === 'player' ? 'me' : 'lore';
      p.textContent = from === 'player' ? text : `“${text}”`;
      log.appendChild(p);
      log.scrollTop = log.scrollHeight;
      return p;
    };
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const text = input.value.trim();
      if (!text || Mind.busy) return;
      input.value = '';
      add('player', text);
      const w = add('npc', '…');
      w.classList.add('muted');
      const sh = G.S.ship;
      const reply = await Mind.say(npc, hist, text, { player: { id: Cloud.id, key: Cloud.key }, region: Cloud.region(sh.x, sh.y), npc });
      hist.push({ from: 'player', text });
      const r = reply || 'Ela olha para o chão de sal e não responde.';
      hist.push({ from: 'npc', text: r });
      w.classList.remove('muted');
      w.textContent = reply ? `“${r}”` : r;
    });
    setTimeout(() => input.focus(), 60);
  },

  // Alvo do objetivo no mapa do espaço (para a bússola do HUD)
  hudTarget() {
    const poi = this.poi;
    if (!poi || !G.S || !G.world) return null;
    const home = G.world.getSector(0, 0);
    if (poi === 'colibri') {
      const st = home.stations[0];
      if (!st) return null;
      const [x, y] = G.world.planetPos(st, G.S.time);
      return { x, y, label: st.name };
    }
    const t = home.planets.find(p => p.story === 'tarsa');
    if (!t) return null;
    const [x, y] = G.world.planetPos(t, G.S.time);
    return { x, y, label: poi === 'cratera' ? 'Tarsa · Cratera Calada' : 'Tarsa · base do elevador' };
  },

  // Diário: aba "Caso"
  journalHtml(sel) {
    const st = this.st;
    if (!st) return { list: '', detail: `<p class="empty">${Cloud.on ? 'Carregando o caso…' : 'O caso só existe com o servidor do jogo (jogue pelo endereço publicado).'}</p>` };
    const clues = st.clues || [];
    const list = clues.map((c, i) => `<li data-i="${i}" class="${i === sel ? 'on' : ''}" tabindex="0"><span class="swatch" style="--c:#e8b04a"></span><div><b>${escapeHtml(c.title)}</b><small>Pista</small></div></li>`).join('');
    const c = clues[sel];
    const detail = `
      <small class="kicker" style="color:#e8b04a">A Cratera Calada</small>
      <h3>${c ? escapeHtml(c.title) : 'O sumiço de Davi Brannam'}</h3>
      <p class="d-text">${c ? escapeHtml(c.text) : 'Ilva Brannam, mestre de salina em Tarsa, pediu ajuda: o filho dela sumiu perto da Cratera Calada.'}</p>
      ${st.objective ? `<dl class="facts"><div><dt>Próximo passo</dt><dd>${escapeHtml(st.objective)}</dd></div><div><dt>Pistas</dt><dd>${clues.length}</dd></div></dl>` : ''}`;
    return { list, detail };
  },
};
