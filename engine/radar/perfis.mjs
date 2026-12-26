// Verifica perfis do TikTok antes de monitorar: existe? posta o tema da conta? com que frequência e quantas views?
//
// args: _ = perfis (com ou sem @) · n · json
import { entrada, falhar, ytFlat, pool, median, fmtNum, fmtAge } from '../nucleo/index.mjs';
import { filtroDeTema } from './pontuacao.mjs';

export const perfis = entrada(async function perfis(args, ctx) {
  const users = args._.map((u) => u.replace(/^@/, '').trim()).filter(Boolean);
  if (!users.length) {
    falhar('Uso: node scripts/perfis.mjs user1 user2 ... [--n 20]');
  }
  const n = Number(args.n ?? 20);
  const now = Date.now() / 1000;
  // Tema da conta: ajuste radar.perfil_regex (ou, na falta dele, o filtro do radar).
  // Sem nenhum dos dois não há o que medir: temaPct fica null e os números valem para todos os posts.
  const tema = filtroDeTema(ctx.config.radar?.perfil_regex || ctx.config.radar?.filter_regex);

  const rows = await pool(users, 3, async (u) => {
    const es = await ytFlat(`https://www.tiktok.com/@${u}`, n);
    if (!es.length) return { u, ok: false };
    const doTema = tema ? es.filter((e) => tema.test(e.title || e.description || '')) : es;
    const ts = es.map((e) => e.timestamp).filter(Boolean).sort((a, b) => b - a);
    const recentes = doTema.filter((e) => e.timestamp && now - e.timestamp < 14 * 86400);
    return {
      u,
      ok: true,
      posts: es.length,
      temaPct: tema ? doTema.length / es.length : null,
      temaRecentes: recentes.length,
      medViews: median(es.map((e) => e.view_count)),
      medViewsTema: median(doTema.map((e) => e.view_count)),
      ultimoPost: ts[0] ? (now - ts[0]) / 3600 : null,
      porSemana: ts.length > 1 ? (ts.length - 1) / Math.max((ts[0] - ts[ts.length - 1]) / (7 * 86400), 1 / 7) : null,
      nome: es[0]?.uploader || es[0]?.channel || u,
    };
  });

  if (args.json) {
    ctx.log(JSON.stringify(rows, null, 2));
  } else {
    ctx.log('| perfil | status | % do tema | do tema, 14 dias | views (mediana) | views do tema | posts/sem | último post |');
    ctx.log('|---|---|---|---|---|---|---|---|');
    for (const r of rows) {
      if (!r.ok) {
        ctx.log(`| @${r.u} | não encontrado / bloqueado | | | | | | |`);
        continue;
      }
      ctx.log(
        `| @${r.u} | ok | ${r.temaPct == null ? '-' : Math.round(r.temaPct * 100) + '%'} | ${r.temaRecentes} | ${fmtNum(r.medViews)} | ${fmtNum(r.medViewsTema)} | ${r.porSemana ? r.porSemana.toFixed(1) : '-'} | ${fmtAge(r.ultimoPost)} |`
      );
    }
  }
  return { perfis: rows };
});
