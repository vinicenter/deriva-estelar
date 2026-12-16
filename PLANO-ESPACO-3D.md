# Espaço 3D, escala real e motor de dobra

Plano de arquitetura da conversão do espaço do Deriva Estelar de um plano 2D para 3D completo (6 graus de liberdade).

## Escala

| Coisa | Antes (unidades do mapa) | Agora (metros) |
| --- | --- | --- |
| Planeta rochoso | raio 50–95 | raio 60 km (`PR`, igual ao voo planetário) |
| Gigante gasoso | raio 150–230 | raio 156 km |
| Órbitas | 600–3200 | × 2·10⁸ m → 0,8 a 4 UA |
| Estrela | raio 80–300 | × 2.500 km → até ~750 mil km |
| Distância entre sistemas | 1 setor (7000) | ~4 anos-luz: só com salto de dobra |

Planetas, luas e estações ficam parados no referencial do sistema (as órbitas reais levariam meses).
O mapa 2D continua valendo: a posição da nave é projetada no plano da eclíptica (`ship.x`, `ship.y`) para o mapa, objetivos e missões.

## Movimento

- **Sublumínico**: o mesmo modelo de voo do planeta (`flight.js`), no vácuo: inércia, gravidade da estrela e do planeta mais próximo, assistente que estabiliza a rotação e anula a deriva lateral.
- **Motor de dobra (V)**: dentro do sistema. A velocidade máxima depende da distância até a massa mais próxima (`v ≈ 0,5 · d`): acelera longe dos corpos e freia sozinho ao chegar. Sai da dobra perto do alvo.
- **Salto entre sistemas (B)**: para o sistema escolhido no mapa (clique) ou o objetivo rastreado. Exige estar longe de massas; carrega 5 s e atravessa o túnel. Gasta deutério conforme a distância.
- **Buracos de minhoca**: atravessar leva a outro setor.

## Transições

- Espaço → planeta: abaixo de 45 km de altitude de um planeta rochoso, a cena passa para o voo planetário (`surface.js`) com o mesmo estado (posição, velocidade, orientação), numa dissolução curta. O planeta usa o mesmo shader dos dois lados.
- Planeta → espaço: acima de 50 km subindo, o estado volta para o espaço.
- Estação: atracar (F, perto e devagar) abre o convés 3D; ao sair, a nave fica a 1,5 km da doca.

## Renderização

- Uma cena com origem flutuante (a nave fica perto da origem).
- Corpos a mais de 2.000 km entram em "espaço escalado": desenhados mais perto e menores (mesmo tamanho aparente), em ordem do mais longe para o mais perto.
- O planeta mais próximo ganha atmosfera física (o mesmo pós-processamento do voo planetário).

## O que muda na jogabilidade

Funciona em 3D: voo, dobra, salto, scan, atraque, pouso, mineração com laser, coleta de minério, drones sentinela, monólitos, destroços, buracos de minhoca, calor e coleta de combustível perto da estrela, reboque.

Ainda não portado (fica para depois): tráfego civil e piratas, cometas, combustível de nebulosas, minimapa de radar.

## Teclas no espaço

`W/S` empuxo e freio · `A/D` rolagem · mouse ou setas para mirar · `Shift` pós-combustor · `Espaço` ou clique: laser · `V` motor de dobra · `B` salto · `T` próximo alvo · `Y` (segurar) alinhar com o alvo · `E` scan · `F` atracar · `X` assistente · `M` mapa (clique escolhe o destino do salto).

## Civilizações

Nível sorteado por planeta habitável (gerador separado, não muda o resto do universo):

| Nível | Infraestrutura |
| --- | --- |
| 1 | Colônia: luzes noturnas |
| 2 | Elevador espacial: terminal orbital a 160 km, cabo até a base, deutério barato |
| 3 | Elevador + catapulta eletromagnética: trilho de 20 km até 9 km de altitude, lança a 3 km/s com escudo térmico; próximo salto custa metade |

O pé do cabo fica num ponto fixo do lado do dia. Ao descer perto dele (60 km), a região de pouso vira a base: platô plano, cidade, cabine e catapulta.
