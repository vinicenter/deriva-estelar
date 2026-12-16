'use strict';
// Universo procedural: setores gerados sob demanda a partir da semente da expedição.

const LOAD_RADIUS = 2;   // setores mantidos em memória ao redor da nave
const ACTIVE_RADIUS = 1; // setores cuja física (asteroides, drones) é simulada

class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.sectors = new Map();
    this.computeObjectives();
  }

  computeObjectives() {
    const rng = makeRng(hash32(this.seed, 424242));
    const base = rng.range(0, TAU);
    const dists = [2, 3.6, 5.6, 8, 11];
    const used = new Set(['0,0']);
    this.fragments = dists.map((d, i) => {
      // zigue-zague suave ao longo da direção do Farol
      const a = base + (i % 2 ? 1 : -1) * (0.3 + 0.08 * i) + rng.range(-0.12, 0.12);
      let sx = Math.round(Math.cos(a) * d), sy = Math.round(Math.sin(a) * d);
      while (used.has(`${sx},${sy}`)) sx += 1;
      used.add(`${sx},${sy}`);
      return { i, sx, sy };
    });
    const fd = 15;
    let fx = Math.round(Math.cos(base) * fd), fy = Math.round(Math.sin(base) * fd);
    while (used.has(`${fx},${fy}`)) fx += 1;
    this.farol = { sx: fx, sy: fy };
  }

  fragmentAt(sx, sy) {
    const f = this.fragments.find(f => f.sx === sx && f.sy === sy);
    return f ? f.i : -1;
  }

  // Posição exata do objetivo i (monólito) — gera o setor se preciso.
  objectivePos(i) {
    if (i >= FRAGMENT_COUNT) {
      return { x: this.farol.sx * SECTOR, y: this.farol.sy * SECTOR };
    }
    const f = this.fragments[i];
    const sec = this.peekSector(f.sx, f.sy);
    const m = sec.anomalies.find(a => a.kind === 'monolith');
    return { x: m.x, y: m.y };
  }

  static key(sx, sy) { return `${sx},${sy}`; }

  sectorOf(x, y) {
    return [Math.floor(x / SECTOR + 0.5), Math.floor(y / SECTOR + 0.5)];
  }

  getSector(sx, sy) {
    const k = World.key(sx, sy);
    let s = this.sectors.get(k);
    if (!s) {
      s = this.generate(sx, sy);
      this.sectors.set(k, s);
    }
    return s;
  }

  // Gera sem guardar no cache (para rumores e objetivos distantes).
  peekSector(sx, sy) {
    return this.sectors.get(World.key(sx, sy)) || this.generate(sx, sy);
  }

  update(x, y) {
    const [csx, csy] = this.sectorOf(x, y);
    for (let dy = -LOAD_RADIUS; dy <= LOAD_RADIUS; dy++)
      for (let dx = -LOAD_RADIUS; dx <= LOAD_RADIUS; dx++) this.getSector(csx + dx, csy + dy);
    for (const [k, s] of this.sectors) {
      if (Math.max(Math.abs(s.sx - csx), Math.abs(s.sy - csy)) > LOAD_RADIUS + 1) {
        this.sectors.delete(k);
        if (typeof onSectorUnload === 'function') onSectorUnload(s);
      }
    }
    return [csx, csy];
  }

  *loaded() { yield* this.sectors.values(); }

  *active(csx, csy) {
    for (const s of this.sectors.values()) {
      if (Math.max(Math.abs(s.sx - csx), Math.abs(s.sy - csy)) <= ACTIVE_RADIUS) yield s;
    }
  }

  planetPos(p, t) {
    const a = p.angle0 + p.angVel * t;
    return [p.star.x + Math.cos(a) * p.orbitR, p.star.y + Math.sin(a) * p.orbitR];
  }

  generate(sx, sy) {
    const rng = makeRng(hash32(this.seed, sx, sy, 7));
    const cx = sx * SECTOR, cy = sy * SECTOR;
    const sec = {
      sx, sy, key: World.key(sx, sy), cx, cy,
      star: null, planets: [], stations: [], asteroids: [], anomalies: [], drones: [], nebula: null,
    };
    const isHome = sx === 0 && sy === 0;
    const fragIdx = this.fragmentAt(sx, sy);
    const isFarol = sx === this.farol.sx && sy === this.farol.sy;
    const dHome = Math.hypot(sx, sy);
    const id = (p, extra = '') => `${p}:${sx}:${sy}${extra}`;

    if (isFarol) {
      sec.anomalies.push({ kind: 'farol', id: 'farol', x: cx, y: cy, r: 520 });
      sec.nebula = { x: cx, y: cy, r: 4200, hue: 190, seed: hash32(this.seed, sx, sy, 3) };
      return sec;
    }

    // Nebulosa
    if (rng.chance(isHome ? 0 : 0.2)) {
      const hues = [190, 280, 330, 20, 160, 230];
      sec.nebula = {
        x: cx + rng.range(-1800, 1800), y: cy + rng.range(-1800, 1800), r: rng.range(2200, 3600),
        hue: rng.pick(hues), seed: hash32(this.seed, sx, sy, 3),
      };
    }

    const hasSystem = isHome || rng.chance(0.62);
    let reach = 0; // raio ocupado pelo sistema

    if (hasSystem) {
      const st = isHome
        ? rng.weighted(STAR_TYPES.slice(0, 5).map(t => [t, t.w]))
        : rng.weighted(STAR_TYPES.map(t => [t, dHome < 2 && (t.blackhole || t.pulsar) ? 0 : t.w]));
      const star = {
        id: id('s'), kind: 'star', type: st,
        x: cx + (isHome ? 0 : rng.range(-450, 450)), y: cy + (isHome ? 0 : rng.range(-450, 450)),
        r: rng.range(st.r[0], st.r[1]), name: isHome ? 'Colibri' : genName(rng),
        catalog: genCatalog(rng),
        temp: rng.range(st.temp[0], st.temp[1]), solR: rng.range(st.solR[0], st.solR[1]),
        mass: st.mass * rng.range(0.85, 1.15), seed: rng.int(0, 1e9),
      };
      sec.star = star;
      sec.name = star.name;

      let orbit = star.r * (st.blackhole ? 3.2 : 2) + 360 + rng.range(0, 140);
      const nPlanets = isHome ? rng.int(3, 6) : st.blackhole ? rng.int(0, 2) : rng.int(1, 6);
      const dir = rng.chance(0.5) ? 1 : -1;
      const tarsaSlot = isHome ? rng.int(0, Math.min(nPlanets, 3) - 1) : -1;
      let tarsaPlaced = false;
      for (let i = 0; i < nPlanets && orbit < 2700; i++) {
        const zone = orbit < 1000 ? 0 : orbit < 1900 ? 1 : 2;
        let typeKey = (isHome && i === tarsaSlot) ? 'desertico' : rng.weighted(ZONE_TYPES[zone]);
        if (isHome && i === 0 && typeKey === 'gasoso') {
          typeKey = rng.pick(['oceanico', 'exuberante', 'desertico', 'rochoso', 'vulcanico', 'cristalino']);
        }
        const pt = PLANET_TYPES[typeKey];
        const r = rng.range(pt.r[0], pt.r[1]);
        if (typeKey === 'gasoso') orbit += 90;
        const moons = [];
        const nMoons = typeKey === 'gasoso' ? rng.int(1, 3) : (r > 76 && rng.chance(0.5) ? 1 : 0);
        for (let mi = 0; mi < nMoons; mi++) {
          moons.push({
            r: rng.range(7, typeKey === 'gasoso' ? 18 : 13),
            orbitR: r * (1.55 + mi * 0.52) + rng.range(12, 28),
            angle0: rng.range(0, TAU),
            angVel: (rng.chance(0.8) ? 1 : -1) * rng.range(0.28, 0.7) / (1 + mi * 0.45),
            tilt: rng.range(-0.28, 0.28),
            color: rng.pick(['#b8b2a8', '#9fb4c8', '#d8c4a0', '#a9cbe6', '#c8b8dc']),
            seed: rng.int(0, 1e9),
          });
        }
        const p = {
          id: id('p', `:${i}`), kind: 'planet', star, index: i, typeKey, type: pt,
          orbitR: orbit, angle0: rng.range(0, TAU), angVel: dir * rng.range(9, 16) / orbit,
          r, seed: rng.int(0, 1e9),
          name: rng.chance(0.4) ? genName(rng) : `${star.name} ${ROMAN[i]}`,
          rings: (typeKey === 'gasoso' && rng.chance(0.55)) || (typeKey === 'gelado' && rng.chance(0.15)) || (typeKey === 'cristalino' && rng.chance(0.25)),
          ringTilt: rng.range(0.22, 0.42), ringRot: rng.range(-0.6, 0.6),
          hueShift: typeKey === 'gasoso' ? rng.pick([0, 0, 180, 200, 250, 300, 30]) : 0,
          moons,
          x: 0, y: 0,
        };
        // Tarsa: o mundo de sal e rocha vermelha do sistema inicial, onde começa "A Cratera Calada"
        if (isHome && !tarsaPlaced && (i === tarsaSlot || typeKey === 'desertico')) {
          p.name = 'Tarsa';
          p.story = 'tarsa';
          tarsaPlaced = true;
        }
        // Civilização (gerador separado: não altera o resto do universo nem saves antigos)
        {
          const cr = makeRng(hash32(this.seed, sx, sy, 900 + i));
          const habitable = ['oceanico', 'exuberante', 'desertico', 'gelado', 'rochoso'].includes(typeKey);
          let civ = 0;
          if (isHome && typeKey === 'oceanico') civ = 3;
          else if (habitable && !st.blackhole) {
            const ch = 0.3 * Math.exp(-dHome / 8);
            const roll = cr.next();
            civ = roll < ch * 0.25 ? 3 : roll < ch * 0.6 ? 2 : roll < ch ? 1 : 0;
          }
          if (civ) {
            p.civ = civ;
            const kinds = ['Colônia', 'Confederação', 'Hegemonia'];
            p.civName = `${kinds[civ - 1]} de ${genName(cr)}`;
          }
        }
        if (p.story === 'tarsa') { p.civ = 2; p.civName = 'Casas de Tarsa'; }
        sec.planets.push(p);
        orbit += (typeKey === 'gasoso' ? 520 : 380) + rng.range(0, 180);
      }

      // Posto avançado / Megaestação orbital (órbita própria, depois dos planetas)
      if (isHome || (!st.blackhole && rng.chance(0.35) && orbit < 3180)) {
        const names = STATION_NAMES;
        const s = {
          id: id('st'), kind: 'station', star, orbitR: orbit, angle0: rng.range(0, TAU), angVel: dir * 10 / orbit,
          r: 96, name: isHome ? 'Estação Colibri' : `Estação ${rng.pick(names)}`,
          greet: rng.pick(STATION_GREETS), x: 0, y: 0,
          prices: Object.fromEntries(Object.keys(ORES).map(k => [k, isHome ? 1 : +rng.range(0.75, 1.35).toFixed(2)])),
          fuelPrice: isHome ? 2 : +rng.range(2, 3.6).toFixed(1),
        };
        sec.stations.push(s);
        orbit += 460;
      }

      // Cometa periódico cruzando o sistema
      if (!st.blackhole && (isHome || rng.chance(0.32))) {
        sec.comet = {
          id: id('cm'), star,
          a: rng.range(1100, 2200),
          b: rng.range(480, 950),
          rot: rng.range(0, TAU),
          phase0: rng.range(0, TAU),
          speed: dir * rng.range(0.035, 0.065),
          r: rng.range(14, 22),
          color: rng.pick(['#8ff0ff', '#a8d8ff', '#b4fff0']),
        };
      }

      // Cinturão de asteroides
      if ((isHome || rng.chance(0.42)) && orbit < 3200) {
        const n = rng.int(40, 64);
        for (let i = 0; i < n; i++) {
          const a = rng.range(0, TAU), rr = orbit + rng.range(-170, 170);
          sec.asteroids.push(this.makeAsteroid(rng, star.x + Math.cos(a) * rr, star.y + Math.sin(a) * rr, rng.range(16, 46), dHome));
        }
        orbit += 200;
      }
      reach = orbit;
    } else if (rng.chance(0.4)) {
      // Campo de asteroides livre
      const fx = cx + rng.range(-1500, 1500), fy = cy + rng.range(-1500, 1500);
      const n = rng.int(26, 46);
      for (let i = 0; i < n; i++) {
        const a = rng.range(0, TAU), rr = Math.sqrt(rng.next()) * 1100;
        sec.asteroids.push(this.makeAsteroid(rng, fx + Math.cos(a) * rr, fy + Math.sin(a) * rr, rng.range(14, 54), dHome));
      }
      sec.field = { x: fx, y: fy };
    }

    // Pontos livres fora do sistema
    const freeSpot = (minR = 0) => {
      for (let tries = 0; tries < 12; tries++) {
        const x = cx + rng.range(-3000, 3000), y = cy + rng.range(-3000, 3000);
        if (!sec.star || dist(x, y, sec.star.x, sec.star.y) > Math.max(reach, minR) + 250) return [x, y];
      }
      const a = rng.range(0, TAU);
      return sec.star ? [sec.star.x + Math.cos(a) * (reach + 300), sec.star.y + Math.sin(a) * (reach + 300)] : [cx, cy];
    };

    // Destroços
    if (!isHome && rng.chance(0.24)) {
      const [x, y] = freeSpot();
      sec.anomalies.push({
        kind: 'wreck', id: id('w'), x, y, r: 46, rot: rng.range(0, TAU),
        name: `${rng.pick(WRECK_KINDS)} ${genName(rng)}`, lore: rng.int(0, LORE.length - 1),
        loot: { credits: rng.int(60, 260), fuel: rng.int(10, 40), ore: rng.pick(Object.keys(ORES)), oreN: rng.int(1, 5) },
      });
    }
    // Buraco de minhoca
    if (dHome > 1.5 && rng.chance(0.075)) {
      const [x, y] = freeSpot();
      const wr = makeRng(hash32(this.seed, sx, sy, 99));
      let dx = 0, dy = 0;
      while (Math.hypot(dx, dy) < 6) { dx = wr.int(-13, 13); dy = wr.int(-13, 13); }
      sec.anomalies.push({ kind: 'wormhole', id: id('h'), x, y, r: 90, dest: { sx: sx + dx, sy: sy + dy } });
    }
    // Monólito do Farol
    if (fragIdx >= 0) {
      let x, y;
      if (sec.star) {
        const a = rng.range(0, TAU), rr = Math.max(reach + 350, 1600);
        x = sec.star.x + Math.cos(a) * rr; y = sec.star.y + Math.sin(a) * rr;
      } else {
        x = cx + rng.range(-800, 800); y = cy + rng.range(-800, 800);
      }
      sec.anomalies.push({ kind: 'monolith', id: `m:${fragIdx}`, frag: fragIdx, x, y, r: 60 });
      const guards = 1 + fragIdx;
      for (let i = 0; i < guards; i++) sec.drones.push(this.makeDrone(rng, x, y, 260, fragIdx));
    }

    // Enxames de drones sentinela
    if (!isHome && dHome >= 1.5 && rng.chance(0.14 + Math.min(0.2, dHome * 0.015))) {
      const anchor = sec.anomalies.find(a => a.kind === 'wreck') || sec.field || (() => { const [x, y] = freeSpot(); return { x, y }; })();
      const n = rng.int(2, 3 + Math.min(3, Math.floor(dHome / 4)));
      for (let i = 0; i < n; i++) sec.drones.push(this.makeDrone(rng, anchor.x, anchor.y, 400, dHome / 4));
    }

    // Tráfego civil: cargueiros e afins em rotas entre postos e planetas
    sec.traffic = [];
    const nShips = isFarol ? 0 : sec.stations.length ? rng.int(3, 5) : sec.star ? rng.int(1, 3) : (rng.chance(0.35) ? 1 : 0);
    for (let i = 0; i < nShips; i++) {
      const role = rng.weighted([
        ['cargueiro', 5], ['mineradora', 3], ['batedor', 1.6], ['patrulha', sec.stations.length ? 1.6 : 0.4]]);
      const [x, y] = freeSpot(400);
      sec.traffic.push({
        id: id('t', `:${i}`), kind: 'ship', role, x, y, vx: 0, vy: 0, a: rng.range(0, TAU),
        r: 24, name: genName(rng), speed: rng.range(80, 150),
        dwell: 0, goal: null, seed: rng.int(0, 1e9),
      });
    }

    // Sucateiros ancorados em campos de destroços
    const wrecks = sec.anomalies.filter(a => a.kind === 'wreck');
    if (!isFarol && wrecks.length && rng.chance(0.55)) {
      const w = rng.pick(wrecks);
      sec.traffic.push({
        id: id('t', ':salv'), kind: 'ship', role: 'sucateiro', wreck: w,
        x: w.x + rng.range(-280, 280), y: w.y + rng.range(-280, 280),
        vx: 0, vy: 0, a: rng.range(0, TAU), r: 24, name: genName(rng),
        speed: rng.range(60, 95), dwell: 0, goal: null, seed: rng.int(0, 1e9),
      });
    }

    // Piratas à espreita em sistemas mais fundos
    if (!isFarol && dHome >= 1.5 && rng.chance(0.12 + Math.min(0.25, dHome * 0.02))) {
      const [x, y] = freeSpot(500);
      sec.traffic.push({
        id: id('t', ':pir'), kind: 'ship', role: 'pirata', x, y,
        vx: 0, vy: 0, a: rng.range(0, TAU), r: 24, name: genName(rng),
        speed: rng.range(150, 190), dwell: 0, goal: null, flee: false,
        hide: sec.field || wrecks[0] || null, seed: rng.int(0, 1e9),
      });
    }

    return sec;
  }

  makeAsteroid(rng, x, y, r, dHome) {
    const ore = rng.weighted([['ferro', 50], ['gelo', 30], ['titanio', 14 + dHome], ['platina', 4 + dHome * 1.2], ['vazio', dHome < 2 ? 0 : 1 + dHome * 0.6]]);
    const shape = new Float32Array(11);
    for (let i = 0; i < shape.length; i++) shape[i] = rng.range(0.72, 1.12);
    return {
      kind: 'asteroid', x, y, vx: rng.range(-4, 4), vy: rng.range(-4, 4), r, ore,
      hp: r * 1.3, maxHp: r * 1.3, rot: rng.range(0, TAU), rotV: rng.range(-0.4, 0.4), shape, flash: 0,
    };
  }

  makeDrone(rng, ax, ay, spread, tier) {
    const a = rng.range(0, TAU), rr = rng.range(60, spread);
    const hp = 34 + tier * 8;
    return {
      kind: 'drone', x: ax + Math.cos(a) * rr, y: ay + Math.sin(a) * rr, vx: 0, vy: 0, a: rng.range(0, TAU),
      ax, ay, hp, maxHp: hp, fireCd: rng.range(1, 2.5), state: 'idle', phase: rng.range(0, TAU), flash: 0,
      speed: 230 + tier * 25, dmg: 7 + tier * 1.5,
    };
  }

  // Descrição curta para rumores da cantina.
  notable(sx, sy) {
    const s = this.peekSector(sx, sy);
    const out = [];
    if (s.star?.type.blackhole) out.push('um buraco negro');
    if (s.star?.type.pulsar) out.push('um pulsar que gira como um farol de navegação');
    if (s.anomalies.some(a => a.kind === 'wormhole')) out.push('um buraco de minhoca');
    if (s.anomalies.some(a => a.kind === 'wreck')) out.push('destroços de uma nave antiga');
    if (s.planets.some(p => p.typeKey === 'exuberante')) out.push('um mundo verde, cheio de vida');
    if (s.planets.some(p => p.typeKey === 'cristalino')) out.push('um planeta de cristal');
    if (s.asteroids.some(a => a.ore === 'vazio')) out.push('asteroides com Cristal do Vazio');
    if (s.stations.length) out.push(`o ${s.stations[0].name}`);
    if (s.drones.length && !s.anomalies.some(a => a.kind === 'monolith')) out.push('um ninho de drones sentinela');
    return out;
  }
}

