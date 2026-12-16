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
  get step() { return this.st && this.st.step; },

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
    // efeito da escolha final: créditos, reputação e o universo da região ficam sabendo
    if (r.effects && G.S) {
      G.S.credits += r.effects.credits || 0;
      Cloud.event(r.effects.text, r.effects.faction);
      if (r.effects.rep) Cloud.req('POST', '/api/player/rep', { f: r.effects.faction, d: r.effects.rep });
      UI.toast(`+${fmtInt(r.effects.credits || 0)} créditos · reputação: ${r.effects.faction}`, 'ok');
      writeSave();
    }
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
    if (sc.echo && G.surface) Surface.showGhosts('eco');
    if (sc.past && G.surface) { Surface.setEra('passado'); Surface.showGhosts('passado'); }
    if (sc.choices) {
      let chosen = false;
      UI.dialog({
        kicker: sc.kicker || 'A Cratera Calada', title: sc.title || '', tone: 'story',
        body: sc.body.map(p => `<p class="lore">${escapeHtml(p)}</p>`).join(''),
        buttons: sc.choices.map((c, i) => ({ label: c.label, primary: i === 0, action: () => { chosen = true; this.choose(c.id); } })),
        onClose: () => { if (!chosen) { this.shown.delete(sc.id); this.wait = 4; } },
      });
      Sfx.discovery();
      return;
    }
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

  async choose(id) {
    const r = await this.sync('choose', { id });
    if (G.surface) { Surface.setEra('presente'); Surface.showGhosts(null); }
    return r;
  },

  // Interrogatório: o servidor diz a abertura; o jogador conversa livre e pode mostrar provas.
  // Só a prova certa, no momento certo, arranca a confissão (decidido no servidor, não pela IA).
  async talkTo(npc) {
    const r = await this.sync('talk_open', { npc });
    if (!r || !r.talk) { UI.toast(Cloud.on ? `${npc} não quer conversa agora.` : 'Conversas da história só funcionam com o servidor do jogo.', 'info'); return; }
    const t = r.talk;
    const ev = (r.evidence || []).map(e => `<button class="btn sm ev-btn ${e.ded ? 'ded' : ''}" type="button" data-ev="${escapeHtml(e.id)}">${e.ded ? '◆ ' : ''}${escapeHtml(e.title)}</button>`).join('');
    UI.dialog({
      kicker: t.kicker, title: npc, tone: 'story',
      body: t.body.map(p => `<p class="lore">${escapeHtml(p)}</p>`).join('') +
        (ev ? `<div class="ev-box"><small class="kicker">Mostrar prova</small><div class="ev-list">${ev}</div></div>` : '') + `
        <div class="npc-chat">
          <div class="npc-log"></div>
          <form class="npc-form"><input class="npc-in" maxlength="200" autocomplete="off" placeholder="Pergunte algo a ${escapeHtml(npc.split(' ').slice(-2)[0])}…"><button class="btn" type="submit">Falar</button></form>
        </div>`,
      buttons: [{ label: 'Encerrar conversa', primary: true }],
    });
    this.bindChat(npc);
    document.querySelectorAll('#dlg-body .ev-btn').forEach(b => b.addEventListener('click', async () => {
      if (b.disabled) return;
      b.disabled = true;
      const rr = await this.sync('present', { npc, item: b.dataset.ev });
      b.disabled = false;
      const log = $('#dlg-body .npc-log');
      if (rr && rr.talk && rr.talk.reply && log) {
        const p1 = document.createElement('p');
        p1.className = 'me';
        p1.textContent = `Você mostra: ${b.textContent.replace(/^◆ /, '')}`;
        const p2 = document.createElement('p');
        p2.className = 'lore';
        p2.textContent = rr.talk.reply;
        log.append(p1, p2);
        log.scrollTop = log.scrollHeight;
      }
    }));
  },

  async combine(a, b) {
    const r = await this.sync('combine', { a, b });
    if (r && r.combine && !r.combine.ok) UI.toast('Essas duas pistas juntas não levam a nada.', 'info');
    if (r && r.combine && r.combine.ok) { UI.journalSel = this.items().findIndex(i => i.id === r.combine.id); UI.renderJournal(); }
    return r;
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
  items() {
    const st = this.st;
    return st ? [...(st.deds || []).map(d => ({ ...d, ded: true })), ...(st.clues || [])] : [];
  },

  journalHtml(sel) {
    const st = this.st;
    if (!st) return { list: '', detail: `<p class="empty">${Cloud.on ? 'Carregando o caso…' : 'O caso só existe com o servidor do jogo (jogue pelo endereço publicado).'}</p>` };
    const items = this.items();
    const list = items.map((c, i) => `<li data-i="${i}" class="${i === sel ? 'on' : ''}" tabindex="0"><span class="swatch" style="--c:${c.ded ? '#b48cff' : '#e8b04a'}"></span><div><b>${c.ded ? '◆ ' : ''}${escapeHtml(c.title)}</b><small>${c.ded ? 'Dedução' : 'Pista'}</small></div></li>`).join('');
    const c = items[sel];
    const others = c ? items.filter(o => o.id !== c.id) : [];
    const finals = { salineiros: 'Você devolveu a verdade aos salineiros.', dorn: 'Você vendeu a salina 7 à Casa Dorn.', igreja: 'A Igreja do Farol fechou a Fenda.' };
    const detail = `
      <small class="kicker" style="color:#e8b04a">A Cratera Calada${c && c.ded ? ' · dedução' : ''}</small>
      <h3>${c ? escapeHtml(c.title) : 'O sumiço de Davi Brannam'}</h3>
      <p class="d-text">${c ? escapeHtml(c.text) : 'Ilva Brannam, mestre de salina em Tarsa, pediu ajuda: o filho dela sumiu perto da Cratera Calada.'}</p>
      ${c && others.length ? `<div class="combine"><small class="kicker">Combinar com outra pista</small>
        <div class="combine-row"><select id="cmb-b">${others.map(o => `<option value="${escapeHtml(o.id)}">${o.ded ? '◆ ' : ''}${escapeHtml(o.title)}</option>`).join('')}</select>
        <button class="btn sm primary" type="button" id="cmb-go" data-a="${escapeHtml(c.id)}">Combinar</button></div></div>` : ''}
      <dl class="facts">
        ${st.objective ? `<div><dt>Próximo passo</dt><dd>${escapeHtml(st.objective)}</dd></div>` : ''}
        ${st.final ? `<div><dt>Desfecho</dt><dd>${finals[st.final]}</dd></div>` : ''}
        <div><dt>Pistas</dt><dd>${(st.clues || []).length} · deduções ${(st.deds || []).length}</dd></div>
        ${st.uses ? `<div><dt>Uso do Cristal</dt><dd>${st.uses}× (o cristal cobra de quem usa)</dd></div>` : ''}
      </dl>`;
    return { list, detail };
  },
};
