// Publica cortes no TikTok pelo navegador (TikTok Studio), usando o Chrome do robô (perfil próprio).
// Lê tudo do post.md do corte: legenda, hashtags, "Agendar:" e "Conteúdo gerado por IA:".
//
// args:
//   login                         login no TikTok (uma vez; fica salvo no perfil)
//   _ = pastas de corte           prepara o post; a pessoa confere e clica em Publicar
//   auto                          ele mesmo publica (ou agenda)
//   fila                          todos os cortes com "Agendar:" preenchido e ainda não postados
//   status                        mostra a fila
//   agendar "2026-11-27 18:30" (sobrepõe o post.md) · agora (ignora o Agendar do post.md)
//   video <arquivo.mp4> (outro vídeo da pasta, ex.: versão dublada; liga o rótulo de IA)
//   ia / sem-ia · espera 20 (minutos esperando o clique, no modo revisão; 0 = não espera)
//   sem-mencao (não transforma @criador em menção) · sem-credito (permite post de terceiro sem @)
import path from 'node:path';
import { entrada, falhar, ensureDir } from '../nucleo/index.mjs';
import { abrirNavegador, logadoTikTok, abaTikTok, cfgPublicar, pastaPublicar } from '../nucleo/navegador.mjs';
import * as post from './post.mjs';
import { preencherLegenda } from './legenda.mjs';

