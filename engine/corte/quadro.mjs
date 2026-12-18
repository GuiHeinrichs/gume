// Extrai um quadro (sem redimensionar) com grade a cada 10%, para localizar webcam/HUD e definir a câmera do corte.
//
// args: _[0] url|arquivo · _[1] tempo
import fs from 'node:fs';
import path from 'node:path';
import { entrada, falhar, isUrl, ytdlp, run, findBin, probe, ensureDir, parseTime, slugify } from '../nucleo/index.mjs';

export const quadro = entrada(async function quadro(args, ctx) {
  const DATA = ctx.dados;
  const [src, tArg] = args._;
  const t = parseTime(tArg ?? 0);
  if (!src || Number.isNaN(t)) {
    falhar('Uso: node scripts/quadro.mjs <url|arquivo> <tempo>');
  }
  const dir = ensureDir(path.join(DATA, 'quadros'));
  let input = path.resolve(String(src));
  let seek = t;
  if (isUrl(src)) {
    // baixa 2s do trecho, com a mesma seleção de resolução do cortar.mjs, para as coordenadas baterem
    const tmp = path.join(dir, '_trecho.%(ext)s');
    for (const f of fs.readdirSync(dir)) if (f.startsWith('_trecho.')) fs.rmSync(path.join(dir, f));
    const r = await ytdlp(['-f', 'bv*', '-S', 'res:1080,fps', '--download-sections', `*${t}-${t + 2}`, '-o', tmp, src]);
    const f = fs.readdirSync(dir).find((n) => n.startsWith('_trecho.') && !n.endsWith('.part'));
    if (!f) {
      falhar('Não consegui baixar o trecho:\n' + r.stderr.split('\n').slice(-4).join('\n'));
    }
    input = path.join(dir, f);
    seek = 0;
  }
  const out = path.join(dir, `${slugify(isUrl(src) ? String(src).split(/[=/]/).pop() : path.parse(input).name)}_${Math.round(t)}s.jpg`);
  // Sempre em 1920 de largura (horizontal) ou 1080 (vertical): é o sistema de coordenadas que o cortar.mjs espera no --cam.
  const r = await run(findBin('ffmpeg'), ['-y', '-v', 'error', '-ss', String(seek), '-i', input, '-frames:v', '1', '-vf', "scale='if(gte(iw,ih),1920,1080)':-2,drawgrid=w=iw/10:h=ih/10:t=2:c=yellow@0.7", out]);
  if (isUrl(src)) fs.rmSync(input, { force: true });
  if (r.code !== 0) {
    falhar('ffmpeg falhou:\n' + r.stderr.split('\n').slice(-4).join('\n'));
  }
  const { width, height } = await probe(out);
  ctx.log(`Quadro: ${path.relative(ctx.base, out)} (${width}x${height})`);
  ctx.log(`Grade amarela a cada 10%: cada coluna = ${Math.round(width / 10)}px, cada linha = ${Math.round(height / 10)}px.`);
  ctx.log(`Para --cam use pixels deste tamanho: x,y,largura,altura.`);
  return { arquivo: out, largura: width, altura: height };
});
