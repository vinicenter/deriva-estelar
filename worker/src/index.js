// Porta de entrada: arquivos do jogo, pareamento do celular (/ws) e fala dos personagens (/api/talk).
import { Room } from './room.js';
import { Universe } from './universe.js';
import { Player } from './player.js';
import { talk } from './mind.js';

export { Room, Universe, Player };

const CODE_A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_RE = /^[A-Z0-9]{4}$/;

function newCode() {
  let c = '';
  for (const x of crypto.getRandomValues(new Uint8Array(4))) c += CODE_A[x % CODE_A.length];
  return c;
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
}

function roomRequest(req, url, code) {
  const u = new URL(url);
  u.searchParams.set('room', code);
  return new Request(u, req);
}

async function socket(req, env, url) {
  if (req.headers.get('Upgrade') !== 'websocket') return new Response('Esperado WebSocket', { status: 426 });
  const role = url.searchParams.get('role');
  let code = (url.searchParams.get('room') || '').toUpperCase();
  if (role === 'game') {
    // O jogo pode pedir o mesmo código ao recarregar; se a sala já tem jogo, ganha outro código
    for (let i = 0; i < 6; i++) {
      if (!CODE_RE.test(code) || i > 0) code = newCode();
      const stub = env.ROOM.get(env.ROOM.idFromName(code));
      if (!(await stub.hasGame())) return stub.fetch(roomRequest(req, url, code));
    }
    return new Response('Sem sala livre', { status: 503 });
  }
  if (role === 'pad') {
    if (!CODE_RE.test(code)) code = 'XXXX'; // a sala responde "não encontrada" pelo próprio WebSocket
    return env.ROOM.get(env.ROOM.idFromName(code)).fetch(roomRequest(req, url, code));
  }
  return new Response('Papel inválido', { status: 400 });
}

// ---- Jogador e universo ----
const PLAYER_RE = /^[a-z0-9-]{16,64}$/;

// Abre o objeto do jogador conferindo a chave; devolve null se não bater
export async function playerStub(env, id, key) {
  if (!PLAYER_RE.test(String(id || ''))) return null;
  const stub = env.PLAYER.get(env.PLAYER.idFromName(id));
  return (await stub.check(String(key || ''))) ? stub : null;
}

// Região = semente da partida + setor
export function universeStub(env, r) {
  if (!r || !Number.isFinite(+r.seed) || !Number.isFinite(+r.sx) || !Number.isFinite(+r.sy)) return null;
  const name = `${Math.trunc(+r.seed)}:${Math.trunc(+r.sx)}:${Math.trunc(+r.sy)}`;
  return env.UNIVERSE.get(env.UNIVERSE.idFromName(name));
}

async function body(req) {
  if (Number(req.headers.get('content-length') || 0) > 1_000_000) return null;
  try { return await req.json(); } catch { return null; }
}

async function playerApi(req, env, url) {
  const p = await playerStub(env, req.headers.get('x-player-id'), req.headers.get('x-player-key'));
  if (!p) return json({ error: 'jogador inválido' }, 403);
  if (url.pathname === '/api/player/save') {
    if (req.method === 'GET') return json((await p.getSave()) || { save: null });
    if (req.method === 'PUT') {
      const b = await body(req);
      if (!b || typeof b.save !== 'string') return json({ error: 'save inválido' }, 400);
      return json(await p.putSave(b.save, b.t));
    }
  }
  if (url.pathname === '/api/player/story' && req.method === 'POST') {
    const b = await body(req);
    return json(await p.story(b && b.kind, b && b.data));
  }
  if (url.pathname === '/api/player/rep') {
    if (req.method === 'GET') return json(await p.reputation());
    if (req.method === 'POST') { const b = await body(req); return json({ v: await p.addRep(b && b.f, b && b.d) }); }
  }
  return json({ error: 'rota desconhecida' }, 404);
}

async function universeApi(req, env, url) {
  if (req.method !== 'POST') return json({ error: 'use POST' }, 405);
  const b = await body(req);
  const u = universeStub(env, b && b.region);
  if (!u) return json({ error: 'região inválida' }, 400);
  if (url.pathname === '/api/universe/visit') return json(await u.visit(b));
  if (url.pathname === '/api/universe/trade') return json(await u.trade(b));
  if (url.pathname === '/api/universe/event') return json(await u.event(b));
  return json({ error: 'rota desconhecida' }, 404);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname === '/ws') return socket(req, env, url);
    // na nuvem não há rede local: o QR code aponta para o próprio endereço do jogo
    if (url.pathname === '/api/info') return json({ lan: [], cloud: true });
    if (url.pathname === '/api/talk') return req.method === 'POST' ? talk(req, env, ctx) : json({ error: 'use POST' }, 405);
    if (url.pathname.startsWith('/api/player/')) return playerApi(req, env, url);
    if (url.pathname.startsWith('/api/universe/')) return universeApi(req, env, url);
    if (url.pathname.startsWith('/api/')) return json({ error: 'rota desconhecida' }, 404);
    if (url.pathname === '/c' || url.pathname === '/controle') return env.ASSETS.fetch(new Request(new URL('/controller.html', url), req));
    return env.ASSETS.fetch(req);
  },
};
