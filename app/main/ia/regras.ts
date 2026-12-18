// As regras da conta na IA: entender uma regra escrita à mão livre e o Revisor, que confere um corte
// contra cada regra e devolve um veredito por regra. O Revisor só diz o que viu; quem decide é a pessoa.
import { z } from 'zod';
import type { MapaDoQuadro, PontoEnfase } from '../../../shared/tipos';
import { NOME_DA_AREA, type RegraAtiva } from '../banco/regras';
import { pedir, type BlocoDeConteudo, type ClienteIa, type RespostaIa } from './pedir';

const texto = (t: string): BlocoDeConteudo => ({ type: 'text', text: t });

/** O que o app consegue mostrar ao Revisor. As duas IAs (entender e conferir) partem da mesma lista. */
const O_QUE_O_REVISOR_VE = `- Quadros do corte já renderizado (seis momentos ao longo do vídeo, do começo ao fim), quando há prévia ou corte final em dia.
- O mapa do quadro: em que faixa vertical do vídeo de 1080 × 1920 ficam a câmera do streamer, o gancho, a legenda e o emoji, em pixels.
- A edição: enquadramento, duração, número de trechos, texto do gancho, por quanto tempo e onde ele aparece, tipo de legenda, zooms e emojis, se há dublagem.
- A legenda queimada no vídeo, com os tempos.
- O post: a legenda como vai sair (com o crédito) e as hashtags.
- De quem é o vídeo e em que idioma é a fala.
Ele não ouve o áudio (música, volume, tom de voz) e não vê o que acontece entre um quadro e outro.`;

// ---------- Entender uma regra ----------

const esquemaRegraEntendida = z.object({
  texto: z.string(),
  area: z.enum(['tela', 'gancho', 'legenda', 'post', 'corte', 'geral']),
  rigor: z.enum(['trava', 'aviso']),
  como: z.string(),
  duvida: z.string(),
});
export type RegraDaIa = z.infer<typeof esquemaRegraEntendida>;

export function entenderRegra(cliente: ClienteIa, modelo: string, c: { conta: string; rascunho: string; existentes: RegraAtiva[] }): Promise<RespostaIa<RegraDaIa>> {
  const existentes = c.existentes.length ? `\n\nRegras que a conta já tem (para não repetir nem contradizer):\n${c.existentes.map((r) => `- ${r.texto}`).join('\n')}` : '';
  return pedir(cliente, {
    modelo,
    esquema: esquemaRegraEntendida,
    sistema: `Você ajuda uma pessoa que publica cortes verticais de gameplay e lives no TikTok a escrever as regras da conta dela. As regras são lidas por duas IAs: a que sugere ganchos, legendas e cortes (ela segue as regras) e o Revisor, que confere cada corte pronto contra cada regra antes de publicar. A pessoa escreve do jeito que fala; sua tarefa é devolver a regra pronta para as duas IAs lerem sem ambiguidade, mantendo o que ela quis dizer.

O que o Revisor consegue ver de um corte:
${O_QUE_O_REVISOR_VE}

Devolva:
- "texto": a regra numa frase, em português do Brasil, no imperativo e com as palavras dela sempre que estiverem claras. Diga o que conta e o que não conta quando isso evita dúvida (por exemplo, "texto" numa regra de tela quer dizer gancho, legenda e emoji). Não acrescente exigências que ela não pediu e não junte duas regras numa.
- "area": do que a regra fala. "tela" (o que aparece no vídeo e onde), "gancho" (o texto do gancho), "legenda" (a legenda queimada no vídeo), "post" (a legenda do post e as hashtags), "corte" (qual momento escolher, duração, onde começa e termina), "geral" (vale para tudo ou não cabe nas outras).
- "rigor": "trava" quando a regra é absoluta (nunca, sempre, proibido, não pode) e quebrá-la deve segurar a publicação; "aviso" quando é uma preferência (evitar, de preferência, tentar).
- "como": uma frase, em linguagem simples, dizendo como o Revisor vai conferir ("Olha os quadros da prévia e o mapa do quadro para ver se algum texto cai na faixa da câmera"). Se a regra depende de algo que o Revisor não vê, diga isso aqui com franqueza ("O Revisor não ouve o áudio: esta regra orienta a IA, mas não dá para conferir sozinho").
- "duvida": se a regra pode ser lida de dois jeitos que mudariam o veredito, a pergunta que você faria à pessoa, curta. Senão, vazio.`,
    conteudo: [texto(`${c.conta ? `Sobre a conta: ${c.conta}\n\n` : ''}A regra, como a pessoa escreveu:\n<regra>\n${c.rascunho.trim()}\n</regra>${existentes}`)],
  });
}

