// Desempenho: os números de cada post ao longo das coletas e o que eles ensinam sobre a conta.
// O aprendizado é conta simples (mediana por faixa), sempre com o tamanho da amostra junto: com poucos
// posts, é pista, não regra.
import type { ColetaDeDesempenho, Desempenho, DimensaoDeDesempenho, FaixaDeDesempenho, PostMedido } from '../../../shared/tipos';
import { lerAjuste } from './ajustes';
import type { Banco } from './banco';
import { enderecoDaPrevia } from './cortes';

/** Abaixo disso não dá para dizer nada sobre a conta. */
export const MINIMO_PARA_APRENDER = 6;
/** Abaixo disso, o que se aprende vai com o aviso de amostra pequena. */
export const AMOSTRA_CONFORTAVEL = 30;
/** Uma faixa só vira lição com pelo menos estes posts. */
const MINIMO_POR_FAIXA = 3;
/** Quantas vezes a mediana da conta uma faixa precisa render (ou deixar de render) para virar lição. */
const FOLGA = 1.5;

const nf = new Intl.NumberFormat('pt-BR');
export const numero = (n: number): string => nf.format(Math.round(n));

export function mediana(valores: number[]): number {
  if (!valores.length) return 0;
  const v = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(v.length / 2);
  return v.length % 2 ? (v[meio] ?? 0) : ((v[meio - 1] ?? 0) + (v[meio] ?? 0)) / 2;
}

const FORMATOS: Record<string, string> = { split: 'Webcam + jogo', blur: 'Fundo desfocado', crop: 'Só o jogo', fit: 'Barras', full: 'Tela cheia' };

export const FAIXAS_DE_DURACAO = [
  { rotulo: 'até 20 s', min: 0, max: 20 },
  { rotulo: '20 a 40 s', min: 20, max: 40 },
  { rotulo: '40 a 60 s', min: 40, max: 60 },
  { rotulo: 'mais de 60 s', min: 60, max: Infinity },
];
const faixaDeDuracao = (s: number | null): string | null => (s === null ? null : (FAIXAS_DE_DURACAO.find((f) => s >= f.min && s < f.max)?.rotulo ?? null));

const PERIODOS = ['de madrugada', 'de manhã', 'à tarde', 'à noite'];
function periodo(publicadoEm: string | null): string | null {
  const hora = publicadoEm && publicadoEm.length >= 13 ? Number(publicadoEm.slice(11, 13)) : NaN;
  if (Number.isNaN(hora)) return null;
  return PERIODOS[hora < 5 ? 0 : hora < 12 ? 1 : hora < 18 ? 2 : 3] ?? null;
}

const comoData = (texto: string): Date => new Date(texto.length === 10 ? `${texto}T23:59` : texto.replace(' ', 'T'));

interface LinhaMedida {
  id: number;
  titulo: string;
  nome: string;
  duracao: number | null;
  layout: string | null;
  tem_previa: number;
  editavel: number;
  criador: string | null;
  status: string;
  publicar_em: string | null;
  enviado_em: string | null;
  publicado_em: string | null;
  tiktok_url: string | null;
  views: number;
  curtidas: number | null;
  comentarios: number | null;
  compartilhamentos: number | null;
  salvos: number | null;
  coletado_em: string;
}

const inteiro = (v: number | null): number | null => (v === null || v === undefined ? null : Number(v));

/** Cada post com os números da coleta mais recente, do mais visto para o menos. */
export function postsMedidos(banco: Banco): (PostMedido & { layout: string | null; coletadoEm: string })[] {
  return banco
    .todas<LinhaMedida>(
      `select k.id, k.titulo, k.nome, k.duracao, k.layout, k.tem_previa, k.edicao is not null as editavel, c.nome as criador,
         p.status, p.publicar_em, p.enviado_em, p.publicado_em, p.tiktok_url,
         m.views, m.curtidas, m.comentarios, m.compartilhamentos, m.salvos, m.coletado_em
       from posts p
       join cortes k on k.id = p.corte_id
       left join criadores c on c.id = k.criador_id
       join metricas m on m.id = (select id from metricas where post_id = p.id order by coletado_em desc, id desc limit 1)
       where m.views is not null
       order by m.views desc, k.id`,
    )
    .map((l) => ({
      corteId: Number(l.id),
      titulo: String(l.titulo || l.nome),
      criador: l.criador ? String(l.criador) : null,
      duracao: l.duracao === null ? null : Number(l.duracao),
      layout: l.layout ? String(l.layout) : null,
      publicadoEm: l.publicado_em ?? (l.status === 'agendado' ? l.publicar_em : l.status === 'postado' ? l.enviado_em : null),
      views: Number(l.views),
      curtidas: inteiro(l.curtidas),
      comentarios: inteiro(l.comentarios),
      compartilhamentos: inteiro(l.compartilhamentos),
      salvos: inteiro(l.salvos),
      previa: Number(l.tem_previa) === 1 ? enderecoDaPrevia(Number(l.id)) : null,
      url: l.tiktok_url ? String(l.tiktok_url) : null,
      editavel: Number(l.editavel) === 1,
      coletadoEm: String(l.coletado_em),
    }));
}

