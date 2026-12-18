#!/usr/bin/env node
// Gera as artes da marca a partir de assets/marca/gume.svg: ícone do app e do instalador (build/icon.ico,
// build/icon.png), artes do instalador NSIS (barra lateral e cabeçalho, BMP 24 bits) e os PNGs da janela.
// Uso: node scripts/marca.mjs   (desenha no Chrome da máquina, sem abrir janela)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const em = (...p) => path.join(RAIZ, ...p);
const SVG = fs.readFileSync(em('assets', 'marca', 'gume.svg'), 'utf8');
const CHROME = process.env.GUME_CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

// ---------- formatos ----------

/** BMP 24 bits (o que o NSIS aceita nas artes do assistente), linhas de baixo para cima. */
function bmp24(largura, altura, rgba) {
  const linha = Math.ceil((largura * 3) / 4) * 4;
  const dados = Buffer.alloc(linha * altura);
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const o = (y * largura + x) * 4;
      const d = (altura - 1 - y) * linha + x * 3;
      dados[d] = rgba[o + 2];
      dados[d + 1] = rgba[o + 1];
      dados[d + 2] = rgba[o];
    }
  }
  const cab = Buffer.alloc(54);
  cab.write('BM', 0);
  cab.writeUInt32LE(54 + dados.length, 2);
  cab.writeUInt32LE(54, 10);
  cab.writeUInt32LE(40, 14);
  cab.writeInt32LE(largura, 18);
  cab.writeInt32LE(altura, 22);
  cab.writeUInt16LE(1, 26);
  cab.writeUInt16LE(24, 28);
  cab.writeUInt32LE(dados.length, 34);
  cab.writeInt32LE(2835, 38);
  cab.writeInt32LE(2835, 42);
  return Buffer.concat([cab, dados]);
}

/** Imagem de um ícone em DIB 32 bits com máscara (o formato clássico, que NSIS e rcedit leem). */
function dib32(lado, rgba) {
  const cab = Buffer.alloc(40);
  cab.writeUInt32LE(40, 0);
  cab.writeInt32LE(lado, 4);
  cab.writeInt32LE(lado * 2, 8);
  cab.writeUInt16LE(1, 12);
  cab.writeUInt16LE(32, 14);
  const cor = Buffer.alloc(lado * lado * 4);
  for (let y = 0; y < lado; y++) {
    for (let x = 0; x < lado; x++) {
      const o = (y * lado + x) * 4;
      const d = ((lado - 1 - y) * lado + x) * 4;
      cor[d] = rgba[o + 2];
      cor[d + 1] = rgba[o + 1];
      cor[d + 2] = rgba[o];
      cor[d + 3] = rgba[o + 3];
    }
  }
  const linhaMascara = Math.ceil(lado / 32) * 4;
  const mascara = Buffer.alloc(linhaMascara * lado); // tudo 0: a transparência vem do alfa
  cab.writeUInt32LE(cor.length + mascara.length, 20);
  return Buffer.concat([cab, cor, mascara]);
}

/** ICO com várias resoluções: DIB até 128 px, PNG em 256 px. */
function ico(imagens) {
  const cab = Buffer.alloc(6 + 16 * imagens.length);
  cab.writeUInt16LE(0, 0);
  cab.writeUInt16LE(1, 2);
  cab.writeUInt16LE(imagens.length, 4);
  let deslocamento = cab.length;
  imagens.forEach((im, i) => {
    const e = 6 + i * 16;
    cab.writeUInt8(im.lado >= 256 ? 0 : im.lado, e);
    cab.writeUInt8(im.lado >= 256 ? 0 : im.lado, e + 1);
    cab.writeUInt16LE(1, e + 4);
    cab.writeUInt16LE(32, e + 6);
    cab.writeUInt32LE(im.dados.length, e + 8);
    cab.writeUInt32LE(deslocamento, e + 12);
    deslocamento += im.dados.length;
  });
  return Buffer.concat([cab, ...imagens.map((im) => im.dados)]);
}

// ---------- desenho ----------

const navegador = await chromium.launch({ executablePath: CHROME, headless: true });
const pagina = await navegador.newPage();
await pagina.setContent('<!doctype html><html><body style="margin:0"></body></html>');

