// Jogador: um Durable Object por jogador. Guarda o save (para a TV não perder o progresso), a reputação
// com as facções e o que cada personagem lembra dele. A chave do jogador só é aceita se bater com a primeira.
import { DurableObject } from 'cloudflare:workers';
import { applyEvent, freshState, view } from './story.js';

const MAX_SAVE = 900_000; // caracteres
const MEM_PER_NPC = 12;
const TALKS_PER_HOUR = 150;

const clip = (v, n) => String(v ?? '').slice(0, n);

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export class Player extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS mem (id INTEGER PRIMARY KEY AUTOINCREMENT, npc TEXT, t INTEGER, text TEXT)');
      this.sql.exec('CREATE INDEX IF NOT EXISTS mem_npc ON mem (npc, id)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS rep (f TEXT PRIMARY KEY, v REAL)');
    });
  }

  get(k) { return this.sql.exec('SELECT v FROM kv WHERE k = ?', k).toArray()[0]?.v ?? null; }
  set(k, v) { this.sql.exec('INSERT INTO kv VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, String(v)); }

  // Primeira chave usada vira a dona do jogador; depois só ela abre
  async check(key) {
    if (typeof key !== 'string' || key.length < 24) return false;
    const h = await sha256(key);
    const cur = this.get('keyhash');
    if (!cur) { this.set('keyhash', h); this.set('created', Date.now()); return true; }
    return cur === h;
  }

  getSave() {
    const s = this.get('save');
    return s ? { save: s, t: Number(this.get('saveT') || 0) } : null;
  }

  putSave(save, t) {
    const s = clip(save, MAX_SAVE + 1);
    if (s.length > MAX_SAVE) return { ok: false, error: 'save grande demais' };
    this.set('save', s);
    this.set('saveT', Number(t) || Date.now());
    return { ok: true };
  }

  remember(npc, text) {
    npc = clip(npc, 60);
    this.sql.exec('INSERT INTO mem (npc, t, text) VALUES (?, ?, ?)', npc, Date.now(), clip(text, 260));
    this.sql.exec('DELETE FROM mem WHERE npc = ? AND id NOT IN (SELECT id FROM mem WHERE npc = ? ORDER BY id DESC LIMIT ?)', npc, npc, MEM_PER_NPC);
    return { ok: true };
  }

  memories(npc, n = 6) {
    return this.sql.exec('SELECT text FROM mem WHERE npc = ? ORDER BY id DESC LIMIT ?', clip(npc, 60), Math.max(1, Math.min(12, n)))
      .toArray().map(r => r.text).reverse();
  }

  addRep(f, d) {
    f = clip(f, 20);
    const cur = this.sql.exec('SELECT v FROM rep WHERE f = ?', f).toArray()[0]?.v ?? 0;
    const v = Math.max(-100, Math.min(100, cur + (Number(d) || 0)));
    this.sql.exec('INSERT INTO rep VALUES (?, ?) ON CONFLICT(f) DO UPDATE SET v = excluded.v', f, v);
    return v;
  }

  reputation() {
    return Object.fromEntries(this.sql.exec('SELECT f, v FROM rep').toArray().map(r => [r.f, r.v]));
  }

  // ---- História ----
  storyState() {
    try { return JSON.parse(this.get('story') || 'null') || freshState(); } catch { return freshState(); }
  }

  story(kind, data) {
    const { state, out } = applyEvent(this.storyState(), String(kind || 'sync'), data && typeof data === 'object' ? data : {});
    this.set('story', JSON.stringify(state));
    return view(state, out);
  }

  // Limite de conversas por hora: protege a cota do Workers AI
  allowTalk() {
    const k = `talk:${Math.floor(Date.now() / 3_600_000)}`;
    const n = Number(this.get(k) || 0) + 1;
    this.set(k, n);
    this.sql.exec("DELETE FROM kv WHERE k LIKE 'talk:%' AND k <> ?", k);
    return n <= TALKS_PER_HOUR;
  }
}
