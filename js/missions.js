'use strict';
// Sistema de contratos e missões da Guilda dos Postos: expedições planetárias,
// caça a hostis, entregas urgentes, encomendas de minério, resgate de caixa-preta e cartografia.

const MISSION_MAX = 4;

const MISSION_KINDS = {
  expedition: { label: 'Expedição Planetária', badge: 'CAMPO', color: '#7be3a0', rgb: '123,227,160' },
  bounty: { label: 'Patrulha & Caça', badge: 'COMBATE', color: '#ff5d4f', rgb: '255,93,79' },
  delivery: { label: 'Carga Urgente', badge: 'ROTA', color: '#ffb547', rgb: '255,181,71' },
  mining: { label: 'Remessa Mineral', badge: 'MINÉRIO', color: '#6fe3ff', rgb: '111,227,255' },
  salvage: { label: 'Caixa-Preta', badge: 'RESGATE', color: '#b48cff', rgb: '180,140,255' },
  survey: { label: 'Cartografia Estelar', badge: 'SCAN', color: '#7fd4c9', rgb: '127,212,201' },
};

const Missions = {
  // Gera o quadro determinístico de contratos disponíveis numa estação.
  boardFor(st) {
    if (!G.S || !G.world) return [];
    const [sx0, sy0] = G.world.sectorOf(st.star ? st.star.x : st.x, st.star ? st.star.y : st.y);
    const epoch = Math.floor(G.S.time / 420);
    const rng = makeRng(hash32(G.S.seed, sx0, sy0, epoch, 8819));
    const dHome = Math.hypot(sx0, sy0);
    const rankMult = 1 + Math.min(0.6, (G.S.rep || 0) / 1800);
    const out = [];
    const usedIds = new Set([
      ...G.S.missions.map(m => m.id),
      ...Object.keys(G.S.doneMissions || {}),
    ]);

    const tryPush = m => {
      if (!m || usedIds.has(m.id)) return false;
      if (out.some(x => x.kind === m.kind && x.sx === m.sx && x.sy === m.sy)) return false;
      usedIds.add(m.id);
      out.push(m);
      return true;
    };

    // 1. Expedição Planetária (pousar e recuperar sonda científica em solo)
    tryPush(this.genExpedition(rng, st, sx0, sy0, epoch, rankMult));
    // 2. Caça a Drones / Corsários
    tryPush(this.genBounty(rng, st, sx0, sy0, epoch, dHome, rankMult));
    // 3. Remessa de Mineração
    tryPush(this.genMining(rng, st, sx0, sy0, epoch, dHome, rankMult));
    // 4. Resgate de Caixa-Preta ou Entrega Urgente
    if (!tryPush(this.genDelivery(rng, st, sx0, sy0, epoch, rankMult))) {
      tryPush(this.genSalvage(rng, st, sx0, sy0, epoch, rankMult));
    } else {
      tryPush(this.genSalvage(rng, st, sx0, sy0, epoch, rankMult));
    }
    // 5. Cartografia de Sistema
    tryPush(this.genSurvey(rng, st, sx0, sy0, epoch, rankMult));

    return out.slice(0, 5);
  },

  // Oferta personalizada de um NPC no convés da estação.
  npcOffer(st, role, npcName) {
    const board = this.boardFor(st);
    if (!board.length) return null;
    const pref = {
      comandante: ['bounty', 'survey', 'expedition'],
      botanico: ['expedition', 'survey'],
      mecânico: ['mining', 'salvage'],
      agente: ['delivery', 'bounty', 'salvage'],
      controlador: ['delivery', 'bounty'],
      piloto: ['salvage', 'delivery', 'bounty'],
    }[role] || ['expedition', 'mining'];
    for (const k of pref) {
      const m = board.find(x => x.kind === k);
      if (m) return { ...m, patron: npcName };
    }
    return { ...board[0], patron: npcName };
  },

  findNearby(rng, sx0, sy0, minR, maxR, pred) {
    for (let tries = 0; tries < 36; tries++) {
      const dx = rng.int(-maxR, maxR), dy = rng.int(-maxR, maxR);
      const d = Math.hypot(dx, dy);
      if (d < minR || d > maxR) continue;
      const sec = G.world.peekSector(sx0 + dx, sy0 + dy);
      if (pred(sec, dx, dy)) return sec;
    }
    return null;
  },

  genExpedition(rng, st, sx0, sy0, epoch, mult) {
    const sec = this.findNearby(rng, sx0, sy0, 0, 3, s => s.planets.some(p => p.typeKey !== 'gasoso'));
    if (!sec) return null;
    const candidates = sec.planets.filter(p => p.typeKey !== 'gasoso');
    const p = rng.pick(candidates);
    const distUA = Math.max(0.6, Math.hypot(sec.sx - sx0, sec.sy - sy0));
    const rewardCr = Math.round((340 + distUA * 140 + p.type.value * 0.9) * mult);
    const rewardRep = Math.round(45 + distUA * 14);
    const themes = [
      `Uma sonda atmosférica da Guilda perdeu contato após pousar em ${p.name}. Pouse no mundo e recupere o módulo de telemetria em solo.`,
      `O laboratório orbital solicita dados geológicos in loco de ${p.name} (sistema ${sec.star.name}). Desça à superfície e resgate a cápsula experimental.`,
      `Sinais anômalos foram captados na superfície de ${p.name}. Faça o reconhecimento orbital, pouse perto do transmissor e extraia os registros.`,
    ];
    return {
      id: `ms:exp:${sx0},${sy0}:${epoch}:${p.id}`,
      kind: 'expedition',
      title: `Sonda Perdida em ${p.name}`,
      desc: rng.pick(themes),
      originId: st.id, originName: st.name,
      sx: sec.sx, sy: sec.sy,
      planetId: p.id, planetName: p.name, planetClass: p.type.label, starName: sec.star.name,
      probeDone: false,
      rewardCr, rewardRep, rewardData: 160,
    };
  },

  genBounty(rng, st, sx0, sy0, epoch, dHome, mult) {
    const sec = this.findNearby(rng, sx0, sy0, 1, 3, s => !(s.sx === 0 && s.sy === 0) && !(s.sx === G.world.farol.sx && s.sy === G.world.farol.sy));
    if (!sec) return null;
    const distUA = Math.hypot(sec.sx - sx0, sec.sy - sy0);
    const goal = rng.int(3, 5);
    const ang = rng.range(0, TAU), rr = sec.star ? rng.range(1600, 2700) : rng.range(400, 1400);
    const tx = Math.round((sec.star ? sec.star.x : sec.cx) + Math.cos(ang) * rr);
    const ty = Math.round((sec.star ? sec.star.y : sec.cy) + Math.sin(ang) * rr);
    const gang = rng.pick(['Enxame Vigia', 'Esquadrão Ferrugem', 'Sentinelas Errantes', 'Corsários do Vazio', 'Matilha Cobalto']);
    const rewardCr = Math.round((380 + goal * 75 + distUA * 120 + dHome * 25) * mult);
    const rewardRep = Math.round(50 + goal * 8);
    return {
      id: `ms:bnt:${sx0},${sy0}:${epoch}:${sec.sx},${sec.sy}`,
      kind: 'bounty',
      title: `Neutralizar ${gang}`,
      desc: `Hostis da facção ${gang} estão atacando cargueiros no setor ${sec.sx} · ${sec.sy}${sec.star ? ` (${sec.star.name})` : ''}. Elimine ${goal} unidades na zona demarcada.`,
      originId: st.id, originName: st.name,
      sx: sec.sx, sy: sec.sy, tx, ty,
      goal, progress: 0,
      rewardCr, rewardRep, rewardData: 0,
    };
  },

  genMining(rng, st, sx0, sy0, epoch, dHome, mult) {
    const pool = [['ferro', 4], ['gelo', 4], ['titanio', 5], ['platina', dHome >= 1 ? 3 : 1], ['vazio', dHome >= 2.5 ? 2 : 0]].filter(x => x[1] > 0);
    const ore = rng.weighted(pool);
    const qty = ore === 'vazio' ? rng.int(2, 4) : ore === 'platina' ? rng.int(3, 6) : rng.int(5, 9);
    const unitBase = ORES[ore].price;
    const rewardCr = Math.round(qty * unitBase * 2.35 * mult + 140);
    const rewardRep = Math.round(35 + qty * (ore === 'vazio' ? 16 : 5));
    return {
      id: `ms:min:${sx0},${sy0}:${epoch}:${ore}`,
      kind: 'mining',
      title: `Encomenda: ${qty}× ${ORES[ore].label}`,
      desc: `As oficinas de ${st.name} precisam de ${qty} unidades de ${ORES[ore].label} para reparos estruturais. Entregue a carga em qualquer estação da Guilda (+15% em ${st.name}).`,
      originId: st.id, originName: st.name,
      sx: sx0, sy: sy0,
      ore, qty,
      rewardCr, rewardRep, rewardData: 0,
    };
  },

  genDelivery(rng, st, sx0, sy0, epoch, mult) {
    const sec = this.findNearby(rng, sx0, sy0, 1, 5, s => s.stations.length > 0 && s.stations[0].id !== st.id);
    if (!sec) return null;
    const dest = sec.stations[0];
    const distUA = Math.hypot(sec.sx - sx0, sec.sy - sy0);
    const cargoItem = rng.pick(['Células Criogênicas', 'Peças de Reator', 'Vacinas Sintéticas', 'Módulos Ópticos', 'Correio Diplomático']);
    const rewardCr = Math.round((290 + distUA * 145) * mult);
    const rewardRep = Math.round(40 + distUA * 12);
    return {
      id: `ms:del:${sx0},${sy0}:${epoch}:${dest.id}`,
      kind: 'delivery',
      title: `Levar ${cargoItem} a ${dest.name}`,
      desc: `Transporte um lote lacrado de ${cargoItem} até ${dest.name}, no setor ${sec.sx} · ${sec.sy} (${fmtNum(distUA, 1)} UA). Bônus de pontualidade para entrega rápida.`,
      originId: st.id, originName: st.name,
      destStationId: dest.id, destStationName: dest.name,
      cargoItem,
      sx: sec.sx, sy: sec.sy,
      timeLimit: Math.round(110 + distUA * 65),
      bonusCr: Math.round(120 + distUA * 45),
      rewardCr, rewardRep, rewardData: 0,
    };
  },

  genSalvage(rng, st, sx0, sy0, epoch, mult) {
    const sec = this.findNearby(rng, sx0, sy0, 1, 4, s => !(s.sx === 0 && s.sy === 0) && !(s.sx === G.world.farol.sx && s.sy === G.world.farol.sy));
    if (!sec) return null;
    const distUA = Math.hypot(sec.sx - sx0, sec.sy - sy0);
    const ang = rng.range(0, TAU), rr = sec.star ? rng.range(1800, 2950) : rng.range(500, 1800);
    const tx = Math.round((sec.star ? sec.star.x : sec.cx) + Math.cos(ang) * rr);
    const ty = Math.round((sec.star ? sec.star.y : sec.cy) + Math.sin(ang) * rr);
    const shipName = `${rng.pick(['Cargueiro', 'Batedor', 'Corveta', 'Transporte'])} ${genName(rng)}`;
    const wreckId = `mw:${sx0},${sy0}:${epoch}:${sec.sx},${sec.sy}`;
    const rewardCr = Math.round((350 + distUA * 135) * mult);
    const rewardRep = Math.round(45 + distUA * 12);
    return {
      id: `ms:slv:${sx0},${sy0}:${epoch}:${sec.sx},${sec.sy}`,
      kind: 'salvage',
      title: `Caixa-Preta: ${shipName}`,
      desc: `O ${shipName} emitiu um pedido de socorro no setor ${sec.sx} · ${sec.sy}. Escaneie o casco à deriva para extrair a caixa-preta e traga-a a uma estação da Guilda.`,
      originId: st.id, originName: st.name,
      sx: sec.sx, sy: sec.sy, tx, ty,
      wreckId, shipName, loreIdx: rng.int(0, LORE.length - 1),
      hasBox: false,
      rewardCr, rewardRep, rewardData: 90,
    };
  },

  genSurvey(rng, st, sx0, sy0, epoch, mult) {
    const sec = this.findNearby(rng, sx0, sy0, 1, 4, s => s.star && !s.star.type.blackhole && s.planets.length >= 2 && s.planets.some(p => !G.S.scanned[p.id]));
    if (!sec) return null;
    const targetIds = [sec.star.id, ...sec.planets.map(p => p.id)];
    const distUA = Math.hypot(sec.sx - sx0, sec.sy - sy0);
    const rewardCr = Math.round((260 + targetIds.length * 70 + distUA * 100) * mult);
    const rewardRep = Math.round(40 + targetIds.length * 8);
    return {
      id: `ms:srv:${sx0},${sy0}:${epoch}:${sec.sx},${sec.sy}`,
      kind: 'survey',
      title: `Cartografar Sistema ${sec.star.name}`,
      desc: `Realize o levantamento orbital completo do sistema ${sec.star.name} (setor ${sec.sx} · ${sec.sy}): catalogue a estrela e todos os ${sec.planets.length} planetas.`,
      originId: st.id, originName: st.name,
      sx: sec.sx, sy: sec.sy,
      starName: sec.star.name,
      targetIds,
      rewardCr, rewardRep, rewardData: 120,
    };
  },

  // ---- Ciclo de vida das missões ----
  accept(m) {
    const S = G.S;
    if (!S) return false;
    if (S.missions.some(x => x.id === m.id)) {
      UI.toast('Esta missão já está ativa no seu painel.', 'info');
      return false;
    }
    if (S.missions.length >= MISSION_MAX) {
      UI.toast(`Limite de ${MISSION_MAX} missões ativas atingido. Conclua ou abandone uma antes.`, 'bad');
      Sfx.deny();
      return false;
    }
    const copy = JSON.parse(JSON.stringify(m));
    copy.acceptedAt = S.time;
    if (copy.timeLimit) copy.bonusUntil = S.time + copy.timeLimit;
    S.missions.push(copy);
    S.trackedMission = copy.id;
    this.syncAllLoaded();
    // Verifica se o levantamento já tinha partes escaneadas
    this.checkSurveys();
    Sfx.buy();
    UI.toast(`Missão aceita: ${copy.title}.`, 'ok');
    writeSave();
    return true;
  },

  abandon(id) {
    const S = G.S;
    const idx = S.missions.findIndex(m => m.id === id);
    if (idx < 0) return;
    const [m] = S.missions.splice(idx, 1);
    if (S.trackedMission === id) S.trackedMission = S.missions[0]?.id || null;
    UI.toast(`Contrato cancelado: ${m.title}.`, 'info');
    writeSave();
  },

  track(id) {
    if (!G.S) return;
    if (id === '__objective__') {
      G.S.trackedMission = null;
    } else {
      G.S.trackedMission = G.S.trackedMission === id ? null : id;
    }
    Sfx.click();
    const m = this.tracked();
    UI.toast(m ? `Rastreando missão: ${m.title}` : 'Rastreando objetivo principal: Sinal do Farol.', 'info');
    if (G.mode === 'play' && !G.surface && !G.deck) {
      UI.updateObjective();
      UI.updateMissionHud();
    }
    writeSave();
  },

  cycleTrack() {
    if (!G.S || !G.S.missions.length) {
      UI.toast('Nenhuma missão secundária ativa. Visite o quadro de contratos numa estação.', 'info');
      return;
    }
    const list = [null, ...G.S.missions.map(m => m.id)];
    const cur = list.indexOf(G.S.trackedMission);
    const next = list[(cur + 1) % list.length];
    G.S.trackedMission = next;
    Sfx.click();
    const m = this.tracked();
    UI.toast(m ? `Bússola apontada para: ${m.title}` : 'Bússola apontada para: Sinal do Farol', 'info');
    if (G.mode === 'play' && !G.surface && !G.deck) {
      UI.updateObjective();
      UI.updateMissionHud();
    }
  },

  tracked() {
    if (!G.S || !G.S.trackedMission) return null;
    const m = G.S.missions.find(x => x.id === G.S.trackedMission);
    if (!m) { G.S.trackedMission = null; return null; }
    return m;
  },

  complete(m, extraCr = 0, note = '') {
    const S = G.S;
    const idx = S.missions.findIndex(x => x.id === m.id);
    if (idx >= 0) S.missions.splice(idx, 1);
    S.doneMissions[m.id] = true;
    S.stats.missions = (S.stats.missions || 0) + 1;
    const totalCr = m.rewardCr + extraCr;
    const prevRank = guildRank(S.rep || 0).title;
    S.credits += totalCr;
    S.rep = (S.rep || 0) + (m.rewardRep || 40);
    if (m.rewardData) S.data += m.rewardData;
    const newRank = guildRank(S.rep).title;
    if (S.trackedMission === m.id) S.trackedMission = S.missions[0]?.id || null;
    Sfx.missionOk();
    Cloud.event(`O piloto da Andorinha cumpriu o contrato "${m.title}" para a Guilda.`, 'guilda');
    UI.toast(`Missão cumprida: ${m.title}! +${fmtInt(totalCr)} cr · +${m.rewardRep} Rep${note ? ` (${note})` : ''}`, 'ok');
    if (newRank !== prevRank) {
      UI.toast(`Promoção na Guilda: agora você é ${newRank}!`, 'ok');
    }
    writeSave();
  },

  // ---- Sincronização de entidades de missão nos setores ----
  syncAllLoaded() {
    if (!G.world || !G.S) return;
    for (const sec of G.world.loaded()) this.syncSector(sec);
  },

  syncSector(sec) {
    if (!G.S || !G.S.missions) return;
    for (const m of G.S.missions) {
      if (m.sx !== sec.sx || m.sy !== sec.sy) continue;
      if (m.kind === 'bounty') {
        const alive = sec.drones.filter(d => d.missionId === m.id).length;
        const need = Math.max(0, (m.goal - m.progress) - alive);
        if (need > 0) {
          const rng = makeRng(hash32(strHash(m.id), 91));
          const tier = 1.5 + Math.hypot(sec.sx, sec.sy) * 0.35;
          for (let i = 0; i < need; i++) {
            const d = G.world.makeDrone(rng, m.tx, m.ty, 260, tier);
            d.missionId = m.id;
            if (i === 0 && !sec.drones.some(x => x.missionId === m.id && x.elite)) {
              d.elite = true;
              d.hp = Math.round(d.hp * 1.9);
              d.maxHp = d.hp;
              d.dmg = Math.round(d.dmg * 1.35);
              d.speed *= 1.12;
            }
            sec.drones.push(d);
          }
          // Se o setor já estiver construído em 3D, nada extra é preciso: drones usam pool dinâmico.
        }
      } else if (m.kind === 'salvage' && !m.hasBox) {
        if (!sec.anomalies.some(a => a.id === m.wreckId)) {
          const w = {
            kind: 'wreck', id: m.wreckId, missionId: m.id,
            x: m.tx, y: m.ty, r: 52, rot: 0.85,
            name: m.shipName, lore: m.loreIdx,
            loot: { credits: 85, fuel: 22, ore: 'titanio', oreN: 3 },
          };
          sec.anomalies.push(w);
          const g = R3.groups?.get(sec.key);
          if (g) g.anomalies.push(R3.buildAnomaly(w, g.group));
        }
      }
    }
  },

  // ---- Ganchos de eventos de jogo ----
  onDroneKilled(d) {
    if (!G.S || !d.missionId) return;
    const m = G.S.missions.find(x => x.id === d.missionId);
    if (!m) return;
    m.progress = Math.min(m.goal, (m.progress || 0) + 1);
    if (m.progress >= m.goal) {
      this.complete(m, 0, 'Transmissão hiper-relé');
    } else {
      UI.toast(`${m.title}: ${m.progress}/${m.goal} hostis abatidos.`, 'info');
    }
  },

  onScan(t) {
    if (!G.S) return;
    for (const m of [...G.S.missions]) {
      if (m.kind === 'salvage' && t.id === m.wreckId && !m.hasBox) {
        m.hasBox = true;
        UI.toast(`Caixa-preta do ${m.shipName} recuperada! Entregue-a em qualquer estação da Guilda.`, 'ok');
        writeSave();
      } else if (m.kind === 'expedition' && t.id === m.planetId) {
        UI.toast(`Alvo de expedição catalogado! Agora pouse em ${m.planetName} para resgatar a sonda.`, 'info');
      }
    }
    this.checkSurveys();
  },

  checkSurveys() {
    if (!G.S) return;
    for (const m of [...G.S.missions]) {
      if (m.kind !== 'survey') continue;
      if (m.targetIds.every(id => G.S.scanned[id])) {
        this.complete(m, 0, 'Cartografia transmitida');
      }
    }
  },

  planetMissionFor(p) {
    if (!G.S) return null;
    return G.S.missions.find(m => m.kind === 'expedition' && m.planetId === p.id && !m.probeDone) || null;
  },

  onProbeRecovered(missionId) {
    if (!G.S) return;
    const m = G.S.missions.find(x => x.id === missionId);
    if (!m) return;
    m.probeDone = true;
    const entry = {
      id: `probe:${m.id}`, kind: 'lore',
      name: `Telemetria: ${m.planetName}`,
      sub: `Expedição da Guilda · Sistema ${m.starName}`,
      color: '#7be3a0',
      sector: [m.sx, m.sy],
      value: m.rewardData || 160,
      text: `Os sensores de superfície registraram microvibrações harmônicas sob a crosta de ${m.planetName}, sincronizadas com a portadora distante do Farol.`,
      facts: [['Contrato', m.title], ['Contratante', m.originName], ['Recompensa', `${fmtInt(m.rewardCr)} cr`]],
    };
    G.S.log.unshift({ ...entry, t: G.S.time });
    this.complete(m, 0, 'Telemetria enviada');
  },

  onDockStation(st) {
    if (!G.S || !st) return;
    for (const m of [...G.S.missions]) {
      if (m.kind === 'delivery' && m.destStationId === st.id) {
        const fast = m.bonusUntil && G.S.time <= m.bonusUntil;
        this.complete(m, fast ? (m.bonusCr || 0) : 0, fast ? 'Bônus de pontualidade!' : 'Carga entregue');
      } else if (m.kind === 'salvage' && m.hasBox) {
        this.complete(m, 0, `Caixa-preta entregue em ${st.name}`);
      }
    }
  },

  canTurnInMining(m) {
    return m.kind === 'mining' && (G.S?.cargo[m.ore] || 0) >= m.qty;
  },

  turnInMining(id, st) {
    const S = G.S;
    const m = S?.missions.find(x => x.id === id);
    if (!m || !this.canTurnInMining(m)) { Sfx.deny(); return false; }
    S.cargo[m.ore] -= m.qty;
    if (S.cargo[m.ore] <= 0) delete S.cargo[m.ore];
    const isOrigin = st && st.id === m.originId;
    const bonus = isOrigin ? Math.round(m.rewardCr * 0.15) : 0;
    this.complete(m, bonus, isOrigin ? 'Bônus de origem +15%' : 'Remessa entregue');
    return true;
  },

  // Texto curto de progresso de uma missão.
  statusText(m) {
    const S = G.S;
    if (m.kind === 'bounty') return `${m.progress || 0}/${m.goal} hostis neutralizados`;
    if (m.kind === 'mining') {
      const have = Math.min(m.qty, S?.cargo[m.ore] || 0);
      return `${have}/${m.qty} ${ORES[m.ore].label} no porão`;
    }
    if (m.kind === 'delivery') {
      const rem = m.bonusUntil ? Math.max(0, Math.ceil(m.bonusUntil - S.time)) : 0;
      return rem > 0 ? `Destino: ${m.destStationName} (bônus: ${rem}s)` : `Destino: ${m.destStationName}`;
    }
    if (m.kind === 'salvage') return m.hasBox ? 'Caixa-preta a bordo · Entregue num posto' : `Localizar ${m.shipName} (${m.sx}·${m.sy})`;
    if (m.kind === 'survey') {
      const done = m.targetIds.filter(id => S?.scanned[id]).length;
      return `${done}/${m.targetIds.length} corpos catalogados`;
    }
    if (m.kind === 'expedition') {
      if (!S?.scanned[m.planetId]) return `Escanear e pousar em ${m.planetName}`;
      return `Pousar em ${m.planetName} e resgatar sonda`;
    }
    return '';
  },

  // Posição espacial alvo da missão para bússola, radar e mapa estelar.
  targetPos(m) {
    if (!m || !G.world || !G.S) return null;
    const meta = MISSION_KINDS[m.kind];
    if (m.kind === 'mining' || (m.kind === 'salvage' && m.hasBox)) {
      // Aponta para a estação conhecida mais próxima (ou a última visitada / origem)
      let bestSt = null, bestD = Infinity;
      const sh = G.S.ship;
      for (const sec of G.world.loaded()) {
        for (const st of sec.stations) {
          const [x, y] = G.world.planetPos(st, G.S.time);
          const d = dist(sh.x, sh.y, x, y);
          if (d < bestD) { bestD = d; bestSt = { x, y, sx: sec.sx, sy: sec.sy, label: st.name }; }
        }
      }
      if (bestSt && (m.kind === 'salvage' || this.canTurnInMining(m))) {
        return { ...bestSt, color: meta.color, rgb: meta.rgb, title: m.title };
      }
      if (m.kind === 'mining') {
        return { x: m.sx * SECTOR, y: m.sy * SECTOR, sx: m.sx, sy: m.sy, label: `Minerar ${ORES[m.ore].label}`, color: meta.color, rgb: meta.rgb, title: m.title };
      }
      const ls = G.S.lastStation || { sx: 0, sy: 0 };
      return { x: ls.sx * SECTOR, y: ls.sy * SECTOR, sx: ls.sx, sy: ls.sy, label: 'Posto da Guilda', color: meta.color, rgb: meta.rgb, title: m.title };
    }
    if (m.kind === 'bounty' || m.kind === 'salvage') {
      return { x: m.tx, y: m.ty, sx: m.sx, sy: m.sy, label: m.title, color: meta.color, rgb: meta.rgb, title: m.title };
    }
    const sec = G.world.peekSector(m.sx, m.sy);
    if (m.kind === 'expedition') {
      const p = sec.planets.find(x => x.id === m.planetId);
      if (p) {
        const [x, y] = G.world.planetPos(p, G.S.time);
        return { x, y, sx: m.sx, sy: m.sy, label: p.name, color: meta.color, rgb: meta.rgb, title: m.title };
      }
    }
    if (m.kind === 'delivery' && sec.stations[0]) {
      const [x, y] = G.world.planetPos(sec.stations[0], G.S.time);
      return { x, y, sx: m.sx, sy: m.sy, label: m.destStationName, color: meta.color, rgb: meta.rgb, title: m.title };
    }
    if (sec.star) {
      return { x: sec.star.x, y: sec.star.y, sx: m.sx, sy: m.sy, label: sec.star.name, color: meta.color, rgb: meta.rgb, title: m.title };
    }
    return { x: m.sx * SECTOR, y: m.sy * SECTOR, sx: m.sx, sy: m.sy, label: m.title, color: meta.color, rgb: meta.rgb, title: m.title };
  },
};
