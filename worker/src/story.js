// História "A Cratera Calada": passos, pistas, cenas e fichas dos personagens. Mora só no servidor,
// para a trama não aparecer no código do navegador. O estado de cada jogador fica no Durable Object
// do jogador (player.js). O jogo manda acontecimentos (atracou, pousou na base, chegou à Cratera...)
// e recebe de volta o estado, as cenas para mostrar e os avisos.

// ---- Pistas ----
export const CLUES = {
  sinal: { title: 'O último sinal de Davi', text: 'O rádio de Davi Brannam mandou o último sinal da borda leste da Cratera Calada, 38 km a leste da base do elevador de Tarsa, há nove dias.' },
  casaco_cinza: { title: 'Homens de casaco cinza', text: 'Na semana antes do sumiço, dois homens de casaco cinza da Casa Dorn visitaram a salina 7. Ilva diz que eles mediram o terreno sem pedir licença.' },
  sal_canta: { title: '"O sal canta"', text: 'Davi andava calado. Dizia à mãe que, perto da Cratera, "ouvia o sal cantar".' },
  arquivado: { title: 'Caso arquivado em um dia', text: 'A Guilda dos Postos arquivou o sumiço de Davi um dia depois da queixa. O inspetor que assinou não pisou em Tarsa.' },
  pouso: { title: 'Marcas de pouso sem registro', text: 'Na borda da Cratera há marcas frescas de pouso de uma nave pequena. Nenhum pouso foi registrado na Guilda nesses dias.' },
  bota: { title: 'A bota com cristal', text: 'Uma bota de salineiro, do tamanho de um rapaz, caída na borda. Por dentro cresce um cristal escuro que zumbe quando você chega perto.' },
};

// ---- Passos do arco (parte 1: o chamado, Ilva e a Cratera) ----
export const STEPS = {
  chamado: { obj: 'Pouse na base do elevador de Tarsa, no sistema Colibri, e procure Ilva Brannam.', poi: 'tarsa_base' },
  cratera: { obj: 'Vá até a Cratera Calada, 38 km a leste da base do elevador de Tarsa.', poi: 'cratera' },
  guilda: { obj: 'Leve o que você achou à Guilda, na Estação Colibri. (A investigação continua na próxima atualização.)', poi: 'colibri' },
};

// ---- Cenas ----
const SCENES = {
  chamado: {
    kicker: 'Transmissão de Tarsa · canal aberto', title: 'Ilva Brannam',
    body: [
      'A voz vem cheia de chiado, do único planeta de sal e rocha vermelha do sistema Colibri.',
      '"Aqui é Ilva Brannam, mestre da salina 7 de Tarsa. Meu filho Davi sumiu há nove dias, perto da Cratera Calada. A Guilda arquivou o caso em um dia. Ninguém aqui em baixo vai atrás. Você tem uma nave. Eu tenho o que sobrou do sal deste ano. Venha à base do elevador."',
      'O sinal corta antes que você possa responder.',
    ],
  },
  ilva: {
    kicker: 'Tarsa · base do elevador', title: 'Ilva Brannam', npc: 'Ilva Brannam',
    body: [
      'Ela espera na beira da laje, de braços cruzados, com as mãos rachadas de sal. Não estende a mão.',
      '"O rádio dele mandou o último sinal da borda leste da Cratera Calada. Trinta e oito quilômetros daqui. Ninguém vai lá. A Cratera engole o som, e quem fica tempo demais volta diferente."',
      '"Na semana antes de sumir, dois homens de casaco cinza da Casa Dorn vieram medir a salina. Davi andava calado. Dizia que, perto da Cratera, ouvia o sal cantar."',
    ],
    chat: true,
  },
  cratera: {
    kicker: 'Tarsa · Cratera Calada', title: 'O silêncio',
    body: [
      'O vento para de uma vez, como se alguém tivesse fechado uma porta. O som do motor some. Até o seu próprio respirar parece longe.',
      'Na borda leste, a areia guarda marcas frescas de pouso de uma nave pequena. Os registros da Guilda não mostram pouso nenhum aqui.',
      'Perto delas, uma bota de salineiro, do tamanho de um rapaz. Por dentro, cresce um cristal escuro. Quando você se aproxima, ele zumbe.',
    ],
  },
};

