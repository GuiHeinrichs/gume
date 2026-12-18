import { describe, expect, it } from 'vitest';
import { assTime, buildAss, chunkWords, clipSrt, linhasDoTexto, shiftWords } from '../../engine/corte/legendas.mjs';

const palavras = (lista) => lista.map(([t, w, c = 1, extra = {}]) => ({ t, w, c, ...extra }));

describe('chunkWords', () => {
  it('agrupa até 3 palavras por bloco', () => {
    const blocos = chunkWords(palavras([[0, 'Meu'], [0.3, 'Deus'], [0.6, 'Lucia'], [0.9, 'era']]));
    expect(blocos.map((b) => b.text)).toEqual(['Meu Deus Lucia', 'era']);
    expect(blocos[0]).toMatchObject({ start: 0, end: 0.9, words: ['Meu', 'Deus', 'Lucia'] });
    // último bloco sem fim de fala conhecido: dura 0,9 s depois da última palavra
    expect(blocos[1].end).toBeCloseTo(1.8);
  });

  it('quebra quando o bloco passaria de 18 caracteres', () => {
    const blocos = chunkWords(palavras([[0, 'supercalifragil'], [0.2, 'palavra']]));
    expect(blocos.map((b) => b.text)).toEqual(['supercalifragil', 'palavra']);
  });

  it('quebra a cada nova fala e em pausa maior que 0,7 s', () => {
    const blocos = chunkWords(palavras([[0, 'oi', 1], [0.2, 'tudo', 2], [0.4, 'bem', 2], [1.5, 'sim', 2]]));
    expect(blocos.map((b) => b.text)).toEqual(['oi', 'tudo bem', 'sim']);
  });

  it('não trata como pausa palavras com tempo distribuído (sem tempo real por palavra)', () => {
    const blocos = chunkWords(palavras([[0, 'a', 1, { even: true }], [2, 'b', 1, { even: true }]]));
    expect(blocos.map((b) => b.text)).toEqual(['a b']);
  });

  it('garante duração mínima de 0,35 s e tira caracteres de controle do ASS', () => {
    const blocos = chunkWords(palavras([[0, '{oi}', 1], [0.1, 'tchau', 2]]));
    expect(blocos[0].text).toBe('oi');
    expect(blocos[0].end).toBeCloseTo(0.35);
  });
});

describe('buildAss', () => {
  const ass = buildAss({
    W: 1080, H: 1920, isEmph: (w) => w === 'caralho',
    hook: 'olha {isso}', hookSecs: 5, hookBottomY: 420, capTopY: 1240,
    chunks: [{ start: 0, end: 1, text: 'meu caralho', words: ['meu', 'caralho'] }],
    font: 'Arial Black', hookSize: 76, capSize: 84,
  });

  it('declara o quadro 1080x1920 e os dois estilos com as margens certas', () => {
    expect(ass).toContain('PlayResX: 1080\nPlayResY: 1920');
    expect(ass).toMatch(/^Style: Gancho,Arial Black,76,.*,2,80,80,1500,1$/m); // base do gancho em y=420
    expect(ass).toMatch(/^Style: Legenda,Arial Black,84,.*,8,90,90,1240,1$/m);
  });

  it('põe o gancho em maiúsculas durante hookSecs, sem chaves', () => {
    expect(ass).toMatch(/^Dialogue: 1,0:00:00\.00,0:00:05\.00,Gancho,.*\}OLHA ISSO$/m);
  });

  it('destaca em amarelo só as palavras de ênfase', () => {
    expect(ass).toMatch(/^Dialogue: 0,0:00:00\.00,0:00:01\.00,Legenda,.*\}MEU \{\\c&H00F7FF&\}CARALHO\{\\c&HFFFFFF&\}$/m);
  });

  it('omite a linha do gancho quando não há gancho', () => {
    const sem = buildAss({ W: 1080, H: 1920, isEmph: () => false, hook: '', hookSecs: 5, hookBottomY: 420, capTopY: 1240, chunks: [], font: 'X', hookSize: 1, capSize: 1 });
    expect(sem).not.toContain('Dialogue:');
  });
});

describe('tempos', () => {
  it('assTime usa h:mm:ss.cc', () => {
    expect(assTime(65.5)).toBe('0:01:05.50');
    expect(assTime(3600)).toBe('1:00:00.00');
    expect(assTime(-1)).toBe('0:00:00.00');
  });

  it('shiftWords desloca início e fim', () => {
    expect(shiftWords([{ t: 10, e: 12, w: 'a' }, { t: 11, w: 'b' }], 10)).toEqual([{ t: 0, e: 2, w: 'a' }, { t: 1, e: undefined, w: 'b' }]);
  });
});

describe('clipSrt', () => {
  it('junta palavras da mesma fala em frases numeradas', () => {
    const srt = clipSrt(palavras([[0, 'Oi', 1], [0.5, 'gente', 1], [3, 'Tchau', 2]]));
    expect(srt).toBe('1\n00:00:00,000 --> 00:00:01,500\nOi gente\n\n2\n00:00:03,000 --> 00:00:04,000\nTchau\n');
  });

  it('abre nova frase depois de 1,5 s de silêncio na mesma fala', () => {
    const srt = clipSrt(palavras([[0, 'um', 1], [2, 'dois', 1]]));
    expect(srt.match(/-->/g)).toHaveLength(2);
  });
});

describe('posição do gancho', () => {
  const base = { W: 1080, H: 1920, isEmph: () => false, hook: 'ele caiu', hookSecs: 5, hookBottomY: 688, capTopY: 1330, chunks: [], font: 'Arial Black', hookSize: 76, capSize: 84 };
  const estiloDoGancho = (ass) => ass.split('\n').find((l) => l.startsWith('Style: Gancho')).split(',');

  it('por padrão o gancho é alinhado pela base, na emenda entre a câmera e o jogo', () => {
    const estilo = estiloDoGancho(buildAss(base));
    // Alignment 2 (base, centro) e MarginV = distância até o pé do quadro
    expect(estilo.slice(-5)).toEqual(['2', '80', '80', String(1920 - 688), '1']);
  });

  it('com hookTopY o gancho passa a ser alinhado pelo topo, abaixo da câmera', () => {
    const estilo = estiloDoGancho(buildAss({ ...base, hookTopY: 644 }));
    expect(estilo.slice(-5)).toEqual(['8', '80', '80', '644', '1']);
  });

  it('estima em quantas linhas o gancho quebra', () => {
    expect(linhasDoTexto('', 920, 76)).toBe(0);
    expect(linhasDoTexto('ELE CAIU', 920, 76)).toBe(1);
    expect(linhasDoTexto('ELE SÓ PEDIU UMA BIKE EMPRESTADA', 920, 76)).toBe(2);
    expect(linhasDoTexto('O ASSALTO MAIS ATRAPALHADO DA HISTÓRIA DO SERVIDOR', 920, 76)).toBe(4);
  });
});