// ---- Tráfego civil ----
const SHIP_ROLES = {
  cargueiro: {
    label: 'Cargueiro', color: '#ffb547',
    lines: [
      'Um casco lento e confiável da frota mercante. Manifesto declarado em dia, seguro pago até a próxima maré.',
      'Contêineres lacrados e uma tripulação cansada. O capitão responde ao chamado só para confirmar a rota.',
      'Faz a linha posto-planeta há anos. O casco tem remendos de micrometeoritos mais antigos que a tripulação.',
    ],
  },
  mineradora: {
    label: 'Mineradora', color: '#ff8a5c',
    lines: [
      'Perfuratrizes ainda quentes e tanques de minério brutos. Voltando do cinturão com o porão pela metade.',
      'Uma escavadeira com asas. O operário no rádio jura que achou um filão de titânio na última passada.',
    ],
  },
  batedor: {
    label: 'Batedor', color: '#6fe3ff',
    lines: [
      'Sensores girando, antena estendida. Mapeia correntes de poeira e vende as rotas para quem paga.',
      'Nave leve de exploração em serviço da Guilda. O transponder informa: missão de reconhecimento.',
    ],
  },
  patrulha: {
    label: 'Patrulha', color: '#ff5d4f',
    lines: [
      'Vigilância do corredor de atracação. Armas frias, olhos quentes — drones não são o único perigo aqui fora.',
      'Ronda de rotina da milícia do posto. Passa devagar, registra tudo, não conversa.',
    ],
  },
  pirata: {
    label: 'Pirata', color: '#ff9a3c',
    lines: [
      'Transponder falsificado, casco sem bandeira. Estava de olho nas suas linhas de carga — e já está fugindo.',
      'Nave de abordagem rápida conhecida nos bares errados. O registro é falso; a fome por saque, não.',
    ],
  },
  sucateiro: {
    label: 'Sucateiro', color: '#c9b458',
    lines: [
      'Reboque industrial trabalhando sob licença de salvagem. Corta casco morto e vende por peso no posto.',
      'Guindaste estendido, holofotes no destroço. Ignora os drones de guarda — já trabalhou com eles antes.',
    ],
  },
};