export interface PostParaAprender {
  titulo: string;
  criador: string | null;
  duracao: number | null;
  layout: string | null;
  publicadoEm: string | null;
  views: number;
  coletadoEm: string;
}

export interface Aprendizado {
  /** Quantos posts entraram na conta (com números e pelo menos um dia no ar). */
  base: number;
  mediana: number;
  dimensoes: DimensaoDeDesempenho[];
  licoes: string[];
  aviso: string | null;
  /** Palavras que se repetem nos títulos dos posts que mais renderam. */
  termos: string[];
}

const VAZIAS = new Set(
  'para pela pelo como mais menos muito pouco quando onde porque esse essa isso este esta isto aquele aquela dele dela eles elas você voce vocês nosso nossa meu minha seu sua uma umas uns dos das nos nas com sem por que não nao sim já ainda também tambem até ate depois antes sobre entre cada todo toda tudo nada ele ela foi era ser estar está estava tem tinha vai vou fazer fez gta'.split(
    ' ',
  ),
);

export const palavras = (texto: string): string[] => [...new Set((texto.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((p) => !VAZIAS.has(p)))];

function agrupar(posts: PostParaAprender[], geral: number, chave: (p: PostParaAprender) => string | null, ordem?: string[]): FaixaDeDesempenho[] {
  const grupos = new Map<string, number[]>();
  for (const p of posts) {
    const k = chave(p);
    if (k) grupos.set(k, [...(grupos.get(k) ?? []), p.views]);
  }
  const faixas = [...grupos.entries()].map(([rotulo, views]): FaixaDeDesempenho => {
    const m = mediana(views);
    const conta = views.length >= MINIMO_POR_FAIXA && posts.length >= MINIMO_PARA_APRENDER;
    return { rotulo, posts: views.length, mediana: Math.round(m), destaque: conta && m >= geral * FOLGA ? 'mais' : conta && m <= geral / FOLGA ? 'menos' : null };
  });
  return ordem ? faixas.sort((a, b) => ordem.indexOf(a.rotulo) - ordem.indexOf(b.rotulo)) : faixas.sort((a, b) => b.mediana - a.mediana || a.rotulo.localeCompare(b.rotulo));
}

/** O que os números dizem. Post com menos de um dia no ar fica de fora: ainda não mostrou a que veio. */
export function aprender(posts: PostParaAprender[]): Aprendizado {
  const maduros = posts.filter((p) => !p.publicadoEm || comoData(p.coletadoEm).getTime() - comoData(p.publicadoEm).getTime() >= 86_400_000);
  const base = maduros.length;
  const geral = mediana(maduros.map((p) => p.views));

  const dimensoes: DimensaoDeDesempenho[] = [
    { id: 'duracao', nome: 'Duração do corte', faixas: agrupar(maduros, geral, (p) => faixaDeDuracao(p.duracao), FAIXAS_DE_DURACAO.map((f) => f.rotulo)) },
    { id: 'criador', nome: 'De quem é o vídeo', faixas: agrupar(maduros, geral, (p) => p.criador) },
    { id: 'periodo', nome: 'Hora da publicação', faixas: agrupar(maduros, geral, (p) => periodo(p.publicadoEm), PERIODOS) },
    { id: 'formato', nome: 'Enquadramento', faixas: agrupar(maduros, geral, (p) => (p.layout ? (FORMATOS[p.layout] ?? p.layout) : null)) },
  ].filter((d) => d.faixas.length > 1);

  const frase: Record<string, (rotulo: string) => string> = {
    duracao: (r) => `Cortes de ${r}`,
    criador: (r) => `Cortes de ${r}`,
    periodo: (r) => `Posts publicados ${r}`,
    formato: (r) => `Cortes em "${r}"`,
  };
  const licoes: string[] = [];
  for (const sentido of ['mais', 'menos'] as const) {
    for (const d of dimensoes) {
      for (const f of d.faixas.filter((x) => x.destaque === sentido)) {
        licoes.push(
          `${frase[d.id]?.(f.rotulo) ?? f.rotulo} rendem ${sentido}: mediana de ${numero(f.mediana)} views em ${f.posts} posts, contra ${numero(geral)} da conta.`,
        );
      }
    }
  }

  // palavras dos títulos dos campeões (pelo menos o dobro da mediana) que quase não aparecem nos outros
  const campeoes = base >= MINIMO_PARA_APRENDER ? maduros.filter((p) => p.views >= geral * 2 && p.views > 0) : [];
  const outros = maduros.filter((p) => !campeoes.includes(p));
  const contar = (lista: PostParaAprender[], termo: string): number => lista.filter((p) => palavras(p.titulo).includes(termo)).length;
  const termos =
    campeoes.length >= 2
      ? [...new Set(campeoes.flatMap((p) => palavras(p.titulo)))]
          .filter((t) => contar(campeoes, t) >= 2 && contar(outros, t) <= outros.length * 0.25)
          .sort((a, b) => contar(campeoes, b) - contar(campeoes, a) || a.localeCompare(b))
          .slice(0, 8)
      : [];

  const aviso =
    base === 0
      ? null
      : base < MINIMO_PARA_APRENDER
        ? `${base === 1 ? 'Ainda é 1 post' : `Ainda são ${base} posts`} com números: pouco para tirar qualquer lição. Com ${MINIMO_PARA_APRENDER} ou mais, o app começa a comparar.`
        : base < AMOSTRA_CONFORTAVEL
          ? `Amostra pequena: ${base} posts com números. Leia como pista, não como regra.`
          : null;
  return { base, mediana: Math.round(geral), dimensoes, licoes, aviso, termos };
}

/** O aprendizado em texto, para entrar no contexto das sugestões da IA. Vazio enquanto não há o que dizer. */
export function textoDoAprendizado(a: Aprendizado): string {
  if (a.base < MINIMO_PARA_APRENDER || (!a.licoes.length && !a.termos.length)) return '';
  return [
    `Base: ${a.base} posts com números; mediana de ${numero(a.mediana)} views por post.`,
    ...a.licoes,
    a.termos.length ? `Palavras que se repetem nos títulos dos posts que mais renderam: ${a.termos.join(', ')}.` : null,
    a.aviso,
  ]
    .filter(Boolean)
    .join('\n');
}

export interface AvaliadorDeCandidatos {
  avaliar(c: { inicio: number; fim: number; trecho: string }): { nota: number; motivo: string | null };
  aviso: string | null;
}

/** Como o aprendizado pontua um candidato de Momentos. null: a conta ainda não ensinou nada que sirva para ordenar. */
export function avaliadorDeCandidatos(a: Aprendizado): AvaliadorDeCandidatos | null {
  const duracao = a.dimensoes.find((d) => d.id === 'duracao')?.faixas.filter((f) => f.destaque) ?? [];
  if (a.base < MINIMO_PARA_APRENDER || (!duracao.length && !a.termos.length)) return null;
  return {
    aviso: a.aviso ? `A ordem leva em conta o desempenho da conta. ${a.aviso}` : 'A ordem leva em conta o desempenho da conta.',
    avaliar: (c) => {
      const motivos: string[] = [];
      let nota = 0;
      const faixa = duracao.find((f) => f.rotulo === faixaDeDuracao(c.fim - c.inicio));
      if (faixa?.destaque === 'mais') {
        nota += 1;
        motivos.push(`duração na faixa que mais rende (${faixa.rotulo})`);
      } else if (faixa?.destaque === 'menos') nota -= 1;
      const ditas = palavras(c.trecho);
      const achados = a.termos.filter((t) => ditas.includes(t)).slice(0, 2);
      if (achados.length) {
        nota += 0.5 * achados.length;
        motivos.push(`fala de assunto que já rendeu (${achados.join(', ')})`);
      }
      return { nota, motivo: motivos.length ? motivos.join('; ') : null };
    },
  };
}

export function aprendizadoDaConta(banco: Banco): Aprendizado {
  return aprender(postsMedidos(banco));
}

export function abrirDesempenho(banco: Banco): Desempenho {
  const posts = postsMedidos(banco);
  const a = aprender(posts);
  const coletas = banco
    .todas<{ quando: string; views: number; posts: number }>(
      'select coletado_em as quando, sum(views) as views, count(*) as posts from metricas where views is not null group by coletado_em order by coletado_em',
    )
    .map((c): ColetaDeDesempenho => ({ quando: String(c.quando), views: Number(c.views), posts: Number(c.posts) }));
  const melhor = posts[0];
  return {
    posts: posts.map(({ layout: _layout, coletadoEm: _coletadoEm, ...p }) => p),
    coletas,
    resumo: {
      posts: posts.length,
      views: posts.reduce((s, p) => s + p.views, 0),
      mediana: Math.round(mediana(posts.map((p) => p.views))),
      melhor: melhor ? { titulo: melhor.titulo, views: melhor.views } : null,
    },
    base: a.base,
    dimensoes: a.dimensoes,
    licoes: a.licoes,
    termos: a.termos,
    aviso: a.aviso,
    ultimaColeta: coletas.at(-1)?.quando ?? null,
    automatica: lerAjuste<boolean>(banco, 'desempenho.automatica', false) === true,
  };
}
