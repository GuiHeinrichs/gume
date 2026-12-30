// Fase 3: o cálculo dos candidatos (o mesmo do comando momentos) e a redução dos sinais para a tela.
import { describe, expect, it } from 'vitest';
import { acharCandidatos } from '../../engine/momentos/index.mjs';
import { reduzir } from '../../engine/tarefas/momentos.mjs';

const cfg = { keywords: ['meu deus', 'caramba'] };

/** Volume em dB a cada 0,5 s: silêncio de fundo com picos nos segundos pedidos. */
function niveis(duracao, picos) {
  const db = new Float32Array(duracao * 2).fill(-40);
  for (const s of picos) for (let i = s * 2; i < s * 2 + 6; i++) db[i] = -6;
  return { win: 0.5, db };
}

describe('candidatos a corte', () => {
  it('acha os picos, afasta candidatos vizinhos e ordena pela força', () => {
    const r = acharCandidatos({
      duration: 600,
      heatmap: null,
      levels: niveis(600, [120, 124, 400]),
      chatTimes: null,
      subs: { lines: [] },
      chapters: [{ start_time: 0, end_time: 300, title: 'Assalto' }, { start_time: 300, end_time: 600, title: 'Fuga' }],
      cfg,
      maxC: 5,
      pre: 20,
      post: 25,
    });
    expect(r.names).toEqual(['volume']);
    expect(r.cands).toHaveLength(2);
    const [a, b] = r.cands;
    expect(a.score).toBeGreaterThanOrEqual(b.score);
    const perto = (c, s) => Math.abs(c.pico - s) <= 6;
    expect(r.cands.some((c) => perto(c, 122))).toBe(true);
    expect(r.cands.some((c) => perto(c, 401))).toBe(true);
    const doAssalto = r.cands.find((c) => perto(c, 122));
    expect(doAssalto.capitulo).toBe('Assalto');
    expect(doAssalto.end - doAssalto.start).toBe(45);
    expect(r.smooth).toHaveLength(600);
  });

  it('com transcrição, soma a reação na fala e alinha o corte às frases', () => {
    const lines = [
      { start: 96.5, end: 99, text: 'vamo entrar agora' },
      { start: 118, end: 121, text: 'MEU DEUS caramba!!' },
      { start: 141, end: 146.2, text: 'acabou' },
    ];
    const r = acharCandidatos({ duration: 300, heatmap: null, levels: niveis(300, [119]), chatTimes: null, subs: { lines }, chapters: null, cfg, maxC: 3, pre: 20, post: 25 });
    expect(r.names).toEqual(['volume', 'reacao']);
    const c = r.cands[0];
    expect(c.start).toBe(96.5);
    expect(c.end).toBe(146.2);
    expect(c.trecho).toContain('MEU DEUS');
  });

  it('conta a palavra de reação inteira, não um pedaço de outra palavra', () => {
    const keywords = ['meu deus', 'não acredito', 'mano', 'bro', 'caralho', 'porra', 'kkkk', 'hahaha', "let's go", '[risos]'];
    const pontos = (text) => acharCandidatos({
      duration: 10, heatmap: null, levels: null, chatTimes: null, subs: { lines: [{ start: 2, end: 4, text }] },
      chapters: null, cfg: { keywords }, maxC: 1, pre: 2, post: 2,
    }).signals.reacao[3];
    for (const fala of [
      'e aí mano', 'Mano, olha isso', 'meu deus do céu', 'eu não acredito', "let's go!",
      'kkkk', 'kkkkkkkk', 'KKKKKKKKK', 'hahaha', 'hahahaha', 'ahahahah', '[risos]', 'foi[risos]assim',
      'manooo', 'caralhooo', 'porraaa', 'muahahaha', 'hahahaaa', 'kkkkkj',
    ]) expect(pontos(fala), fala).toBe(0.5);
    for (const fala of ['o corpo humano', 'sobrou um lugar', 'manobra', 'manos', 'manó', 'kkk', 'meu deusinho', 'risos']) {
      expect(pontos(fala), fala).toBe(0);
    }
    expect(pontos('mano, meu deus')).toBe(1);
  });

  it('sem sinal nenhum não inventa candidato', () => {
    const r = acharCandidatos({ duration: 120, heatmap: null, levels: null, chatTimes: null, subs: { lines: [] }, chapters: null, cfg, maxC: 5, pre: 20, post: 25 });
    expect(r.names).toEqual([]);
    expect(r.cands).toEqual([]);
  });
});

describe('sinal reduzido para a tela', () => {
  it('curto passa inteiro; longo vira o pico de cada faixa', () => {
    expect(reduzir(new Float32Array([0, 0.25, 1]))).toEqual([0, 0.25, 1]);
    const longo = new Float32Array(3000);
    longo[1499] = 0.8;
    longo[2999] = 1;
    const r = reduzir(longo, 600);
    expect(r).toHaveLength(600);
    expect(r[299]).toBe(0.8);
    expect(r[599]).toBe(1);
    expect(r.filter((v) => v > 0)).toHaveLength(2);
  });
});
