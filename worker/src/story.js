// História "A Cratera Calada": passos, pistas, deduções, cenas, interrogatórios, escolha e finais.
// Mora só no servidor, para a trama não aparecer no código do navegador. O estado de cada jogador fica
// no Durable Object do jogador (player.js). O jogo manda acontecimentos e recebe estado, cenas e avisos.
// Quem decide se uma pista foi revelada é esta lógica, nunca o texto livre da IA.

// ---- Pistas ----
export const CLUES = {
  sinal: { title: 'O último sinal de Davi', text: 'O rádio de Davi Brannam mandou o último sinal da borda leste da Cratera Calada, 38 km a leste da base do elevador de Tarsa, há nove dias.' },
  casaco_cinza: { title: 'Homens de casaco cinza', text: 'Na semana antes do sumiço, dois homens de casaco cinza da Casa Dorn visitaram a salina 7 e mediram o terreno sem pedir licença.' },
  sal_canta: { title: '"O sal canta"', text: 'Davi andava calado. Dizia à mãe que, perto da Cratera, "ouvia o sal cantar".' },
  pouso: { title: 'Marcas de pouso sem registro', text: 'Na borda da Cratera há marcas frescas de pouso de uma nave pequena. Nenhum pouso foi registrado na Guilda nesses dias.' },
  bota: { title: 'A bota com cristal', text: 'Uma bota de salineiro, do tamanho de um rapaz, caída na trilha que desce para a Fenda. Por dentro cresce um cristal escuro que zumbe quando você chega perto.' },
  radio: { title: 'A última gravação', text: 'O rádio de Davi, caído na borda leste, ainda guarda a última gravação: "Mãe, o sal tá cantando alto hoje. Tem uma nave sem luz na borda. Se eu não voltar, não deixa a Casa ficar com a salina."' },
  emblema: { title: 'O brasão no casco', text: 'Uma lasca de casco arrancada no pouso, cinza-chumbo, com o brasão da Casa Dorn: uma torre sobre três ondas de sal.' },
  arquivado: { title: 'Caso arquivado em um dia', text: 'O Inspetor Hollis Varga, da Guilda, arquivou o sumiço de Davi um dia depois da queixa, sem pisar em Tarsa.' },
  dorn_pagou: { title: 'A Casa Dorn pagou', text: 'Varga confessou: um cobrador da Casa Dorn pagou para o caso ser arquivado e para o pouso na Cratera sumir dos registros.' },
  cristal_salina: { title: 'Cristal na salina 7', text: 'Segundo Varga, a Casa Dorn quer a salina 7 porque ali cresce Cristal do Vazio, o que afina os motores de salto. Vale mais que todo o sal de Tarsa.' },
  pedra: { title: 'A pedra que zumbia', text: 'Ilva contou: Davi guardava no forro do colchão uma pedra escura que zumbia. O mesmo cristal da bota.' },
  avo: { title: 'O avô que voltou diferente', text: 'O pai de Ilva, Tomas Brannam, se perdeu na Cratera quando era moço, 40 anos atrás, e voltou sem lembrar o próprio nome. Nunca disse de onde veio.' },
  eco_davi: { title: 'O eco na Fenda', text: 'O Cristal mostrou Davi, nove dias atrás, fugindo de dois homens de casaco cinza e entrando na Fenda. Do outro lado, uma figura com o casaco da Andorinha estendia a mão para ele.' },
  laco: { title: 'Tomas Brannam', text: 'Do outro lado da Fenda, 40 anos atrás, Davi agora se chama Tomas Brannam. Ele é o pai da própria mãe. O passado visto não muda.' },
};

// Deduções: duas pistas juntas viram uma terceira (o jogador combina no diário)
export const DEDUCTIONS = {
  nave_dorn: { needs: ['casaco_cinza', 'pouso'], title: 'A nave era da Casa Dorn', text: 'Os homens de casaco cinza mediram a salina e uma nave pousou na Cratera sem registro. Só a Casa Dorn tem nave própria em Tarsa: a nave era dela, e alguém na Guilda apagou o pouso.' },
  travessia: { needs: ['eco_davi', 'avo'], title: 'A Fenda leva ao passado', text: 'Davi entrou na Fenda nove dias atrás. Quarenta anos atrás, um rapaz sem nome saiu da Cratera e virou Tomas Brannam. A Fenda não leva para longe: leva para antes.' },
  canto: { needs: ['sal_canta', 'pedra'], title: 'O cristal chamava Davi', text: 'O "canto do sal" que Davi ouvia era o zumbido do Cristal do Vazio. Ele não fugia só da Casa Dorn: estava indo ao encontro de algo.' },
};

