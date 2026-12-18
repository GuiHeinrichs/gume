// As regras da conta, nas palavras da pessoa ("nunca colocar texto em cima da câmera"), e o que o Revisor
// disse de cada corte. As regras entram em todo pedido à IA (como um CLAUDE.md da conta) e o Revisor
// confere cada corte contra elas. Sem Electron: dá para testar direto no Node.
import crypto from 'node:crypto';
import type { EntradaRegra } from '../../../shared/esquemas';
import type { AreaDaRegra, ConferenciaDoCorte, Regra, RigorDaRegra, SituacaoDaRegra, Veredito } from '../../../shared/tipos';
import { lerJson, type Banco, type Linha } from './banco';
import { ErroDeUso } from './criadores';

export const NOME_DA_AREA: Record<AreaDaRegra, string> = {
  tela: 'Na tela',
  gancho: 'Gancho',
  legenda: 'Legenda do vídeo',
  post: 'Post',
  corte: 'Escolha do corte',
  geral: 'Geral',
};

/** Quantos cortes o placar de cada regra mostra. */
const TAMANHO_DO_PLACAR = 12;
/** Teto de regras: todas vão em cada pedido à IA. */
const MAXIMO_DE_REGRAS = 40;

/** O que o banco guarda de uma conferência (o que depende do momento, como "desatualizada", é calculado ao abrir). */
export interface ConferenciaGuardada {
  /** Identifica a edição, o post e as regras conferidos. */
  chave: string;
  feitaEm: string;
  base: ConferenciaDoCorte['base'];
  resumo: string;
  vereditos: Veredito[];
}

/** O que identifica uma regra para a IA e para o Revisor. */
export type RegraAtiva = Pick<Regra, 'id' | 'texto' | 'area' | 'rigor' | 'como'>;

const area = (v: unknown): AreaDaRegra => (typeof v === 'string' && v in NOME_DA_AREA ? (v as AreaDaRegra) : 'geral');
const rigor = (v: unknown): RigorDaRegra => (v === 'trava' ? 'trava' : 'aviso');

/** O placar de cada regra: como ela se saiu nos últimos cortes conferidos. */
function placares(banco: Banco): Map<number, Regra['placar']> {
  const mapa = new Map<number, Regra['placar']>();
  const cortes = banco.todas<{ id: number; titulo: string; nome: string; conferencia: string }>(
    'select id, titulo, nome, conferencia from cortes where conferencia is not null order by id desc limit 200',
  );
  for (const c of cortes) {
    const guardada = lerJson<ConferenciaGuardada | null>(c.conferencia, null);
    for (const v of guardada?.vereditos ?? []) {
      const lista = mapa.get(v.regraId) ?? [];
      if (lista.length < TAMANHO_DO_PLACAR) lista.push({ corteId: Number(c.id), titulo: c.titulo || c.nome, situacao: v.situacao });
      mapa.set(v.regraId, lista);
    }
  }
  return mapa;
}

const regraDaLinha = (l: Linha, placar: Regra['placar']): Regra => ({
  id: Number(l.id),
  texto: String(l.texto),
  area: area(l.area),
  rigor: rigor(l.rigor),
  ativa: Number(l.ativa) === 1,
  como: String(l.como ?? ''),
  criadaEm: String(l.criada_em),
  placar,
});

/** Todas as regras, na ordem em que foram escritas. */
export function listarRegras(banco: Banco): Regra[] {
  const placar = placares(banco);
  return banco.todas('select * from regras order by id').map((l) => regraDaLinha(l, placar.get(Number(l.id)) ?? []));
}

/** As regras que valem agora. `areas`: só as que falam desses assuntos (as gerais entram sempre). */
export function regrasAtivas(banco: Banco, areas?: AreaDaRegra[]): RegraAtiva[] {
  return banco
    .todas('select id, texto, area, rigor, como from regras where ativa = 1 order by id')
    .map((l) => ({ id: Number(l.id), texto: String(l.texto), area: area(l.area), rigor: rigor(l.rigor), como: String(l.como ?? '') }))
    .filter((r) => !areas || r.area === 'geral' || areas.includes(r.area));
}

