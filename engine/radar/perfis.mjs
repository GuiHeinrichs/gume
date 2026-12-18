// Verifica perfis do TikTok antes de monitorar: existe? posta o tema da conta? com que frequência e quantas views?
//
// args: _ = perfis (com ou sem @) · n · json
import { entrada, falhar, ytFlat, pool, median, fmtNum, fmtAge } from '../nucleo/index.mjs';

export const perfis = entrada(async function perfis(args, ctx) {
  const users = args._.map((u) => u.replace(/^@/, '').trim()).filter(Boolean);
  if (!users.length) {
    falhar('Uso: node scripts/perfis.mjs user1 user2 ... [--n 20]');
  }
  const n = Number(args.n ?? 20);
  const now = Date.now() / 1000;
  // Tema da conta: ajuste radar.perfil_regex (ou, na falta dele, o filtro do radar).
  const tema = new RegExp(ctx.config.radar?.perfil_regex || ctx.config.radar?.filter_regex || 'gta', 'i');
  const isGta = (t) => tema.test(t || '');

  const rows = await pool(users, 3, async (u) => {
    const es = await ytFlat(`https://www.tiktok.com/@${u}`, n);
    if (!es.length) return { u, ok: false };
    const gta = es.filter((e) => isGta(e.title || e.description));
    const ts = es.map((e) => e.timestamp).filter(Boolean).sort((a, b) => b - a);
    const recentGta = gta.filter((e) => e.timestamp && now - e.timestamp < 14 * 86400);
    return {
      u,
      ok: true,
      posts: es.length,
      gtaPct: gta.length / es.length,
      gtaRecentes: recentGta.length,
      medViews: median(es.map((e) => e.view_count)),
      medViewsGta: median(gta.map((e) => e.view_count)),
      ultimoPost: ts[0] ? (now - ts[0]) / 3600 : null,
      porSemana: ts.length > 1 ? (ts.length - 1) / Math.max((ts[0] - ts[ts.length - 1]) / (7 * 86400), 1 / 7) : null,
      nome: es[0]?.uploader || es[0]?.channel || u,
    };
  });

  if (args.json) {
    ctx.log(JSON.stringify(rows, null, 2));
  } else {
    ctx.log('| perfil | status | % GTA | GTA últimos 14d | views (mediana) | views GTA | posts/sem | último post |');
    ctx.log('|---|---|---|---|---|---|---|---|');
    for (const r of rows) {
      if (!r.ok) {
        ctx.log(`| @${r.u} | não encontrado / bloqueado | | | | | | |`);
        continue;
      }
      ctx.log(
        `| @${r.u} | ok | ${Math.round(r.gtaPct * 100)}% | ${r.gtaRecentes} | ${fmtNum(r.medViews)} | ${fmtNum(r.medViewsGta)} | ${r.porSemana ? r.porSemana.toFixed(1) : '-'} | ${fmtAge(r.ultimoPost)} |`
      );
    }
  }
  return { perfis: rows };
});
