// Universo vivo: um Durable Object por região (semente da partida + setor). Guarda facções, mercado de cada
// estação, personagens com humor, relações, rancor e amizade, e os boatos que nascem disso.
// Um alarme avança a simulação a cada minuto, só enquanto algum jogador passou por aqui nos últimos 15 minutos.
import { DurableObject } from 'cloudflare:workers';

const TICK_MS = 60_000;
const ACTIVE_MS = 15 * 60_000;
const MAX_NPCS = 60;
const MAX_RUMORS = 40;

export const FACTIONS = {
  guilda: 'Guilda dos Postos',
  casas: 'Casas de Tarsa',
  salineiros: 'Salineiros',
  igreja: 'Igreja do Farol',
  bandos: 'Bandos',
  ecoistas: 'Ecoístas',
  jardineiros: 'Jardineiros',
};
const RIVALS = { guilda: 'bandos', bandos: 'guilda', casas: 'salineiros', salineiros: 'casas', igreja: 'ecoistas', ecoistas: 'igreja' };
const ROLE_FACTION = {
  comandante: 'guilda', agente: 'guilda', 'mecânico': 'guilda', controlador: 'guilda', tripulante: 'guilda',
  botanico: 'jardineiros', barman: 'salineiros', 'freguês': 'salineiros', mercador: 'casas', piloto: 'bandos',
};
// gente que não aparece no convés, mas mexe nos boatos da região
const OFFSTAGE = [
  ['Irmã Odália Venn', 'igreja', 'pregadora do Farol'], ['Casimir Dorn', 'casas', 'cobrador da Casa Dorn'],
  ['Mara Quist', 'bandos', 'chefe de bando'], ['Teo Brannam', 'ecoistas', 'ecoísta errante'],
  ['Velha Sabine', 'salineiros', 'mestre de salina'], ['Ilo Marek', 'jardineiros', 'jardineiro de estufa'],
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const clip = (v, n) => String(v ?? '').slice(0, n);

export function moodWord(m) {
  return m > 0.45 ? 'de bom humor' : m > 0.1 ? 'tranquilo' : m > -0.25 ? 'cansado' : m > -0.55 ? 'irritado' : 'furioso';
}

export class Universe extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => this.schema());
  }

  schema() {
    const s = this.sql;
    s.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)');
    s.exec('CREATE TABLE IF NOT EXISTS faction (id TEXT PRIMARY KEY, name TEXT, power REAL, mood REAL)');
    s.exec('CREATE TABLE IF NOT EXISTS station (id TEXT PRIMARY KEY, name TEXT)');
    s.exec('CREATE TABLE IF NOT EXISTS npc (name TEXT PRIMARY KEY, faction TEXT, role TEXT, station TEXT, mood REAL, grudge TEXT, friend TEXT, onstage INTEGER)');
    s.exec('CREATE TABLE IF NOT EXISTS rel (a TEXT, b TEXT, v REAL, PRIMARY KEY (a, b))');
    s.exec('CREATE TABLE IF NOT EXISTS market (station TEXT, ore TEXT, mult REAL, base REAL, PRIMARY KEY (station, ore))');
    s.exec('CREATE TABLE IF NOT EXISTS rumor (id INTEGER PRIMARY KEY AUTOINCREMENT, t INTEGER, text TEXT)');
    if (!s.exec('SELECT COUNT(*) AS n FROM faction').one().n) {
      for (const [id, name] of Object.entries(FACTIONS)) s.exec('INSERT INTO faction VALUES (?, ?, ?, ?)', id, name, 0.4 + Math.random() * 0.3, Math.random() * 0.4 - 0.2);
      for (const [name, faction, role] of OFFSTAGE) s.exec('INSERT INTO npc VALUES (?, ?, ?, ?, ?, NULL, NULL, 0)', name, faction, role, '', Math.random() * 0.6 - 0.3);
    }
  }

  meta(k, v) {
    if (v === undefined) return this.sql.exec('SELECT v FROM meta WHERE k = ?', k).toArray()[0]?.v ?? null;
    this.sql.exec('INSERT INTO meta VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, String(v));
  }

  rumor(text) {
    this.sql.exec('INSERT INTO rumor (t, text) VALUES (?, ?)', Date.now(), clip(text, 240));
    this.sql.exec('DELETE FROM rumor WHERE id NOT IN (SELECT id FROM rumor ORDER BY id DESC LIMIT ?)', MAX_RUMORS);
  }

  async wake() {
    this.meta('active', Date.now());
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
  }

  // ---- Chamadas do Worker ----

  // O jogador atracou: o jogo manda a estação, a tripulação do convés, os preços base e os nomes dos minérios
  async visit({ station, stationName, roster, prices, ores }) {
    const s = this.sql;
    station = clip(station, 40);
    s.exec('INSERT INTO station VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name', station, clip(stationName, 60));
    if (ores && typeof ores === 'object') this.meta('ores', JSON.stringify(Object.fromEntries(Object.entries(ores).slice(0, 20).map(([k, v]) => [clip(k, 20), clip(v, 30)]))));
    const count = s.exec('SELECT COUNT(*) AS n FROM npc').one().n;
    let room = MAX_NPCS - count;
    for (const r of (Array.isArray(roster) ? roster : []).slice(0, 30)) {
      const name = clip(r && r.name, 60), role = clip(r && r.role, 30);
      if (!name) continue;
      const known = s.exec('SELECT name FROM npc WHERE name = ?', name).toArray().length;
      if (known) { s.exec('UPDATE npc SET station = ?, onstage = 1 WHERE name = ?', station, name); continue; }
      if (room-- <= 0) break;
      s.exec('INSERT INTO npc VALUES (?, ?, ?, ?, ?, NULL, NULL, 1)', name, ROLE_FACTION[role] || 'guilda', role, station, Math.random() * 0.6 - 0.2);
    }
    for (const [ore, p] of Object.entries(prices && typeof prices === 'object' ? prices : {}).slice(0, 20)) {
      const base = clamp(Number(p) || 1, 0.2, 5);
      s.exec('INSERT INTO market VALUES (?, ?, ?, ?) ON CONFLICT(station, ore) DO NOTHING', station, clip(ore, 20), base, base);
    }
    await this.wake();
    return this.snapshot(station);
  }

  snapshot(station) {
    const s = this.sql;
    const market = Object.fromEntries(s.exec('SELECT ore, mult FROM market WHERE station = ?', station).toArray().map(r => [r.ore, Math.round(r.mult * 1000) / 1000]));
    const npcs = s.exec('SELECT name, faction, mood, grudge, friend FROM npc WHERE station = ?', station).toArray()
      .map(n => ({ name: n.name, faction: FACTIONS[n.faction], mood: moodWord(n.mood), grudge: n.grudge, friend: n.friend }));
    const rumors = s.exec('SELECT text FROM rumor ORDER BY id DESC LIMIT 6').toArray().map(r => r.text);
    const factions = s.exec('SELECT id, name, power, mood FROM faction').toArray();
    return { market, npcs, rumors, factions };
  }

  // Venda (qty > 0) ou compra (qty < 0) mexe no preço daquela estação
  async trade({ station, ore, qty, playerTag }) {
    const s = this.sql;
    station = clip(station, 40); ore = clip(ore, 20);
    const q = clamp(Number(qty) || 0, -500, 500);
    const row = s.exec('SELECT mult FROM market WHERE station = ? AND ore = ?', station, ore).toArray()[0];
    if (!row) return { mult: null };
    const mult = clamp(row.mult - q * 0.0035, 0.35, 3.2);
    s.exec('UPDATE market SET mult = ? WHERE station = ? AND ore = ?', mult, station, ore);
    if (Math.abs(q) >= 25) {
      const st = s.exec('SELECT name FROM station WHERE id = ?', station).toArray()[0]?.name || 'um posto';
      const label = JSON.parse(this.meta('ores') || '{}')[ore] || ore;
      this.rumor(q > 0 ? `${playerTag || 'O piloto da Andorinha'} despejou ${q} de ${label} em ${st}. O preço despencou.` : `${playerTag || 'O piloto da Andorinha'} limpou o estoque de ${label} em ${st}.`);
    }
    await this.wake();
    return { mult: Math.round(mult * 1000) / 1000 };
  }

  // Acontecimento vindo do jogo (contrato cumprido, ruína achada...): vira boato e mexe na facção
  async event({ kind, faction, text }) {
    const f = FACTIONS[faction] ? faction : null;
    if (f) this.sql.exec('UPDATE faction SET power = MIN(1, power + 0.02), mood = MIN(1, mood + 0.05) WHERE id = ?', f);
    if (text) this.rumor(clip(text, 200));
    void kind;
    await this.wake();
    return { ok: true };
  }

  npcState(name) {
    const n = this.sql.exec('SELECT name, faction, role, mood, grudge, friend FROM npc WHERE name = ?', clip(name, 60)).toArray()[0];
    return n ? { faction: FACTIONS[n.faction], mood: moodWord(n.mood), grudge: n.grudge, friend: n.friend } : null;
  }

  rumors(n = 3) {
    return this.sql.exec('SELECT text FROM rumor ORDER BY id DESC LIMIT ?', clamp(n, 1, 10)).toArray().map(r => r.text);
  }

  // ---- Simulação ----
  async alarm() {
    const last = Number(this.meta('active') || 0);
    if (Date.now() - last > ACTIVE_MS) return; // ninguém por perto: a região dorme até a próxima visita
    this.tick();
    await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
  }

  tick() {
    const s = this.sql;
    // humor anda aos poucos e puxa para o humor da facção
    s.exec(`UPDATE npc SET mood = MAX(-1, MIN(1, mood * 0.92 + (SELECT mood FROM faction WHERE faction.id = npc.faction) * 0.08 + (abs(random()) % 1000) / 1000.0 * 0.16 - 0.08))`);
    s.exec('UPDATE faction SET mood = MAX(-1, MIN(1, mood * 0.95 + (abs(random()) % 1000) / 1000.0 * 0.1 - 0.05))');
    // mercado volta devagar ao preço base, com ruído
    s.exec('UPDATE market SET mult = MAX(0.35, MIN(3.2, mult + (base - mult) * 0.06 + (abs(random()) % 1000) / 1000.0 * 0.06 - 0.03))');
    // dois personagens se cruzam: a relação muda e pode virar rancor, amizade e boato
    const npcs = s.exec('SELECT name, faction, station, mood FROM npc').toArray();
    for (let i = 0; i < Math.min(3, npcs.length >> 1); i++) {
      const a = pick(npcs), b = pick(npcs);
      if (!a || !b || a.name === b.name) continue;
      const [x, y] = a.name < b.name ? [a, b] : [b, a];
      const cur = s.exec('SELECT v FROM rel WHERE a = ? AND b = ?', x.name, y.name).toArray()[0]?.v ?? 0;
      let d = (Math.random() - 0.5) * 0.5 + (a.mood + b.mood) * 0.08;
      if (a.faction === b.faction) d += 0.08;
      if (RIVALS[a.faction] === b.faction) d -= 0.15;
      const v = clamp(cur + d, -1, 1);
      s.exec('INSERT INTO rel VALUES (?, ?, ?) ON CONFLICT(a, b) DO UPDATE SET v = excluded.v', x.name, y.name, v);
      if (v < -0.55 && cur >= -0.55) {
        s.exec('UPDATE npc SET grudge = ? WHERE name = ?', b.name, a.name);
        s.exec('UPDATE npc SET grudge = ? WHERE name = ?', a.name, b.name);
        this.rumor(pick([
          `${a.name} anda dizendo que ${b.name} desvia carga da ${FACTIONS[b.faction]}.`,
          `${a.name} e ${b.name} quase saíram no braço no fim do turno.`,
          `Não ponha ${a.name} e ${b.name} na mesma escala. Coisa antiga entre os dois.`,
        ]));
      } else if (v > 0.6 && cur <= 0.6) {
        s.exec('UPDATE npc SET friend = ? WHERE name = ?', b.name, a.name);
        s.exec('UPDATE npc SET friend = ? WHERE name = ?', a.name, b.name);
        this.rumor(pick([
          `${a.name} e ${b.name} foram vistos dividindo uma garrafa depois do turno.`,
          `${a.name} cobriu o turno de ${b.name} sem pedir nada em troca. Estranho.`,
        ]));
      }
    }
    // facções e mercado também viram assunto
    if (Math.random() < 0.3) {
      const f = s.exec('SELECT id, name, mood FROM faction ORDER BY abs(random()) LIMIT 1').one();
      this.rumor(f.mood < -0.2
        ? pick([`A ${f.name} está de cara fechada. Ninguém sabe ao certo por quê.`, `Gente da ${f.name} foi vista armada nas docas.`])
        : pick([`A ${f.name} anda generosa com quem trabalha para ela.`, `Dizem que a ${f.name} fechou um acordo grande nesta semana.`]));
    }
    if (Math.random() < 0.25) {
      const m = s.exec('SELECT station, ore, mult, base FROM market ORDER BY abs(random()) LIMIT 1').toArray()[0];
      if (m && Math.abs(m.mult - m.base) > 0.25) {
        const st = s.exec('SELECT name FROM station WHERE id = ?', m.station).toArray()[0]?.name || 'um posto';
        const label = JSON.parse(this.meta('ores') || '{}')[m.ore] || m.ore;
        this.rumor(m.mult > m.base ? `Falta ${label} em ${st}: estão pagando muito acima do normal.` : `Sobra ${label} em ${st}. Ninguém quer comprar.`);
      }
    }
  }
}
