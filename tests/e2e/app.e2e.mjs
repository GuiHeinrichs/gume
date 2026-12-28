// Abre o app montado (out/) com um perfil novo e percorre o app de ponta a ponta:
// boas-vindas → pasta de trabalho → importação de uma mesa de cortes de teste → Hoje, Criadores e Ajustes →
// editor de corte (fonte local, prévia de verdade, render, sugestões com uma IA de mentira, cancelamento) →
// Momentos (análise de um vídeo com estouros de volume e legenda ao lado, opinião da IA, envio ao editor) →
// Fila e Desempenho (horário, trava de direitos, envio e leitura da conta com um Publicador de mentira) →
// Radar (fontes, virais e raio-X gravados pelo gancho de teste, leitura e pautas com a IA de mentira) →
// Assistente (um pedido completo com a API roteirizada e as ferramentas de verdade, confirmação de publicar, Parar).
// Uso: npm run test:e2e   (monta o app antes)   ·   capturas em out/e2e/
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { _electron as electron } from 'playwright-core';
import { findBin } from '../../engine/nucleo/index.mjs';
import { montarMesa } from '../apoio/mesa-de-teste.mjs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const capturas = path.join(raiz, 'out', 'e2e');
fs.mkdirSync(capturas, { recursive: true });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-e2e-'));
const perfil = path.join(tmp, 'perfil');
const trabalho = path.join(tmp, 'trabalho');
const semanaQueVem = new Date(Date.now() + 7 * 86400000);
const dois = (n) => String(n).padStart(2, '0');
const mesa = montarMesa(path.join(tmp, 'mesa'), { agendadoPara: `${semanaQueVem.getFullYear()}-${dois(semanaQueVem.getMonth() + 1)}-${dois(semanaQueVem.getDate())} 9:00` });

// Um vídeo de verdade para o editor: 20 s, 1920 × 1080, com som.
const video = path.join(tmp, 'gravacao de teste.mp4');
execFileSync(findBin('ffmpeg'), [
  '-y', '-v', 'error',
  '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30:duration=20',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=20',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', video,
]);

// Um vídeo "longo" para a tela Momentos: 2 min quase em silêncio, com dois estouros de volume (aos 30 s e aos 80 s)
// e uma legenda ao lado, que faz o papel da transcrição.
const live = path.join(tmp, 'live de teste.mp4');
execFileSync(findBin('ffmpeg'), [
  '-y', '-v', 'error',
  '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=10:duration=120',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=120',
  '-af', "volume='if(between(t,30,33)+between(t,80,83),1,0.01)':eval=frame",
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', live,
]);
const fala = (n, de, ate, texto) => `${n}\n00:${de} --> 00:${ate}\n${texto}\n`;
fs.writeFileSync(
  live.replace(/\.mp4$/, '.srt'),
  [
    fala(1, '00:09,000', '00:12,000', 'bora pro assalto'),
    fala(2, '00:29,000', '00:33,000', 'MEU DEUS mano olha isso!!'),
    fala(3, '00:44,000', '00:46,000', 'deu ruim'),
    fala(4, '00:59,500', '01:02,000', 'agora a fuga'),
    fala(5, '01:19,000', '01:23,000', 'não acredito kkkk'),
    fala(6, '01:34,000', '01:36,500', 'acabou'),
  ].join('\n'),
);

const erros = [];
async function abrir() {
  const app = await electron.launch({ args: ['.'], cwd: raiz, env: { ...process.env, GUME_PERFIL: perfil, GUME_E2E: '1' }, colorScheme: null });
  const janela = await app.firstWindow();
  janela.on('console', (m) => m.type() === 'error' && erros.push(m.text()));
  janela.on('pageerror', (e) => erros.push(String(e)));
  return { app, janela };
}
const foto = (janela, nome) => janela.screenshot({ path: path.join(capturas, `${nome}.png`), animations: 'disabled' });

