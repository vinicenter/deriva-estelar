'use strict';
// Ligação do jogo com o servidor no Cloudflare Workers (worker/src): identidade do jogador, save guardado
// no servidor (a TV pode apagar o armazenamento do navegador), universo vivo da região (preços, boatos,
// humor e rancor dos personagens) e contexto da conversa com memória. Sem Worker (arquivo local ou o
// server.mjs de teste) tudo vira no-op e o jogo segue só com o save do navegador.

const Cloud = {
  on: false,
  id: null,
  key: null,
  pending: null,
  timer: 0,
  snap: null,

  async init() {
    if (!/^https?:$/.test(location.protocol)) return;
    try {
      const j = await (await fetch('/api/info', { cache: 'no-store' })).json();
      this.on = !!(j && j.cloud);
    } catch { this.on = false; }
    if (!this.on) return;
    this.identity();
    window.addEventListener('pagehide', () => this.flush(true));
    if (G.mode === 'play') Story.sync();
    // Navegador sem save (TV reinstalada, outro aparelho com o mesmo jogador): traz o do servidor
    if (!readSave()) {
      const r = await this.req('GET', '/api/player/save');
      if (r && typeof r.save === 'string') {
        try {
          const s = JSON.parse(r.save);
          if (s && s.v === 1) {
            localStorage.setItem(SAVE_KEY, r.save);
            if (G.mode === 'title') showTitle();
            UI.toast('Progresso recuperado do servidor.', 'ok');
          }
        } catch { /* save corrompido: ignora */ }
      }
    }
  },

  // id e chave do jogador ficam neste aparelho; a chave nunca sai daqui a não ser para o próprio servidor
  identity() {
    try {
      const raw = JSON.parse(localStorage.getItem('deriva-jogador') || 'null');
      if (raw && raw.id && raw.key) { this.id = raw.id; this.key = raw.key; return; }
    } catch { /* armazenamento indisponível */ }
    const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
    this.id = `p-${hex(12)}`;
    this.key = hex(24);
    try { localStorage.setItem('deriva-jogador', JSON.stringify({ id: this.id, key: this.key })); } catch { /* sem armazenamento */ }
  },

  async req(method, path, body, keepalive = false) {
    if (!this.on) return null;
    try {
      const r = await fetch(path, {
        method, keepalive,
        headers: { 'content-type': 'application/json', 'x-player-id': this.id, 'x-player-key': this.key },
        body: body ? JSON.stringify(body) : undefined,
      });
      return r.ok ? await r.json() : null;
    } catch { return null; }
  },

  // ---- Save ----
  pushSave(S) {
    if (!this.on || !S) return;
    this.pending = JSON.stringify(S);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 6000);
  },

  flush(leaving = false) {
    if (!this.pending) return;
    const save = this.pending;
    this.pending = null;
    clearTimeout(this.timer);
    this.req('PUT', '/api/player/save', { save, t: Date.now() }, leaving && save.length < 60000);
  },

  // ---- Universo ----
  region(x, y) {
    const [sx, sy] = G.world.sectorOf(x, y);
    return { seed: G.S.seed, sx, sy };
  },

  // Atracou: manda a tripulação e os preços base; recebe preços vivos, boatos e o estado de cada um
  async visit(st, npcs) {
    if (!this.on || !G.S) return null;
    const ores = Object.fromEntries(Object.entries(ORES).map(([k, o]) => [k, o.label]));
    const r = await this.req('POST', '/api/universe/visit', {
      region: this.region(st.x, st.y), station: st.id, stationName: st.name,
      roster: npcs.map(n => ({ name: n.name, role: n.role })), prices: st.prices, ores,
    });
    if (!r) return null;
    for (const [k, m] of Object.entries(r.market || {})) if (k in st.prices && Number.isFinite(m)) st.prices[k] = m;
    this.snap = r;
    return r;
  },

  trade(st, ore, qty) {
    if (!this.on || !G.S || !qty) return;
    this.req('POST', '/api/universe/trade', { region: this.region(st.x, st.y), station: st.id, ore, qty }).then(r => {
      if (r && Number.isFinite(r.mult) && ore in st.prices) st.prices[ore] = r.mult;
    });
  },

  event(text, faction = 'guilda') {
    if (!this.on || !G.S) return;
    const sh = G.S.ship;
    this.req('POST', '/api/universe/event', { region: this.region(sh.x, sh.y), kind: 'player', faction, text });
    this.req('POST', '/api/player/rep', { f: faction, d: 2 });
  },

  // O que vai junto com a fala para o servidor montar memória e humor do personagem
  talkContext(st, npc) {
    return this.on && G.S ? { player: { id: this.id, key: this.key }, region: this.region(st.x, st.y), npc: npc.name } : {};
  },
};
