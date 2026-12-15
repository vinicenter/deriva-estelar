# Deriva Estelar no Cloudflare Workers

Tudo o que é servidor do jogo roda aqui. A TV só desenha.

| Parte | Onde |
| --- | --- |
| Arquivos do jogo (`index.html`, `controller.html`, `css/`, `js/`, `dist/`) | Static Assets servidos da raiz do repositório; `.assetsignore` deixa de fora código de servidor e documentos |
| Pareamento do celular (`/ws`) | Durable Object `Room`, um por código de 4 letras, com WebSockets em hibernação |
| Universo vivo (`POST /api/universe/visit`, `/trade`, `/event`) | Durable Object `Universe`, um por região (semente + setor): facções, mercado, humor, rancor, amizade e boatos; alarme a cada minuto enquanto há jogador |
| Jogador (`GET/PUT /api/player/save`, `/api/player/rep`) | Durable Object `Player`, um por jogador: save, reputação, memória dos personagens e limite de conversas por hora. Cabeçalhos `x-player-id` e `x-player-key` |
| Fala dos personagens (`POST /api/talk`) | `src/mind.js`, chamando o Workers AI com a memória do jogador e o estado do personagem no universo |
| `/c` e `/controle` | atalhos para o controle do celular |

O protocolo do pareamento é o mesmo do `server.mjs`: o jogo e o controle não mudaram.

## Publicar

O push no git publica em https://deriva-estelar.labv.app/. A configuração do Worker fica na raiz do repositório (`wrangler.jsonc`), e o código fica em `worker/src`.

## Rodar no PC (sem conta Cloudflare)

```
cd worker
npm install
npm run dev
```

Abre em `http://127.0.0.1:8787`. Nesse modo o Workers AI fica desligado e `/api/talk` responde "mente indisponível", porque o Workers AI só roda na nuvem.

## Fala dos personagens

`POST /api/talk` com JSON:

```json
{ "persona": "Ilva, salineira de Tarsa, desconfiada da Guilda", "history": [{ "from": "player", "text": "..." }], "line": "Você viu o menino?" }
```

Resposta: `{ "text": "..." }`. O modelo fica em `MIND_MODEL` no `wrangler.jsonc`.

## Próximos passos

- Diretor da história: lê o estado das regiões e puxa acontecimentos.
- Reputação por facção aparecendo no jogo (hoje só a Guilda aparece).
