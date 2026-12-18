// Transcreve qualquer fonte com Whisper (GPU), com tempo por palavra.
// - Arquivo local: grava <nome>.json3 e <nome>.srt AO LADO do vídeo (momentos/cortar acham sozinhos).
// - URL (TikTok, Twitch, YouTube sem legenda...): grava em <dados>/transcricoes/<plataforma>_<id>.json3/.srt.
//
// args: _[0] arquivo|url · lang · model · vad off|low · cpu
import fs from 'node:fs';
import path from 'node:path';
import { entrada, falhar, isUrl, ytInfo, ytdlp, probe, ensureDir, parseSubs, writeTranscript, platformOf } from '../nucleo/index.mjs';
import { transcribe } from '../nucleo/whisper.mjs';

export const transcrever = entrada(async function transcrever(args, ctx) {
  const DATA = ctx.dados;
  const src = args._[0];
  if (!src) {
    falhar('Uso: node scripts/transcrever.mjs <arquivo|url> [--lang pt] [--vad off|low]');
  }

  let input;
  let outBase;
  let cleanup = null;
  if (isUrl(src)) {
    const [info] = await ytInfo([src]);
    if (!info) falhar('Não consegui ler os dados da fonte.');
    const dir = ensureDir(path.join(DATA, 'transcricoes'));
    outBase = path.join(dir, `${platformOf(info)}_${info.id}`);
    ctx.aviso('Baixando áudio...');
    await ytdlp(['-f', 'ba/b', '-o', outBase + '.audio.%(ext)s', src]);
    const f = fs.readdirSync(dir).find((n) => n.startsWith(path.basename(outBase) + '.audio.') && !n.endsWith('.part'));
    if (!f) {
      falhar('Não consegui baixar o áudio.');
    }
    input = path.join(dir, f);
    cleanup = input;
  } else {
    input = path.resolve(src);
    if (!fs.existsSync(input)) {
      falhar(`Arquivo não encontrado: ${input}`);
    }
    const p = path.parse(input);
    outBase = path.join(p.dir, p.name);
  }

  const { duration } = await probe(input);
  const vad = args.vad && args.vad !== true ? args.vad : duration > 600 ? 'low' : 'off';
  ctx.aviso(`Transcrevendo ${Math.round(duration)}s (filtro de voz: ${vad})...`);
  const r = await transcribe(input, outBase, { lang: args.lang, model: args.model, cpu: args.cpu, vad });
  if (cleanup) fs.rmSync(cleanup, { force: true });

  const subs = parseSubs(r.json3);
  const txt = writeTranscript(subs.lines, outBase + '.txt');
  const rel = (p) => path.relative(ctx.base, p);
  ctx.log(`Transcrição pronta (${r.lang}, ${r.segments} falas, ${r.seconds}s em ${r.device}).`);
  ctx.log(`- Legenda com tempo por palavra: ${rel(r.json3)}`);
  ctx.log(`- SRT: ${rel(r.srt)}`);
  ctx.log(`- Texto com tempo: ${rel(txt)}`);
  return { json3: r.json3, srt: r.srt, texto: txt, idioma: r.lang, falas: r.segments };
});
