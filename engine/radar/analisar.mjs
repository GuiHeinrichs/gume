// Raio-X de um vídeo viral (YouTube/TikTok): métricas, transcrição, comentários top
// e folhas de quadros (gancho dos 3 primeiros segundos + visão geral) para análise visual.
//
// args: _[0] url · lang · no-comments · no-video
import fs from 'node:fs';
import path from 'node:path';
import {
  entrada, falhar, ytInfo, ytdlp, run, findBin, probe, ensureDir, downloadSubs, parseSubs, writeTranscript,
  fmtNum, fmtTime, fmtAge, platformOf,
} from '../nucleo/index.mjs';

export const analisar = entrada(async function analisar(args, ctx) {
  const DATA = ctx.dados;
  const url = args._[0];
  if (!url) {
    falhar('Uso: node scripts/analisar.mjs <url> [--lang pt] [--no-comments] [--no-video]');
  }

  // Comentários em chamada separada (em paralelo): com --write-comments o yt-dlp troca o
  // comment_count real pelo número de comentários baixados.
  const [[info], withComments] = await Promise.all([
    ytInfo([url]),
    args['no-comments']
      ? Promise.resolve([])
      : ytInfo([url], ['--write-comments', '--extractor-args', 'youtube:max_comments=60,all,0,0;comment_sort=top']),
  ]);
  if (!info) falhar('Não consegui ler os dados da fonte.');
  info.comments = withComments[0]?.comments;

  const plat = platformOf(info);
  const dir = ensureDir(path.join(DATA, 'analises', `${plat}_${info.id}`));
  const rel = (p) => path.relative(ctx.base, p);
  const views = info.view_count || 0;
  const ageH = info.timestamp ? Math.max((Date.now() / 1000 - info.timestamp) / 3600, 1) : null;
  const eng = views ? ((info.like_count || 0) + (info.comment_count || 0) + (info.repost_count || 0)) / views : null;

  // Comentários mais curtidos (o que o público destacou)
  let commentsFile = null;
  if (info.comments?.length) {
    const top = [...info.comments]
      .filter((c) => c.text && c.parent === 'root')
      .sort((a, b) => (b.like_count || 0) - (a.like_count || 0))
      .slice(0, 30);
    commentsFile = path.join(dir, 'comentarios.txt');
    fs.writeFileSync(commentsFile, top.map((c) => `[${fmtNum(c.like_count || 0)} likes] ${c.text.replace(/\s+/g, ' ')}`).join('\n') + '\n');
  }

  // Transcrição
  let transcriptFile = null;
  const subFile = await downloadSubs(url, info, dir, args.lang);
  const subs = parseSubs(subFile);
  if (subs.lines.length) transcriptFile = writeTranscript(subs.lines, path.join(dir, 'transcricao.txt'));

  // Vídeo em baixa resolução + folhas de quadros
  let hookImg = null;
  let overviewImg = null;
  let fmt = null;
  if (!args['no-video']) {
    await ytdlp(['-f', 'bv*+ba/b', '-S', 'res:720,ext:mp4:m4a', '--merge-output-format', 'mp4', '-o', path.join(dir, 'video.%(ext)s'), url]);
    const vf = fs.readdirSync(dir).find((n) => n.startsWith('video.') && !n.endsWith('.part'));
    if (vf) {
      const video = path.join(dir, vf);
      fmt = await probe(video);
      const vertical = fmt.height > fmt.width;
      const scale = vertical ? 'scale=-2:480' : 'scale=480:-2';
      const ff = findBin('ffmpeg');
      hookImg = path.join(dir, 'gancho.jpg');
      await run(ff, ['-y', '-v', 'error', '-t', '3', '-i', video, '-vf', `fps=2,${scale},tile=${vertical ? '6x1' : '3x2'}:padding=6:color=white`, '-frames:v', '1', hookImg]);
      overviewImg = path.join(dir, 'visao-geral.jpg');
      const n = 12;
      const rate = n / Math.max(fmt.duration, 1);
      await run(ff, ['-y', '-v', 'error', '-i', video, '-vf', `fps=${rate},${scale},tile=${vertical ? '6x2' : '4x3'}:padding=6:color=white`, '-frames:v', '1', overviewImg]);
    }
  }

  const meta = {
    plataforma: plat,
    url: info.webpage_url || url,
    titulo: info.title,
    descricao: (info.description || '').slice(0, 600),
    canal: info.channel || info.uploader,
    seguidores: info.channel_follower_count ?? null,
    views,
    likes: info.like_count ?? null,
    comentarios: info.comment_count ?? null,
    shares: info.repost_count ?? null,
    salvos: info.save_count ?? null,
    duracao: info.duration,
    publicado: info.timestamp ? new Date(info.timestamp * 1000).toISOString() : info.upload_date,
    views_por_hora: ageH ? Math.round(views / ageH) : null,
    engajamento: eng,
    som: info.track ? `${info.track}${info.artist ? ' — ' + info.artist : ''}` : null,
    tags: info.tags || [],
    formato: fmt ? `${fmt.width}x${fmt.height}${fmt.height > fmt.width ? ' (vertical)' : ''}` : null,
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));

  let md = `# Raio-X: ${meta.titulo}\n\n`;
  md += `- ${plat} · ${meta.canal}${meta.seguidores ? ` (${fmtNum(meta.seguidores)} seguidores)` : ''} · publicado há ${fmtAge(ageH)}\n`;
  md += `- ${fmtNum(views)} views · ${fmtNum(meta.views_por_hora)}/h · ${fmtNum(meta.likes)} likes · ${fmtNum(meta.comentarios)} coment.${meta.shares != null ? ` · ${fmtNum(meta.shares)} shares` : ''}${meta.salvos != null ? ` · ${fmtNum(meta.salvos)} salvos` : ''}\n`;
  md += `- engajamento ${eng != null ? (eng * 100).toFixed(1) + '%' : '-'} · duração ${fmtTime(meta.duracao)} · ${meta.formato || ''}${meta.som ? ` · som: ${meta.som}` : ''}\n`;
  if (meta.descricao) md += `- descrição: ${meta.descricao.replace(/\s+/g, ' ').slice(0, 300)}\n`;
  md += `\nArquivos para analisar:\n`;
  if (hookImg) md += `- Gancho (0–3s, 2 quadros/s): ${rel(hookImg)}\n`;
  if (overviewImg) md += `- Visão geral (12 quadros): ${rel(overviewImg)}\n`;
  md += `- Transcrição: ${transcriptFile ? rel(transcriptFile) : '(sem legenda disponível — vídeo provavelmente sem fala ou só música)'}\n`;
  md += `- Comentários top: ${commentsFile ? rel(commentsFile) : '(indisponível)'}\n`;
  md += `- Metadados: ${rel(path.join(dir, 'meta.json'))}\n`;
  if (subs.lines.length) {
    md += `\nPrimeiras falas:\n`;
    for (const l of subs.lines.slice(0, 6)) md += `> [${fmtTime(l.start)}] ${l.text}\n`;
  }
  fs.writeFileSync(path.join(dir, 'resumo.md'), md);
  ctx.log(md);
  return { pasta: dir, meta, gancho: hookImg, visaoGeral: overviewImg, transcricao: transcriptFile, comentarios: commentsFile };
});