function describeShip(t) {
  const rng = makeRng(hash32(t.seed, 777));
  const r = SHIP_ROLES[t.role];
  const manifest = t.role === 'pirata'
    ? rng.weighted([['Carga saqueada', 3], ['Transponder falsificado', 2], ['Reféns em criostase', 1]])
    : rng.weighted([
      ['Minério bruto', 3], ['Mantimentos', 3], ['Peças de reposição', 2],
      ['Criostasos de passageiros', 1], ['Correio da Guilda', 1.5], ['Sigiloso', 0.7],
    ]);
  return {
    value: rng.int(40, 90),
    text: rng.pick(r.lines),
    facts: [
      ['Classe', r.label],
      ['Registro', t.name],
      ['Manifesto', manifest],
      ['Tripulação', `${rng.int(2, 14)} almas`],
    ],
  };
}

// ---- Descrições científicas ----
const CIV_LABEL = ['', 'colônia com espaçoporto', 'elevador espacial', 'elevador espacial e catapulta eletromagnética'];

function describePlanet(p) {
  const rng = makeRng(hash32(p.seed, 31337));
  const t = p.type;
  const life = rng.weighted(t.life);
  const km = Math.round(p.r * (p.typeKey === 'gasoso' ? 420 : 75) + rng.range(-300, 300));
  const g = rng.range(t.g[0], t.g[1]);
  const temp = Math.round(rng.range(t.temp[0], t.temp[1]));
  const pressure = rng.range(t.pressure[0], t.pressure[1]);
  const atm = rng.pick(t.atm);
  const value = Math.round((t.value + LIFE[life].bonus) * rng.range(0.9, 1.15));

  const parts = [rng.pick(TYPE_OPENINGS[p.typeKey]), rng.pick(PLANET_FEATURES)];
  if (life !== 'none') parts.push(rng.pick(LIFE_TEXT[life]));
  if (p.rings) parts.push('Um sistema de anéis de gelo e poeira circunda o equador.');
  if (p.civ >= 3) parts.push('Uma civilização avançada mantém aqui um elevador espacial e uma catapulta eletromagnética que lança naves direto para a órbita.');
  else if (p.civ === 2) parts.push('Um elevador espacial liga a superfície a um terminal em órbita: subir e descer custa quase nada.');
  else if (p.civ === 1) parts.push('Luzes de uma colônia pontilham o lado noturno.');

  return {
    life,
    value,
    g, temp, pressure, atm,
    text: parts.join(' '),
    facts: [
      ['Classe', t.label],
      ['Raio', `${fmtInt(km)} km`],
      ['Gravidade', `${fmtNum(g, 2)} g`],
      ['Temperatura média', `${temp} °C`],
      ['Atmosfera', atm],
      ['Pressão', p.typeKey === 'gasoso' ? 'Sem superfície' : `${fmtNum(pressure, 2)} atm`],
      ['Vida', LIFE[life].label],
      ...(p.civ ? [['Civilização', `${p.civName} · ${CIV_LABEL[p.civ]}`]] : []),
      ['Órbita', `${fmtNum(p.orbitR / SECTOR * 4.2, 2)} UA`],
    ],
  };
}