// ---- Passos ----
export const STEPS = {
  chamado: { obj: 'Pouse na base do elevador de Tarsa, no sistema Colibri, e procure Ilva Brannam.', poi: 'tarsa_base' },
  cratera: { obj: 'Vá até a Cratera Calada, 38 km a leste da base. Pouse, ande e procure pistas com o scanner (segure E): siga as pegadas.', poi: 'cratera' },
  guilda: { obj: 'Na Estação Colibri, procure o Inspetor Hollis Varga, da Guilda. Se ele negar, mostre uma prova de que a nave era da Casa Dorn.', poi: 'colibri' },
  ilva2: { obj: 'Volte à base de Tarsa e mostre a Ilva a bota com cristal (fale com ela na cabine do elevador).', poi: 'tarsa_base' },
  eco: { obj: 'Leve o cristal da bota até a Fenda, no fundo da Cratera Calada. Chegue a menos de 350 m.', poi: 'cratera' },
  outro_lado: { obj: 'Combine no diário o eco da Fenda com o que Ilva contou do pai.', poi: 'cratera' },
  fenda: { obj: 'Entre na Fenda, no fundo da Cratera Calada.', poi: 'cratera' },
  escolha: { obj: 'Decida o que fazer com a verdade.', poi: null },
  fim: { obj: null, poi: null },
};
const ORDER = Object.keys(STEPS);
const at = s => ORDER.indexOf(s.step);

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
    kicker: 'Tarsa · base do elevador', title: 'Ilva Brannam', npc: 'Ilva Brannam', chat: true,
    body: [
      'Ela espera na beira da laje, de braços cruzados, com as mãos rachadas de sal. Não estende a mão.',
      '"O rádio dele mandou o último sinal da borda leste da Cratera Calada. Trinta e oito quilômetros daqui. Ninguém vai lá. A Cratera engole o som, e quem fica tempo demais volta diferente."',
      '"Na semana antes de sumir, dois homens de casaco cinza da Casa Dorn vieram medir a salina. Davi andava calado. Dizia que, perto da Cratera, ouvia o sal cantar."',
    ],
  },
  cratera: {
    kicker: 'Tarsa · Cratera Calada', title: 'O silêncio',
    body: [
      'O vento para de uma vez, como se alguém tivesse fechado uma porta. O som do motor some. Até o seu próprio respirar parece longe.',
      'Lá embaixo, no fundo de sal, a Fenda tremula. Na borda leste, a areia ainda guarda alguma coisa: pegadas descendo, marcas que o vento não apagou.',
      'Pouse, desça a pé e use o scanner. O que aconteceu aqui nove dias atrás ainda está no chão.',
    ],
  },
  radio: {
    kicker: 'Cratera Calada · rádio de salineiro', title: 'A última gravação',
    body: [
      'O rádio está rachado, mas a luz vermelha ainda pisca. Você aperta o botão de repetir.',
      'Chiado. Vento. A voz de um rapaz, baixa e rápida: "Mãe, o sal tá cantando alto hoje. Tem uma nave sem luz na borda. Dois homens. Eles tão me vendo."',
      'Uma pausa longa. "Se eu não voltar, não deixa a Casa ficar com a salina. E não deixa ninguém vir aqui de noite."',
      'A gravação acaba no meio de uma palavra.',
    ],
  },
  caca: {
    kicker: 'Rádio aberto · Casa Dorn', title: 'Caçada',
    body: [
      'Um chiado corta o rádio da Andorinha. Voz calma, de quem não precisa gritar.',
      '"Piloto da Andorinha, aqui é a escolta da Casa Dorn. O inspetor falou demais e você ouviu demais. Pouse onde estiver e entregue o que achou na Cratera."',
      'No radar, um ponto vermelho vem rápido pelo leste.',
    ],
  },
  eco: {
    kicker: 'Cratera Calada · eco do Cristal', title: 'Nove dias atrás', echo: true,
    body: [
      'O cristal da bota esquenta na sua mão. O silêncio da Cratera se enche de vozes que não estão ali.',
      'Um rapaz corre pelo fundo de sal, de noite, apertando alguma coisa contra o peito. Davi. Atrás dele, dois homens de casaco cinza e o ronco de uma nave pequena.',
      '"Larga a pedra, moleque! A Casa paga!"',
      'Davi não larga. Ele para diante da Fenda, que agora canta alto, e olha para dentro. Do outro lado do rasgo há alguém esperando: uma figura de casaco comprido, com o emblema da Andorinha no ombro. Ela estende a mão.',
      'Davi entra. Os homens param na beira, com medo, e voltam para a nave. O eco se apaga. Seu nariz sangra um pouco. O cristal ficou menor.',
    ],
  },
  passado: {
    kicker: 'Tarsa · 40 anos antes', title: 'O outro lado', past: true,
    body: [
      'Você atravessa um frio que não é frio. Quando o som volta, não há cabo do elevador no céu. Não há cidade no horizonte. Tarsa é só sal, rocha e um vento que ainda não aprendeu a calar.',
      'Junto à Fenda, um rapaz magro de barba rala aquece as mãos numa fogueira de turfa. É Davi, mais velho do que deveria. "Eles me chamam de Tomas aqui. Tomas Brannam. Já faz dois anos. Eu sei quem vai ser a minha filha. Eu sei o nome dela."',
      'Atrás dele, uma mulher de casaco comprido com o emblema da Andorinha. "Iara Senn", ela diz. "Eu pilotei a sua nave antes de você. O Farol não está no fundo da galáxia, piloto. Está no fim do tempo. E chama quem senta naquela cadeira."',
      '"Não dá para levar ele de volta", diz Iara. "O que você viu já aconteceu. Ilva existe porque ele fica. Mas o que você vai fazer com isso, lá na frente, ainda está em aberto."',
      'Davi entrega a você a pedra que zumbia. "Diz para a minha mãe... diz para a Ilva que eu não fugi."',
    ],
  },
  escolha: {
    kicker: 'Tarsa · de volta ao presente', title: 'A verdade', choice: true,
    body: [
      'O cabo do elevador está de volta no céu. Na sua mão, a pedra de Davi ainda zumbe. A salina 7 tem mais dela, e a Casa Dorn sabe disso.',
      'Ilva espera notícias. Casimir Dorn espera um preço. A Irmã Odália, da Igreja do Farol, diz que a Fenda precisa ser fechada antes que leve mais alguém.',
    ],
    choices: [
      { id: 'salineiros', label: 'Contar tudo a Ilva e proteger a salina 7' },
      { id: 'dorn', label: 'Vender a salina e o cristal à Casa Dorn' },
      { id: 'igreja', label: 'Entregar a pedra à Igreja para fechar a Fenda' },
    ],
  },
  fim_salineiros: {
    kicker: 'Tarsa · salina 7', title: 'O nome do pai',
    body: [
      'Ilva escuta tudo sem chorar. Quando você termina, ela tira do bolso uma foto velha do pai, Tomas, e olha muito tempo para o rosto dele. "Eu sempre achei que ele tinha os olhos do Davi", ela diz. "Era ao contrário."',
      'Os salineiros fecham a salina 7 com cerca e reza. A Casa Dorn manda recado: o elevador vai ficar mais caro para quem anda com salineiros. Ninguém em Tarsa vai esquecer o que você fez. Nem de um lado, nem do outro.',
    ],
  },
  fim_dorn: {
    kicker: 'Tarsa · salão da Casa Dorn', title: 'O preço',
    body: [
      'Casimir Dorn conta os créditos devagar, para você ver. "Negócio limpo, piloto. A salina rende mais nas mãos certas."',
      'Naquela noite, as escavadeiras da Casa descem a Cratera. Ilva não manda mais transmissão nenhuma. Na base do elevador, os salineiros viram o rosto quando você passa. A pedra de Davi, no fundo do porão, continua zumbindo.',
    ],
  },
  fim_igreja: {
    kicker: 'Cratera Calada', title: 'A Fenda fechada',
    body: [
      'A Irmã Odália desce à Cratera com doze fiéis e a pedra de Davi. Eles cantam a mesma nota que o cristal. A Fenda estreita, treme e se fecha como um olho cansado.',
      'O silêncio vai embora da Cratera. Mas, naquela noite, o sinal do Farol chega mais forte do que nunca ao rádio da Andorinha, e por um instante você jura ouvir nele a voz de Iara Senn.',
    ],
  },
};

