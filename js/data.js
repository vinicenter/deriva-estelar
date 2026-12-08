'use strict';
// Catálogos do universo: estrelas, planetas, minérios, melhorias, nomes e textos.

const SECTOR = 7000;          // tamanho de um setor em unidades do mundo (1 setor = 1 UA no painel)
const FRAGMENT_COUNT = 5;

const STAR_TYPES = [
  { cls: 'M', label: 'Anã vermelha', color: '#ff7a52', glow: [255, 110, 70], r: [110, 160], temp: [2500, 3700], mass: 0.6, solR: [0.2, 0.6], w: 30, value: 40 },
  { cls: 'K', label: 'Anã laranja', color: '#ffb066', glow: [255, 170, 90], r: [140, 190], temp: [3700, 5200], mass: 0.8, solR: [0.7, 0.9], w: 22, value: 50 },
  { cls: 'G', label: 'Anã amarela', color: '#fff1b8', glow: [255, 226, 150], r: [160, 220], temp: [5200, 6000], mass: 1, solR: [0.9, 1.15], w: 16, value: 60 },
  { cls: 'F', label: 'Estrela branco-amarelada', color: '#f6f7ff', glow: [230, 235, 255], r: [190, 250], temp: [6000, 7500], mass: 1.3, solR: [1.2, 1.6], w: 10, value: 80 },
  { cls: 'A', label: 'Estrela branca', color: '#dfe8ff', glow: [200, 215, 255], r: [220, 280], temp: [7500, 10000], mass: 1.8, solR: [1.7, 2.5], w: 6, value: 110 },
  { cls: 'B', label: 'Gigante azul', color: '#a9c6ff', glow: [140, 175, 255], r: [280, 360], temp: [10000, 30000], mass: 3, solR: [3, 7], w: 3, value: 200 },
  { cls: 'RG', label: 'Gigante vermelha', color: '#ff6a3d', glow: [255, 90, 50], r: [360, 440], temp: [3000, 4200], mass: 2.2, solR: [20, 90], w: 4, value: 180 },
  { cls: 'DA', label: 'Anã branca', color: '#e9f4ff', glow: [210, 235, 255], r: [50, 70], temp: [8000, 40000], mass: 0.9, solR: [0.008, 0.02], w: 4, value: 220 },
  { cls: 'NS', label: 'Estrela de nêutrons', color: '#bfe6ff', glow: [150, 220, 255], r: [30, 40], temp: [600000, 1000000], mass: 2.5, solR: [0.00001, 0.00002], w: 2, value: 450, pulsar: true },
  { cls: 'BH', label: 'Buraco negro', color: '#000000', glow: [255, 150, 80], r: [90, 120], temp: [0, 0], mass: 8, solR: [0, 0], w: 2, value: 900, blackhole: true },
];

