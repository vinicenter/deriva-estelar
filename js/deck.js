'use strict';
// Megaestação Orbital 3D caminhável:
// • Grande Hangar Espacial (4 docas, escudo magnético de contenção e naves NPC pousando e decolando ao vivo)
// • 4 Corredores pressurizados com arcos iluminados, janelas para o espaço e placas de setor
// • Átrio Central sob grande cúpula geodésica, Ala Leste (Mercado & Oficina), Ala Oeste (Cantina Panorâmica & Contratos)
// • Biodomo Hidropônico Norte com flora bioluminescente
// • 2º Andar (h = 5.6 m): Anel de Comando, Alojamentos, Passarela Aérea Sul e Torre de Controle de Voo sobre o Hangar
// • 3º Andar (h = 11.2 m): Observatório Estelar, Planetário Holográfico 3D do sistema e Ponte do Comandante
// • Escadarias largas + Turbo-Elevador Panorâmico ligando todos os andares.

const DECK_PAD = { x: -16, y: -70 }; // Doca 01 (Andorinha do jogador no Grande Hangar)
const DECK_PAD_H = 0.45;
const DECK_TALK = 3.4;
const DECK_USE = 4.6;
const DECK_BOARD = 11.5;
const DECK_STEP = 0.95;
const FLOOR2_H = 5.6;
const FLOOR3_H = 11.2;
const HANGAR_PORTAL_Y = -108;

const HANGAR_SHIELD_FRAG = `
uniform float time; uniform vec2 ripplePos; uniform float rippleT;
varying vec2 vUv;
void main() {
  vec2 p = vUv;
  float gridX = abs(fract(p.x * 28.0) - 0.5);
  float gridY = abs(fract(p.y * 9.0 + sin(p.x * 18.0) * 0.15) - 0.5);
  float hex = smoothstep(0.46, 0.5, max(gridX, gridY));
  float scan = 0.5 + 0.5 * sin(p.y * 42.0 - time * 3.2);
  float edge = pow(1.0 - sin(p.x * 3.14159), 2.0) * 0.45 + pow(1.0 - sin(p.y * 3.14159), 2.2) * 0.55;
  float base = 0.055 + hex * 0.09 + scan * 0.025 + edge * 0.22;

  // Ondulação energética quando uma nave NPC atravessa o escudo magnético
  vec2 d = (p - ripplePos) * vec2(84.0, 15.5);
  float distR = length(d);
  float waveR = rippleT * 38.0;
  float ring = exp(-abs(distR - waveR) * 0.55) * clamp(1.0 - rippleT / 1.4, 0.0, 1.0);

  vec3 col = mix(vec3(0.25, 0.82, 1.0), vec3(0.75, 0.96, 1.0), clamp(ring + edge * 0.4, 0.0, 1.0));
  float a = clamp(base + ring * 0.65, 0.0, 0.88);
  gl_FragColor = vec4(col * (1.0 + ring * 0.9), a);
}`;

const DECK_NAMES = [
  'Comandante Helena Varga', 'Iara Ptolomeu', 'Nils Okonkwo', 'Sana Ribeiro', 'Otto Ferraz',
  'Dra. Vera Saldanha', 'Kazuo Mendes', 'Lia Antunes', 'Ravi Costa', 'Mel Duarte',
  'Bento Aguiar', 'Tarek Al-Mansoor', 'Cora Lindqvist', 'Davi Tupinambá',
];

const DECK_BAR_LINES = [
  '…e aí o cargueiro inteiro escorregou pela coroa da estrela. Lindo de ver.',
  'Dizem que o Farol já foi um farol mesmo, da época em que a frota era grande.',
  'A comida sintética daqui é melhor do que parece. Na segunda semana você concorda.',
  'Aposte um minério que a Andorinha volta antes da próxima maré de drones.',
  'Olha pela janela da cantina: quando um cargueiro entra no hangar, o escudo inteiro arrepia.',
  'Os monólitos cantam em números primos. Quem decifrar primeiro muda a história da frota.',
  'Café de verdade acabou em 2140, mas o chá do biodomo norte chega perto.',
];
const DECK_CREW_LINES = [
  'Turno duplo de novo. Três andares e quatro docas não se cuidam sozinhos.',
  'O corredor sul leva direto ao Grande Hangar. Fique fora do círculo amarelo quando o alarme soar!',
  'Subiu até o planetário do 3º andar? Dá pra ver o sistema inteiro girando em holograma.',
  'Checklist de atracação: trava hidráulica, selagem magnética, cantina. Nessa ordem.',
  'A Guilda abriu novos contratos hoje. Dê uma olhada no quadro de missões na Ala Oeste.',
];
const DECK_MECH_LINES = [
  'Belo casco, piloto. Com o novo escudo defletor instalado, drones viram só barulho na lataria.',
  'Trouxe minério da encomenda? A oficina paga bônus em contratos industriais.',
  'Instalei propulsores EVA novos hoje cedo. Em baixa gravidade você praticamente voa.',
  'Ouço o motor dois da Andorinha daqui. Fusão limpa, parabéns pela manutenção.',
];
const DECK_CMD_LINES = [
  'Da torre de comando monitoramos todo o tráfego do setor. Precisamos de pilotos capazes lá fora.',
  'O sinal do Farol está cada dia mais forte nos nossos sensores de espaço profundo.',
  'A Guilda recompensa bem quem limpa rotas comerciais e cartografa sistemas vizinhos.',
];
const DECK_ATC_LINES = [
  'Controle de Voo: Doca 01 reservada para a Andorinha. Docas 02 a 04 em rotação comercial contínua.',
  'Daqui da passarela dá pra sentir o deslocamento de ar quando os cargueiros cruzam o escudo.',
  'Mantenha o corredor de aproximação livre; temos tráfego civil chegando a cada minuto.',
];
const DECK_BIO_LINES = [
  'Estas culturas vieram das últimas sementes da Terra e de esporos coletados em mundos exuberantes.',
  'Se pousar num planeta com flora ativa, traga amostras! O biodomo paga bem por dados biológicos.',
  'Respire fundo: este é o ar mais puro a dez unidades astronômicas de distância.',
];
const DECK_PILOT_LINES = [
  'Acabei de pousar. Os ventos solares lá fora quase fritaram meu transponder.',
  'Descarregando suprimentos na doca e já parto na próxima janela orbital.',
  'Vi destroços com sinal ativo a poucos setores daqui. Se tiver scanner bom, vale a viagem.',
  'Nada como ver as luzes azuis deste hangar depois de cruzar um cinturão cheio de piratas.',
];

