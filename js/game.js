'use strict';
// Estado, simulação e renderização do mundo.

const SAVE_KEY = 'deriva-estelar-v1';

const G = {
  mode: 'title',          // 'title' | 'play' | 'dead'
  modal: null,            // nome do painel aberto (pausa o jogo)
  S: null,                // estado salvo
  world: null,
  stats: null,
  cam: { x: 0, y: 0, zoom: 0.75, targetZoom: 0.75, shake: 0 },
  particles: [], bolts: [], pickups: [],
  keys: new Set(),
  input: { thrust: false, left: false, right: false, brake: false, boost: false, laser: false, scan: false, down: false, stickAngle: null, stickMag: 0 },
  scan: { target: null, progress: 0 },
  laser: { on: false, x1: 0, y1: 0, x2: 0, y2: 0, hit: false },
  nearStation: null,
  nearPlanet: null,
  surface: null,          // estado do pouso enquanto a nave está num planeta
  deck: null,             // estado a bordo do convés de uma estação
  transit: null,          // sequência cinematográfica de entrar/sair de um mundo
  csx: 0, csy: 0,
  flash: 0, shieldFx: 0, saveTimer: 0, warpFx: 0, deadTimer: 0, warpCd: 0,
  veil: 0, veilRgb: '220,238,255', // cortina que cobre a troca espaço ↔ superfície
  thrusting: false, boosting: false,
  dpr: 1, W: 0, H: 0,
  canRescue: false,
  objective: null, objectiveIdx: -1,
  hints: new Set(),
  titleSeed: 0,
};


// ---- Salvamento ----
function upgradeSave(s) {
  if (!s) return null;
  s.up ||= {};
  for (const k of ['motor', 'tanque', 'casco', 'escudo', 'laser', 'scanner', 'porao', 'radiador', 'traje']) {
    if (!s.up[k]) s.up[k] = 1;
  }
  const st = shipStats(s.up);
  s.ship ||= { x: 0, y: 0, vx: 0, vy: 0, a: -Math.PI / 2, hull: st.hullMax, fuel: st.fuelMax, energy: 100, heat: 0 };
  if (typeof s.ship.shield !== 'number') s.ship.shield = st.shieldMax;
  if (typeof s.ship.shieldCd !== 'number') s.ship.shieldCd = 0;
  s.rep = typeof s.rep === 'number' ? s.rep : 0;
  s.missions = Array.isArray(s.missions) ? s.missions : [];
  s.doneMissions = s.doneMissions && typeof s.doneMissions === 'object' ? s.doneMissions : {};
  if (s.trackedMission === undefined) s.trackedMission = null;
  s.stats ||= { dist: 0, scans: 0, mined: 0, drones: 0, life: 0 };
  s.stats.missions ||= 0;
  s.stats.samples ||= 0;
  s.stats.landings ||= 0;
  return s;
}

function newSave(seed) {
  return upgradeSave({
    v: 1, seed, time: 0,
    ship: { x: 0, y: 0, vx: 0, vy: 0, a: -Math.PI / 2, hull: 100, shield: 50, shieldCd: 0, fuel: 100, energy: 100, heat: 0 },
    credits: 180, data: 0, rep: 0, cargo: {},
    up: { motor: 1, tanque: 1, casco: 1, escudo: 1, laser: 1, scanner: 1, porao: 1, radiador: 1, traje: 1 },
    scanned: {}, log: [], frags: [false, false, false, false, false],
    missions: [], doneMissions: {}, trackedMission: null,
    visited: {}, lastStation: { sx: 0, sy: 0 }, ended: false,
    stats: { dist: 0, scans: 0, mined: 0, drones: 0, life: 0, missions: 0, samples: 0, landings: 0 },
  });
}

function readSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s && s.v === 1 ? upgradeSave(s) : null;
  } catch { return null; }
}

function writeSave(quiet = true) {
  if (!G.S || G.mode !== 'play') return false;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(G.S));
    if (typeof Cloud !== 'undefined') Cloud.pushSave(G.S);
    if (!quiet) UI.toast(Cloud.on ? 'Progresso salvo (neste aparelho e no servidor).' : 'Progresso salvo neste navegador.', 'ok');
    return true;
  } catch {
    if (!quiet) UI.toast('Não foi possível salvar: o navegador bloqueou o armazenamento.', 'bad');
    return false;
  }
}

function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* armazenamento indisponível */ }
}

// ---- Ciclo de partida ----
function startGame(save, isNew) {
  Surface.leave();
  Deck.leave();
  G.transit = null;
  G.veil = 0;
  G.shieldFx = 0;
  G.S = upgradeSave(save);
  G.world = new World(save.seed);
  G.stats = shipStats(save.up);
  G.particles.length = G.bolts.length = G.pickups.length = 0;
  G.scan.target = null;
  G.scan.progress = 0;
  G.objectiveIdx = -1;
  Tex.clear();

  if (isNew) {
    const home = G.world.getSector(0, 0).stations[0];
    const [hx, hy] = G.world.planetPos(home, 0);
    save.ship.x = hx + 150;
    save.ship.y = hy + 40;
  }
  G.world.update(save.ship.x, save.ship.y);
  G.cam.x = save.ship.x;
  G.cam.y = save.ship.y;
  G.cam.targetZoom = 0.75;
  G.mode = 'play';
  G.modal = null;
  G.saveTimer = 0;
  [G.csx, G.csy] = G.world.sectorOf(save.ship.x, save.ship.y);
  markVisited();
  refreshObjective();
  UI.enterGame();
  Space3D.start();
  Story.reset();
  Story.sync(isNew ? 'new_game' : 'sync');
  if (isNew) {
    UI.dialog({
      kicker: 'Expedição Colibri',
      title: 'Diário de bordo, dia 1',
      body: STORY_INTRO.map(p => `<p>${p}</p>`).join('') + UI.controlsHtml(),
      buttons: [{ label: 'Partir', primary: true }],
      onClose: () => UI.toast('Dica: aproxime-se de um planeta e segure E para escaneá-lo.', 'info'),
    });
    writeSave();
  }
}

// Próximo monólito ainda não decifrado, depois o Farol, depois nada.
function refreshObjective() {
  const S = G.S;
  const idx = S.frags.indexOf(false);
  const objIdx = idx === -1 ? (S.ended ? -2 : FRAGMENT_COUNT) : idx;
  if (objIdx !== G.objectiveIdx) {
    G.objectiveIdx = objIdx;
    G.objective = objIdx === -2 ? null : G.world.objectivePos(objIdx);
  }
}

function onSectorUnload(s) {
  for (const p of s.planets) Tex.drop(p.id);
  if (s.nebula) Tex.drop(`neb:${s.key}`);
}

function markVisited() {
  for (const s of G.world.active(G.csx, G.csy)) {
    if (G.S.visited[s.key]) continue;
    G.S.visited[s.key] = {
      n: s.name || null,
      c: s.star ? (s.star.type.blackhole ? '#ff9650' : s.star.type.color) : null,
      st: s.stations.length > 0,
      bh: !!s.star?.type.blackhole,
      w: s.anomalies.some(a => a.kind === 'wormhole'),
      m: s.anomalies.some(a => a.kind === 'monolith'),
    };
  }
}

