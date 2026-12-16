// Mente dos personagens: o jogo manda quem fala (persona), o histórico curto e a fala do jogador;
// o Worker monta o contexto e pede a resposta ao Workers AI. Tudo enxuto para caber na cota grátis.
import { json, playerStub, universeStub } from './index.js';
import { NPCS, npcContext } from './story.js';

const DEFAULT_MODEL = '@cf/meta/llama-3.1-8b-instruct';
const SYSTEM = `Você é um personagem do jogo Deriva Estelar, uma ficção científica sombria sobre uma frota à deriva há trezentos anos.
Regras: responda sempre em português do Brasil, em no máximo duas frases curtas, falando como o personagem.
Nunca saia do personagem, nunca diga que é uma IA, não use travessão e não invente fatos sobre o jogador.
Se não souber algo, o personagem desconversa ou mente conforme o jeito dele.
Personagem:
`;

const clip = (v, n) => String(v ?? '').slice(0, n);

function tidy(text) {
  return clip(text, 600).replace(/[\u2014\u2013]/g, ',').replace(/^\s*["']|["']\s*$/g, '').trim();
}

export async function talk(req, env, ctx) {
  let body;
  try { body = await req.json(); } catch { return json({ error: 'corpo inválido' }, 400); }
  let persona = clip(body.persona, 700);
  const line = clip(body.line, 300);
  if (!persona || !line) return json({ error: 'faltam persona ou fala' }, 400);
  const history = Array.isArray(body.history) ? body.history.slice(-6) : [];
  const who = clip(body.npc, 60);

  // memória do jogador com este personagem e o estado dele no universo
  const player = body.player ? await playerStub(env, body.player.id, body.player.key) : null;
  if (player && !(await player.allowTalk())) return json({ text: null, error: 'muitas conversas nesta hora' }, 429);
  // personagem da história: a ficha do servidor manda (o que sabe e o que esconde), não o texto do jogo
  if (player && NPCS[who]) persona = npcContext(who, await player.storyState()) || persona;
  if (player && who) {
    const mem = await player.memories(who, 6);
    if (mem.length) persona += `\nO que você lembra do piloto de conversas anteriores: ${mem.join(' ')}`;
  }
  const uni = who ? universeStub(env, body.region) : null;
  if (uni) {
    const st = await uni.npcState(who);
    if (st) persona += `\nHoje você está ${st.mood}. Você é da ${st.faction}.${st.grudge ? ` Você tem rancor de ${st.grudge}.` : ''}${st.friend ? ` ${st.friend} é seu amigo.` : ''}`;
    const rum = await uni.rumors(3);
    if (rum.length) persona += `\nO que corre na região: ${rum.join(' ')}`;
  }

  const messages = [
    { role: 'system', content: SYSTEM + persona },
    ...history.map(h => ({ role: h && h.from === 'player' ? 'user' : 'assistant', content: clip(h && h.text, 300) })),
    { role: 'user', content: line },
  ];
  if (!env.AI) return json({ text: null, error: 'mente indisponível: Workers AI não está ligado neste ambiente' }, 503);
  try {
    const r = await env.AI.run(env.MIND_MODEL || DEFAULT_MODEL, { messages, max_tokens: 140, temperature: 0.8 });
    const text = tidy(r && r.response);
    if (text && player && who) ctx.waitUntil(player.remember(who, `O piloto perguntou "${clip(line, 90)}" e você respondeu "${clip(text, 110)}".`));
    return json({ text });
  } catch (e) {
    return json({ text: null, error: 'mente indisponível' }, 503);
  }
}
