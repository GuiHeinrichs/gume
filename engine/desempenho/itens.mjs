// O que interessa de cada vídeo lido no TikTok Studio, num formato só (a importação da mesa e a coleta do app usam o mesmo).

const numero = (v) => (v === undefined || v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

// itens: objetos crus garimpados das respostas do TikTok Studio (ver engine/desempenho/index.mjs).
// → [{ id, descricao, publicadoEm (segundos desde 1970, ou null), duracao (s), views, curtidas, comentarios, compartilhamentos, salvos }]
export function normalizarItens(itens) {
  if (!Array.isArray(itens)) return [];
  return itens
    .filter((i) => i && (i.item_id || i.aweme_id || i.id))
    .map((i) => {
      const st = i.stats || i.statistics || {};
      const duracao = numero(i.duration);
      return {
        id: String(i.item_id || i.aweme_id || i.id),
        descricao: String(i.desc || ''),
        publicadoEm: numero(i.post_time) || numero(i.create_time),
        // o Studio dá a duração em milissegundos
        duracao: duracao === null ? null : duracao > 1000 ? Math.round(duracao / 100) / 10 : duracao,
        views: numero(i.play_count ?? i.vv ?? i.video_views ?? st.play_count ?? st.playCount),
        curtidas: numero(i.like_count ?? st.digg_count ?? st.diggCount),
        comentarios: numero(i.comment_count ?? st.comment_count ?? st.commentCount),
        compartilhamentos: numero(i.share_count ?? st.share_count ?? st.shareCount),
        salvos: numero(i.favorite_count ?? st.collect_count ?? st.collectCount),
      };
    });
}

// Quem pode ver, como o TikTok Studio numera (item_list → visibility).
const QUEM_VE = { 1: 'todos', 2: 'somente-eu', 3: 'amigos' };
// permissions.<acao>.show_type: 2 = pode, 3 = aparece desligado, 1 (ou nada) = não aparece.
const pode = (p) => Number(p?.show_type) === 2;

// O retrato de cada post para a tela Conta: o que normalizarItens dá, mais quem vê, fixado, agendado e o que
// o TikTok deixa fazer com ele. agora: segundos desde 1970 (para saber se o agendamento ainda está para sair).
// → [{ ...normalizarItens, quemVe, fixado, agendadoPara, emAnalise, capa, permite: { editar, excluir, privacidade, fixar } }]
export function normalizarPosts(itens, agora = Date.now() / 1000) {
  if (!Array.isArray(itens)) return [];
  // o mesmo post chega em mais de uma resposta: junta os pedaços
  const crus = new Map();
  for (const i of itens) {
    if (!i || !(i.item_id || i.aweme_id || i.id)) continue;
    const id = String(i.item_id || i.aweme_id || i.id);
    crus.set(id, { ...crus.get(id), ...i });
  }
  return normalizarItens([...crus.values()]).map((n) => {
    const i = crus.get(n.id);
    const status = numero(i.status);
    const agenda = numero(i.schedule_time);
    const agendado = status === 140 || (status === null && agenda !== null && agenda > agora);
    const perm = i.permissions || {};
    const capa = Array.isArray(i.cover_url) ? i.cover_url.find((u) => /\.jpe?g/.test(u)) || i.cover_url[0] || null : null;
    return {
      ...n,
      quemVe: QUEM_VE[numero(i.visibility)] ?? null,
      fixado: !!i.is_pinned,
      agendadoPara: agendado ? agenda : null,
      emAnalise: !!i.in_review || status === 141,
      capa,
      permite: { editar: pode(perm.can_edit), excluir: pode(perm.can_delete), privacidade: pode(perm.can_change_privacy), fixar: pode(perm.can_pin) },
    };
  });
}