const cargoCount = () => Object.values(G.S.cargo).reduce((a, b) => a + b, 0);

// ---- Partículas ----
// z é a altura acima do plano de voo (só visual).
function spark(x, y, vx, vy, life, size, color) {
  if (G.particles.length > 1400) G.particles.shift();
  const vz = (Math.random() - 0.5) * Math.hypot(vx, vy) * 0.5;
  G.particles.push({ x, y, z: 0, vx, vy, vz, life, max: life, size, color });
}

function burst(x, y, color, n, speed, life = 0.8, size = 3) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, s = speed * (0.3 + Math.random());
    spark(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.5 + Math.random()), size * (0.5 + Math.random()), color);
  }
}

// ---- Dano, escudo defletor e eventos ----
function hurt(amount, cause) {
  if (G.mode !== 'play' || amount <= 0) return;
  const sh = G.S.ship;
  sh.shieldCd = 3.2;
  if (sh.shield > 0) {
    const abs = Math.min(sh.shield, amount);
    sh.shield -= abs;
    amount -= abs;
    G.shieldFx = 0.5;
    G.cam.shake = Math.min(16, G.cam.shake + abs * 0.35);
    if (abs > 1.5) Sfx.shieldHit();
  }
  if (amount <= 0) return;
  sh.hull -= amount;
  G.flash = 0.25;
  G.cam.shake = Math.min(24, G.cam.shake + amount * 0.8);
  if (amount > 2) Sfx.hit();
  if (sh.hull <= 0) die(cause);
}

function die(cause) {
  const sh = G.S.ship;
  sh.hull = 0;
  G.mode = 'dead';
  G.deadTimer = 2.2;
  G.cam.shake = 30;
  burst(sh.x, sh.y, '255,181,71', 90, 320, 1.6, 4);
  burst(sh.x, sh.y, '111,227,255', 40, 200, 1.2, 3);
  Sfx.explosion(true);
  Sfx.setEngine(0);
  Sfx.setLaser(false);
  Sfx.setScan(false, 0);
  G.deathCause = cause;
}

function warpTo(sx, sy, kind) {
  const sh = G.S.ship;
  const sec = G.world.peekSector(sx, sy);
  let x = sx * SECTOR, y = sy * SECTOR;
  if (sec.star) {
    const a = Math.random() * TAU;
    x = sec.star.x + Math.cos(a) * 3300;
    y = sec.star.y + Math.sin(a) * 3300;
  }
  burst(sh.x, sh.y, '180,140,255', 60, 400, 1, 3);
  sh.x = x; sh.y = y;
  sh.vx *= 0.2; sh.vy *= 0.2;
  G.cam.x = x; G.cam.y = y;
  G.warpFx = 1.2;
  G.warpCd = 3;
  G.pickups.length = 0;
  G.bolts.length = 0;
  Sfx.warp();
  burst(x, y, '111,227,255', 60, 400, 1, 3);
  const d = Math.hypot(sx, sy);
  UI.toast(kind === 'bh'
    ? `Você atravessou o horizonte de eventos e foi expelido a ${fmtNum(d, 1)} UA da Estação Colibri. O casco sofreu.`
    : `Salto pelo buraco de minhoca concluído. Setor ${sx} · ${sy}.`, kind === 'bh' ? 'bad' : 'info');
}

function rescue() {
  const S = G.S;
  const ls = S.lastStation || { sx: 0, sy: 0 };
  const sec = G.world.peekSector(ls.sx, ls.sy);
  const st = sec.stations[0] || G.world.peekSector(0, 0).stations[0];
  const [x, y] = G.world.planetPos(st, S.time);
  const fee = Math.floor(S.credits / 2);
  S.credits -= fee;
  S.ship.x = x + st.r + 90;
  S.ship.y = y;
  S.ship.vx = S.ship.vy = 0;
  S.ship.fuel = G.stats.fuelMax * 0.3;
  G.cam.x = S.ship.x; G.cam.y = S.ship.y;
  G.warpFx = 0.8;
  Sfx.dock();
  if (Space3D.ready && Space3D.s) {
    const [sx, sy] = G.world.sectorOf(st.star.x, st.star.y);
    if (!Space3D.sec || Space3D.sec.sx !== sx || Space3D.sec.sy !== sy) Space3D.enterSystem(sx, sy);
    Space3D.placeNear(st);
  }
  UI.toast(`O reboque da Guilda trouxe você até ${st.name}. Taxa: ${fmtInt(fee)} créditos.`, 'info');
}

function dock(st) {
  const sh = G.S.ship;
  sh.vx = sh.vy = 0;
  G.S.lastStation = { sx: Math.floor(st.star.x / SECTOR + 0.5), sy: Math.floor(st.star.y / SECTOR + 0.5) };
  writeSave();
  const dx = st.x - sh.x, dy = st.y - sh.y, d = Math.hypot(dx, dy) || 1;
  G.veil = 0;
  G.veilRgb = '4,8,18';
  G.transit = {
    kind: 'dock', p: st, t: 0,
    x0: sh.x, y0: sh.y, a0: sh.a,
    x1: st.x - (dx / d) * (st.r + 52), y1: st.y - (dy / d) * (st.r + 52),
    dir: Math.atan2(dy, dx), z0: G.cam.zoom,
  };
  Sfx.warp();
  Sfx.setEngine(1, true);
}

const canLand = p => p.typeKey !== 'gasoso';

const TRANSIT_IN = 2.8;    // aproximação em arco até o lado iluminado
const TRANSIT_OUT = 1.7;   // afastamento de volta à vista orbital
const TRANSIT_DOCK = 2.4;  // aproximação final até a doca do posto

function land(p) {
  const sh = G.S.ship;
  sh.vx = sh.vy = 0;
  G.S.stats.landings = (G.S.stats.landings || 0) + 1;
  G.scan.progress = 0;
  G.scanning = false;
  Sfx.setScan(false, 0);
  writeSave();
  // A aproximação contorna o planeta até o lado iluminado (a até ~50° do ponto sob o Sol)
  const aSun = Math.atan2(p.star.y - p.y, p.star.x - p.x);
  const aShip = Math.atan2(sh.y - p.y, sh.x - p.x);
  const aArr = aSun + clamp(angleDiff(aSun, aShip), -0.85, 0.85);
  const x1 = p.x + Math.cos(aArr) * p.r * 2.1, y1 = p.y + Math.sin(aArr) * p.r * 2.1;
  const dir = Math.atan2(p.y - y1, p.x - x1);
  G.veil = 0;
  G.transit = {
    kind: 'in', p, t: 0,
    x0: sh.x, y0: sh.y, a0: sh.a, x1, y1,
    dir, z0: G.cam.zoom,
    cam: { D: 170, pitch: 0.36, yaw: dir, k: 0 },
  };
  Sfx.setEngine(0.8, false);
}

