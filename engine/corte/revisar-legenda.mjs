// Corrige a transcrição do Whisper de um corte e (opcional) renderiza de novo com os mesmos parâmetros.
// Trabalha sobre <pasta>/whisper.json3, gera <pasta>/legenda-revisada.json3 nos tempos do vídeo original.
//
// params: pasta · trocas [[de, para], ...] · remover [texto, ...] · render (refaz o corte com a legenda revisada)
// A busca ignora maiúsculas.
import fs from 'node:fs';
import path from 'node:path';
import { entrada, falhar, parseArgs } from '../nucleo/index.mjs';
import { cortar } from './index.mjs';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Aplica trocas e remoções a um whisper.json3 (tempos relativos ao início do trecho) e devolve
// o json3 revisado nos tempos do vídeo original (inicioS = início do trecho, em segundos).
export function revisarJson3(j, { trocas = [], remover = [], inicioS = 0 } = {}) {
  const alteracoes = [];
  const events = [];
  for (const ev of j.events) {
    const orig = ev.segs.map((s) => s.utf8).join('').replace(/\s+/g, ' ').trim();
    let text = orig;
    for (const [from, to] of trocas) text = text.replace(new RegExp(esc(from), 'gi'), to);
    for (const r of remover) text = text.replace(new RegExp(esc(r) + '[.,!?]*', 'gi'), '');
    text = text.replace(/\s+/g, ' ').trim();
    if (text !== orig) alteracoes.push({ de: orig, para: text });
    if (!text) continue;
    if (text === orig) {
      events.push(ev);
      continue;
    }
    // redistribui as palavras novas no intervalo de tempo das palavras originais do trecho
    const offs = ev.segs.map((s) => s.tOffsetMs || 0);
    const a = Math.min(...offs);
    const b = Math.max(...offs);
    const ws = text.split(' ');
    events.push({ ...ev, segs: ws.map((w, i) => ({ utf8: ' ' + w, tOffsetMs: Math.round(a + ((b - a) * i) / Math.max(ws.length - 1, 1)) })) });
  }
  const json3 = { ...j, events: events.map((ev) => ({ ...ev, tStartMs: ev.tStartMs + Math.round(inicioS * 1000) })) };
  return { json3, alteracoes };
}

export const revisarLegenda = entrada(async function revisarLegenda({ pasta, trocas = [], remover = [], render = false }, ctx) {
  const dir = path.resolve(pasta || '');
  const wfile = path.join(dir, 'whisper.json3');
  const cfile = path.join(dir, 'corte.json');
  if (!fs.existsSync(wfile) || !fs.existsSync(cfile)) {
    falhar('Precisa de whisper.json3 e corte.json na pasta (corte feito com --whisper).');
  }
  const corte = JSON.parse(fs.readFileSync(cfile, 'utf8'));
  const j = JSON.parse(fs.readFileSync(wfile, 'utf8'));

  const { json3, alteracoes } = revisarJson3(j, { trocas, remover, inicioS: corte.start });
  for (const a of alteracoes) ctx.log(`- "${a.de}"\n+ "${a.para}"`);
  const outFile = path.join(dir, 'legenda-revisada.json3');
  fs.writeFileSync(outFile, JSON.stringify(json3));
  ctx.log(`${alteracoes.length} trecho(s) alterado(s). Legenda revisada: ${path.relative(ctx.base, outFile)}`);

  let novoCorte = null;
  if (render) {
    // mesmos parâmetros do corte original, trocando a fonte da legenda
    const argv = [];
    for (let i = 0; i < corte.argv.length; i++) {
      const a = corte.argv[i];
      if (a === '--whisper') continue;
      if (a === '--subs' || a === '--subs-corte') {
        i++;
        continue;
      }
      argv.push(a);
    }
    argv.push('--subs', outFile);
    fs.rmSync(path.join(dir, 'post.md'), { force: true });
    novoCorte = await cortar(parseArgs(argv), { ...ctx, argv });
  }
  return { arquivo: outFile, alteracoes, corte: novoCorte };
});
