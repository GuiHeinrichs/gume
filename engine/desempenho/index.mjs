// Lê os números dos posts da conta no TikTok Studio (views, curtidas, comentários...), pelo Chrome do robô.
// Grava <dados>/desempenho/<data>_itens.json (e, com bruto, as respostas cruas da API, para remapear).
//
// args: bruto
import fs from 'node:fs';
import path from 'node:path';
import { entrada, falhar, ensureDir } from '../nucleo/index.mjs';
import { abrirNavegador, logadoTikTok } from '../nucleo/navegador.mjs';

export const desempenho = entrada(async function desempenho(args, ctx) {
  const DATA = ctx.dados;
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const PASTA = path.join(DATA, 'desempenho');
  ensureDir(PASTA);

  const { browser, context } = await abrirNavegador();
  if (!(await logadoTikTok(context))) {
    await browser.close();
    falhar('Não está logado no TikTok. Rode: node scripts/publicar.mjs --login');
  }

  const page = await context.newPage();
  const brutas = [];
  const itens = new Map();

  // Procura, em qualquer resposta JSON, objetos com cara de post (id + estatísticas).
  function garimpar(o, url) {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach((x) => garimpar(x, url));
    const id = o.item_id || o.aweme_id || o.id;
    const st = o.stats || o.statistics || o.statsV2;
    const temNumeros = st || o.play_count !== undefined || o.vv !== undefined || o.video_views !== undefined;
    if (id && /^\d{15,}$/.test(String(id)) && temNumeros) {
      const ant = itens.get(String(id)) || {};
      itens.set(String(id), { ...ant, ...o, _url: url });
    }
    for (const v of Object.values(o)) garimpar(v, url);
  }

  page.on('response', async (resp) => {
    const url = resp.url();
    if (!/tiktok\.com/.test(url)) return;
    const ct = resp.headers()['content-type'] || '';
    if (!/json/.test(ct)) return;
    try {
      const j = await resp.json();
      if (args.bruto) brutas.push({ url, j });
      garimpar(j, url);
    } catch {}
  });

  await page.goto('https://www.tiktok.com/tiktokstudio/content?lang=pt-BR', { waitUntil: 'domcontentloaded' });
  await espera(8000);
  // rola a lista para carregar tudo
  let antes = -1;
  for (let i = 0; i < 15 && itens.size !== antes; i++) {
    antes = itens.size;
    await page.mouse.move(700, 600);
    await page.mouse.wheel(0, 4000);
    await page.evaluate(() => document.querySelectorAll('*').forEach((e) => { if (e.scrollHeight > e.clientHeight + 200) e.scrollTop = e.scrollHeight; }));
    await espera(2500);
  }

  const texto = await page.locator('body').innerText().catch(() => '');
  const hoje = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(path.join(PASTA, `${hoje}_pagina.txt`), texto);
  await page.screenshot({ path: path.join(PASTA, `${hoje}_pagina.png`), fullPage: true }).catch(() => {});
  if (args.bruto) fs.writeFileSync(path.join(PASTA, `${hoje}_bruto.json`), JSON.stringify(brutas, null, 1));
  fs.writeFileSync(path.join(PASTA, `${hoje}_itens.json`), JSON.stringify([...itens.values()], null, 1));
  ctx.log(`itens com números: ${itens.size} · respostas JSON: ${brutas.length} · texto da página: ${texto.length} caracteres`);
  await page.close();
  await browser.close();
  return { arquivo: path.join(PASTA, `${hoje}_itens.json`), itens: [...itens.values()] };
});
