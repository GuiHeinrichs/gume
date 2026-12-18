// Fase 4: a Fila (horários, trava de direitos, envio pelo Publicador) e o que o desempenho da conta ensina.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Banco } from '../../app/main/banco/banco';
import { gravarCriador, listarCriadores } from '../../app/main/banco/criadores';
import { abrirDesempenho, aprender, avaliadorDeCandidatos, mediana, textoDoAprendizado, type PostParaAprender } from '../../app/main/banco/desempenho';
import { criarCorte, gravarCorte, registrarRender, abrirCorte } from '../../app/main/banco/editor';
import {
  abrirFila,
  gravarPreferencias,
  lerHorario,
  marcarHorario,
  marcarSituacao,
  pedidoDePublicacao,
  planejadosParaEnviar,
  proximoHorario,
} from '../../app/main/banco/fila';
import { gravarFonte } from '../../app/main/banco/fontes';
import { gravarLeituras } from '../../app/main/banco/importar';
import { enviarPost, type Publicador } from '../../app/main/publicar/publicador';
import type { Controle } from '../../app/main/tarefas';
import { esquemaCriador, esquemaMarcarHorario, esquemaPreferenciasDaFila } from '../../shared/esquemas';
import type { ResultadoDoEnvio } from '../../shared/tipos';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-fila-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Quarta-feira, 2 de dezembro de 2026, 10:00 no relógio local. */
const AGORA = new Date(2026, 11, 2, 10, 0);
const controle: Controle = { sinal: new AbortController().signal, progresso: () => {} };

function cenario() {
  const banco = new Banco(':memory:');
  const criador = (nome: string, status: 'liberado' | 'pendente') =>
    gravarCriador(
      banco,
      esquemaCriador.parse({
        nome,
        status,
        credito: `@${nome.toLowerCase()}`,
        idioma: 'pt-BR',
        apelidos: [],
        canais: [],
        permissao: status === 'liberado' ? 'Libera com crédito.' : '',
        permissaoEm: null,
        comprovante: '',
        notas: '',
      }),
    );
  const cellbit = criador('Cellbit', 'liberado');
  const speed = criador('Speed', 'pendente');
  const proprio = listarCriadores(banco).find((c) => c.tipo === 'proprio');
  if (!proprio) throw new Error('sem gameplay própria');
  const pastaCortes = fs.mkdtempSync(path.join(tmp, 'cortes-'));

  /** Um corte renderizado, com vídeo na pasta. */
  const corte = (criadorId: number, titulo: string, legenda = 'Ele achou que ia dar certo 💀'): number => {
    const arquivo = path.join(tmp, `${titulo}-${Math.random().toString(36).slice(2)}.mp4`);
    fs.writeFileSync(arquivo, 'x');
    const fonte = gravarFonte(banco, { caminho: arquivo, titulo, duracao: 600, largura: 1920, altura: 1080, fps: 30, temAudio: true }, criadorId);
    const id = criarCorte(banco, pastaCortes, { fonteId: fonte.id, trechos: [{ inicio: 10, fim: 42 }], gancho: titulo }, false);
    const aberto = abrirCorte(banco, id, tmp);
    if (!aberto.edicao) throw new Error('sem edição');
    gravarCorte(banco, { id, titulo, edicao: aberto.edicao, post: { legenda, hashtags: '#gta6', ia: false } });
    fs.mkdirSync(aberto.pasta, { recursive: true });
    fs.writeFileSync(path.join(aberto.pasta, 'corte.mp4'), 'x');
    registrarRender(banco, id, 'chave', {
      pasta: aberto.pasta,
      arquivo: path.join(aberto.pasta, 'corte.mp4'),
      previa: path.join(aberto.pasta, 'previa.jpg'),
      layout: 'split',
      duracao: 32,
      legenda: 'sem legenda',
      blocos: 0,
      enfase: [],
      srtTexto: '',
    });
    return id;
  };
  return { banco, cellbit, speed, proprio, corte };
}

