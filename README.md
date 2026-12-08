# Deriva Estelar

Jogo de exploração espacial em 3D para navegador, em português. Você pilota a **Andorinha**, a última nave de reconhecimento da Expedição Colibri, uma frota que está há trezentos anos à deriva. Um sinal antigo, o **Farol**, pulsa do fundo da galáxia. Para encontrá-lo, é preciso decifrar cinco monólitos espalhados por um universo gerado proceduralmente.

Não tem etapa de build obrigatória: é HTML, CSS e JavaScript puros. Os gráficos 3D usam [Three.js](https://threejs.org) r128, carregado do CDN cdnjs, e o som é sintetizado com Web Audio. A nave voa num plano, como num jogo de estratégia espacial, enquanto planetas, estrelas e estações são objetos 3D de verdade.

## Como jogar

Abra `index.html` no navegador (Chrome, Edge, Firefox ou Safari) com WebGL ativo. Funciona direto pelo `file://`, mas precisa de internet para baixar o Three.js e as fontes.

Se preferir um servidor local:

```sh
python3 -m http.server 8000
# depois abra http://localhost:8000
```

### Controles

| Teclado | Ação |
| --- | --- |
| `W` `A` `D` ou setas | Acelerar e girar |
| `S` | Retrofoguetes (frear) |
| `Shift` | Turbo (gasta mais deutério) |
| `Espaço` | Laser de mineração (também fere drones) |
| `E` segurado | Escanear planeta, estrela ou anomalia |
| `F` | Atracar no posto ou pousar em planeta catalogado |
| `R` | Chamar reboque quando o combustível acaba |
| `M` / `K` / `J` | Carta estelar / Missões da Guilda / Diário de bordo |
| `T` | Alternar bússola entre Sinal do Farol e missões ativas |
| `C` ou botão Vista | Alternar câmera orbital (norte para cima) e de perseguição |
| Roda do mouse, `+` `−` | Zoom |
| `Esc` / `N` | Pausa / Som |

No voo dentro do planeta, `W` `A` `D` pilotam, `S` freia, `Shift` é o turbo, `Espaço` sobe, `Q` desce e `F` pousa no ponto em que você estiver (abaixo de 60 m, devagar e em terreno seco e plano). Subir acima de 380 m leva a nave de volta ao espaço.

Em solo, `W` `A` `S` `D` andam, `Shift` corre, `Espaço` pula (segure no ar em planetas para acionar o **Propulsor EVA Jetpack**), `E` segurado coleta amostras ou resgata sondas da Guilda, `F` perto da nave embarca ou interage com terminais, elevadores e NPCs na estação, `C` alterna entre terceira pessoa e visão pelo capacete, e arrastar o mouse gira a vista.

Em celulares e tablets aparecem controles por toque: arraste no lado esquerdo para apontar e acelerar, e use os botões Scan, Laser, Freio, Turbo e Ação. Na câmera de perseguição, arrastar para cima significa "para a frente".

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
build.mjs         gera dist/deriva-estelar.html com tudo embutido
```

## Versão em arquivo único

```sh
node build.mjs
```

Gera `dist/deriva-estelar.html`, com CSS e JS embutidos e sem `<!doctype>`/`<html>`/`<head>`/`<body>`, pronto para publicar em hosts que já fornecem o esqueleto da página. Para jogar localmente, use o `index.html`.
