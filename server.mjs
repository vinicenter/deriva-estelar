// Servidor local do Deriva Estelar: serve o jogo e faz a ponte entre o jogo e o celular-controle.
// Uso: node server.mjs [porta]   (padrão 8000). Sem dependências: só módulos nativos do Node.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createHash, randomInt } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { join, normalize, extname, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.argv[2] || process.env.PORT || 8000);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
};
// Só o que o jogo precisa fica exposto na rede local.
const PUBLIC = [/^index\.html$/, /^controller\.html$/, /^css\/[\w.-]+\.css$/, /^js\/[\w.-]+\.js$/, /^dist\/[\w.-]+\.html$/];

function lanAddresses() {
  const out = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
  }
  // Redes domésticas comuns primeiro (192.168.x / 10.x), adaptadores virtuais por último.
  const rank = ip => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3);
  return out.sort((a, b) => rank(a) - rank(b));
}

// ---- HTTP estático ----
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/info') {
    res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store' });
    res.end(JSON.stringify({ port: PORT, lan: lanAddresses() }));
    return;
  }
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  if (rel === 'c' || rel === 'controle') rel = 'controller.html';
  rel = normalize(rel).split(sep).join('/');
  if (rel.includes('..') || !PUBLIC.some(r => r.test(rel))) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Não encontrado');
    return;
  }
  const file = join(ROOT, rel);
  try {
    const st = await stat(file);
    if (!st.isFile()) throw new Error('not a file');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Não encontrado');
  }
});

// ---- WebSocket mínimo (RFC 6455): só quadros de texto pequenos, ping/pong e fechamento ----
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const rooms = new Map(); // código → { game: socket|null, pads: Set<socket> }

function wsSend(sock, text) {
  if (sock.destroyed) return;
  const data = Buffer.from(text);
  const len = data.length;
  let head;
  if (len < 126) head = Buffer.from([0x81, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  sock.write(Buffer.concat([head, data]));
}

function wsAccept(req, sock, onText, onClose) {
  const key = req.headers['sec-websocket-key'];
  if (!key) { sock.destroy(); return false; }
  const accept = createHash('sha1').update(key + WS_GUID).digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`);
  sock.setNoDelay(true);
  let buf = Buffer.alloc(0);
  let closed = false;
  const close = () => { if (closed) return; closed = true; onClose(); sock.destroy(); };
  sock.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const op = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (len > 1 << 20) return close(); // mensagens de controle são minúsculas
      const need = off + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      let payload = buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) {
        const m = buf.subarray(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3];
      }
      buf = buf.subarray(need);
      if (op === 0x8) return close();
      if (op === 0x9) { sock.write(Buffer.concat([Buffer.from([0x8a, payload.length]), payload])); continue; }
      if (op === 0x1) onText(payload.toString('utf8'));
    }
  });
  sock.on('close', close);
  sock.on('error', close);
  return true;
}

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    let c = '';
    for (let i = 0; i < 4; i++) c += A[randomInt(A.length)];
    if (!rooms.has(c)) return c;
  }
}

server.on('upgrade', (req, sock) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws') { sock.destroy(); return; }
  const role = url.searchParams.get('role');
  if (role === 'game') {
    // O jogo pode pedir de volta o mesmo código ao reconectar (recarregar a página não derruba o celular).
    let code = (url.searchParams.get('room') || '').toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(code) || (rooms.get(code)?.game)) code = newCode();
    const room = rooms.get(code) || { game: null, pads: new Set() };
    rooms.set(code, room);
    const ok = wsAccept(req, sock, text => {
      for (const p of room.pads) wsSend(p, text);
    }, () => {
      if (room.game === sock) room.game = null;
      for (const p of room.pads) wsSend(p, JSON.stringify({ t: 'game', on: false }));
      if (!room.game && !room.pads.size) rooms.delete(code);
    });
    if (!ok) return;
    room.game = sock;
    wsSend(sock, JSON.stringify({ t: 'room', code, pads: room.pads.size }));
    for (const p of room.pads) wsSend(p, JSON.stringify({ t: 'game', on: true }));
  } else if (role === 'pad') {
    const code = (url.searchParams.get('room') || '').toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      // Aceita e avisa, para o celular mostrar a mensagem em vez de um erro mudo.
      const ok = wsAccept(req, sock, () => {}, () => {});
      if (ok) { wsSend(sock, JSON.stringify({ t: 'error', msg: 'Sala não encontrada. Abra o QR code de novo no jogo.' })); setTimeout(() => sock.end(), 300); }
      return;
    }
    const id = randomInt(1e9).toString(36);
    const ok = wsAccept(req, sock, text => {
      if (room.game) wsSend(room.game, text.length < 2048 ? text.replace(/^\{/, `{"pad":"${id}",`) : '{}');
    }, () => {
      room.pads.delete(sock);
      if (room.game) wsSend(room.game, JSON.stringify({ t: 'pad', on: false, pad: id, pads: room.pads.size }));
      if (!room.game && !room.pads.size) rooms.delete(code);
    });
    if (!ok) return;
    room.pads.add(sock);
    wsSend(sock, JSON.stringify({ t: 'hello', code, game: !!room.game }));
    if (room.game) wsSend(room.game, JSON.stringify({ t: 'pad', on: true, pad: id, pads: room.pads.size }));
  } else {
    sock.destroy();
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const lan = lanAddresses();
  console.log(`\n  Deriva Estelar rodando.`);
  console.log(`  Neste computador:  http://localhost:${PORT}`);
  for (const ip of lan) console.log(`  Na rede local:     http://${ip}:${PORT}`);
  console.log(`\n  Para usar o celular como controle: abra o jogo, aperte G (ou "Controle pelo celular" na pausa)`);
  console.log(`  e escaneie o QR code. O celular precisa estar no mesmo Wi-Fi.\n`);
});