/** Publicador de mentira: anota o que recebeu e responde o que o teste pedir. */
function publicadorFalso(resposta: Partial<ResultadoDoEnvio> & { erros?: string[] } = {}) {
  const chamadas: { tipo: string; corteId: number; quando?: string; auto?: boolean; post?: Record<string, unknown> | null }[] = [];
  const publicador: Publicador = {
    validar: async (p) => {
      chamadas.push({ tipo: 'validar', corteId: p.corteId, post: p.post });
      return resposta.erros ?? [];
    },
    enviar: async (_c, p, o) => {
      chamadas.push({ tipo: 'enviar', corteId: p.corteId, auto: o.auto });
      return { situacao: resposta.situacao ?? 'postado', detalhe: 'ok' };
    },
    agendar: async (_c, p, quando, o) => {
      chamadas.push({ tipo: 'agendar', corteId: p.corteId, quando, auto: o.auto });
      return { situacao: resposta.situacao ?? 'agendado', detalhe: 'ok' };
    },
    status: async () => ({ configurada: true, logado: true, recado: 'ok' }),
    entrar: async () => ({ configurada: true, logado: true, recado: 'ok' }),
    lerDesempenho: async () => [],
  };
  return { publicador, chamadas };
}

describe('horários', () => {
  it('lê só horários de verdade', () => {
    expect(lerHorario('2026-12-02 18:30')?.getHours()).toBe(18);
    expect(lerHorario('2026-02-30 18:30')).toBeNull();
    expect(lerHorario('2026-12-02 25:00')).toBeNull();
    expect(lerHorario('02/12/2026 18:30')).toBeNull();
  });

  it('sugere o próximo horário preferido livre, com folga', () => {
    expect(proximoHorario(['12:00', '18:00'], new Set(), AGORA, 20)).toBe('2026-12-02 12:00');
    expect(proximoHorario(['12:00', '18:00'], new Set(['2026-12-02 12:00']), AGORA, 20)).toBe('2026-12-02 18:00');
    expect(proximoHorario(['10:10', '18:00'], new Set(), AGORA, 20)).toBe('2026-12-02 18:00'); // 10:10 está perto demais
    expect(proximoHorario(['09:00'], new Set(), AGORA, 20)).toBe('2026-12-03 09:00');
  });

  it('os pedidos da interface são conferidos', () => {
    expect(esquemaMarcarHorario.safeParse({ corteId: 1, quando: '2026-12-02 18:30' }).success).toBe(true);
    expect(esquemaMarcarHorario.safeParse({ corteId: 1, quando: '2026-12-02T18:30' }).success).toBe(false);
    expect(esquemaMarcarHorario.safeParse({ corteId: 1, quando: null }).success).toBe(true);
    expect(esquemaPreferenciasDaFila.safeParse({ horarios: ['18:30'], modo: 'auto' }).success).toBe(true);
    expect(esquemaPreferenciasDaFila.safeParse({ horarios: ['24:00'], modo: 'auto' }).success).toBe(false);
    expect(esquemaPreferenciasDaFila.safeParse({ horarios: [], modo: 'revisao' }).success).toBe(false);
  });
});

