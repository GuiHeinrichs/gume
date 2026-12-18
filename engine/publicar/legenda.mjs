// Editor de legenda do TikTok Studio (DraftJS), o mesmo no envio e na edição de um post já publicado.

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// Digita a legenda no editor (DraftJS). #hashtag e @menção são escolhidas na lista do próprio TikTok,
// para virarem link de verdade; só aceita a sugestão se ela for exatamente a digitada.
export async function preencherLegenda(page, texto, { semMencao = false } = {}) {
  const ed = page.locator('[data-e2e=caption_container] .public-DraftEditor-content');
  await ed.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Backspace');
  const tokens = texto.split(/([#@][\p{L}\p{N}_.]+|\n)/u).filter((t) => t !== '');
  let pularEspaco = false;
  const naoEscolhidos = [];
  for (const tk of tokens) {
    if (tk === '\n') { await page.keyboard.press('Shift+Enter'); pularEspaco = false; continue; }
    if (/^#/.test(tk) || (/^@/.test(tk) && !semMencao)) {
      await page.keyboard.type(tk, { delay: 40 });
      const escolheu = /^#/.test(tk)
        ? await escolherSugestao(page, '.hashtag-suggestion-item', '.hash-tag-topic', (t) => t.toLowerCase() === tk.toLowerCase())
        : await escolherSugestao(page, '.mention-suggestion-item', '.user-id', (t) => t.toLowerCase().split(/\s*·/)[0].trim() === tk.slice(1).replace(/\.$/, '').toLowerCase());
      if (!escolheu) {
        naoEscolhidos.push(tk);
        // fecha a lista: aberta, o próximo espaço aceita a 1ª sugestão (trocou @tonyboyoficial por outro perfil)
        await page.keyboard.press('Escape').catch(() => {});
        await espera(300);
      }
      // ao escolher, o TikTok às vezes já põe um espaço depois; só pula o nosso se ele pôs
      pularEspaco = escolheu && /[ \u00A0]$/.test(await ed.innerText());
      continue;
    }
    let t = tk;
    if (pularEspaco && t.startsWith(' ')) t = t.slice(1);
    pularEspaco = false;
    if (t) await page.keyboard.type(t, { delay: 12 });
  }
  await page.keyboard.press('Escape').catch(() => {});
  const final = (await ed.innerText()).replace(/\s+/g, ' ').trim();
  const esperado = texto.replace(/\s+/g, ' ').trim();
  return { final, confere: final === esperado, naoEscolhidos };
}

// A lista de sugestões demora e às vezes mostra primeiro o resultado de uma busca parcial ("#gta"):
// relê a lista por até 7s até aparecer a sugestão exata. Se for a primeira, Enter; senão, clique.
export async function escolherSugestao(page, itemSel, textoSel, bate) {
  const itens = page.locator(`.mention-list-popover ${itemSel}`);
  const fim = Date.now() + 7000;
  while (Date.now() < fim) {
    await espera(300);
    const n = await itens.count().catch(() => 0);
    for (let i = 0; i < n; i++) {
      const t = (await itens.nth(i).locator(textoSel).innerText().catch(() => '')).trim();
      if (!bate(t)) continue;
      if (i === 0) await page.keyboard.press('Enter');
      else await itens.nth(i).click();
      await espera(300);
      return true;
    }
  }
  return false;
}