// ---------- O Revisor ----------

/** O corte como o Revisor o recebe. */
export interface CorteParaConferir {
  conta: string;
  criador: string | null;
  credito: string;
  idiomaDaFala: string;
  tituloDaFonte: string;
  duracao: number;
  trechos: number;
  /** O enquadramento que saiu no render (ou o escolhido, sem render). */
  enquadramento: string;
  temCamera: boolean;
  gancho: string;
  ganchoSegundos: number;
  ganchoPosicao: 'padrao' | 'jogo';
  /** "nenhuma", "transcrever"... */
  legendaModo: string;
  /** A legenda queimada, em SRT com os tempos do corte (vazio = sem legenda ou ainda não transcrita). */
  legendaSrt: string;
  enfase: PontoEnfase[];
  dublagem: boolean;
  /** A legenda do post como vai sair, já com o crédito. */
  postLegenda: string;
  hashtags: string;
  mapa: MapaDoQuadro | null;
  /** A folha de quadros do corte renderizado, ou null quando não há render em dia. */
  quadros: { jpegBase64: string; tempos: number[]; colunas: number; de: 'previa' | 'final' } | null;
}

const esquemaConferencia = z.object({
  vereditos: z.array(
    z.object({
      regra: z.number(),
      situacao: z.enum(['cumpre', 'quebra', 'nao-avaliada']),
      porque: z.string(),
      comoCorrigir: z.string(),
      correcao: z.object({ campo: z.enum(['nenhum', 'gancho', 'ganchoPosicao', 'legendaDoPost', 'hashtags']), valor: z.string() }),
    }),
  ),
  resumo: z.string(),
});
export type ConferenciaDaIa = z.infer<typeof esquemaConferencia>;

const ENQUADRAMENTOS: Record<string, string> = {
  split: 'Webcam + jogo (a câmera do streamer em cima, o jogo embaixo)',
  blur: 'Fundo desfocado (o vídeo inteiro no meio)',
  crop: 'Só o jogo (tela cheia, sem câmera separada)',
  fit: 'Barras (o vídeo inteiro com barras pretas)',
  auto: 'Automático',
};

const faixa = (nome: string, f: { topo: number; base: number } | null, nota = ''): string | null => (f ? `- ${nome}: de ${f.topo} a ${f.base} px${nota}` : null);

/** O mapa em frases, com as sobreposições já calculadas: conta de pixels é serviço do programa, não da IA. */
export function descreverMapa(mapa: MapaDoQuadro | null): string {
  if (!mapa) return 'Mapa do quadro: não disponível (o corte ainda não foi renderizado depois da última mudança, ou a prévia é antiga).';
  const linhas = [
    faixa('Câmera do streamer', mapa.camera),
    faixa('Gancho', mapa.gancho, ' (altura estimada pelo número de linhas)'),
    faixa('Legenda', mapa.legenda, ' (até duas linhas)'),
    faixa('Emoji dos zooms', mapa.emoji),
  ].filter(Boolean);
  const sobre: string[] = [];
  if (mapa.camera) {
    for (const [nome, f] of [['O gancho', mapa.gancho], ['A legenda', mapa.legenda], ['O emoji', mapa.emoji]] as const) {
      if (!f) continue;
      const px = Math.min(f.base, mapa.camera.base) - Math.max(f.topo, mapa.camera.topo);
      sobre.push(px > 0 ? `${nome} entra ${px} px na faixa da câmera.` : `${nome} fica fora da faixa da câmera.`);
    }
  } else sobre.push('Este enquadramento não tem câmera separada.');
  return `Mapa do quadro (1080 × 1920, pixels contados do topo; calculado pelo renderizador):\n${linhas.join('\n') || '- nada além do vídeo'}\n${sobre.join(' ')}`;
}

