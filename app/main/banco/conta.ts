// Os posts que estão na conta do TikTok (tela Conta): o retrato da última leitura do TikTok Studio,
// ligado ao corte do Gume quando posts.tiktok_id bate. Cada ação que o TikTok confirmou (editar, fixar,
// excluir) atualiza o retrato na hora, sem esperar a próxima leitura.
import type { MudancaNoPost, PermissoesDoPost, PostDaConta, PostsDaConta, QuemVe } from '../../../shared/tipos';
import { gravarAjuste, lerAjuste } from './ajustes';
import { horaLocal, lerJson, type Banco } from './banco';
import { ErroDeUso } from './criadores';
import type { ItemLido } from './importar';

/** Um post como o motor leu (engine/desempenho/itens.mjs → normalizarPosts). */
export interface PostLido extends ItemLido {
  quemVe: QuemVe | null;
  fixado: boolean;
  /** Segundos desde 1970. */
  agendadoPara: number | null;
  emAnalise: boolean;
  capa: string | null;
  permite: PermissoesDoPost;
}

/** O TikTok só deixa editar a legenda nos 7 primeiros dias depois de publicar. */
export const DIAS_PARA_EDITAR_LEGENDA = 7;

const deSegundos = (s: number | null | undefined): string | null => (s ? horaLocal(new Date(s * 1000)) : null);
const SEM_PERMISSAO: PermissoesDoPost = { editar: false, excluir: false, privacidade: false, fixar: false };

/** Troca o retrato inteiro pelo que acabou de ser lido. */
export function gravarPostsDaConta(banco: Banco, posts: PostLido[], lidoEm: string = horaLocal()): void {
  banco.transacao(() => {
    banco.rodar('delete from posts_tiktok');
    for (const p of posts) {
      banco.rodar(
        `insert into posts_tiktok (id, legenda, quem_ve, fixado, publicado_em, agendado_para, em_analise, duracao, views, curtidas, comentarios, capa, permite, lido_em)
         values (:id, :legenda, :quemVe, :fixado, :publicadoEm, :agendadoPara, :emAnalise, :duracao, :views, :curtidas, :comentarios, :capa, :permite, :lidoEm)
         on conflict (id) do nothing`,
        {
          id: p.id,
          legenda: p.descricao ?? '',
          quemVe: p.quemVe,
          fixado: p.fixado ? 1 : 0,
          publicadoEm: p.agendadoPara ? null : deSegundos(p.publicadoEm),
          agendadoPara: deSegundos(p.agendadoPara),
          emAnalise: p.emAnalise ? 1 : 0,
          duracao: p.duracao ?? null,
          views: p.views,
          curtidas: p.curtidas,
          comentarios: p.comentarios,
          capa: p.capa && /^https:\/\//.test(p.capa) ? p.capa : null,
          permite: JSON.stringify(p.permite ?? SEM_PERMISSAO),
          lidoEm,
        },
      );
    }
    gravarAjuste(banco, 'conta.lidaEm', lidoEm);
  });
}

interface LinhaDoPost {
  id: string;
  legenda: string;
  quem_ve: string | null;
  fixado: number;
  publicado_em: string | null;
  agendado_para: string | null;
  em_analise: number;
  duracao: number | null;
  views: number | null;
  curtidas: number | null;
  comentarios: number | null;
  capa: string | null;
  permite: string;
  corte_id: number | null;
  corte_titulo: string | null;
}

function legendaEditavel(publicadoEm: string | null, agora: Date): boolean {
  if (!publicadoEm) return false;
  const quando = new Date(publicadoEm.replace(' ', 'T'));
  if (Number.isNaN(quando.getTime())) return true;
  return agora.getTime() - quando.getTime() < DIAS_PARA_EDITAR_LEGENDA * 86_400_000;
}

function paraPost(l: LinhaDoPost, agora: Date): PostDaConta {
  const permite = { ...SEM_PERMISSAO, ...lerJson<Partial<PermissoesDoPost>>(l.permite, {}) };
  return {
    id: l.id,
    legenda: l.legenda,
    quemVe: (l.quem_ve as QuemVe | null) ?? null,
    fixado: Number(l.fixado) === 1,
    publicadoEm: l.publicado_em,
    agendadoPara: l.agendado_para,
    emAnalise: Number(l.em_analise) === 1,
    duracao: l.duracao === null ? null : Number(l.duracao),
    views: l.views === null ? null : Number(l.views),
    curtidas: l.curtidas === null ? null : Number(l.curtidas),
    comentarios: l.comentarios === null ? null : Number(l.comentarios),
    capa: l.capa,
    url: `https://www.tiktok.com/@/video/${l.id}`,
    permite,
    corte: l.corte_id === null ? null : { id: Number(l.corte_id), titulo: String(l.corte_titulo ?? '') },
    legendaEditavel: permite.editar && legendaEditavel(l.publicado_em, agora),
  };
}

