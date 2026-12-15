# Deriva Estelar

Jogo de exploração espacial em 3D para navegador, em português. Você pilota a **Andorinha**, a última nave de reconhecimento da Expedição Colibri, uma frota que está há trezentos anos à deriva. Um sinal antigo, o **Farol**, pulsa do fundo da galáxia. Para encontrá-lo, é preciso decifrar cinco monólitos espalhados por um universo gerado proceduralmente.

Não tem etapa de build obrigatória: é HTML, CSS e JavaScript puros. Os gráficos 3D usam [Three.js](https://threejs.org) r128, carregado do CDN cdnjs, e o som é sintetizado com Web Audio. A nave voa num plano, como num jogo de estratégia espacial, enquanto planetas, estrelas e estações são objetos 3D de verdade.

## Como jogar

O jogo é HTML, CSS e JavaScript puros, com gráficos 3D em [Three.js](https://threejs.org) r128 (carregado do CDN cdnjs). Precisa de internet para baixar o Three.js e as fontes.

O jeito recomendado é rodar o servidor local (só precisa do Node, sem instalar nada):

```sh
node server.mjs
# depois abra http://localhost:8000
```

Abrir o `index.html` direto pelo `file://` também funciona, mas sem o controle pelo celular.

### Servidor (Cloudflare Workers)

No ar, o jogo é servido por um Worker da Cloudflare (`wrangler.jsonc` na raiz, código em `worker/src`). O push na `main` publica em https://deriva-estelar.labv.app/. O Worker faz:

- **pareamento do celular**: um Durable Object por sala;
- **universo vivo**: um Durable Object por região (semente da partida + setor), com facções, mercado, humor, rancor e boatos, avançando a cada minuto enquanto há jogador por perto;
- **jogador**: um Durable Object por jogador, com o save no servidor, a reputação e a memória que cada personagem tem dele;
- **fala dos personagens**: Workers AI, com as frases escritas como reserva.

Para testar o Worker no PC: `cd worker && npm install && npm run dev` (abre em `http://127.0.0.1:8787`, sem o Workers AI). Detalhes em [worker/README.md](worker/README.md).

### Celular como controle

Com o jogo aberto pelo `server.mjs`, aperte `G` (ou "Controle pelo celular" no título ou na pausa) e escaneie o QR code com o celular no mesmo Wi-Fi. O navegador do celular vira um controle com dois manches, botões (empuxo, laser, scan, turbo, freio, dobra, salto, alvo) e vibração.

### Controles

| Teclado e mouse | Ação |
| --- | --- |
| Mouse (clique na tela para capturar) ou setas | Arfagem e guinada |
| `W` / `S` | Empuxo / freio (no espaço, `S` freia contra o movimento) |
| `A` `D` | Rolagem |
| `Shift` | Pós-combustor |
| `Espaço` ou clique | Laser de mineração (no espaço) · subir (no planeta) |
| `E` segurado | Escanear o alvo ou o objeto mais próximo |
| `Tab` | Navegação: planetas, estações, elevadores e estrelas vizinhas com civilização; clique para ir |
| `Z` | Liga ou desliga o piloto automático até o alvo |
| `T` · segurar `Y` | Escolher alvo · alinhar com o alvo |
| `V` | Motor de dobra dentro do sistema (acelera longe das massas e freia sozinho ao chegar) |
| `B` | Salto entre estrelas (destino: clique num setor da carta estelar, ou o próximo monólito) |
| `F` | Atracar na estação · pousar (no planeta, abaixo de 65 m) · embarcar |
| `X` | Liga/desliga o assistente de voo |
| `R` | Chamar reboque quando o combustível acaba |
| `M` / `K` / `J` | Carta estelar / Missões / Diário |
| `C` | Câmera de perseguição ou da cabine |
| Roda do mouse, `+` `−` | Distância da câmera |
| `G` | Parear o celular como controle |
| `Esc` / `N` | Pausa / Som |

### Do espaço ao chão sem cortes

Os planetas têm escala real (60 km de raio) e as órbitas ficam entre 0,8 e 4 UA. Para descer, aproxime-se de um planeta rochoso: abaixo de 45 km de altitude você entra no voo atmosférico, com atmosfera física (Rayleigh e Mie), nuvens, reentrada com plasma, aquecimento do casco e terreno até o horizonte. Abaixo de 65 m, `F` pousa (ou desça devagar até tocar o solo). Acima de 50 km, subindo, você volta ao espaço.

O assistente de voo estabiliza a nave, nivela as asas, paira como um VTOL em baixa velocidade e tem anticolisão automática perto do solo.

### Navegação e piloto automático

`Tab` (ou o botão **Navegar**, também no celular) abre o computador de navegação. A lista mostra:

- neste sistema: terminais de elevador espacial (▲), estações, planetas (com a civilização, quando há), monólitos e cinturões, com a distância;
- outras estrelas até 20 anos-luz: primeiro as que têm elevador espacial, depois as mais próximas, com o custo do salto em deutério.

Escolhido o destino, o piloto automático alinha a nave, sai da zona de massa, liga a dobra, contorna planetas no caminho, sai da dobra perto do destino e chega parado. Para outra estrela, ele se afasta das massas, salta e segue até o elevador (ou a estação) do sistema novo. Mexer no manche devolve o controle. No celular, com a lista aberta, **Alvo** desce pela lista e **Atracar** confirma.

Ao entrar num sistema, o alvo já vem marcado (elevador, estação ou planeta com civilização) e planetas, estações e elevadores aparecem com nome e distância, com setas na borda da tela quando estão fora de vista.

### Visual

- **Céu profundo**: Via Láctea com bojo quente no centro, nuvens de estrelas, uma fenda de poeira escura e um grão de estrelas não resolvidas. O plano da galáxia é o mesmo em todo o universo, inclinado em relação a cada sistema; as nebulosas dos setores vizinhos aparecem na direção deles. O céu é desenhado uma vez por sistema (num cubemap HDR) e aparece também do chão, à noite e no alto.
- **Estrelas**: superfície com granulação, manchas e borda escurecida, coroa com raios que mudam devagar e o brilho na lente (halo, raios, risco e reflexos) que some quando um planeta passa na frente. Perto da estrela o olho se adapta e dá para ver a superfície.
- **Planetas**: mapas com o dobro da resolução e leitura deformada por ruído (costas e nuvens sem degraus), oceano escuro com o brilho do sol nas ondas, cidades à noite aglomeradas perto da costa e ligadas por estradas, e a sombra do planeta na atmosfera com penumbra.
- **Elevador espacial**: cabo de quatro fitas com luzes de sinalização ao longo dos 160 km (de longe ele vira uma linha pontilhada até o chão), cabines que sobem e descem e um asteroide capturado como contrapeso.

### Desempenho e áudio

O jogo ajusta a qualidade sozinho: mede o tempo de cada quadro e varia a resolução (55% a 100%) e o nível de efeitos (Baixa, Média, Alta) para manter a fluidez. Em GPUs integradas ele começa em Média a 75%. Na pausa dá para fixar um nível; o botão mostra o nível, a resolução e os quadros por segundo. Com um painel aberto, o jogo desenha menos quadros para poupar a máquina.

O áudio é todo sintetizado na hora (Web Audio, sem arquivos):

- **Trilha adaptativa**: muda de clima no espaço, na dobra, em perigo, no voo atmosférico, em solo, na estação e no elevador.
- **Efeitos**: rugido da reentrada, zumbido do motor de dobra, túnel do salto, cabo do elevador, catapulta, compressor e reverberação na mixagem.
- **Computador de bordo**: uma voz (síntese de fala do navegador, em português) anuncia reentrada, dobra, salto, anticolisão, pouso, casco crítico e combustível baixo.

Música e voz podem ser desligadas na pausa.

### Civilizações

Alguns planetas habitáveis têm civilizações (mais comuns perto de casa; o segundo planeta do sistema inicial, Colibri II, é a mais avançada):

- **Colônia**: luzes de cidades no lado noturno.
- **Elevador espacial**: um terminal orbital a 160 km de altitude, ligado por um cabo à base na superfície. Atraque no terminal (`F`) para descer pelo cabo (sem combustível e sem o calor da reentrada), abastecer barato ou usar o mercado e a oficina. Na base, `F` perto da cabine sobe de volta à órbita.
- **Elevador e catapulta eletromagnética**: a base também tem um trilho de 20 km que lança a nave a 3 km/s e a 9 km de altitude, já rumo ao espaço. O impulso deixa o próximo salto entre estrelas pela metade do deutério.

Em solo, `W` `A` `S` `D` andam, `Shift` corre, `Espaço` pula (segure no ar para o Propulsor EVA Jetpack), `E` segurado coleta amostras, `F` perto da nave embarca, `C` alterna terceira pessoa e capacete.

## O que tem no universo

- **Setores infinitos e determinísticos.** Cada partida tem uma semente; o mesmo setor sempre gera o mesmo sistema.
- **10 tipos de estrela**: anãs vermelhas, laranjas e amarelas, gigantes azuis e vermelhas, anãs brancas, pulsares com feixes giratórios e buracos negros com disco de acreção.
- **9 classes de planeta** em esferas 3D de alta definição com normal-mapping procedural, brilho especular solar em oceanos e geleiras, espalhamento atmosférico Rayleigh/Mie, crepúsculo no terminador, bioluminescência/lava noturna, luas 3D em órbita e anéis com sombra projetada pelo planeta.
- **Cometas periódicos** com coma brilhante e caudas dupla (iônica e de poeira) sempre orientadas contra o vento estelar.
- **Descrições científicas** geradas para cada mundo: raio, gravidade, temperatura, atmosfera, pressão e formas de vida.
- **Megaestações da Guilda caminháveis em 3D**:
  - **Grande Hangar Espacial** com 4 docas, escudo magnético de contenção atmosférica e **naves de NPC pousando e decolando ao vivo** (com pilotos visitantes no convés).
  - **4 Corredores pressurizados** com janelas para o espaço ligando o **Átrio Central**, a **Ala Leste** (Mercado de Minérios e Oficina com 9 sistemas de 5 níveis, incluindo Escudo Defletor e Traje EVA), a **Ala Oeste** (Cantina Panorâmica e Quadro de Contratos) e o **Biodomo Hidropônico Norte**.
  - **3 Pavimentos completos** conectados por escadarias largas e **Turbo-Elevador**: Térreo, 2º Andar (Anel de Comando, Alojamentos e Passarela/Torre de Controle sobre o Hangar) e 3º Andar (Observatório Estelar e Planetário Holográfico 3D do sistema), acompanhados por planta arquitetônica ao vivo no radar.
- **Sistema de Missões & Carreira na Guilda**: 6 categorias de contratos procedurais (Expedição Planetária com sonda 3D em solo, Patrulha & Caça a líderes corsários, Carga Urgente, Remessa Mineral, Resgate de Caixa-Preta e Cartografia Estelar) que elevam sua patente na Guilda e concedem descontos e bônus científicos.
- **Asteroides mineráveis** com 5 minérios. Os mais valiosos (platina, Cristal do Vazio) ficam longe de casa.
- **Perigos**: calor perto de estrelas, gravidade, colisões, drones sentinela que guardam ninhos e monólitos, e buracos negros que lançam a nave para longe.
- **Atalhos e recursos**: buracos de minhoca, coleta de combustível na coroa estelar e em nebulosas, destroços com carga e registros da história.
- **Voo, pouso, Jetpack EVA e mundos planetários vivos**: qualquer planeta já catalogado, menos os gigantes gasosos, aceita pouso. O terreno 3D conta com normais suaves, microdetalhe procedural com bump-map e sombras reais, oceanos de ondas com reflexo Fresnel, rios de lava e mares ácidos animados por shader, luas/planetas-irmãos em fase crescente no céu, auroras polares, gêiseres ativos, arraias celestes voadoras, rebanhos terrestres, sondas de missão e ruínas antigas, além de scanner topográfico no radar.
- **Diário de bordo** com tudo o que você catalogou e uma **carta estelar** dos setores visitados.

## Salvamento

O jogo salva sozinho no `localStorage` do navegador a cada atracação e a cada 40 segundos de voo. Também dá para salvar pelo menu de pausa. Em janelas anônimas o salvamento pode não persistir.

## Estrutura

```
index.html        marcação: HUD, painéis e tela de título
css/style.css     identidade visual (painel de instrumentos âmbar)
js/utils.js       matemática, RNG com semente, ruído 3D, cores
js/data.js        catálogos: estrelas, planetas, minérios, melhorias, nomes e textos
js/audio.js       efeitos e trilha ambiente sintetizados (Web Audio)
js/world.js       geração procedural dos setores, luas, cometas e descrições científicas
js/missions.js    contratos procedurais da Guilda, reputação e alvos de missão
js/textures.js    texturas procedurais HD com relevo/alfa geradas sem travar quadros
js/render3d.js    cena Three.js: shaders avançados, corpos celestes, nave, escudo e megaestação
js/surface.js     planetas 3D: terreno microdetalhado, oceanos shader, auroras, fauna, sondas e jetpack
js/deck.js        megaestação 3D: grande hangar com naves NPC pousando, corredores e 3 andares
js/game.js        estado, física, mineração, scanner e drones
js/ui.js          HUD, radar, posto, diário, carta estelar e diálogos
js/main.js        entrada (teclado, mouse e toque), título e laço principal
js/post.js        pipeline HDR: atmosfera física, bloom, brilho do sol na lente e tonemapping
js/skybox.js      céu profundo: Via Láctea, poeira e nebulosas num cubemap por sistema
js/globe.js       planetas em escala real, nuvens, anéis e relevo a partir do mapa
js/flight.js      voo 6DOF, reentrada, assistente, nave Andorinha Mk II e HUD de voo
js/space3d.js     espaço 3D em escala real, motor de dobra, salto entre estrelas
js/nav.js         computador de navegação e piloto automático
js/remote.js      celular como controle (QR code e ponte WebSocket)
js/quality.js     qualidade automática: resolução dinâmica e níveis de efeitos
js/music.js       trilha adaptativa, mixagem, efeitos contínuos e voz de bordo
server.mjs        servidor local + ponte do celular (sem dependências)
controller.html   página de controle que abre no celular
build.mjs         gera dist/deriva-estelar.html com tudo embutido
```

## Versão em arquivo único

```sh
node build.mjs
```

Gera `dist/deriva-estelar.html`, com CSS e JS embutidos e sem `<!doctype>`/`<html>`/`<head>`/`<body>`, pronto para publicar em hosts que já fornecem o esqueleto da página. Para jogar localmente, use o `index.html`.
