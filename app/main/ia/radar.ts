// A IA no Radar: ler um viral (por que funcionou) e transformar o que funcionou em pautas para cortes nossos.
// Os critérios são os que a mesa de cortes usava no raio-X feito à mão.
import { z } from 'zod';
import type { Pauta } from '../../../shared/tipos';
import { comRegras, pedir, type BlocoDeConteudo, type ClienteIa, type RespostaIa } from './pedir';

const esquemaLeitura = z.object({
  gancho: z.string(),
  formato: z.string(),
  estrutura: z.string(),
  edicao: z.string(),
  porque: z.string(),
  serveDeReferencia: z.boolean(),
  observacao: z.string(),
});
export type LeituraDaIa = z.infer<typeof esquemaLeitura>;

export interface ViralParaLer {
  titulo: string;
  canal: string;
  plataforma: string;
  metricas: string;
  transcricao: string;
  comentarios: string;
  /** JPEG em base64: os 3 primeiros segundos (2 quadros/s) e 12 quadros do vídeo todo. */
  gancho: string | null;
  visaoGeral: string | null;
}

export function lerViral(cliente: ClienteIa, modelo: string, conta: string, v: ViralParaLer): Promise<RespostaIa<LeituraDaIa>> {
  const conteudo: BlocoDeConteudo[] = [];
  if (v.gancho) {
    conteudo.push({ type: 'text', text: 'Os 3 primeiros segundos, 2 quadros por segundo, da esquerda para a direita:' });
    conteudo.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: v.gancho } });
  }
  if (v.visaoGeral) {
    conteudo.push({ type: 'text', text: 'O vídeo inteiro em 12 quadros, em ordem de leitura:' });
    conteudo.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: v.visaoGeral } });
  }
  conteudo.push({
    type: 'text',
    text: [
      conta ? `Sobre a nossa conta: ${conta}` : null,
      `Vídeo: ${v.titulo}`,
      `Canal: ${v.canal} (${v.plataforma})`,
      `Números: ${v.metricas}`,
      `Transcrição:\n${v.transcricao || '(sem fala ou sem legenda disponível)'}`,
      `Comentários mais curtidos:\n${v.comentarios || '(indisponíveis)'}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  });
  return pedir(cliente, {
    modelo,
    esquema: esquemaLeitura,
    sistema: `Você analisa vídeos curtos que viralizaram, para uma pessoa que publica cortes de gameplay e lives no TikTok para o público brasileiro. O vídeo é de outro perfil: serve de ideia (tema, gancho, formato) e pode até virar fonte de um corte nosso, recortado e transformado.

Olhe as imagens com atenção: o texto na tela e o enquadramento só aparecem nelas. Os comentários mostram o momento que o público achou marcante.

Responda em português do Brasil, curto e concreto (uma ou duas frases por campo):
- "gancho": o que prende nos dois primeiros segundos (texto na tela, pergunta, reação, ação no meio, promessa).
- "formato": reação de streamer, gameplay puro, comparação, "você sabia", teste, meme com som, POV...
- "estrutura": onde está o clímax, quanto tempo leva até ele e como termina.
- "edicao": layout (webcam em cima, tela cheia, fundo desfocado), legendas, zoom, som.
- "porque": por que viralizou (humor, choque, curiosidade, novidade do jogo, polêmica).
- "serveDeReferencia": false se o vídeo não serve para a conta, nem de modelo nem de fonte (não é do jogo, guia longo, estilo muito distante do público brasileiro).
- "observacao": o que dá para levar para um corte nosso, ou por que não serve.`,
    conteudo,
  });
}

const esquemaPautas = z.object({
  pautas: z.array(
    z.object({
      gancho: z.string(),
      formato: z.string(),
      layout: z.enum(['split', 'blur', 'crop', 'auto']),
      fonte: z.string(),
      duracao: z.number(),
      referencia: z.string(),
      porque: z.string(),
    }),
  ),
});
export type PautasDaIa = z.infer<typeof esquemaPautas>;

export interface ContextoDasPautas {
  conta: string;
  aprendizado: string;
  /** As regras da conta sobre a escolha do corte e o gancho, já em texto. */
  regras?: string;
  /** Os criadores cadastrados (e a gameplay própria), com o idioma da fala. */
  fontesPermitidas: string[];
  hashtags: string[];
  /** Cada viral estudado: endereço, números e a leitura (se houver). */
  referencias: { url: string; titulo: string; canal: string; numeros: string; leitura: string }[];
}

export function sugerirPautas(cliente: ClienteIa, modelo: string, c: ContextoDasPautas): Promise<RespostaIa<PautasDaIa>> {
  const texto = [
    c.conta ? `Sobre a conta: ${c.conta}` : null,
    `Criadores cadastrados (prefira estes; outro streamer em alta no jogo também serve):\n${c.fontesPermitidas.map((f) => `- ${f}`).join('\n')}`,
    c.aprendizado ? `O que o desempenho da conta já mostrou:\n${c.aprendizado}` : null,
    c.hashtags.length ? `Hashtags que mais aparecem nos virais agora: ${c.hashtags.join(' ')}` : null,
    `Virais estudados:\n\n${c.referencias
      .map((r) => `<viral url="${r.url}">\n${r.titulo} — ${r.canal}\n${r.numeros}\n${r.leitura || '(sem leitura detalhada)'}\n</viral>`)
      .join('\n\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return pedir(cliente, {
    modelo,
    esquema: esquemaPautas,
    sistema: comRegras(`Você transforma o que está viralizando em pautas de cortes para uma conta de cortes verticais no TikTok, para o público brasileiro. Os virais de outros perfis servem de ideia de tema, gancho e formato e também de fonte: a pauta pode sair da gameplay da própria pessoa, da live de um streamer (os cadastrados vêm no pedido) ou do próprio viral recortado. Em todo caso o corte é transformado: gancho e legenda nossos, outro trecho ou outra edição, nunca o viral repostado igual.

Devolva de 3 a 5 pautas, cada uma com:
- "gancho": o texto que fica escrito no topo do vídeo, em português do Brasil, até 7 palavras, sem emoji.
- "formato": o tipo de corte (reação de streamer, "crime pequeno que dá errado", comparação, você sabia...), em uma frase.
- "layout": "split" (webcam do streamer em cima, jogo embaixo), "blur" (vídeo inteiro com fundo desfocado), "crop" (só uma faixa do jogo) ou "auto".
- "fonte": que tipo de momento procurar e em qual fonte (por exemplo: "live do Cellbit, momento de fuga da polícia que dá errado" ou "o próprio viral, só a parte da queda").
- "duracao": duração-alvo em segundos.
- "referencia": o endereço exato do viral que inspirou (um dos que vieram no pedido), ou "" se for uma ideia geral.
- "porque": uma frase ligando a pauta ao que funcionou no viral e, se houver, ao que a conta já mostrou.

Prefira pautas que cabem no que a conta já viu render. Pautas diferentes entre si.`, c.regras),
    conteudo: [{ type: 'text', text: texto }],
  });
}

/** Confere o que a IA propôs: referência só se for um dos virais estudados, duração plausível, texto arrumado. */
export function validarPautas(d: PautasDaIa, referencias: string[]): Omit<Pauta, 'id' | 'criadaEm' | 'situacao'>[] {
  const conhecidas = new Set(referencias);
  return d.pautas
    .map((p) => ({
      gancho: p.gancho.trim().replace(/\s+/g, ' ').slice(0, 80),
      formato: p.formato.trim(),
      layout: p.layout,
      fonte: p.fonte.trim(),
      duracao: Math.round(Math.min(90, Math.max(10, Number(p.duracao) || 30))),
      referencia: conhecidas.has(p.referencia.trim()) ? p.referencia.trim() : null,
      porque: p.porque.trim(),
    }))
    .filter((p) => p.gancho && p.fonte)
    .slice(0, 6);
}
