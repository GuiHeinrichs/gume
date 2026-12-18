// Mexe nos posts que já estão na conta do TikTok, pelo TikTok Studio no Chrome do robô:
// editar legenda e permissões, mudar quem vê, fixar no topo e excluir (o que também cancela um agendamento).
// A lista dos posts vem da mesma leitura do desempenho (engine/desempenho).
//
// Mapa da tela (conferido em 04/12/2026):
//   lista  tiktokstudio/content: cada linha é [data-tt=components_RowLayout_FlexRow] com o link /video/<id>;
//          quem vê [data-tt=components_PrivacyCell_TUXButton] → opções [data-tt=components_Select_FlexRow];
//          menu "…" [data-tt=components_ActionCell_Clickable] → itens [data-tt=components_ActionCell_TUXText]
//          (Fixar no topo, Baixar, Excluir).
//   edição tiktokstudio/upload/post/<id>: legenda [data-e2e=caption_container] (o mesmo editor do envio),
//          [data-e2e=user_perm_container] com as caixas Comentário e Reutilização de conteúdo, botão Salvar.
//          O TikTok só deixa editar a legenda uma vez por dia e nos 7 primeiros dias.
import path from 'node:path';
import { entrada, falhar, ensureDir } from '../nucleo/index.mjs';
import { abrirNavegador, logadoTikTok, pastaPublicar } from '../nucleo/navegador.mjs';
import { preencherLegenda } from '../publicar/legenda.mjs';

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const LISTA = 'https://www.tiktok.com/tiktokstudio/content?lang=pt-BR';
const ROTULO_QUEM_VE = { todos: 'Todos', amigos: 'Amigos', 'somente-eu': 'Somente eu' };

function idValido(id) {
  const s = String(id ?? '');
  if (!/^\d{15,25}$/.test(s)) falhar('Identificador de post do TikTok inválido.');
  return s;
}

// Abre uma aba do Chrome do robô, roda a ação e fecha. Sem login, para antes de mexer em qualquer coisa.
async function comAba(acao) {
  const { browser, context } = await abrirNavegador();
  try {
    if (!(await logadoTikTok(context))) falhar('O Chrome de publicação não está logado no TikTok. Conecte a conta em Ajustes.');
    const page = await context.newPage();
    page.on('dialog', (d) => d.accept().catch(() => {}));
    try {
      return await acao(page);
    } finally {
      await page.close().catch(() => {});
    }
  } finally {
    await browser.close().catch(() => {});
  }
}

async function foto(page, nome) {
  const pasta = pastaPublicar();
  ensureDir(pasta);
  const arquivo = path.join(pasta, `${nome}-${Date.now()}.png`);
  await page.screenshot({ path: arquivo }).catch(() => {});
  return arquivo;
}

async function fecharAvisos(page) {
  for (const nome of ['Entendi', 'Got it', 'OK']) {
    const b = page.getByRole('button', { name: nome, exact: true });
    if (await b.first().isVisible().catch(() => false)) await b.first().click().catch(() => {});
  }
}

// Aviso que o TikTok mostrou (toast, alerta ou diálogo), para explicar uma recusa.
async function avisoNaTela(page) {
  const textos = await page
    .locator('[role=alert], [role=alertdialog], .TUXTopToast, [class*="toast" i], [class*="Toast"]')
    .allInnerTexts()
    .catch(() => []);
  return textos.map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ');
}

// Clica num botão de diálogo, se aparecer.
async function responderDialogo(page, nomes, ms = 4000) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    for (const nome of nomes) {
      const b = page.locator('[role=dialog] button, [role=alertdialog] button, .TUXModal button').filter({ hasText: new RegExp(`^\\s*${nome}\\s*$`, 'i') });
      if (await b.first().isVisible().catch(() => false)) {
        await b.first().click();
        return nome;
      }
    }
    await espera(250);
  }
  return null;
}

// A linha do post na lista de publicações. A lista carrega aos poucos: rola até achar.
async function linhaDoPost(page, id) {
  await page.goto(LISTA, { waitUntil: 'domcontentloaded' });
  if (/login/.test(page.url())) falhar('A sessão do TikTok expirou. Conecte a conta de novo em Ajustes.');
  await page.locator('[data-tt="components_RowLayout_FlexRow"]').first().waitFor({ timeout: 45000 });
  await fecharAvisos(page);
  const linha = page.locator('[data-tt="components_RowLayout_FlexRow"]').filter({ has: page.locator(`a[href*="/video/${id}"]`) }).first();
  for (let i = 0; i < 25; i++) {
    if (await linha.count()) {
      await linha.scrollIntoViewIfNeeded().catch(() => {});
      return linha;
    }
    await page.mouse.move(700, 600);
    await page.mouse.wheel(0, 3000);
    await page.evaluate(() => document.querySelectorAll('*').forEach((e) => { if (e.scrollHeight > e.clientHeight + 200) e.scrollTop = e.scrollHeight; }));
    await espera(1500);
  }
  falhar('Esse post não apareceu na lista de publicações do TikTok Studio (talvez já tenha sido excluído).');
}