describe('a fila', () => {
  it('separa o que tem horário e o que está pronto sem horário (sem trava de permissão)', () => {
    const { banco, cellbit, speed, corte } = cenario();
    const semHorario = corte(cellbit.id, 'SEM HORARIO');
    const planejado = corte(cellbit.id, 'PLANEJADO');
    const doSpeed = corte(speed.id, 'DO SPEED');
    marcarHorario(banco, planejado, '2026-12-03 18:00', AGORA);

    const f = abrirFila(banco, { conta: null, folgaMinutos: 20, agora: AGORA });
    expect(f.semHorario.map((c) => c.corteId)).toEqual([doSpeed, semHorario]);
    expect(f.agenda.map((p) => [p.corteId, p.situacao, p.quando])).toEqual([[planejado, 'planejado', '2026-12-03 18:00']]);
    expect(f.foraDaFila).toEqual([]);
    expect(f.sugestao).toBe('2026-12-02 12:00');
    expect(f.modo).toBe('revisao');

    // o horário passou sem envio: atrasado
    const depois = abrirFila(banco, { conta: null, folgaMinutos: 20, agora: new Date(2026, 11, 4, 9, 0) });
    expect(depois.agenda[0]?.situacao).toBe('atrasado');

    gravarPreferencias(banco, { horarios: ['21:00', '12:00', '21:00'], modo: 'auto' });
    expect(abrirFila(banco, { conta: null, folgaMinutos: 20, agora: AGORA })).toMatchObject({ horarios: ['12:00', '21:00'], modo: 'auto' });
  });

  it('não marca horário no passado, repetido ou depois de enviado; criador e permissão não seguram', () => {
    const { banco, cellbit, speed, corte } = cenario();
    const a = corte(cellbit.id, 'A');
    const b = corte(cellbit.id, 'B');
    const doSpeed = corte(speed.id, 'S');
    marcarHorario(banco, doSpeed, '2026-12-03 12:00', AGORA);
    banco.rodar("update cortes set criador_id = null where id = :id", { id: b });
    marcarHorario(banco, b, '2026-12-03 21:00', AGORA);
    marcarHorario(banco, b, null, AGORA);
    expect(() => marcarHorario(banco, a, '2026-12-01 18:00', AGORA)).toThrow('Escolha um horário à frente.');
    marcarHorario(banco, a, '2026-12-03 18:00', AGORA);
    expect(() => marcarHorario(banco, b, '2026-12-03 18:00', AGORA)).toThrow('Já existe um corte nesse horário: A.');
    marcarHorario(banco, doSpeed, null, AGORA);

    banco.rodar("update posts set status = 'agendado', enviado_em = '2026-12-02 09:00' where corte_id = :id", { id: a });
    expect(() => marcarHorario(banco, a, '2026-12-04 18:00', AGORA)).toThrow(/já foi enviado ao TikTok/);
    expect(abrirFila(banco, { conta: null, folgaMinutos: 20, agora: AGORA }).agenda[0]).toMatchObject({ corteId: a, situacao: 'agendado' });
    // passada a hora, o agendado está no ar
    expect(abrirFila(banco, { conta: null, folgaMinutos: 20, agora: new Date(2026, 11, 3, 19, 0) }).agenda[0]?.situacao).toBe('no-ar');
  });

  it('acerto à mão: publicado por fora, ou de volta para a fila', () => {
    const { banco, cellbit, corte } = cenario();
    const a = corte(cellbit.id, 'A');
    marcarSituacao(banco, a, 'postado', AGORA);
    expect(abrirFila(banco, { conta: null, folgaMinutos: 20, agora: AGORA }).agenda[0]).toMatchObject({ situacao: 'no-ar', quando: '2026-12-02 10:00' });
    marcarSituacao(banco, a, 'rascunho', AGORA);
    expect(abrirFila(banco, { conta: null, folgaMinutos: 20, agora: AGORA }).semHorario.map((c) => c.corteId)).toEqual([a]);
    // achado na conta do TikTok: não volta
    banco.rodar("update posts set tiktok_id = '7714162375846579464' where corte_id = :id", { id: a });
    expect(() => marcarSituacao(banco, a, 'rascunho', AGORA)).toThrow(/está no ar/);
  });

  it('só manda ao TikTok o que cabe na janela de agendamento', () => {
    const { banco, cellbit, corte } = cenario();
    const perto = corte(cellbit.id, 'PERTO');
    const longe = corte(cellbit.id, 'LONGE');
    const jaJa = corte(cellbit.id, 'JA JA');
    marcarHorario(banco, perto, '2026-12-05 18:00', AGORA);
    marcarHorario(banco, longe, '2026-12-20 18:00', AGORA);
    marcarHorario(banco, jaJa, '2026-12-02 10:10', AGORA);
    expect(planejadosParaEnviar(banco, 20, AGORA)).toEqual([perto]);
  });

  it('o pedido de publicação leva o crédito; status do criador e falta de criador não seguram', () => {
    const { banco, cellbit, proprio, corte } = cenario();
    const doCellbit = corte(cellbit.id, 'DO CELLBIT');
    const meu = corte(proprio.id, 'MEU');
    const p = pedidoDePublicacao(banco, doCellbit, tmp, '2026-12-03 18:00');
    expect(p.semCredito).toBe(false);
    expect(p.post).toMatchObject({ legenda: 'Ele achou que ia dar certo 💀\n\n🎮 @cellbit', hashtags: '#gta6', agendar: '2026-12-03 18:00', direitos: true });
    expect(pedidoDePublicacao(banco, meu, tmp, null).semCredito).toBe(true);

    // dados antigos com status "pendente" não seguram mais nada
    banco.rodar("update criadores set status = 'pendente' where id = :id", { id: cellbit.id });
    expect(pedidoDePublicacao(banco, doCellbit, tmp, null).post).toMatchObject({ direitos: true });
    // sem criador: sai sem crédito
    banco.rodar("update cortes set criador_id = null where id = :id", { id: doCellbit });
    expect(pedidoDePublicacao(banco, doCellbit, tmp, null).post).toMatchObject({ legenda: 'Ele achou que ia dar certo 💀' });
  });
});

