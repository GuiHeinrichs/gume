#!/usr/bin/env node
// Grava o vídeo de lançamento (assets/video/lancamento.html) quadro a quadro, no Chrome da máquina e sem
// abrir janela, e gera:
//   out/video/gume.mp4      1920 × 1080, para as redes
//   docs/img/demo.mp4       1280 × 720, para o site (e o primeiro quadro dele, docs/img/demo.webp)
//   docs/img/demo.gif       800 px de largura, para o topo do README
// Uso: node scripts/video.mjs                    grava tudo (precisa do ffmpeg no PATH ou em GUME_FFMPEG)
//      node scripts/video.mjs --quadros 0,5.9,12 só salva esses instantes em out/video/quadros/, para conferir
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const em = (...p) => path.join(RAIZ, ...p);
const CHROME = process.env.GUME_CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const FFMPEG = process.env.GUME_FFMPEG || 'ffmpeg';
const FPS = 30;
const SAIDA = em('out', 'video');

function ffmpeg(args, entrada = 'ignore') {
  const p = spawn(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', ...args], { stdio: [entrada, 'inherit', 'inherit'] });
  const fim = new Promise((ok, falha) => {
    p.on('error', falha);
    p.on('close', (codigo) => (codigo === 0 ? ok() : falha(new Error(`ffmpeg terminou com código ${codigo}`))));
  });
  return { p, fim };
}

const navegador = await chromium.launch({ executablePath: CHROME, headless: true });
try {
  const pagina = await navegador.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  pagina.on('pageerror', (e) => {
    throw e;
  });
  await pagina.goto(pathToFileURL(em('assets', 'video', 'lancamento.html')).href);
  const duracao = await pagina.evaluate('window.gume.pronto.then(() => window.gume.DURACAO)');
  const fotografa = async (t) => {
    const base64 = await pagina.evaluate(`window.gume.quadro(${t}); document.getElementById('tela').toDataURL('image/png').split(',')[1]`);
    return Buffer.from(base64, 'base64');
  };

  const pedido = process.argv.indexOf('--quadros');
  if (pedido > 0) {
    const pasta = path.join(SAIDA, 'quadros');
    fs.mkdirSync(pasta, { recursive: true });
    for (const t of (process.argv[pedido + 1] ?? '0').split(',').map(Number)) {
      fs.writeFileSync(path.join(pasta, `${t.toFixed(2).padStart(5, '0')}.png`), await fotografa(t));
    }
    console.log(`Quadros em ${path.relative(RAIZ, pasta)}`);
  } else {
    fs.mkdirSync(SAIDA, { recursive: true });
    const mp4 = path.join(SAIDA, 'gume.mp4');
    const cor = ['-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
    const { p, fim } = ffmpeg(
      ['-f', 'image2pipe', '-c:v', 'png', '-framerate', String(FPS), '-i', '-', '-an', '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-c:v', 'libx264', '-crf', '16', '-preset', 'slow', ...cor, '-movflags', '+faststart', mp4],
      'pipe',
    );
    p.stdin.on('error', () => {}); // se o ffmpeg cair, quem conta é o `fim`
    const total = duracao * FPS;
    const gravar = async () => {
      for (let i = 0; i < total; i++) {
        if (!p.stdin.write(await fotografa(i / FPS))) await Promise.race([once(p.stdin, 'drain'), fim]);
        if (i % (FPS * 4) === 0) console.log(`Gravando: ${i / FPS} de ${duracao} s`);
      }
      p.stdin.end();
    };
    await Promise.all([gravar(), fim]);

    const web = em('docs', 'img', 'demo.mp4');
    const capa = em('docs', 'img', 'demo.webp');
    await ffmpeg(['-i', mp4, '-frames:v', '1', '-vf', 'scale=1280:-2', '-c:v', 'libwebp', '-quality', '86', capa]).fim;
    await ffmpeg(['-i', mp4, '-an', '-vf', 'scale=1280:-2', '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', ...cor, '-movflags', '+faststart', web]).fim;
    await ffmpeg([
      '-i', mp4,
      '-vf', 'fps=12,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
      em('docs', 'img', 'demo.gif'),
    ]).fim;
    for (const f of [mp4, web, capa, em('docs', 'img', 'demo.gif')]) {
      console.log(`${path.relative(RAIZ, f)}: ${(fs.statSync(f).size / 1e6).toFixed(1)} MB`);
    }
  }
} finally {
  await navegador.close();
}