async function abrirMenu(page, linha) {
  await linha.hover();
  await linha.locator('[data-tt="components_ActionCell_Clickable"]').first().click();
  const itens = page.locator('[data-tt="components_ActionCell_TUXText"]');
  await itens.first().waitFor({ state: 'visible', timeout: 10000 });
  return itens;
}

// params: { id, quemVe: 'todos' | 'amigos' | 'somente-eu' } → { quemVe }
export const privacidadeDoPost = entrada(async function privacidadeDoPost(params, ctx) {
  const id = idValido(params?.id);
  const rotulo = ROTULO_QUEM_VE[params?.quemVe];
  if (!rotulo) falhar('Escolha quem pode ver: todos, amigos ou somente eu.');
  return comAba(async (page) => {
    ctx.progresso(null, 'Abrindo a lista de publicações');
    const linha = await linhaDoPost(page, id);
    const botao = linha.locator('[data-tt="components_PrivacyCell_TUXButton"]').first();
    if (await botao.isDisabled().catch(() => false)) falhar('O TikTok não deixa mudar quem vê este post agora (agendado ou em análise).');
    if ((await botao.innerText()).trim() === rotulo) return { quemVe: params.quemVe };
    ctx.progresso(null, `Mudando para "${rotulo}"`);
    await botao.click();
    const opcao = page.locator('[data-tt="components_Select_FlexRow"]').filter({ hasText: new RegExp(`^\\s*${rotulo}\\s*$`) }).first();
    await opcao.waitFor({ state: 'visible', timeout: 10000 });
    await opcao.click();
    await responderDialogo(page, ['Confirmar', 'Alterar', 'OK'], 3000);
    const fim = Date.now() + 15000;
    while (Date.now() < fim) {
      if ((await botao.innerText().catch(() => '')).trim() === rotulo) return { quemVe: params.quemVe };
      await espera(500);
    }
    const aviso = await avisoNaTela(page);
    const print = await foto(page, 'privacidade');
    falhar(`O TikTok não confirmou a mudança de quem vê${aviso ? `: ${aviso}` : ''}. Print em ${print}.`);
  });
});

// params: { id, fixar: boolean } → { fixado }
export const fixarPost = entrada(async function fixarPost(params, ctx) {
  const id = idValido(params?.id);
  const fixar = !!params?.fixar;
  return comAba(async (page) => {
    ctx.progresso(null, 'Abrindo a lista de publicações');
    const linha = await linhaDoPost(page, id);
    const itens = await abrirMenu(page, linha);
    const textos = (await itens.allInnerTexts()).map((t) => t.trim());
    const alvo = textos.find((t) => (fixar ? /^fixar/i.test(t) : /desafixar|remover|soltar|unpin/i.test(t)));
    if (!alvo) {
      await page.keyboard.press('Escape').catch(() => {});
      const jaEsta = fixar ? textos.some((t) => /desafixar|remover|unpin/i.test(t)) : textos.some((t) => /^fixar/i.test(t));
      if (jaEsta) return { fixado: fixar };
      falhar(`O menu do post não tem a opção de ${fixar ? 'fixar' : 'desafixar'} (opções: ${textos.join(', ') || 'nenhuma'}).`);
    }
    ctx.progresso(null, fixar ? 'Fixando no topo' : 'Desafixando');
    await itens.filter({ hasText: alvo }).first().click();
    await responderDialogo(page, ['Fixar', 'Confirmar', 'OK', 'Desafixar', 'Remover'], 4000);
    await espera(2500);
    const aviso = await avisoNaTela(page);
    if (/erro|falh|não foi possível|limite|máximo/i.test(aviso)) falhar(`O TikTok recusou: ${aviso}`);
    return { fixado: fixar };
  });
});

// params: { id } → { excluido: true }. Não tem volta: o vídeo some da conta (o arquivo no PC fica).
export const excluirPost = entrada(async function excluirPost(params, ctx) {
  const id = idValido(params?.id);
  return comAba(async (page) => {
    ctx.progresso(null, 'Abrindo a lista de publicações');
    const linha = await linhaDoPost(page, id);
    const itens = await abrirMenu(page, linha);
    const excluir = itens.filter({ hasText: /^\s*Excluir\s*$/ }).first();
    if (!(await excluir.isVisible().catch(() => false))) {
      await page.keyboard.press('Escape').catch(() => {});
      falhar('O menu do post não tem a opção Excluir.');
    }
    ctx.progresso(null, 'Excluindo');
    await excluir.click();
    // o TikTok pede confirmação num diálogo
    await responderDialogo(page, ['Excluir', 'Delete', 'Confirmar'], 8000);
    const link = page.locator(`a[href*="/video/${id}"]`);
    const fim = Date.now() + 25000;
    while (Date.now() < fim) {
      if (!(await link.count().catch(() => 1))) return { excluido: true };
      await espera(500);
    }
    const aviso = await avisoNaTela(page);
    const print = await foto(page, 'excluir');
    falhar(`O post continua na lista depois de excluir${aviso ? ` (${aviso})` : ''}. Confira no TikTok Studio. Print em ${print}.`);
  });
});

