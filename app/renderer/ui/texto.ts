// Leitura do texto do assistente (markdown simples, sem HTML), separada da tela para ser testada.

const ITEM = /^\s*[-*•] /;
const NUMERADO = /^\s*(\d+)[.)] /;
const TITULO = /^\s*#{1,4} /;

export type TrechoDoTexto =
  | { tipo: 'paragrafo'; linhas: string[] }
  | { tipo: 'titulo'; texto: string }
  | { tipo: 'lista'; itens: string[] }
  | { tipo: 'numerada'; inicio: number; itens: string[] };

/**
 * Markdown simples, linha a linha: itens com "-" ou "1." viram lista mesmo no meio de um parágrafo
 * (o modelo costuma escrever "O que fazer agora:" e os itens logo abaixo, sem linha em branco).
 */
export function trechosDoTexto(texto: string): TrechoDoTexto[] {
  const trechos: TrechoDoTexto[] = [];
  for (const linha of texto.trim().split('\n')) {
    const ultimo = trechos.at(-1);
    if (!linha.trim()) {
      trechos.push({ tipo: 'paragrafo', linhas: [] });
      continue;
    }
    const numero = NUMERADO.exec(linha);
    if (ITEM.test(linha)) {
      const item = linha.replace(ITEM, '');
      if (ultimo?.tipo === 'lista') ultimo.itens.push(item);
      else trechos.push({ tipo: 'lista', itens: [item] });
    } else if (numero) {
      const item = linha.replace(NUMERADO, '');
      if (ultimo?.tipo === 'numerada') ultimo.itens.push(item);
      else trechos.push({ tipo: 'numerada', inicio: Number(numero[1]), itens: [item] });
    } else if (TITULO.test(linha)) {
      trechos.push({ tipo: 'titulo', texto: linha.replace(TITULO, '') });
    } else if (ultimo?.tipo === 'paragrafo') {
      ultimo.linhas.push(linha);
    } else {
      trechos.push({ tipo: 'paragrafo', linhas: [linha] });
    }
  }
  return trechos.filter((t) => t.tipo !== 'paragrafo' || t.linhas.length > 0);
}