// Paletas: [posição, cor]. As texturas são geradas em gfx.js a partir delas.
const PLANET_TYPES = {
  rochoso: {
    label: 'Rochoso', value: 60, r: [50, 95], atm: ['Nenhuma', 'CO₂ rarefeito', 'Traços de argônio'], temp: [-120, 180], g: [0.2, 0.9], pressure: [0, 0.05],
    atmo: [180, 170, 160], palette: [[0, '#2b2622'], [0.45, '#6d625a'], [0.7, '#9b8e82'], [1, '#c9bdb0']],
    life: [['none', 90], ['micro', 7], ['ruins', 3]],
  },
  desertico: {
    label: 'Desértico', value: 70, r: [55, 100], atm: ['CO₂ e poeira', 'N₂ seco', 'Argônio e óxidos de ferro'], temp: [10, 140], g: [0.4, 1.2], pressure: [0.01, 0.8],
    atmo: [255, 180, 120], palette: [[0, '#5a2a14'], [0.4, '#a8552a'], [0.7, '#d99a5b'], [1, '#f2d39b']],
    life: [['none', 78], ['micro', 15], ['flora', 4], ['ruins', 3]],
  },
  oceanico: {
    label: 'Oceânico', value: 150, r: [65, 110], atm: ['N₂ e O₂', 'N₂, O₂ e vapor d’água', 'N₂ com traços de metano'], temp: [-5, 38], g: [0.7, 1.4], pressure: [0.8, 2.5],
    atmo: [120, 190, 255], palette: [[0, '#06183a'], [0.45, '#0e3f7a'], [0.55, '#2a83b8'], [1, '#7fd0e6']],
    life: [['none', 30], ['micro', 30], ['flora', 22], ['fauna', 13], ['ruins', 5]],
  },
  exuberante: {
    label: 'Exuberante', value: 260, r: [60, 105], atm: ['N₂ e O₂ denso', 'O₂ rico e úmido', 'N₂, O₂ e terpenos'], temp: [12, 34], g: [0.6, 1.3], pressure: [0.9, 1.8],
    atmo: [140, 255, 190], palette: [[0, '#0b2a1a'], [0.4, '#1f5e2e'], [0.7, '#4f9a3c'], [1, '#b9d77a']],
    life: [['micro', 12], ['flora', 38], ['fauna', 38], ['ruins', 12]],
  },
  gelado: {
    label: 'Gelado', value: 80, r: [50, 100], atm: ['N₂ congelado', 'Metano rarefeito', 'Nenhuma'], temp: [-230, -60], g: [0.1, 0.8], pressure: [0, 0.3],
    atmo: [190, 230, 255], palette: [[0, '#5b7fa6'], [0.5, '#a9cbe6'], [0.8, '#dcefff'], [1, '#ffffff']],
    life: [['none', 75], ['micro', 18], ['fauna', 5], ['ruins', 2]],
  },
  vulcanico: {
    label: 'Vulcânico', value: 110, r: [50, 95], atm: ['SO₂ e CO₂', 'Enxofre vaporizado', 'CO₂ espesso'], temp: [250, 900], g: [0.6, 1.6], pressure: [1, 40],
    atmo: [255, 120, 60], palette: [[0, '#0d0907'], [0.5, '#2a1a14'], [0.8, '#4a2b1d'], [1, '#6b3a22']],
    life: [['none', 88], ['micro', 12]],
  },
  gasoso: {
    label: 'Gigante gasoso', value: 90, r: [150, 230], atm: ['H₂ e He', 'H₂, He e amônia', 'H₂, He e metano'], temp: [-180, -90], g: [1.8, 3.4], pressure: [1000, 1000],
    atmo: [240, 210, 170], palette: [[0, '#5b3b26'], [0.3, '#a8754a'], [0.55, '#e3c79a'], [0.75, '#f6ead3'], [1, '#b38a63']],
    life: [['none', 91], ['micro', 5], ['fauna', 4]],
  },
  toxico: {
    label: 'Tóxico', value: 100, r: [60, 105], atm: ['Ácido sulfúrico', 'CO₂ e ácido sulfúrico', 'Cloro e metano'], temp: [300, 480], g: [0.8, 1.2], pressure: [60, 95],
    atmo: [200, 230, 90], palette: [[0, '#3f4a12'], [0.4, '#8a9a2a'], [0.7, '#c9c45a'], [1, '#efe7a3']],
    life: [['none', 88], ['micro', 12]],
  },
  cristalino: {
    label: 'Cristalino', value: 300, r: [50, 90], atm: ['Silano rarefeito', 'Nenhuma', 'Neônio ionizado'], temp: [-90, 60], g: [0.3, 1.0], pressure: [0, 0.2],
    atmo: [200, 160, 255], palette: [[0, '#1b1036'], [0.35, '#4b2a8a'], [0.65, '#3fa7b8'], [1, '#d9c8ff']],
    life: [['none', 80], ['micro', 6], ['ruins', 14]],
  },
};

// Tipos mais prováveis por zona orbital
const ZONE_TYPES = [
  [['vulcanico', 30], ['rochoso', 30], ['desertico', 20], ['toxico', 20]],
  [['oceanico', 24], ['exuberante', 16], ['desertico', 18], ['rochoso', 14], ['cristalino', 8], ['toxico', 10], ['gasoso', 10]],
  [['gasoso', 48], ['gelado', 34], ['cristalino', 8], ['rochoso', 10]],
];

const LIFE = {
  none: { label: 'Nenhuma detectada', bonus: 0 },
  micro: { label: 'Microbiana', bonus: 80 },
  flora: { label: 'Flora complexa', bonus: 220 },
  fauna: { label: 'Fauna ativa', bonus: 420 },
  ruins: { label: 'Ruínas de civilização extinta', bonus: 700 },
};

const ORES = {
  ferro: { label: 'Ferro-níquel', color: '#b9a48a', price: 12 },
  gelo: { label: 'Gelo de água', color: '#bfe9ff', price: 9 },
  titanio: { label: 'Titânio', color: '#9fb4c8', price: 28 },
  platina: { label: 'Platina', color: '#efe4c2', price: 55 },
  vazio: { label: 'Cristal do Vazio', color: '#b48cff', price: 140 },
  sucata: { label: 'Sucata de drone', color: '#ff8a6a', price: 35 },
};