// Dados da chegada ao globo: de onde a nave vem, para onde vai e como o planeta está girado agora.
function arrivalFor(p) {
  const T = THREE, sh = G.S.ship;
  let dx = sh.x - p.x, dy = sh.y - p.y;
  const l = Math.hypot(dx, dy) || 1;
  dx /= l; dy /= l;
  const lat = ((p.seed % 17) - 8) * 0.02;
  const dirPF = new T.Vector3(dx, lat, dy).normalize();
  const tanPF = new T.Vector3(Math.cos(sh.a), 0, Math.sin(sh.a));
  if (Math.abs(tanPF.dot(dirPF)) > 0.95) tanPF.set(-dy, 0, dx);
  const sunPF = new T.Vector3(p.star.x - p.x, 0, p.star.y - p.y).normalize();
  let globeQ = new T.Quaternion();
  for (const it of R3.groups.values()) {
    const pl = it.planets && it.planets.find(q => q.p === p);
    if (pl) { pl.body.updateWorldMatrix(true, false); pl.body.getWorldQuaternion(globeQ); break; }
  }
  return { dirPF, tanPF, sunPF, globeQ };
}

// Mergulho controlado até o planeta ('in') e retorno à órbita ('out').
function updateTransit(dt) {
  const tr = G.transit, sh = G.S.ship;
  tr.t += dt;
  const u = Math.min(1, tr.t / (tr.kind === 'in' ? TRANSIT_IN : tr.kind === 'dock' ? TRANSIT_DOCK : TRANSIT_OUT));
  const e = smooth(u);
  G.warpFx = Math.max(0, G.warpFx - dt);
  G.flash = Math.max(0, G.flash - dt);
  updateParticles(dt);
  const kCam = 1 - Math.exp(-dt * 5);
  if (tr.kind === 'in') {
    const p = tr.p;
    // arco ao redor do planeta (nunca atravessa o corpo)
    const a0 = Math.atan2(tr.y0 - p.y, tr.x0 - p.x), a1 = Math.atan2(tr.y1 - p.y, tr.x1 - p.x);
    const r0 = Math.hypot(tr.x0 - p.x, tr.y0 - p.y), r1 = Math.hypot(tr.x1 - p.x, tr.y1 - p.y);
    const ang = a0 + angleDiff(a0, a1) * e, rad = lerp(r0, r1, e);
    sh.x = p.x + Math.cos(ang) * rad;
    sh.y = p.y + Math.sin(ang) * rad;
    tr.dir = Math.atan2(p.y - sh.y, p.x - sh.x);
    sh.a += angleDiff(sh.a, tr.dir) * (1 - Math.exp(-dt * 4));
    G.thrusting = u < 0.55;
    G.boosting = u < 0.35;
    G.cam.x = lerp(G.cam.x, sh.x + Math.cos(tr.dir) * 40, kCam);
    G.cam.y = lerp(G.cam.y, sh.y + Math.sin(tr.dir) * 40, kCam);
    // a câmera desce para trás da nave, olhando o planeta crescer à frente
    tr.cam.k = smooth(clamp((u - 0.35) / 0.55, 0, 1));
    tr.cam.yaw = sh.a;
    G.cam.shake = 0;
    Sfx.setEngine(0.7, false);
    if (u >= 1 && !tr.done) {
      tr.done = true;
      const arr = arrivalFor(p);
      Fade.request(() => {
        G.transit = null;
        G.thrusting = G.boosting = false;
        G.cam.zoom = tr.z0;
        sh.vx = sh.vy = 0;
        Surface.enter(p, arr);
      });
    }
  } else if (tr.kind === 'dock') {
    const st = tr.p;
    sh.x = lerp(tr.x0, tr.x1, e);
    sh.y = lerp(tr.y0, tr.y1, e);
    sh.a += angleDiff(sh.a, tr.dir) * (1 - Math.exp(-dt * 3.5));
    G.thrusting = u < 0.45;
    G.cam.x = lerp(G.cam.x, sh.x + Math.cos(tr.dir) * 24, kCam);
    G.cam.y = lerp(G.cam.y, sh.y + Math.sin(tr.dir) * 24, kCam);
    G.cam.zoom = lerp(tr.z0, 1.8, e);
    // jatos de aproximação da doca
    if (u > 0.55 && Math.random() < 0.45) {
      const bx = sh.x - Math.cos(sh.a) * 10 + (Math.random() - 0.5) * 16;
      const by = sh.y - Math.sin(sh.a) * 10 + (Math.random() - 0.5) * 16;
      spark(bx, by, (Math.random() - 0.5) * 90, (Math.random() - 0.5) * 90, 0.3, 2, '160,210,255');
    }
    G.veil = smooth(clamp((u - 0.66) / 0.34, 0, 1));
    Sfx.setEngine(lerp(0.7, 0.15, u), false);
    if (u >= 1) {
      G.transit = null;
      G.thrusting = G.boosting = false;
      G.cam.zoom = tr.z0;
      sh.vx = sh.vy = 0;
      Deck.enter(st);
    }
  } else {
    sh.x += sh.vx * dt;
    sh.y += sh.vy * dt;
    sh.vx *= Math.exp(-0.3 * dt);
    sh.vy *= Math.exp(-0.3 * dt);
    G.thrusting = u < 0.35;
    G.cam.x = lerp(G.cam.x, sh.x, kCam);
    G.cam.y = lerp(G.cam.y, sh.y, kCam);
    G.cam.zoom = lerp(tr.z0, G.cam.targetZoom, e);
    if (tr.cam) { tr.cam.k = 1 - e; tr.cam.yaw = sh.a; }
    G.veil = Math.max(0, G.veil - dt * 1.15);
    Sfx.setEngine(lerp(0.9, 0, u), false);
    if (u >= 1) {
      G.transit = null;
      G.thrusting = false;
      Sfx.setEngine(0);
    }
  }
}

function undock(st) {
  const sh = G.S.ship;
  const a = Math.atan2(sh.y - st.y, sh.x - st.x);
  sh.x = st.x + Math.cos(a) * (st.r + 100);
  sh.y = st.y + Math.sin(a) * (st.r + 100);
  sh.a = a;
  sh.vx = Math.cos(a) * 40;
  sh.vy = Math.sin(a) * 40;
}

// ---- Escaneamento ----
function scanValue(t) {
  if (t.kind === 'planet') return describePlanet(t).value;
  if (t.kind === 'star') return describeStar(t).value;
  if (t.kind === 'ship') return 60;
  return 0;
}

