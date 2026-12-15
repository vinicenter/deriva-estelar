// Sala de pareamento: um Durable Object por código de 4 letras. A TV (jogo) e os celulares (controles)
// se ligam por WebSocket; o que o celular manda vai para o jogo com o id do controle, e o que o jogo manda
// vai para todos os celulares. Usa a hibernação de WebSockets: a sala parada não gasta nada.
import { DurableObject } from 'cloudflare:workers';

function send(ws, msg) {
  try { ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); } catch { /* socket já fechado */ }
}

export class Room extends DurableObject {
  hasGame() {
    return this.ctx.getWebSockets('game').length > 0;
  }

  async fetch(req) {
    const url = new URL(req.url);
    const role = url.searchParams.get('role'), code = url.searchParams.get('room');
    const [client, server] = Object.values(new WebSocketPair());
    if (role === 'game') {
      this.ctx.acceptWebSocket(server, ['game']);
      server.serializeAttachment({ role: 'game' });
      const pads = this.ctx.getWebSockets('pad');
      send(server, { t: 'room', code, pads: pads.length });
      for (const p of pads) send(p, { t: 'game', on: true });
    } else {
      const games = this.ctx.getWebSockets('game'), pads = this.ctx.getWebSockets('pad');
      if (!games.length && !pads.length) {
        server.accept();
        send(server, { t: 'error', msg: 'Sala não encontrada. Abra o QR code de novo no jogo.' });
        server.close(1000, 'sala inexistente');
        return new Response(null, { status: 101, webSocket: client });
      }
      const id = crypto.randomUUID().slice(0, 8);
      this.ctx.acceptWebSocket(server, ['pad']);
      server.serializeAttachment({ role: 'pad', id });
      send(server, { t: 'hello', code, game: games.length > 0 });
      for (const g of games) send(g, { t: 'pad', on: true, pad: id, pads: pads.length + 1 });
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, msg) {
    if (typeof msg !== 'string') return;
    const a = ws.deserializeAttachment() || {};
    if (a.role === 'game') {
      for (const p of this.ctx.getWebSockets('pad')) send(p, msg);
    } else {
      const out = msg.length < 2048 ? msg.replace(/^\{/, `{"pad":"${a.id}",`) : '{}';
      for (const g of this.ctx.getWebSockets('game')) send(g, out);
    }
  }

  webSocketClose(ws, code, reason) {
    this.left(ws);
    try { ws.close(code >= 1000 && code < 5000 && code !== 1005 && code !== 1006 ? code : 1000, reason); } catch { /* já fechado */ }
  }

  webSocketError(ws) {
    this.left(ws);
  }

  left(ws) {
    const a = ws.deserializeAttachment() || {};
    if (a.role === 'game') {
      for (const p of this.ctx.getWebSockets('pad')) send(p, { t: 'game', on: false });
    } else if (a.role === 'pad') {
      const pads = this.ctx.getWebSockets('pad').filter(x => x !== ws).length;
      for (const g of this.ctx.getWebSockets('game')) send(g, { t: 'pad', on: false, pad: a.id, pads });
    }
  }
}