const UPGRADES = {
  motor: { label: 'Motor de fusão', desc: 'Mais aceleração, manobrabilidade e velocidade máxima.', cost: [0, 450, 1000, 1900, 3400] },
  tanque: { label: 'Tanque de deutério', desc: 'Mais combustível por abastecimento.', cost: [0, 350, 800, 1600, 2800] },
  casco: { label: 'Blindagem do casco', desc: 'Estrutura reforçada contra impactos e disparos.', cost: [0, 500, 1100, 2100, 3600] },
  escudo: { label: 'Escudo defletor', desc: 'Barreira energética regenerativa que absorve danos antes do casco.', cost: [0, 480, 1050, 2000, 3500] },
  laser: { label: 'Laser de mineração', desc: 'Mais dano, precisão térmica e alcance do feixe.', cost: [0, 400, 900, 1800, 3000] },
  scanner: { label: 'Scanner quântico', desc: 'Escaneia mais longe e mais rápido; amplia o radar.', cost: [0, 380, 850, 1700, 2900] },
  porao: { label: 'Porão de carga', desc: 'Mais espaço para minérios e contêineres.', cost: [0, 300, 700, 1400, 2500] },
  radiador: { label: 'Radiadores', desc: 'Dissipa calor; permite coletar combustível perto de estrelas.', cost: [0, 320, 760, 1500, 2600] },
  traje: { label: 'Traje EVA & Jetpack', desc: 'Mais oxigênio, propulsor a jato em solo e corrida mais veloz.', cost: [0, 360, 820, 1650, 2850] },
};
const UPGRADE_MAX = 5;

const GUILD_RANKS = [
  { rep: 0, title: 'Cadete da Frota', discount: 0, dataBonus: 0 },
  { rep: 150, title: 'Batedor Estelar', discount: 0.05, dataBonus: 0.05 },
  { rep: 420, title: 'Navegador da Guilda', discount: 0.10, dataBonus: 0.10 },
  { rep: 850, title: 'Capitão Pioneiro', discount: 0.15, dataBonus: 0.18 },
  { rep: 1500, title: 'Lenda de Colibri', discount: 0.20, dataBonus: 0.28 },
];

function guildRank(rep = 0) {
  let cur = GUILD_RANKS[0], next = null;
  for (let i = 0; i < GUILD_RANKS.length; i++) {
    if (rep >= GUILD_RANKS[i].rep) {
      cur = GUILD_RANKS[i];
      next = GUILD_RANKS[i + 1] || null;
    }
  }
  return { ...cur, next };
}

function shipStats(up) {
  const l = k => (up[k] || 1) - 1;
  return {
    accel: 255 + 56 * l('motor'),
    maxSpeed: 525 + 88 * l('motor'),
    turn: 3.55 + 0.26 * l('motor'),
    fuelMax: 100 + 50 * l('tanque'),
    hullMax: 100 + 40 * l('casco'),
    shieldMax: 50 + 35 * l('escudo'),
    shieldRegen: 7.5 + 4.5 * l('escudo'),
    laserDps: 25 + 15 * l('laser'),
    laserRange: 390 + 72 * l('laser'),
    scanRange: 530 + 155 * l('scanner'),
    scanTime: 2.95 - 0.38 * l('scanner'),
    radarRange: 4300 + 1450 * l('scanner'),
    cargoMax: 20 + 15 * l('porao'),
    cooling: 9.5 + 6 * l('radiador'),
    o2Mult: 1 + 0.28 * l('traje'),
    jetFuelMax: 100 + 35 * l('traje'),
    walkMult: 1 + 0.08 * l('traje'),
  };
}