function completeScan(t) {
  const S = G.S;
  S.scanned[t.id] = true;
  S.stats.scans++;
  const sector = G.world.sectorOf(t.x, t.y);
  const dataMult = 1 + guildRank(S.rep || 0).dataBonus;
  let entry;

  if (t.kind === 'planet') {
    const d = describePlanet(t);
    const val = Math.round(d.value * dataMult);
    S.data += val;
    if (d.life !== 'none') S.stats.life++;
    entry = {
      id: t.id, kind: 'planet', name: t.name, sub: `${t.type.label} · Sistema ${t.star.name}`,
      color: t.type.palette[Math.floor(t.type.palette.length * 0.6)][1], facts: d.facts, text: d.text, value: val,
      life: d.life, sector,
    };
    Sfx.discovery();
  } else if (t.kind === 'star') {
    const d = describeStar(t);
    const val = Math.round(d.value * dataMult);
    S.data += val;
    entry = {
      id: t.id, kind: 'star', name: t.type.blackhole ? `${t.name} (buraco negro)` : t.name, sub: t.type.label,
      color: t.type.blackhole ? '#ff9650' : t.type.color, facts: d.facts, text: d.text, value: val, sector,
    };
    Sfx.discovery();
  } else if (t.kind === 'wormhole') {
    const dx = t.dest.sx - sector[0], dy = t.dest.sy - sector[1];
    entry = {
      id: t.id, kind: 'anomaly', name: 'Buraco de minhoca', sub: `Setor ${sector[0]} · ${sector[1]}`, color: '#b48cff', value: 250, sector,
      text: `Uma ponte de Einstein-Rosen estável. Os cálculos indicam que a saída fica a ${fmtNum(Math.hypot(dx, dy), 1)} UA daqui, na direção ${compassWord(dx, dy)}, no setor ${t.dest.sx} · ${t.dest.sy}. Atravesse o centro para saltar.`,
      facts: [['Tipo', 'Ponte de Einstein-Rosen'], ['Destino', `Setor ${t.dest.sx} · ${t.dest.sy}`], ['Estabilidade', 'Alta']],
    };
    S.data += 250;
    Sfx.discovery();
  } else if (t.kind === 'wreck') {
    const L = LORE[t.lore];
    const loot = t.loot;
    S.credits += loot.credits;
    S.ship.fuel = Math.min(G.stats.fuelMax, S.ship.fuel + loot.fuel);
    const space = G.stats.cargoMax - cargoCount();
    const got = Math.min(space, loot.oreN);
    if (got > 0) S.cargo[loot.ore] = (S.cargo[loot.ore] || 0) + got;
    entry = {
      id: t.id, kind: 'lore', name: L.title, sub: `Encontrado em: ${t.name}`, color: '#9aa3b5', sector, value: 0, text: L.text,
      facts: [['Créditos recuperados', fmtInt(loot.credits)], ['Combustível', `+${loot.fuel}`], ['Carga', got > 0 ? `${got} × ${ORES[loot.ore].label}` : 'Porão cheio']],
    };
    Sfx.buy();
  } else if (t.kind === 'ship') {
    const d = describeShip(t);
    S.data += d.value;
    const rl = SHIP_ROLES[t.role];
    entry = {
      id: t.id, kind: 'anomaly', name: `${rl.label} ${t.name}`, sub: 'Tráfego civil · Em rota',
      color: rl.color, facts: d.facts, text: d.text, value: d.value, sector,
    };
    Sfx.discovery();
  } else if (t.kind === 'monolith') {
    S.frags[t.frag] = true;
    S.data += 500;
    const F = FRAGMENTS[t.frag];
    const n = S.frags.filter(Boolean).length;
    entry = { id: t.id, kind: 'lore', name: F.title, sub: 'Monólito dos Antigos', color: '#b48cff', sector, value: 500, text: F.text, facts: [['Fragmentos', `${n} de ${FRAGMENT_COUNT}`]] };
    Sfx.relic();
    G.warpFx = 1;
    burst(t.x, t.y, '180,140,255', 120, 500, 2, 4);
    S.log.unshift({ ...entry, t: S.time });
    G.objectiveIdx = -1;
    UI.dialog({
      kicker: `Monólito dos Antigos · ${n} de ${FRAGMENT_COUNT}`,
      title: F.title,
      body: `<p class="lore">${F.text}</p>` + (n < FRAGMENT_COUNT
        ? '<p class="muted">O sinal do Farol ficou mais nítido. O painel aponta para o próximo monólito.</p>'
        : '<p class="muted">Siga as coordenadas até o Farol.</p>'),
      buttons: [{ label: 'Continuar', primary: true }],
      tone: 'relic',
    });
    writeSave();
    return;
  }
  S.log.unshift({ ...entry, t: S.time });
  UI.discovery(entry);
  if (typeof Missions !== 'undefined') Missions.onScan(t);
}

function scannables(fn) {
  for (const s of G.world.active(G.csx, G.csy)) {
    if (s.star) fn(s.star);
    for (const p of s.planets) fn(p);
    for (const a of s.anomalies) if (a.kind !== 'farol') fn(a);
    for (const t of s.traffic || []) fn(t);
  }
}

// ---- Tráfego civil ----
function pickTrafficGoal(s, t) {
  const r = Math.random();
  const st = s.stations[0];
  if (t.role === 'patrulha' && st && r < 0.85) {
    // Ronda no anel do posto
    t.goal = { obj: st, ringA: Math.random() * TAU, slack: 140 };
    return;
  }
  if (t.role === 'sucateiro' && t.wreck) {
    const a = Math.random() * TAU, rr = 130 + Math.random() * 170;
    t.goal = { x: t.wreck.x + Math.cos(a) * rr, y: t.wreck.y + Math.sin(a) * rr, slack: 50 };
    return;
  }
  if (t.role === 'pirata' && t.hide) {
    const a = Math.random() * TAU, rr = 200 + Math.random() * 700;
    t.goal = { x: t.hide.x + Math.cos(a) * rr, y: t.hide.y + Math.sin(a) * rr, slack: 130 };
    return;
  }
  if (st && r < 0.45 && t.role !== 'pirata') {
    // Atraca num ponto de doca real ao lado do posto
    t.goal = { obj: st, dock: true, dockA: Math.random() * TAU, slack: 34 };
  } else if (s.planets.length && r < 0.8) {
    t.goal = { obj: s.planets[Math.floor(Math.random() * s.planets.length)], slack: 260 };
  } else {
    const a = Math.random() * TAU, rr = 900 + Math.random() * 1900;
    t.goal = { x: s.cx + Math.cos(a) * rr, y: s.cy + Math.sin(a) * rr, slack: 260 };
  }
}

function dockPos(obj, a) {
  const [x, y] = G.world.planetPos(obj, G.S.time);
  return [x + Math.cos(a) * (obj.r + 58), y + Math.sin(a) * (obj.r + 58)];
}

function trafficGoalPos(t) {
  const g = t.goal;
  if (g.ship) return [g.ship.x, g.ship.y];
  if (g.obj) {
    if (g.dock) return dockPos(g.obj, g.dockA);
    const [x, y] = G.world.planetPos(g.obj, G.S.time);
    if (g.ringA !== undefined) return [x + Math.cos(g.ringA) * (g.obj.r + 420), y + Math.sin(g.ringA) * (g.obj.r + 420)];
    return [x, y];
  }
  return [g.x, g.y];
}