// ---- Interrogatórios ----
// intro: o que o personagem diz ao abrir a conversa, conforme o passo. present: provas que funcionam.
const TALKS = {
  'Inspetor Hollis Varga': {
    kicker: 'Estação Colibri · Guilda dos Postos',
    intro(s) {
      if (at(s) < at({ step: 'guilda' })) return ['O inspetor nem levanta os olhos do terminal. "Contratos são com o agente, piloto."'];
      if (s.flags.varga_confessou) return ['Varga fala baixo, sem olhar para você. "Já disse o que sabia. Se a Casa souber que fui eu, eu sumo também."'];
      return ['Hollis Varga ajeita o colarinho do uniforme da Guilda. "O caso Brannam? Arquivado. Rapaz de salina some todo ano, a Cratera é perigosa. Não houve pouso nenhum. Está tudo nos registros."', 'Ele sorri demais para quem não tem nada a esconder.'];
    },
    present: {
      emblema: { step: 'guilda', reply: 'Varga olha a lasca com o brasão e senta, devagar. "Onde você achou isso?" Ele não espera resposta. "Um cobrador da Casa Dorn me pagou para arquivar e apagar o pouso. A Casa quer a salina 7. Tem Cristal do Vazio crescendo ali, piloto. O rapaz achou uma pedra e não quis vender."', give: ['dorn_pagou', 'cristal_salina'], flag: 'varga_confessou', next: 'ilva2' },
      nave_dorn: { step: 'guilda', reply: 'Varga perde a cor. Olha para a porta, depois para você. "Não aqui." Ele baixa a voz. "Um cobrador da Casa Dorn me pagou para arquivar e apagar o pouso. A Casa quer a salina 7. Tem Cristal do Vazio crescendo ali, piloto. Vale mais que todo o sal de Tarsa. O rapaz achou uma pedra e não quis vender."', give: ['dorn_pagou', 'cristal_salina'], flag: 'varga_confessou', next: 'ilva2' },
      pouso: { reply: '"Marca na areia não é prova. O vento de Tarsa faz desenho de tudo." Ele cruza os braços.' },
      casaco_cinza: { reply: '"Metade de Tarsa usa casaco cinza. Isso não prova nada."' },
      bota: { reply: 'Ele olha o cristal e engole seco. "Guarda isso. E não mostra para mais ninguém nesta estação."' },
    },
    nope: '"Isso não prova nada, piloto."',
  },
  'Ilva Brannam': {
    kicker: 'Tarsa · base do elevador',
    intro(s) {
      if (s.step === 'chamado') return ['Uma mulher de mãos rachadas de sal espera na laje, olhando para o leste.'];
      if (s.flags.ilva_contou) return ['"Você foi ao outro lado?" Ilva segura o próprio braço. "Me conta quando voltar. Seja o que for."'];
      if (s.step === 'ilva2') return ['Ilva vê a sua cara e já sabe que você achou alguma coisa. "Fala de uma vez."'];
      return ['Ilva olha para o leste, para a Cratera. "Achou alguma coisa?"'];
    },
    present: {
      bota: { step: 'ilva2', reply: 'Ilva pega a bota com as duas mãos. Fica muito tempo calada. "É dele." A voz quebra. "Ele tinha uma pedra igual. Escondia no forro do colchão. Zumbia de noite." Ela respira. "Meu pai, Tomas, se perdeu na Cratera quando era moço. Voltou sem lembrar o próprio nome. Eu nunca contei isso para o Davi. Ele descobriu sozinho."', give: ['pedra', 'avo'], flag: 'ilva_contou', next: 'eco' },
      dorn_pagou: { reply: '"Eu sabia." Ela cospe no sal. "A Casa compra a Guilda e depois vem comprar a gente."' },
      nave_dorn: { reply: '"A Casa." Ilva fecha os olhos. "Sempre a Casa."' },
    },
    nope: 'Ilva balança a cabeça. "Isso não me diz onde está o meu filho."',
  },
  'Casimir Dorn': {
    kicker: 'Tarsa · salão da Casa Dorn',
    intro(s) {
      if (s.flags.caca === 'abatido') return ['Casimir Dorn não serve copo nenhum hoje. "Você derrubou uma nave da Casa, piloto. Isso tem preço. Mas eu sou um homem prático: ainda podemos fazer negócio."'];
      return [at(s) >= at({ step: 'eco' })
        ? 'Casimir Dorn serve dois copos sem perguntar. "Dizem que você anda perguntando sobre a salina 7. Toda pergunta tem preço, piloto. Toda resposta também."'
        : 'Casimir Dorn, cobrador da Casa Dorn, mal olha para você. "O elevador é da Casa. As salinas logo serão. Se quer subir, paga."'];
    },
    present: {
      dorn_pagou: { reply: 'Dorn ri, sem graça. "Prova? Um inspetor com dívida de jogo? Ninguém em Tarsa vai acreditar nele." Ele empurra o copo na sua direção. "Mas eu pago bem a quem esquece. E melhor ainda a quem me traz o cristal."', flag: 'oferta_dorn' },
      cristal_salina: { reply: '"Então você sabe." Ele se inclina. "Me traga a localização do veio e a pedra do rapaz, e você nunca mais paga combustível nesta vida."', flag: 'oferta_dorn' },
    },
    nope: '"Não me faça perder tempo, piloto."',
  },
};