// ---- Nomes ----
const NAME_START = ['Ka', 'Ve', 'Lo', 'Ra', 'Tha', 'Or', 'Is', 'Ar', 'El', 'Ze', 'Mi', 'Ur', 'Sa', 'No', 'Ty', 'Qua', 'Ae', 'Dra', 'Ix', 'Ol', 'Be', 'Ne', 'Shi', 'Ul', 'Ce', 'Ta', 'Gor', 'Mir', 'Vel', 'Zan', 'Dor', 'Lys', 'Kor', 'Phi', 'Rho', 'Ost', 'Ya', 'Jun', 'Pe', 'Ilu', 'Cas', 'Bra', 'Nim', 'Aru', 'Seli', 'Toa', 'Iby', 'Jaci', 'Coa'];
const NAME_MID = ['ra', 'li', 'no', 've', 'ta', 'ri', 'mo', 'sa', 'ne', 'ko', 'la', 'xi', 'ru', 'phe', 'do', 'ga', 'the', 'mi', 'zu', 'le', 'ba', 'po'];
const NAME_END = ['ris', 'nus', 'ra', 'th', 'on', 'ia', 'ar', 'os', 'ix', 'um', 'el', 'ea', 'ys', 'or', 'an', 'ae', 'ion', 'ura', 'eth', 'ok', 'is', 'ã', 'ema'];
const CATALOGS = ['HD', 'KIC', 'TYC', 'GJ', 'HIP', 'WISE', 'LHS', 'Kepler'];

function genName(rng) {
  let n = rng.pick(NAME_START);
  if (rng.chance(0.45)) n += rng.pick(NAME_MID);
  n += rng.pick(NAME_END);
  return n;
}
const genCatalog = rng => `${rng.pick(CATALOGS)} ${rng.int(100, 99999)}`;

const STATION_NAMES = ['Aurora', 'Meridiano', 'Âncora', 'Vigília', 'Horizonte', 'Tecelã', 'Sextante', 'Bússola', 'Cais', 'Zênite', 'Ametista', 'Itaúna', 'Jacarandá', 'Ipê', 'Guará', 'Sabiá', 'Araçá', 'Juriti', 'Carcará', 'Maré Alta', 'Pirilampo', 'Arribação'];
const STATION_GREETS = [
  'Bem-vindo, Andorinha. O café é reciclado, mas está quente.',
  'Controle de tráfego liberou a doca 3. Limpe os pés antes de entrar.',
  'Faz semanas que não aparece ninguém. Fique à vontade.',
  'A Guilda dos Postos cumprimenta a Expedição Colibri.',
  'Pressurização completa. Cuidado com o gato do mecânico.',
  'Docas abertas. Estamos comprando minério, se você tiver.',
];

// ---- Textos de planetas ----
const TYPE_OPENINGS = {
  rochoso: ['Um mundo de rocha nua, marcado por crateras que guardam bilhões de anos de impactos.', 'Planícies de basalto cinzento se estendem até o horizonte sob um céu sem cor.', 'A superfície é fraturada por falhas tectônicas antigas e campos de regolito fino.'],
  desertico: ['Mares de dunas cor de ferrugem avançam devagar sob ventos constantes.', 'Planaltos de arenito foram esculpidos por tempestades de poeira que duram estações inteiras.', 'Leitos secos de antigos oceanos brilham com crostas de sal.'],
  oceanico: ['Um oceano global cobre quase toda a superfície; poucas ilhas rompem as ondas.', 'Arquipélagos verdes salpicam um mar profundo e escuro.', 'Correntes oceânicas desenham espirais visíveis da órbita.'],
  exuberante: ['Florestas contínuas cobrem os continentes num verde quase azulado.', 'Um mundo jardim: rios largos, pântanos e copas que se estendem por milhares de quilômetros.', 'A atmosfera úmida mantém selvas densas do equador aos polos.'],
  gelado: ['Uma crosta de gelo rachada esconde, talvez, um oceano líquido nas profundezas.', 'Geleiras azuladas e gêiseres de nitrogênio pontilham a superfície.', 'Planícies brancas refletem quase toda a luz da estrela.'],
  vulcanico: ['Rios de lava cortam a superfície escura e iluminam a noite do planeta.', 'Vulcões em escudo do tamanho de continentes expelem enxofre sem parar.', 'A crosta é fina e instável; a superfície se renova a cada poucos séculos.'],
  gasoso: ['Um gigante de faixas turbulentas, com tempestades maiores que planetas inteiros.', 'Camadas de nuvens de amônia giram em bandas paralelas de cor intensa.', 'Relâmpagos atravessam a atmosfera profunda em pulsos visíveis da órbita.'],
  toxico: ['Uma névoa amarelada de ácido sulfúrico encobre toda a superfície.', 'Pressão esmagadora e chuvas ácidas que evaporam antes de tocar o solo.', 'Nuvens esverdeadas escondem um mundo em efeito estufa descontrolado.'],
  cristalino: ['Formações cristalinas gigantes refratam a luz da estrela em padrões prismáticos.', 'Uma superfície de silicatos facetados que ressoa em frequências de rádio.', 'Agulhas minerais de quilômetros de altura crescem em geometrias impossíveis.'],
};
const PLANET_FEATURES = [
  'Os sensores registram um campo magnético intenso.',
  'Há sinais de atividade sísmica recente.',
  'Auroras permanentes cobrem os dois polos.',
  'A rotação é extremamente lenta: um dia dura meses.',
  'O planeta tem rotação sincronizada; um dos lados vive em dia eterno.',
  'Depósitos minerais densos aparecem no espectro.',
  'Um sistema de cavernas extenso foi mapeado sob a superfície.',
  'Na alta atmosfera, os ventos passam de 900 km/h.',
  'O eixo de rotação é quase deitado, com estações extremas.',
  'Uma cicatriz de impacto com 2.000 km de diâmetro domina um hemisfério.',
];
const LIFE_TEXT = {
  micro: ['Esteiras microbianas colorem as margens de lagos rasos.', 'Esporos dormentes foram detectados na alta atmosfera.', 'Colônias de bactérias quimiossintéticas vivem perto de fontes termais.'],
  flora: ['Plantas que se fecham à noite emitem uma luz azul suave.', 'Fungos gigantes formam florestas de chapéus translúcidos.', 'Algas vermelhas cobrem mares inteiros em florações sazonais.'],
  fauna: ['Criaturas semelhantes a águas-vivas flutuam em bandos pela atmosfera.', 'Rebanhos de animais de seis patas migram ao longo do equador.', 'Algo grande se move sob a superfície, emitindo pulsos rítmicos.', 'Predadores de seis olhos caçam em matilhas coordenadas.'],
  ruins: ['Estruturas geométricas cobertas de vegetação indicam uma civilização desaparecida.', 'Uma rede de torres em ruínas ainda transmite um sinal fraco e repetitivo.', 'Cidades vazias, perfeitamente preservadas, sem sinal de seus construtores.'],
};