export const publicar = entrada(async function publicar(args, ctx) {
  const { raiz: ROOT, dados: DATA, saida: OUTPUT } = ctx;
  const PASTA_PUBLICAR = pastaPublicar();
  const cfg = cfgPublicar();
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const rel = (p) => path.relative(ROOT, p);
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  // ---------- post.md (ver post.mjs) ----------
  const opcoesPost = { raiz: ROOT, video: args.video, semCredito: !!args['sem-credito'] };
  const lerPost = (alvo) => post.lerPost(alvo, opcoesPost);
  const validar = (p) => post.validar(p, opcoesPost);
  const registrar = (p, status) => post.registrar(p, status, { raiz: ROOT, dados: DATA });
  const listarFila = () => post.listarFila({ ...opcoesPost, saida: OUTPUT, agendarMinMinutos: cfg.agendar_min_minutos });
  const { montarTexto, lerAgenda, fmtData } = post;

  // ---------- navegador ----------
  async function foto(page, nome) {
    ensureDir(PASTA_PUBLICAR);
    const f = path.join(PASTA_PUBLICAR, `${nome}.png`);
    await page.screenshot({ path: f }).catch(() => {});
    return f;
  }

  // Fecha balões de novidade/tour ("Entendi") que cobrem a tela.
  async function fecharAvisos(page) {
    for (const nome of ['Entendi', 'Got it', 'OK']) {
      const b = page.getByRole('button', { name: nome, exact: true });
      if (await b.first().isVisible().catch(() => false)) await b.first().click().catch(() => {});
    }
  }

  // Clica num botão de diálogo, se aparecer (ex.: "Permitir" no agendamento).
  async function responderDialogo(page, nomes, ms = 3000) {
    const fim = Date.now() + ms;
    while (Date.now() < fim) {
      for (const nome of nomes) {
        const b = page.locator('[role=dialog] button, [role=alertdialog] button, .TUXModal button').filter({ hasText: new RegExp(`^\\s*${nome}\\s*$`) });
        if (await b.first().isVisible().catch(() => false)) {
          await b.first().click();
          return nome;
        }
      }
      await espera(250);
    }
    return null;
  }

  // Campo escondido de envio de vídeo. O `accept` já foi "video/*" e hoje é a lista de extensões
  // (".mp4,.mov,..."): o seletor aceita os dois jeitos.
  const CAMPO_VIDEO = 'input[type=file][accept*=video], input[type=file][accept*=".mp4"]';

  async function abrirUpload(context) {
    const page = await abaTikTok(context);
    page.on('dialog', (d) => d.accept().catch(() => {})); // "sair da página?" de um upload anterior
    await page.bringToFront();
    await page.goto(cfg.upload_url, { waitUntil: 'domcontentloaded' });
    if (/login/.test(page.url())) falhar('Sessão do TikTok expirou. Rode: node scripts/publicar.mjs --login');
    try {
      await page.locator(CAMPO_VIDEO).first().waitFor({ state: 'attached', timeout: 60000 });
    } catch {
      const f = await foto(page, 'upload-sem-campo');
      falhar(`O TikTok Studio abriu, mas não achei o campo de envio de vídeo (a página pode ter mudado). Print: ${rel(f)}`);
    }
    await fecharAvisos(page);
    return page;
  }

  // Playwright via CDP não transfere arquivo > 50 MB; o Chrome lê direto do disco (mesma máquina).
  async function enviarVideo(context, page, video) {
    const cdp = await context.newCDPSession(page);
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: CAMPO_VIDEO });
    if (!nodeId) falhar('Campo de upload não encontrado na página do TikTok Studio.');
    await cdp.send('DOM.setFileInputFiles', { files: [video], nodeId });
    await cdp.detach().catch(() => {});
    const status = page.locator('[data-e2e=upload_status_container]');
    await status.waitFor({ timeout: 60000 });
    const fim = Date.now() + 15 * 60000;
    while (Date.now() < fim) {
      const t = (await status.innerText().catch(() => '')) || '';
      if (/Enviado|Uploaded/i.test(t)) return t.replace(/\s+/g, ' ');
      if (/falh|erro|failed/i.test(t)) falhar(`Upload falhou: ${t}`);
      await espera(1500);
    }
    falhar('Upload não terminou em 15 minutos.');
  }

  async function marcarIA(page, ligar) {
    const box = page.locator('[data-e2e=aigc_container]');
    if (!(await box.count())) return 'sem opção';
    const input = box.locator('input[type=checkbox]').first();
    const atual = await input.isChecked().catch(() => false);
    if (atual !== ligar) {
      // a opção fica escondida em "Exibir mais"
      if (!(await box.isVisible())) await page.locator('[data-e2e=advanced_settings_container]').getByText(/Exibir mais|Show more/).click();
      await box.scrollIntoViewIfNeeded();
      await box.locator('.Switch__root').first().click();
      // ao ligar, o TikTok pede confirmação ("Agora não" / "Ativar")
      if (ligar) await responderDialogo(page, ['Ativar', 'Turn on'], 4000);
      await espera(500);
    }
    return (await input.isChecked().catch(() => ligar)) ? 'ligado' : 'desligado';
  }

  // Os seletores de data/hora não fecham com Esc: clicar no próprio campo de novo fecha.
  async function fecharPicker(page, sel) {
    const trig = page.locator(sel);
    for (let i = 0; i < 3; i++) {
      if ((await trig.getAttribute('aria-expanded')) !== 'true') return;
      await trig.click();
      await espera(300);
    }
  }

  async function agendar(page, dt) {
    const cont = page.locator('[data-e2e=schedule_container]');
    await cont.scrollIntoViewIfNeeded();
    await cont.locator('label').filter({ hasText: /^\s*Programar\s*$/ }).click();
    await responderDialogo(page, ['Permitir', 'Allow'], 4000);
    const pickData = page.locator('[aria-label="Select date"]');
    await pickData.waitFor({ timeout: 10000 });

    // data
    await pickData.click();
    const rotulo = new RegExp(`, ${dt.getDate()} de ${MESES[dt.getMonth()]} de ${dt.getFullYear()}$`, 'i');
    for (let i = 0; ; i++) {
      const dias = page.locator('.DatePicker__day');
      await dias.first().waitFor({ timeout: 5000 });
      const n = await dias.count();
      let alvo = null;
      for (let k = 0; k < n && !alvo; k++) if (rotulo.test((await dias.nth(k).getAttribute('aria-label')) || '')) alvo = dias.nth(k);
      if (alvo) {
        if ((await alvo.getAttribute('data-disabled')) === 'true')
          falhar(`O TikTok não deixa agendar para ${fmtData(dt)} (fora da janela permitida).`);
        await alvo.click();
        break;
      }
      if (i >= 2) falhar(`Não achei o dia ${fmtData(dt)} no calendário.`);
      await page.getByRole('button', { name: 'Next month' }).click();
      await espera(400);
    }
    await espera(400);
    await fecharPicker(page, '[aria-label="Select date"]');

    // hora
    const hh = String(dt.getHours()).padStart(2, '0');
    const mm = String(dt.getMinutes()).padStart(2, '0');
    await page.locator('[aria-label="Select time"]').click();
    const h = page.locator(`[aria-label="Hours ${hh}"]`);
    await h.waitFor({ timeout: 5000 });
    if ((await h.getAttribute('data-disabled')) === 'true') falhar(`Horário ${hh}:${mm} indisponível nesse dia.`);
    await h.click();
    await espera(300);
    const m = page.locator(`[aria-label="Minutes ${mm}"]`);
    if ((await m.getAttribute('data-disabled')) === 'true') falhar(`Horário ${hh}:${mm} indisponível nesse dia.`);
    await m.click();
    await espera(300);
    await fecharPicker(page, '[aria-label="Select time"]');

    const vData = (await pickData.locator('.Picker__value').innerText()).trim();
    const vHora = (await page.locator('[aria-label="Select time"] .Picker__value').innerText()).trim();
    const okData = vData.toLowerCase() === `${dt.getDate()} de ${MESES_CURTOS[dt.getMonth()]} de ${dt.getFullYear()}`;
    const okHora = vHora === `${hh}:${mm}`;
    if (!okData || !okHora) falhar(`O agendamento ficou "${vData} ${vHora}", diferente de ${fmtData(dt)}.`);
    const fuso = await page.locator('[data-e2e=schedule_container] .Select__searchInput').inputValue().catch(() => '');
    return `${vData} ${vHora} ${fuso}`.trim();
  }

  // Lê a verificação de direitos autorais de música (leva ~30s). Não espera a "verificação de conteúdo" (~10 min).
  async function verificacaoMusica(page, maxMs = 120000) {
    const box = page.locator('[data-e2e=copyright_container]');
    if (!(await box.count())) return { estado: 'sem verificação', texto: '' };
    const fim = Date.now() + maxMs;
    let t = '';
    while (Date.now() < fim) {
      t = (await box.innerText().catch(() => '')).replace(/\s+/g, ' ');
      if (!/andamento|in progress|verificando/i.test(t)) break;
      await espera(3000);
    }
    if (/andamento|in progress/i.test(t)) return { estado: 'em andamento', texto: t };
    if (/nenhum problema|no issues|sem problema/i.test(t)) return { estado: 'ok', texto: t };
    const resto = t.replace(/Verificação de direitos autorais de música/i, '').trim();
    if (/problema|issue|restri|violação|copyright/i.test(resto)) return { estado: 'problema', texto: t };
    return { estado: resto ? 'desconhecido' : 'sem aviso', texto: t };
  }

  // Espera o post sair: a página vai para a lista de publicações ou o formulário some.
  async function esperarPublicacao(page, ms) {
    const fim = Date.now() + ms;
    while (Date.now() < fim) {
      if (page.isClosed()) return false;
      const url = page.url();
      if (/tiktokstudio\/content|\/manage|\/creator-center\/content/.test(url)) return true;
      const toast = page.locator('.TUXTopToast, [role=status], [class*=toast]').filter({ hasText: /publicad|programad|agendad|posted|scheduled/i });
      if (await toast.first().isVisible().catch(() => false)) return true;
      await espera(1500);
    }
    return false;
  }

  // ---------- fluxo de um post ----------
  async function publicarUm(context, alvo, { auto }) {
    const p = lerPost(alvo);
    const nome = path.basename(p.pasta);
    if (args.video && /dublad/i.test(args.video) && !args['sem-ia']) p.ia = true;
    if (args.ia) p.ia = true;
    if (args['sem-ia']) p.ia = false;
    const erros = validar(p);
    if (erros.length) falhar(`${nome}: não dá para publicar:\n  - ${erros.join('\n  - ')}`);

    let dt = null;
    const agendaTxt = args.agora ? '' : args.agendar || p.agendar;
    if (agendaTxt) {
      dt = lerAgenda(agendaTxt);
      const min = Date.now() + cfg.agendar_min_minutos * 60000;
      if (dt.getTime() < min) falhar(`${nome}: horário ${fmtData(dt)} está no passado ou a menos de ${cfg.agendar_min_minutos} min.`);
      if (dt.getTime() > Date.now() + 10 * 86400000) falhar(`${nome}: o TikTok só agenda até 10 dias à frente (${fmtData(dt)}).`);
    }
    const texto = montarTexto(p);
    ctx.log(`\n▶ ${nome}: ${rel(p.video)}`);
    ctx.log(`  ${dt ? 'agendar para ' + fmtData(dt) : 'publicar agora'} · IA: ${p.ia ? 'sim' : 'não'} · modo: ${auto ? 'automático' : 'revisão'}`);

    ctx.progresso(null, 'Abrindo o TikTok Studio');
    const page = await abrirUpload(context);
    ctx.progresso(null, 'Enviando o vídeo ao TikTok');
    const up = await enviarVideo(context, page, p.video);
    ctx.log(`  upload: ${up}`);
    await fecharAvisos(page);

    ctx.progresso(null, 'Preenchendo a legenda');
    const leg = await preencherLegenda(page, texto, { semMencao: !!args['sem-mencao'] });
    ctx.log(`  legenda: ${leg.confere ? 'ok' : 'CONFERIR'} (${leg.final.length} caracteres)`);
    if (!leg.confere) ctx.log(`    esperado: ${texto.replace(/\s+/g, ' ')}\n    ficou:    ${leg.final}`);
    if (leg.naoEscolhidos.length) ctx.log(`  sem sugestão do TikTok (ficou texto comum): ${leg.naoEscolhidos.join(' ')}`);

    const ia = await marcarIA(page, p.ia);
    ctx.log(`  rótulo de IA: ${ia}`);

    let quando = 'agora';
    if (dt) {
      ctx.progresso(null, 'Marcando o horário');
      quando = await agendar(page, dt);
      ctx.log(`  agendado no formulário: ${quando}`);
    }

    ctx.progresso(null, 'Esperando a verificação de música');
    const musica = await verificacaoMusica(page);
    ctx.log(`  direitos autorais de música: ${musica.estado}${/problema|desconhecido|andamento/.test(musica.estado) ? ' — ' + musica.texto.slice(0, 160) : ''}`);
    const shot = await foto(page, `${nome}-pronto`);
    ctx.log(`  print do formulário: ${rel(shot)}`);

    const statusFinal = () => (dt ? `agendado para ${fmtData(dt)} (enviado em ${fmtData(new Date())})` : `postado em ${fmtData(new Date())}`);
    const botao = page.locator('[data-e2e=post_video_button]');

    if (!auto) {
      const min = args.espera !== undefined ? Number(args.espera) : 20;
      ctx.log(`  ✋ Modo revisão: confira no Chrome e clique em "${dt ? 'Programar' : 'Publicar'}".`);
      if (!min) return { nome, status: 'preenchido (aguardando você)' };
      ctx.log(`     Esperando até ${min} min para registrar...`);
      ctx.progresso(null, `Confira no Chrome e clique em ${dt ? 'Programar' : 'Publicar'}`);
      if (await esperarPublicacao(page, min * 60000)) {
        const st = statusFinal();
        registrar(p, st);
        ctx.log(`  ✔ ${st}`);
        return { nome, status: st };
      }
      ctx.log('  ⏸ Não vi a publicação. Nada foi registrado.');
      return { nome, status: 'não publicado' };
    }

    if (musica.estado === 'problema') falhar(`${nome}: a verificação de música apontou problema. Publique à mão se quiser arriscar.`);
    if (!leg.confere) falhar(`${nome}: a legenda no formulário não bate com o post.md. Confira no Chrome.`);
    ctx.progresso(null, dt ? 'Agendando' : 'Publicando');
    await botao.scrollIntoViewIfNeeded();
    await botao.click();
    // confirmações que podem aparecer (verificação ainda rodando etc.)
    await responderDialogo(page, ['Publicar agora', 'Publicar', 'Programar', 'Post now', 'Schedule', 'Continuar'], 6000);
    if (await esperarPublicacao(page, 3 * 60000)) {
      const st = statusFinal();
      registrar(p, st);
      ctx.log(`  ✔ ${st}`);
      return { nome, status: st };
    }
    const f = await foto(page, `${nome}-apos-clique`);
    falhar(`${nome}: cliquei em publicar mas não vi a confirmação. Veja ${rel(f)} e o Chrome.`);
  }

  async function login() {
    ensureDir(PASTA_PUBLICAR);
    const { browser, context } = await abrirNavegador('https://www.tiktok.com/login/qrcode');
    if (await logadoTikTok(context)) {
      ctx.log('Já está logado no TikTok neste perfil.');
      await browser.close();
      return;
    }
    const page = await abaTikTok(context);
    if (!/login/.test(page.url())) await page.goto('https://www.tiktok.com/login/qrcode');
    await page.bringToFront();
    const qr = path.join(PASTA_PUBLICAR, 'login-qr.png');
    ctx.log('Faça login na janela do Chrome que abriu (QR code no app do TikTok, ou e-mail/senha).');
    ctx.log(`Imagem da tela de login (atualizada a cada 20s): ${qr}`);
    const fim = Date.now() + Number(args.timeout || 600) * 1000;
    let ultimaFoto = 0;
    while (Date.now() < fim) {
      if (await logadoTikTok(context)) {
        ctx.log('Login feito. A sessão fica salva no perfil do robô.');
        await browser.close();
        return;
      }
      if (Date.now() - ultimaFoto > 20000) {
        await page.screenshot({ path: qr }).catch(() => {});
        ultimaFoto = Date.now();
      }
      await espera(2000);
    }
    await browser.close();
    falhar('Tempo esgotado sem login. Rode de novo: node scripts/publicar.mjs --login');
  }

  // ---------- main ----------
  if (args.login) {
    await login();
  } else if (args.status) {
    const fila = listarFila();
    if (!fila.length) ctx.log('Fila vazia (nenhum post.md com "Agendar:" preenchido e ainda não postado).');
    for (const it of fila)
      ctx.log(`${it.dt ? fmtData(it.dt) : '??'}  ${path.basename(it.pasta)}${it.erros.length ? '  ⚠ ' + it.erros.join('; ') : ''}`);
    return { fila };
  } else if (args.fila || args._.length) {
    const { browser, context } = await abrirNavegador();
    if (!(await logadoTikTok(context))) {
      await browser.close();
      falhar('Não está logado no TikTok. Rode: node scripts/publicar.mjs --login');
    }
    const alvos = args.fila ? listarFila().filter((it) => !it.erros.length).map((it) => it.pasta) : args._;
    if (args.fila) ctx.log(`Fila: ${alvos.length} post(s).`);
    const resultados = [];
    let falhou = false;
    for (let i = 0; i < alvos.length; i++) {
      try {
        resultados.push(await publicarUm(context, alvos[i], { auto: !!args.auto }));
      } catch (e) {
        falhou = true;
        ctx.aviso(`  ✖ ${e.message}`);
        resultados.push({ nome: path.basename(alvos[i]), status: 'erro', erro: e.message });
        if (args.fila) break; // não insiste: o problema pode ser a tela ter mudado
      }
      if (i < alvos.length - 1) {
        const [a, b] = cfg.pausa;
        const s = Math.round(a + Math.random() * (b - a));
        ctx.log(`  pausa de ${s}s antes do próximo...`);
        await espera(s * 1000);
      }
    }
    ctx.log('\nResumo:');
    for (const r of resultados) ctx.log(`- ${r.nome}: ${r.status}`);
    await browser.close();
    return { resultados, codigoSaida: falhou ? 1 : 0 };
  } else {
    falhar('Uso: node scripts/publicar.mjs --login | <pasta do corte> [--auto] [--agendar "AAAA-MM-DD HH:MM"] | --fila [--auto] | --status');
  }
});