describe('envio pelo Publicador', () => {
  const amb = (banco: Banco, publicador: Publicador) => ({ banco, publicador, pastaPrevias: tmp, folgaMinutos: 20, relogio: () => AGORA });

  it('agenda no horário planejado e registra só o que o TikTok confirmou', async () => {
    const { banco, cellbit, corte } = cenario();
    const a = corte(cellbit.id, 'A');
    marcarHorario(banco, a, '2026-12-03 18:00', AGORA);
    const { publicador, chamadas } = publicadorFalso();
    expect(await enviarPost(amb(banco, publicador), controle, { corteId: a, agora: false, modo: 'auto' })).toMatchObject({ situacao: 'agendado' });
    expect(chamadas.map((c) => [c.tipo, c.quando, c.auto])).toEqual([
      ['validar', undefined, undefined],
      ['agendar', '2026-12-03 18:00', true],
    ]);
    expect(abrirFila(banco, { conta: null, folgaMinutos: 20, agora: AGORA }).agenda[0]).toMatchObject({ situacao: 'agendado', enviadoEm: '2026-12-02 10:00' });
    await expect(enviarPost(amb(banco, publicador), controle, { corteId: a, agora: true, modo: 'auto' })).rejects.toThrow('Esse corte já foi enviado ao TikTok.');
  });

  it('publicar agora não precisa de horário', async () => {
    const { banco, cellbit, corte } = cenario();
    const a = corte(cellbit.id, 'A');
    const { publicador, chamadas } = publicadorFalso();
    await enviarPost(amb(banco, publicador), controle, { corteId: a, agora: true, modo: 'revisao' });
    expect(chamadas.at(-1)).toMatchObject({ tipo: 'enviar', auto: false });
    expect(abrirFila(banco, { conta: null, folgaMinutos: 20, agora: AGORA }).agenda[0]).toMatchObject({ situacao: 'no-ar', quando: '2026-12-02 10:00' });
  });

  it('recusa sem horário, fora da janela ou com o post incompleto; formulário sem publicação não registra nada', async () => {
    const { banco, cellbit, corte } = cenario();
    const a = corte(cellbit.id, 'A');
    const { publicador, chamadas } = publicadorFalso();
    await expect(enviarPost(amb(banco, publicador), controle, { corteId: a, agora: false, modo: 'auto' })).rejects.toThrow(/Marque um horário/);
    marcarHorario(banco, a, '2026-12-20 18:00', AGORA);
    await expect(enviarPost(amb(banco, publicador), controle, { corteId: a, agora: false, modo: 'auto' })).rejects.toThrow(/só agenda até 10 dias/);
    marcarHorario(banco, a, '2026-12-02 10:15', AGORA);
    await expect(enviarPost(amb(banco, publicador), controle, { corteId: a, agora: false, modo: 'auto' })).rejects.toThrow(/menos de 20 minutos/);
    expect(chamadas).toHaveLength(0);

    marcarHorario(banco, a, '2026-12-03 18:00', AGORA);
    const incompleto = publicadorFalso({ erros: ['a legenda do post está vazia'] });
    await expect(enviarPost(amb(banco, incompleto.publicador), controle, { corteId: a, agora: false, modo: 'auto' })).rejects.toThrow('Não dá para publicar "A": a legenda do post está vazia.');

    const soPreencheu = publicadorFalso({ situacao: 'preenchido' });
    await expect(enviarPost(amb(banco, soPreencheu.publicador), controle, { corteId: a, agora: false, modo: 'revisao' })).rejects.toThrow(/não vi a publicação/);
    expect(abrirFila(banco, { conta: null, folgaMinutos: 20, agora: AGORA }).agenda[0]?.situacao).toBe('planejado');
  });
});

// ---------- Desempenho ----------

const post = (titulo: string, views: number, extra: Partial<PostParaAprender> = {}): PostParaAprender => ({
  titulo,
  views,
  criador: 'Cellbit',
  duracao: 50,
  layout: 'split',
  publicadoEm: '2026-11-20 18:00',
  coletadoEm: '2026-12-02 10:00',
  ...extra,
});

