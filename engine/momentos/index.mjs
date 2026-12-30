// Caçador de momentos: dado um vídeo longo (URL ou arquivo local), cruza sinais e sugere trechos para cortar.
// Sinais: "mais repetidos" do YouTube (heatmap), picos de volume (gritos/explosões), pico de chat (lives do YouTube)
// e palavras de reação na transcrição. Gera transcrição com tempo para a escolha final dos cortes.
//
// args: _[0] url|arquivo · audio · chat · whisper · frames · subs arquivo.srt · lang · max · pre · post
import fs from 'node:fs';
import path from 'node:path';
import {
  entrada, falhar, isUrl, ytInfo, ytdlp, run, findBin, probe, audioLevels, ensureDir, downloadSubs,
  parseSubs, writeTranscript, fmtTime, median, slugify, platformOf,
} from '../nucleo/index.mjs';
import { transcribe, whisperAvailable } from '../nucleo/whisper.mjs';
import { robustZ, movingSum, movingAvg, avg, nearest, parseChat } from './sinais.mjs';

// Regex que acha a palavra inteira: "mano" conta em "e aí, mano!", mas não em "humano".
// \b não entende acento, por isso \p{L}. Reação esticada continua contando: "manooo", "kkkkkkkk".
function regexPalavra(palavra) {
  const escapar = (s) => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  const p = palavra.toLowerCase();
  const letra = '[\\p{L}\\p{M}]';
  const silaba = p.match(/^(\p{L}{1,2}?)\1+$/u)?.[1];
  let miolo = escapar(p);
  if (silaba) {
    miolo += `(?:${silaba})*`;
    // risada cortada no meio da sílaba: "ahahaha", "hahahah"
    if (silaba.length > 1) miolo = `${silaba[1]}?${miolo}${silaba[0]}?`;
  }
  // [risos] e afins não precisam de espaço em volta
  // risada de três sílabas ou mais não aparece dentro de palavra comum: conta em "muahahaha" e "kkkkkj"
  const risada = silaba && p.length / silaba.length >= 3;
  if (!silaba && /\p{L}$/u.test(p)) miolo += '+';
  const antes = !risada && /^\p{L}/u.test(p) ? `(?<!${letra})` : '';
  const depois = !risada && /[\p{L}\p{M}]$/u.test(p) ? `(?!${letra})` : '';
  return new RegExp(antes + miolo + depois, 'u');
}

// Sinais por segundo (0..1) e candidatos a corte. Puro: recebe o que foi medido e devolve o que vale cortar.
// O comando momentos e a tela Momentos do app usam o mesmo cálculo.
export function acharCandidatos({ duration, heatmap, levels, chatTimes, subs, chapters, cfg, maxC, pre, post }) {
  const N = Math.ceil(duration);

  // ---------- sinais por segundo (0..1) ----------
  const signals = {};

  if (heatmap?.length) {
    const raw = new Float32Array(N);
    for (const h of heatmap) for (let s = Math.floor(h.start_time); s < Math.min(N, Math.ceil(h.end_time)); s++) raw[s] = h.value;
    const med = median([...raw]);
    signals.repetidos = raw.map((v) => Math.max(0, (v - med) / (1 - med || 1)));
  }

  if (levels?.db.length) {
    const perSec = new Float32Array(N).fill(-100);
    const k = Math.round(1 / levels.win);
    for (let i = 0; i < levels.db.length; i++) {
      const s = Math.floor(i / k);
      if (s < N) perSec[s] = Math.max(perSec[s], levels.db[i]);
    }
    signals.volume = robustZ(perSec, 4);
  }

  if (chatTimes?.length) {
    const cnt = new Float32Array(N);
    for (const t of chatTimes) if (t >= 0 && t < N) cnt[Math.floor(t)]++;
    signals.chat = robustZ(movingSum(cnt, 10), 4);
  }

  if (subs.lines.length) {
    const kw = new Float32Array(N);
    const keys = cfg.keywords.map(regexPalavra);
    for (const l of subs.lines) {
      const t = l.text.toLowerCase();
      const hits = keys.filter((k) => k.test(t)).length + (/[A-ZÁÉÍÓÚÃÕÇ]{4,}.*[!?]|!{2,}/.test(l.text) ? 1 : 0);
      if (!hits) continue;
      for (let s = Math.floor(l.start); s <= Math.min(N - 1, Math.ceil(l.end)); s++) kw[s] = Math.min(1, kw[s] + 0.5 * hits);
    }
    signals.reacao = kw;
  }

  const weights = { repetidos: 1.0, volume: 0.8, chat: 0.8, reacao: 0.5 };
  const names = Object.keys(signals);

  const combined = new Float32Array(N);
  for (const n of names) for (let s = 0; s < N; s++) combined[s] += weights[n] * signals[n][s];
  const smooth = movingAvg(combined, 7);

  // ---------- picos -> candidatos ----------
  const radius = Math.max(pre + post, 40);
  const taken = new Uint8Array(N);
  const cands = [];
  const order = [...smooth.keys()].sort((a, b) => smooth[b] - smooth[a]);
  for (const s of order) {
    if (cands.length >= maxC || smooth[s] <= 0.05) break;
    if (taken[s]) continue;
    for (let i = Math.max(0, s - radius); i < Math.min(N, s + radius); i++) taken[i] = 1;
    let start = Math.max(0, s - pre);
    let end = Math.min(duration, s + post);
    // alinhar com começo/fim de frase quando houver transcrição
    const ls = nearest(subs.lines.map((l) => l.start), start, 4);
    const le = nearest(subs.lines.map((l) => l.end), end, 4);
    if (ls != null) start = ls;
    if (le != null && le > start + 10) end = le;
    const why = names.filter((n) => avg(signals[n], start, end) > 0.15).map((n) => `${n} ${Math.round(100 * avg(signals[n], start, end))}%`);
    const text = subs.lines.filter((l) => l.end > start && l.start < end).map((l) => l.text).join(' ');
    const chap = chapters?.find((c) => s >= c.start_time && s < c.end_time)?.title;
    cands.push({ pico: s, start, end, score: +smooth[s].toFixed(3), sinais: why, capitulo: chap || null, trecho: text.slice(0, 280) });
  }
  cands.sort((a, b) => b.score - a.score);
  return { signals, names, smooth, cands };
}