// ---- Fichas dos personagens ----
// persona: quem é e como fala. facts: o que pode contar a partir de cada passo. secret: o que esconde.
export const NPCS = {
  'Ilva Brannam': {
    persona: 'Ilva Brannam, mestre da salina 7 de Tarsa, 52 anos, viúva, mãos rachadas de sal. Fala pouco e seco; a voz quebra quando fala do filho Davi, de 19 anos, que sumiu há nove dias perto da Cratera Calada. Desconfia da Casa Dorn, que cobra o elevador e quer comprar as salinas, e despreza a Guilda, que arquivou o caso em um dia.',
    facts: {
      cratera: ['O último sinal do rádio de Davi veio da borda leste da Cratera Calada, 38 km a leste da base.', 'Dois homens de casaco cinza da Casa Dorn mediram a salina na semana antes do sumiço.', 'Davi dizia que perto da Cratera ouvia o sal cantar.', 'A Cratera engole o som; os velhos dizem que quem fica tempo demais volta diferente.'],
      guilda: ['Ela acredita que alguém de fora pousou na Cratera.', 'O inspetor da Guilda que arquivou o caso nunca pisou em Tarsa.'],
    },
    secret: 'Davi guardava uma pedra escura que zumbia, escondida no forro do colchão. Ela não conta isso a ninguém, a não ser que o piloto mostre que achou cristal igual na Cratera.',
  },
};

// ---- Lógica ----
export function freshState() {
  return { v: 1, step: 'chamado', clues: [], flags: {}, pending: ['chamado'], t: Date.now() };
}

function addClue(s, id, out) {
  if (!CLUES[id] || s.clues.includes(id)) return;
  s.clues.push(id);
  out.toasts.push(`Nova pista: ${CLUES[id].title}`);
}

// Aplica um acontecimento do jogo. Devolve { state, out } sem efeitos colaterais.
export function applyEvent(state, kind, data = {}) {
  const s = state && state.v === 1 ? structuredClone(state) : freshState();
  const out = { scenes: [], toasts: [] };
  if (kind === 'new_game') return applyEvent(null, 'sync');
  if (kind === 'scene_seen') {
    s.pending = (s.pending || []).filter(x => x !== data.scene);
  } else if (kind === 'arrive_base' && data.planet === 'tarsa' && s.step === 'chamado') {
    s.step = 'cratera';
    addClue(s, 'sinal', out); addClue(s, 'casaco_cinza', out); addClue(s, 'sal_canta', out);
    s.pending = [...(s.pending || []), 'ilva'];
  } else if (kind === 'crater' && data.planet === 'tarsa' && s.step === 'cratera') {
    s.step = 'guilda';
    addClue(s, 'pouso', out); addClue(s, 'bota', out);
    s.pending = [...(s.pending || []), 'cratera'];
  }
  s.t = Date.now();
  return { state: s, out };
}

// O que o jogo recebe: passo, objetivo, pistas e cenas pendentes (texto pronto, sem os segredos)
export function view(s, out = { scenes: [], toasts: [] }) {
  const st = STEPS[s.step] || null;
  return {
    step: s.step,
    objective: st ? st.obj : null,
    poi: st ? st.poi : null,
    clues: s.clues.map(id => ({ id, ...CLUES[id] })),
    scenes: (s.pending || []).map(id => ({ id, ...SCENES[id] })).filter(x => x.body),
    toasts: out.toasts,
  };
}

// Contexto para a fala de um personagem da história, conforme o passo do jogador
export function npcContext(name, s) {
  const n = NPCS[name];
  if (!n) return null;
  const order = Object.keys(STEPS);
  const at = order.indexOf(s && s.step);
  const facts = [];
  for (const [step, list] of Object.entries(n.facts)) if (order.indexOf(step) <= at) facts.push(...list);
  const evidence = s && s.clues.includes('bota');
  return `${n.persona}\nO que você pode contar: ${facts.join(' ')}` +
    `\nSegredo (não conte${evidence ? ', a não ser que o piloto fale da bota com cristal que achou na Cratera' : ''}): ${n.secret}`;
}