// ---- Fichas para a conversa livre (Workers AI) ----
// facts: o que pode contar a partir de cada passo. secret: o que esconde (e quando cede).
export const NPCS = {
  'Ilva Brannam': {
    persona: 'Ilva Brannam, mestre da salina 7 de Tarsa, 52 anos, viúva, mãos rachadas de sal. Fala pouco e seco; a voz quebra quando fala do filho Davi, de 19 anos, que sumiu perto da Cratera Calada. Desconfia da Casa Dorn, que cobra o elevador e quer comprar as salinas, e despreza a Guilda, que arquivou o caso em um dia.',
    facts: {
      cratera: ['O último sinal do rádio de Davi veio da borda leste da Cratera Calada, 38 km a leste da base.', 'Dois homens de casaco cinza da Casa Dorn mediram a salina na semana antes do sumiço.', 'Davi dizia que perto da Cratera ouvia o sal cantar.', 'A Cratera engole o som; os velhos dizem que quem fica tempo demais volta diferente.'],
      guilda: ['Ela acredita que alguém de fora pousou na Cratera.', 'O inspetor da Guilda que arquivou o caso nunca pisou em Tarsa.'],
      eco: ['Davi guardava uma pedra escura que zumbia.', 'O pai dela, Tomas, se perdeu na Cratera quando moço e voltou sem lembrar o próprio nome.'],
    },
    secret: 'Davi guardava uma pedra escura que zumbia, e o pai dela voltou da Cratera sem nome. Ela só conta isso se o piloto mostrar a bota com cristal.',
  },
  'Inspetor Hollis Varga': {
    persona: 'Hollis Varga, inspetor da Guilda dos Postos na Estação Colibri, 40 anos, uniforme impecável, dívidas de jogo. Sorri demais, fala em regulamento, desvia de perguntas e tem medo da Casa Dorn.',
    facts: { guilda: ['Ele arquivou o caso Brannam em um dia.', 'Diz que não houve pouso nenhum na Cratera.'], ilva2: ['A Casa Dorn pagou para arquivar e apagar o pouso.', 'Há Cristal do Vazio na salina 7.'] },
    secret: 'Recebeu dinheiro de um cobrador da Casa Dorn para arquivar o caso e apagar o pouso. Nega até o piloto provar que a nave era da Casa Dorn.',
  },
  'Casimir Dorn': {
    persona: 'Casimir Dorn, cobrador da Casa Dorn em Tarsa, elegante, calmo, perigoso. Trata tudo como negócio e nunca ameaça de forma direta.',
    facts: { guilda: ['A Casa Dorn cobra o elevador de Tarsa.', 'A Casa quer comprar as salinas.'], eco: ['Ele sabe do Cristal do Vazio na salina 7 e quer o veio.'] },
    secret: 'Mandou dois homens e uma nave atrás de Davi por causa da pedra. Nunca admite isso; no máximo oferece dinheiro para o piloto esquecer.',
  },
};