async function caixaDePermissao(page, rotulo) {
  const caixa = page.locator('[data-e2e=user_perm_container] input[type=checkbox]');
  const n = await caixa.count();
  for (let i = 0; i < n; i++) {
    const c = caixa.nth(i);
    const texto = await c.evaluate((el) => (el.closest('label')?.innerText || el.parentElement?.parentElement?.innerText || '').trim()).catch(() => '');
    if (texto.toLowerCase().startsWith(rotulo.toLowerCase())) return c;
  }
  return null;
}

async function marcar(page, rotulo, ligar) {
  const c = await caixaDePermissao(page, rotulo);
  if (!c) falhar(`Não achei a opção "${rotulo}" na edição do post.`);
  if ((await c.isChecked()) === ligar) return false;
  // a caixa de verdade fica escondida atrás do desenho: clica no rótulo dela
  const alvo = c.locator('xpath=ancestor::label[1]');
  if (await alvo.count()) await alvo.first().click();
  else await c.click({ force: true });
  await espera(400);
  if ((await c.isChecked()) !== ligar) falhar(`A opção "${rotulo}" não mudou.`);
  return true;
}

// params: { id, legenda?, comentarios?, reutilizacao?, semMencao? } → { legenda: { final, confere } | null }
export const editarPost = entrada(async function editarPost(params, ctx) {
  const id = idValido(params?.id);
  const temLegenda = typeof params?.legenda === 'string';
  if (temLegenda && !params.legenda.trim()) falhar('A legenda não pode ficar vazia.');
  if (!temLegenda && params?.comentarios === undefined && params?.reutilizacao === undefined) falhar('Nada para mudar no post.');
  return comAba(async (page) => {
    ctx.progresso(null, 'Abrindo a edição do post');
    await page.goto(`https://www.tiktok.com/tiktokstudio/upload/post/${id}?from=creator_center&lang=pt-BR`, { waitUntil: 'domcontentloaded' });
    if (/login/.test(page.url())) falhar('A sessão do TikTok expirou. Conecte a conta de novo em Ajustes.');
    await page.locator('[data-e2e=caption_container] .public-DraftEditor-content').waitFor({ timeout: 45000 });
    await fecharAvisos(page);
    let legenda = null;
    if (temLegenda) {
      ctx.progresso(null, 'Trocando a legenda');
      legenda = await preencherLegenda(page, params.legenda, { semMencao: !!params.semMencao });
      if (!legenda.confere) {
        const print = await foto(page, 'editar-legenda');
        falhar(`A legenda no formulário não bateu com a pedida (ficou: "${legenda.final.slice(0, 120)}"). Nada foi salvo. Print em ${print}.`);
      }
    }
    if (params?.comentarios !== undefined) await marcar(page, 'Comentário', !!params.comentarios);
    if (params?.reutilizacao !== undefined) await marcar(page, 'Reutilização', !!params.reutilizacao);
    ctx.progresso(null, 'Salvando');
    const salvar = page.getByRole('button', { name: 'Salvar', exact: true });
    if (await salvar.isDisabled().catch(() => false)) falhar('O TikTok não deixou salvar (o botão Salvar está desligado). Lembre: a legenda só pode ser editada uma vez por dia e nos 7 primeiros dias.');
    await salvar.click();
    await responderDialogo(page, ['Salvar', 'Confirmar', 'OK'], 3000);
    // salvo = a página volta para a lista; recusa = aviso na tela
    const fim = Date.now() + 30000;
    while (Date.now() < fim) {
      if (!/\/upload\/post\//.test(page.url())) return { legenda };
      const aviso = await avisoNaTela(page);
      if (/salv|atualiz|saved|updated/i.test(aviso) && !/não|erro|falh/i.test(aviso)) return { legenda };
      if (/não|erro|falh|limite|uma vez/i.test(aviso)) falhar(`O TikTok recusou a edição: ${aviso}`);
      await espera(700);
    }
    const print = await foto(page, 'editar');
    falhar(`Não vi o TikTok confirmar a edição. Confira no TikTok Studio. Print em ${print}.`);
  });
});
