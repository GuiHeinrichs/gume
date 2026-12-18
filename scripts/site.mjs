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
      resposta.writeHead(200, { 'content-type': TIPOS[path.extname(arquivo)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(dados);
    });
  })
  .listen(PORTA, '127.0.0.1', () => process.stdout.write(`Página do Gume em http://127.0.0.1:${PORTA}\n`));