const Deck = {
  scene: null,
  view: 'third',

  // ---- Entrada e saída da estação ----
  enter(st) {
    const rng = makeRng(strHash(st.id));
    const s = {
      st, phase: 'walk', t: 0, leaving: false,
      // Jogador surge no Grande Hangar próximo à Doca 01 (Andorinha), vendo o hangar e as naves pousando
      x: -7.5, y: -61.5, h: 0, floorBase: 0, vh: 0, vx: 0, vy: 0,
      a: -Math.PI * 0.62, onGround: true,
      jumpHeld: false, scanHeld: false,
      camYaw: -Math.PI * 0.62, yawOff: 0, pitch: 0.42, walk: 0, stepSin: 0,
      npcs: [],
      hangarBays: [],
      flybys: [], skyTimer: 10 + Math.random() * 16,
      rippleT: 99,
    };
    this.build(s, rng);
    G.deck = s;
    document.body.classList.add('on-deck');
    Surface.setTouchLabels('deck');
    G.veil = 1;
    Sfx.dock();
    Sfx.setWind(0.12);
    if (typeof Missions !== 'undefined') Missions.onDockStation(st);
    // universo vivo: preços, boatos e o humor de cada um vêm do servidor (Cloudflare Workers)
    Cloud.visit(st, s.npcs).then(r => {
      if (!r || G.deck !== s) return;
      const local = UI.makeRumors(st);
      this.rumors = [...(r.rumors || []).slice(0, 3), ...local].slice(0, 5);
      UI.rumors = this.rumors;
      for (const n of s.npcs) n.srv = (r.npcs || []).find(x => x.name === n.name) || null;
    });
    UI.toast(`Atracada no Grande Hangar de ${st.name}. Explore os corredores, 3 andares, biodomo, cantina e quadro de missões!`, 'ok');
  },

  leave() {
    if (this.scene) this.dispose();
    Surface.drag = null;
    if (G.deck) {
      G.deck = null;
      document.body.classList.remove('on-deck');
      Surface.setTouchLabels(null);
    }
    Sfx.setEngine(0);
    Sfx.setScan(false, 0);
    Sfx.setWind(0);
  },

  floorLabel(h) {
    if (h >= FLOOR3_H - 1.5) return '3º ANDAR · OBSERVATÓRIO';
    if (h >= FLOOR2_H - 1.5) return '2º ANDAR · COMANDO';
    return 'TÉRREO · HANGAR & ALAS';
  },

  // Objeto interativo mais próximo no mesmo andar.
  nearestUse() {
    const s = G.deck;
    let best = null;
    const ds = dist(s.x, s.y, DECK_PAD.x, DECK_PAD.y);
    if (ds < DECK_BOARD + 1.5 && s.h < 1.8) best = { kind: 'ship', d: ds };
    for (const p of this.pois) {
      if (p.act === 'ship') continue;
      const d = dist(s.x, s.y, p.x, p.y);
      if (d < DECK_USE && Math.abs(s.h - (p.h || 0)) < 1.8 && (!best || d < best.d)) best = { kind: 'poi', poi: p, d };
    }
    for (const n of s.npcs) {
      if (n.hidden) continue;
      const d = dist(s.x, s.y, n.x, n.y);
      if (d < DECK_TALK && Math.abs(s.h - (n.h || 0)) < 1.8 && (!best || d < best.d)) best = { kind: 'npc', npc: n, d };
    }
    return best;
  },

  act() {
    const s = G.deck;
    if (s.leaving) return;
    const near = this.nearestUse();
    if (!near) return;
    if (near.kind === 'ship') {
      s.leaving = true;
      G.veilRgb = '4,8,18';
      Sfx.dock();
      Sfx.setEngine(0.5, false);
      UI.toast('Embarcando na Andorinha · Liberando travas da Doca 01…', 'info');
    } else if (near.kind === 'poi') {
      Sfx.click();
      const act = near.poi.act;
      if (act === 'scope') UI.openMap();
      else if (act === 'lift') this.openLiftMenu();
      else UI.openStation(s.st, act);
    } else {
      this.talk(near.npc);
    }
  },

  openLiftMenu() {
    const s = G.deck;
    const cur = s.h < 2 ? 0 : s.h < 8.5 ? 1 : 2;
    const floors = [
      { h: 0, y: 9.2, label: 'Térreo · Átrio, Hangares & Alas' },
      { h: FLOOR2_H, y: 15.8, label: '2º Andar · Comando & Controle de Voo' },
      { h: FLOOR3_H, y: 9.8, label: '3º Andar · Observatório & Planetário' },
    ];
    UI.dialog({
      kicker: `${s.st.name} · Turbo-Elevador`,
      title: 'Selecionar Pavimento',
      body: `<p>Você está em: <b>${this.floorLabel(s.h)}</b>. Escolha o andar de destino:</p>`,
      buttons: [
        ...floors.map((f, idx) => ({
          label: idx === cur ? `${f.label} (atual)` : f.label,
          primary: idx !== cur,
          action: idx === cur ? null : () => {
            s.x = 0; s.y = f.y; s.h = f.h; s.floorBase = f.h;
            s.vx = s.vy = s.vh = 0;
            G.veil = 0.55;
            Sfx.dock();
            UI.toast(this.floorLabel(f.h), 'info');
          },
        })),
        { label: 'Cancelar', primary: false },
      ],
    });
  },

  talk(npc) {
    if (npc.story) { Story.talkTo(npc.name); Sfx.click(); return; }
    const s = G.deck;
    const line = npc.lines[Math.floor(Math.random() * npc.lines.length)];
    this.rumors ||= UI.makeRumors(s.st);
    const rumor = (npc.role === 'barman' || npc.role === 'piloto' || Math.random() < 0.25)
      ? `<p class="lore">— E corre no rádio das docas: ${escapeHtml(this.rumors[Math.floor(Math.random() * this.rumors.length)])}</p>` : '';

    // Verifica se o NPC tem um contrato da Guilda para oferecer
    const offer = (npc.giver && typeof Missions !== 'undefined') ? Missions.npcOffer(s.st, npc.role, npc.name) : null;
    let missionHtml = '';
    const buttons = [];
    if (offer) {
      const meta = MISSION_KINDS[offer.kind];
      missionHtml = `
        <div class="card" style="margin-top:12px;border-color:rgba(${meta.rgb},0.45)">
          <h4><span>Contrato · ${meta.label}</span><small>+${fmtInt(offer.rewardCr)} cr · +${offer.rewardRep} Rep</small></h4>
          <p style="margin:0 0 6px"><b>${escapeHtml(offer.title)}</b></p>
          <p class="muted" style="margin:0;font-size:0.9rem">${escapeHtml(offer.desc)}</p>
        </div>`;
      buttons.push({
        label: `Aceitar contrato (+${fmtInt(offer.rewardCr)} cr)`,
        primary: true,
        action: () => Missions.accept(offer),
      });
    }
    if (npc.openTab) {
      const lbl = { market: 'Abrir Mercado', shop: 'Abrir Oficina', missions: 'Ver Quadro de Missões', bar: 'Balcão da Cantina' }[npc.openTab];
      if (lbl) buttons.push({ label: lbl, primary: !offer, action: () => UI.openStation(s.st, npc.openTab) });
    }
    buttons.push({ label: 'Até mais', primary: buttons.length === 0 });

    // Conversa livre: o que o jogador perguntar vai para a mente do personagem (Workers AI)
    npc.chat ||= [];
    const chatHtml = `
      <div class="npc-chat">
        <div class="npc-log">${npc.chat.map(m => `<p class="${m.from === 'player' ? 'me' : 'lore'}">${m.from === 'player' ? '' : '“'}${escapeHtml(m.text)}${m.from === 'player' ? '' : '”'}</p>`).join('')}</div>
        <form class="npc-form"><input class="npc-in" maxlength="200" autocomplete="off" placeholder="Pergunte algo a ${escapeHtml(npc.name.split(' ')[0])}…"><button class="btn" type="submit">Falar</button></form>
      </div>`;
    UI.dialog({
      kicker: `${s.st.name} · ${npc.titleRole || npc.role.toUpperCase()}`,
      title: npc.name,
      body: `<p class="lore">“${escapeHtml(line)}”</p>${rumor}${missionHtml}${chatHtml}`,
      buttons,
    });
    this.bindChat(npc, line, s.st);
    Sfx.click();
  },

  bindChat(npc, opener, st) {
    const form = $('#dlg-body .npc-form'), input = $('#dlg-body .npc-in'), log = $('#dlg-body .npc-log');
    if (!form) return;
    if (!npc.chat.length) npc.chat.push({ from: 'npc', text: opener });
    const knows = (this.rumors || []).slice(0, 2).join(' ');
    const persona = Mind.persona(npc, `${st.name}, estação da Guilda dos Postos`, knows ? `Boatos que circulam: ${knows}` : '');
    const add = (from, text) => {
      const p = document.createElement('p');
      p.className = from === 'player' ? 'me' : 'lore';
      p.textContent = from === 'player' ? text : `“${text}”`;
      log.appendChild(p);
      log.scrollTop = log.scrollHeight;
      return p;
    };
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      const text = input.value.trim();
      if (!text || Mind.busy) return;
      input.value = '';
      add('player', text);
      const turns = npc.chat.filter(m => m.from === 'player').length;
      const wait = add('npc', '…');
      wait.classList.add('muted');
      let reply = turns < Mind.MAX_PER_TALK ? await Mind.say(persona, npc.chat, text, Cloud.talkContext(st, npc)) : null;
      npc.chat.push({ from: 'player', text });
      if (!reply) reply = turns < Mind.MAX_PER_TALK ? npc.lines[Math.floor(Math.random() * npc.lines.length)] : 'Chega de conversa por hoje. Tenho turno.';
      npc.chat.push({ from: 'npc', text: reply });
      wait.classList.remove('muted');
      wait.textContent = `“${reply}”`;
      Sfx.click();
    });
    setTimeout(() => input.focus(), 60);
  },

  finishDepart() {
    const s = G.deck, st = s.st, sh = G.S.ship;
    if (Space3D.ready && Space3D.s) {
      this.leave();
      Space3D.active = true;
      Flight.active = true;
      Space3D.placeNear(st);
      G.warpFx = 0.6;
      UI.toast(`Desatracado de ${st.name}. Bom voo, Andorinha!`, 'info');
      writeSave();
      return;
    }
    const a = Math.atan2(sh.y - st.y, sh.x - st.x);
    sh.x = st.x + Math.cos(a) * (st.r + 80);
    sh.y = st.y + Math.sin(a) * (st.r + 80);
    sh.a = a;
    sh.vx = Math.cos(a) * 65;
    sh.vy = Math.sin(a) * 65;
    G.cam.x = sh.x;
    G.cam.y = sh.y;
    G.cam.zoom = 2.5;
    this.leave();
    G.transit = { kind: 'out', p: st, t: 0, z0: 2.5 };
    G.warpFx = 0.6;
    UI.toast(`Desatracado do hangar de ${st.name}. Bom voo, Andorinha!`, 'info');
    writeSave();
  },

  toggleView() {
    this.view = this.view === 'third' ? 'first' : 'third';
    UI.toast(this.view === 'first' ? 'Visão em primeira pessoa (capacete).' : 'Câmera em terceira pessoa.', 'info');
  },

  prompt(T) {
    const s = G.deck;
    if (s.leaving) return 'Liberando grampos da Doca 01 · Decolando…';
    const near = this.nearestUse();
    const K = T ? '<kbd>Ação</kbd>' : '<kbd>F</kbd>';
    if (near) {
      if (near.kind === 'ship') return `${K} Embarcar na Andorinha e partir`;
      if (near.kind === 'poi') {
        if (near.poi.act === 'scope') return `${K} Telescópio Astrométrico (Carta Estelar)`;
        if (near.poi.act === 'lift') return `${K} Chamar Turbo-Elevador (Andares 1–3)`;
        if (near.poi.act === 'missions') return `${K} Quadro de Contratos & Missões`;
        if (near.poi.act === 'bar') return `${K} Balcão da Cantina`;
        return `${K} Acessar: ${near.poi.label}`;
      }
      return `${K} Conversar com ${escapeHtml(near.npc.name)}${near.npc.giver ? ' · Contrato disponível' : ''}`;
    }
    if (s.t < 14) {
      return T
        ? 'Arraste para explorar o hangar, corredores e andares · <kbd>Ação</kbd> interage'
        : '<kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> explorar · <kbd>Shift</kbd> correr · <kbd>Espaço</kbd> pular · <kbd>F</kbd> interagir';
    }
    return null;
  },

  // ---- Geometria caminhável multi-andar (zonas exatas + rampas de escada) ----
  // Retorna { fh, ch } da melhor superfície em (x, y) alcançável a partir de refH com piso mínimo minFloor.
  queryFloor(x, y, refH, minFloor = -Infinity, allowStairDrop = false) {
    let bestFh = -Infinity, bestCh = 20;
    const maxUp = refH + DECK_STEP;
    const take = (fh, ch) => {
      if (fh >= minFloor && fh <= maxUp && refH + 1.68 < ch && fh > bestFh) {
        bestFh = fh;
        bestCh = ch;
      }
    };
    for (const z of this.zones) {
      if (z.kind === 'box') {
        if (x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1) take(z.fh, z.ch);
      } else {
        const d = dist(x, y, z.cx, z.cy);
        if (d >= z.r0 && d <= z.r1) take(z.fh, z.ch);
      }
    }
    for (const pad of this.pads) {
      if (dist(x, y, pad.x, pad.y) <= pad.r) take(DECK_PAD_H, 19.5);
    }
    for (const st of this.stairs) {
      const dx = x - st.x0, dy = y - st.y0;
      const along = dx * st.ux + dy * st.uy;
      if (along < -0.55 || along > st.len + (st.land || 1.2)) continue;
      if (Math.abs(dx * -st.uy + dy * st.ux) > st.w / 2 + 0.06) continue;
      const sh = along <= 0 ? st.h0 : along >= st.len ? st.h1 : lerp(st.h0, st.h1, along / st.len);
      const stairMin = (allowStairDrop && st.h1 >= minFloor) ? st.h0 - 0.1 : minFloor;
      if (sh >= stairMin && sh <= maxUp && refH + 1.68 < sh + 6.5 && sh > bestFh) {
        bestFh = sh;
        bestCh = sh + 6.5;
      }
    }
    return { fh: bestFh, ch: bestCh };
  },

  floorH(x, y, h) {
    const r = this.queryFloor(x, y, h, -1);
    return r.fh < 0 ? 0 : r.fh;
  },

  // ---- Construção arquitetônica 3D da Megaestação ----
  build(s, rng) {
    const T = THREE, st = s.st;
    const scene = (this.scene = new T.Scene());
    this.camera = new T.PerspectiveCamera(62, 1, 0.1, 4200);
    this.v = new T.Vector3();
    this.v2 = new T.Vector3();
    this.resize();
    scene.fog = new T.Fog(0x050813, 140, 1400);

    // Zonas caminháveis: salas, corredores, hangares e 3 andares
    this.zones = [
      // Térreo (h = 0)
      { id: 'hangar', label: 'GRANDE HANGAR', kind: 'box', x0: -46, x1: 46, y0: -106, y1: -50, fh: 0, ch: 19.5 },
      { id: 'corS', label: 'CORREDOR SUL', kind: 'box', x0: -6.2, x1: 6.2, y0: -51, y1: -26, fh: 0, ch: 5.15 },
      { id: 'atrio', label: 'ÁTRIO CENTRAL', kind: 'disc', cx: 0, cy: 0, r0: 7.2, r1: 30.0, fh: 0, ch: 23.0 },
      { id: 'corE', label: 'CORREDOR LESTE', kind: 'box', x0: 26, x1: 51, y0: -4.8, y1: 4.8, fh: 0, ch: 5.2 },
      { id: 'east', label: 'MERCADO & OFICINA', kind: 'box', x0: 50, x1: 84, y0: -22, y1: 22, fh: 0, ch: 9.5 },
      { id: 'corW', label: 'CORREDOR OESTE', kind: 'box', x0: -51, x1: -26, y0: -4.8, y1: 4.8, fh: 0, ch: 5.2 },
      { id: 'west', label: 'CANTINA & GUILDA', kind: 'box', x0: -84, x1: -50, y0: -22, y1: 22, fh: 0, ch: 9.0 },
      { id: 'corN', label: 'CORREDOR NORTE', kind: 'box', x0: -4.8, x1: 4.8, y0: 26, y1: 48, fh: 0, ch: 5.2 },
      { id: 'bio', label: 'BIODOMO', kind: 'disc', cx: 0, cy: 63, r0: 3.3, r1: 17.5, fh: 0, ch: 15.5 },
      // 2º Andar (h = 5.6 m)
      { id: 'ring2', label: 'ANEL DE COMANDO', kind: 'disc', cx: 0, cy: 0, r0: 14.5, r1: 27.5, fh: FLOOR2_H, ch: 21.0 },
      { id: 'lift2', label: 'ELEVADOR 2º', kind: 'box', x0: -3.0, x1: 3.0, y0: 7.4, y1: 16.0, fh: FLOOR2_H, ch: 10.9 },
      { id: 'bridgeS', label: 'PASSARELA SUL', kind: 'box', x0: -4.2, x1: 4.2, y0: -53, y1: -24, fh: FLOOR2_H, ch: 11.2 },
      { id: 'catwalk', label: 'CONTROLE DE VOO', kind: 'box', x0: -40, x1: 40, y0: -60.5, y1: -50, fh: FLOOR2_H, ch: 19.5 },
      // 3º Andar (h = 11.2 m)
      { id: 'obs3', label: 'OBSERVATÓRIO', kind: 'disc', cx: 0, cy: 0, r0: 7.2, r1: 15.5, fh: FLOOR3_H, ch: 24.0 },
    ];

    this.pads = [
      { id: 1, x: DECK_PAD.x, y: DECK_PAD.y, r: 9.8, player: true },
      { id: 2, x: 16, y: -70, r: 9.8, roles: ['cargueiro', 'patrulha', 'batedor'] },
      { id: 3, x: -32, y: -90, r: 9.4, roles: ['mineradora', 'cargueiro', 'sucateiro'] },
      { id: 4, x: 32, y: -90, r: 9.4, roles: ['batedor', 'patrulha', 'mineradora'] },
    ];

    // Escadarias conectando todos os pavimentos (com patamares de chegada alinhados aos vãos das lajes)
    this.stairs = [
      // Hangar Térreo (0) → Galeria de Controle do Hangar (5.6 m)
      this.stairDef(-37.5, -73.5, -37.5, -60.5, 3.4, 0, FLOOR2_H, 2.2, 0),
      this.stairDef(37.5, -73.5, 37.5, -60.5, 3.4, 0, FLOOR2_H, 2.2, 0),
      // Átrio Térreo (0) → Anel de Comando 2º Andar (5.6 m) subindo pelo vão central aberto
      this.stairDef(-5.4, -9.8, -13.2, -1.0, 3.0, 0, FLOOR2_H, 3.8, 2.0),
      this.stairDef(5.4, -9.8, 13.2, -1.0, 3.0, 0, FLOOR2_H, 3.8, 2.0),
      // Anel de Comando 2º Andar (5.6 m) → Observatório 3º Andar (11.2 m) por fora da laje superior
      this.stairDef(-22.4, 11.2, -15.8, 1.2, 2.8, FLOOR2_H, FLOOR3_H, 3.2, 1.2),
      this.stairDef(22.4, 11.2, 15.8, 1.2, 2.8, FLOOR2_H, FLOOR3_H, 3.2, 1.2),
    ];

    // Céu espacial além das cúpulas e da boca do hangar
    const stT = st.star.type;
    const sun = mixRgb(stT.glow, [255, 255, 255], 0.4).map(v => v / 255);
    this.sunDir = new T.Vector3(0.45, 0.58, -0.5).normalize();
    this.skyMat = new T.ShaderMaterial({
      uniforms: {
        zenith: { value: new T.Color(0.003, 0.005, 0.013) },
        horizon: { value: new T.Color(0.012, 0.018, 0.035) },
        sunDir: { value: this.sunDir },
        sunCol: { value: new T.Color(...sun) },
        sunSize: { value: clamp((st.star.r / st.orbitR) * 0.25, 0.012, 0.06) },
        haze: { value: 0.02 }, stars: { value: 1 }, bh: { value: stT.blackhole ? 1 : 0 },
        time: { value: 0 },
        ringN: { value: new T.Vector3(0, 1, 0) }, ringOn: { value: 0 }, ringCol: { value: new T.Color(0, 0, 0) },
      },
      vertexShader: SURF_SKY_VERT, fragmentShader: SURF_SKY_FRAG, side: T.BackSide, depthWrite: false,
    });
    this.skyDome = new T.Mesh(new T.SphereGeometry(2200, 32, 16), this.skyMat);
    this.skyDome.renderOrder = -1;
    this.skyDome.frustumCulled = false;
    scene.add(this.skyDome);

    // Planeta gigante em órbita visível direto pela boca do Grande Hangar e pelas janelas!
    const [dsx, dsy] = G.world.sectorOf(st.x, st.y);
    const sec = G.world.peekSector(dsx, dsy);
    const big = sec.planets.reduce((a, b) => (!a || b.r > a.r ? b : a), null);
    this.planetMesh = null;
    if (big) {
      const pal = makePalette(big.type.palette);
      const r = clamp(big.r * 1.45, 160, 310);
      const pg = new T.Group();
      const pm = new T.Mesh(new T.SphereGeometry(r, 48, 32),
        new T.MeshStandardMaterial({ color: new T.Color(...pal(0.58).map(v => v / 255)), roughness: 0.8 }));
      pm.position.set(-420, 260, -1350);
      pg.add(pm);
      if (big.rings) {
        const rt = new T.CanvasTexture(ringCanvas(big.seed, [215, 225, 255]));
        const ring = new T.Mesh(new T.RingGeometry(r * 1.35, r * 2.25, 96, 1),
          new T.MeshBasicMaterial({ map: rt, transparent: true, side: T.DoubleSide, depthWrite: false, opacity: 0.9 }));
        ring.position.copy(pm.position);
        ring.rotation.x = -Math.PI / 2 + big.ringTilt;
        ring.rotation.y = big.ringRot;
        pg.add(ring);
      }
      scene.add(pg);
      this.planetMesh = pg;
    }

    // Iluminação cinematográfica + sombras suaves
    const key = new T.DirectionalLight(new T.Color(...sun), 1.15);
    key.position.set(60, 110, -80);
    key.castShadow = true;
    key.shadow.mapSize.width = 1024;
    key.shadow.mapSize.height = 1024;
    key.shadow.camera.near = 10;
    key.shadow.camera.far = 320;
    const dCam = 95;
    key.shadow.camera.left = -dCam; key.shadow.camera.right = dCam;
    key.shadow.camera.top = dCam; key.shadow.camera.bottom = -dCam;
    scene.add(key);

    scene.add(new T.HemisphereLight(0x3a4f7a, 0x161210, 0.78));
    const addPt = (color, inten, distL, x, h, y) => {
      const l = new T.PointLight(color, inten, distL);
      l.position.set(x, h, y);
      scene.add(l);
      return l;
    };
    addPt(0x6fe3ff, 0.95, 95, 0, 15, -78);     // Luz fria central do Grande Hangar
    addPt(0xffb547, 0.8, 65, -16, 9, -70);     // Luz quente sobre a Andorinha
    addPt(0x6fe3ff, 0.85, 80, 0, 12, 0);       // Luz do Átrio Central
    addPt(0xffb547, 1.0, 58, -68, 5, 0);       // Luz âmbar acolhedora da Cantina (Ala Oeste)
    addPt(0x6fe3ff, 0.9, 58, 68, 6, 0);        // Luz industrial do Mercado/Oficina (Ala Leste)
    addPt(0x7be3a0, 0.95, 48, 0, 7, 63);       // Luz esmeralda do Biodomo Norte
    addPt(0xb48cff, 0.8, 42, 0, FLOOR3_H + 4, 0); // Luz violeta do Observatório 3º Andar

    // Materiais estruturais compartilhados
    const floorTex = new T.CanvasTexture(this.deckCanvas());
    floorTex.wrapS = floorTex.wrapT = T.RepeatWrapping;
    floorTex.repeat.set(3, 3);
    floorTex.anisotropy = 4;

    const hangarFloorTex = new T.CanvasTexture(this.hangarFloorCanvas());
    hangarFloorTex.wrapS = hangarFloorTex.wrapT = T.RepeatWrapping;
    hangarFloorTex.repeat.set(4, 3);
    hangarFloorTex.anisotropy = 4;

    const matFloor = new T.MeshStandardMaterial({ map: floorTex, color: 0xb4c2dc, metalness: 0.52, roughness: 0.5 });
    const matHangarFloor = new T.MeshStandardMaterial({ map: hangarFloorTex, color: 0x9aa8c2, metalness: 0.56, roughness: 0.48 });
    const metal = new T.MeshStandardMaterial({ color: 0x92a2be, metalness: 0.65, roughness: 0.36 });
    const dark = new T.MeshStandardMaterial({ color: 0x262f48, metalness: 0.58, roughness: 0.52 });
    const wallMat = new T.MeshStandardMaterial({ color: 0x323e5c, metalness: 0.55, roughness: 0.48 });
    const mezzMat = new T.MeshStandardMaterial({ color: 0x435275, metalness: 0.58, roughness: 0.45, side: T.DoubleSide });
    const glassMat = new T.MeshBasicMaterial({ color: 0x8cc4f4, transparent: true, opacity: 0.08, side: T.DoubleSide, depthWrite: false });
    const cyanStrip = new T.MeshBasicMaterial({ color: 0x6fe3ff });
    const amberStrip = new T.MeshBasicMaterial({ color: 0xffb547 });
    const greenStrip = new T.MeshBasicMaterial({ color: 0x7be3a0 });
    const violetStrip = new T.MeshBasicMaterial({ color: 0xb48cff });

    this.colliders = [];
    this.postSpots = [];
    this.pois = [];
    this.holos = [];

    // =========================================================================
    // 1. ÁTRIO CENTRAL (Térreo + Torre Central + Cúpula Geodésica)
    // =========================================================================
    const atriumFloor = new T.Mesh(new T.CircleGeometry(31.2, 64), matFloor);
    atriumFloor.rotation.x = -Math.PI / 2;
    atriumFloor.receiveShadow = true;
    scene.add(atriumFloor);

    // Linhas guias luminosas no chão do Átrio apontando para os 4 corredores
    const addGuide = (x, y, w, d, mat) => {
      const m = new T.Mesh(new T.PlaneGeometry(w, d), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.025, y);
      scene.add(m);
    };
    addGuide(0, -19, 0.35, 18, amberStrip);   // Sul → Hangar
    addGuide(19, 0, 18, 0.35, cyanStrip);     // Leste → Mercado & Oficina
    addGuide(-19, 0, 18, 0.35, violetStrip);  // Oeste → Cantina & Missões
    addGuide(0, 19, 0.35, 18, greenStrip);    // Norte → Biodomo

    // Paredes curvas do Átrio com vãos abertos para os 4 corredores (±12°)
    this.railArc(30.2, -Math.PI, Math.PI, 0, [
      [-Math.PI / 2 - 0.24, -Math.PI / 2 + 0.24], // Sul
      [-0.2, 0.2],                                 // Leste
      [Math.PI / 2 - 0.2, Math.PI / 2 + 0.2],     // Norte
      [Math.PI - 0.2, Math.PI], [-Math.PI, -Math.PI + 0.2], // Oeste
    ]);
    for (const ry of [0, Math.PI / 4, Math.PI / 2, -Math.PI / 4]) {
      const arc = new T.Mesh(new T.TorusGeometry(32.5, 0.38, 8, 56, Math.PI), dark);
      arc.rotation.set(0, ry, 0);
      scene.add(arc);
    }
    const dome = new T.Mesh(new T.SphereGeometry(33, 48, 22, 0, TAU, 0, Math.PI / 2.25), glassMat);
    scene.add(dome);

    // Torre Central de 3 Andares + Turbo-Elevador Panorâmico
    const hub = new T.Mesh(new T.CylinderGeometry(6.6, 7.0, 21, 28), dark);
    hub.position.y = 10.5;
    scene.add(hub);
    for (const hy of [3.8, 8.8, 14.4]) {
      const band = new T.Mesh(new T.CylinderGeometry(6.72, 6.72, 1.35, 28, 1, true),
        new T.MeshBasicMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0.78, side: T.DoubleSide }));
      band.position.y = hy;
      scene.add(band);
    }
    const cap = new T.Mesh(new T.SphereGeometry(6.6, 24, 12, 0, TAU, 0, Math.PI / 2), metal);
    cap.position.y = 21;
    scene.add(cap);
    this.beacon = R3.sprite(0x6fe3ff, 11, 0.85);
    this.beacon.position.y = 27.5;
    scene.add(this.beacon);

    // Coluna de vidro do Turbo-Elevador no lado norte da torre (x = 0, y = 7.4)
    const liftShaft = new T.Mesh(new T.BoxGeometry(3.2, 14.5, 1.6),
      new T.MeshBasicMaterial({ color: 0x6fe3ff, transparent: true, opacity: 0.18, side: T.DoubleSide }));
    liftShaft.position.set(0, 7.25, 7.4);
    scene.add(liftShaft);
    for (const lh of [0, FLOOR2_H, FLOOR3_H]) {
      const frame = new T.Mesh(new T.BoxGeometry(2.6, 2.5, 0.3), metal);
      frame.position.set(0, lh + 1.25, 7.9);
      scene.add(frame);
      const door = new T.Mesh(new T.PlaneGeometry(1.8, 2.1),
        new T.MeshBasicMaterial({ color: 0x6fe3ff, transparent: true, opacity: 0.42, side: T.DoubleSide }));
      door.position.set(0, lh + 1.15, 8.07);
      scene.add(door);
      this.pois.push({ x: 0, y: 8.6, h: lh, label: 'TURBO-ELEVADOR', act: 'lift', colorStr: 'rgba(111,227,255,0.95)' });
    }

    // Placas suspensas no Átrio indicando cada ala
    this.addSign(0, 4.3, -25.5, 0, `${st.name.toUpperCase()} · HANGARES ↓`, '#ffb547');
    this.addSign(25.5, 4.1, 0, -Math.PI / 2, 'MERCADO & OFICINA →', '#6fe3ff');
    this.addSign(-25.5, 4.1, 0, Math.PI / 2, '← CANTINA & MISSÕES', '#b48cff');
    this.addSign(0, 4.1, 25.5, Math.PI, 'BIODOMO HIDROPÔNICO ↑', '#7be3a0');

    // =========================================================================
    // 2. QUATRO CORREDORES PRESSURIZADOS COM ARCOS SCI-FI E JANELAS
    // =========================================================================
    this.buildCorridor(0, -38.5, 13.0, 25.0, 0, 5.15, 'ns', amberStrip, wallMat, dark, matFloor, glassMat); // Corredor Sul
    this.buildCorridor(38.5, 0, 25.0, 10.2, 0, 5.2, 'ew', cyanStrip, wallMat, dark, matFloor, glassMat);   // Corredor Leste
    this.buildCorridor(-38.5, 0, 25.0, 10.2, 0, 5.2, 'ew', violetStrip, wallMat, dark, matFloor, glassMat);// Corredor Oeste
    this.buildCorridor(0, 37.0, 10.2, 22.0, 0, 5.2, 'ns', greenStrip, wallMat, dark, matFloor, glassMat);  // Corredor Norte

    // =========================================================================
    // 3. GRANDE HANGAR ESPACIAL (94 m × 58 m × 20 m, 4 Docas + Escudo Magnético)
    // =========================================================================
    const hFloor = new T.Mesh(new T.PlaneGeometry(94, 58), matHangarFloor);
    hFloor.rotation.x = -Math.PI / 2;
    hFloor.position.set(0, -0.01, -79);
    hFloor.receiveShadow = true;
    scene.add(hFloor);

    // Paredes laterais, teto em treliça industrial e pórtico do escudo magnético
    for (const sgn of [-1, 1]) {
      const sideW = new T.Mesh(new T.BoxGeometry(1.6, 20, 58), wallMat);
      sideW.position.set(sgn * 47, 10, -79);
      scene.add(sideW);
      // Colunas estruturais iluminadas ao longo do hangar
      for (let ky = -56; ky >= -104; ky -= 12) {
        const rib = new T.Mesh(new T.BoxGeometry(2.4, 19.5, 1.8), dark);
        rib.position.set(sgn * 45.6, 9.75, ky);
        scene.add(rib);
        const lStrip = new T.Mesh(new T.BoxGeometry(0.25, 15, 0.35), cyanStrip);
        lStrip.position.set(sgn * 44.3, 9.5, ky);
        scene.add(lStrip);
      }
    }
    // Parede norte do hangar (com aberturas para o Corredor Sul no térreo e Passarela no 2º andar)
    for (const sgn of [-1, 1]) {
      const nw = new T.Mesh(new T.BoxGeometry(39.5, 20, 1.4), wallMat);
      nw.position.set(sgn * 26.5, 10, -50);
      scene.add(nw);
    }
    const hRoof = new T.Mesh(new T.BoxGeometry(95, 1.4, 58), dark);
    hRoof.position.set(0, 20.2, -79);
    scene.add(hRoof);
    for (let ky = -58; ky >= -102; ky -= 11) {
      const beam = new T.Mesh(new T.BoxGeometry(92, 1.3, 1.4), metal);
      beam.position.set(0, 19.1, ky);
      scene.add(beam);
      const ceilLamp = new T.Mesh(new T.BoxGeometry(24, 0.25, 0.6), cyanStrip);
      ceilLamp.position.set(0, 18.4, ky);
      scene.add(ceilLamp);
    }

    // Escudo Magnético de Contenção Atmosférica na boca sul do Hangar (y = -108)
    this.shieldPortalMat = new T.ShaderMaterial({
      uniforms: { time: { value: 0 }, ripplePos: { value: new T.Vector2(0.5, 0.5) }, rippleT: { value: 99 } },
      vertexShader: WORLD_VERT, fragmentShader: HANGAR_SHIELD_FRAG,
      transparent: true, blending: T.AdditiveBlending, side: T.DoubleSide, depthWrite: false,
    });
    const portalMesh = new T.Mesh(new T.PlaneGeometry(86, 16.5), this.shieldPortalMat);
    portalMesh.position.set(0, 8.8, HANGAR_PORTAL_Y);
    scene.add(portalMesh);
    // Moldura blindada da boca do hangar + mureta de segurança
    const topFrame = new T.Mesh(new T.BoxGeometry(94, 3.6, 2.6), dark);
    topFrame.position.set(0, 18.4, HANGAR_PORTAL_Y);
    scene.add(topFrame);
    this.railLine(-45, -106.2, 45, -106.2, 0);
    this.addSign(0, 16.9, -106.5, 0, 'CAMPO DE CONTENÇÃO MAGNÉTICA · TRÁFEGO ATIVO', '#6fe3ff', 16, 1.9);

    // Luzes de pista estendendo-se para fora no espaço além do escudo
    this.approachLights = [];
    for (let k = 1; k <= 7; k++) {
      for (const bx of [-34, -14, 14, 34]) {
        const sp = R3.sprite(k % 2 ? 0xffb547 : 0x6fe3ff, 3.6, 0.85);
        sp.position.set(bx, 1.5, HANGAR_PORTAL_Y - k * 22);
        scene.add(sp);
        this.approachLights.push({ sp, k });
      }
    }

    // As 4 Docas de Pouso do Grande Hangar
    this.padSigns = [];
    for (const pad of this.pads) {
      const pMesh = new T.Mesh(new T.CylinderGeometry(pad.r, pad.r + 0.7, DECK_PAD_H, 40), dark);
      pMesh.position.set(pad.x, DECK_PAD_H / 2, pad.y);
      pMesh.receiveShadow = true;
      scene.add(pMesh);
      const ringCol = pad.player ? 0xffb547 : 0x6fe3ff;
      const pRing = new T.Mesh(new T.RingGeometry(pad.r - 1.0, pad.r - 0.35, 48),
        new T.MeshBasicMaterial({ color: ringCol, transparent: true, opacity: 0.68, side: T.DoubleSide }));
      pRing.rotation.x = -Math.PI / 2;
      pRing.position.set(pad.x, DECK_PAD_H + 0.02, pad.y);
      scene.add(pRing);

      // 4 Balizas giratórias/piscantes nos cantos da doca
      pad.beacons = [];
      for (let bi = 0; bi < 4; bi++) {
        const ba = (bi / 4) * TAU + Math.PI / 4;
        const bx = pad.x + Math.cos(ba) * (pad.r + 0.4), by = pad.y + Math.sin(ba) * (pad.r + 0.4);
        const post = new T.Mesh(new T.CylinderGeometry(0.18, 0.24, 0.7, 8), metal);
        post.position.set(bx, 0.35, by);
        scene.add(post);
        const bGlow = R3.sprite(ringCol, 2.2, 0.8);
        bGlow.position.set(bx, 0.85, by);
        scene.add(bGlow);
        pad.beacons.push(bGlow);
      }

      // Painel holográfico suspenso de status da doca
      const signC = makeCanvas(512, 96);
      const signT = new T.CanvasTexture(signC);
      const signM = new T.Mesh(new T.PlaneGeometry(7.2, 1.35),
        new T.MeshBasicMaterial({ map: signT, transparent: true, side: T.DoubleSide }));
      signM.position.set(pad.x, 7.6, pad.y + pad.r - 1.5);
      scene.add(signM);
      pad.sign = { canvas: signC, tex: signT, lastTxt: '' };
      this.updatePadSign(pad, pad.player ? 'DOCA 01 · ANDORINHA · PRONTA' : `DOCA 0${pad.id} · AGUARDANDO`, pad.player ? '#ffb547' : '#6fe3ff');
    }

    // A Andorinha do jogador estacionada na Doca 01 + Console Rápido da Doca
    const shipG = new T.Group();
    const body = R3.shipInner.clone();
    body.position.set(0, 1.95, 0);
    body.rotation.set(0, 0, 0);
    body.scale.setScalar(0.56);
    body.traverse(o => { o.visible = !(o.material === R3.flameMat || o.isSprite); });
    shipG.add(body);
    this.shipBody = body;
    const legGeo = new T.CylinderGeometry(0.14, 0.22, 2.05, 6);
    legGeo.translate(0, 1, 0);
    for (const [lx, lz] of [[4, 0], [-3.5, -3.6], [-3.5, 3.6]]) {
      const leg = new T.Mesh(legGeo, dark);
      leg.position.set(lx, -0.1, lz);
      shipG.add(leg);
    }
    shipG.position.set(DECK_PAD.x, DECK_PAD_H, DECK_PAD.y);
    shipG.rotation.y = Math.PI / 2; // proa apontada para a saída espacial sul
    scene.add(shipG);
    this.navBlink = R3.sprite(0xff5d4f, 2.6, 0.9);
    this.navBlink.position.set(DECK_PAD.x - 5.5, DECK_PAD_H + 2.2, DECK_PAD.y - 6.6);
    scene.add(this.navBlink);
    this.colliders.push({ x: DECK_PAD.x, y: DECK_PAD.y, r: 5.4, base: 0, top: 4.6 });
    this.pois.push({ x: DECK_PAD.x, y: DECK_PAD.y, h: 0, mh: 4.8, label: 'ANDORINHA · DOCA 01', act: 'ship', colorStr: 'rgba(255,181,71,0.95)' });

    // Console rápido de abastecimento e serviços ao lado da Doca 01 + Caixas de carga no hangar
    this.addKiosk(-4.5, -62.5, 0, 0xffb547, 'SERVIÇOS DA DOCA', 'market', dark);
    this.buildCargoStacks(-41, -82, rng, dark, metal);
    this.buildCargoStacks(41, -82, rng, dark, metal);

    // Inicializa o tráfego dinâmico de Naves NPC pousando e decolando nas Docas 02, 03 e 04!
    this.initHangarTraffic(s, rng);

    // =========================================================================
    // 4. ALA LESTE: MERCADO DE MINÉRIOS & OFICINA DE ENGENHARIA (x ∈ [50, 84])
    // =========================================================================
    const eastFloor = new T.Mesh(new T.PlaneGeometry(35, 45), matFloor);
    eastFloor.rotation.x = -Math.PI / 2;
    eastFloor.position.set(67, 0, 0);
    eastFloor.receiveShadow = true;
    scene.add(eastFloor);
    this.buildRoomShell(50, 84, -22, 22, 0, 9.5, 'w', 5.2, wallMat, dark, glassMat, 'e');
    this.addSign(67, 7.6, 20.8, Math.PI, 'BOLSA DE MINÉRIOS DA GUILDA', '#6fe3ff', 13, 1.8);
    this.addSign(67, 7.6, -20.8, 0, 'OFICINA & ENGENHARIA PESADA', '#ffb547', 13, 1.8);
    this.addKiosk(64, 13, 0, 0x6fe3ff, 'MERCADO DE MINÉRIOS', 'market', dark);
    this.addKiosk(64, -13, 0, 0xffb547, 'OFICINA & MELHORIAS', 'shop', dark);
    this.buildCargoStacks(76, 14, rng, dark, metal);
    // Bancada de reator em teste na Oficina
    const rig = new T.Mesh(new T.CylinderGeometry(2.2, 2.6, 3.6, 16), metal);
    rig.position.set(75, 1.8, -13);
    scene.add(rig);
    const rigCore = new T.Mesh(new T.CylinderGeometry(1.4, 1.4, 1.8, 16), new T.MeshBasicMaterial({ color: 0xffaa44 }));
    rigCore.position.set(75, 2.2, -13);
    scene.add(rigCore);
    this.colliders.push({ x: 75, y: -13, r: 3.1, base: 0, top: 4.0 });

    // =========================================================================
    // 5. ALA OESTE: CANTINA PANORÂMICA & CENTRAL DE MISSÕES (x ∈ [-84, -50])
    // =========================================================================
    const westFloor = new T.Mesh(new T.PlaneGeometry(35, 45), matFloor);
    westFloor.rotation.x = -Math.PI / 2;
    westFloor.position.set(-67, 0, 0);
    westFloor.receiveShadow = true;
    scene.add(westFloor);
    this.buildRoomShell(-84, -50, -22, 22, 0, 9.0, 'e', 5.2, wallMat, dark, glassMat, 'w');
    this.addSign(-67, 7.2, 20.8, Math.PI, 'CANTINA · O ÚLTIMO PORTO', '#7be3a0', 13, 1.8);
    this.addSign(-67, 7.2, -20.8, 0, 'QUADRO DE CONTRATOS DA GUILDA', '#b48cff', 13, 1.8);

    // Balcão curvo da Cantina + mesas com vista panorâmica para o espaço
    const barCounter = new T.Mesh(new T.BoxGeometry(2.2, 1.1, 11), new T.MeshStandardMaterial({ color: 0x423024, roughness: 0.65 }));
    barCounter.position.set(-74, 0.55, 10);
    scene.add(barCounter);
    const barTop = new T.Mesh(new T.BoxGeometry(2.5, 0.14, 11.4), metal);
    barTop.position.set(-74, 1.15, 10);
    scene.add(barTop);
    const barNeon = new T.Mesh(new T.BoxGeometry(0.18, 0.18, 11.2), amberStrip);
    barNeon.position.set(-72.7, 1.05, 10);
    scene.add(barNeon);
    this.colliders.push({ x: -74, y: 10, r: 2.2, base: 0, top: 1.6 });
    this.colliders.push({ x: -74, y: 13.5, r: 2.2, base: 0, top: 1.6 });
    this.colliders.push({ x: -74, y: 6.5, r: 2.2, base: 0, top: 1.6 });
    this.pois.push({ x: -71.8, y: 10, h: 0, label: 'CANTINA', act: 'bar', colorStr: 'rgba(123,227,160,0.95)' });

    const tableG = new T.CylinderGeometry(1.4, 1.1, 0.12, 18);
    const legT = new T.CylinderGeometry(0.1, 0.14, 0.9, 8);
    const stoolG = new T.CylinderGeometry(0.34, 0.3, 0.55, 10);
    for (const [tx, ty] of [[-62, 14], [-62, 6], [-78, -5]]) {
      const tp = new T.Mesh(tableG, dark); tp.position.set(tx, 0.95, ty); scene.add(tp);
      const tl = new T.Mesh(legT, metal); tl.position.set(tx, 0.45, ty); scene.add(tl);
      for (let i = 0; i < 3; i++) {
        const a2 = (i / 3) * TAU + tx;
        const st2 = new T.Mesh(stoolG, dark);
        st2.position.set(tx + Math.cos(a2) * 2.0, 0.28, ty + Math.sin(a2) * 2.0);
        scene.add(st2);
      }
      this.colliders.push({ x: tx, y: ty, r: 2.1, base: 0, top: 1.4 });
    }

    // Grande Terminal Holográfico de Contratos & Missões na Ala Oeste + Terminal extra no Átrio
    this.addKiosk(-65, -13, 0, 0xb48cff, 'QUADRO DE MISSÕES', 'missions', dark);
    this.addKiosk(14.5, -13.5, 0, 0xb48cff, 'CONTRATOS DA GUILDA', 'missions', dark);

    // =========================================================================
    // 6. BIODOMO HIDROPÔNICO NORTE (y = 63, r = 18)
    // =========================================================================
    const bioFloor = new T.Mesh(new T.CircleGeometry(18.2, 48), matFloor);
    bioFloor.rotation.x = -Math.PI / 2;
    bioFloor.position.set(0, 0, 63);
    bioFloor.receiveShadow = true;
    scene.add(bioFloor);
    const bioDome = new T.Mesh(new T.SphereGeometry(18.5, 36, 18, 0, TAU, 0, Math.PI / 2.1),
      new T.MeshBasicMaterial({ color: 0x7be3a0, transparent: true, opacity: 0.08, side: T.DoubleSide, depthWrite: false }));
    bioDome.position.set(0, 0, 63);
    scene.add(bioDome);
    // Espelho d'água e árvore central bioluminescente
    const pondRim = new T.Mesh(new T.TorusGeometry(3.1, 0.35, 10, 36), metal);
    pondRim.rotation.x = Math.PI / 2;
    pondRim.position.set(0, 0.32, 63);
    scene.add(pondRim);
    const pondWater = new T.Mesh(new T.CircleGeometry(3.0, 32),
      new T.MeshStandardMaterial({ color: 0x1ca8c8, emissive: 0x0b4a5e, roughness: 0.15, metalness: 0.3 }));
    pondWater.rotation.x = -Math.PI / 2;
    pondWater.position.set(0, 0.42, 63);
    scene.add(pondWater);
    const trunk = new T.Mesh(new T.CylinderGeometry(0.45, 0.85, 5.5, 10), new T.MeshStandardMaterial({ color: 0x4d3627, roughness: 0.9 }));
    trunk.position.set(0, 2.75, 63);
    scene.add(trunk);
    for (const [ox, oy, oz, cr] of [[0, 6.2, 63, 3.2], [1.8, 5.2, 64.2, 2.1], [-1.7, 5.4, 61.8, 2.2]]) {
      const crown = new T.Mesh(new T.IcosahedronGeometry(cr, 1),
        new T.MeshStandardMaterial({ color: 0x2f9e5b, emissive: 0x104a32, roughness: 0.75, flatShading: true }));
      crown.position.set(ox, oy, oz);
      scene.add(crown);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.4;
      if (Math.abs(angleDiff(a, -Math.PI / 2)) < 0.45) continue;
      const bx = Math.cos(a) * 12.5, by = 63 + Math.sin(a) * 12.5;
      const bed = new T.Mesh(new T.CylinderGeometry(1.5, 1.3, 0.55, 12), dark);
      bed.position.set(bx, 0.28, by);
      scene.add(bed);
      const bush = new T.Mesh(new T.IcosahedronGeometry(1.35, 1),
        new T.MeshStandardMaterial({ color: i % 2 ? 0x3ab87a : 0x4ad4b8, emissive: 0x0e4438, roughness: 0.7, flatShading: true }));
      bush.position.set(bx, 1.3, by);
      scene.add(bush);
      this.colliders.push({ x: bx, y: by, r: 1.65, base: 0, top: 2.3 });
    }

    // =========================================================================
    // 7. 2º ANDAR (h = 5.6 m): ANEL DE COMANDO, PASSARELA SUL & GALERIA DO HANGAR
    // =========================================================================
    const ring2 = new T.Mesh(new T.RingGeometry(14.3, 27.8, 64), mezzMat);
    ring2.rotation.x = -Math.PI / 2;
    ring2.position.y = FLOOR2_H;
    scene.add(ring2);
    const r2InTrim = new T.Mesh(new T.TorusGeometry(14.4, 0.08, 6, 64), cyanStrip);
    r2InTrim.rotation.x = Math.PI / 2;
    r2InTrim.position.y = FLOOR2_H + 0.03;
    scene.add(r2InTrim);
    // Ponte de ligação do elevador no 2º andar
    const liftBridge = new T.Mesh(new T.BoxGeometry(6.2, 0.35, 8.6), mezzMat);
    liftBridge.position.set(0, FLOOR2_H - 0.17, 11.7);
    scene.add(liftBridge);
    // Guarda-corpos internos do 2º andar (com vãos exatos para os patamares das escadas e ponte do elevador)
    this.railArc(14.6, -Math.PI, Math.PI, FLOOR2_H, [
      [-0.22, 0.26],
      [Math.PI - 0.26, Math.PI],
      [-Math.PI, -Math.PI + 0.22],
      [Math.PI / 2 - 0.24, Math.PI / 2 + 0.24],
    ]);
    this.railArc(27.4, -Math.PI, Math.PI, FLOOR2_H, [[-Math.PI / 2 - 0.18, -Math.PI / 2 + 0.18]]);

    // Portas iluminadas dos Alojamentos da Tripulação no 2º andar
    for (const daz of [0.35, 0.85, 2.3, 2.8, -0.45, -2.65]) {
      const dx = Math.cos(daz) * 27.2, dy = Math.sin(daz) * 27.2;
      const doorF = new T.Mesh(new T.BoxGeometry(2.2, 2.7, 0.4), dark);
      doorF.position.set(dx, FLOOR2_H + 1.35, dy);
      doorF.rotation.y = -daz + Math.PI / 2;
      scene.add(doorF);
      const dLight = new T.Mesh(new T.BoxGeometry(1.4, 0.16, 0.45), amberStrip);
      dLight.position.set(dx, FLOOR2_H + 2.55, dy);
      dLight.rotation.y = -daz + Math.PI / 2;
      scene.add(dLight);
    }

    // Passarela Aérea Panorâmica Sul (2º Andar, sobre o Corredor Sul)
    const skyBridge = new T.Mesh(new T.BoxGeometry(8.8, 0.35, 29), mezzMat);
    skyBridge.position.set(0, FLOOR2_H - 0.17, -38.5);
    scene.add(skyBridge);
    for (const sgn of [-1, 1]) {
      const glassWall = new T.Mesh(new T.BoxGeometry(0.18, 2.8, 26), glassMat);
      glassWall.position.set(sgn * 4.3, FLOOR2_H + 1.4, -38.5);
      scene.add(glassWall);
      this.railLine(sgn * 4.2, -25, sgn * 4.2, -51, FLOOR2_H);
    }

    // Galeria Superior & Torre de Controle de Voo sobre o Grande Hangar (h = 5.6 m)
    const catwalk = new T.Mesh(new T.BoxGeometry(81, 0.4, 11), mezzMat);
    catwalk.position.set(0, FLOOR2_H - 0.2, -55.2);
    scene.add(catwalk);
    const catTrim = new T.Mesh(new T.BoxGeometry(81, 0.12, 0.18), amberStrip);
    catTrim.position.set(0, FLOOR2_H + 0.05, -60.6);
    scene.add(catTrim);
    // Guarda-corpo frontal com vista panorâmica para todas as 4 docas do hangar (vãos nas 2 escadas laterais x = ±37.5)
    this.railLine(-35.2, -60.4, 35.2, -60.4, FLOOR2_H);
    this.addKiosk(0, -58.8, FLOOR2_H, 0x6fe3ff, 'TORRE DE CONTROLE · MAPA', 'scope', dark);

    // =========================================================================
    // 8. 3º ANDAR (h = 11.2 m): OBSERVATÓRIO ESTELAR & PLANETÁRIO HOLOGRÁFICO 3D
    // =========================================================================
    const obs3 = new T.Mesh(new T.RingGeometry(7.0, 15.7, 64), mezzMat);
    obs3.rotation.x = -Math.PI / 2;
    obs3.position.y = FLOOR3_H;
    scene.add(obs3);
    const obsTrim = new T.Mesh(new T.TorusGeometry(15.65, 0.08, 6, 64), violetStrip);
    obsTrim.rotation.x = Math.PI / 2;
    obsTrim.position.y = FLOOR3_H + 0.04;
    scene.add(obsTrim);
    this.railArc(15.4, -Math.PI, Math.PI, FLOOR3_H, [[-0.22, 0.26], [Math.PI - 0.26, Math.PI], [-Math.PI, -Math.PI + 0.22]]);

    // Telescópio Astrométrico Principal no 3º Andar
    const scope = new T.Group();
    scope.position.set(0, FLOOR3_H, -12.6);
    const sped = new T.Mesh(new T.CylinderGeometry(0.45, 0.65, 1.1, 12), dark);
    sped.position.y = 0.55;
    scope.add(sped);
    const tube = new T.Mesh(new T.CylinderGeometry(0.28, 0.38, 2.8, 14), metal);
    tube.position.set(0, 1.7, -0.4);
    tube.rotation.x = 1.05;
    scope.add(tube);
    const sglow = R3.sprite(0xb48cff, 3.2, 0.6);
    sglow.position.set(0, 2.4, -1.0);
    scope.add(sglow);
    scene.add(scope);
    this.colliders.push({ x: 0, y: -12.6, r: 1.3, base: FLOOR3_H, top: FLOOR3_H + 2.5 });
    this.pois.push({ x: 0, y: -12.6, h: FLOOR3_H, label: 'OBSERVATÓRIO ESTELAR', act: 'scope', colorStr: 'rgba(180,140,255,0.95)' });

    // Planetário Holográfico 3D (Orrery) projetando o sistema estelar atual em tempo real!
    this.orrery = new T.Group();
    this.orrery.position.set(0, FLOOR3_H + 1.8, -9.2);
    const orrBase = new T.Mesh(new T.CylinderGeometry(1.5, 1.8, 0.85, 20), dark);
    orrBase.position.y = -1.38;
    this.orrery.add(orrBase);
    const orrStar = new T.Mesh(new T.SphereGeometry(0.42, 16, 12),
      new T.MeshBasicMaterial({ color: stT.blackhole ? 0xff9650 : stT.color }));
    this.orrery.add(orrStar);
    this.orrPlanets = [];
    sec.planets.slice(0, 5).forEach((pl, idx) => {
      const orR = 0.85 + idx * 0.42;
      const ringO = new T.Mesh(new T.RingGeometry(orR - 0.015, orR + 0.015, 40),
        new T.MeshBasicMaterial({ color: 0x6fe3ff, transparent: true, opacity: 0.35, side: T.DoubleSide }));
      ringO.rotation.x = -Math.PI / 2;
      this.orrery.add(ringO);
      const pCol = pl.type.palette[Math.floor(pl.type.palette.length / 2)][1];
      const pm = new T.Mesh(new T.SphereGeometry(clamp(pl.r / 750, 0.1, 0.24), 12, 8),
        new T.MeshBasicMaterial({ color: pCol, transparent: true, opacity: 0.9 }));
      this.orrery.add(pm);
      this.orrPlanets.push({ mesh: pm, r: orR, speed: 0.6 / (1 + idx * 0.45), a0: idx * 1.7 });
    });
    scene.add(this.orrery);
    this.colliders.push({ x: 0, y: -9.2, r: 1.7, base: FLOOR3_H, top: FLOOR3_H + 2.2 });

    // Escadas instanciadas + patamares + postes de guarda-corpo instanciados
    this.buildStairs(metal, dark, mezzMat, amberStrip);
    const postG = new T.CylinderGeometry(0.05, 0.05, 1.05, 6);
    const posts = new T.InstancedMesh(postG, metal, Math.max(1, this.postSpots.length));
    const m4 = new T.Matrix4();
    this.postSpots.forEach((p, i) => { m4.setPosition(p.x, p.h + 0.55, p.y); posts.setMatrixAt(i, m4); });
    posts.count = this.postSpots.length;
    posts.frustumCulled = false;
    scene.add(posts);

    // =========================================================================
    // 9. TRIPULAÇÃO, COMANDANTES, CONTRATANTES E PILOTOS NOS 3 ANDARES
    // =========================================================================
    const suits = [
      [0xd6e0f5, 0x222c44, 0xffb547], [0xc9d4e8, 0x3a2a42, 0xb48cff],
      [0xe8d9c9, 0x2a4238, 0x7be3a0], [0xd9e2f2, 0x42302a, 0xff8a5c],
      [0xe8ecf2, 0x2a3142, 0x6fe3ff], [0xc2e2d4, 0x1f3a32, 0x7be3a0],
    ];
    const names = [...DECK_NAMES].sort(() => rng.next() - 0.5);
    const defs = [
      // Contratantes & especialistas com missões e serviços
      { role: 'comandante', titleRole: 'COMANDANTE DA ESTAÇÃO', giver: true, openTab: 'missions', x: 3.6, y: -11.2, h: FLOOR3_H, a: -2.1, lines: DECK_CMD_LINES, chatty: 0.6 },
      { role: 'agente', titleRole: 'AGENTE DE CONTRATOS DA GUILDA', giver: true, openTab: 'missions', x: -62.5, y: -11.5, h: 0, a: -0.7, lines: DECK_CMD_LINES, chatty: 0.7 },
      { role: 'mecânico', titleRole: 'ENGENHEIRO-CHEFE', giver: true, openTab: 'shop', x: 66.5, y: -10.5, h: 0, a: 2.5, lines: DECK_MECH_LINES, chatty: 0.55 },
      { role: 'botanico', titleRole: 'CHEFE DO BIODOMO', giver: true, x: 5.2, y: 60.5, h: 0, a: 2.3, lines: DECK_BIO_LINES, chatty: 0.55 },
      { role: 'controlador', titleRole: 'CONTROLE DE VOO', giver: true, x: 4.2, y: -57.8, h: FLOOR2_H, a: -Math.PI / 2, lines: DECK_ATC_LINES, chatty: 0.65 },
      { role: 'barman', titleRole: 'CANTINA O ÚLTIMO PORTO', openTab: 'bar', x: -75.8, y: 10.0, h: 0, a: 0, lines: DECK_BAR_LINES, chatty: 0.92 },
      // Fregueses e tripulantes andando pelas alas e andares
      { role: 'freguês', x: -63.4, y: 13.4, h: 0, a: -0.5, lines: DECK_BAR_LINES, chatty: 0.9 },
      { role: 'freguês', x: -63.2, y: 5.4, h: 0, a: 0.8, lines: DECK_BAR_LINES, chatty: 0.85 },
      { role: 'mercador', openTab: 'market', x: 66.5, y: 10.8, h: 0, a: -2.4, lines: DECK_CREW_LINES, chatty: 0.5 },
      { role: 'tripulante', wander: 'atrio', x: 14, y: 11, h: 0, lines: DECK_CREW_LINES, chatty: 0.5 },
      { role: 'tripulante', wander: 'atrio', x: -15, y: 9, h: 0, lines: DECK_CREW_LINES, chatty: 0.5 },
      { role: 'tripulante', wander: 'hangar', x: 2, y: -64, h: 0, lines: DECK_ATC_LINES, chatty: 0.5 },
      { role: 'tripulante', wander: 'ring2', x: 19, y: -8, h: FLOOR2_H, lines: DECK_CMD_LINES, chatty: 0.45 },
    ];
    // História: o inspetor que arquivou o caso Brannam fica no balcão da Guilda da Estação Colibri
    if (s.st.name === 'Estação Colibri') {
      defs.push({ role: 'inspetor', titleRole: 'INSPETOR DA GUILDA', fixedName: 'Inspetor Hollis Varga', story: true, x: -58.6, y: -14.2, h: 0, a: -0.4,
        lines: ['Regulamento é regulamento, piloto.', 'Tenho relatório para fechar.', 'Tarsa? Lugar de sal e de problema.'], chatty: 0.25 });
    }
    defs.forEach((d, i) => {
      const [sc, dc, gc] = suits[i % suits.length];
      const f = this.makeFigure(sc, dc, gc);
      const n = {
        ...d, name: d.fixedName || names[i % names.length], g: f.g, legs: f.legs, arms: f.arms, a: d.a ?? rng.range(0, TAU),
        tx: d.x, ty: d.y, wait: rng.range(0, 4), phase: rng.range(0, TAU), moving: false,
        say: null, sayCd: rng.range(2, 8),
      };
      f.g.position.set(n.x, n.h, n.y);
      f.g.rotation.y = -n.a;
      scene.add(f.g);
      s.npcs.push(n);
      if (!n.wander) this.colliders.push({ x: n.x, y: n.y, r: 0.55, base: n.h, top: n.h + 1.9 });
    });

    // Astronauta do jogador
    Surface.buildAstronaut.call(this);
  },

  // ---- Construtor de corredores pressurizados sci-fi ----
  buildCorridor(cx, cy, w, d, fh, ch, axis, stripMat, wallMat, dark, floorMat, glassMat) {
    const T = THREE, scene = this.scene;
    const fl = new T.Mesh(new T.PlaneGeometry(w, d), floorMat);
    fl.rotation.x = -Math.PI / 2;
    fl.position.set(cx, fh + 0.005, cy);
    fl.receiveShadow = true;
    scene.add(fl);
    const roof = new T.Mesh(new T.BoxGeometry(w + 0.8, 0.35, d), dark);
    roof.position.set(cx, ch + 0.15, cy);
    scene.add(roof);

    const len = axis === 'ns' ? d : w;
    const span = axis === 'ns' ? w : d;
    // Faixa luminosa contínua no teto e no piso do corredor
    const cStrip = new T.Mesh(new T.BoxGeometry(axis === 'ns' ? 0.45 : len - 1, 0.12, axis === 'ns' ? len - 1 : 0.45), stripMat);
    cStrip.position.set(cx, ch - 0.06, cy);
    scene.add(cStrip);
    const fStrip = new T.Mesh(new T.PlaneGeometry(axis === 'ns' ? 0.3 : len - 1, axis === 'ns' ? len - 1 : 0.3), stripMat);
    fStrip.rotation.x = -Math.PI / 2;
    fStrip.position.set(cx, fh + 0.02, cy);
    scene.add(fStrip);

    // Paredes laterais com janelas panorâmicas para o espaço + arcos nervurados a cada 5 m
    for (const sgn of [-1, 1]) {
      // Mureta baixa + viga alta + vidro espacial no meio
      const lowW = new T.Mesh(new T.BoxGeometry(axis === 'ns' ? 0.45 : len, 1.25, axis === 'ns' ? len : 0.45), wallMat);
      const hiW = new T.Mesh(new T.BoxGeometry(axis === 'ns' ? 0.45 : len, 1.15, axis === 'ns' ? len : 0.45), wallMat);
      const win = new T.Mesh(new T.BoxGeometry(axis === 'ns' ? 0.12 : len - 1, ch - 2.4, axis === 'ns' ? len - 1 : 0.12), glassMat);
      if (axis === 'ns') {
        lowW.position.set(cx + sgn * (span / 2 + 0.2), fh + 0.62, cy);
        hiW.position.set(cx + sgn * (span / 2 + 0.2), ch - 0.57, cy);
        win.position.set(cx + sgn * (span / 2 + 0.15), fh + (ch / 2), cy);
      } else {
        lowW.position.set(cx, fh + 0.62, cy + sgn * (span / 2 + 0.2));
        hiW.position.set(cx, ch - 0.57, cy + sgn * (span / 2 + 0.2));
        win.position.set(cx, fh + (ch / 2), cy + sgn * (span / 2 + 0.15));
      }
      scene.add(lowW, hiW, win);
    }

    const nRibs = Math.max(2, Math.floor(len / 5.2));
    for (let i = 0; i <= nRibs; i++) {
      const off = -len / 2 + 1.2 + (i / nRibs) * (len - 2.4);
      for (const sgn of [-1, 1]) {
        const post = new T.Mesh(new T.BoxGeometry(0.65, ch, 0.65), dark);
        if (axis === 'ns') post.position.set(cx + sgn * (span / 2), fh + ch / 2, cy + off);
        else post.position.set(cx + off, fh + ch / 2, cy + sgn * (span / 2));
        scene.add(post);
      }
      const header = new T.Mesh(new T.BoxGeometry(axis === 'ns' ? span + 0.6 : 0.65, 0.45, axis === 'ns' ? 0.65 : span + 0.6), dark);
      if (axis === 'ns') header.position.set(cx, ch - 0.22, cy + off);
      else header.position.set(cx + off, ch - 0.22, cy);
      scene.add(header);
    }
  },

  // Paredes e janelão panorâmico para as Alas Leste e Oeste
  buildRoomShell(x0, x1, y0, y1, fh, ch, doorSide, doorHalfW, wallMat, dark, glassMat, viewSide) {
    const T = THREE, scene = this.scene;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = x1 - x0, d = y1 - y0;
    const roof = new T.Mesh(new T.BoxGeometry(w + 0.8, 0.5, d + 0.8), dark);
    roof.position.set(cx, ch + 0.25, cy);
    scene.add(roof);
    // Paredes Norte e Sul
    for (const py of [y0 - 0.25, y1 + 0.25]) {
      const mw = new T.Mesh(new T.BoxGeometry(w + 0.8, ch, 0.5), wallMat);
      mw.position.set(cx, fh + ch / 2, py);
      scene.add(mw);
    }
    // Parede com porta do corredor
    const doorX = doorSide === 'w' ? x0 - 0.25 : x1 + 0.25;
    const segLen = (d / 2) - doorHalfW;
    for (const sgn of [-1, 1]) {
      const seg = new T.Mesh(new T.BoxGeometry(0.5, ch, segLen), wallMat);
      seg.position.set(doorX, fh + ch / 2, sgn * (doorHalfW + segLen / 2));
      scene.add(seg);
    }
    const lintel = new T.Mesh(new T.BoxGeometry(0.5, ch - 5.2, doorHalfW * 2), wallMat);
    lintel.position.set(doorX, 5.2 + (ch - 5.2) / 2, 0);
    scene.add(lintel);

    // Parede externa oposta: grande vitral espacial panorâmico!
    const vx = viewSide === 'w' ? x0 - 0.2 : x1 + 0.2;
    const sill = new T.Mesh(new T.BoxGeometry(0.45, 1.1, d), dark);
    sill.position.set(vx, 0.55, cy);
    scene.add(sill);
    const topB = new T.Mesh(new T.BoxGeometry(0.45, 1.4, d), dark);
    topB.position.set(vx, ch - 0.7, cy);
    scene.add(topB);
    const pane = new T.Mesh(new T.BoxGeometry(0.14, ch - 2.5, d - 1), glassMat);
    pane.position.set(vx, 1.1 + (ch - 2.5) / 2, cy);
    scene.add(pane);
    for (let ky = y0 + 6; ky <= y1 - 6; ky += 8) {
      const mullion = new T.Mesh(new T.BoxGeometry(0.5, ch, 0.5), dark);
      mullion.position.set(vx, ch / 2, ky);
      scene.add(mullion);
    }
  },

  buildCargoStacks(cx, cy, rng, dark, metal) {
    const T = THREE, cols = [0xffb547, 0x6fe3ff, 0x7be3a0, 0x566688];
    for (let i = 0; i < 4; i++) {
      const ox = cx + (i % 2) * 2.4 - 1.2, oy = cy + Math.floor(i / 2) * 2.6 - 1.3;
      const h = 1.4 + (i % 2) * 0.9;
      const box = new T.Mesh(new T.BoxGeometry(2.0, h, 2.1),
        new T.MeshStandardMaterial({ color: cols[i % cols.length], roughness: 0.6, metalness: 0.3 }));
      box.position.set(ox, h / 2, oy);
      box.castShadow = true;
      this.scene.add(box);
    }
    this.colliders.push({ x: cx, y: cy, r: 3.1, base: 0, top: 3.0 });
  },

  addKiosk(x, y, h, color, label, act, dark) {
    const T = THREE, g = new T.Group();
    g.position.set(x, h, y);
    const ped = new T.Mesh(new T.BoxGeometry(1.1, 1.15, 0.75), dark);
    ped.position.y = 0.58;
    g.add(ped);
    const holo = new T.Mesh(new T.PlaneGeometry(1.75, 1.05),
      new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false }));
    holo.position.y = 1.95;
    g.add(holo);
    this.holos.push(holo);
    const glow = R3.sprite(color, 3.6, 0.52);
    glow.position.y = 1.95;
    g.add(glow);
    this.scene.add(g);
    this.colliders.push({ x, y, r: 1.2, base: h, top: h + 2.4 });
    this.pois.push({ x, y, h, label, act, colorStr: `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},0.95)` });
  },

  addSign(x, h, y, rotY, text, hexColor, w = 9.5, ht = 1.55) {
    const T = THREE;
    const m = new T.Mesh(new T.PlaneGeometry(w, ht),
      new T.MeshBasicMaterial({ map: new T.CanvasTexture(this.signCanvas(text, hexColor)), transparent: true, side: T.DoubleSide }));
    m.position.set(x, h, y);
    m.rotation.y = rotY;
    this.scene.add(m);
  },

  updatePadSign(pad, text, hexColor) {
    if (!pad.sign || pad.sign.lastTxt === text) return;
    pad.sign.lastTxt = text;
    const c = pad.sign.canvas, ctx = c.getContext('2d');
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(6,12,26,0.88)';
    ctx.fillRect(0, 0, 512, 96);
    ctx.strokeStyle = hexColor;
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 504, 88);
    ctx.fillStyle = hexColor;
    ctx.font = '700 28px Oxanium, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 50, 484);
    pad.sign.tex.needsUpdate = true;
  },

  // ---- Sistema Vivo de Naves NPC Pousando e Decolando nos Hangares ----
  initHangarTraffic(s, rng) {
    const T = THREE;
    const npcPads = this.pads.filter(p => !p.player);
    // Estados iniciais escalonados: Doca 02 já entrando pelo escudo para pousar! Doca 03 atracada! Doca 04 prestes a decolar!
    const initStates = [
      { state: 'approach', timer: 3.6 },
      { state: 'docked', timer: 16 },
      { state: 'docked', timer: 4.5 },
    ];

    npcPads.forEach((pad, idx) => {
      const bay = {
        pad,
        role: pad.roles[0],
        shipName: genName(rng),
        state: initStates[idx].state,
        t: initStates[idx].timer,
        dur: initStates[idx].state === 'approach' ? 7.5 : 22,
        x: pad.x, y: pad.y, h: DECK_PAD_H + 1.9, rotY: Math.PI / 2, pitch: 0,
        model: null, gear: null, vJet: null, ring: null, ringT: 1,
        collider: { x: pad.x, y: pad.y, r: 6.2, base: 0, top: 0 }, // top=0 desativa quando em voo alto
        pilot: null,
      };

      // Cria piloto visitante ao lado da doca (visível enquanto a nave está atracada)
      const [sc, dc, gc] = [[0xd6e2f0, 0x243048, 0x6fe3ff], [0xf0dfc8, 0x3a2b20, 0xffb547], [0xd4e8dc, 0x1e3830, 0x7be3a0]][idx % 3];
      const fig = this.makeFigure(sc, dc, gc);
      const px = pad.x + (pad.x > 0 ? -7.2 : 7.2), py = pad.y + 6.0;
      const pilotNpc = {
        role: 'piloto', titleRole: `PILOTO · DOCA 0${pad.id}`, giver: true,
        name: `Cap. ${genName(rng)}`,
        x: px, y: py, h: 0, a: pad.x > 0 ? 0.4 : Math.PI - 0.4,
        g: fig.g, legs: fig.legs, arms: fig.arms,
        lines: DECK_PILOT_LINES, chatty: 0.65,
        tx: px, ty: py, wait: 5, phase: idx, moving: false, say: null, sayCd: 4 + idx * 3,
        hidden: bay.state !== 'docked',
      };
      fig.g.position.set(px, 0, py);
      fig.g.rotation.y = -pilotNpc.a;
      fig.g.visible = !pilotNpc.hidden;
      this.scene.add(fig.g);
      s.npcs.push(pilotNpc);
      bay.pilot = pilotNpc;

      // Anel de vapor/poeira do pouso vertical
      const rGeo = new T.RingGeometry(0.55, 1, 36);
      rGeo.rotateX(-Math.PI / 2);
      bay.ring = new T.Mesh(rGeo, new T.MeshBasicMaterial({ color: 0x9ad8ff, blending: T.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide }));
      bay.ring.position.set(pad.x, DECK_PAD_H + 0.15, pad.y);
      bay.ring.visible = false;
      this.scene.add(bay.ring);

      this.colliders.push(bay.collider);
      this.spawnBayShip(bay, rng);
      s.hangarBays.push(bay);
    });
  },

  spawnBayShip(bay, rng) {
    const T = THREE;
    if (bay.holder) this.scene.remove(bay.holder);
    bay.role = bay.pad.roles[Math.floor((rng ? rng.next() : Math.random()) * bay.pad.roles.length)];
    bay.shipName = genName(rng || makeRng((performance.now() | 0) ^ (bay.pad.id * 997)));

    const holder = new T.Group();
    const built = R3.buildNpcShipModel(bay.role, true);
    built.g.scale.setScalar(0.54);
    holder.add(built.g);

    // Trem de pouso retrátil da nave NPC
    const gear = new T.Group();
    const legGeo = new T.CylinderGeometry(0.13, 0.2, 1.9, 6);
    legGeo.translate(0, 0.95, 0);
    const legMat = new T.MeshStandardMaterial({ color: 0x333e58, metalness: 0.6, roughness: 0.45 });
    for (const [lx, lz] of [[3.4, 0], [-3.2, -2.6], [-3.2, 2.6]]) {
      const l = new T.Mesh(legGeo, legMat);
      l.position.set(lx, -1.85, lz);
      gear.add(l);
    }
    holder.add(gear);

    // Jatos verticais de pouso/decolagem
    const jGeo = new T.ConeGeometry(0.9, 3.2, 12, 1, true);
    jGeo.rotateX(Math.PI);
    jGeo.translate(0, -1.6, 0);
    const vJet = new T.Mesh(jGeo, new T.MeshBasicMaterial({ color: 0x6fe3ff, blending: T.AdditiveBlending, transparent: true, opacity: 0.75, depthWrite: false, side: T.DoubleSide }));
    vJet.position.y = -0.6;
    holder.add(vJet);

    holder.rotation.order = 'YXZ';
    this.scene.add(holder);
    bay.holder = holder;
    bay.built = built;
    bay.gear = gear;
    bay.vJet = vJet;
  },

  triggerShieldRipple(wx, wh) {
    if (!this.shieldPortalMat) return;
    const u = clamp((wx + 43) / 86, 0.08, 0.92);
    const v = clamp((wh - 0.5) / 16.5, 0.1, 0.9);
    this.shieldPortalMat.uniforms.ripplePos.value.set(u, v);
    G.deck.rippleT = 0.001;
    // Som sutil se o jogador estiver perto do hangar
    if (G.deck.y < -35) Sfx.hangarPass();
  },

  updateHangarTraffic(dt, realTime) {
    const s = G.deck;
    if (this.shieldPortalMat) {
      this.shieldPortalMat.uniforms.time.value = realTime;
      if (s.rippleT < 1.6) s.rippleT += dt;
      this.shieldPortalMat.uniforms.rippleT.value = s.rippleT;
    }
    for (let i = 0; i < this.approachLights.length; i++) {
      const al = this.approachLights[i];
      const wave = Math.floor((realTime * 5) % 7) + 1;
      al.sp.material.opacity = (8 - al.k) === wave ? 0.95 : 0.22;
    }

    for (const bay of s.hangarBays) {
      const pad = bay.pad;
      const prevY = bay.y;
      bay.t -= dt;

      if (bay.state === 'empty') {
        bay.holder.visible = false;
        bay.collider.top = 0;
        bay.pilot.hidden = true;
        bay.pilot.g.visible = false;
        this.updatePadSign(pad, `DOCA 0${pad.id} · CORREDOR LIVRE`, '#6fe3ff');
        for (const b of pad.beacons) { b.material.color.set(0x6fe3ff); b.material.opacity = 0.35; }
        if (bay.t <= 0) {
          this.spawnBayShip(bay);
          bay.state = 'approach';
          bay.dur = 7.5;
          bay.t = bay.dur;
          bay.y = -255;
        }
        continue;
      }

      bay.holder.visible = true;
      const roleLbl = SHIP_ROLES[bay.role]?.label.toUpperCase() || 'NAVE';

      if (bay.state === 'approach') {
        const u = clamp(1 - bay.t / bay.dur, 0, 1);
        const e = 1 - Math.pow(1 - u, 2.3);
        bay.x = lerp(pad.x * 0.72, pad.x, e);
        bay.y = lerp(-255, pad.y, e);
        bay.h = lerp(9.8, 7.6, smooth(u));
        // Entra apontando para dentro (+y → rotY = -Math.PI/2) e gira suave no final para alinhar à doca
        const turnU = smooth(clamp((u - 0.72) / 0.28, 0, 1));
        bay.rotY = lerp(-Math.PI / 2, Math.PI / 2, turnU);
        bay.pitch = lerp(-0.06, 0.05, u) * (1 - turnU);
        bay.gear.visible = u > 0.65;
        bay.vJet.visible = u > 0.55;
        if (bay.vJet.visible) bay.vJet.scale.set(1, 0.6 + Math.random() * 0.4, 1);
        if (bay.built.glow) bay.built.glow.material.opacity = lerp(0.95, 0.35, u);
        bay.collider.top = 0;
        if (prevY < HANGAR_PORTAL_Y && bay.y >= HANGAR_PORTAL_Y) this.triggerShieldRipple(bay.x, bay.h);
        this.updatePadSign(pad, `DOCA 0${pad.id} · POUSANDO · ${roleLbl} ${bay.shipName.toUpperCase()}`, '#ffb547');
        const blink = Math.sin(realTime * 11) > 0;
        for (const b of pad.beacons) { b.material.color.set(0xffb547); b.material.opacity = blink ? 0.95 : 0.15; }
        if (bay.t <= 0) {
          bay.state = 'descent';
          bay.dur = 4.0;
          bay.t = bay.dur;
        }
      } else if (bay.state === 'descent') {
        const u = clamp(1 - bay.t / bay.dur, 0, 1);
        bay.x = pad.x; bay.y = pad.y;
        bay.h = lerp(7.6, DECK_PAD_H + 1.9, smooth(u));
        bay.rotY = Math.PI / 2;
        bay.pitch = 0;
        bay.gear.visible = true;
        bay.vJet.visible = true;
        bay.vJet.scale.set(1.15, (0.8 + Math.random() * 0.5) * (1.2 - u * 0.5), 1.15);
        if (bay.built.glow) bay.built.glow.material.opacity = 0.2;
        bay.collider.top = bay.h < 4.5 ? 4.8 : 0;
        const blink = Math.sin(realTime * 13) > 0;
        for (const b of pad.beacons) { b.material.color.set(0xffb547); b.material.opacity = blink ? 1 : 0.15; }
        if (bay.t <= 0) {
          bay.state = 'docked';
          bay.dur = 20 + Math.random() * 14;
          bay.t = bay.dur;
          bay.ringT = 0.001;
          bay.pilot.name = `Cap. ${bay.shipName}`;
          bay.pilot.hidden = false;
          bay.pilot.g.visible = true;
          if (dist(s.x, s.y, pad.x, pad.y) < 55) Sfx.noise(0.35, 0.08, 420);
        }
      } else if (bay.state === 'docked') {
        bay.x = pad.x; bay.y = pad.y; bay.h = DECK_PAD_H + 1.9;
        bay.rotY = Math.PI / 2; bay.pitch = 0;
        bay.gear.visible = true;
        bay.vJet.visible = false;
        if (bay.built.glow) bay.built.glow.material.opacity = 0.08;
        bay.collider.top = 4.8;
        this.updatePadSign(pad, `DOCA 0${pad.id} · ${roleLbl} ${bay.shipName.toUpperCase()}`, '#7be3a0');
        for (const b of pad.beacons) { b.material.color.set(0x7be3a0); b.material.opacity = 0.72; }
        if (bay.t <= 0) {
          bay.state = 'liftoff';
          bay.dur = 3.6;
          bay.t = bay.dur;
          bay.ringT = 0.001;
          bay.pilot.hidden = true;
          bay.pilot.g.visible = false;
          bay.pilot.say = null;
        }
      } else if (bay.state === 'liftoff') {
        const u = clamp(1 - bay.t / bay.dur, 0, 1);
        bay.x = pad.x; bay.y = pad.y;
        bay.h = lerp(DECK_PAD_H + 1.9, 8.2, smooth(u));
        bay.rotY = Math.PI / 2;
        bay.pitch = -0.05 * u;
        bay.gear.visible = u < 0.65;
        bay.vJet.visible = true;
        bay.vJet.scale.set(1.2, 0.9 + Math.random() * 0.6, 1.2);
        if (bay.built.glow) bay.built.glow.material.opacity = 0.3 + u * 0.5;
        bay.collider.top = bay.h < 4.5 ? 4.8 : 0;
        this.updatePadSign(pad, `DOCA 0${pad.id} · DECOLANDO · AFASTE-SE`, '#ffb547');
        const blink = Math.sin(realTime * 14) > 0;
        for (const b of pad.beacons) { b.material.color.set(0xff5d4f); b.material.opacity = blink ? 1 : 0.15; }
        if (bay.t <= 0) {
          bay.state = 'depart';
          bay.dur = 5.6;
          bay.t = bay.dur;
        }
      } else if (bay.state === 'depart') {
        const u = clamp(1 - bay.t / bay.dur, 0, 1);
        const e = u * u * (2.2 - 1.2 * u);
        bay.x = lerp(pad.x, pad.x * 0.8, u);
        bay.y = lerp(pad.y, -290, e);
        bay.h = lerp(8.2, 11.5, u);
        bay.rotY = Math.PI / 2;
        bay.pitch = -0.06;
        bay.gear.visible = false;
        bay.vJet.visible = u < 0.25;
        if (bay.built.glow) bay.built.glow.material.opacity = 0.98;
        bay.collider.top = 0;
        if (prevY > HANGAR_PORTAL_Y && bay.y <= HANGAR_PORTAL_Y) this.triggerShieldRipple(bay.x, bay.h);
        if (bay.t <= 0) {
          bay.state = 'empty';
          bay.t = 5 + Math.random() * 8;
        }
      }

      // Aplica transformação 3D da nave NPC
      bay.holder.position.set(bay.x, bay.h, bay.y);
      bay.holder.rotation.set(0, bay.rotY, bay.pitch);

      // Onda expansiva de vapor no piso da doca ao tocar/decolar
      if (bay.ringT < 1) {
        bay.ringT += dt * 1.25;
        const rk = clamp(bay.ringT, 0, 1);
        bay.ring.visible = true;
        bay.ring.scale.setScalar(lerp(2.5, 13.5, rk));
        bay.ring.material.opacity = (1 - rk) * 0.45;
      } else {
        bay.ring.visible = false;
      }
    }
  },

  // ---- Escadas, Guarda-Corpos e Figuras ----
  stairDef(x0, y0, x1, y1, w, h0, h1, land = 2.0, landRail = 0) {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    return { x0, y0, x1, y1, w, h0, h1, dx, dy, len, ux: dx / len, uy: dy / len, rise: h1 - h0, land, landRail };
  },

  buildStairs(metal, dark, mezzMat, stripMat) {
    const T = THREE;
    let count = 0;
    for (const st of this.stairs) count += Math.ceil(st.len / 0.56);
    const steps = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), dark, count);
    const m4 = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), v = new T.Vector3(), sc = new T.Vector3();
    let i = 0;
    for (const st of this.stairs) {
      const n = Math.ceil(st.len / 0.56), run = st.len / n, riseH = st.rise / n;
      const az = Math.atan2(st.dy, st.dx);
      e.set(0, -az + Math.PI / 2, 0);
      q.setFromEuler(e);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const top = st.h0 + (k + 1) * riseH;
        v.set(st.x0 + st.dx * t, top - 0.09, st.y0 + st.dy * t);
        sc.set(st.w, 0.18, run + 0.08);
        m4.compose(v, q, sc);
        steps.setMatrixAt(i++, m4);
      }
      // Faixas luminosas de sinalização no 1º e no último degrau
      if (stripMat) {
        for (const [sx, sy, sh] of [[st.x0, st.y0, st.h0 + 0.03], [st.x1, st.y1, st.h1 + 0.02]]) {
          const glowBar = new T.Mesh(new T.BoxGeometry(st.w - 0.16, 0.05, 0.14), stripMat);
          glowBar.position.set(sx, sh, sy);
          glowBar.rotation.y = -az + Math.PI / 2;
          this.scene.add(glowBar);
        }
      }
      // Patamar estrutural superior conectando a escada ao pavimento acima
      if (st.landRail > 0 && mezzMat) {
        const bLen = st.landRail + 0.8;
        const bridge = new T.Mesh(new T.BoxGeometry(st.w + 0.24, 0.3, bLen), mezzMat);
        bridge.position.set(st.x1 + st.ux * (bLen * 0.5 - 0.2), st.h1 - 0.15, st.y1 + st.uy * (bLen * 0.5 - 0.2));
        bridge.rotation.y = -az + Math.PI / 2;
        this.scene.add(bridge);
      }
      const slope = Math.atan2(st.rise, st.len), slant = Math.hypot(st.len, st.rise);
      for (const side of [-1, 1]) {
        const ox = -st.uy * side * (st.w / 2 + 0.12), oy = st.ux * side * (st.w / 2 + 0.12);
        // Longarina lateral metálica + corrimão inclinado
        const stringer = new T.Mesh(new T.BoxGeometry(slant, 0.22, 0.11), metal);
        stringer.position.set((st.x0 + st.x1) / 2 + ox, (st.h0 + st.h1) / 2 - 0.12, (st.y0 + st.y1) / 2 + oy);
        stringer.rotation.order = 'YXZ';
        stringer.rotation.set(0, -az, slope);
        this.scene.add(stringer);
        const tube = new T.Mesh(new T.BoxGeometry(slant, 0.07, 0.07), metal);
        tube.position.set((st.x0 + st.x1) / 2 + ox, (st.h0 + st.h1) / 2 + 1.04, (st.y0 + st.y1) / 2 + oy);
        tube.rotation.order = 'YXZ';
        tube.rotation.set(0, -az, slope);
        this.scene.add(tube);
        const nPosts = Math.max(2, Math.round(st.len / 1.8));
        for (let k = 0; k <= nPosts; k++) {
          const t = k / nPosts, ph = lerp(st.h0, st.h1, t);
          this.postSpots.push({ x: st.x0 + st.dx * t + ox, y: st.y0 + st.dy * t + oy, h: ph });
        }
        if (st.landRail > 0) {
          const lTube = new T.Mesh(new T.BoxGeometry(st.landRail, 0.07, 0.07), metal);
          lTube.position.set(st.x1 + st.ux * (st.landRail * 0.5) + ox, st.h1 + 1.06, st.y1 + st.uy * (st.landRail * 0.5) + oy);
          lTube.rotation.y = -az;
          this.scene.add(lTube);
          this.postSpots.push({ x: st.x1 + st.ux * st.landRail + ox, y: st.y1 + st.uy * st.landRail + oy, h: st.h1 });
        }
      }
    }
    steps.frustumCulled = false;
    this.scene.add(steps);
  },

  railArc(r, a0, a1, base, gaps = []) {
    const T = THREE;
    const inGap = a => gaps.some(g => a >= g[0] && a <= g[1]);
    const len = (a1 - a0) * r, n = Math.max(2, Math.round(len / 1.6));
    for (let k = 0; k <= n; k++) {
      const a = a0 + (a1 - a0) * (k / n);
      if (inGap(a)) continue;
      this.postSpots.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, h: base });
    }
    const sorted = [...gaps].sort((a, b) => a[0] - b[0]);
    let cur = a0;
    const segs = [];
    for (const [g0, g1] of sorted) {
      if (g0 > cur) segs.push([cur, Math.min(a1, g0)]);
      cur = Math.max(cur, g1);
    }
    if (cur < a1) segs.push([cur, a1]);
    const mat = new T.MeshStandardMaterial({ color: 0x8e9cb8, metalness: 0.6, roughness: 0.4 });
    for (const [s0, s1] of segs) {
      if (s1 - s0 < 0.05) continue;
      const tube = new T.Mesh(new T.TorusGeometry(r, 0.05, 6, Math.max(8, Math.round((s1 - s0) * r / 0.9)), s1 - s0), mat);
      tube.rotation.set(-Math.PI / 2, 0, -s1);
      tube.position.y = base + 1.08;
      this.scene.add(tube);
    }
  },

  railLine(x0, y0, x1, y1, base) {
    const T = THREE;
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    const n = Math.max(2, Math.round(len / 1.6));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      this.postSpots.push({ x: x0 + dx * t, y: y0 + dy * t, h: base });
    }
    const tube = new T.Mesh(new T.BoxGeometry(len, 0.06, 0.06),
      new T.MeshStandardMaterial({ color: 0x8e9cb8, metalness: 0.6, roughness: 0.4 }));
    tube.position.set((x0 + x1) / 2, base + 1.08, (y0 + y1) / 2);
    tube.rotation.y = -Math.atan2(dy, dx);
    this.scene.add(tube);
  },

  makeFigure(suitC, darkC, glowC) {
    const T = THREE;
    const g = new T.Group();
    const suit = new T.MeshStandardMaterial({ color: suitC, roughness: 0.58, metalness: 0.08 });
    const dark = new T.MeshStandardMaterial({ color: darkC, roughness: 0.7 });
    const glow = new T.MeshBasicMaterial({ color: glowC });
    const skin = new T.MeshStandardMaterial({ color: 0xd9b48f, roughness: 0.65 });
    const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, parent = g) => {
      const m = new T.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.scale.set(sx, sy, sz);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    const sph = new T.SphereGeometry(1, 14, 10);
    add(new T.CylinderGeometry(0.3, 0.27, 0.66, 12), suit, 0, 1.08, 0);
    add(sph, suit, 0, 0.74, 0, 0.29, 0.17, 0.25);
    add(sph, skin, 0, 1.6, 0, 0.21, 0.23, 0.21);
    add(sph, dark, 0.02, 1.7, 0, 0.22, 0.14, 0.22);
    add(new T.BoxGeometry(0.05, 0.09, 0.3), glow, 0.29, 1.2, 0);
    const limb = (y, z, w, len, mat) => {
      const pivot = new T.Group();
      pivot.position.set(0, y, z);
      const geo = new T.BoxGeometry(w, len, w);
      geo.translate(0, -len / 2, 0);
      pivot.add(new T.Mesh(geo, mat));
      g.add(pivot);
      return pivot;
    };
    const legs = [limb(0.72, 0.13, 0.17, 0.72, suit), limb(0.72, -0.13, 0.17, 0.72, suit)];
    const arms = [limb(1.36, 0.38, 0.13, 0.6, suit), limb(1.36, -0.38, 0.13, 0.6, suit)];
    return { g, legs, arms };
  },

  deckCanvas() {
    const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d');
    ctx.fillStyle = '#1b2436';
    ctx.fillRect(0, 0, S, S);
    const rng = makeRng(77);
    for (let i = 0; i < 80; i++) {
      const v = rng.range(-8, 15) | 0;
      ctx.fillStyle = `rgba(${30 + v},${42 + v},${64 + v},0.52)`;
      ctx.fillRect(rng.int(0, 15) * 32, rng.int(0, 15) * 32, 32, 32);
    }
    ctx.strokeStyle = 'rgba(140,170,215,0.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= S; i += 32) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(S, i); ctx.stroke();
    }
    return c;
  },

  hangarFloorCanvas() {
    const S = 512, c = makeCanvas(S, S), ctx = c.getContext('2d');
    ctx.fillStyle = '#171e2d';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(120,150,195,0.13)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= S; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(S, i); ctx.stroke();
    }
    // Faixas industriais amarelas de segurança
    ctx.fillStyle = 'rgba(255,181,71,0.14)';
    for (let i = -S; i < S * 2; i += 48) {
      ctx.beginPath();
      ctx.moveTo(i, 0); ctx.lineTo(i + 18, 0); ctx.lineTo(i - 14, 32); ctx.lineTo(i - 32, 32);
      ctx.closePath();
      ctx.fill();
    }
    return c;
  },

  signCanvas(text, color = '#ffcf8a') {
    const c = makeCanvas(640, 104), ctx = c.getContext('2d');
    ctx.fillStyle = 'rgba(7,12,25,0.88)';
    ctx.fillRect(0, 0, 640, 104);
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.strokeRect(5, 5, 630, 94);
    ctx.fillStyle = color;
    ctx.font = '700 34px Oxanium, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 320, 54, 604);
    return c;
  },

  // ---- Simulação ----
  update(dt) {
    const s = G.deck;
    s.t += dt;
    if (s.leaving) {
      G.veil = Math.min(1, G.veil + dt * 1.5);
      if (G.veil >= 1) this.finishDepart();
    } else {
      G.veil = Math.max(0, G.veil - dt * 1.25);
      this.updateWalk(dt);
    }
    this.updateHangarTraffic(dt, performance.now() / 1000);
    this.updateNpcs(dt);
    this.updateFlybys(dt);
  },

  makeFlyby() {
    if (this.flybyProto) return this.flybyProto.clone();
    const T = THREE, g = new T.Group();
    const hull = new T.MeshStandardMaterial({ color: 0x5a6a8c, metalness: 0.5, roughness: 0.5 });
    g.add(new T.Mesh(new T.BoxGeometry(8, 2, 2.6), hull));
    const cont = new T.Mesh(new T.BoxGeometry(3, 1.6, 2), new T.MeshStandardMaterial({ color: 0xffb547, roughness: 0.7 }));
    cont.position.set(-3.4, 0, 0);
    g.add(cont);
    const glow = R3.sprite(0x6fe3ff, 4, 0.9);
    glow.position.set(-4.6, 0, 0);
    g.add(glow);
    g.visible = false;
    this.scene.add(g);
    this.flybyProto = g;
    return g.clone();
  },

  updateFlybys(dt) {
    const s = G.deck;
    s.skyTimer -= dt;
    if (s.skyTimer <= 0) {
      s.skyTimer = 24 + Math.random() * 34;
      const a = Math.random() * TAU, tilt = 0.1 + Math.random() * 0.5;
      const dir = new THREE.Vector3(Math.cos(a), tilt, Math.sin(a)).normalize();
      const g = this.makeFlyby();
      g.visible = true;
      g.userData = { dir, speed: 38 + Math.random() * 48, ttl: 26 };
      g.position.copy(dir).multiplyScalar(-260 - Math.random() * 80);
      g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
      this.scene.add(g);
      s.flybys.push(g);
    }
    for (let i = s.flybys.length - 1; i >= 0; i--) {
      const g = s.flybys[i], u = g.userData;
      g.position.addScaledVector(u.dir, u.speed * dt);
      if ((u.ttl -= dt) <= 0 || g.position.length() > 620) {
        this.scene.remove(g);
        s.flybys.splice(i, 1);
      }
    }
  },

  updateWalk(dt) {
    const s = G.deck, inp = G.input;
    const stick = inp.stickAngle !== null && inp.stickMag > 0.2;
    let mx = 0, my = 0;
    if (stick) {
      s.a += clamp(angleDiff(s.a, inp.stickAngle), -9 * dt, 9 * dt);
      const m = clamp((inp.stickMag - 0.2) / 0.6, 0, 1);
      mx = Math.cos(inp.stickAngle) * m;
      my = Math.sin(inp.stickAngle) * m;
    } else {
      if (inp.left) s.a -= 2.6 * dt;
      if (inp.right) s.a += 2.6 * dt;
      const f = (inp.thrust ? 1 : 0) - (inp.brake ? 0.65 : 0);
      mx = Math.cos(s.a) * f;
      my = Math.sin(s.a) * f;
    }
    const moving = mx !== 0 || my !== 0;
    const walkMult = G.stats?.walkMult || 1;
    const speed = (inp.boost ? 10.6 : 5.8) * walkMult;
    const kAcc = 1 - Math.exp(-dt * (s.onGround ? 11 : 1.8));
    s.vx = lerp(s.vx, mx * speed, kAcc);
    s.vy = lerp(s.vy, my * speed, kAcc);
    if (moving && !Surface.drag) s.yawOff *= Math.exp(-dt * 1.2);
    s.camYaw += angleDiff(s.camYaw, s.a + s.yawOff) * (1 - Math.exp(-dt * (stick ? 0.8 : 4.2)));
    R3.camYaw = s.camYaw;

    if (inp.laser && !s.jumpHeld && s.onGround) {
      s.vh = 5.3;
      s.onGround = false;
      s.floorBase = s.h;
    }
    s.jumpHeld = inp.laser;
    if (inp.scan && !s.scanHeld) { s.scanHeld = true; this.act(); }
    if (!inp.scan) s.scanHeld = false;

    // Movimento horizontal com deslizamento suave nas paredes, guarda-corpos e corrimãos diagonais de escadas
    const ox = s.x, oy = s.y;
    let tx = ox + s.vx * dt, ty = oy + s.vy * dt;
    const minF = (s.onGround ? s.h : s.floorBase) - 0.92;
    const allowDrop = !s.onGround;
    const canGo = (px, py) => this.queryFloor(px, py, Math.max(s.h, s.floorBase), minF, allowDrop).fh > -999;

    for (const st of this.stairs) {
      const odx = ox - st.x0, ody = oy - st.y0;
      const oLat = odx * -st.uy + ody * st.ux;
      const ndx = tx - st.x0, ndy = ty - st.y0;
      const nAlong = ndx * st.ux + ndy * st.uy;
      const nLat = ndx * -st.uy + ndy * st.ux;
      const halfW = st.w / 2;
      const railEnd = st.len + (st.landRail || 0);
      const sh = lerp(st.h0, st.h1, clamp(nAlong / st.len, 0, 1));
      if (nAlong >= 0.15 && nAlong <= railEnd && Math.abs(oLat) <= halfW + 0.22 && Math.abs(s.h - sh) < 1.1) {
        // Guiamento suave pelos corrimãos da escada (inclusive em escadarias diagonais)
        const maxLat = halfW - 0.18;
        if (Math.abs(nLat) > maxLat) {
          const cLat = clamp(nLat, -maxLat, maxLat);
          tx = st.x0 + st.ux * nAlong - st.uy * cLat;
          ty = st.y0 + st.uy * nAlong + st.ux * cLat;
        }
      } else if (nAlong > 0.35 && nAlong < st.len && sh - st.h0 < 1.95 && s.h < sh - 0.85) {
        // Impede entrar por baixo da parte baixa da escada vindo pela lateral, sem bloquear os degraus
        const outLat = halfW + 0.28;
        if (Math.abs(nLat) < outLat) {
          const side = (Math.abs(oLat) > 0.05 ? Math.sign(oLat) : Math.sign(nLat)) || 1;
          const cLat = side * outLat;
          tx = st.x0 + st.ux * nAlong - st.uy * cLat;
          ty = st.y0 + st.uy * nAlong + st.ux * cLat;
        }
      }
    }

    if (canGo(tx, ty)) {
      s.x = tx; s.y = ty;
    } else if (canGo(tx, oy)) {
      s.x = tx; s.vy = 0;
    } else if (canGo(ox, ty)) {
      s.y = ty; s.vx = 0;
    } else {
      s.vx = 0; s.vy = 0;
    }

    // Colisão com móveis, naves estacionadas e NPCs
    for (const c of this.colliders) {
      if (c.top <= 0 || s.h >= c.top - 0.02 || s.h + 1.75 <= (c.base || 0)) continue;
      const dx = s.x - c.x, dy = s.y - c.y, dd = Math.hypot(dx, dy), min = c.r + 0.36;
      if (dd < min && dd > 0.001) {
        const px = c.x + (dx / dd) * min, py = c.y + (dy / dd) * min;
        if (canGo(px, py)) { s.x = px; s.y = py; }
      }
    }

    // Física vertical + acompanhamento suave de rampas e degraus
    const qf = this.queryFloor(s.x, s.y, Math.max(s.h, s.floorBase), minF, allowDrop);
    const fh = qf.fh > -999 ? qf.fh : s.floorBase;
    if (s.onGround && s.vh <= 0 && Math.abs(s.h - fh) <= DECK_STEP) {
      s.h = fh;
      s.floorBase = fh;
    } else {
      s.vh -= 9.8 * dt;
      s.h += s.vh * dt;
      if (s.h <= fh) {
        s.h = fh; s.vh = 0; s.onGround = true; s.floorBase = fh;
      } else if (s.h - fh > 0.05) {
        s.onGround = false;
      }
    }

    const sp = Math.hypot(s.vx, s.vy);
    s.walk += sp * dt * 1.9;
    const sn = Math.sin(s.walk);
    if (s.onGround && sp > 1 && Math.sign(sn) !== Math.sign(s.stepSin)) Sfx.noise(0.06, 0.045 + (inp.boost ? 0.03 : 0), 1150);
    s.stepSin = sn;
  },

  updateNpcs(dt) {
    const s = G.deck;
    for (const n of s.npcs) {
      if (n.hidden) continue;
      if (n.say && (n.say.t += dt) > 3.2) n.say = null;
      n.sayCd -= dt;
      if (n.sayCd <= 0) {
        const talky = (n.chatty || 0) >= 0.85;
        n.sayCd = (talky ? 3.5 : 10) + Math.random() * (talky ? 4 : 11);
        if (!n.say) n.say = { txt: n.lines[Math.floor(Math.random() * n.lines.length)], t: 0 };
      }
      if (!n.wander) { n.moving = false; continue; }
      if (dist(n.x, n.y, n.tx, n.ty) < 0.9) {
        n.moving = false;
        n.wait -= dt;
        if (n.wait <= 0) {
          if (n.wander === 'ring2') {
            const a = Math.random() * TAU, r = 17 + Math.random() * 8;
            n.tx = Math.cos(a) * r; n.ty = Math.sin(a) * r;
          } else if (n.wander === 'hangar') {
            n.tx = -10 + Math.random() * 20;
            n.ty = -55 - Math.random() * 24;
          } else {
            const a = Math.random() * TAU, r = 10 + Math.random() * 16;
            n.tx = Math.cos(a) * r; n.ty = Math.sin(a) * r;
          }
          n.wait = 2 + Math.random() * 5;
        }
      } else {
        n.a += angleDiff(n.a, Math.atan2(n.ty - n.y, n.tx - n.x)) * Math.min(1, dt * 3);
        n.x += Math.cos(n.a) * 1.55 * dt;
        n.y += Math.sin(n.a) * 1.55 * dt;
        n.phase += 6 * dt;
        n.moving = true;
      }
    }
  },

  // ---- Renderização 3D + Câmera Inteligente em Corredores ----
  render(dt, realTime) {
    const s = G.deck;
    if (!s || !this.scene) return;
    const cam = this.camera;

    const a = this.astro;
    a.visible = this.view === 'third';
    this.shadow.visible = true;
    a.position.set(s.x, s.h, s.y);
    a.rotation.y = -s.a;
    const sp = Math.hypot(s.vx, s.vy);
    const swing = s.onGround ? Math.sin(s.walk) * Math.min(1, sp / 5) * 0.7 : 0.35;
    this.legs[0].rotation.z = swing;
    this.legs[1].rotation.z = s.onGround ? -swing : -0.2;
    this.arms[0].rotation.z = -swing * 0.8;
    this.arms[1].rotation.z = s.onGround ? swing * 0.8 : 0.5;
    const gnd = this.floorH(s.x, s.y, s.h);
    this.shadow.position.set(s.x, gnd + 0.04, s.y);
    this.shadow.scale.setScalar(clamp(1 - (s.h - gnd) * 0.1, 0.35, 1));

    for (const n of s.npcs) {
      if (n.hidden) continue;
      n.g.position.set(n.x, n.h + Math.abs(Math.sin(realTime * 1.6 + n.phase)) * 0.02, n.y);
      n.g.rotation.y = -n.a;
      const sw = n.moving ? Math.sin(n.phase) * 0.55 : 0;
      n.legs[0].rotation.z = sw;
      n.legs[1].rotation.z = -sw;
      n.arms[0].rotation.z = -sw * 0.7 + Math.sin(realTime * 0.9 + n.phase) * 0.05;
      n.arms[1].rotation.z = sw * 0.7;
    }

    if (this.orrery) {
      for (const op of this.orrPlanets) {
        const ang = op.a0 + realTime * op.speed;
        op.mesh.position.set(Math.cos(ang) * op.r, 0, Math.sin(ang) * op.r);
      }
    }

    this.navBlink.material.opacity = Math.sin(realTime * 3.2) > 0.4 ? 0.9 : 0.08;
    this.beacon.material.opacity = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(realTime * 2.1));
    for (const h of this.holos) {
      h.rotation.y = realTime * 0.9;
      h.material.opacity = 0.52 + 0.2 * Math.sin(realTime * 3 + h.getWorldPosition(this.v).x);
    }

    if (this.view === 'first') {
      const lp = s.pitch - 0.06;
      cam.position.set(s.x, s.h + 1.58, s.y);
      this.v.set(s.x + Math.cos(s.camYaw) * Math.cos(lp), s.h + 1.58 - Math.sin(lp), s.y + Math.sin(s.camYaw) * Math.cos(lp));
      cam.lookAt(this.v);
    } else {
      const maxD = 5.4 / G.cam.targetZoom, el = s.pitch, th = s.h + 1.5;
      const dx = -Math.cos(s.camYaw) * Math.cos(el), dy = Math.sin(el), dz = -Math.sin(s.camYaw) * Math.cos(el);
      // Ray-march anti-clipping: aproxima a câmera suavemente dentro de corredores e sob tetos baixos
      let bestD = maxD, ceilCap = Infinity;
      for (let step = 1; step <= 8; step++) {
        const dTest = maxD * (step / 8);
        const px = s.x + dx * dTest, pz = s.y + dz * dTest;
        const qf = this.queryFloor(px, pz, s.h + 0.9, s.h - 3.2, true);
        if (qf.fh < -999) {
          bestD = Math.max(1.15, maxD * ((step - 1) / 8));
          break;
        }
        ceilCap = Math.min(ceilCap, qf.ch - 0.35);
      }
      const cy = clamp(th + dy * bestD, s.h + 0.55, ceilCap);
      cam.position.set(s.x + dx * bestD, cy, s.y + dz * bestD);
      cam.lookAt(s.x, th, s.y);
    }

    this.skyDome.position.copy(cam.position);
    this.skyMat.uniforms.time.value = realTime;
    if (this.planetMesh) this.planetMesh.rotation.y += dt * 0.004;
    R3.renderer.render(this.scene, cam);
    this.drawOverlay(realTime);
  },

  // ---- Mini-Mapa Arquitetônico da Estação no Radar ----
  drawRadar(x, R, dpr) {
    const s = G.deck;
    if (!s) return;
    const sc = (R - 8 * dpr) / 58; // raio de visão de 58 metros ao redor do astronauta
    const toP = (wx, wy) => [(wx - s.x) * sc, (wy - s.y) * sc];

    // Desenha a planta arquitetônica: o andar atual aparece aceso; outros andares sutis
    for (const z of this.zones) {
      const sameFloor = Math.abs(z.fh - s.h) < 2.8;
      x.fillStyle = sameFloor ? 'rgba(111,227,255,0.10)' : 'rgba(111,227,255,0.025)';
      x.strokeStyle = sameFloor ? 'rgba(111,227,255,0.45)' : 'rgba(111,227,255,0.12)';
      x.lineWidth = sameFloor ? 1.2 * dpr : 0.7 * dpr;
      if (z.kind === 'box') {
        const [px, py] = toP(z.x0, z.y0);
        const pw = (z.x1 - z.x0) * sc, ph = (z.y1 - z.y0) * sc;
        x.fillRect(px, py, pw, ph);
        x.strokeRect(px, py, pw, ph);
      } else {
        const [px, py] = toP(z.cx, z.cy);
        x.beginPath();
        x.arc(px, py, z.r1 * sc, 0, TAU);
        x.fill();
        x.stroke();
        if (z.r0 > 1) {
          x.beginPath();
          x.arc(px, py, z.r0 * sc, 0, TAU);
          x.stroke();
        }
      }
    }

    // Escadas
    x.strokeStyle = 'rgba(255,181,71,0.65)';
    x.lineWidth = 2.2 * dpr;
    for (const st of this.stairs) {
      const ex = st.x1 + st.ux * (st.landRail || 0), ey = st.y1 + st.uy * (st.landRail || 0);
      const [x0, y0] = toP(st.x0, st.y0), [x1, y1] = toP(ex, ey);
      x.beginPath(); x.moveTo(x0, y0); x.lineTo(x1, y1); x.stroke();
    }

    // Docas e naves NPC pousando/decolando em tempo real!
    for (const pad of this.pads) {
      const [px, py] = toP(pad.x, pad.y);
      x.strokeStyle = pad.player ? 'rgba(255,181,71,0.75)' : 'rgba(111,227,255,0.5)';
      x.lineWidth = dpr;
      x.beginPath(); x.arc(px, py, pad.r * sc, 0, TAU); x.stroke();
    }
    for (const bay of s.hangarBays) {
      if (bay.state === 'empty') continue;
      const [bx, by] = toP(bay.x, bay.y);
      if (bx * bx + by * by > R * R) continue;
      x.fillStyle = bay.state === 'docked' ? '#7be3a0' : '#6fe3ff';
      x.beginPath(); x.arc(bx, by, 3 * dpr, 0, TAU); x.fill();
    }

    // Consoles e Contratantes
    for (const p of this.pois) {
      const [px, py] = toP(p.x, p.y);
      if (px * px + py * py > (R - 4) * (R - 4)) continue;
      x.fillStyle = p.colorStr;
      x.fillRect(px - 2.2 * dpr, py - 2.2 * dpr, 4.4 * dpr, 4.4 * dpr);
    }
    for (const n of s.npcs) {
      if (n.hidden || !n.giver) continue;
      const [nx, ny] = toP(n.x, n.y);
      if (nx * nx + ny * ny > (R - 4) * (R - 4)) continue;
      x.fillStyle = '#b48cff';
      x.beginPath(); x.arc(nx, ny, 2.4 * dpr, 0, TAU); x.fill();
    }

    // Jogador no centro
    x.save();
    x.rotate(s.a);
    x.fillStyle = '#ffb547';
    x.beginPath();
    x.moveTo(5.5 * dpr, 0); x.lineTo(-4 * dpr, -3.5 * dpr); x.lineTo(-2 * dpr, 0); x.lineTo(-4 * dpr, 3.5 * dpr);
    x.closePath();
    x.fill();
    x.restore();
  },

  drawOverlay(time) {
    const x = R3.octx, W = R3.W, H = R3.H, dpr = R3.dpr, s = G.deck, cam = this.camera;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, W, H);
    const proj = (wx, wh, wy) => {
      this.v2.set(wx, wh, wy).project(cam);
      return { sx: (this.v2.x + 1) / 2 * W, sy: (1 - this.v2.y) / 2 * H, behind: this.v2.z > 1 };
    };
    const pad = 40 * dpr;
    const marker = (wx, wh, wy, label, color, edge) => {
      const p = proj(wx, wh, wy);
      const inside = !p.behind && p.sx > pad && p.sx < W - pad && p.sy > pad && p.sy < H - pad;
      if (inside) {
        const r = 6 * dpr;
        x.strokeStyle = color;
        x.lineWidth = 1.6 * dpr;
        x.beginPath();
        x.moveTo(p.sx, p.sy - r); x.lineTo(p.sx + r, p.sy); x.lineTo(p.sx, p.sy + r); x.lineTo(p.sx - r, p.sy);
        x.closePath();
        x.stroke();
        x.fillStyle = color;
        x.textAlign = 'center';
        x.textBaseline = 'top';
        x.font = `500 ${11 * dpr}px "IBM Plex Mono", ui-monospace, monospace`;
        x.fillText(label, p.sx, p.sy + r + 5 * dpr);
        return p;
      }
      if (!edge) return null;
      let dx = p.sx - W / 2, dy = p.sy - H / 2;
      if (p.behind) { dx = -dx; dy = -dy; }
      const ang = Math.atan2(dy, dx);
      const k = Math.min((W / 2 - pad) / Math.abs(Math.cos(ang) || 1e-6), (H / 2 - pad) / Math.abs(Math.sin(ang) || 1e-6));
      x.save();
      x.translate(W / 2 + Math.cos(ang) * k, H / 2 + Math.sin(ang) * k);
      x.rotate(ang);
      x.fillStyle = color;
      x.beginPath();
      x.moveTo(11 * dpr, 0); x.lineTo(-5 * dpr, -7 * dpr); x.lineTo(-2 * dpr, 0); x.lineTo(-5 * dpr, 7 * dpr);
      x.closePath();
      x.fill();
      x.restore();
      return null;
    };

    const near = this.nearestUse();
    for (const p of this.pois) {
      const d2 = dist(s.x, s.y, p.x, p.y) + Math.abs(s.h - (p.h || 0)) * 2.5;
      if (p.act === 'lift' && Math.abs(s.h - (p.h || 0)) > 2) continue;
      if (d2 > 44 && p.act !== 'ship' && p.act !== 'missions') continue;
      const isShip = p.act === 'ship';
      const label = isShip
        ? `${near?.kind === 'ship' ? 'ANDORINHA · EMBARCAR' : 'ANDORINHA'} · ${fmtInt(d2)} M`
        : `${p.label} · ${fmtInt(d2)} M`;
      marker(p.x, p.mh ?? (p.h || 0) + 2.5, p.y, label, p.colorStr, isShip);
    }

    for (const n of s.npcs) {
      if (n.hidden) continue;
      const d2 = dist(s.x, s.y, n.x, n.y);
      const maxSee = n.giver ? 24 : 13;
      if (d2 < maxSee && Math.abs(s.h - n.h) < 2.2) {
        const tag = n.giver ? `★ ${n.name.toUpperCase()}` : n.name.toUpperCase();
        const col = near?.npc === n ? 'rgba(255,220,150,0.98)' : (n.giver ? 'rgba(180,140,255,0.92)' : 'rgba(190,205,228,0.72)');
        marker(n.x, n.h + 2.4, n.y, tag, col, false);
      }
    }

    // Balões de fala vivos
    for (const n of s.npcs) {
      if (n.hidden || !n.say) continue;
      if (dist(s.x, s.y, n.x, n.y) > 28) continue;
      const p = proj(n.x, n.h + 2.35, n.y);
      if (p.behind || p.sx < pad || p.sx > W - pad) continue;
      const fade = Math.min(1, n.say.t / 0.18) * clamp((3.2 - n.say.t) / 0.4, 0, 1);
      x.font = `500 ${11 * dpr}px "IBM Plex Mono", ui-monospace, monospace`;
      const tw = Math.min(x.measureText(n.say.txt).width, 330 * dpr);
      const bw = tw + 16 * dpr, bh = 24 * dpr;
      const bx = clamp(p.sx - bw / 2, 8 * dpr, W - bw - 8 * dpr), by = p.sy - bh - 10 * dpr;
      x.globalAlpha = fade * 0.92;
      x.fillStyle = 'rgba(8,12,23,0.92)';
      x.strokeStyle = 'rgba(255,181,71,0.5)';
      x.lineWidth = dpr;
      x.beginPath();
      if (x.roundRect) x.roundRect(bx, by, bw, bh, 6 * dpr);
      else x.rect(bx, by, bw, bh);
      x.fill();
      x.stroke();
      x.beginPath();
      x.moveTo(p.sx - 4 * dpr, by + bh);
      x.lineTo(p.sx + 4 * dpr, by + bh);
      x.lineTo(p.sx, by + bh + 6 * dpr);
      x.closePath();
      x.fillStyle = 'rgba(8,12,23,0.92)';
      x.fill();
      x.fillStyle = '#e8ecf5';
      x.textAlign = 'left';
      x.textBaseline = 'middle';
      x.fillText(n.say.txt, bx + 8 * dpr, by + bh / 2, tw);
      x.globalAlpha = 1;
    }

    if (G.veil > 0) {
      x.fillStyle = `rgba(${G.veilRgb},${Math.min(1, G.veil)})`;
      x.fillRect(0, 0, W, H);
    }
  },

  resize() {
    if (!this.camera) return;
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  },

  dispose() {
    const keep = new Set([R3.tGlow, R3.tFlare, R3.tHalo, R3.tBeam, R3.tGlyph]);
    if (this.shipBody) this.shipBody.parent?.remove(this.shipBody);
    this.scene.traverse(o => {
      if (o.geometry && !o.isSprite && !R3.shared.has(o.geometry)) o.geometry.dispose();
      const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of mats) {
        if (m.map && !keep.has(m.map)) m.map.dispose();
        m.dispose();
      }
    });
    this.scene = null;
    this.shipBody = null;
    this.astro = null;
    this.legs = null;
    this.arms = null;
    this.shadow = null;
    this.skyMat = null;
    this.skyDome = null;
    this.planetMesh = null;
    this.shieldPortalMat = null;
    this.orrery = null;
    this.orrPlanets = null;
    this.holos = [];
    this.beacon = null;
    this.navBlink = null;
    this.stairs = [];
    this.zones = [];
    this.pads = [];
    this.postSpots = [];
    this.pois = [];
    this.colliders = [];
    this.approachLights = [];
    this.flybyProto = null;
    this.rumors = null;
  },
};