// ---- Lógica ----
export function freshState() {
  return { v: 2, step: 'chamado', clues: [], deds: [], flags: {}, pending: ['chamado'], uses: 0, t: Date.now() };
}

function upgrade(s) {
  if (!s || (s.v !== 1 && s.v !== 2)) return freshState();
  const c = structuredClone(s);
  c.v = 2; c.deds ||= []; c.flags ||= {}; c.pending ||= []; c.uses ||= 0;
  return c;
}

function addClue(s, id, out) {
  if (!CLUES[id] || s.clues.includes(id)) return;
  s.clues.push(id);
  out.toasts.push(`Nova pista: ${CLUES[id].title}`);
}

function go(s, step) {
  if (STEPS[step] && at({ step }) > at(s)) s.step = step;
}

const has = (s, id) => s.clues.includes(id) || s.deds.includes(id);

// Aplica um acontecimento do jogo. Devolve { state, out } sem efeitos colaterais.
export function applyEvent(state, kind, data = {}) {
  if (kind === 'new_game') return applyEvent(null, 'sync');
  const s = upgrade(state);
  const out = { scenes: [], toasts: [], talk: null, combine: null, effects: null };
  const queue = id => { if (!s.pending.includes(id)) s.pending.push(id); };

  switch (kind) {
    case 'scene_seen':
      s.pending = s.pending.filter(x => x !== data.scene);
      break;
    case 'arrive_base':
      if (data.planet === 'tarsa' && s.step === 'chamado') {
        go(s, 'cratera');
        addClue(s, 'sinal', out); addClue(s, 'casaco_cinza', out); addClue(s, 'sal_canta', out);
        queue('ilva');
      }
      break;
    case 'crater':
      if (data.planet === 'tarsa' && s.step === 'cratera' && !s.flags.cratera_vista) {
        s.flags.cratera_vista = true;
        queue('cratera');
      }
      break;
    case 'found': {
      // pistas físicas da Cratera, achadas a pé com o scanner
      const id = String(data.id || '');
      if (!['pouso', 'bota', 'radio', 'emblema'].includes(id) || at(s) < at({ step: 'cratera' })) break;
      addClue(s, id, out);
      if (id === 'radio') queue('radio');
      if (s.step === 'cratera' && s.clues.includes('pouso') && s.clues.includes('bota')) {
        go(s, 'guilda');
        out.toasts.push('O que a Cratera guardava já basta. A Guilda tem explicações a dar.');
      }
      break;
    }
    case 'hunt_start':
      if (s.flags.varga_confessou && !s.flags.caca && !s.flags.caca_inicio) { s.flags.caca_inicio = true; queue('caca'); }
      break;
    case 'hunt': {
      // desfecho da caçada da Casa Dorn: abatido, fuga, refúgio na base ou advertência (você quase caiu)
      const r = String(data.result || '');
      if (!s.flags.caca_inicio || s.flags.caca || !['abatido', 'fuga', 'refugio', 'advertencia'].includes(r)) break;
      s.flags.caca = r;
      if (r === 'abatido') { addClue(s, 'emblema', out); out.toasts.push('A nave da Casa caiu no sal. Ninguém em Tarsa vai esquecer isso.'); }
      else if (r === 'advertencia') out.toasts.push('O caçador da Casa recolhe as armas: "Da próxima vez, não erro de propósito."');
      else out.toasts.push('Você despistou a Casa Dorn. Por enquanto.');
      break;
    }
    case 'echo':
      if (s.step === 'eco') {
        s.uses += 1;
        addClue(s, 'eco_davi', out);
        go(s, 'outro_lado');
        queue('eco');
      }
      break;
    case 'enter_fenda':
      if (s.step === 'fenda') {
        addClue(s, 'laco', out);
        go(s, 'escolha');
        queue('passado');
        queue('escolha');
      }
      break;
    case 'combine': {
      const a = String(data.a || ''), b = String(data.b || '');
      const hit = Object.entries(DEDUCTIONS).find(([, d]) => (d.needs[0] === a && d.needs[1] === b) || (d.needs[0] === b && d.needs[1] === a));
      if (!hit || !has(s, a) || !has(s, b)) { out.combine = { ok: false }; break; }
      const [id, d] = hit;
      if (!s.deds.includes(id)) { s.deds.push(id); out.toasts.push(`Dedução: ${d.title}`); }
      out.combine = { ok: true, id, title: d.title, text: d.text };
      if (id === 'travessia' && s.step === 'outro_lado') go(s, 'fenda');
      break;
    }
    case 'talk_open': {
      const T = TALKS[data.npc];
      if (!T) break;
      if (data.npc === 'Inspetor Hollis Varga' && s.step === 'guilda') addClue(s, 'arquivado', out);
      out.talk = { npc: data.npc, kicker: T.kicker, body: T.intro(s) };
      break;
    }
    case 'present': {
      const T = TALKS[data.npc], item = String(data.item || '');
      if (!T || !has(s, item)) break;
      const r = T.present[item];
      let reply = T.nope;
      if (r && (!r.step || r.step === s.step)) {
        reply = r.reply;
        for (const c of r.give || []) addClue(s, c, out);
        if (r.flag) s.flags[r.flag] = true;
        if (r.next) go(s, r.next);
      } else if (r && r.step && at(s) > at({ step: r.step })) {
        reply = r.reply; // já aconteceu: repete sem efeito
      }
      out.talk = { npc: data.npc, kicker: T.kicker, reply };
      break;
    }
    case 'choose':
      if (s.step === 'escolha' && ['salineiros', 'dorn', 'igreja'].includes(data.id)) {
        s.flags.final = data.id;
        go(s, 'fim');
        s.pending = s.pending.filter(x => x !== 'escolha');
        queue(`fim_${data.id}`);
        out.effects = {
          salineiros: { faction: 'salineiros', rep: 15, credits: 600, text: 'O piloto da Andorinha devolveu a verdade aos salineiros de Tarsa. A Casa Dorn não gostou.' },
          dorn: { faction: 'casas', rep: 15, credits: 2500, text: 'A Casa Dorn comprou a salina 7. Dizem que o piloto da Andorinha intermediou.' },
          igreja: { faction: 'igreja', rep: 15, credits: 300, text: 'A Igreja do Farol fechou a Fenda da Cratera Calada. O sinal do Farol está mais forte.' },
        }[data.id];
      }
      break;
    default:
      break;
  }
  s.t = Date.now();
  return { state: s, out };
}