// ---- Superfície (pouso) ----
// Amostra geológica típica de cada classe e o minério que ela rende no porão.
const SURFACE_SAMPLES = {
  rochoso: { label: 'Testemunho de rocha', ore: 'ferro' },
  desertico: { label: 'Areia ferruginosa', ore: 'titanio' },
  oceanico: { label: 'Sedimento marinho', ore: 'gelo' },
  exuberante: { label: 'Esporos e seiva', ore: 'gelo' },
  gelado: { label: 'Testemunho de gelo', ore: 'gelo' },
  vulcanico: { label: 'Basalto com platina', ore: 'platina' },
  toxico: { label: 'Cristais de enxofre', ore: 'titanio' },
  cristalino: { label: 'Lasca de Cristal do Vazio', ore: 'vazio' },
};
const BIO_SAMPLES = { micro: 'Cultura microbiana', flora: 'Amostra de flora', fauna: 'Rastro de fauna' };
const RUIN_LORE = [
  { title: 'Inscrição no obelisco', text: 'Os mesmos números primos dos monólitos estão gravados na base: 2, 3, 5, 7, 11. Quem construiu esta cidade conhecia o Farol.' },
  { title: 'Mural das sementes', text: 'Um mural mostra naves pequenas como insetos pousando em mundos verdes. Ao lado, um símbolo que o tradutor só consegue chamar de “jardineiro”.' },
  { title: 'Câmara selada', text: 'Dentro, prateleiras vazias e um único cilindro de cristal ainda morno. Os sensores dizem que ele guarda um mapa estelar, mas ninguém a bordo sabe lê-lo.' },
  { title: 'Torre de transmissão', text: 'A torre ainda repete um pulso fraco a cada 11 segundos. Comparado ao sinal do Farol, o padrão é idêntico, só que mais antigo.' },
  { title: 'Praça das sombras', text: 'Silhuetas queimadas na pedra, de braços erguidos para o céu. Não parecem fugir de nada. Parecem acenar para alguém que chegava.' },
];