export function gravarRegra(banco: Banco, e: EntradaRegra): number {
  const agora = new Date().toISOString();
  const texto = e.texto.trim().replace(/\s+/g, ' ');
  // a comparação é feita aqui: o lower() do SQLite só conhece letras sem acento
  const igual = (t: unknown): boolean => String(t).toLocaleLowerCase('pt-BR') === texto.toLocaleLowerCase('pt-BR');
  const repetida = banco.todas<{ id: number; texto: string }>('select id, texto from regras').find((r) => igual(r.texto));
  if (repetida && Number(repetida.id) !== e.id) throw new ErroDeUso('Essa regra já está na lista.');
  if (e.id) {
    const { mudancas } = banco.rodar('update regras set texto = :texto, area = :area, rigor = :rigor, ativa = :ativa, como = :como, atualizada_em = :agora where id = :id', {
      id: e.id,
      texto,
      area: e.area,
      rigor: e.rigor,
      ativa: e.ativa ? 1 : 0,
      como: e.como.trim(),
      agora,
    });
    if (!mudancas) throw new ErroDeUso('Essa regra não existe mais.');
    return e.id;
  }
  const total = Number(banco.uma<{ n: number }>('select count(*) as n from regras')?.n ?? 0);
  if (total >= MAXIMO_DE_REGRAS) {
    throw new ErroDeUso(`São ${MAXIMO_DE_REGRAS} regras no máximo: todas vão em cada pedido à IA. Apague ou junte alguma antes de escrever outra.`);
  }
  return banco.rodar('insert into regras (texto, area, rigor, ativa, como, criada_em, atualizada_em) values (:texto, :area, :rigor, :ativa, :como, :agora, :agora)', {
    texto,
    area: e.area,
    rigor: e.rigor,
    ativa: e.ativa ? 1 : 0,
    como: e.como.trim(),
    agora,
  }).id;
}

export function removerRegra(banco: Banco, id: number): void {
  banco.rodar('delete from regras where id = :id', { id });
}

/**
 * O bloco que entra nas instruções de cada pedido à IA. Vazio quando não há regra para esses assuntos.
 * É o "CLAUDE.md" da conta: a pessoa escreve uma vez e toda sugestão passa a seguir.
 */
export function textoDasRegras(regras: RegraAtiva[]): string {
  if (!regras.length) return '';
  const linhas = regras.map((r) => `- [${NOME_DA_AREA[r.area]}] ${r.texto}`);
  return `Regras da conta. A pessoa escreveu estas regras para todos os cortes dela; elas valem sempre e, quando uma regra e um critério geral acima apontarem para lados diferentes, vale a regra:\n${linhas.join('\n')}`;
}

/** Identifica o que foi conferido: a edição (pelo que muda o vídeo), o post e as regras que valiam. */
export function chaveDaConferencia(chaveDaEdicao: string, post: { legenda: string; hashtags: string }, regras: RegraAtiva[]): string {
  const dados = JSON.stringify([chaveDaEdicao, post.legenda.trim(), post.hashtags.trim(), regras.map((r) => [r.id, r.texto, r.area, r.rigor])]);
  return crypto.createHash('sha1').update(dados).digest('hex').slice(0, 16);
}

export function guardarConferencia(banco: Banco, corteId: number, c: Omit<ConferenciaGuardada, 'feitaEm'>): void {
  const guardada: ConferenciaGuardada = { ...c, feitaEm: new Date().toISOString() };
  banco.rodar('update cortes set conferencia = :c where id = :id', { id: corteId, c: JSON.stringify(guardada) });
}

const segura = (v: Veredito): boolean => v.rigor === 'trava' && v.situacao === 'quebra' && !v.dispensada;