describe('o que a conta ensina', () => {
  it('mediana', () => {
    expect(mediana([])).toBe(0);
    expect(mediana([3, 1, 2])).toBe(2);
    expect(mediana([4, 1, 3, 2])).toBe(2.5);
  });

  it('com poucos posts, só avisa', () => {
    const a = aprender([post('a', 100), post('b', 2000, { duracao: 30 }), post('c', 150)]);
    expect(a.base).toBe(3);
    expect(a.licoes).toEqual([]);
    expect(a.aviso).toMatch(/Ainda são 3 posts com números/);
    expect(textoDoAprendizado(a)).toBe('');
    expect(avaliadorDeCandidatos(a)).toBeNull();
  });

  it('acha a faixa que rende mais, com o aviso de amostra pequena, e ignora post com menos de um dia', () => {
    const posts = [
      post('ELE SÓ QUERIA O UBER', 1800, { duracao: 34 }),
      post('ELA SÓ QUERIA A BIKE', 1500, { duracao: 37 }),
      post('ELE SÓ QUERIA DORMIR', 1200, { duracao: 31 }),
      post('missão final parte 1', 150, { duracao: 62 }),
      post('missão final parte 2', 120, { duracao: 65 }),
      post('missão final parte 3', 90, { duracao: 61 }),
      post('o bunker', 200, { duracao: 58 }),
      post('recém-postado', 5, { duracao: 62, publicadoEm: '2026-12-02 08:00' }),
    ];
    const a = aprender(posts);
    expect(a.base).toBe(7);
    expect(a.mediana).toBe(200);
    const duracao = a.dimensoes.find((d) => d.id === 'duracao');
    expect(duracao?.faixas.map((f) => [f.rotulo, f.posts, f.destaque])).toEqual([
      ['20 a 40 s', 3, 'mais'],
      ['40 a 60 s', 1, null],
      ['mais de 60 s', 3, 'menos'],
    ]);
    expect(a.licoes[0]).toBe('Cortes de 20 a 40 s rendem mais: mediana de 1.500 views em 3 posts, contra 200 da conta.');
    expect(a.licoes).toContain('Cortes de mais de 60 s rendem menos: mediana de 120 views em 3 posts, contra 200 da conta.');
    expect(a.termos).toEqual(['queria']);
    expect(a.aviso).toBe('Amostra pequena: 7 posts com números. Leia como pista, não como regra.');
    expect(textoDoAprendizado(a)).toContain('Cortes de 20 a 40 s rendem mais');

    // o mesmo aprendizado reordena os candidatos de Momentos
    const avaliador = avaliadorDeCandidatos(a);
    expect(avaliador?.aviso).toMatch(/^A ordem leva em conta o desempenho da conta\. Amostra pequena/);
    expect(avaliador?.avaliar({ inicio: 100, fim: 133, trecho: 'eu só queria pegar um carro' })).toEqual({
      nota: 1.5,
      motivo: 'duração na faixa que mais rende (20 a 40 s); fala de assunto que já rendeu (queria)',
    });
    expect(avaliador?.avaliar({ inicio: 100, fim: 170, trecho: 'vamos lá' })).toEqual({ nota: -1, motivo: null });
  });

  it('as leituras da conta viram série no banco, com a hora em que o post foi ao ar', () => {
    const { banco, cellbit, corte } = cenario();
    const a = corte(cellbit.id, 'ELE SÓ QUERIA O UBER', 'Ele só queria o Uber e olha no que deu');
    const item = (views: number) => ({
      id: '7714162375846579464',
      descricao: 'Ele só queria o Uber e olha no que deu 🎮 @cellbit #gta6',
      publicadoEm: Math.floor(new Date(2026, 10, 30, 18, 0).getTime() / 1000),
      views,
      curtidas: 40,
      comentarios: 2,
      compartilhamentos: 1,
      salvos: 3,
    });
    expect(gravarLeituras(banco, [{ coletadoEm: '2026-12-01 10:00', itens: [item(900), { ...item(5), id: '1', descricao: 'outro vídeo da conta' }] }])).toEqual({
      leituras: 1,
      linhas: 1,
      postsSemPar: 1,
    });
    gravarLeituras(banco, [{ coletadoEm: '2026-12-02 10:00', itens: [item(1400)] }]);

    const d = abrirDesempenho(banco);
    expect(d.posts).toEqual([expect.objectContaining({ corteId: a, views: 1400, curtidas: 40, publicadoEm: '2026-11-30 18:00', url: 'https://www.tiktok.com/@/video/7714162375846579464' })]);
    expect(d.coletas).toEqual([
      { quando: '2026-12-01 10:00', views: 900, posts: 1 },
      { quando: '2026-12-02 10:00', views: 1400, posts: 1 },
    ]);
    expect(d.resumo).toEqual({ posts: 1, views: 1400, mediana: 1400, melhor: { titulo: 'ELE SÓ QUERIA O UBER', views: 1400 } });
    expect(d.ultimaColeta).toBe('2026-12-02 10:00');
    expect(d.automatica).toBe(false);
    // achado na conta: está no ar, mesmo sem ter passado pela Fila
    expect(abrirFila(banco, { conta: null, folgaMinutos: 20, agora: AGORA }).agenda[0]).toMatchObject({ corteId: a, situacao: 'no-ar', quando: '2026-11-30 18:00' });
  });
});