/** Desenha um SVG (texto) num canvas do tamanho pedido e devolve { png, rgba }. */
async function desenhar(svg, largura, altura) {
  const r = await pagina.evaluate(
    async ({ svg, largura, altura }) => {
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await img.decode();
      const c = document.createElement('canvas');
      c.width = largura;
      c.height = altura;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, largura, altura);
      const px = g.getImageData(0, 0, largura, altura).data;
      let bin = '';
      for (let i = 0; i < px.length; i += 0x8000) bin += String.fromCharCode(...px.subarray(i, i + 0x8000));
      return { png: c.toDataURL('image/png').split(',')[1], rgba: btoa(bin) };
    },
    { svg, largura, altura },
  );
  return { png: Buffer.from(r.png, 'base64'), rgba: Buffer.from(r.rgba, 'base64') };
}

const SIMBOLO = SVG.replace(/^[\s\S]*?<g /, '<g ').replace(/<\/svg>\s*$/, '');
const FONTE = "font-family:'Segoe UI Variable Display','Segoe UI',sans-serif";

// barra lateral do assistente (164 × 314): índigo, o símbolo grande e o nome
const lateral = `<svg xmlns="http://www.w3.org/2000/svg" width="164" height="314" viewBox="0 0 164 314">
  <defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6A68EC"/><stop offset="1" stop-color="#3B39B0"/></linearGradient></defs>
  <rect width="164" height="314" fill="url(#f)"/>
  <circle cx="150" cy="40" r="70" fill="#fff" opacity="0.06"/>
  <circle cx="10" cy="300" r="60" fill="#fff" opacity="0.05"/>
  <g transform="translate(14 56) scale(1.45)">${SIMBOLO}</g>
  <text x="24" y="232" fill="#fff" style="${FONTE};font-size:34px;font-weight:700;letter-spacing:-0.5px">Gume</text>
  <text x="25" y="256" fill="#fff" opacity="0.78" style="${FONTE};font-size:12px">Cortes para o TikTok</text>
</svg>`;

// cabeçalho das páginas internas (150 × 57, à direita): fundo branco, ícone e nome
const cabecalho = `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="57" viewBox="0 0 150 57">
  <rect width="150" height="57" fill="#fff"/>
  <g transform="translate(58 10) scale(0.385)">${SVG.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')}</g>
  <text x="98" y="35" fill="#1C1C1E" style="${FONTE};font-size:17px;font-weight:700">Gume</text>
</svg>`;

fs.mkdirSync(em('build'), { recursive: true });
fs.mkdirSync(em('assets', 'marca'), { recursive: true });

const imagens = [];
for (const lado of [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
  const { png, rgba } = await desenhar(SVG, lado, lado);
  imagens.push({ lado, dados: lado >= 256 ? png : dib32(lado, rgba) });
}
fs.writeFileSync(em('build', 'icon.ico'), ico(imagens));
for (const lado of [512, 1024]) fs.writeFileSync(em(lado === 1024 ? 'build' : 'assets', ...(lado === 1024 ? ['icon.png'] : ['marca', 'icone-512.png'])), (await desenhar(SVG, lado, lado)).png);
fs.writeFileSync(em('assets', 'marca', 'icone-256.png'), (await desenhar(SVG, 256, 256)).png);

const l = await desenhar(lateral, 164, 314);
fs.writeFileSync(em('build', 'installerSidebar.bmp'), bmp24(164, 314, l.rgba));
fs.writeFileSync(em('build', 'uninstallerSidebar.bmp'), bmp24(164, 314, l.rgba));
fs.writeFileSync(em('build', 'installerSidebar.png'), l.png);
const c = await desenhar(cabecalho, 150, 57);
fs.writeFileSync(em('build', 'installerHeader.bmp'), bmp24(150, 57, c.rgba));
fs.writeFileSync(em('build', 'installerHeader.png'), c.png);

await navegador.close();
console.log('Marca gerada: build/icon.ico, build/icon.png, build/installerSidebar.bmp, build/installerHeader.bmp, assets/marca/icone-*.png');