/** A conferência como a tela mostra. `chaveAtual`: a chave do corte como ele está agora. */
export function conferenciaDoCorte(guardada: ConferenciaGuardada | null, chaveAtual: string): ConferenciaDoCorte | null {
  if (!guardada) return null;
  return {
    feitaEm: guardada.feitaEm,
    desatualizada: guardada.chave !== chaveAtual,
    base: guardada.base,
    resumo: guardada.resumo,
    vereditos: guardada.vereditos,
    travas: guardada.vereditos.filter(segura).length,
  };
}

export function conferenciaGuardada(banco: Banco, corteId: number): ConferenciaGuardada | null {
  const k = banco.uma<{ conferencia: string | null }>('select conferencia from cortes where id = :id', { id: corteId });
  return lerJson<ConferenciaGuardada | null>(k?.conferencia, null);
}

/** "Seguir mesmo assim": a pessoa discorda do Revisor (ou aceita a exceção) neste corte. */
export function dispensarRegra(banco: Banco, corteId: number, regraId: number, dispensada: boolean): void {
  const guardada = conferenciaGuardada(banco, corteId);
  if (!guardada?.vereditos.some((v) => v.regraId === regraId)) throw new ErroDeUso('Esse corte não foi conferido com essa regra.');
  const vereditos = guardada.vereditos.map((v) => (v.regraId === regraId ? { ...v, dispensada } : v));
  banco.rodar('update cortes set conferencia = :c where id = :id', { id: corteId, c: JSON.stringify({ ...guardada, vereditos }) });
}

/**
 * O que as regras seguram na hora de publicar: cada regra de trava que o Revisor viu quebrada neste
 * corte, como ele está agora. Conferência antiga ou ausente não segura nada (ninguém viu o corte atual).
 */
export function travasDoCorte(conferencia: ConferenciaDoCorte | null): string[] {
  if (!conferencia || conferencia.desatualizada) return [];
  return conferencia.vereditos.filter(segura).map((v) => `Regra quebrada: "${v.texto}". ${v.porque}`.trim());
}

/** Monta os vereditos a partir da resposta do Revisor: um por regra conferida, nem a mais nem a menos. */
export function montarVereditos(
  regras: RegraAtiva[],
  respostas: { regra: number; situacao: SituacaoDaRegra; porque: string; comoCorrigir: string; correcao: { campo: string; valor: string } }[],
  anteriores: Veredito[] = [],
): Veredito[] {
  return regras.map((r) => {
    const resposta = respostas.find((x) => x.regra === r.id);
    const antes = anteriores.find((v) => v.regraId === r.id);
    const base = { regraId: r.id, texto: r.texto, area: r.area, rigor: r.rigor };
    if (!resposta) {
      return { ...base, situacao: 'nao-avaliada' as const, porque: 'O Revisor não respondeu sobre esta regra. Confira de novo.', comoCorrigir: '', correcao: null, dispensada: false };
    }
    const quebra = resposta.situacao === 'quebra';
    return {
      ...base,
      situacao: resposta.situacao,
      porque: resposta.porque.trim(),
      comoCorrigir: quebra ? resposta.comoCorrigir.trim() : '',
      correcao: quebra ? correcaoValida(resposta.correcao) : null,
      // a dispensa vale enquanto a regra é a mesma e continua quebrada
      dispensada: quebra && !!antes?.dispensada && antes.texto === r.texto && antes.situacao === 'quebra',
    };
  });
}

function correcaoValida(c: { campo: string; valor: string }): Veredito['correcao'] {
  const valor = c.valor.trim();
  if (c.campo === 'ganchoPosicao') return valor === 'jogo' || valor === 'padrao' ? { campo: 'ganchoPosicao', valor } : null;
  if (!valor) return null;
  if (c.campo === 'gancho') return { campo: 'gancho', valor: valor.slice(0, 120) };
  if (c.campo === 'legendaDoPost') return { campo: 'legendaDoPost', valor: valor.slice(0, 4000) };
  if (c.campo === 'hashtags') return { campo: 'hashtags', valor: valor.slice(0, 600) };
  return null;
}