function descreverCorte(c: CorteParaConferir): string {
  const enfase = c.enfase.length ? c.enfase.map((p) => `${p.t.toFixed(1)} s${p.emoji ? ` ${p.emoji}` : ''}`).join(', ') : 'nenhum';
  const linhas = [
    c.conta ? `Sobre a conta: ${c.conta}` : null,
    `Fonte: vídeo de ${c.criador ?? 'criador não informado'}${c.credito ? ` (crédito ${c.credito})` : ''}. Título: ${c.tituloDaFonte}. Fala em ${c.idiomaDaFala}.`,
    `Duração do corte: ${c.duracao.toFixed(1)} s, em ${c.trechos} ${c.trechos === 1 ? 'trecho' : 'trechos'}.`,
    `Enquadramento: ${ENQUADRAMENTOS[c.enquadramento] ?? c.enquadramento}. ${c.temCamera ? 'Tem a câmera do streamer.' : 'Não tem câmera do streamer separada.'}`,
    c.gancho
      ? `Gancho na tela: "${c.gancho.toUpperCase()}" (${c.gancho.trim().split(/\s+/).length} palavras), ${c.ganchoSegundos ? `nos primeiros ${c.ganchoSegundos} s` : 'o corte inteiro'}${c.temCamera ? `, posição "${c.ganchoPosicao === 'jogo' ? 'Abaixo da câmera' : 'Padrão (sobre a emenda entre a câmera e o jogo)'}"` : ''}.`
      : 'Gancho na tela: nenhum.',
    `Legenda queimada no vídeo: ${c.legendaModo === 'nenhuma' ? 'nenhuma' : c.legendaSrt.trim() ? 'sim (texto abaixo)' : 'pedida, mas ainda sem texto (sai na próxima prévia)'}.`,
    `Zooms com emoji: ${enfase}.`,
    `Dublagem em português: ${c.dublagem ? 'sim' : 'não'}.`,
  ];
  const legenda = c.legendaSrt.trim() ? `\n\nLegenda queimada (SRT, tempos do corte):\n<legenda>\n${c.legendaSrt.trim().slice(0, 12_000)}\n</legenda>` : '';
  const post = `\n\nLegenda do post, como vai sair:\n<post>\n${c.postLegenda.trim() || '(vazia)'}\n</post>\nHashtags: ${c.hashtags.trim() || '(nenhuma)'}`;
  return `${linhas.filter(Boolean).join('\n')}\n\n${descreverMapa(c.mapa)}${legenda}${post}`;
}

