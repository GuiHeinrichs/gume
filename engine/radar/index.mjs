// Radar de virais: busca Shorts/vídeos curtos no YouTube e vídeos de perfis do TikTok,
// mede velocidade (views/hora), "outlier" (views vs. base do canal) e engajamento, e ranqueia.
//
// args: days · top · query "a,b" · hashtags · yt-channels · tiktok-users · youtube | tiktok · vertical · max-dur · show · all
import fs from 'node:fs';
import path from 'node:path';
import {
  entrada, ytFlat, ytInfo, pool, median, ensureDir, stamp,
  fmtNum, fmtTime, fmtAge,
} from '../nucleo/index.mjs';
import { filtroDeTema, medir, pontuar } from './pontuacao.mjs';

export const radar = entrada(async function radar(args, ctx) {
  const cfg = ctx.config.radar;
  const DATA = ctx.dados;
  const days = Number(args.days ?? cfg.days);
  const enrichTop = Number(args.top ?? cfg.enrich_top);
  const maxDur = Number(args['max-dur'] ?? cfg.max_duration);
  const show = Number(args.show ?? 25);
  const doYt = !args.tiktok || args.youtube;
  const doTt = !args.youtube || args.tiktok;
  const list = (v, fallback) => (v && v !== true ? String(v).split(',').map((s) => s.trim()).filter(Boolean) : fallback);
  const queries = list(args.query, cfg.youtube_queries);
  const hashtags = list(args.hashtags, cfg.youtube_hashtags);
  const ytChannels = list(args['yt-channels'], cfg.youtube_channels);
  const ttUsers = list(args['tiktok-users'], cfg.tiktok_users).map((u) => u.replace(/^@/, ''));
  const now = Date.now() / 1000;

  // sp = filtros da busca do YouTube (protobuf em base64): ordenar por views, período, tipo vídeo, duração curta (<4 min)
  function ytSearchUrl(q) {
    const period = days <= 1 ? 2 : days <= 7 ? 3 : days <= 31 ? 4 : 5;
    // janela curta (≤3 dias): ordena por data de upload; senão os mais vistos da semana (mais velhos) tomam as vagas
    const sort = days <= 3 ? 0x02 : 0x03;
    const sp = Buffer.from([0x08, sort, 0x12, 0x06, 0x08, period, 0x10, 0x01, 0x18, 0x01]).toString('base64');
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=${encodeURIComponent(sp)}`;
  }

  const cands = new Map();
  function add(platform, e, source, extra = {}) {
    if (!e?.id) return;
    const key = `${platform}:${e.id}`;
    const prev = cands.get(key);
    if (prev) {
      if (!prev.sources.includes(source)) prev.sources.push(source);
      Object.assign(prev, Object.fromEntries(Object.entries(extra).filter(([, v]) => v != null)));
      return;
    }
    cands.set(key, {
      platform,
      id: e.id,
      url: platform === 'tiktok' ? e.url || e.webpage_url : `https://www.youtube.com/watch?v=${e.id}`,
      title: e.title || e.description || '',
      channel: e.channel || e.uploader || e.creator || '',
      views: e.view_count ?? null,
      likes: e.like_count ?? null,
      comments: e.comment_count ?? null,
      shares: e.repost_count ?? null,
      duration: e.duration ?? null,
      timestamp: e.timestamp ?? null,
      track: e.track || null,
      sources: [source],
      ...extra,
    });
  }

  const jobs = [];
  if (doYt) {
    for (const q of queries) jobs.push(async () => (await ytFlat(ytSearchUrl(q), cfg.per_query)).forEach((e) => add('youtube', e, `busca:${q}`)));
    for (const h of hashtags)
      jobs.push(async () =>
        (await ytFlat(`https://www.youtube.com/hashtag/${encodeURIComponent(h)}/shorts`, cfg.per_query)).forEach((e) =>
          add('youtube', e, `#${h}`, { vertical: true })
        )
      );
    for (const c of ytChannels)
      jobs.push(async () => {
        const handle = c.startsWith('http') ? c : `https://www.youtube.com/@${c.replace(/^@/, '')}`;
        const es = await ytFlat(`${handle.replace(/\/$/, '')}/shorts`, 30);
        const base = median(es.map((e) => e.view_count));
        es.forEach((e) => add('youtube', e, `canal:${c}`, { baseline: base, vertical: true }));
      });
  }
  if (doTt) {
    for (const u of ttUsers)
      jobs.push(async () => {
        const es = await ytFlat(`https://www.tiktok.com/@${u}`, 30);
        const base = median(es.map((e) => e.view_count));
        es.forEach((e) => add('tiktok', { ...e, uploader: e.uploader || u }, `@${u}`, { baseline: base, vertical: true }));
      });
  }

  ctx.aviso(`Radar: ${jobs.length} fontes (últimos ${days} dias)...`);
  await pool(jobs, 4, (j) => j());

  // Enriquecer os vídeos do YouTube (data, likes, inscritos, formato): os mais vistos de cada fonte, em rodízio,
  // para que hashtags (sem filtro de data) não ocupem todas as vagas.
  const groups = {};
  for (const c of cands.values()) if (c.platform === 'youtube') (groups[c.sources[0]] ||= []).push(c);
  const queues = Object.values(groups).map((g) => g.sort((a, b) => (b.views || 0) - (a.views || 0)));
  const toEnrich = [];
  const picked = new Set();
  while (toEnrich.length < enrichTop && queues.some((q) => q.length)) {
    for (const q of queues) {
      while (q.length && picked.has(q[0].id)) q.shift();
      if (q.length && toEnrich.length < enrichTop) {
        picked.add(q[0].id);
        toEnrich.push(q.shift());
      }
    }
  }
  ctx.aviso(`Detalhando ${toEnrich.length} vídeos do YouTube...`);
  const chunks = [];
  for (let i = 0; i < toEnrich.length; i += 6) chunks.push(toEnrich.slice(i, i + 6));
  await pool(chunks, 4, async (chunk) => {
    const infos = await ytInfo(chunk.map((c) => c.url));
    for (const inf of infos) {
      const c = cands.get(`youtube:${inf.id}`);
      if (!c) continue;
      Object.assign(c, {
        title: inf.title || c.title,
        channel: inf.channel || inf.uploader || c.channel,
        views: inf.view_count ?? c.views,
        likes: inf.like_count ?? null,
        comments: inf.comment_count ?? null,
        duration: inf.duration ?? c.duration,
        timestamp: inf.timestamp ?? null,
        followers: inf.channel_follower_count ?? null,
        vertical: c.vertical || (inf.height && inf.width ? inf.height > inf.width : false),
        tags: inf.tags || [],
        enriched: true,
      });
    }
  });

  // Métricas (só conteúdo do tema, quando há filtro: perfis monitorados também postam outras coisas)
  const doTema = filtroDeTema(cfg.filter_regex);
  let rows = [...cands.values()].filter((c) => {
    if (doTema && !doTema.test(`${c.title} ${(c.tags || []).join(' ')}`)) return false;
    if (c.platform === 'youtube' && !c.enriched) return false;
    if (!c.timestamp || !c.views) return false;
    if ((now - c.timestamp) / 86400 > days) return false;
    if (c.duration && c.duration > maxDur) return false;
    if (args.vertical && !c.vertical) return false;
    return true;
  });
  medir(rows, now);
  pontuar(rows);

  // Hashtags e sons mais comuns entre os 40 melhores
  const top = rows.slice(0, 40);
  const tagCount = {};
  for (const r of top) for (const t of new Set((r.title.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.toLowerCase()))) tagCount[t] = (tagCount[t] || 0) + 1;
  const tagsTop = Object.entries(tagCount).sort((a, b) => b[1] - a[1]).slice(0, 15);
  const trackCount = {};
  for (const r of top.filter((r) => r.track && !/original sound|som original/i.test(r.track))) trackCount[r.track] = (trackCount[r.track] || 0) + 1;
  const tracksTop = Object.entries(trackCount).sort((a, b) => b[1] - a[1]).slice(0, 8);

  // Saída
  const clean = (s) => String(s).replace(/\s+/g, ' ').replace(/\|/g, '/').trim();
  let md = `# Radar — ${new Date().toLocaleString('pt-BR')} (últimos ${days} dias)\n\n`;
  md += `Fontes: ${queries.length} buscas, ${hashtags.length} hashtags, ${ytChannels.length} canais YT, ${ttUsers.length} perfis TikTok. `;
  md += `${rows.length} vídeos dentro do período.\n\n`;
  md += `| # | score | plat | views | views/h | outlier | eng | dur | idade | título | canal | url |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n`;
  // no máximo 4 por criador na tabela (o JSON guarda todos), para um perfil que posta muito não esconder os outros
  const perChannel = {};
  const shown = rows.filter((r) => (perChannel[r.channel] = (perChannel[r.channel] || 0) + 1) <= (args.all ? Infinity : 4));
  shown.slice(0, show).forEach((r, i) => {
    md += `| ${i + 1} | ${r.score} | ${r.platform === 'tiktok' ? 'TT' : r.vertical ? 'YT-S' : 'YT'} | ${fmtNum(r.views)} | ${fmtNum(r.vph)} | ${r.outlier ? fmtNum(r.outlier) + 'x' : '-'} | ${(r.eng * 100).toFixed(1)}% | ${r.duration ? fmtTime(r.duration) : '-'} | ${fmtAge(r.ageH)} | ${clean(r.title).slice(0, 70)} | ${clean(r.channel).slice(0, 24)} | ${r.url} |\n`;
  });
  if (tagsTop.length) md += `\n**Hashtags mais frequentes no topo:** ${tagsTop.map(([t, n]) => `${t} (${n})`).join(', ')}\n`;
  if (tracksTop.length) md += `\n**Sons repetidos (TikTok):** ${tracksTop.map(([t, n]) => `${t} (${n})`).join(', ')}\n`;
  md += `\nLegenda: outlier = views ÷ mediana do perfil (perfis monitorados) ou ÷ inscritos (YouTube). eng = (likes+coment.+shares) ÷ views. YT-S = vertical/Short.\n`;

  const outDir = ensureDir(path.join(DATA, 'radar'));
  const base = path.join(outDir, stamp());
  fs.writeFileSync(base + '.json', JSON.stringify({ when: new Date().toISOString(), days, rows }, null, 2));
  fs.writeFileSync(base + '.md', md);
  ctx.log(md);
  ctx.log(`Salvo em: ${path.relative(ctx.base, base)}.md / .json`);
  return { arquivo: base + '.json', resumo: base + '.md', dias: days, videos: rows, hashtags: tagsTop, sons: tracksTop };
});
