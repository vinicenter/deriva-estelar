'use strict';
// ============================================================
// Computador de navegação e piloto automático
// Tab abre a lista de destinos (deste sistema e dos vizinhos com
// civilização). "Ir" liga o piloto automático: alinha, liga a dobra,
// sai da dobra perto do destino e chega parado. Para outro sistema,
// ele se afasta das massas, salta e continua até o destino.
// Mexer no manche devolve o controle ao piloto.
// ============================================================

const NAV_SCAN_R = 5;          // setores vasculhados em volta (≈ 20 anos-luz)
const NAV_ACC = 120;           // aceleração do piloto automático na aproximação (m/s²)
const NAV_WARP_MIN = 25000;    // abaixo disso não vale ligar a dobra

const Nav = {
  auto: null,        // { b } destino neste sistema · { jump: {sx, sy}, then } salto
  want: null,        // direção que o piloto quer apontar (usada pelo Space3D)
  rows: [],
  sel: 0,
  isOpen: false,
  secCache: new Map(),

  // ---- Destinos ----
  civLabel(p) {
    return p.civ >= 3 ? 'elevador e catapulta' : p.civ === 2 ? 'elevador espacial' : p.civ === 1 ? 'colônia' : '';
  },

  // Nome que o HUD e a lista mostram (planetas sem varredura e sem civilização ficam anônimos)
  bodyName(b) {
    if (b.kind === 'planet' && !G.S.scanned[b.ref.id] && !b.ref.civ) return 'Planeta não catalogado';
    return b.name;
  },

  arriveDist(b) {
    switch (b.kind) {
      case 'station': return 2200;
      case 'elevator': return 2600;
      case 'planet': return b.r + (b.ref.typeKey === 'gasoso' ? 450000 : 220000);
      case 'star': return b.r * 8;
      case 'field': return 12000;
      case 'wormhole': return b.r * 2.5;
      case 'farol': return b.r * 20;
      default: return b.r + 3000;
    }
  },

  // Onde a dobra deve terminar para este alvo
  dropFor(tg) {
    if (this.auto && this.auto.b === tg) {
      const a = this.arriveDist(tg);
      return a + Math.max(8000, a * 0.05);
    }
    return tg.drop;
  },

  // Velocidade de saída da dobra que o piloto ainda consegue frear antes do destino
  dropSpeed() {
    const A = this.auto;
    if (!A || !A.b) return Infinity;
    const left = Space3D.s.P.distanceTo(A.b.pos) - this.arriveDist(A.b);
    return Math.max(50, Math.sqrt(2 * NAV_ACC * Math.max(0, left)) * 0.8);
  },

  // Melhor destino ao chegar num sistema: elevador > estação > planeta com civilização > planeta mais perto
  suggest() {
    const S3 = Space3D, P = S3.s ? S3.s.P : new THREE.Vector3();
    const by = list => list.sort((a, z) => P.distanceTo(a.pos) - P.distanceTo(z.pos))[0] || null;
    const bs = S3.bodies || [];
    return by(bs.filter(b => b.kind === 'elevator'))
      || by(bs.filter(b => b.kind === 'station'))
      || by(bs.filter(b => b.kind === 'planet' && b.ref.civ))
      || by(bs.filter(b => b.kind === 'planet'))
      || null;
  },

  sector(sx, sy) {
    const k = World.key(sx, sy);
    let v = this.secCache.get(k);
    if (!v) {
      const sec = G.world.peekSector(sx, sy);
      let civ = 0, civP = null;
      for (const p of sec.planets) if ((p.civ || 0) > civ) { civ = p.civ; civP = p; }
      v = { sx, sy, star: sec.star, n: sec.planets.length, civ, civP, home: sx === 0 && sy === 0 };
      this.secCache.set(k, v);
    }
    return v;
  },

  jumpCost(dd) {
    return Math.round((6 + dd * 4) * (G.S.catBoost ? 0.5 : 1));
  },

  buildRows() {
    const S3 = Space3D, P = S3.s.P, rows = [];
    const order = { elevator: 0, station: 1, planet: 2, monolith: 3, wreck: 3, wormhole: 4, farol: 4, field: 5 };
    const here = S3.bodies.filter(b => order[b.kind] !== undefined)
      .map(b => ({ b, d: P.distanceTo(b.pos) }))
      .sort((a, z) => order[a.b.kind] - order[z.b.kind] || a.d - z.d);
    for (const { b, d } of here) {
      let ic = '◇', sub = '';
      if (b.kind === 'elevator') { const p = b.planetB.ref; ic = '▲'; sub = `${p.civName} · desce pelo cabo sem combustível nem calor`; }
      else if (b.kind === 'station') { ic = '⬡'; sub = 'Estação: mercado, oficina e contratos'; }
      else if (b.kind === 'planet') {
        const p = b.ref, sc = G.S.scanned[p.id];
        ic = p.civ ? '●' : '○';
        sub = [sc || p.civ ? p.type.label : 'tipo desconhecido', p.civ ? `${p.civName} · ${this.civLabel(p)}` : '', p.typeKey === 'gasoso' ? 'sem superfície' : 'pouso pela atmosfera'].filter(Boolean).join(' · ');
      } else if (b.kind === 'monolith') { ic = '◆'; sub = 'Fragmento do Farol: segure E perto dele'; }
      else if (b.kind === 'wreck') { ic = '✕'; sub = 'Destroços: dá para vasculhar'; }
      else if (b.kind === 'wormhole') { ic = '◎'; sub = 'Leva a outro setor'; }
      else if (b.kind === 'field') { ic = '∴'; sub = 'Minérios para o laser'; }
      rows.push({ kind: 'body', b, ic, name: this.bodyName(b), sub, dist: fmtDist(d), civ: b.kind === 'elevator' || (b.kind === 'planet' && b.ref.civ >= 2) });
    }

    // Sistemas vizinhos
    const { sx, sy } = S3.sec;
    const near = [];
    for (let dy = -NAV_SCAN_R; dy <= NAV_SCAN_R; dy++) {
      for (let dx = -NAV_SCAN_R; dx <= NAV_SCAN_R; dx++) {
        if (!dx && !dy) continue;
        const v = this.sector(sx + dx, sy + dy);
        if (!v.star || !v.n) continue;
        near.push({ v, dd: Math.hypot(dx, dy) });
      }
    }
    const civs = near.filter(n => n.v.civ >= 2).sort((a, z) => a.dd - z.dd).slice(0, 6);
    const plain = near.filter(n => n.v.civ < 2).sort((a, z) => a.dd - z.dd).slice(0, 4);
    const list = [...civs, ...plain];
    if ((sx || sy) && !list.some(n => n.v.home)) {
      const v = this.sector(0, 0);
      list.unshift({ v, dd: Math.hypot(sx, sy) });
    }
    list.sort((a, z) => (z.v.civ >= 2) - (a.v.civ >= 2) || a.dd - z.dd);
    for (const { v, dd } of list) {
      const cost = this.jumpCost(dd);
      const civ = v.civ >= 2;
      const what = v.civ ? `${v.civP.name}: ${this.civLabel(v.civP)}` : `${v.n} planeta${v.n > 1 ? 's' : ''}, sem civilização`;
      rows.push({
        kind: 'jump', v, dd, cost, ic: civ ? '▲' : '✦', civ,
        name: `${v.star.name}${v.home ? ' (casa)' : ''}`,
        sub: `${v.star.type.label} · ${what}`,
        dist: `${fmtNum(dd * SECTOR_LY, 0)} anos-luz · ${cost} deutério`,
        poor: G.S.ship.fuel < cost,
      });
    }
    return rows;
  },

  // ---- Painel ----
  open() {
    if (!Space3D.active || G.mode !== 'play') return UI.toast('A navegação funciona no espaço.', 'info');
    if (Space3D.s.jump || Space3D.s.elev) return;
    this.rows = this.buildRows();
    const tg = Space3D.s.target;
    const ti = this.rows.findIndex(r => r.kind === 'body' && r.b === tg);
    this.sel = ti >= 0 ? ti : 0;
    const firstJump = this.rows.findIndex(r => r.kind === 'jump');
    const row = (r, i) => `${i === firstJump ? `<div class="nav-sec">Outras estrelas · salto (B) até ${NAV_SCAN_R * SECTOR_LY} anos-luz</div>` : ''}
      <button class="nav-row${r.civ ? ' civ' : ''}${r.poor ? ' poor' : ''}" data-nav="${i}">
        <span class="nav-ic">${r.ic}</span>
        <span class="nav-main"><b>${escapeHtml(r.name)}</b><small>${escapeHtml(r.sub)}</small></span>
        <span class="nav-d">${escapeHtml(r.dist)}</span>
      </button>`;
    const star = Space3D.sec.star;
    const body = `<div class="nav">
      <div class="nav-sec">Neste sistema · ${escapeHtml(star ? `${star.name} (${star.type.label})` : 'espaço vazio')}</div>
      ${this.rows.length && this.rows[0].kind === 'body' ? '' : '<p class="muted">Nada para visitar aqui. Escolha outra estrela abaixo.</p>'}
      ${this.rows.map(row).join('')}
      <p class="muted nav-help">Clique num destino para ir com o piloto automático. Mexer no manche devolve o controle. ▲ marca elevadores espaciais.</p>
    </div>`;
    UI.dialog({
      kicker: 'Computador de navegação', title: 'Para onde vamos?', body,
      buttons: [
        { label: 'Ir (piloto automático)', primary: true, action: () => this.go(this.sel) },
        { label: 'Só marcar como alvo', action: () => this.go(this.sel, true) },
        { label: 'Fechar' },
      ],
      onClose: () => { this.isOpen = false; },
    });
    this.isOpen = true;
    this.paint();
    // o diálogo foca o botão do rodapé: volta a lista para o topo depois disso
    setTimeout(() => { const pn = document.querySelector('#dialog .panel'); if (pn) pn.scrollTop = 0; this.paint(); }, 60);
  },

  paint() {
    const els = document.querySelectorAll('#dlg-body .nav-row');
    els.forEach((el, i) => el.classList.toggle('sel', i === this.sel));
    els[this.sel]?.scrollIntoView({ block: 'nearest' });
  },

  move(k) {
    if (!this.rows.length) return;
    this.sel = (this.sel + k + this.rows.length) % this.rows.length;
    this.paint();
    Sfx.click && Sfx.click();
  },

  go(i, onlyTarget) {
    const r = this.rows[i];
    if (!r) return;
    const s = Space3D.s;
    if (r.kind === 'body') {
      s.target = r.b;
      if (onlyTarget) { this.auto = null; UI.toast(`Alvo: ${this.bodyName(r.b)}.`, 'info'); return; }
      this.engage({ b: r.b });
    } else {
      G.S.jumpTarget = { sx: r.v.sx, sy: r.v.sy };
      if (onlyTarget) { this.auto = null; UI.toast(`Destino de salto: ${r.v.star.name}. Afaste-se das massas e aperte B.`, 'info'); return; }
      if (r.poor) return UI.toast(`O salto até ${r.v.star.name} precisa de ${r.cost} de deutério.`, 'bad');
      this.engage({ jump: { sx: r.v.sx, sy: r.v.sy }, then: r.v.civP ? r.v.civP.id : null, name: r.v.star.name });
    }
  },

  engage(a) {
    this.auto = Object.assign({ phase: 'alinhando' }, a);
    const name = a.b ? this.bodyName(a.b) : a.name;
    UI.toast(`Piloto automático: rumo a ${name}. Mexa no manche para assumir.`, 'ok');
    if (typeof Audio2 !== 'undefined' && Audio2.say) Audio2.say('Piloto automático ativado.', 'auto');
  },

  // Z: liga/desliga o piloto automático até o alvo atual
  toggle() {
    if (!Space3D.active) return;
    if (this.auto) return this.cancel('Piloto automático desligado.');
    const s = Space3D.s;
    if (!s.target) s.target = this.suggest();
    if (!s.target) return UI.toast('Nenhum destino neste sistema: abra a navegação (Tab).', 'info');
    this.engage({ b: s.target });
  },

  cancel(msg) {
    if (!this.auto) return;
    this.auto = null;
    this.want = null;
    if (msg) UI.toast(msg, 'info');
  },

  // Depois de um salto do piloto: escolhe o destino no sistema novo e segue
  onArrive() {
    const a = this.auto;
    if (!a || !a.jump) { Space3D.s.target = this.suggest(); return; }
    const bs = Space3D.bodies;
    let b = null;
    if (a.then) b = bs.find(x => x.kind === 'elevator' && x.ref.planet.id === a.then) || bs.find(x => x.kind === 'planet' && x.ref.id === a.then);
    b = b || this.suggest();
    Space3D.s.target = b;
    if (b) { this.auto = { b, phase: 'alinhando' }; UI.toast(`Piloto automático: seguindo para ${this.bodyName(b)}.`, 'ok'); }
    else this.auto = null;
  },

  // ---- Piloto automático (chamado pelo Space3D.update a cada quadro) ----
  pilot(dt, c, nm) {
    const S3 = Space3D, s = S3.s, A = this.auto;
    this.want = null;
    if (!A || s.elev || s.jump) return;
    if (G.modal) return;
    if (c.steering || c.rolling) { this.lastCancel = JSON.stringify(c); return this.cancel('Piloto automático desligado: você assumiu o controle.'); }
    const w = s.warp, T = THREE;
    S3.axes();

    if (A.jump) {
      const jd = new T.Vector3(A.jump.sx - S3.sec.sx, 0.05, A.jump.sy - S3.sec.sy).normalize();
      const dir = this.avoid(s.P, new T.Vector3().copy(s.P).addScaledVector(jd, 1e12), null);
      this.want = dir;
      if (nm.b && nm.d < 2e8 && nm.b.kind !== 'field') {
        if (w.on || w.spool > 0) { w.thr = 1; A.phase = 'saindo do poço gravitacional'; return; }
        A.phase = 'saindo do poço gravitacional';
        this.cruise(dt, c, nm, dir, null);
      } else {
        A.phase = 'salto';
        S3.startJump();
        if (!s.jump) this.cancel();
      }
      return;
    }

    const b = A.b;
    if (!S3.bodies.includes(b)) return this.cancel();
    s.target = b;
    const d = s.P.distanceTo(b.pos);
    const left = d - this.arriveDist(b);
    // contorna planetas, luas e a estrela que estiverem no caminho
    const dir = this.avoid(s.P, b.pos, b);
    this.want = dir;
    if (w.on || w.spool > 0) { w.thr = 1; A.phase = 'em dobra'; return; }
    if (left > NAV_WARP_MIN) { this.cruise(dt, c, nm, dir, b); return; }

    // Aproximação final com os retrofoguetes: chega parado
    A.phase = 'aproximação';
    const vmax = Math.min(20000, Math.sqrt(2 * NAV_ACC * Math.max(0, left)));
    const dv = S3.v4.copy(dir).multiplyScalar(vmax).sub(s.V);
    const dl = dv.length();
    if (dl > 1e-3) s.V.addScaledVector(dv, Math.min(dl, NAV_ACC * dt) / dl);
    c.thrust = c.brake = c.boost = false;
    G.S.ship.fuel = Math.max(0, G.S.ship.fuel - 0.015 * dt);
    if (left < 400 && s.V.length() < 60) this.arrive(b);
  },

  // Direção segura até T: se um corpo estiver no caminho, mira um ponto ao lado dele
  avoid(P, Tp, skip) {
    const T = THREE, L = P.distanceTo(Tp);
    const u = new T.Vector3().subVectors(Tp, P).divideScalar(L || 1);
    let best = null, bt = Infinity;
    for (const o of Space3D.bodies) {
      if (o === skip || !['star', 'planet', 'moon'].includes(o.kind)) continue;
      const rr = o.kind === 'star' ? o.r * 3 : o.r * 1.3 + 60000;
      // destino em órbita deste corpo e nave já perto: segue reto (o desvio levaria para longe do destino)
      if (Tp.distanceTo(o.pos) < rr * 2 && P.distanceTo(Tp) < rr * 1.2) continue;
      const t = new T.Vector3().subVectors(o.pos, P).dot(u);
      if (t < -rr || t > L) continue;
      const cl = new T.Vector3().copy(P).addScaledVector(u, Math.max(0, t));
      if (cl.distanceTo(o.pos) < rr && t < bt) { bt = t; best = { o, rr, cl }; }
    }
    if (!best) return u;
    const side = new T.Vector3().subVectors(best.cl, best.o.pos);
    if (side.lengthSq() < 1) side.set(0, 1, 0).cross(u);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    const wp = new T.Vector3().copy(best.o.pos).addScaledVector(side.normalize(), best.rr * 1.6);
    return wp.sub(P).normalize();
  },

  // Longe: alinha e liga a dobra (ou sai da zona de massa no impulso)
  cruise(dt, c, nm, dir, b) {
    const S3 = Space3D, s = S3.s, A = this.auto;
    const err = Math.acos(clamp(S3.f.dot(dir), -1, 1));
    const locked = nm.b && nm.d < S3.massLock(nm.b);
    c.thrust = c.brake = c.boost = false;
    if (err > 0.08) {
      if (A.phase !== 'saindo do poço gravitacional') A.phase = 'alinhando';
      // freia de leve enquanto gira
      const sp = s.V.length();
      if (sp > 1) s.V.multiplyScalar(Math.max(0, 1 - Math.min(1, 60 * dt / sp)));
      return;
    }
    if (locked && nm.b !== b) {
      A.phase = 'saindo da zona de massa';
      // impulso para frente até a dobra poder ligar
      const vd = S3.v4.copy(dir).multiplyScalar(4000).sub(s.V);
      const dl = vd.length();
      if (dl > 1e-3) s.V.addScaledVector(vd, Math.min(dl, NAV_ACC * 2 * dt) / dl);
      return;
    }
    if (G.S.ship.fuel < 1) { this.cancel('Sem deutério para a dobra.'); return; }
    A.phase = 'ligando a dobra';
    S3.toggleWarp();
  },

  arrive(b) {
    const s = Space3D.s;
    s.V.set(0, 0, 0);
    this.auto = null;
    this.want = null;
    const n = this.bodyName(b);
    const msg = {
      station: `Chegamos a ${n}. Aperte F para atracar.`,
      elevator: `Terminal do elevador. Aperte F para atracar e descer pelo cabo até ${b.planetB ? b.planetB.ref.name : 'a superfície'}.`,
      planet: b.ref.typeKey === 'gasoso' ? `Órbita de ${n}. Gigantes gasosos não têm onde pousar.` : `Órbita de ${n}. Segure Y para apontar para o planeta e W para descer: a reentrada é com você.`,
      monolith: 'Monólito à frente. Segure E para decifrar.',
      wreck: 'Destroços à frente. Segure E para vasculhar.',
      field: 'Cinturão de asteroides. Laser (Espaço) para minerar.',
    }[b.kind] || `Chegamos: ${n}.`;
    UI.toast(msg, 'ok');
    if (typeof Audio2 !== 'undefined' && Audio2.say) Audio2.say('Destino alcançado.', 'arrive');
  },

  // Texto para o HUD
  status() {
    const A = this.auto;
    if (!A) return null;
    return `PILOTO AUTOMÁTICO · ${(A.b ? this.bodyName(A.b) : A.name).toUpperCase().slice(0, 22)} · ${A.phase.toUpperCase()}`;
  },
};

// Cliques na lista de destinos
document.addEventListener('click', e => {
  const r = e.target.closest && e.target.closest('#dlg-body [data-nav]');
  if (!r || !Nav.isOpen) return;
  const i = +r.dataset.nav;
  Nav.sel = i;
  UI.closeModal();
  Nav.go(i);
});
