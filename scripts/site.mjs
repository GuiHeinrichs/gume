#!/usr/bin/env node
// Serve a página do projeto (docs/, a mesma pasta que o GitHub Pages publica) em http://127.0.0.1:4173
// para conferir antes de subir. Uso: node scripts/site.mjs [porta]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PASTA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const PORTA = Number(process.argv[2] || process.env.PORT || 4173);
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
};

http
  .createServer((pedido, resposta) => {
    const caminho = decodeURIComponent(new URL(pedido.url, 'http://x').pathname);
    let arquivo = path.join(PASTA, caminho);
    // nada fora de docs/
    if (arquivo !== PASTA && !arquivo.startsWith(PASTA + path.sep)) {
      resposta.writeHead(403).end();
      return;
    }
    if (fs.existsSync(arquivo) && fs.statSync(arquivo).isDirectory()) arquivo = path.join(arquivo, 'index.html');
    fs.readFile(arquivo, (erro, dados) => {
      if (erro) {
        resposta.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Não encontrado');
        return;
      }
      const cabecalhos = { 'content-type': TIPOS[path.extname(arquivo)] || 'application/octet-stream', 'cache-control': 'no-store', 'accept-ranges': 'bytes' };
      // um trecho do arquivo, como no GitHub Pages: o navegador precisa disso para avançar e voltar o vídeo
      const trecho = pedido.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
      if (trecho && Number(trecho[1]) < dados.length) {
        const inicio = Number(trecho[1]);
        const fim = Math.min(trecho[2] ? Number(trecho[2]) : Infinity, dados.length - 1);
        resposta.writeHead(206, { ...cabecalhos, 'content-range': `bytes ${inicio}-${fim}/${dados.length}` }).end(dados.subarray(inicio, fim + 1));
        return;
      }
      resposta.writeHead(200, cabecalhos).end(dados);
    });
  })
  .listen(PORTA, '127.0.0.1', () => process.stdout.write(`Página do Gume em http://127.0.0.1:${PORTA}\n`));
