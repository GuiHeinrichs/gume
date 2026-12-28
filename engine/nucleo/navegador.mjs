// Chrome do robô de publicação: um Chrome normal (não o "Chrome for Testing"), com perfil próprio
// (ajuste publicar.perfil), aberto com porta de depuração local. O login é feito à mão uma vez e fica salvo no perfil.
// O Playwright só se conecta (connectOverCDP); ele não lança o navegador. Assim o Chrome
// não abre em modo "controlado por automação", e o login do TikTok continua funcionando.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { contexto, falhar, ensureDir } from './index.mjs';

// O Chrome dos ajustes; sem ajuste (ou se o caminho não existe mais), o instalado num dos lugares de sempre (para todos, ou só para o usuário).
export function acharChrome() {
  const escolhido = contexto().config.publicar?.chrome;
  if (escolhido && fs.existsSync(escolhido)) return escolhido;
  return (
    [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean)
      .map((p) => path.join(p, 'Google', 'Chrome', 'Application', 'chrome.exe'))
      .find((p) => fs.existsSync(p)) || null
  );
}

// Sem pasta escolhida, a sessão do TikTok fica no perfil local do Windows: fora da pasta de trabalho,
// que a pessoa pode compartilhar ou sincronizar.
const perfilPadrao = () => (process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Gume', 'chrome-tiktok') : '');

export function cfgPublicar() {
  const c = contexto().config.publicar || {};
  return {
    chrome: acharChrome() || c.chrome || '',
    perfil: c.perfil || perfilPadrao(),
    porta: Number(c.porta || 9333),
    pausa: c.pausa_entre_posts_s || [90, 180],
    agendar_min_minutos: Number(c.agendar_min_minutos || 20),
    upload_url: c.upload_url || 'https://www.tiktok.com/tiktokstudio/upload?from=webapp&lang=pt-BR',
  };
}

// Prints do formulário e imagem do QR de login.
export function pastaPublicar() {
  return path.join(contexto().dados, 'publicar');
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function portaAtiva(porta) {
  try {
    const r = await fetch(`http://127.0.0.1:${porta}/json/version`, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

// Abre (ou reaproveita) o Chrome do robô e conecta o Playwright nele.
export async function abrirNavegador(urlInicial = 'about:blank') {
  const { chrome, perfil, porta } = cfgPublicar();
  if (!(await portaAtiva(porta))) {
    if (!perfil) falhar('Perfil do Chrome de publicação não configurado (ajuste publicar.perfil: uma pasta só para a sessão do TikTok).');
    if (!fs.existsSync(chrome)) falhar(chrome ? `Chrome não encontrado em ${chrome} (ajuste publicar.chrome)` : 'Chrome não encontrado. Instale ' + contexto().comoInstalar + '.');
    ensureDir(perfil);
    const args = [
      `--user-data-dir=${perfil}`,
      `--remote-debugging-port=${porta}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--lang=pt-BR',
      '--window-size=1400,1000',
      urlInicial,
    ];
    spawn(chrome, args, { detached: true, stdio: 'ignore' }).unref();
    for (let i = 0; i < 60 && !(await portaAtiva(porta)); i++) await espera(500);
    if (!(await portaAtiva(porta))) falhar(`O Chrome abriu, mas não respondeu na porta ${porta}.`);
  }
  // só aqui: a linha de comando usa o resto do motor sem precisar do Playwright
  const { chromium } = await import('playwright-core');
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${porta}`);
  const context = browser.contexts()[0];
  return { browser, context };
}

// Logado no TikTok = cookie de sessão presente.
export async function logadoTikTok(context) {
  const cookies = await context.cookies('https://www.tiktok.com');
  return cookies.some((c) => c.name === 'sessionid' && c.value);
}

// Página já aberta do TikTok (reaproveita a aba) ou uma nova.
export async function abaTikTok(context) {
  const aberta = context.pages().find((p) => /tiktok\.com/.test(p.url()));
  return aberta || (await context.newPage());
}