let { app, janela } = await abrir();
try {
  // ---------- Boas-vindas ----------
  await janela.getByRole('heading', { level: 1, name: 'Onde o Gume guarda seu trabalho?' }).waitFor();
  assert.equal(await janela.title(), 'Gume');
  await foto(janela, 'boas-vindas');

  // A interface não tem acesso a Node; só enxerga a ponte, e só os canais do contrato.
  const ambiente = await janela.evaluate(() => ({
    require: typeof globalThis.require,
    process: typeof globalThis.process,
    ponte: Object.keys(window.gume ?? {}),
  }));
  assert.deepEqual(ambiente, { require: 'undefined', process: 'undefined', ponte: ['chamar', 'aoEvento'] });
  await assert.rejects(janela.evaluate(() => window.gume.chamar('canal:inventado')), /fora do contrato/);
  // Sem pasta de trabalho, o que depende do banco recusa com uma mensagem clara.
  await assert.rejects(janela.evaluate(() => window.gume.chamar('criadores:listar')), /Escolha a pasta de trabalho/);
  // O processo principal valida o formato do pedido.
  await assert.rejects(janela.evaluate(() => window.gume.chamar('pasta:definir', { pasta: 42 })), /pasta/);

  await janela.getByLabel('Pasta de trabalho').fill(trabalho);
  await janela.getByRole('button', { name: 'Usar esta pasta' }).click();

  // ---------- Guia de primeiro acesso ----------
  const guia = janela.getByRole('dialog', { name: 'Deixe o Gume trabalhando sozinho' });
  await guia.waitFor();
  await guia.getByText(/\d de 8 prontos/).waitFor();
  await guia.getByText('Nenhuma chave guardada').waitFor();
  await guia.getByText('Nenhuma fonte configurada').waitFor();
  // os interruptores do automático gravam na hora
  await guia.getByRole('switch', { name: /Ler os números todo dia/ }).check();
  await janela.waitForFunction(async () => (await window.gume.chamar('desempenho:abrir')).automatica === true);
  await guia.getByRole('switch', { name: /Fila publica sozinha/ }).check();
  await janela.waitForFunction(async () => (await window.gume.chamar('fila:abrir')).modo === 'auto');
  await foto(janela, 'guia');
  await guia.getByRole('switch', { name: /Ler os números todo dia/ }).uncheck();
  await guia.getByRole('switch', { name: /Fila publica sozinha/ }).uncheck();
  await janela.waitForFunction(async () => (await window.gume.chamar('fila:abrir')).modo === 'revisao');
  // um item que falta leva direto para o lugar certo dos Ajustes
  await guia.getByRole('button', { name: 'Guardar a chave' }).click();
  await janela.getByRole('heading', { level: 1, name: 'Ajustes' }).waitFor();
  assert.equal(await janela.getByRole('tab', { name: 'Inteligência artificial' }).getAttribute('aria-selected'), 'true');
  assert.equal(await janela.locator('dialog[open]').count(), 0, 'o guia fecha ao ir resolver um item');
  // e dá para abrir de novo pelos Ajustes
  await janela.getByRole('tab', { name: 'Geral' }).click();
  await janela.getByRole('button', { name: 'Abrir o guia' }).click();
  await guia.getByRole('button', { name: 'Agora não' }).click();
  await janela.getByRole('navigation', { name: 'Seções' }).getByRole('button', { name: 'Hoje', exact: true }).click();

  // ---------- Hoje, ainda vazio ----------
  await janela.getByRole('heading', { level: 1, name: 'Hoje' }).waitFor();
  await janela.getByRole('heading', { name: 'Nenhum corte no app ainda' }).waitFor();
  assert.ok(fs.existsSync(path.join(trabalho, 'gume.db')), 'o banco nasce na pasta de trabalho');
  for (const sub of ['cortes', 'fontes', 'dados', 'cache']) assert.ok(fs.existsSync(path.join(trabalho, sub)));

  const nav = janela.getByRole('navigation', { name: 'Seções' });
  const rotulos = await nav.locator('.nv-rotulo').allTextContents();
  assert.deepEqual(rotulos, ['Hoje', 'Assistente', 'Radar', 'Momentos', 'Corte', 'Fila', 'Conta', 'Desempenho', 'Criadores', 'Regras', 'Ajustes']);
  for (const rotulo of rotulos) {
    await nav.getByRole('button', { name: rotulo, exact: true }).click();
    await janela.getByRole('heading', { level: 1, name: rotulo, exact: true }).waitFor();
  }
  // barra recolhida: só os ícones, mas cada seção continua com o nome (para o leitor de tela e como dica)
  const larguraDaBarra = () => janela.locator('.lateral').evaluate((el) => Math.round(el.getBoundingClientRect().width));
  assert.equal(await larguraDaBarra(), 244);
  await janela.getByRole('button', { name: 'Recolher a barra lateral' }).click();
  await janela.waitForFunction(() => Math.round(document.querySelector('.lateral').getBoundingClientRect().width) === 84);
  assert.equal(await nav.getByRole('button', { name: 'Fila', exact: true }).getAttribute('title'), 'Fila');
  await nav.getByRole('button', { name: 'Hoje', exact: true }).click();
  await janela.getByRole('heading', { level: 1, name: 'Hoje', exact: true }).waitFor();
  await foto(janela, 'lateral-recolhida');
  await janela.keyboard.press('Control+b');
  await janela.waitForFunction(() => Math.round(document.querySelector('.lateral').getBoundingClientRect().width) === 244);
  await nav.getByRole('button', { name: 'Ajustes', exact: true }).click();

  // ---------- Ajustes: motor, ferramentas e importação ----------
  await janela.getByRole('tab', { name: 'Ferramentas' }).click();
  await janela.getByText('Renderiza os cortes').waitFor(); // o diagnóstico veio do processo de tarefas
  const info = await janela.evaluate(() => window.gume.chamar('app:info'));
  assert.match(info.sqlite ?? '', /^\d+\.\d+/, 'node:sqlite disponível no Electron');
  assert.equal(info.pastaPerfil, perfil);

  await janela.getByRole('tab', { name: 'Avançado' }).click();
  await janela.getByLabel('Pasta da mesa de cortes').fill(mesa);
  await janela.getByRole('button', { name: 'Importar', exact: true }).click();
  await janela.getByText('5 novos · 0 atualizados').waitFor();
  await janela.getByText('1 corte ficou sem criador (sai sem crédito na legenda).').waitFor();
  await janela.getByText('completados com o config.json').waitFor();

  // os caminhos do config.json importado aparecem para edição, e uma mudança é guardada
  await nav.getByRole('button', { name: 'Hoje', exact: true }).click();
  await nav.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await janela.getByRole('tab', { name: 'Ferramentas' }).click();
  // o que falta já vem com o caminho aberto para corrigir; o que foi encontrado fica numa linha só
  await janela.locator('#ferramenta-whisperPython').waitFor();
  assert.equal(await janela.locator('#ferramenta-whisperPython').inputValue(), 'D:\\whisper\\python.exe');
  await janela.getByText(/Falta encontrar: .*Whisper/).waitFor();
  // o que falta tem instalação num clique (aqui só se confere o botão: instalar mexeria na máquina); a dublagem é opcional
  assert.equal(await janela.getByRole('button', { name: 'Instalar o que falta' }).isEnabled(), true);
  assert.doesNotMatch(await janela.locator('.ferramentas-resumo strong').innerText(), /Dublagem/);
  await foto(janela, 'ferramentas');
  assert.equal(await janela.locator('#ferramenta-ffmpeg').count(), 0);
  await janela.getByRole('button', { name: 'Alterar o caminho de ffmpeg' }).click();
  await janela.locator('#ferramenta-ffmpeg').waitFor();
  await janela.getByText('Opções avançadas').click();
  await janela.locator('#detalhe-whisperModelo').fill('large-v3');
  await janela.getByRole('button', { name: 'Salvar ferramentas' }).click();
  await janela.getByText('Ferramentas salvas.').waitFor();
  const ferramentas = await janela.evaluate(() => window.gume.chamar('ajustes:ferramentas'));
  assert.equal(ferramentas.whisperModelo, 'large-v3');
  assert.equal(ferramentas.chromePerfil, 'D:\\perfil', 'o resto do config continua lá');

  // a chave da IA: sem chave, nada a testar; o estado nunca devolve a chave
  const ia = await janela.evaluate(() => window.gume.chamar('ia:estado'));
  assert.deepEqual({ temChave: ia.temChave, final: ia.final, modelo: ia.modelo }, { temChave: false, final: null, modelo: 'claude-opus-5-5' });
  await janela.getByRole('tab', { name: 'Inteligência artificial' }).click();
  await janela.getByText('Nenhuma chave guardada.').waitFor();
  await janela.getByLabel('Modelo', { exact: true }).scrollIntoViewIfNeeded();
  await foto(janela, 'ajustes');

  // ---------- Hoje com dados ----------
  await nav.getByRole('button', { name: 'Hoje', exact: true }).click();
  const etapas = janela.getByRole('region', { name: 'Etapas' });
  await etapas.waitFor();
  const numeros = await etapas.getByRole('button').evaluateAll((bs) => bs.map((b) => b.innerText.replace(/\s+/g, ' ').trim()));
  assert.deepEqual(numeros, ['3 Corte prontos, sem horário', '1 Fila com horário à frente', '1 Desempenho posts no ar']);
  // sem trava de permissão: o corte do alanzoka e o sem criador também estão prontos
  await janela.getByRole('heading', { name: '3 cortes prontos estão sem horário' }).waitFor();
  const vistos = janela.getByRole('region', { name: 'Mais vistos' });
  await vistos.getByText('ELE SÓ QUERIA O CARRO DO UBER').waitFor();
  await vistos.getByText('1.600').waitFor();
  // a miniatura vem do disco pelo protocolo do app
  const miniatura = vistos.locator('img.mini');
  await assert.doesNotReject(janela.waitForFunction((img) => img.complete && img.naturalWidth > 0, await miniatura.elementHandle()));
  assert.match(await miniatura.getAttribute('src'), /^gume-media:\/\/corte\/\d+\/previa\.jpg$/);
  // o protocolo não serve outros arquivos da pasta do corte
  const src = await miniatura.getAttribute('src');
  const status = (url) => app.evaluate(async ({ net }, u) => (await net.fetch(u)).status, url);
  assert.equal(await status(src), 200);
  assert.equal(await status(src.replace('previa.jpg', 'post.md')), 404);
  assert.equal(await status(src.replace('previa.jpg', '..%2Fpost.md')), 404);
  assert.equal(await status('gume-media://corte/999999/previa.jpg'), 404);
  await foto(janela, 'hoje');

  // o painel tem mais blocos, e a pessoa arruma: esconder, trazer de volta e trocar a ordem
  await janela.getByRole('region', { name: 'Desempenho da conta' }).getByText('views somadas').waitFor();
  await janela.getByRole('region', { name: 'Modo automático' }).getByRole('button', { name: 'Abrir o guia de configuração' }).waitFor();
  const ordemDosBlocos = () => janela.locator('.painel-bloco .painel-topo h2').allTextContents();
  await janela.getByRole('button', { name: 'Personalizar' }).click();
  const antesDeMover = await ordemDosBlocos();
  assert.deepEqual(antesDeMover.slice(0, 4), ['Números do dia', 'Próximo passo', 'Próximos horários', 'Mais vistos']);
  await janela.getByRole('button', { name: 'Mover Mais vistos para antes' }).click();
  assert.deepEqual((await ordemDosBlocos()).slice(2, 4), ['Mais vistos', 'Próximos horários']);
  await janela.getByRole('button', { name: 'Esconder Pautas do Radar' }).click();
  assert.equal(await janela.getByRole('region', { name: 'Pautas do Radar' }).count(), 0);
  await foto(janela, 'hoje-personalizar');
  await janela.getByRole('region', { name: 'Blocos escondidos' }).getByRole('button', { name: 'Pautas do Radar' }).click();
  await janela.getByRole('region', { name: 'Pautas do Radar' }).waitFor();
  await janela.getByRole('button', { name: 'Restaurar o padrão' }).click();
  assert.deepEqual(await ordemDosBlocos(), antesDeMover);
  await janela.getByRole('region', { name: 'Personalizar o painel' }).getByRole('button', { name: 'Concluir' }).click();
  assert.equal(await janela.getByRole('button', { name: 'Mover Mais vistos para antes' }).count(), 0);

  // ---------- Criadores ----------
  await nav.getByRole('button', { name: 'Criadores', exact: true }).click();
  const fontes = janela.getByRole('region', { name: 'Fontes' });
  await fontes.getByRole('button', { name: /Cellbit.*3 cortes/ }).waitFor();
  await fontes.getByRole('button', { name: /alanzoka.*Sem crédito definido.*1 corte$/ }).waitFor();
  await foto(janela, 'criadores');

  // sem trava de permissão: a ficha não pergunta nada sobre permissão
  await fontes.getByRole('button', { name: /alanzoka/ }).click();
  const ficha = janela.getByRole('region', { name: 'alanzoka' });
  assert.equal(await ficha.getByLabel('Como a permissão foi dada').count(), 0);
  assert.equal(await ficha.getByRole('button', { name: 'Libera cortes' }).count(), 0);
  await ficha.getByLabel('Crédito que entra sozinho na legenda').fill('@alanzoka');
  await ficha.getByRole('button', { name: 'Salvar', exact: true }).click();
  await ficha.getByText('Criador salvo.').waitFor();
  await fontes.getByRole('button', { name: /alanzoka.*Crédito @alanzoka.*1 corte$/ }).waitFor();

  // uma posição de câmera
  await ficha.getByRole('button', { name: 'Adicionar posição' }).click();
  await ficha.getByPlaceholder('Nome, por exemplo: principal').fill('canto direito');
  await ficha.getByLabel('Esquerda').fill('1500');
  await ficha.getByLabel('Largura').fill('900'); // não cabe no quadro de 1920
  await ficha.getByRole('button', { name: 'Salvar posição' }).click();
  await ficha.getByRole('alert').getByText('a câmera precisa caber dentro do quadro').waitFor();
  await ficha.getByLabel('Largura').fill('400');
  await ficha.getByRole('button', { name: 'Salvar posição' }).click();
  await ficha.getByRole('button', { name: /canto direito.*1500, 0 · 400 × 270.*Principal/ }).waitFor();

  // criador novo
  await janela.getByRole('button', { name: 'Adicionar criador' }).first().click();
  const nova = janela.getByRole('region', { name: 'Novo criador' });
  await nova.getByLabel('Nome').fill('Cassito');
  await nova.getByRole('button', { name: 'Adicionar criador' }).click();
  await fontes.getByRole('button', { name: /Cassito.*Sem crédito definido/ }).waitFor();

  // ---------- Corte: fonte local → edição → prévia → render ----------
  await nav.getByRole('button', { name: 'Corte', exact: true }).click();
  await janela.getByRole('region', { name: 'Renderizados' }).getByText('ELE SÓ QUERIA O CARRO DO UBER').waitFor();
  await janela.getByRole('button', { name: 'Novo corte' }).click();
  const novo = janela.getByRole('region', { name: 'Novo corte' });
  // todo corte aponta para um criador: sem dizer de quem é o vídeo, não começa
  await novo.getByLabel('Arquivo de vídeo').fill(video);
  await novo.getByRole('button', { name: 'Começar o corte' }).click();
  await novo.getByRole('alert').getByText(/Diga de quem é esse vídeo/).waitFor();
  await novo.getByLabel('De quem é o vídeo').selectOption({ label: 'Cellbit' });
  await novo.getByRole('button', { name: 'Começar o corte' }).click();

  await janela.getByRole('heading', { level: 1, name: 'gravacao de teste' }).waitFor();
  // parte do perfil do criador: webcam + jogo com a câmera principal, sem legenda (fala em português)
  const enquadramento = janela.getByRole('region', { name: 'Enquadramento' });
  assert.equal(await enquadramento.getByRole('button', { name: 'Webcam + jogo' }).getAttribute('aria-pressed'), 'true');
  assert.equal(await janela.getByRole('region', { name: 'Legenda' }).getByRole('button', { name: 'Sem legenda' }).getAttribute('aria-pressed'), 'true');
  // o vídeo original toca pelo protocolo do app, que aceita pedido de faixa (é o que deixa pular no tempo)
  const fonteSrc = await janela.locator('video.palco-fonte').getAttribute('src');
  assert.match(fonteSrc, /^gume-media:\/\/fonte\/\d+\/video$/);
  const faixa = await app.evaluate(async ({ net }, u) => {
    const r = await net.fetch(u, { headers: { Range: 'bytes=100-199' } });
    return { status: r.status, faixa: r.headers.get('content-range'), bytes: (await r.arrayBuffer()).byteLength };
  }, fonteSrc);
  assert.equal(faixa.status, 206);
  assert.match(faixa.faixa, /^bytes 100-199\/\d+$/);
  assert.equal(faixa.bytes, 100);

  // sem trecho, o render é recusado com uma mensagem clara
  await janela.getByRole('button', { name: 'Renderizar prévia' }).click();
  await janela.getByRole('alert').getByText(/Antes de renderizar/).waitFor();

  const trechos = janela.getByRole('region', { name: 'Trechos' });
  await trechos.getByRole('button', { name: /Trecho em/ }).click();
  await trechos.getByLabel('Início do trecho 1').fill('0:02');
  await trechos.getByLabel('Início do trecho 1').blur();
  await trechos.getByLabel('Fim do trecho 1').fill('0:08');
  await trechos.getByLabel('Fim do trecho 1').blur();
  await trechos.getByText('O corte fica com 6 s.').waitFor();
  await janela.getByLabel('Texto', { exact: true }).fill('ELE SÓ PEDIU UMA BIKE');
  await janela.getByRole('heading', { level: 1, name: 'ELE SÓ PEDIU UMA BIKE' }).waitFor();

  // o quadro da fonte aparece para conferir a posição da webcam
  await enquadramento.getByRole('button', { name: /Ver o quadro em/ }).click();
  const quadro = enquadramento.locator('.quadro img');
  await quadro.waitFor();
  await janela.waitForFunction((img) => img.complete && img.naturalWidth === 1920, await quadro.elementHandle());

  // prévia: render de verdade, em tamanho menor
  await janela.getByRole('button', { name: 'Renderizar prévia' }).click();
  await janela.getByText('Prévia pronta.').waitFor({ timeout: 120_000 });
  const previaSrc = await janela.locator('.palco-quadro video').getAttribute('src');
  assert.match(previaSrc, /^gume-media:\/\/previa\/\d+\/corte\.mp4\?v=\d+$/);
  const dimensoes = await janela.locator('.palco-quadro video').evaluate(
    (v) =>
      new Promise((ok) => {
        const medir = () => ok([v.videoWidth, v.videoHeight, Math.round(v.duration)]);
        if (v.readyState >= 1) medir();
        else v.addEventListener('loadedmetadata', medir);
      }),
  );
  assert.deepEqual(dimensoes, [540, 960, 6]);
  await janela.getByText('Prévia confere com a edição').waitFor();
  await foto(janela, 'corte-previa');

  // sem chave, a IA diz por que não sugeriu e o manual continua
  const gancho = janela.getByRole('region', { name: 'Gancho na tela' });
  await gancho.getByRole('button', { name: 'Sugerir ganchos' }).click();
  await gancho.getByText(/Guarde sua chave da Anthropic em Ajustes/).waitFor();

  // com uma IA de mentira no lugar da API: a sugestão aparece, a pessoa escolhe, o uso é contado
  await app.evaluate(() => {
    globalThis.gumeTeste.pedidos = [];
    globalThis.gumeTeste.usarClienteDeTeste({
      messages: {
        parse: async (params) => {
          globalThis.gumeTeste.pedidos.push(params);
          const sistema = String(params.system);
          const usage = { input_tokens: 900, output_tokens: 60 };
          if (sistema.includes('sugere o gancho')) {
            return {
              stop_reason: 'end_turn',
              usage,
              parsed_output: { ganchos: [{ texto: 'A BIKE SAIU CARA', porque: 'a reação no fim' }, { texto: 'ELE NÃO ESPERAVA ISSO', porque: 'a virada' }] },
            };
          }
          if (sistema.includes('legenda do post')) return { stop_reason: 'refusal', usage };
          return { stop_reason: 'end_turn', usage, parsed_output: {} };
        },
      },
    });
  });
  await gancho.getByRole('button', { name: 'Sugerir ganchos' }).click();
  const sugeridos = gancho.getByRole('group', { name: 'Ganchos sugeridos' });
  await sugeridos.getByRole('button', { name: /A BIKE SAIU CARA.*a reação no fim/ }).click();
  assert.equal(await janela.getByLabel('Texto', { exact: true }).inputValue(), 'A BIKE SAIU CARA');
  // o Whisper da mesa de teste não existe: a sugestão sai, com o aviso de que foi feita sem ouvir o corte
  await gancho.getByText(/sem ouvir o corte: o Whisper não está configurado/).waitFor();
  const enviado = await app.evaluate(() => JSON.stringify(globalThis.gumeTeste.pedidos[0]));
  assert.match(enviado, /"model":"claude-opus-5-5"/);
  assert.match(enviado, /Cellbit/);
  assert.match(enviado, /crédito @cellbitlives/);
  // recusa da API: sem sugestão, sem quebrar
  const post = janela.getByRole('region', { name: 'Post' });
  await post.getByRole('button', { name: 'Sugerir legenda e hashtags' }).click();
  await post.getByText('A IA preferiu não sugerir nada desta vez.').waitFor();
  const uso = await janela.evaluate(() => window.gume.chamar('ia:uso'));
  assert.deepEqual([uso.chamadas, uso.recusadas, uso.entrada, uso.saida, uso.cortes], [2, 1, 1800, 120, 1]);
  await app.evaluate(() => globalThis.gumeTeste.usarClienteDeTeste(null));

  // o gancho mudou: a prévia ficou para trás
  await janela.getByText('A edição mudou depois da prévia').waitFor();

  // cancelar uma tarefa que espera a vez (a fila fica presa numa tarefa de teste, para o clique não disputar com o render)
  await app.evaluate(() => globalThis.gumeTeste.segurarFila());
  await janela.getByRole('button', { name: 'Renderizar prévia' }).click();
  const andamento = janela.getByRole('status', { name: 'Andamento', exact: true });
  await andamento.getByText('Na fila de tarefas').waitFor();
  await andamento.getByRole('button', { name: 'Cancelar' }).click();
  await janela.getByText('Tarefa cancelada.').waitFor({ timeout: 30_000 });
  await app.evaluate(() => globalThis.gumeTeste.soltarFila());

  // render final: corte.mp4 e post.md (a ponte com a publicação) na pasta do corte
  await post.getByLabel('Legenda do post').fill('Ele achou que ia ser fácil 💀');
  await post.getByLabel('Hashtags').fill('#gta6 #gtavi');
  await janela.getByRole('button', { name: 'Renderizar corte' }).click();
  await janela.getByText('Corte renderizado.').waitFor({ timeout: 180_000 });
  await janela.getByText('Corte renderizado, áudio nivelado para o TikTok').waitFor();
  const feito = (await janela.evaluate(() => window.gume.chamar('cortes:listar'))).find((c) => c.titulo === 'A BIKE SAIU CARA');
  assert.ok(feito?.temVideo && feito.editavel);
  assert.equal(feito.situacao, 'rascunho'); // ainda não foi para a fila
  const aberto = await janela.evaluate((id) => window.gume.chamar('cortes:abrir', id), feito.id);
  assert.ok(aberto.pasta.startsWith(path.join(trabalho, 'cortes')), 'o corte fica na pasta de trabalho');
  for (const arquivo of ['corte.mp4', 'previa.jpg', 'post.md', 'corte.json']) assert.ok(fs.existsSync(path.join(aberto.pasta, arquivo)), arquivo);
  const sondado = JSON.parse(
    execFileSync(findBin('ffprobe'), ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', path.join(aberto.pasta, 'corte.mp4')], {
      encoding: 'utf8',
    }),
  );
  const imagem = sondado.streams.find((s) => s.codec_type === 'video');
  assert.deepEqual([imagem.width, imagem.height, Math.round(Number(sondado.format.duration))], [1080, 1920, 6]);
  assert.ok(sondado.streams.some((s) => s.codec_type === 'audio'));
  const postMd = fs.readFileSync(path.join(aberto.pasta, 'post.md'), 'utf8');
  assert.match(postMd, /^# A BIKE SAIU CARA/);
  assert.match(postMd, /Ele achou que ia ser fácil 💀\n\n🎮 @cellbitlives/, 'o crédito entra sozinho');
  assert.match(postMd, /#gta6 #gtavi/);
  assert.match(postMd, /- \[x\] Tenho direito de usar essa fonte/);
  assert.equal(await status(aberto.video), 200);
  await foto(janela, 'corte-pronto');

  // de volta à lista: o corte novo está entre os renderizados e reabre no editor
  await janela.getByRole('button', { name: 'Todos os cortes' }).click();
  await janela.getByRole('region', { name: 'Renderizados' }).getByRole('button', { name: /A BIKE SAIU CARA.*Cellbit.*6 s.*Pronto/ }).click();
  await janela.getByRole('heading', { level: 1, name: 'A BIKE SAIU CARA' }).waitFor();
  assert.equal(await janela.getByLabel('Fim do trecho 1').inputValue(), '0:08.0');

  // ---------- Momentos: vídeo longo → sinais → candidatos → opinião da IA → editor ----------
  await nav.getByRole('button', { name: 'Momentos', exact: true }).click();
  // o vídeo que entrou pelo editor já está na lista, ainda sem análise
  await janela.getByRole('region', { name: 'Vídeos' }).getByRole('button', { name: /gravacao de teste.*Cellbit.*Sem análise/ }).waitFor();
  // um link só é lido se for um endereço inteiro (a trava de direitos em si é testada sem rede, nos testes de unidade)
  await assert.rejects(janela.evaluate(() => window.gume.chamar('fontes:lerLink', { url: 'youtube.com/watch' })), /endereço completo/);

  await janela.getByRole('button', { name: 'Adicionar vídeo' }).click();
  const doComputador = janela.getByRole('region', { name: 'Vídeo do computador' });
  await doComputador.getByLabel('Arquivo de vídeo').fill(live);
  await doComputador.getByRole('button', { name: 'Adicionar vídeo' }).click();
  await doComputador.getByRole('alert').getByText(/Diga de quem é esse vídeo/).waitFor();
  await doComputador.getByLabel('De quem é o vídeo').selectOption({ label: 'Gameplay própria' });
  await doComputador.getByRole('button', { name: 'Adicionar vídeo' }).click();

  await janela.getByRole('heading', { level: 1, name: 'live de teste' }).waitFor();
  await janela.getByRole('heading', { name: 'Ainda sem análise' }).waitFor();
  await janela.getByRole('button', { name: 'Analisar', exact: true }).first().click();
  await janela.getByText('Análise pronta.').waitFor({ timeout: 120_000 });

  // as trilhas: volume e reação na fala (a legenda ao lado do vídeo), mais o combinado, com os candidatos marcados
  const sinais = janela.getByRole('region', { name: 'Sinais ao longo do vídeo' });
  await sinais.getByRole('img', { name: /Volume, Reação na fala ao longo de 2:00, com 2 candidatos marcados/ }).waitFor();
  assert.deepEqual(await sinais.locator('.trilha-nome').allTextContents(), ['Volume', 'Reação na fala', 'Tudo junto']);
  assert.equal(await sinais.getByRole('button', { name: /^Candidato \d, de / }).count(), 2);
  const analise = await janela.evaluate(async () => {
    const fonte = (await window.gume.chamar('fontes:listar')).find((f) => f.titulo === 'live de teste');
    return window.gume.chamar('momentos:abrir', fonte.id);
  });
  assert.equal(analise.temFala, true);
  // os candidatos caem nos dois estouros de volume e se alinham às frases da legenda
  const doAssalto = analise.candidatos.find((c) => c.inicio < 50);
  const daFuga = analise.candidatos.find((c) => c.inicio > 50);
  assert.deepEqual([doAssalto.inicio, doAssalto.fim, daFuga.inicio, daFuga.fim], [9, 46, 59.5, 96.5]);
  assert.match(doAssalto.trecho, /MEU DEUS/);
  // a folha de quadros de cada candidato vem do disco pelo protocolo do app
  const folha = janela.getByRole('region', { name: `Candidato ${doAssalto.n}` }).locator('img.cand-quadros');
  await janela.waitForFunction((img) => img.complete && img.naturalWidth > 0, await folha.elementHandle());
  assert.equal(await status(doAssalto.quadros), 200);
  assert.equal(await status(doAssalto.quadros.replace(/candidato-\d+\.jpg/, 'falas.json')), 404);

  // clicar na faixa do candidato leva o vídeo até lá
  await sinais.getByRole('button', { name: new RegExp(`^Candidato ${daFuga.n}, de `) }).click();
  await janela.waitForFunction((esperado) => Math.abs(document.querySelector('video.palco-fonte').currentTime - esperado) < 0.5, daFuga.inicio);
  await foto(janela, 'momentos');

  // sem chave, a IA diz por que não opinou
  await janela.getByRole('button', { name: 'Pedir a opinião da IA' }).click();
  await janela.getByRole('region', { name: 'Candidatos' }).getByText(/Guarde sua chave da Anthropic em Ajustes/).waitFor();

  // com a IA de mentira: uma proposta boa e uma com tempos fora do vídeo, que a conferência descarta
  await app.evaluate((_, { bom, ruim }) => {
    globalThis.gumeTeste.pedidos = [];
    globalThis.gumeTeste.usarClienteDeTeste({
      messages: {
        parse: async (params) => {
          globalThis.gumeTeste.pedidos.push(params);
          return {
            stop_reason: 'end_turn',
            usage: { input_tokens: 900, output_tokens: 60 },
            parsed_output: {
              escolhidos: [
                { candidato: bom, trechos: [{ inicio: 29, fim: 33 }, { inicio: 9, fim: 12 }, { inicio: 44, fim: 46 }], gancho: 'O ASSALTO DEU RUIM', porque: 'Ele entra confiante e sai correndo.' },
                { candidato: ruim, trechos: [{ inicio: 300, fim: 330 }], gancho: 'FORA DO VÍDEO', porque: 'x' },
              ],
            },
          };
        },
      },
    });
  }, { bom: doAssalto.n, ruim: daFuga.n });
  await janela.getByRole('button', { name: 'Pedir a opinião da IA' }).click();
  await janela.getByText(/A IA indicou 1 candidato\. Eles vêm primeiro na lista\. 1 proposta foi descartada/).waitFor();
  const pedidoDosMomentos = await app.evaluate(() => JSON.stringify(globalThis.gumeTeste.pedidos[0]));
  assert.match(pedidoDosMomentos, /MEU DEUS mano olha isso/);
  assert.match(pedidoDosMomentos, /gameplay da própria pessoa/);
  await app.evaluate(() => globalThis.gumeTeste.usarClienteDeTeste(null));
  // o indicado vem primeiro, com a proposta em ordem de tempo
  const cartoes = janela.getByRole('region', { name: /^Candidato \d$/ });
  assert.equal(await cartoes.first().getAttribute('aria-label'), `Candidato ${doAssalto.n}`);
  const indicado = janela.getByRole('region', { name: `Candidato ${doAssalto.n}` });
  await indicado.getByText('Indicado pela IA').waitFor();
  await indicado.getByText('0:09.0 a 0:12.0 + 0:29.0 a 0:33.0 + 0:44.0 a 0:46.0 · 9 s sem o tempo morto').waitFor();
  await foto(janela, 'momentos-ia');

  // o candidato vai para o editor do jeito que a IA propôs: trechos e gancho
  await indicado.getByRole('button', { name: 'Cortar como a IA sugeriu' }).click();
  await janela.getByRole('heading', { level: 1, name: 'O ASSALTO DEU RUIM' }).waitFor();
  assert.equal(await janela.getByLabel('Início do trecho 2').inputValue(), '0:29.0');
  assert.equal(await janela.getByLabel('Fim do trecho 3').inputValue(), '0:46.0');
  await janela.getByRole('region', { name: 'Trechos' }).getByText('O corte fica com 9 s.').waitFor();

  // de volta a Momentos: o vídeo está marcado como analisado e o candidato mostra o corte que saiu dele
  await nav.getByRole('button', { name: 'Momentos', exact: true }).click();
  await janela.getByRole('region', { name: 'Vídeos' }).getByRole('button', { name: /live de teste.*Gameplay própria.*1 corte.*Analisado/ }).click();
  await janela.getByRole('region', { name: `Candidato ${doAssalto.n}` }).getByRole('button', { name: 'O ASSALTO DEU RUIM' }).waitFor();

  // ---------- Fila: horário, trava de direitos e envio pelo Publicador ----------
  // a conta do TikTok fica de fora: no lugar do Chrome do robô, um Publicador de mentira
  await app.evaluate(() => {
    globalThis.gumeTeste.envios = [];
    globalThis.gumeTeste.usarPublicadorDeTeste({
      validar: async (p) => {
        globalThis.gumeTeste.envios.push({ tipo: 'validar', titulo: p.titulo });
        return [];
      },
      enviar: async (_c, p) => {
        globalThis.gumeTeste.envios.push({ tipo: 'enviar', titulo: p.titulo });
        return { situacao: 'postado', detalhe: 'ok' };
      },
      agendar: async (c, p, quando, o) => {
        c.progresso(null, 'Marcando o horário');
        globalThis.gumeTeste.envios.push({ tipo: 'agendar', titulo: p.titulo, quando, auto: o.auto, legenda: p.post?.legenda });
        return { situacao: 'agendado', detalhe: 'ok' };
      },
      status: async () => ({ configurada: true, logado: true, recado: 'Conta do TikTok conectada.' }),
      entrar: async () => ({ configurada: true, logado: true, recado: 'Conta do TikTok conectada.' }),
      // o vídeo da baleia foi publicado por fora do app: a leitura da conta o encontra
      lerDesempenho: async () => [
        { id: '7000000000000000009', descricao: 'Achou uma baleia encalhada na praia e foi conferir #gta6', publicadoEm: Math.floor(Date.now() / 1000) - 2 * 86_400, views: 2500, curtidas: 300, comentarios: 12, compartilhamentos: 4, salvos: 20 },
      ],
    });
  });

  await nav.getByRole('button', { name: 'Fila', exact: true }).click();
  await janela.getByRole('heading', { level: 1, name: 'Fila' }).waitFor();
  const prontos = janela.getByRole('region', { name: 'Prontos sem horário' });
  await prontos.getByText('ACHOU UMA BALEIA').waitFor();
  const filaAntes = await janela.evaluate(() => window.gume.chamar('fila:abrir'));
  assert.ok(filaAntes.agenda.some((p) => p.titulo === 'PEDIU UMA BIKE PRA LUCIA'), 'o agendado da mesa antiga está na agenda');
  // sem trava: nada fica fora da fila, e até o corte sem criador ganha horário
  assert.deepEqual(filaAntes.foraDaFila, []);
  assert.equal(await janela.getByRole('region', { name: 'Fora da fila' }).count(), 0);
  const semCriador = filaAntes.semHorario.find((c) => c.criador === null).corteId;
  await janela.evaluate((id) => window.gume.chamar('fila:marcar', { corteId: id, quando: '2030-01-01 18:00' }), semCriador);
  await janela.evaluate((id) => window.gume.chamar('fila:marcar', { corteId: id, quando: null }), semCriador);

  // o corte feito no editor ganha o horário sugerido
  await prontos.locator('.rw').filter({ hasText: 'A BIKE SAIU CARA' }).getByRole('button', { name: 'Escolher horário' }).click();
  const escolhido = janela.getByRole('region', { name: 'Corte escolhido' });
  const sugerido = (await escolhido.getByLabel('Escolha o horário').inputValue()).replace('T', ' ');
  assert.equal(sugerido, filaAntes.sugestao);
  await escolhido.getByRole('button', { name: 'Pôr na fila' }).click();
  await escolhido.getByText(/Horário marcado/).waitFor();
  const semana = janela.getByRole('region', { name: 'Semana' });
  await semana.getByRole('button', { name: /A BIKE SAIU CARA, Falta enviar/ }).waitFor();
  await escolhido.getByRole('button', { name: 'Conferir o post' }).click();
  await escolhido.getByText('O post está pronto para sair').waitFor();

  // agendar no TikTok: passa pelo Publicador e só é registrado o que ele confirmou
  await escolhido.getByRole('button', { name: 'Agendar no TikTok' }).click();
  await janela.getByText('A BIKE SAIU CARA: agendado no TikTok.').waitFor();
  await semana.getByRole('button', { name: /A BIKE SAIU CARA, Agendado no TikTok/ }).waitFor();
  await escolhido.getByText(/Já está agendado no TikTok/).waitFor();
  const envios = await app.evaluate(() => globalThis.gumeTeste.envios);
  const agendado = envios.find((e) => e.tipo === 'agendar');
  assert.equal(agendado.quando, sugerido);
  assert.equal(agendado.auto, false, 'por padrão a pessoa confere e clica em Publicar');
  assert.match(agendado.legenda, /^Ele achou que ia ser fácil 💀\n\n🎮 @cellbitlives$/);
  await foto(janela, 'fila');

  // ---------- Desempenho: leitura da conta e o que ela ensina ----------
  await nav.getByRole('button', { name: 'Desempenho', exact: true }).click();
  await janela.getByRole('heading', { level: 1, name: 'Desempenho' }).waitFor();
  const posts = janela.getByRole('region', { name: 'Posts' });
  await posts.getByText('ELE SÓ QUERIA O CARRO DO UBER').waitFor();
  await janela.getByRole('button', { name: 'Ler os números agora' }).first().click();
  await janela.getByText('Números atualizados.').waitFor();
  await posts.locator('.rw').first().getByText('ACHOU UMA BALEIA').waitFor();
  await posts.getByText('2.500').waitFor();
  await janela.getByRole('region', { name: 'Resumo' }).getByText('4.100').waitFor();
  // dois posts não ensinam nada: o app diz isso em vez de tirar conclusão
  await janela.getByText(/Ainda são 2 posts com números/).waitFor();
  await janela.getByRole('img', { name: /Views somadas em 3 leituras/ }).waitFor();
  await foto(janela, 'desempenho');
  const leitura = janela.getByLabel('Ler os números sozinho, uma vez por dia');
  await leitura.check();
  await janela.waitForFunction(async () => (await window.gume.chamar('desempenho:abrir')).automatica === true);
  await leitura.uncheck();
  await janela.waitForFunction(async () => (await window.gume.chamar('desempenho:abrir')).automatica === false);
  // publicado por fora e achado na conta: sai dos prontos sem horário
  const filaDepois = await janela.evaluate(() => window.gume.chamar('fila:abrir'));
  assert.ok(!filaDepois.semHorario.some((c) => c.titulo === 'ACHOU UMA BALEIA'));
  assert.equal(filaDepois.agenda.find((p) => p.titulo === 'ACHOU UMA BALEIA')?.situacao, 'no-ar');

  // ---------- Conta: os posts que já estão no TikTok (editar, fixar, excluir) ----------
  await app.evaluate(() => {
    globalThis.gumeTeste.naConta = [];
    const anotar = (a) => globalThis.gumeTeste.naConta.push(JSON.parse(JSON.stringify(a)));
    const agora = Math.floor(Date.now() / 1000);
    const base = { duracao: 30, compartilhamentos: 0, salvos: 0, emAnalise: false, capa: null, fixado: false, quemVe: 'todos', agendadoPara: null, permite: { editar: true, excluir: true, privacidade: true, fixar: true } };
    globalThis.gumeTeste.usarPublicadorDeTeste({
      validar: async () => [],
      enviar: async () => ({ situacao: 'postado', detalhe: 'ok' }),
      agendar: async () => ({ situacao: 'agendado', detalhe: 'ok' }),
      status: async () => ({ configurada: true, logado: true, recado: 'ok' }),
      entrar: async () => ({ configurada: true, logado: true, recado: 'ok' }),
      lerDesempenho: async () => [],
      listarPosts: async (c) => {
        c.progresso(null, 'Lendo os posts');
        return [
          { ...base, id: '7000000000000000009', descricao: 'Achou uma baleia encalhada na praia e foi conferir #gta6', publicadoEm: agora - 2 * 86_400, views: 2600, curtidas: 310, comentarios: 12 },
          { ...base, id: '7000000000000000010', descricao: 'Post antigo que não saiu do Gume', publicadoEm: agora - 20 * 86_400, views: 90, curtidas: 3, comentarios: 0 },
          { ...base, id: '7000000000000000011', descricao: 'Agendado para amanhã', publicadoEm: agora + 86_400, agendadoPara: agora + 86_400, views: 0, curtidas: 0, comentarios: 0, permite: { editar: false, excluir: true, privacidade: false, fixar: false } },
        ];
      },
      editarPost: async (_c, id, m) => anotar({ tipo: 'editar', id, ...m }),
      mudarQuemVe: async (_c, id, quemVe) => anotar({ tipo: 'quem-ve', id, quemVe }),
      fixarPost: async (_c, id, fixar) => anotar({ tipo: 'fixar', id, fixar }),
      excluirPost: async (_c, id) => anotar({ tipo: 'excluir', id }),
    });
  });
  await nav.getByRole('button', { name: 'Conta', exact: true }).click();
  await janela.getByRole('heading', { level: 1, name: 'Conta' }).waitFor();
  await janela.getByText('Nenhum post lido ainda').waitFor();
  await janela.getByRole('button', { name: 'Ler os posts agora' }).click();
  await janela.getByText('Lista atualizada.').waitFor();
  const contaLista = janela.getByRole('region', { name: 'Posts da conta' });
  const postDe = (texto) => contaLista.locator('.post-conta').filter({ hasText: texto });
  // agendado em cima, sem editar (o TikTok só deixa depois de ir ao ar); a baleia ligada ao corte de origem
  await contaLista.locator('.post-conta').first().getByText('Agendado', { exact: true }).waitFor();
  assert.equal(await postDe('Agendado para amanhã').getByRole('button', { name: 'Editar' }).count(), 0);
  await postDe('Achou uma baleia').getByText(/corte "ACHOU UMA BALEIA"/).waitFor();

  // editar: legenda e quem vê, cada um pelo seu caminho no TikTok
  await postDe('Achou uma baleia').getByRole('button', { name: 'Editar' }).click();
  const edicao = postDe('Achou uma baleia').getByLabel('Editar o post');
  await edicao.getByLabel('Legenda').fill('Achou uma baleia na praia de Vice City 🐋 #gta6');
  await edicao.getByLabel('Quem pode ver').selectOption('somente-eu');
  await edicao.getByRole('button', { name: 'Salvar no TikTok' }).click();
  await janela.getByText(/O TikTok confirmou: editar/).waitFor();
  await postDe('Achou uma baleia na praia').getByText('Somente eu', { exact: true }).waitFor();
  // passou de 7 dias: o TikTok não deixa mais trocar a legenda
  await postDe('Post antigo').getByRole('button', { name: 'Editar' }).click();
  assert.equal(await postDe('Post antigo').getByLabel('Legenda').isDisabled(), true);
  await postDe('Post antigo').getByRole('button', { name: 'Cancelar' }).click();

  // fixar no topo
  await postDe('Achou uma baleia').getByRole('button', { name: 'Fixar no topo' }).click();
  await postDe('Achou uma baleia').getByText('Fixado', { exact: true }).waitFor();
  await postDe('Achou uma baleia').getByRole('button', { name: 'Desafixar' }).waitFor();
  await foto(janela, 'conta');

  // excluir pede confirmação; voltar não exclui
  await postDe('Achou uma baleia').getByRole('button', { name: 'Excluir' }).click();
  const confirmarExclusao = postDe('Achou uma baleia').getByRole('alertdialog', { name: 'Confirmar exclusão' });
  await confirmarExclusao.getByText(/Não tem volta/).waitFor();
  await foto(janela, 'conta-excluir');
  await confirmarExclusao.getByRole('button', { name: 'Voltar' }).click();
  assert.ok(!(await app.evaluate(() => globalThis.gumeTeste.naConta)).some((a) => a.tipo === 'excluir'));
  await postDe('Achou uma baleia').getByRole('button', { name: 'Excluir' }).click();
  await confirmarExclusao.getByRole('button', { name: 'Excluir de vez' }).click();
  await janela.getByText(/O TikTok confirmou: excluir/).waitFor();
  await postDe('Achou uma baleia').waitFor({ state: 'detached' });
  // cancelar o agendamento é excluir o post agendado
  await postDe('Agendado para amanhã').getByRole('button', { name: 'Cancelar agendamento' }).click();
  await postDe('Agendado para amanhã').getByRole('alertdialog').getByRole('button', { name: 'Cancelar agendamento' }).click();
  await postDe('Agendado para amanhã').waitFor({ state: 'detached' });
  const naConta = await app.evaluate(() => globalThis.gumeTeste.naConta);
  assert.deepEqual(
    naConta.map((a) => [a.tipo, a.id, a.quemVe ?? a.legenda ?? a.fixar ?? null]),
    [
      ['quem-ve', '7000000000000000009', 'somente-eu'],
      ['editar', '7000000000000000009', 'Achou uma baleia na praia de Vice City 🐋 #gta6'],
      ['fixar', '7000000000000000009', true],
      ['excluir', '7000000000000000009', null],
      ['excluir', '7000000000000000011', null],
    ],
  );
  // o corte da baleia volta para os prontos sem horário
  const filaSemBaleia = await janela.evaluate(() => window.gume.chamar('fila:abrir'));
  assert.ok(filaSemBaleia.semHorario.some((c) => c.titulo === 'ACHOU UMA BALEIA'), 'o corte excluído do TikTok pode ser publicado de novo');
  await app.evaluate(() => globalThis.gumeTeste.usarPublicadorDeTeste(null));

  // ---------- Radar: fontes, virais, raio-X, leitura da IA e pautas ----------
  await nav.getByRole('button', { name: 'Radar', exact: true }).click();
  await janela.getByRole('heading', { level: 1, name: 'Radar' }).waitFor();
  // a mesa importada não diz onde procurar: o radar pede as fontes antes da primeira busca
  await janela.getByText('Diga onde o radar procura').waitFor();
  assert.equal(await janela.getByRole('button', { name: 'Buscar virais' }).first().isDisabled(), true);
  const fontesDoRadar = janela.getByRole('region', { name: 'Fontes do radar' });
  await fontesDoRadar.getByLabel('Buscas no YouTube').fill('gta 6 gameplay\ngta 6 engraçado');
  await fontesDoRadar.getByLabel('Perfis do TikTok').fill('https://www.tiktok.com/@fulano');
  await fontesDoRadar.getByRole('button', { name: 'Salvar fontes' }).click();
  await fontesDoRadar.getByRole('alert').getByText(/escreva o perfil do TikTok como @fulano/).waitFor();
  await fontesDoRadar.getByLabel('Perfis do TikTok').fill('@fulano\n@ciclano.gta');
  await fontesDoRadar.getByRole('button', { name: 'Salvar fontes' }).click();
  await fontesDoRadar.getByText('Fontes do radar salvas.').waitFor();
  const fontesSalvas = (await janela.evaluate(() => window.gume.chamar('radar:abrir'))).fontes;
  assert.deepEqual([fontesSalvas.consultas, fontesSalvas.perfis], [['gta 6 gameplay', 'gta 6 engraçado'], ['fulano', 'ciclano.gta']]);
  assert.equal(await janela.getByRole('button', { name: 'Buscar virais' }).first().isDisabled(), false);
  // o app só abre links do YouTube e do TikTok
  await assert.rejects(janela.evaluate(() => window.gume.chamar('sistema:abrirLink', { url: 'https://exemplo.com/x' })), /só endereços do YouTube ou do TikTok/);

  // a busca de verdade depende da internet: no teste, uma busca e um raio-X já prontos entram pelo gancho de teste
  const chaveDoRaioX = 'tiktok_7000000000000000100';
  const pastaDoRaioX = path.join(trabalho, 'dados', 'analises', chaveDoRaioX);
  fs.mkdirSync(pastaDoRaioX, { recursive: true });
  for (const [nome, tamanho] of [['gancho.jpg', '1620x480'], ['visao-geral.jpg', '1620x960']]) {
    execFileSync(findBin('ffmpeg'), ['-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${tamanho}`, '-frames:v', '1', path.join(pastaDoRaioX, nome)]);
  }
  const viral = (id, canal, titulo, score) => ({
    plataforma: 'tiktok', id, url: `https://www.tiktok.com/@${canal}/video/${id}`, titulo, canal, views: 250000, curtidas: 21000, comentarios: 800,
    duracao: 33, publicadoEm: new Date(Date.now() - 20 * 3600_000).toISOString(), vph: 12500, outlier: 6.4, eng: 0.088, score, vertical: true, som: null,
  });
  await app.evaluate((_, dados) => globalThis.gumeTeste.guardarNoRadar(dados), {
    busca: {
      dias: 7,
      videos: [viral('7000000000000000100', 'fulano', 'ELE SÓ QUERIA ESTACIONAR #gta6', 91), viral('7000000000000000101', 'ciclano.gta', 'A POLÍCIA DO GTA 6 É ASSIM? #gta6 #gtavi', 77)],
      hashtags: [{ tag: '#gta6', n: 2 }, { tag: '#gtavi', n: 1 }],
      sons: [],
    },
    raioX: {
      chave: chaveDoRaioX,
      meta: { plataforma: 'tiktok', url: 'https://www.tiktok.com/@fulano/video/7000000000000000100', titulo: 'ELE SÓ QUERIA ESTACIONAR #gta6', canal: 'fulano', views: 250000, views_por_hora: 12500, engajamento: 0.088, duracao: 33 },
      gancho: 'gancho.jpg',
      visaoGeral: 'visao-geral.jpg',
      transcricao: '[0:00] só vou estacionar rapidinho\n[0:04] NÃO NÃO NÃO',
      comentarios: '[3.400 likes] o "rapidinho" kkkkk',
    },
    url: 'https://www.tiktok.com/@fulano/video/7000000000000000100',
  });
  await nav.getByRole('button', { name: 'Hoje', exact: true }).click();
  await nav.getByRole('button', { name: 'Radar', exact: true }).click();
  const virais = janela.getByRole('region', { name: 'Virais' });
  await virais.getByRole('group', { name: 'ELE SÓ QUERIA ESTACIONAR #gta6' }).getByRole('button', { name: 'Ver raio-X' }).waitFor();
  await virais.getByRole('group', { name: 'A POLÍCIA DO GTA 6 É ASSIM? #gta6 #gtavi' }).getByRole('button', { name: 'Raio-X', exact: true }).waitFor();
  await virais.getByText('#gtavi').first().waitFor();

  // o raio-X: quadros do gancho e do vídeo todo pelo protocolo do app, transcrição e comentários
  const cartaoRaioX = janela.getByRole('region', { name: 'Raio-X: ELE SÓ QUERIA ESTACIONAR #gta6' });
  const quadrosDoGancho = cartaoRaioX.getByRole('img', { name: 'Quadros dos 3 primeiros segundos' });
  await janela.waitForFunction((img) => img.complete && img.naturalWidth === 1620, await quadrosDoGancho.elementHandle());
  const enderecoDoGancho = await quadrosDoGancho.getAttribute('src');
  assert.equal(await status(enderecoDoGancho), 200);
  assert.equal(await status(`gume-media://raiox/${chaveDoRaioX}/meta.json`), 404);
  assert.equal(await status('gume-media://raiox/..%2F..%2Fgume.db/gancho.jpg'), 404);

  // sem chave, a IA diz por que não leu; com a IA de mentira, a leitura aparece e as pautas saem dela
  await cartaoRaioX.getByRole('button', { name: 'Pedir a leitura da IA' }).click();
  await cartaoRaioX.getByText(/Guarde sua chave da Anthropic em Ajustes/).waitFor();
  await app.evaluate(() => {
    globalThis.gumeTeste.pedidos = [];
    globalThis.gumeTeste.usarClienteDeTeste({
      messages: {
        parse: async (params) => {
          globalThis.gumeTeste.pedidos.push(params);
          const sistema = String(params.system);
          const usage = { input_tokens: 1000, output_tokens: 100 };
          if (sistema.includes('vídeos curtos que viralizaram')) {
            return {
              stop_reason: 'end_turn',
              usage,
              parsed_output: {
                gancho: 'Texto na tela "só vou estacionar" e o carro já batendo.',
                formato: 'Crime pequeno que dá errado',
                estrutura: 'Clímax aos 4 s; termina na reação.',
                edicao: 'Webcam em cima, legenda grande.',
                porque: 'Humor e identificação.',
                serveDeReferencia: true,
                observacao: 'Dá para fazer com gameplay própria.',
              },
            };
          }
          return {
            stop_reason: 'end_turn',
            usage,
            parsed_output: {
              pautas: [
                { gancho: 'ELE SÓ QUERIA FUGIR', formato: 'Crime pequeno que dá errado', layout: 'split', fonte: 'live do Cellbit, fuga que dá errado', duracao: 32, referencia: 'https://www.tiktok.com/@fulano/video/7000000000000000100', porque: 'Mesmo gancho do viral.' },
                { gancho: 'O ESTACIONAMENTO MAIS CARO', formato: 'Comparação', layout: 'blur', fonte: 'gameplay própria', duracao: 28, referencia: 'https://inventado.com/x', porque: 'Curiosidade.' },
              ],
            },
          };
        },
      },
    });
  });
  await cartaoRaioX.getByRole('button', { name: 'Pedir a leitura da IA' }).click();
  await cartaoRaioX.getByText('Crime pequeno que dá errado').waitFor();
  await cartaoRaioX.getByText('Serve de referência').waitFor();
  const pedidoDoRaioX = await app.evaluate(() => globalThis.gumeTeste.pedidos[0].messages[0].content.map((b) => b.type));
  assert.deepEqual(pedidoDoRaioX.filter((t) => t === 'image').length, 2, 'a IA vê as duas folhas de quadros');

  const pautas = janela.getByRole('region', { name: 'Pautas' });
  await pautas.getByRole('button', { name: 'Sugerir pautas com a IA' }).click();
  const pauta = pautas.getByRole('region', { name: 'Pauta: ELE SÓ QUERIA FUGIR' });
  await pauta.getByText('live do Cellbit, fuga que dá errado').waitFor();
  await pauta.getByRole('button', { name: 'Ver o viral que inspirou' }).waitFor();
  // referência inventada pela IA não vira link
  assert.equal(await pautas.getByRole('region', { name: 'Pauta: O ESTACIONAMENTO MAIS CARO' }).getByRole('button', { name: 'Ver o viral que inspirou' }).count(), 0);
  const pedidoDasPautas = await app.evaluate(() => JSON.stringify(globalThis.gumeTeste.pedidos[1]));
  assert.match(pedidoDasPautas, /Gameplay própria/);
  assert.match(pedidoDasPautas, /Cellbit \(fala em pt-BR/);
  assert.match(pedidoDasPautas, /Crime pequeno que dá errado/, 'a leitura do raio-X entra no pedido das pautas');
  await app.evaluate(() => globalThis.gumeTeste.usarClienteDeTeste(null));
  await foto(janela, 'radar');
  await pauta.getByRole('button', { name: 'Já usei' }).click();
  await pautas.getByRole('button', { name: 'Ver 1 usadas ou descartadas' }).waitFor();

  // ---------- Assistente: um chat que usa as ferramentas do app ----------
  // A API do Claude vira um roteiro (o cliente do SDK e o tool runner são os de verdade); as ferramentas rodam de verdade.
  await app.evaluate(() => {
    const texto = (r) => (typeof r.content === 'string' ? r.content : (r.content ?? []).map((b) => b.text ?? '').join(''));
    globalThis.gumeTeste.usarRoteiroDoAssistente((corpo) => {
      const msgs = corpo.messages;
      // toda chamada de ferramenta do histórico precisa ter o seu resultado logo depois
      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i];
        if (m.role !== 'assistant' || !Array.isArray(m.content)) continue;
        const ids = m.content.filter((b) => b.type === 'tool_use').map((b) => b.id);
        const prox = msgs[i + 1];
        const resultados = prox && Array.isArray(prox.content) ? prox.content.filter((b) => b.type === 'tool_result').map((b) => b.tool_use_id) : [];
        if (ids.length && !ids.every((id) => resultados.includes(id))) return { conteudo: [{ type: 'text', text: 'HISTORICO INVALIDO' }] };
      }
      let k = msgs.length - 1;
      while (k >= 0 && !(msgs[k].role === 'user' && Array.isArray(msgs[k].content) && msgs[k].content.some((b) => b.type === 'text'))) k--;
      const pedido = msgs[k].content.find((b) => b.type === 'text').text;
      const depois = msgs.slice(k + 1);
      const resultados = depois.filter((m) => m.role === 'user').flatMap((m) => m.content.filter((b) => b.type === 'tool_result'));
      const passo = depois.filter((m) => m.role === 'assistant').length;
      const doCorte = () => {
        for (const m of msgs) for (const b of Array.isArray(m.content) ? m.content : []) if (b.type === 'tool_result' && texto(b).includes('"edicao"')) return JSON.parse(texto(b)).corteId;
        return null;
      };
      if (pedido.startsWith('corta')) {
        if (passo === 0) return { conteudo: [{ type: 'thinking', thinking: 'Primeiro vejo os vídeos que já estão no app.' }, { type: 'text', text: 'Vou procurar a live.' }, { type: 'tool_use', name: 'listar_fontes', input: {} }] };
        const fonteId = JSON.parse(texto(resultados[0])).find((f) => f.titulo === 'live de teste').id;
        if (passo === 1) return { conteudo: [{ type: 'tool_use', name: 'ver_momentos', input: { fonteId } }] };
        if (passo === 2) {
          const c = JSON.parse(texto(resultados[1])).candidatos[0];
          return { conteudo: [{ type: 'tool_use', name: 'criar_corte', input: { fonteId, trechos: [{ inicio: c.inicio, fim: c.inicio + 8 }], gancho: 'O ASSALTO DEU RUIM DE NOVO' } }] };
        }
        if (passo === 3) return { conteudo: [{ type: 'tool_use', name: 'renderizar_previa', input: { corteId: JSON.parse(texto(resultados[2])).corteId } }] };
        return { conteudo: [{ type: 'text', text: 'A prévia está pronta: **8 segundos**, começando na entrada do assalto.' }] };
      }
      if (pedido.startsWith('renderiza')) {
        if (passo === 0) return { conteudo: [{ type: 'tool_use', name: 'renderizar_corte', input: { corteId: doCorte() } }] };
        if (passo === 1) return { conteudo: [{ type: 'tool_use', name: 'publicar', input: { corteId: doCorte(), agora: true } }] };
        return { conteudo: [{ type: 'text', text: texto(resultados[1]).includes('cancelou') ? 'Tudo bem, não publiquei. O corte final está pronto.' : 'Publicado.' }] };
      }
      if (pedido.startsWith('faz')) return { conteudo: [{ type: 'tool_use', name: 'renderizar_previa', input: { corteId: doCorte() } }] };
      return { conteudo: [{ type: 'text', text: 'Parei a prévia a seu pedido.' }] };
    });
  });

  await nav.getByRole('button', { name: 'Assistente', exact: true }).click();
  await janela.getByRole('heading', { level: 1, name: 'Assistente' }).waitFor();
  const conversa = janela.getByRole('region', { name: 'Conversa' });
  const caixa = janela.getByLabel('Pedido ao assistente');
  // sem chave, o aviso aparece, mas a conversa não trava (aqui quem responde é o roteiro)
  await janela.getByText('O assistente usa a sua chave da Anthropic, e ela ainda não está guardada.').waitFor();
  await caixa.fill('corta o melhor momento da live de teste');
  await caixa.press('Enter');
  await conversa.getByText('A prévia está pronta:').waitFor({ timeout: 120_000 });
  await conversa.locator('.fala-voce').getByText('corta o melhor momento da live de teste').waitFor();
  await conversa.getByText('Pensou').waitFor();
  await conversa.getByRole('group', { name: 'Consultando os vídeos' }).getByText(/\d+ vídeos/).waitFor();
  const candidatosNoChat = conversa.getByRole('group', { name: 'Lendo os candidatos' }).locator('.cartao-candidatos img');
  await janela.waitForFunction((img) => img.complete && img.naturalWidth > 0, await candidatosNoChat.first().elementHandle());
  await conversa.getByRole('group', { name: 'Criando o corte' }).getByText('O ASSALTO DEU RUIM DE NOVO').waitFor();
  const previaNoChat = conversa.getByRole('group', { name: 'Renderizando a prévia' }).locator('.cartao-video video');
  const dimensoesNoChat = await previaNoChat.evaluate(
    (v) =>
      new Promise((ok) => {
        const medir = () => ok([v.videoWidth, v.videoHeight, Math.round(v.duration)]);
        if (v.readyState >= 1) medir();
        else v.addEventListener('loadedmetadata', medir);
      }),
  );
  assert.deepEqual(dimensoesNoChat, [540, 960, 8]);
  await conversa.getByText(/tokens nesta conversa/).waitFor();
  await janela.getByRole('navigation', { name: 'Conversas' }).getByRole('button', { name: /^corta o melhor momento da live de teste/ }).waitFor();
  const cortesDoAssistente = await janela.evaluate(() => window.gume.chamar('cortes:listar'));
  assert.ok(cortesDoAssistente.some((k) => k.titulo === 'O ASSALTO DEU RUIM DE NOVO'), 'o corte do assistente está na tela Corte');
  await foto(janela, 'assistente');

  // publicar só com o clique: o cartão aparece, e Cancelar não envia nada
  await caixa.fill('renderiza o final e publica agora');
  await janela.getByRole('button', { name: 'Enviar' }).click();
  const confirmar = conversa.getByRole('region', { name: 'Confirmar publicação' });
  await confirmar.waitFor({ timeout: 180_000 });
  await confirmar.getByText('Publicar agora no TikTok').waitFor();
  await confirmar.getByText('O ASSALTO DEU RUIM DE NOVO').waitFor();
  await conversa.getByRole('group', { name: 'Renderizando o corte' }).locator('.cartao-video video').waitFor();
  await foto(janela, 'assistente-confirmar');
  await confirmar.getByRole('button', { name: 'Cancelar' }).click();
  await conversa.getByText('Tudo bem, não publiquei.').waitFor();
  await conversa.getByRole('group', { name: 'Esperando a sua confirmação para publicar' }).getByText('Você cancelou. Nada foi enviado.').waitFor();
  assert.equal(await confirmar.count(), 0);

  // Parar no meio: a tarefa que o assistente pôs na fila é cancelada, e a conversa continua depois
  await app.evaluate(() => globalThis.gumeTeste.segurarFila());
  await caixa.fill('faz a prévia de novo');
  await janela.getByRole('button', { name: 'Enviar' }).click();
  const outraPrevia = conversa.getByRole('group', { name: 'Renderizando a prévia' }).last();
  await outraPrevia.getByText('Na fila de tarefas').waitFor();
  await janela.getByRole('button', { name: 'Parar' }).click();
  await janela.getByRole('button', { name: 'Enviar' }).waitFor();
  await janela.waitForFunction(() => document.querySelectorAll('.acao-erro').length > 0);
  await app.evaluate(() => globalThis.gumeTeste.soltarFila());
  await caixa.fill('e agora?');
  await janela.getByRole('button', { name: 'Enviar' }).click();
  await conversa.getByText('Parei a prévia a seu pedido.').waitFor();
  // os pedidos antigos fecham os passos num resumo; os cartões (prévias) continuam à vista
  await conversa.getByRole('button', { name: /passos/ }).first().waitFor();
  await foto(janela, 'assistente-reaberta');
  assert.equal(await conversa.getByText('HISTORICO INVALIDO').count(), 0, 'o histórico continua aceito pela API depois de parar');
  await app.evaluate(() => globalThis.gumeTeste.usarRoteiroDoAssistente(null));

  // pesquisa na web e cadastro de um criador, sem pedir permissão
  await janela.getByRole('button', { name: 'Nova conversa' }).click();
  await conversa.getByText('O que vamos cortar?').waitFor();
  await app.evaluate(() => {
    const texto = (r) => (typeof r.content === 'string' ? r.content : (r.content ?? []).map((b) => b.text ?? '').join(''));
    globalThis.gumeTeste.usarRoteiroDoAssistente((corpo) => {
      const msgs = corpo.messages;
      let k = msgs.length - 1;
      while (k >= 0 && !(msgs[k].role === 'user' && Array.isArray(msgs[k].content) && msgs[k].content.some((b) => b.type === 'text'))) k--;
      const depois = msgs.slice(k + 1);
      const resultados = depois.filter((m) => m.role === 'user').flatMap((m) => m.content.filter((b) => b.type === 'tool_result'));
      const passo = depois.filter((m) => m.role === 'assistant').length;
      if (passo === 0) {
        return {
          conteudo: [
            { type: 'web_search', query: 'GTA 6 o que está bombando', resultados: [{ title: 'Os assuntos de GTA 6 desta semana', url: 'https://www.youtube.com/watch?v=semana' }, { title: 'Notícias do jogo', url: 'https://exemplo.com/gta6' }] },
            { type: 'text', text: 'Vi o que está em alta. Vou cadastrar o Gaules.' },
            { type: 'tool_use', name: 'cadastrar_criador', input: { nome: 'Gaules', credito: '@gaules', idioma: 'pt-BR', canais: [{ plataforma: 'youtube', nome: 'Gaules', endereco: 'https://www.youtube.com/@Gaules', idCanal: '' }] } },
          ],
        };
      }
      return { conteudo: [{ type: 'text', text: texto(resultados[0]).includes('"credito":"@gaules"') ? 'Pronto: o Gaules está cadastrado.' : 'Não cadastrou.' }] };
    });
  });
  await caixa.fill('procura o que está bombando e cadastra o Gaules');
  await janela.getByRole('button', { name: 'Enviar' }).click();
  const pesquisa = conversa.getByRole('group', { name: 'Pesquisando na web: "GTA 6 o que está bombando"' });
  await pesquisa.getByText('2 resultados').waitFor();
  // link do YouTube abre no navegador (botão); os demais aparecem como texto
  await pesquisa.getByRole('button', { name: 'Os assuntos de GTA 6 desta semana' }).waitFor();
  assert.equal(await pesquisa.getByRole('button', { name: 'Notícias do jogo' }).count(), 0);
  await conversa.getByText('Pronto: o Gaules está cadastrado.').waitFor();
  assert.equal(await conversa.getByRole('region', { name: /Confirmar/ }).count(), 0, 'nenhum cartão de confirmação');
  await foto(janela, 'assistente-criador');
  assert.equal((await janela.evaluate(() => window.gume.chamar('criadores:listar'))).find((c) => c.nome === 'Gaules')?.status, 'liberado');
  await app.evaluate(() => globalThis.gumeTeste.usarRoteiroDoAssistente(null));

  // com "Publicar sem pedir confirmação" ligado, o pedido de publicar vai direto (aqui, para um Publicador de mentira)
  await app.evaluate(() => {
    globalThis.gumeTeste.envios = [];
    globalThis.gumeTeste.usarPublicadorDeTeste({
      validar: async () => [],
      enviar: async (_c, p, o) => {
        globalThis.gumeTeste.envios.push({ tipo: 'enviar', titulo: p.titulo, auto: o.auto });
        return { situacao: 'postado', detalhe: 'ok' };
      },
      agendar: async () => ({ situacao: 'agendado', detalhe: 'ok' }),
      status: async () => ({ configurada: true, logado: true, recado: 'ok' }),
      entrar: async () => ({ configurada: true, logado: true, recado: 'ok' }),
      lerDesempenho: async () => [],
    });
    const texto = (r) => (typeof r.content === 'string' ? r.content : (r.content ?? []).map((b) => b.text ?? '').join(''));
    globalThis.gumeTeste.usarRoteiroDoAssistente((corpo) => {
      const msgs = corpo.messages;
      let k = msgs.length - 1;
      while (k >= 0 && !(msgs[k].role === 'user' && Array.isArray(msgs[k].content) && msgs[k].content.some((b) => b.type === 'text'))) k--;
      const depois = msgs.slice(k + 1);
      const resultados = depois.filter((m) => m.role === 'user').flatMap((m) => m.content.filter((b) => b.type === 'tool_result'));
      const passo = depois.filter((m) => m.role === 'assistant').length;
      if (passo === 0) return { conteudo: [{ type: 'tool_use', name: 'listar_cortes', input: {} }] };
      if (passo === 1) {
        const corte = JSON.parse(texto(resultados[0])).find((c) => c.titulo === 'O ASSALTO DEU RUIM DE NOVO');
        return { conteudo: [{ type: 'tool_use', name: 'publicar', input: { corteId: corte.id, agora: true } }] };
      }
      return { conteudo: [{ type: 'text', text: texto(resultados[1]).includes('"ok":true') ? 'Publicado no TikTok.' : 'Não publiquei.' }] };
    });
  });
  const publicarSozinho = janela.getByLabel(/Publicar sem pedir confirmação/);
  await publicarSozinho.check();
  await janela.waitForFunction(async () => (await window.gume.chamar('assistente:ajustes')).publicarSozinho === true);
  await janela.getByRole('button', { name: 'Nova conversa' }).click();
  await conversa.getByText('O que vamos cortar?').waitFor();
  await caixa.fill('publica agora o corte do assalto');
  await janela.getByRole('button', { name: 'Enviar' }).click();
  await conversa.getByText('Publicado no TikTok.').waitFor();
  await conversa.getByRole('group', { name: 'Publicando no TikTok' }).getByText('Publicado').waitFor();
  assert.equal(await conversa.getByRole('region', { name: 'Confirmar publicação' }).count(), 0, 'sem cartão de confirmação');
  assert.deepEqual(await app.evaluate(() => globalThis.gumeTeste.envios), [{ tipo: 'enviar', titulo: 'O ASSALTO DEU RUIM DE NOVO', auto: true }], 'o robô publica sozinho');
  await publicarSozinho.uncheck();
  await janela.waitForFunction(async () => (await window.gume.chamar('assistente:ajustes')).publicarSozinho === false);

  // voltar a uma conversa longa (com prévias em vídeo) abre direto na última mensagem
  await nav.getByRole('button', { name: 'Hoje', exact: true }).click();
  await nav.getByRole('button', { name: 'Assistente', exact: true }).click();
  await janela.getByRole('navigation', { name: 'Conversas' }).getByRole('button', { name: /^corta o melhor momento da live de teste/ }).click();
  await conversa.getByText('Parei a prévia a seu pedido.').waitFor();
  const faltaRolar = () => janela.evaluate(() => {
    const el = document.querySelector('.chat-mensagens');
    return { falta: el.scrollHeight - el.scrollTop - el.clientHeight, rola: el.scrollHeight > el.clientHeight + 100 };
  });
  await janela.waitForFunction(() => [...document.querySelectorAll('.chat-mensagens video')].every((v) => v.readyState >= 1));
  await janela.waitForTimeout(600);
  const noFim = await faltaRolar();
  assert.ok(noFim.rola, 'a conversa é maior que a tela');
  assert.ok(noFim.falta < 8, `abre na última mensagem (faltavam ${noFim.falta}px)`);
  // a pessoa sobe para reler: o app não puxa de volta para o fim
  await janela.evaluate(() => {
    document.querySelector('.chat-mensagens').scrollTop = 0;
  });
  await janela.waitForTimeout(300);
  assert.ok((await faltaRolar()).falta > 100, 'respeita quem rolou para cima');
  // um título comprido corta na lista, sem vazar por cima do chat
  const larguras = await janela.evaluate(() => [document.querySelector('.conversas').getBoundingClientRect().right, document.querySelector('.chat').getBoundingClientRect().left]);
  assert.ok(larguras[0] <= larguras[1], 'a lista de conversas não invade o chat');
  await app.evaluate(() => {
    globalThis.gumeTeste.usarRoteiroDoAssistente(null);
    globalThis.gumeTeste.usarPublicadorDeTeste(null);
  });

  // a descrição da conta e o uso da IA aparecem em Ajustes
  await nav.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await janela.getByLabel('Sobre o que é a conta').fill('Cortes de GTA 6 para o público brasileiro.');
  await janela.getByRole('button', { name: 'Salvar descrição' }).click();
  await janela.getByText('Descrição salva.').waitFor();
  await janela.getByRole('tab', { name: 'Inteligência artificial' }).click();
  const usoNaTela = janela.getByRole('region', { name: 'Uso da IA' });
  await usoNaTela.getByText('20 chamadas · 1 recusada').waitFor();
  await usoNaTela.getByText('6.200 de entrada · 1.130 de saída').first().waitFor();
  await foto(janela, 'ajustes');

  // ---------- Regras: escrever do seu jeito, o Revisor confere a prévia, corrigir com um clique ----------
  await nav.getByRole('button', { name: 'Regras', exact: true }).click();
  await janela.getByRole('heading', { level: 1, name: 'Regras', exact: true }).waitFor();
  await janela.getByText('Sem a chave da IA, as regras ficam guardadas').waitFor();
  await janela.getByRole('region', { name: 'Como as regras funcionam' }).getByText('O gancho entra 126 px na câmera').waitFor();
  await foto(janela, 'regras-vazia');
  // sem chave, uma ideia pronta vira regra em dois cliques
  const escrever = janela.getByRole('region', { name: 'Escrever uma regra' });
  await escrever.getByRole('button', { name: 'O gancho tem no máximo 7 palavras' }).click();
  await escrever.getByRole('heading', { name: 'Confira antes de guardar' }).waitFor();
  await escrever.getByRole('button', { name: 'Guardar regra' }).click();
  await escrever.getByText('Regra guardada.').waitFor();
  await janela.getByRole('region', { name: 'Gancho', exact: true }).getByText('O gancho tem no máximo 7 palavras').waitFor();

  // com a IA (de mentira): a regra escrita à mão livre volta como o Revisor a entendeu, antes de guardar
  await app.evaluate(() => {
    globalThis.gumeTeste.conferencias = [];
    globalThis.gumeTeste.usarClienteDeTeste({
      messages: {
        parse: async (params) => {
          const sistema = String(params.system);
          const usage = { input_tokens: 700, output_tokens: 90 };
          if (sistema.includes('escrever as regras da conta')) {
            return {
              stop_reason: 'end_turn',
              usage,
              parsed_output: {
                texto: 'Nunca colocar texto (gancho, legenda ou emoji) em cima da câmera do streamer, quando o corte tiver câmera.',
                area: 'tela',
                rigor: 'trava',
                como: 'Olha os quadros da prévia e o mapa do quadro para ver se algum texto cai na faixa da câmera.',
                duvida: '',
              },
            };
          }
          if (sistema.includes('Você é o Revisor do Gume')) {
            const blocos = params.messages[0].content;
            const texto = blocos.find((b) => b.type === 'text').text;
            globalThis.gumeTeste.conferencias.push({ imagens: blocos.filter((b) => b.type === 'image').length, texto });
            const cobre = /O gancho entra \d+ px na faixa da câmera/.test(texto);
            const vereditos = [...texto.matchAll(/<regra id="(\d+)" assunto="([^"]+)"/g)].map(([, id, assunto]) =>
              assunto === 'Na tela' && cobre
                ? {
                    regra: Number(id),
                    situacao: 'quebra',
                    porque: 'A parte de cima do gancho fica sobre a câmera do streamer.',
                    comoCorrigir: 'Ponha o gancho abaixo da câmera.',
                    correcao: { campo: 'ganchoPosicao', valor: 'jogo' },
                  }
                : { regra: Number(id), situacao: 'cumpre', porque: 'Confere.', comoCorrigir: '', correcao: { campo: 'nenhum', valor: '' } },
            );
            return { stop_reason: 'end_turn', usage, parsed_output: { vereditos, resumo: cobre ? '1 regra quebrada: o gancho cobre a câmera' : 'Tudo certo' } };
          }
          return { stop_reason: 'end_turn', usage, parsed_output: {} };
        },
      },
    });
  });
  await nav.getByRole('button', { name: 'Hoje', exact: true }).click();
  await nav.getByRole('button', { name: 'Regras', exact: true }).click();
  await escrever.getByLabel('Escreva uma regra do seu jeito').fill('nunca colocar texto em cima da cam do streamer, quando tiver cam');
  await escrever.getByRole('button', { name: 'Ver como o Revisor entende' }).click();
  await escrever.getByRole('heading', { name: 'Como o Revisor entendeu' }).waitFor();
  assert.match(await escrever.getByLabel('Texto da regra').inputValue(), /^Nunca colocar texto \(gancho, legenda ou emoji\) em cima da câmera/);
  assert.equal(await escrever.getByRole('group', { name: 'Quando um corte quebrar a regra' }).getByRole('button', { name: 'Segura a publicação' }).getAttribute('aria-pressed'), 'true');
  await escrever.getByText('Olha os quadros da prévia e o mapa do quadro').waitFor();
  await foto(janela, 'regras-entendida');
  await escrever.getByRole('button', { name: 'Guardar regra' }).click();
  await escrever.getByText('Regra guardada.').waitFor();
  const naTela = janela.getByRole('region', { name: 'Na tela', exact: true });
  await naTela.getByText('Ainda não conferida em nenhum corte').waitFor();
  assert.equal(await naTela.getByRole('button', { name: /Segura a publicação/ }).count(), 1);

  // um corte "Webcam + jogo" com o gancho no lugar padrão: sem prévia, a bancada confere sem ver a tela
  const corteDasRegras = await janela.evaluate(async () => {
    const fonte = (await window.gume.chamar('fontes:listar')).find((f) => f.titulo === 'gravacao de teste');
    return (await window.gume.chamar('cortes:criar', { fonteId: fonte.id, trechos: [{ inicio: 3, fim: 9 }], gancho: 'TEXTO EM CIMA DA CAM' })).id;
  });
  await nav.getByRole('button', { name: 'Hoje', exact: true }).click();
  await nav.getByRole('button', { name: 'Regras', exact: true }).click();
  const bancada = janela.getByRole('region', { name: 'Bancada de teste' });
  await bancada.getByLabel('Corte para testar').selectOption({ label: 'TEXTO EM CIMA DA CAM' });
  await bancada.getByText('Este corte ainda não foi conferido.').waitFor();
  await bancada.getByRole('button', { name: 'Conferir este corte' }).click();
  await bancada.getByText('Conferido sem ver o vídeo').waitFor();
  await bancada.getByText('2 cumprem').waitFor();
  assert.equal(await app.evaluate(() => globalThis.gumeTeste.conferencias.at(-1).imagens), 0);
  await bancada.getByRole('button', { name: 'Abrir no editor' }).click();
  await janela.getByRole('heading', { level: 1, name: 'TEXTO EM CIMA DA CAM' }).waitFor();

  // a prévia fica pronta e o Revisor olha sozinho: agora ele vê o gancho sobre a câmera
  const regrasDoCorte = janela.getByRole('region', { name: 'Regras da conta' });
  await regrasDoCorte.getByText('2 cumprem').waitFor();
  await janela.getByRole('button', { name: 'Renderizar prévia' }).first().click();
  await regrasDoCorte.getByText('1 quebra', { exact: true }).waitFor({ timeout: 120_000 });
  await regrasDoCorte.getByText('A parte de cima do gancho fica sobre a câmera do streamer.').waitFor();
  await regrasDoCorte.getByText(/O gancho entra \d+ px na câmera/).waitFor();
  const olhou = await app.evaluate(() => globalThis.gumeTeste.conferencias.at(-1));
  assert.equal(olhou.imagens, 1, 'o Revisor recebe a folha de quadros da prévia');
  assert.match(olhou.texto, /6 quadros da prévia, em 3 colunas/);
  assert.match(olhou.texto, /Câmera do streamer: de 0 a \d+ px/);
  await janela.getByText('Uma regra quebrada segura a publicação').waitFor();
  const recusa = () => janela.evaluate((id) => window.gume.chamar('fila:conferir', id).then(() => '', (e) => e.message), corteDasRegras);
  assert.match(await recusa(), /As regras da conta seguram este corte.*em cima da câmera/s);
  await regrasDoCorte.scrollIntoViewIfNeeded();
  await foto(janela, 'corte-regras-quebra');

  // "Seguir mesmo assim" é da pessoa: a trava solta, e volta se ela mudar de ideia
  await regrasDoCorte.getByRole('button', { name: 'Seguir mesmo assim' }).click();
  await regrasDoCorte.getByText('Você decidiu seguir mesmo assim').waitFor();
  assert.doesNotMatch(await recusa(), /seguram este corte/);
  await regrasDoCorte.getByRole('button', { name: 'Voltar a valer neste corte' }).click();
  await regrasDoCorte.getByText('Segura a publicação').waitFor();

  // a correção do Revisor entra com um clique; a prévia nova é conferida de novo e passa
  await regrasDoCorte.getByRole('button', { name: 'Aplicar correção' }).click();
  const ganchoDasRegras = janela.getByRole('region', { name: 'Gancho na tela' });
  assert.equal(await ganchoDasRegras.getByRole('button', { name: 'Abaixo da câmera' }).getAttribute('aria-pressed'), 'true');
  await regrasDoCorte.getByText('Correção aplicada. Renderize a prévia').waitFor();
  await regrasDoCorte.getByText('O corte mudou depois desta conferência').waitFor();
  await regrasDoCorte.getByRole('button', { name: 'Renderizar prévia' }).click();
  await regrasDoCorte.getByText('2 cumprem').waitFor({ timeout: 120_000 });
  await regrasDoCorte.getByText('O gancho fica fora da câmera').waitFor();
  await janela.getByText('Regras da conta conferidas').waitFor();
  assert.match(await app.evaluate(() => globalThis.gumeTeste.conferencias.at(-1).texto), /posição "Abaixo da câmera"/);
  assert.doesNotMatch(await recusa(), /seguram este corte/);
  await regrasDoCorte.scrollIntoViewIfNeeded();
  await foto(janela, 'corte-regras');

  // de volta às regras: o placar de cada uma conta o que aconteceu, e o Revisor pode parar de conferir sozinho
  await regrasDoCorte.getByRole('button', { name: 'Ver as 2 regras da conta' }).click();
  await janela.getByRole('heading', { level: 1, name: 'Regras', exact: true }).waitFor();
  await naTela.getByText('Cumprida no corte conferido').waitFor();
  await foto(janela, 'regras');
  await janela.getByRole('region', { name: 'Bancada de teste' }).scrollIntoViewIfNeeded();
  await foto(janela, 'regras-bancada');
  const sozinho = janela.getByRole('checkbox', { name: /Conferir sozinho depois de cada prévia/ });
  await sozinho.click();
  await janela.waitForFunction(async () => (await window.gume.chamar('regras:abrir')).automatica === false);
  await sozinho.click();
  await janela.waitForFunction(async () => (await window.gume.chamar('regras:abrir')).automatica === true);
  // desligar uma regra tira ela dos pedidos; apagar pede uma segunda confirmação
  await janela.getByRole('checkbox', { name: /Regra ligada: O gancho tem no máximo 7 palavras/ }).click();
  await janela.waitForFunction(async () => (await window.gume.chamar('regras:abrir')).regras.filter((r) => r.ativa).length === 1);
  await janela.getByRole('checkbox', { name: /Regra ligada: O gancho tem no máximo 7 palavras/ }).click();
  await janela.waitForFunction(async () => (await window.gume.chamar('regras:abrir')).regras.filter((r) => r.ativa).length === 2);
  await app.evaluate(() => globalThis.gumeTeste.usarClienteDeTeste(null));

  // ---------- Aparência: claro e escuro em todas as telas, e de volta ao do Windows ----------
  await nav.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await janela.getByRole('tab', { name: 'Geral' }).click();
  const tema = janela.getByRole('group', { name: 'Tema' });
  const TELAS_DO_TEMA = ['Ajustes', 'Hoje', 'Corte', 'Fila', 'Conta', 'Desempenho', 'Assistente', 'Momentos', 'Radar', 'Criadores', 'Regras'];
  for (const [botao, escuro, fundo] of [['Claro', false, 'rgb(242, 242, 247)'], ['Escuro', true, 'rgb(15, 15, 17)']]) {
    await nav.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await tema.getByRole('button', { name: botao }).click();
    await janela.waitForFunction((e) => matchMedia('(prefers-color-scheme: dark)').matches === e, escuro);
    assert.equal(await janela.evaluate(() => getComputedStyle(document.body).backgroundColor), fundo);
    for (const rotulo of TELAS_DO_TEMA) {
      await nav.getByRole('button', { name: rotulo, exact: true }).click();
      await janela.getByRole('heading', { level: 1 }).first().waitFor();
      await janela.waitForTimeout(300);
      await foto(janela, `${escuro ? 'escuro' : 'claro'}-${rotulo.toLowerCase()}`);
    }
  }
  assert.equal(await janela.evaluate(() => window.gume.chamar('tema:ler')), 'escuro');
  await nav.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await tema.getByRole('button', { name: 'Igual ao Windows' }).click();
  await janela.waitForFunction(async () => (await window.gume.chamar('tema:ler')) === 'sistema');

  // ---------- Espaço em disco: a lista libera o automático, e apagar tira só o vídeo ----------
  const velho = (await janela.evaluate(() => window.gume.chamar('cortes:listar'))).find((c) => c.titulo === 'A BIKE SAIU CARA');
  const pastaDoVelho = (await janela.evaluate((id) => window.gume.chamar('cortes:abrir', id), velho.id)).pasta;
  assert.ok(fs.existsSync(path.join(pastaDoVelho, 'corte.mp4')));
  await app.evaluate((_, d) => globalThis.gumeTeste.fingirPublicado(d), { id: velho.id, quando: '2025-01-02 18:00' });
  const espaco = janela.getByRole('region', { name: 'Espaço em disco' });
  const limparSozinho = espaco.getByRole('switch', { name: /Limpar sozinho/ });
  assert.equal(await limparSozinho.isDisabled(), true, 'o automático espera a lista');
  await espaco.getByRole('button', { name: 'Ver o que seria apagado' }).click();
  await espaco.getByRole('group', { name: 'Cortes publicados' }).getByText('A BIKE SAIU CARA').waitFor();
  await limparSozinho.check();
  await janela.waitForFunction(async () => (await window.gume.chamar('limpeza:abrir')).ajustes.automatica === true);
  await espaco.getByLabel('Apagar cortes publicados há mais de').selectOption('60');
  await janela.waitForFunction(async () => (await window.gume.chamar('limpeza:abrir')).ajustes.automatica === false);
  await espaco.getByRole('button', { name: 'Ver o que seria apagado' }).click();
  await espaco.getByRole('button', { name: 'Manter sempre: A BIKE SAIU CARA' }).click();
  await espaco.getByText('Nada para apagar com estes ajustes.').waitFor();
  await espaco.getByText('Mantidos sempre (1)').click();
  await espaco.getByRole('button', { name: 'Deixar de manter: A BIKE SAIU CARA' }).click();
  await espaco.getByRole('button', { name: /Apagar de vez 1 vídeo/ }).waitFor();
  await espaco.scrollIntoViewIfNeeded();
  await foto(janela, 'limpeza');
  await espaco.getByRole('button', { name: /Apagar de vez 1 vídeo/ }).click();
  await espaco.getByText('Limpeza concluída.').waitFor();
  assert.ok(!fs.existsSync(path.join(pastaDoVelho, 'corte.mp4')), 'o vídeo saiu');
  assert.ok(fs.existsSync(path.join(pastaDoVelho, 'previa.jpg')), 'a miniatura ficou');

  // ---------- Reabrir: a pasta de trabalho e os dados continuam lá ----------
  await app.close();
  ({ app, janela } = await abrir());
  await janela.getByRole('region', { name: 'Etapas' }).getByRole('button', { name: /^3 Corte/ }).waitFor();
  assert.equal(await janela.locator('dialog[open]').count(), 0, 'o guia só abre sozinho no primeiro acesso');
  const criadores = await janela.evaluate(() => window.gume.chamar('criadores:listar'));
  assert.deepEqual(
    criadores.map((c) => [c.nome, c.status, c.cortes, c.cameras.length]),
    [
      ['Gameplay própria', 'liberado', 2, 0],
      ['alanzoka', 'liberado', 1, 1],
      ['Cassito', 'liberado', 0, 0],
      // o quinto é o corte criado para conferir as regras
      ['Cellbit', 'liberado', 5, 2],
      ['Gaules', 'liberado', 0, 0],
      ['Sem prova', 'liberado', 0, 0],
    ],
  );

  assert.deepEqual(erros, [], 'sem erros no console da interface');
  console.log(JSON.stringify({ ok: true, electron: info.electron, sqlite: info.sqlite }));
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
