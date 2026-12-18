// Como a tela do Assistente lê o texto do modelo (markdown simples): listas no meio do parágrafo,
// numeração que continua, títulos e linhas em branco.
import { describe, expect, it } from 'vitest';
import { trechosDoTexto } from '../../app/renderer/ui/texto';

describe('texto do assistente', () => {
  it('itens logo depois de uma frase viram lista, sem precisar de linha em branco', () => {
    const texto = [
      'O canal agora está ligado. Olhei as duas partes:',
      '- **Parte 30**, a última que subiu',
      '- **Parte 29**: a história antes da reta final',
      '',
      '**O que fazer agora:**',
      '1. **Apague no TikTok** as duas partes.',
      '2. **Escolha como substituir:**',
      '- Esperar a live completa',
      '- Testar outro vídeo',
      'Daqui para frente eu confiro antes.',
    ].join('\n');
    expect(trechosDoTexto(texto)).toEqual([
      { tipo: 'paragrafo', linhas: ['O canal agora está ligado. Olhei as duas partes:'] },
      { tipo: 'lista', itens: ['**Parte 30**, a última que subiu', '**Parte 29**: a história antes da reta final'] },
      { tipo: 'paragrafo', linhas: ['**O que fazer agora:**'] },
      { tipo: 'numerada', inicio: 1, itens: ['**Apague no TikTok** as duas partes.', '**Escolha como substituir:**'] },
      { tipo: 'lista', itens: ['Esperar a live completa', 'Testar outro vídeo'] },
      { tipo: 'paragrafo', linhas: ['Daqui para frente eu confiro antes.'] },
    ]);
  });

  it('parágrafos com quebra de linha, títulos e numeração que não começa em 1', () => {
    expect(trechosDoTexto('## Resumo\nlinha um\nlinha dois\n\n\n3. terceiro\n4) quarto')).toEqual([
      { tipo: 'titulo', texto: 'Resumo' },
      { tipo: 'paragrafo', linhas: ['linha um', 'linha dois'] },
      { tipo: 'numerada', inicio: 3, itens: ['terceiro', 'quarto'] },
    ]);
    // "-" sem espaço depois não é item (ex.: um número negativo, um travessão colado)
    expect(trechosDoTexto('-5 graus e 2026 foi bom')).toEqual([{ tipo: 'paragrafo', linhas: ['-5 graus e 2026 foi bom'] }]);
  });
});