function describeStar(s) {
  const t = s.type;
  const value = Math.round(t.value * (0.9 + (s.seed % 100) / 400));
  if (t.blackhole) {
    return {
      value,
      text: 'Nenhuma luz escapa daqui. O disco de acreção brilha a milhões de graus enquanto a matéria espirala para dentro. Instrumentos indicam que o espaço-tempo próximo ao horizonte está dobrado sobre si mesmo.',
      facts: [['Classe', t.label], ['Massa', `${fmtNum(s.mass * 1.4, 1)} M☉`], ['Horizonte de eventos', `${fmtInt(s.mass * 4.1)} km`], ['Disco de acreção', 'Ativo']],
    };
  }
  const lum = Math.pow(s.mass, 3.5);
  const texts = {
    M: 'Uma estrela pequena e fria, que vai queimar por trilhões de anos. Erupções ocasionais varrem os planetas próximos.',
    K: 'Estável e generosa: estrelas laranjas são das melhores candidatas para abrigar mundos habitáveis.',
    G: 'Uma estrela parecida com o velho Sol dos registros históricos. Luz amarela, temperamento calmo.',
    F: 'Mais quente e brilhante que o Sol, com uma zona habitável larga e distante.',
    A: 'Uma estrela branca e jovem que gira depressa e achata o próprio equador.',
    B: 'Uma gigante azul de vida curta e intensa. Sua radiação ultravioleta esteriliza tudo por perto.',
    RG: 'Uma estrela no fim da vida, inchada a centenas de vezes o tamanho original. Já engoliu seus planetas internos.',
    DA: 'O núcleo exposto de uma estrela morta: do tamanho de um planeta, com a massa de um sol.',
    NS: 'Uma cidade de matéria compactada em vinte quilômetros. Gira centenas de vezes por segundo e varre o espaço com feixes de rádio.',
  };
  return {
    value,
    text: texts[t.cls],
    facts: [
      ['Classe espectral', `${t.cls === 'RG' ? 'K/M III' : t.cls === 'NS' ? 'Pulsar' : t.cls + ' V'} · ${t.label}`],
      ['Temperatura', `${fmtInt(s.temp)} K`],
      ['Massa', `${fmtNum(s.mass, 2)} M☉`],
      ['Raio', s.solR < 0.001 ? `${fmtInt(s.solR * 696000)} km` : `${fmtNum(s.solR, 2)} R☉`],
      ['Luminosidade', `${fmtNum(lum, lum < 1 ? 3 : 1)} L☉`],
      ['Catálogo', s.catalog],
    ],
  };
}