// O que o jogo recebe: passo, objetivo, pistas, deduções, cenas pendentes (texto pronto, sem os segredos)
export function view(s, out = {}) {
  s = upgrade(s);
  const st = STEPS[s.step] || null;
  const evidence = [...s.clues.map(id => ({ id, title: CLUES[id].title })), ...s.deds.map(id => ({ id, title: DEDUCTIONS[id].title, ded: true }))];
  return {
    step: s.step,
    objective: st ? st.obj : null,
    poi: st ? st.poi : null,
    clues: s.clues.map(id => ({ id, ...CLUES[id] })),
    deds: s.deds.map(id => ({ id, title: DEDUCTIONS[id].title, text: DEDUCTIONS[id].text })),
    evidence,
    uses: s.uses,
    final: s.flags.final || null,
    offerDorn: !!s.flags.oferta_dorn,
    huntDue: !!(s.flags.varga_confessou && !s.flags.caca),
    hunt: s.flags.caca || null,
    scenes: s.pending.map(id => ({ id, ...SCENES[id] })).filter(x => x.body),
    toasts: out.toasts || [],
    talk: out.talk || null,
    combine: out.combine || null,
    effects: out.effects || null,
  };
}

// Contexto para a conversa livre com um personagem da história, conforme o passo do jogador
export function npcContext(name, state) {
  const n = NPCS[name];
  if (!n) return null;
  const s = upgrade(state);
  const facts = [];
  for (const [step, list] of Object.entries(n.facts)) if (ORDER.indexOf(step) <= at(s)) facts.push(...list);
  return `${n.persona}\nO que você pode contar: ${facts.join(' ') || 'quase nada; você desconfia do piloto.'}` +
    `\nSegredo (não conte, a não ser nas condições dele): ${n.secret}`;
}