function updateTraffic(dt) {
  const sh = G.S.ship;
  for (const s of G.world.active(G.csx, G.csy)) {
    for (const t of s.traffic || []) {
      // Pirata: foge de patrulhas e do jogador
      if (t.role === 'pirata') {
        let tx = null, ty = null;
        if (dist(t.x, t.y, sh.x, sh.y) < 680) { tx = sh.x; ty = sh.y; }
        for (const o of s.traffic) {
          if (o.role === 'patrulha' && dist(t.x, t.y, o.x, o.y) < 800) { tx = o.x; ty = o.y; }
        }
        if (tx !== null) {
          t.flee = true;
          const a = Math.atan2(t.y - ty, t.x - tx);
          t.goal = { x: t.x + Math.cos(a) * 2600, y: t.y + Math.sin(a) * 2600, slack: 220 };
          t.dwell = 0;
          t.dockOf = null;
        } else if (t.flee) {
          const clear = dist(t.x, t.y, sh.x, sh.y) > 1400
            && !s.traffic.some(o => o.role === 'patrulha' && dist(t.x, t.y, o.x, o.y) < 1500);
          if (clear) { t.flee = false; t.goal = null; }
        }
      } else if (t.role === 'patrulha') {
        // Patrulha persegue pirata próximo; desiste se ele escapa
        if (t.goal && t.goal.ship && dist(t.x, t.y, t.goal.ship.x, t.goal.ship.y) > 1100) t.goal = null;
        for (const o of s.traffic) {
          if (o.role === 'pirata' && dist(t.x, t.y, o.x, o.y) < 900) {
            t.goal = { ship: o, slack: 170 };
            t.dwell = 0;
            break;
          }
        }
      }
      if (!t.goal) pickTrafficGoal(s, t);
      if (t.dwell > 0) {
        t.dwell -= dt;
        t.vx *= Math.exp(-dt * 0.8);
        t.vy *= Math.exp(-dt * 0.8);
        if (t.dockOf) {
          // Preso na doca: acompanha a órbita lenta do posto
          const [dx, dy] = dockPos(t.dockOf, t.dockA);
          t.x = dx; t.y = dy; t.vx = 0; t.vy = 0;
        }
        if (t.dwell <= 0) { t.dockOf = null; pickTrafficGoal(s, t); }
      } else {
        const [gx, gy] = trafficGoalPos(t);
        const d = dist(t.x, t.y, gx, gy);
        if (d < t.goal.slack) {
          const docked = !!t.goal.dock;
          t.dwell = docked ? 13 + Math.random() * 15 : 4 + Math.random() * 9;
          if (docked) { t.dockOf = t.goal.obj; t.dockA = t.goal.dockA; }
          t.goal = null;
          continue;
        }
        const want = Math.atan2(gy - t.y, gx - t.x);
        t.a += angleDiff(t.a, want) * Math.min(1, dt * (t.flee ? 2.2 : 1.1));
        const cap = t.flee ? t.speed * 1.9 : t.speed;
        const sp = clamp(d * 0.35, 55, cap);
        const kk = 1 - Math.exp(-dt * 0.7);
        t.vx = lerp(t.vx, Math.cos(t.a) * sp, kk);
        t.vy = lerp(t.vy, Math.sin(t.a) * sp, kk);
        if (Math.random() < dt * 5) {
          spark(t.x - Math.cos(t.a) * 22, t.y - Math.sin(t.a) * 22,
            t.vx * 0.2 + (Math.random() - 0.5) * 30, t.vy * 0.2 + (Math.random() - 0.5) * 30,
            0.5 + Math.random() * 0.3, 1.6, t.flee ? '255,110,70' : '120,190,255');
        }
      }
      t.x += t.vx * dt;
      t.y += t.vy * dt;
    }
  }
}