export function conferirCorte(cliente: ClienteIa, modelo: string, regras: RegraAtiva[], c: CorteParaConferir): Promise<RespostaIa<ConferenciaDaIa>> {
  const lista = regras
    .map((r) => `<regra id="${r.id}" assunto="${NOME_DA_AREA[r.area]}" rigor="${r.rigor === 'trava' ? 'trava a publicação' : 'aviso'}">${r.texto}</regra>`)
    .join('\n');
  const quadros = c.quadros
    ? `A imagem é uma folha com ${c.quadros.tempos.length} quadros ${c.quadros.de === 'previa' ? 'da prévia' : 'do corte final'}, em ${c.quadros.colunas} colunas, lidos da esquerda para a direita e de cima para baixo, nos tempos ${c.quadros.tempos.map((t) => `${t} s`).join(', ')}. Cada quadro é o vídeo inteiro (9:16), como vai ao ar.`
    : 'Não há quadros: o corte ainda não tem prévia nem render em dia. Regras que dependem de ver a tela ficam "nao-avaliada", a não ser que o mapa do quadro e os dados da edição bastem para decidir.';
  const conteudo: BlocoDeConteudo[] = [
    ...(c.quadros ? [{ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: c.quadros.jpegBase64 } }] : []),
    texto(`${quadros}\n\nRegras da conta:\n${lista}\n\nO corte:\n${descreverCorte(c)}`),
  ];
  return pedir(cliente, {
    modelo,
    esquema: esquemaConferencia,
    sistema: `Você é o Revisor do Gume, um app de uma pessoa que publica cortes verticais (1080 × 1920) de gameplay e lives no TikTok para o público brasileiro. Ela escreveu as regras da conta. Antes de um corte ir para a fila, você confere o corte contra cada regra e devolve um veredito por regra. Ela lê os vereditos no editor; uma regra de trava quebrada segura a publicação. Por isso o erro custa nos dois sentidos: deixar passar o que a regra proíbe, ou segurar um corte que está certo.

O que você recebe: as regras, os dados da edição, o mapa do quadro (as faixas verticais que o renderizador calculou, já com as sobreposições com a câmera), a legenda queimada, o post e, quando existe render em dia, uma folha de quadros do vídeo. Você não ouve o áudio e não vê o que acontece entre um quadro e outro.

Como decidir cada veredito:
- "cumpre": o que você recebeu mostra que a regra foi seguida. Também é "cumpre" quando a regra não se aplica a este corte (uma regra sobre a câmera num corte sem câmera): diga em "porque" que não se aplica.
- "quebra": você consegue apontar onde. Cite o quadro, o texto ou o número.
- "nao-avaliada": o que você recebeu não basta para decidir (a regra fala do áudio; fala da tela e não há quadros nem mapa que resolvam). Diga o que faltou. Prefira isto a um palpite.
- Leia a regra pelo que a pessoa quis dizer. Numa regra sobre a tela, "texto" inclui o gancho, a legenda queimada e o emoji; a interface do TikTok não conta, porque não faz parte do vídeo.
- Para regras de posição, o mapa do quadro e os quadros se completam: o mapa dá os números, os quadros mostram o resultado. Se discordarem, vale o que se vê nos quadros, e diga isso.
- Julgue cada regra por si. Um corte ruim por outro motivo não quebra uma regra que ele cumpre.

Em cada veredito:
- "regra": o id da regra.
- "porque": uma ou duas frases concretas, para alguém que está olhando o corte ("O gancho ocupa de 527 a 687 px e a câmera vai até 607 px: a linha de cima do gancho fica sobre a câmera").
- "comoCorrigir": só quando quebra. Uma frase dizendo o que mudar no editor. O editor tem: texto do gancho; por quantos segundos o gancho aparece; posição do gancho no enquadramento Webcam + jogo ("Padrão", sobre a emenda, ou "Abaixo da câmera"); enquadramento (Webcam + jogo, Fundo desfocado, Só o jogo, Barras); legenda (sem legenda, palavra a palavra, texto revisado); zooms com emoji (automáticos, escolhidos ou desligados); os trechos (onde começa e termina); legenda do post e hashtags. Vazio nos outros casos.
- "correcao": quando a correção é trocar um destes campos por um valor que você sabe escrever, preencha, e a pessoa aplica com um clique. "gancho": o novo texto do gancho. "ganchoPosicao": "jogo" (abaixo da câmera) ou "padrao". "legendaDoPost": a legenda do post inteira, reescrita, sem o crédito e sem hashtags (o app põe o crédito). "hashtags": a lista inteira, separada por espaço. Mude só o necessário para cumprir a regra, sem quebrar outra regra da lista. Quando não for o caso, campo "nenhum" e valor vazio.

Devolva exatamente um veredito para cada regra recebida. Em "resumo", uma frase para o topo do painel ("Tudo certo nas 4 regras", "1 regra quebrada: o gancho cobre a câmera").`,
    conteudo,
  });
}
