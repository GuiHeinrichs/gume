// O que o app pede à IA no editor de corte. Cada função monta um pedido (instruções + contexto) e
// devolve a resposta já no formato da interface. Os critérios vêm do que a mesa de cortes aprendeu
// na prática; a IA sugere e a pessoa decide.
import { z } from 'zod';
import type { RetanguloCamera } from '../../../shared/tipos';
import { comRegras, pedir, type BlocoDeConteudo, type ClienteIa, type RespostaIa } from './pedir';

/** O que se sabe do corte na hora de pedir uma sugestão. */
export interface ContextoDoCorte {
  /** Sobre o que é a conta, nas palavras da pessoa (vazio = não informado). */
  conta: string;
  criador: string | null;
  proprio: boolean;
  credito: string;
  idiomaDaFala: string;
  tituloDaFonte: string;
  duracao: number;
  gancho: string;
  /** Fala dos trechos em SRT com os tempos do corte; vazio quando não há transcrição. */
  fala: string;
  /** O que o desempenho da conta já mostrou, em poucas linhas (vazio = ainda sem dados). */
  aprendizado: string;
  /** Hashtags vistas nos virais recentes do radar. */
  hashtagsDoRadar: string[];
  /** As regras da conta que falam desta tarefa, já em texto (textoDasRegras). */
  regras?: string;
}

const PAPEL = `Você ajuda uma pessoa que publica cortes verticais de gameplay e lives no TikTok para o público brasileiro. Ela escolhe os trechos, você sugere texto; nada do que você escreve é publicado sem ela ver. Escreva em português do Brasil, do jeito que se fala nesse meio, sem formalidade e sem clichê de anúncio.`;

function descreverCorte(c: ContextoDoCorte): string {
  const linhas = [
    c.conta ? `Sobre a conta: ${c.conta}` : null,
    c.proprio ? 'Fonte: gameplay da própria pessoa.' : `Fonte: vídeo de ${c.criador ?? 'criador não informado'}${c.credito ? ` (crédito ${c.credito})` : ''}.`,
    `Título do vídeo original: ${c.tituloDaFonte}`,
    `Idioma da fala: ${c.idiomaDaFala}`,
    `Duração do corte: ${Math.round(c.duracao)} segundos`,
    c.gancho ? `Gancho que já está na tela: ${c.gancho}` : null,
    c.aprendizado ? `O que o desempenho desta conta já mostrou:\n${c.aprendizado}` : null,
  ];
  const fala = c.fala.trim()
    ? `O que é dito no corte (legenda automática, pode ter erro de nome próprio e gíria; os tempos são do corte):\n<fala>\n${c.fala.trim()}\n</fala>`
    : 'Não há transcrição da fala deste corte. Baseie-se só no que está acima e diga, no campo de justificativa, que a sugestão foi feita sem ouvir o corte.';
  return `${linhas.filter(Boolean).join('\n')}\n\n${fala}`;
}

const texto = (t: string): BlocoDeConteudo => ({ type: 'text', text: t });

// ---------- Gancho ----------

const esquemaGanchos = z.object({
  ganchos: z.array(z.object({ texto: z.string(), porque: z.string() })),
});
export type GanchosDaIa = z.infer<typeof esquemaGanchos>;

export function sugerirGanchos(cliente: ClienteIa, modelo: string, c: ContextoDoCorte): Promise<RespostaIa<GanchosDaIa>> {
  return pedir(cliente, {
    modelo,
    esquema: esquemaGanchos,
    sistema: comRegras(`${PAPEL}

Nesta tarefa você sugere o gancho: a frase curta que fica escrita no topo do vídeo e decide se a pessoa para de rolar o feed nos dois primeiros segundos.

O que faz um gancho funcionar aqui:
- Até 7 palavras. Ele sai em maiúsculas e precisa caber em duas linhas no celular.
- Desperta curiosidade ou emoção sobre o que acontece neste corte, sem entregar o desfecho.
- É verdadeiro: descreve algo que está no corte. Promessa que o vídeo não cumpre derruba a retenção e a confiança na conta.
- Sem emoji (o renderizador desenha emoji em preto e branco) e sem hashtag.
- Não repete a fala do corte palavra por palavra; apresenta a situação.

Devolva 3 ganchos diferentes entre si (por exemplo: um pela situação, um pela reação, um pela consequência). Em "porque", uma frase curta dizendo em que momento do corte o gancho se apoia.`, c.regras),
    conteudo: [texto(descreverCorte(c))],
  });
}

// ---------- Legenda do post ----------

const esquemaPost = z.object({ legenda: z.string(), hashtags: z.array(z.string()) });
export type PostDaIa = z.infer<typeof esquemaPost>;

export function sugerirPost(cliente: ClienteIa, modelo: string, c: ContextoDoCorte): Promise<RespostaIa<PostDaIa>> {
  const radar = c.hashtagsDoRadar.length ? `\n\nHashtags que aparecem nos vídeos em alta do nicho agora: ${c.hashtagsDoRadar.join(' ')}` : '';
  return pedir(cliente, {
    modelo,
    esquema: esquemaPost,
    sistema: comRegras(`${PAPEL}

Nesta tarefa você escreve a legenda do post (o texto que fica embaixo do vídeo no TikTok) e escolhe as hashtags.

Legenda:
- Uma linha que complementa o gancho da tela, sem repeti-lo.
- Depois, uma pergunta curta que dê vontade de responder nos comentários.
- Pode usar um ou dois emojis. Não inclua hashtags nem o crédito ao criador: o app acrescenta o crédito sozinho.

Hashtags:
- De 3 a 5, cada uma começando com #, sem espaço.
- Misture uma ou duas amplas do nicho com as específicas do que acontece no corte.`, c.regras),
    conteudo: [texto(descreverCorte(c) + radar)],
  });
}