// ---- Simulação ----
function update(dt) {
  const S = G.S;
  if (!S) return;
  if (G.mode === 'dead') {
    updateParticles(dt);
    G.deadTimer -= dt;
    if (G.deadTimer <= 0 && !G.modal) {
      G.deadTimer = Infinity;
      UI.showDeath(G.deathCause);
    }
    return;
  }
  if (G.mode !== 'play' || G.modal) return;
  // Em solo o tempo orbital fica parado: a nave decola do mesmo ponto em que pousou.
  if (G.transit) { updateTransit(dt); return; }
  if (G.surface) { Surface.update(dt); return; }
  if (G.deck) { Deck.update(dt); return; }
  if (Space3D.active) { Space3D.update(dt); return; }

  S.time += dt;
  const st = G.stats;
  const sh = S.ship;
  const inp = G.input;
  const W = G.world;

  const [nsx, nsy] = W.update(sh.x, sh.y);
  if (nsx !== G.csx || nsy !== G.csy) {
    G.csx = nsx; G.csy = nsy;
    markVisited();
    const sec = W.getSector(nsx, nsy);
    if (sec.star && !G.hints.has(sec.key)) {
      G.hints.add(sec.key);
      UI.toast(`Entrando no sistema ${sec.star.name} · ${sec.star.type.label}.`, 'info');
    }
  }

  // Órbitas
  for (const s of W.loaded()) {
    for (const p of s.planets) [p.x, p.y] = W.planetPos(p, S.time);
    for (const p of s.stations) [p.x, p.y] = W.planetPos(p, S.time);
  }
  updateTraffic(dt);

  // Rotação
  if (inp.stickAngle !== null) {
    const d = angleDiff(sh.a, inp.stickAngle);
    sh.a += clamp(d, -st.turn * dt, st.turn * dt);
  } else {
    if (inp.left) sh.a -= st.turn * dt;
    if (inp.right) sh.a += st.turn * dt;
  }

  // Propulsão
  const wantThrust = inp.thrust || (inp.stickAngle !== null && inp.stickMag > 0.35);
  const hasFuel = sh.fuel > 0;
  G.thrusting = wantThrust && hasFuel;
  G.boosting = G.thrusting && inp.boost;
  if (G.thrusting) {
    const acc = st.accel * (G.boosting ? 1.75 : 1);
    sh.vx += Math.cos(sh.a) * acc * dt;
    sh.vy += Math.sin(sh.a) * acc * dt;
    sh.fuel -= (G.boosting ? 3.6 : 1.1) * dt;
    const bx = sh.x - Math.cos(sh.a) * 10, by = sh.y - Math.sin(sh.a) * 10;
    for (let i = 0; i < (G.boosting ? 3 : 2); i++) {
      const spread = (Math.random() - 0.5) * 0.5;
      const sp = 140 + Math.random() * 120;
      spark(bx, by, sh.vx - Math.cos(sh.a + spread) * sp, sh.vy - Math.sin(sh.a + spread) * sp, 0.35 + Math.random() * 0.3, 2.5,
        G.boosting ? '111,227,255' : '255,170,80');
    }
  }
  if (inp.brake && hasFuel) {
    const sp = Math.hypot(sh.vx, sh.vy);
    if (sp > 1) {
      const dec = Math.min(sp, st.accel * 0.9 * dt);
      sh.vx -= (sh.vx / sp) * dec;
      sh.vy -= (sh.vy / sp) * dec;
      sh.fuel -= 0.6 * dt;
      if (Math.random() < 0.5) spark(sh.x + Math.cos(sh.a) * 14, sh.y + Math.sin(sh.a) * 14, sh.vx + Math.cos(sh.a) * 90, sh.vy + Math.sin(sh.a) * 90, 0.25, 2, '200,220,255');
    }
  }
  sh.fuel = Math.max(0, sh.fuel);
  Sfx.setEngine(G.thrusting ? 1 : 0, G.boosting);

  // Gravidade, calor, colisões com estrelas
  let heatIn = 0, scooping = false;
  for (const s of W.active(G.csx, G.csy)) {
    const star = s.star;
    if (!star) continue;
    const dx = star.x - sh.x, dy = star.y - sh.y;
    const d = Math.hypot(dx, dy);
    const range = star.type.blackhole ? 4200 : 2800;
    if (d < range && d > 1) {
      const gacc = Math.min(star.type.blackhole ? 700 : 420, (star.mass * 9e6) / (d * d));
      sh.vx += (dx / d) * gacc * dt;
      sh.vy += (dy / d) * gacc * dt;
    }
    if (star.type.blackhole) {
      if (d < star.r * 0.8 && G.warpCd <= 0) {
        hurt(G.stats.hullMax * 0.3, 'Esmagada pelas forças de maré de um buraco negro.');
        if (G.mode === 'play') {
          const r = makeRng(hash32(G.S.seed, s.sx, s.sy, Math.floor(S.time)));
          let jx = 0, jy = 0;
          while (Math.hypot(jx, jy) < 4) { jx = r.int(-9, 9); jy = r.int(-9, 9); }
          warpTo(s.sx + jx, s.sy + jy, 'bh');
        }
        return;
      }
      continue;
    }
    const zone = star.r * 1.7 + 260;
    const surf = d - star.r;
    if (surf < zone) {
      const k = 1 - surf / zone;
      heatIn += k * k * (star.type.pulsar ? 90 : 46) * (0.6 + star.mass * 0.4);
      if (!star.type.pulsar && star.type.cls !== 'DA') {
        sh.fuel = Math.min(st.fuelMax, sh.fuel + k * 11 * dt);
        scooping = k > 0.05;
      }
    }
    if (surf < 0) {
      hurt(60 * dt, `Incinerada na fotosfera de ${star.name}.`);
      sh.vx -= (dx / d) * 600 * dt;
      sh.vy -= (dy / d) * 600 * dt;
    }
  }
  sh.heat = clamp(sh.heat + (heatIn - st.cooling) * dt, 0, 120);
  if (sh.heat > 100) hurt((sh.heat - 100) * 0.4 * dt + 5 * dt, 'O casco derreteu de tanto calor.');
  if (scooping && !G.hints.has('scoop')) {
    G.hints.add('scoop');
    UI.toast('Coletando combustível da coroa estelar. Fique de olho no calor.', 'info');
  }
  if (sh.heat > 80 && !G.hints.has('heat')) {
    G.hints.add('heat');
    UI.toast('Calor crítico! Afaste-se da estrela.', 'bad');
  }

  // Nebulosas reabastecem devagar
  for (const s of W.active(G.csx, G.csy)) {
    const n = s.nebula;
    if (n && dist(sh.x, sh.y, n.x, n.y) < n.r * 0.7) {
      sh.fuel = Math.min(st.fuelMax, sh.fuel + 0.9 * dt);
      if (!G.hints.has('neb')) {
        G.hints.add('neb');
        UI.toast('Os coletores estão absorvendo deutério da nebulosa.', 'info');
      }
    }
  }

  // Arrasto leve e limite de velocidade
  const drag = Math.exp(-0.05 * dt);
  sh.vx *= drag; sh.vy *= drag;
  let sp = Math.hypot(sh.vx, sh.vy);
  const cap = st.maxSpeed * (G.boosting ? 1.6 : 1);
  if (sp > cap) {
    const k = lerp(1, cap / sp, 1 - Math.exp(-2.5 * dt));
    sh.vx *= k; sh.vy *= k;
    sp *= k;
  }
  sh.x += sh.vx * dt;
  sh.y += sh.vy * dt;
  S.stats.dist += sp * dt;

  // Colisões com planetas, postos e o Farol
  const collideCircle = (bx, by, br, bvx = 0, bvy = 0, soft = false) => {
    const dx = sh.x - bx, dy = sh.y - by;
    const d = Math.hypot(dx, dy);
    const min = br + 10;
    if (d < min && d > 0.01) {
      const nx = dx / d, ny = dy / d;
      sh.x = bx + nx * min;
      sh.y = by + ny * min;
      const rvx = sh.vx - bvx, rvy = sh.vy - bvy;
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        sh.vx -= (1.45 * vn) * nx;
        sh.vy -= (1.45 * vn) * ny;
        const impact = -vn;
        if (!soft && impact > 90) {
          hurt((impact - 90) * 0.12, 'Colidiu com um planeta.');
          Sfx.bump();
          burst(sh.x - nx * 10, sh.y - ny * 10, '255,200,150', 14, 120, 0.6, 2.5);
        }
      }
    }
  };
  for (const s of W.active(G.csx, G.csy)) {
    for (const p of s.planets) collideCircle(p.x, p.y, p.r);
    for (const p of s.stations) collideCircle(p.x, p.y, 48, 0, 0, true);
    for (const a of s.anomalies) if (a.kind === 'farol') collideCircle(a.x, a.y, a.r, 0, 0, true);
  }

  updateAsteroids(dt);
  updateLaser(dt);
  updateScan(dt);
  updateDrones(dt);
  updateBolts(dt);
  updatePickups(dt);
  updateParticles(dt);

  // Energia e regeneração do Escudo Defletor
  if (!G.laser.on) sh.energy = Math.min(100, sh.energy + 14 * dt);
  sh.shieldCd = Math.max(0, (sh.shieldCd || 0) - dt);
  if (sh.shieldCd <= 0 && sh.shield < st.shieldMax) {
    sh.shield = Math.min(st.shieldMax, sh.shield + st.shieldRegen * dt);
  }
  G.shieldFx = Math.max(0, (G.shieldFx || 0) - dt);

  // Postos e anomalias de proximidade
  G.nearStation = null;
  G.nearPlanet = null;
  G.warpCd = Math.max(0, G.warpCd - dt);
  let nearPD = 160;
  for (const s of W.active(G.csx, G.csy)) {
    for (const p of s.stations) {
      if (dist(sh.x, sh.y, p.x, p.y) < p.r + 170) G.nearStation = p;
    }
    for (const p of s.planets) {
      const d = dist(sh.x, sh.y, p.x, p.y) - p.r;
      if (d < nearPD) { nearPD = d; G.nearPlanet = p; }
    }
    for (const a of s.anomalies) {
      if (a.kind === 'wormhole' && G.warpCd <= 0 && dist(sh.x, sh.y, a.x, a.y) < a.r * 0.45) {
        warpTo(a.dest.sx, a.dest.sy, 'wh');
        return;
      }
      if (a.kind === 'farol' && S.frags.every(Boolean) && !S.ended && dist(sh.x, sh.y, a.x, a.y) < a.r + 900) {
        S.ended = true;
        writeSave();
        UI.showEnding();
      }
    }
  }

  // Resgate
  G.canRescue = sh.fuel <= 0 && sp < 60;

  refreshObjective();

  // Alarmes
  if (sh.hull < st.hullMax * 0.25 || sh.heat > 90) Sfx.alarm(dt);

  // Câmera
  const lead = 0.32;
  const k = 1 - Math.exp(-dt * 4);
  G.cam.x = lerp(G.cam.x, sh.x + sh.vx * lead, k);
  G.cam.y = lerp(G.cam.y, sh.y + sh.vy * lead, k);
  const speedZoom = 1 - Math.min(0.22, (sp / st.maxSpeed) * 0.18);
  G.cam.zoom = lerp(G.cam.zoom, G.cam.targetZoom * speedZoom, 1 - Math.exp(-dt * 2.5));

  G.flash = Math.max(0, G.flash - dt);
  G.warpFx = Math.max(0, G.warpFx - dt);

  G.saveTimer += dt;
  if (G.saveTimer > 40) {
    G.saveTimer = 0;
    writeSave();
  }
}