const SELECAO = `select t.*, k.id as corte_id, k.titulo as corte_titulo
  from posts_tiktok t
  left join posts p on p.tiktok_id = t.id
  left join cortes k on k.id = p.corte_id`;

/** Agendados primeiro (o mais próximo em cima), depois os publicados, do mais novo para o mais antigo. */
export function abrirPostsDaConta(banco: Banco, agora: Date = new Date()): PostsDaConta {
  const linhas = banco.todas<LinhaDoPost>(
    `${SELECAO} order by t.agendado_para is null, t.agendado_para asc, t.publicado_em desc, t.id desc`,
  );
  return { posts: linhas.map((l) => paraPost(l, agora)), lidaEm: lerAjuste<string | null>(banco, 'conta.lidaEm', null) };
}

export function postDaConta(banco: Banco, id: string, agora: Date = new Date()): PostDaConta {
  const l = banco.uma<LinhaDoPost>(`${SELECAO} where t.id = :id`, { id });
  if (!l) throw new ErroDeUso('Esse post não está na lista da conta. Atualize a lista na tela Conta.');
  return paraPost(l, agora);
}

/** Confere, antes de abrir o Chrome, se o TikTok deixa fazer a mudança pedida. */
export function conferirMudanca(post: PostDaConta, m: Omit<MudancaNoPost, 'id'>): void {
  if (m.quemVe !== undefined && !post.permite.privacidade) {
    throw new ErroDeUso(post.agendadoPara ? 'Post agendado: o TikTok só deixa mudar quem vê depois que ele for ao ar.' : 'O TikTok não deixa mudar quem vê este post agora.');
  }
  const naEdicao = m.legenda !== undefined || m.comentarios !== undefined || m.reutilizacao !== undefined;
  if (naEdicao && !post.permite.editar) {
    throw new ErroDeUso(post.agendadoPara ? 'Post agendado: o TikTok só deixa editar depois que ele for ao ar. Para mudar antes, exclua e agende de novo.' : 'O TikTok não deixa editar este post agora.');
  }
  if (m.legenda !== undefined && !post.legendaEditavel) {
    throw new ErroDeUso(`O TikTok só deixa editar a legenda nos ${DIAS_PARA_EDITAR_LEGENDA} primeiros dias depois de publicar.`);
  }
}

/** Grava no retrato o que o TikTok confirmou. */
export function aplicarMudanca(banco: Banco, m: MudancaNoPost): void {
  if (m.legenda !== undefined) banco.rodar('update posts_tiktok set legenda = :legenda where id = :id', { id: m.id, legenda: m.legenda });
  if (m.quemVe !== undefined) banco.rodar('update posts_tiktok set quem_ve = :quemVe where id = :id', { id: m.id, quemVe: m.quemVe });
}

export function aplicarFixado(banco: Banco, id: string, fixado: boolean): void {
  banco.rodar('update posts_tiktok set fixado = :fixado where id = :id', { id, fixado: fixado ? 1 : 0 });
}

/**
 * O post saiu da conta: some do retrato e o corte de origem volta a poder ser publicado (sem horário,
 * sem identificador do TikTok e sem os números do post que deixou de existir).
 */
export function removerPostDaConta(banco: Banco, id: string): { corteId: number | null } {
  return banco.transacao(() => {
    banco.rodar('delete from posts_tiktok where id = :id', { id });
    const post = banco.uma<{ id: number; corte_id: number }>('select id, corte_id from posts where tiktok_id = :id', { id });
    if (!post) return { corteId: null };
    banco.rodar('delete from metricas where post_id = :post', { post: post.id });
    banco.rodar(
      "update posts set tiktok_id = null, tiktok_url = null, status = 'rascunho', publicar_em = null, enviado_em = null, publicado_em = null where id = :post",
      { post: post.id },
    );
    return { corteId: Number(post.corte_id) };
  });
}
