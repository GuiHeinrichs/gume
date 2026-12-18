// Fumaça do app empacotado (dist/win-unpacked, o mesmo conteúdo que o instalador copia): abre o Gume.exe com um
// perfil novo, confere que os ganchos de teste não existem, que o motor roda de resources/ (fora do .asar) e
// que uma prévia de verdade sai de um vídeo do computador.
// Uso: npm run empacotar && npm run test:instalado   ·   capturas em out/e2e/
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { _electron as electron } from 'playwright-core';
import { findBin } from '../../engine/nucleo/index.mjs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const exe = path.join(raiz, 'dist', 'win-unpacked', 'Gume.exe');
if (!fs.existsSync(exe)) throw new Error('Falta o app empacotado: rode npm run empacotar antes.');
const capturas = path.join(raiz, 'out', 'e2e');
fs.mkdirSync(capturas, { recursive: true });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-instalado-'));
const trabalho = path.join(tmp, 'trabalho');
const video = path.join(tmp, 'minha gravacao.mp4');
execFileSync(findBin('ffmpeg'), [
  '-y', '-v', 'error',
  '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=12',
  '-f', 'lavfi', '-i', 'sine=frequency=330:duration=12',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', video,
]);

const erros = [];
// GUME_E2E ligado de propósito: no app empacotado ele não pode abrir nenhum gancho de teste
const app = await electron.launch({ executablePath: exe, env: { ...process.env, GUME_PERFIL: path.join(tmp, 'perfil'), GUME_E2E: '1' } });
try {
  const janela = await app.firstWindow();
  janela.on('console', (m) => m.type() === 'error' && erros.push(m.text()));
  janela.on('pageerror', (e) => erros.push(String(e)));
  await janela.getByRole('heading', { level: 1, name: 'Onde o Gume guarda seu trabalho?' }).waitFor();

  const info = await janela.evaluate(() => window.gume.chamar('app:info'));
  assert.equal(info.empacotado, true);
  assert.equal(await app.evaluate(() => typeof globalThis.gumeTeste), 'undefined', 'sem ganchos de teste no app empacotado');
  // a política de conteúdo vale no app montado
  assert.ok(await janela.evaluate(() => !!document.querySelector('meta[http-equiv="Content-Security-Policy"]')));
  // o motor fica fora do .asar, em resources/
  const recursos = await app.evaluate(() => process.resourcesPath);
  for (const item of ['engine/processo.mjs', 'engine/py', 'assets', 'node_modules/playwright-core/package.json']) assert.ok(fs.existsSync(path.join(recursos, item)), item);

  await janela.getByLabel('Pasta de trabalho').fill(trabalho);
  await janela.getByRole('button', { name: 'Usar esta pasta' }).click();
  // o guia de primeiro acesso abre sozinho
  await janela.getByRole('dialog', { name: 'Deixe o Gume trabalhando sozinho' }).getByRole('button', { name: 'Agora não' }).click();
  await janela.getByRole('heading', { level: 1, name: 'Hoje' }).waitFor();

  // o diagnóstico vem do processo de tarefas (engine/processo.mjs rodando de resources/)
  const nav = janela.getByRole('navigation', { name: 'Seções' });
  await nav.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await janela.getByRole('tab', { name: 'Ferramentas' }).click();
  await janela.getByText('Renderiza os cortes').waitFor();
  const diagnostico = await janela.evaluate(() => window.gume.chamar('motor:diagnostico'));
  const ffmpeg = diagnostico.itens.find((i) => i.nome === 'ffmpeg');
  assert.ok(ffmpeg?.caminho, 'o motor empacotado acha o ffmpeg');

  // a tela do Assistente abre e começa uma conversa (sem chave, ele avisa em vez de quebrar)
  await nav.getByRole('button', { name: 'Assistente', exact: true }).click();
  await janela.getByRole('heading', { level: 1, name: 'Assistente' }).waitFor();
  await janela.getByText('O que vamos cortar?').waitFor();
  await janela.getByLabel('Pedido ao assistente').fill('oi');
  await janela.getByRole('button', { name: 'Enviar' }).click();
  await janela.getByRole('alert').getByText(/Guarde a chave em Ajustes/).waitFor();

  // um corte de gameplay própria, com prévia de verdade
  await nav.getByRole('button', { name: 'Corte', exact: true }).click();
  await janela.getByRole('button', { name: 'Novo corte' }).first().click();
  const novo = janela.getByRole('region', { name: 'Novo corte' });
  await novo.getByLabel('Arquivo de vídeo').fill(video);
  await novo.getByLabel('De quem é o vídeo').selectOption({ label: 'Gameplay própria' });
  await novo.getByRole('button', { name: 'Começar o corte' }).click();
  await janela.getByRole('heading', { level: 1, name: 'minha gravacao' }).waitFor();
  const trechos = janela.getByRole('region', { name: 'Trechos' });
  await trechos.getByRole('button', { name: /Trecho em/ }).click();
  await trechos.getByLabel('Início do trecho 1').fill('0:01');
  await trechos.getByLabel('Início do trecho 1').blur();
  await trechos.getByLabel('Fim do trecho 1').fill('0:06');
  await trechos.getByLabel('Fim do trecho 1').blur();
  await janela.getByLabel('Texto', { exact: true }).fill('TESTE DO APP INSTALADO');
  await janela.getByRole('button', { name: 'Renderizar prévia' }).click();
  await janela.getByText('Prévia pronta.').waitFor({ timeout: 180_000 });
  const dimensoes = await janela.locator('.palco-quadro video').evaluate(
    (v) =>
      new Promise((ok) => {
        const medir = () => ok([v.videoWidth, v.videoHeight, Math.round(v.duration)]);
        if (v.readyState >= 1) medir();
        else v.addEventListener('loadedmetadata', medir);
      }),
  );
  assert.deepEqual(dimensoes, [540, 960, 5]);
  await janela.screenshot({ path: path.join(capturas, 'instalado.png') });

  assert.deepEqual(erros, [], 'sem erros no console da interface');
  console.log(JSON.stringify({ ok: true, empacotado: info.empacotado, versao: info.versao, recursos }));
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