// ---------- Revisão e tradução da legenda ----------

const esquemaLegenda = z.object({ srt: z.string(), mudancas: z.array(z.string()) });
export type LegendaDaIa = z.infer<typeof esquemaLegenda>;

const LINHA_DE_TEMPO = /^\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}$/;
export const temposDoSrt = (srt: string): string[] =>
  srt
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => LINHA_DE_TEMPO.test(l));

/** A legenda revisada só vale se mantiver exatamente os mesmos blocos de tempo da original. */
export function mesmosTempos(original: string, revisado: string): boolean {
  const a = temposDoSrt(original);
  const b = temposDoSrt(revisado);
  return a.length > 0 && a.length === b.length && a.every((linha, i) => linha === b[i]);
}

export async function revisarLegenda(
  cliente: ClienteIa,
  modelo: string,
  c: ContextoDoCorte,
  srt: string,
  traduzir: boolean,
): Promise<RespostaIa<LegendaDaIa>> {
  const tarefa = traduzir
    ? `A fala está em ${c.idiomaDaFala}. Traduza a legenda para o português do Brasil com naturalidade e gíria, do jeito que um brasileiro contaria a cena, não ao pé da letra. Palavras de reação que merecem destaque podem ficar em MAIÚSCULAS (elas saem em amarelo no vídeo); use isso em poucas palavras.`
    : `Corrija o que a transcrição automática errou: nomes próprios, gírias, palavras trocadas por outras de som parecido. Não reescreva o que foi dito nem melhore a gramática da fala. Se um bloco parece inventado (a transcrição costuma inventar frase quando há grito ou barulho), deixe o texto dele vazio.`;
  const resposta = await pedir(cliente, {
    modelo,
    esquema: esquemaLegenda,
    sistema: comRegras(`${PAPEL}

Nesta tarefa você revisa a legenda que vai queimada no vídeo, palavra por palavra. Ela está em formato SRT e os tempos já estão sincronizados com o corte.

${tarefa}

Regras do formato, porque o arquivo é lido por um programa:
- Devolva o SRT inteiro em "srt", com os mesmos blocos, na mesma ordem.
- Não altere nenhuma linha de numeração nem de tempo ("00:00:01,200 --> 00:00:02,900"). Só o texto de cada bloco muda.
- Não junte nem divida blocos.

Em "mudancas", liste em frases curtas o que você mudou e por quê (por exemplo: "formou aura → farmou aura: gíria"). Se não mudou nada, devolva a lista vazia.`, c.regras),
    conteudo: [texto(`${descreverCorte({ ...c, fala: '' }).split('\n\n')[0]}\n\nLegenda a revisar:\n<srt>\n${srt.trim()}\n</srt>`)],
  });
  if (resposta.tipo === 'ok' && !mesmosTempos(srt, resposta.dados.srt)) {
    return { tipo: 'falha', mensagem: 'A IA mexeu nos tempos da legenda; a sugestão foi descartada para não tirar a legenda de sincronia.', uso: resposta.uso };
  }
  return resposta;
}

// ---------- Posição da webcam ----------

const esquemaCamera = z.object({
  encontrada: z.boolean(),
  x: z.number(),
  y: z.number(),
  largura: z.number(),
  altura: z.number(),
  observacao: z.string(),
});
export type CameraDaIa = z.infer<typeof esquemaCamera>;

/** Ajusta a resposta ao quadro: inteiros pares, dentro dos limites. null se não sobrar um retângulo útil. */
export function cameraNoQuadro(r: CameraDaIa, largura: number, altura: number): RetanguloCamera | null {
  if (!r.encontrada) return null;
  const par = (n: number): number => Math.round(n / 2) * 2;
  const x = Math.max(0, Math.min(par(r.x), largura - 2));
  const y = Math.max(0, Math.min(par(r.y), altura - 2));
  const w = Math.min(par(r.largura), largura - x);
  const h = Math.min(par(r.altura), altura - y);
  if (w < 80 || h < 60) return null;
  return { x, y, w, h };
}

export function acharCamera(
  cliente: ClienteIa,
  modelo: string,
  quadro: { jpegBase64: string; largura: number; altura: number },
): Promise<RespostaIa<CameraDaIa>> {
  return pedir(cliente, {
    modelo,
    esquema: esquemaCamera,
    sistema: `Você localiza a webcam do streamer num quadro de live de jogo. O resultado vira o recorte que um editor de vídeo usa para pôr a webcam em cima e o jogo embaixo, então precisa ser um retângulo em pixels.

A imagem tem ${quadro.largura} × ${quadro.altura} pixels. Sobre ela há uma grade amarela a cada 10% (cada coluna tem ${Math.round(quadro.largura / 10)} px e cada linha tem ${Math.round(quadro.altura / 10)} px): use a grade como régua.

Devolva o retângulo da webcam: x e y do canto superior esquerdo, largura e altura, em pixels desta imagem. Pegue a imagem da câmera inteira (a pessoa e o fundo dela), sem a moldura, sem o chat e sem alertas ao redor. Se houver mais de uma câmera, escolha a do streamer principal.

Se não houver webcam visível neste quadro, devolva "encontrada": false com os números em 0. Em "observacao", uma frase sobre o que você viu (por exemplo: "webcam no canto superior esquerdo, com o chat logo abaixo").`,
    conteudo: [
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: quadro.jpegBase64 } },
      texto('Onde está a webcam neste quadro?'),
    ],
  });
}