function updateAsteroids(dt) {
  for (const s of G.world.active(G.csx, G.csy)) {
    const sh = G.S.ship;
    for (const a of s.asteroids) {
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.vx *= Math.exp(-0.4 * dt);
      a.vy *= Math.exp(-0.4 * dt);
      a.rot += a.rotV * dt;
      a.flash = Math.max(0, a.flash - dt);
      // colisão com a nave
      const dx = sh.x - a.x, dy = sh.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = a.r * 0.92 + 10;
      if (d < min && d > 0.01) {
        const nx = dx / d, ny = dy / d;
        const rv = (sh.vx - a.vx) * nx + (sh.vy - a.vy) * ny;
        sh.x = a.x + nx * min;
        sh.y = a.y + ny * min;
        if (rv < 0) {
          const massA = a.r * a.r * 0.02;
          const j = (-1.5 * rv) / (1 + 1 / massA);
          sh.vx += j * nx; sh.vy += j * ny;
          a.vx -= (j / massA) * nx; a.vy -= (j / massA) * ny;
          if (-rv > 110) {
            hurt((-rv - 110) * 0.08, 'Esmagada por um asteroide.');
            Sfx.bump();
            burst(a.x + nx * a.r, a.y + ny * a.r, '200,190,170', 10, 100, 0.6, 2.5);
          }
        }
      }
    }
  }
}

function breakAsteroid(sec, a) {
  const i = sec.asteroids.indexOf(a);
  if (i >= 0) sec.asteroids.splice(i, 1);
  const col = hexToRgb(ORES[a.ore].color).join(',');
  burst(a.x, a.y, col, 26, 160, 0.9, 3);
  burst(a.x, a.y, '255,200,140', 10, 90, 0.5, 2);
  Sfx.explosion(false);
  G.S.stats.mined++;
  if (a.r > 26) {
    const n = a.r > 40 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * TAU + Math.random();
      const r = a.r * 0.55;
      const shape = new Float32Array(9);
      for (let j = 0; j < 9; j++) shape[j] = 0.7 + Math.random() * 0.4;
      sec.asteroids.push({
        kind: 'asteroid', x: a.x + Math.cos(ang) * r, y: a.y + Math.sin(ang) * r,
        vx: a.vx + Math.cos(ang) * 40, vy: a.vy + Math.sin(ang) * 40, r, ore: a.ore,
        hp: r * 1.3, maxHp: r * 1.3, rot: Math.random() * TAU, rotV: (Math.random() - 0.5) * 1.2, shape, flash: 0,
      });
    }
  }
  const drops = Math.max(1, Math.round(a.r / 15));
  for (let k = 0; k < drops; k++) {
    const ang = Math.random() * TAU, s = 30 + Math.random() * 50;
    G.pickups.push({ x: a.x, y: a.y, vx: Math.cos(ang) * s, vy: Math.sin(ang) * s, ore: a.ore, life: 75 });
  }
}

function rayCircle(ox, oy, dx, dy, cx, cy, r, maxT) {
  const fx = cx - ox, fy = cy - oy;
  const tca = fx * dx + fy * dy;
  const d2 = fx * fx + fy * fy - tca * tca;
  if (d2 > r * r) return -1;
  const thc = Math.sqrt(r * r - d2);
  let t = tca - thc;
  if (t < 0) t = tca + thc >= 0 ? 0 : -1;
  return t >= 0 && t <= maxT ? t : -1;
}

function updateLaser(dt) {
  const sh = G.S.ship, L = G.laser, st = G.stats;
  L.on = G.input.laser && sh.energy > 1;
  L.hit = false;
  if (!L.on) { Sfx.setLaser(false); return; }
  sh.energy = Math.max(0, sh.energy - 16 * dt);
  const dx = Math.cos(sh.a), dy = Math.sin(sh.a);
  const ox = sh.x + dx * 18, oy = sh.y + dy * 18;
  let best = st.laserRange, hit = null, hitSec = null;
  for (const s of G.world.active(G.csx, G.csy)) {
    for (const a of s.asteroids) {
      const t = rayCircle(ox, oy, dx, dy, a.x, a.y, a.r * 0.9, best);
      if (t >= 0) { best = t; hit = a; hitSec = s; }
    }
    for (const d of s.drones) {
      const t = rayCircle(ox, oy, dx, dy, d.x, d.y, 16, best);
      if (t >= 0) { best = t; hit = d; hitSec = s; }
    }
    for (const p of s.planets) {
      const t = rayCircle(ox, oy, dx, dy, p.x, p.y, p.r, best);
      if (t >= 0) { best = t; hit = p; hitSec = s; }
    }
  }
  L.x1 = ox; L.y1 = oy;
  L.x2 = ox + dx * best; L.y2 = oy + dy * best;
  if (hit) {
    L.hit = true;
    if (Math.random() < 0.6) spark(L.x2, L.y2, (Math.random() - 0.5) * 200, (Math.random() - 0.5) * 200, 0.3, 2.5, '255,220,160');
    if (hit.kind === 'asteroid') {
      hit.hp -= st.laserDps * dt;
      hit.flash = 0.05;
      if (hit.hp <= 0) breakAsteroid(hitSec, hit);
    } else if (hit.kind === 'drone') {
      hit.hp -= st.laserDps * 1.1 * dt;
      hit.flash = 0.05;
      hit.state = 'chase';
      if (hit.hp <= 0) killDrone(hitSec, hit);
    }
  }
  Sfx.setLaser(true, L.hit);
}

function updateScan(dt) {
  const sh = G.S.ship, st = G.stats, sc = G.scan;
  let best = null, bestD = Infinity, bestScanned = null, bestScannedD = Infinity;
  scannables(t => {
    let d = dist(sh.x, sh.y, t.x, t.y) - t.r;
    if (d > st.scanRange) return;
    if (t.kind === 'monolith') d -= 1000; // o sinal do Farol tem prioridade
    if (!G.S.scanned[t.id]) {
      if (d < bestD) { bestD = d; best = t; }
    } else if (d < bestScannedD) { bestScannedD = d; bestScanned = t; }
  });
  const target = best || bestScanned;
  if (target !== sc.target) {
    sc.target = target;
    sc.progress = 0;
  }
  const scanning = G.input.scan && best && target === best && sh.energy > 1;
  if (scanning) {
    const mult = target.kind === 'monolith' ? 1.8 : target.kind === 'star' ? 0.8 : 1;
    sc.progress += dt / (st.scanTime * mult);
    sh.energy = Math.max(0, sh.energy - 4 * dt);
    if (sc.progress >= 1) {
      sc.progress = 0;
      completeScan(target);
    }
  } else if (sc.progress > 0 && !G.input.scan) {
    sc.progress = Math.max(0, sc.progress - dt * 0.5);
  }
  G.scanning = !!scanning;
  Sfx.setScan(!!scanning, sc.progress);
  if (G.input.scan && !best && bestScanned && !G.hints.has('scanned-' + bestScanned.id)) {
    G.hints.add('scanned-' + bestScanned.id);
    UI.toast(`${bestScanned.name || 'Este objeto'} já está no diário.`, 'info');
  }
}