export const momentos = entrada(async function momentos(args, ctx) {
  const cfg = ctx.config.momentos;
  const DATA = ctx.dados;
  const src = args._[0];
  if (!src) {
    falhar('Uso: node scripts/momentos.mjs <url|arquivo> [--audio] [--chat] [--subs arquivo.srt] [--max 12]');
  }
  const maxC = Number(args.max ?? cfg.max_candidates);
  const pre = Number(args.pre ?? cfg.pre);
  const post = Number(args.post ?? cfg.post);
  const rel = (p) => path.relative(ctx.base, p);

  let dir;
  let duration = 0;
  let title = '';
  let heatmap = null;
  let chapters = null;
  let subs = { lines: [], words: [] };
  let levels = null;
  let chatTimes = null;
  const notes = [];

  if (isUrl(src)) {
    const [info] = await ytInfo([src]);
    if (!info) falhar('Não consegui ler os dados da fonte.');
    title = info.title;
    duration = info.duration || 0;
    heatmap = info.heatmap || null;
    chapters = info.chapters || null;
    dir = ensureDir(path.join(DATA, 'momentos', `${platformOf(info)}_${info.id}`));
    fs.writeFileSync(path.join(dir, 'fonte.json'), JSON.stringify({ url: info.webpage_url || src, title, channel: info.channel || info.uploader, duration }, null, 2));

    const subFile = await downloadSubs(src, info, dir, args.lang);
    subs = parseSubs(subFile);
    const saved = path.join(DATA, 'transcricoes', `${platformOf(info)}_${info.id}.json3`);
    if (!subs.lines.length && fs.existsSync(saved)) subs = parseSubs(saved);
    if (!heatmap) notes.push('sem dados de "mais repetidos" (vídeo novo, curto ou com poucas views)');

    if (args.chat) {
      if (info.subtitles?.live_chat) {
        ctx.aviso('Baixando replay do chat (pode demorar em lives longas)...');
        await ytdlp(['--skip-download', '--write-subs', '--sub-langs', 'live_chat', '-o', path.join(dir, 'chat'), src]);
        const cf = fs.readdirSync(dir).find((n) => n.startsWith('chat.') && n.endsWith('.json'));
        if (cf) chatTimes = parseChat(path.join(dir, cf));
      } else notes.push('chat pedido, mas esse vídeo não tem replay de chat');
    }
    const needWhisper = args.whisper && !subs.lines.length;
    if (args.audio || needWhisper) {
      ctx.aviso('Baixando só o áudio...');
      await ytdlp(['-f', 'ba/b', '-o', path.join(dir, 'audio.%(ext)s'), src]);
      const af = fs.readdirSync(dir).find((n) => n.startsWith('audio.') && !n.endsWith('.part'));
      if (af) {
        levels = await audioLevels(path.join(dir, af));
        if (needWhisper) {
          ensureDir(path.dirname(saved));
          const r = await transcribe(path.join(dir, af), saved.replace(/\.json3$/, ''), { vad: 'low' });
          subs = parseSubs(r.json3);
          notes.push(`transcrição feita pelo Whisper (${r.lang}, ${r.seconds}s)`);
        }
      }
    } else if (!heatmap) notes.push('dica: rode com --audio para usar picos de volume');
    if (!subs.lines.length) notes.push(`sem legenda/transcrição${whisperAvailable() && !args.whisper ? ' — rode com --whisper para transcrever' : ''}`);
  } else {
    const file = path.resolve(src);
    if (!fs.existsSync(file)) {
      falhar(`Arquivo não encontrado: ${file}`);
    }
    title = path.basename(file);
    dir = ensureDir(path.join(DATA, 'momentos', 'local_' + slugify(path.parse(file).name)));
    fs.writeFileSync(path.join(dir, 'fonte.json'), JSON.stringify({ file, title }, null, 2));
    const pr = await probe(file);
    duration = pr.duration;
    ctx.aviso('Medindo volume do áudio...');
    if (pr.hasAudio) levels = await audioLevels(file);
    const p = path.parse(file);
    const subCand = args.subs ? [path.resolve(args.subs)] : ['.json3', '.srt', '.vtt'].map((e) => path.join(p.dir, p.name + e));
    const sf = subCand.find((f) => fs.existsSync(f));
    if (sf) subs = parseSubs(sf);
    else if (args.whisper && pr.hasAudio) {
      const r = await transcribe(file, path.join(p.dir, p.name), { vad: pr.duration > 600 ? 'low' : 'off' });
      subs = parseSubs(r.json3);
      notes.push(`transcrição feita pelo Whisper (${r.lang}, ${r.seconds}s) — salva ao lado do vídeo`);
    } else notes.push('sem transcrição (rode com --whisper, ou coloque um .srt com o mesmo nome do vídeo)');
  }

  if (!duration) {
    falhar('Não consegui descobrir a duração do vídeo.');
  }
  const { names, cands } = acharCandidatos({ duration, heatmap, levels, chatTimes, subs, chapters, cfg, maxC, pre, post });
  if (!names.length) notes.push('nenhum sinal automático disponível — use a transcrição/visão do vídeo para escolher');

  // Arquivo local: folha de 6 quadros por candidato (para avaliar visualmente sem transcrição)
  if (!isUrl(src) && args.frames) {
    for (const [i, c] of cands.entries()) {
      const img = path.join(dir, `candidato-${String(i + 1).padStart(2, '0')}.jpg`);
      const d = Math.max(1, c.end - c.start);
      await run(findBin('ffmpeg'), ['-y', '-v', 'error', '-ss', String(c.start), '-t', String(d), '-i', path.resolve(src), '-vf', `fps=6/${d},scale=480:-2,tile=3x2:padding=6:color=white`, '-frames:v', '1', img]);
      c.quadros = rel(img);
    }
  }

  let transcriptFile = null;
  if (subs.lines.length) transcriptFile = writeTranscript(subs.lines, path.join(dir, 'transcricao.txt'));
  fs.writeFileSync(path.join(dir, 'candidatos.json'), JSON.stringify({ fonte: src, title, duration, sinais: names, candidatos: cands }, null, 2));

  let md = `# Momentos: ${title}\n\nDuração ${fmtTime(duration)} · sinais usados: ${names.join(', ') || 'nenhum'}\n`;
  if (notes.length) md += notes.map((n) => `- ${n}`).join('\n') + '\n';
  md += `\n| # | início | fim | dur | score | sinais | trecho |\n|---|---|---|---|---|---|---|\n`;
  cands.forEach((c, i) => {
    md += `| ${i + 1} | ${fmtTime(c.start)} | ${fmtTime(c.end)} | ${Math.round(c.end - c.start)}s | ${c.score} | ${c.sinais.join(', ') || '-'} | ${(c.capitulo ? `[${c.capitulo}] ` : '') + c.trecho.replace(/\|/g, '/').slice(0, 140)}${c.quadros ? ` (${c.quadros})` : ''} |\n`;
  });
  md += `\nTranscrição completa: ${transcriptFile ? rel(transcriptFile) : '(nenhuma)'}\nCandidatos: ${rel(path.join(dir, 'candidatos.json'))}\n`;
  fs.writeFileSync(path.join(dir, 'momentos.md'), md);
  ctx.log(md);
  return { pasta: dir, titulo: title, duracao: duration, sinais: names, candidatos: cands, transcricao: transcriptFile, notas: notes };
});