// ---- Registros encontrados em destroços ----
const WRECK_KINDS = ['Cargueiro', 'Sonda', 'Cápsula de fuga', 'Rebocador', 'Navio-colônia', 'Batedor'];
const LORE = [
  { title: 'Registro da Sabiá-3, dia 211', text: 'Perdemos o motor principal ao cruzar o cinturão. Se alguém encontrar isto: o Farol não é um mito. Nós o ouvimos. Ele canta em números primos.' },
  { title: 'Cargueiro Itapuã', text: 'Manifesto: 40 t de gelo, 12 t de titânio. Nota do comandante: os drones sentinela não perseguem quem foge para longe do ninho deles. Nunca brigue no território deles.' },
  { title: 'Sonda automática JX-9', text: 'Telemetria final: anomalia gravitacional não catalogada. Massa estimada: impossível. Transmissão interrompida.' },
  { title: 'Diário pessoal, sem data', text: 'Minha filha nasceu ontem, a bordo. Demos a ela o nome de uma estrela que nunca veremos de perto. Talvez ela veja.' },
  { title: 'Aviso da Guilda dos Postos', text: 'Os comerciantes pagam mais por Cristal do Vazio do que por qualquer outro mineral. Ele só aparece longe dos postos antigos. Ninguém sabe ao certo para que serve.' },
  { title: 'Registro da Andorinha-1, nave irmã', text: 'Os monólitos não são marcos. São partes de uma mensagem. Cinco partes, se nossos cálculos estiverem certos.' },
  { title: 'Cápsula de fuga vazia', text: 'Arranhões no painel interno formam uma palavra repetida centenas de vezes: VOLTE.' },
  { title: 'Navio-colônia Esperança', text: 'Hibernação: 0 de 3.000 cápsulas ativas. Último comando registrado: “abrir as portas para o jardim”.' },
  { title: 'Bilhete de um minerador', text: 'Buracos negros não matam ninguém. Eles cospem você em outro lugar, mais pobre e mais sábio. Mesmo assim, não recomendo.' },
  { title: 'Transmissão interceptada', text: 'Idioma desconhecido. Tradução automática, confiança de 12%: “…nós plantamos o caminho… sigam a luz que não aquece…”' },
  { title: 'Relatório científico 77-B', text: 'A radiação de fundo nesta região tem um padrão modulado. Não é natural. É uma onda portadora.' },
  { title: 'Registro da Juriti', text: 'Combustível zerado. Acionamos o reboque. Custou metade do que tínhamos, mas estamos vivos. Sempre guarde créditos para o reboque.' },
  { title: 'Manual de voo, página solta', text: 'A coroa de uma estrela é um posto de combustível gratuito, para quem tem radiadores bons. Para os outros, é um forno.' },
  { title: 'Nebulosa Guará, nota de campo', text: 'Os coletores do casco puxam deutério das nebulosas. Devagar, mas de graça. Já atravessei três setores só com o que juntei nelas.' },
];

const FRAGMENTS = [
  { title: 'Fragmento I', text: 'Uma sequência de primos se repete sob a pedra: 2, 3, 5, 7, 11. Não é um aviso. É uma saudação.' },
  { title: 'Fragmento II', text: 'Os glifos descrevem estrelas como sementes, e mundos como canteiros. Quem escreveu isto pensava em jardins do tamanho de galáxias.' },
  { title: 'Fragmento III', text: 'Um mapa: linhas finas ligam os monólitos que você já visitou. Todas convergem para o mesmo ponto escuro.' },
  { title: 'Fragmento IV', text: '“Quando a última semente germinar, os viajantes encontrarão a casa que preparamos.” O Farol não chama para um tesouro. Chama para um lar.' },
  { title: 'Fragmento V', text: 'A mensagem está completa. As coordenadas do Farol se acendem no painel. Depois de trezentos anos, a Expedição Colibri tem um destino.' },
];

const ENDING = {
  title: 'O Farol',
  text: [
    'Uma esfera de luz fria, maior que uma lua, gira em silêncio. Não aquece. Apenas brilha.',
    'Ao redor dela, mundos verdes e oceanos intocados orbitam em harmonia perfeita: um sistema inteiro preparado por mãos que já não existem.',
    'Você transmite as coordenadas para a frota. Em algumas gerações, crianças nascidas entre as estrelas vão pisar em solo de verdade.',
    'A deriva acabou. A exploração, não.',
  ],
};

const STORY_INTRO = [
  'A frota da Expedição Colibri está há trezentos anos à deriva, procurando um mundo para chamar de casa.',
  'Há uma semana os sensores captaram um sinal antigo e regular, vindo de muito longe. Os velhos registros o chamam de Farol.',
  'A Andorinha é pequena, rápida e a única nave de reconhecimento que nos resta. Sua missão: encontrar os cinco monólitos que guardam a mensagem do Farol e decifrar onde ele está.',
  'Catalogue mundos, venda os dados nos postos, melhore a nave. E volte inteira.',
];
