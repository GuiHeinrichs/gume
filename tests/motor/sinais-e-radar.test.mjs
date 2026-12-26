import { describe, expect, it } from 'vitest';
import { avg, movingAvg, movingSum, nearest, robustZ } from '../../engine/momentos/sinais.mjs';
import { filtroDeTema, medir, pontuar } from '../../engine/radar/pontuacao.mjs';

describe('sinais de momento', () => {
  it('robustZ destaca só o que foge da mediana, limitado e levado para 0..1', () => {
    expect([...robustZ([0, 0, 0, 0, 10], 4)]).toEqual([0, 0, 0, 0, 1]);
    // mediana 2 e MAD 1 (desvio robusto = 1,4826): um valor 2 desvios acima fica na metade do teto 4
    const z = robustZ([1, 1, 2, 2, 2, 3, 2 + 2 * 1.4826], 4);
    expect(z[6]).toBeCloseTo(0.5, 5);
    expect(z[0]).toBe(0); // abaixo da mediana não conta
  });

  it('movingSum soma a janela que termina em cada ponto', () => {
    expect([...movingSum([1, 2, 3, 4], 2)]).toEqual([1, 3, 5, 7]);
  });

  it('movingAvg centra a janela e encolhe nas pontas', () => {
    expect([...movingAvg([0, 3, 6], 3)]).toEqual([1.5, 3, 4.5]);
  });

  it('avg tira a média do intervalo [a, b)', () => {
    expect(avg([1, 2, 3, 4], 1, 3)).toBe(2.5);
    expect(avg([1, 2], 5, 9)).toBe(0);
  });

  it('nearest acha o mais próximo dentro da tolerância', () => {
    expect(nearest([1, 5, 9], 6, 2)).toBe(5);
    expect(nearest([1, 5, 9], 3, 1)).toBeNull();
  });
});

describe('filtro de tema do radar', () => {
  it('vazio não filtra nada; preenchido, ignora maiúsculas', () => {
    for (const vazio of [undefined, null, '', '  ']) expect(filtroDeTema(vazio)).toBeNull();
    expect(filtroDeTema('minecraft|hardcore')?.test('MINECRAFT ao vivo')).toBe(true);
    expect(filtroDeTema('minecraft')?.test('gta 6')).toBe(false);
  });
});

describe('pontuação do radar', () => {
  const agora = 1_000_000;
  const videos = () => [
    { id: 'B', timestamp: agora - 36000, views: 1000, likes: 10, followers: 5000 },
    { id: 'A', timestamp: agora - 7200, views: 2000, likes: 100, comments: 50, shares: 50, baseline: 1000 },
    { id: 'C', timestamp: agora - 60, views: 500, followers: 500 },
  ];

  it('mede velocidade, engajamento e outlier', () => {
    const [b, a, c] = medir(videos(), agora);
    expect(a).toMatchObject({ ageH: 2, vph: 1000, eng: 0.1, outlier: 2 }); // outlier = views ÷ mediana do perfil
    expect(b).toMatchObject({ ageH: 10, vph: 100, eng: 0.01, outlier: 0.2 }); // sem mediana: views ÷ inscritos
    expect(c).toMatchObject({ ageH: 1, vph: 500, eng: 0, outlier: null }); // idade mínima 1 h; canal pequeno não gera outlier
  });

  it('pontua por percentil (50% velocidade, 30% outlier, 20% engajamento) e ordena', () => {
    const rows = pontuar(medir(videos(), agora));
    expect(rows.map((r) => [r.id, r.score])).toEqual([['A', 100], ['C', 55], ['B', 45]]);
  });

  it('trata outlier ausente como mediano em vez de zerar o vídeo', () => {
    const rows = pontuar(medir(videos(), agora));
    const c = rows.find((r) => r.id === 'C');
    // 0,5·(2/3) + 0,3·0,5 + 0,2·(1/3) = 0,55
    expect(c.score).toBe(55);
  });
});
