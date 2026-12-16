'use strict';
// Mente dos personagens (lado do jogo): pede a fala ao Worker (/api/talk, Workers AI).
// Sem servidor (arquivo local, teste sem Worker ou mente fora do ar) devolve null e quem chamou
// usa as falas escritas. Um pedido por vez e um teto por conversa, para não gastar a cota.

const Mind = {
  busy: false,
  down: false,
  MAX_PER_TALK: 14,

  online() {
    return !this.down && (location.protocol === 'http:' || location.protocol === 'https:');
  },

  // Quem o personagem é: nome, função, lugar, jeito (fixo pelo nome) e o que ele sabe
  persona(npc, place, extra = '') {
    const h = [...(npc.name || 'x')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const ways = ['seco e desconfiado, responde o mínimo', 'falante e fofoqueiro, adora um boato', 'cansado do turno, fala pouco e baixo',
      'irônico, faz piada até do perigo', 'gentil mas cauteloso com estranhos', 'orgulhoso do trabalho, corrige quem erra',
      'supersticioso com o Farol e com as Fendas', 'prático, só pensa em crédito e combustível'];
    return `${npc.name}, ${(npc.titleRole || npc.role || 'tripulante').toLowerCase()} em ${place}. Jeito: ${ways[h % ways.length]}. ` +
      `O jogador é o piloto da Andorinha, a última nave de reconhecimento da Expedição Colibri. ${extra}`.trim();
  },

  async say(persona, history, line, ctx = {}) {
    if (!this.online() || this.busy) return null;
    this.busy = true;
    try {
      const r = await fetch('/api/talk', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ persona, history: history.slice(-6), line, ...ctx }),
      });
      if (r.status === 404) { this.down = true; return null; } // jogo servido sem Worker
      if (!r.ok) return null;
      const j = await r.json();
      return j && typeof j.text === 'string' && j.text ? j.text : null;
    } catch {
      return null;
    } finally {
      this.busy = false;
    }
  },
};
