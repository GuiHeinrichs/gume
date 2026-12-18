// Baixa só um trecho de um vídeo longo para <dados>/fontes/<nome>.mp4 (sem recomprimir, até 4K).
//
// args: _ = url, início, fim, nome · max-res
import fs from 'node:fs';
import path from 'node:path';
import { entrada, falhar, parseTime, ensureDir, ytdlp } from '../nucleo/index.mjs';

export const baixarTrecho = entrada(async function baixarTrecho(args, ctx) {
  const DATA = ctx.dados;
  const [url, ini, fim, nome] = args._;
  if (!url || !ini || !fim || !nome) {
    falhar('Uso: node scripts/baixar-trecho.mjs "<url>" <início> <fim> <nome> [--max-res 2160]');
  }
  const dir = ensureDir(path.join(DATA, 'fontes'));
  const out = path.join(dir, `${nome}.mp4`);
  if (fs.existsSync(out)) {
    ctx.log(`já existe: ${out}`);
    return { arquivo: out, existia: true };
  }
  const r = await ytdlp([
    '-f', 'bv*+ba/b', '-S', `res:${Number(args['max-res'] ?? 2160)},fps`, '--merge-output-format', 'mp4',
    '--download-sections', `*${parseTime(ini)}-${parseTime(fim)}`,
    '-o', path.join(dir, `${nome}.%(ext)s`), url,
  ]);
  if (!fs.existsSync(out)) {
    falhar('Falha ao baixar:\n' + (r.stderr || '').split('\n').slice(-6).join('\n'));
  }
  ctx.log(`${out} (${(fs.statSync(out).size / 1e6).toFixed(0)} MB)`);
  return { arquivo: out, existia: false };
});