function killDrone(sec, d) {
  const i = sec.drones.indexOf(d);
  if (i >= 0) sec.drones.splice(i, 1);
  burst(d.x, d.y, d.elite ? '255,181,71' : '255,93,79', d.elite ? 65 : 40, 260, 1.1, 3.2);
  burst(d.x, d.y, '255,220,160', 18, 120, 0.6, 2);
  Sfx.explosion(false);
  G.S.stats.drones++;
  G.pickups.push({ x: d.x, y: d.y, vx: 0, vy: 0, ore: d.elite ? 'platina' : 'sucata', life: 75 });
  if (d.elite || Math.random() < 0.5) G.pickups.push({ x: d.x + 8, y: d.y, vx: 20, vy: 10, ore: 'sucata', life: 75 });
  if (typeof Missions !== 'undefined') Missions.onDroneKilled(d);
}

function updateDrones(dt) {
  const sh = G.S.ship;
  for (const s of G.world.active(G.csx, G.csy)) {
    for (const d of s.drones) {
      d.flash = Math.max(0, d.flash - dt);
      const dx = sh.x - d.x, dy = sh.y - d.y;
      const dp = Math.hypot(dx, dy);
      const leash = dist(d.x, d.y, d.ax, d.ay);
      if (leash > 1900) d.state = 'return';
      else if (dp < 850 && d.state !== 'return') d.state = 'chase';
      else if (d.state === 'chase' && dp > 1400) d.state = 'return';
      if (d.state === 'return' && leash < 300) d.state = 'idle';

      let tx, ty, speed = d.speed;
      if (d.state === 'chase') {
        // Circula a nave a ~240 unidades
        const orbit = d.phase + G.S.time * 0.8;
        tx = sh.x + Math.cos(orbit) * 240 + sh.vx * 0.4;
        ty = sh.y + Math.sin(orbit) * 240 + sh.vy * 0.4;
        speed *= 1.3;
      } else {
        const orbit = d.phase + G.S.time * 0.35;
        tx = d.ax + Math.cos(orbit) * 220;
        ty = d.ay + Math.sin(orbit) * 220;
        speed *= d.state === 'return' ? 1.2 : 0.45;
      }
      const ddx = tx - d.x, ddy = ty - d.y, dd = Math.hypot(ddx, ddy) || 1;
      const k = 1 - Math.exp(-dt * 1.8);
      d.vx = lerp(d.vx, (ddx / dd) * speed, k);
      d.vy = lerp(d.vy, (ddy / dd) * speed, k);
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      const face = d.state === 'chase' ? Math.atan2(dy, dx) : Math.atan2(d.vy, d.vx);
      d.a += angleDiff(d.a, face) * Math.min(1, dt * 6);

      if (d.state === 'chase' && dp < 680) {
        d.fireCd -= dt;
        if (d.fireCd <= 0) {
          d.fireCd = (d.elite ? 1.05 : 1.4) + Math.random() * 1.1;
          const tLead = dp / 520;
          const ax = sh.x + sh.vx * tLead - d.x, ay = sh.y + sh.vy * tLead - d.y;
          const al = Math.hypot(ax, ay) || 1;
          if (d.elite) {
            const px = -(ay / al) * 7, py = (ax / al) * 7;
            G.bolts.push({ x: d.x + px, y: d.y + py, vx: (ax / al) * 550, vy: (ay / al) * 550, life: 2.3, dmg: d.dmg * 0.7, elite: true });
            G.bolts.push({ x: d.x - px, y: d.y - py, vx: (ax / al) * 550, vy: (ay / al) * 550, life: 2.3, dmg: d.dmg * 0.7, elite: true });
          } else {
            G.bolts.push({ x: d.x, y: d.y, vx: (ax / al) * 520, vy: (ay / al) * 520, life: 2.2, dmg: d.dmg });
          }
          Sfx.shoot();
        }
      }
      d.ramCd = Math.max(0, (d.ramCd || 0) - dt);
      if (dp < 26 && d.ramCd <= 0) {
        d.ramCd = 1;
        hurt(10, 'Abatida por drones sentinela.');
        const nx = dx / (dp || 1), ny = dy / (dp || 1);
        sh.vx += nx * 90; sh.vy += ny * 90;
        d.vx -= nx * 220; d.vy -= ny * 220;
      }
    }
  }
}

function updateBolts(dt) {
  const sh = G.S.ship;
  for (let i = G.bolts.length - 1; i >= 0; i--) {
    const b = G.bolts[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
    let dead = b.life <= 0;
    if (!dead && dist(b.x, b.y, sh.x, sh.y) < 15) {
      hurt(b.dmg, 'Abatida por drones sentinela.');
      burst(b.x, b.y, '255,93,79', 10, 120, 0.4, 2);
      dead = true;
    }
    if (!dead) {
      for (const s of G.world.active(G.csx, G.csy)) {
        for (const a of s.asteroids) {
          if (dist(b.x, b.y, a.x, a.y) < a.r) { dead = true; burst(b.x, b.y, '255,93,79', 5, 80, 0.3, 2); break; }
        }
        if (dead) break;
      }
    }
    if (dead) G.bolts.splice(i, 1);
  }
}

function updatePickups(dt) {
  const sh = G.S.ship;
  const full = cargoCount() >= G.stats.cargoMax;
  for (let i = G.pickups.length - 1; i >= 0; i--) {
    const p = G.pickups[i];
    p.life -= dt;
    const dx = sh.x - p.x, dy = sh.y - p.y, d = Math.hypot(dx, dy);
    if (!full && d < 190) {
      const pull = 900 / Math.max(30, d);
      p.vx += (dx / d) * pull * 60 * dt;
      p.vy += (dy / d) * pull * 60 * dt;
    }
    p.vx *= Math.exp(-1.6 * dt);
    p.vy *= Math.exp(-1.6 * dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (d < 24 && !full) {
      G.S.cargo[p.ore] = (G.S.cargo[p.ore] || 0) + 1;
      G.pickups.splice(i, 1);
      Sfx.pickup();
      UI.pickupToast(p.ore);
      continue;
    }
    if (d < 40 && full && !G.hints.has('full')) {
      G.hints.add('full');
      UI.toast('Porão cheio. Venda minérios em um posto ou melhore o porão.', 'bad');
    }
    if (p.life <= 0) G.pickups.splice(i, 1);
  }
  if (!full) G.hints.delete('full');
}

function updateParticles(dt) {
  const P = G.particles;
  for (let i = P.length - 1; i >= 0; i--) {
    const p = P[i];
    p.life -= dt;
    if (p.life <= 0) { P.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.vx *= 0.985;
    p.vy *= 0.985;
    p.vz *= 0.985;
  }
}

// ---- Tela ----
function resize() {
  R3.resize();
  Surface.resize();
  Deck.resize();
}
