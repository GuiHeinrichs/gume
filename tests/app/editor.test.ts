// Fase 2: fila de tarefas, fontes, editor de corte e a camada de IA (com um cliente de mentira).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Banco } from '../../app/main/banco/banco';
import { resumoDeHoje } from '../../app/main/banco/cortes';
import { gravarCamera, gravarCriador, listarCriadores } from '../../app/main/banco/criadores';
import {
  abrirCorte,
  chaveDaEdicao,
  criarCorte,
  gravarCorte,
  legendaComCredito,
  listarCortes,
  pedidoDeRender,
  registrarPrevia,
  registrarRender,
  removerCorte,
  slug,
  type ResultadoDoRender,
} from '../../app/main/banco/editor';
import { caminhoDaFonte, gravarFonte, listarFontes, removerFonte } from '../../app/main/banco/fontes';
import { pedir, type ClienteIa } from '../../app/main/ia/pedir';
import { cameraNoQuadro, mesmosTempos, revisarLegenda, sugerirGanchos, type ContextoDoCorte } from '../../app/main/ia/sugestoes';
import { ErroDeCancelamento, FilaDeTarefas } from '../../app/main/tarefas';
import { esquemaCamera, esquemaCriador, esquemaEdicao, esquemaGravarCorte, mensagemDeValidacao } from '../../shared/esquemas';
import type { EdicaoCorte, Tarefa } from '../../shared/tipos';
import { z } from 'zod';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-editor-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

// ---------- Fila de tarefas ----------

describe('fila de tarefas', () => {
  const espera = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

  it('roda uma por vez, na ordem, e avisa cada mudança', async () => {
    const avisos: Tarefa[] = [];
    const fila = new FilaDeTarefas((t) => avisos.push(t));
    const ordem: string[] = [];
    const a = fila.enfileirar({
      tipo: 'previa',
      titulo: 'A',
      alvo: { tipo: 'corte', id: 1 },
      rodar: async (c) => {
        ordem.push('a começa');
        c.progresso(0.5, 'Renderizando');
        await espera(20);
        ordem.push('a termina');
        return 'ra';
      },
    });
    const b = fila.enfileirar({ tipo: 'render', titulo: 'B', alvo: { tipo: 'corte', id: 1 }, rodar: async () => (ordem.push('b'), 'rb') });
    expect(a.tarefa.estado).toBe('fila');
    expect(fila.ativa('render', { tipo: 'corte', id: 1 })?.id).toBe(b.tarefa.id);
    expect(fila.ativa('render', { tipo: 'corte', id: 2 })).toBeNull();

    expect(await a.fim).toBe('ra');
    expect(await b.fim).toBe('rb');
    expect(ordem).toEqual(['a começa', 'a termina', 'b']);
    expect(fila.ativa('previa', { tipo: 'corte', id: 1 })).toBeNull();

    const daA = avisos.filter((t) => t.id === a.tarefa.id).map((t) => [t.estado, t.etapa, t.progresso]);
    expect(daA).toEqual([
      ['fila', 'Na fila', null],
      ['rodando', 'Começando', null],
      ['rodando', 'Renderizando', 0.5],
      ['concluida', 'Concluída', 1],
    ]);
    expect(fila.listar().map((t) => [t.titulo, t.estado])).toEqual([
      ['B', 'concluida'],
      ['A', 'concluida'],
    ]);
    expect(fila.listar().every((t) => t.terminadaEm)).toBe(true);
  });

  it('cancela a que está rodando (pelo sinal) e a que ainda espera', async () => {
    const fila = new FilaDeTarefas(() => {});
    const rodando = fila.enfileirar({
      tipo: 'render',
      titulo: 'longa',
      rodar: (c) => new Promise((_, falha) => c.sinal.addEventListener('abort', () => falha(new ErroDeCancelamento()))),
    });
    let rodou = false;
    const esperando = fila.enfileirar({ tipo: 'previa', titulo: 'nunca', rodar: async () => (rodou = true) });
    const depois = fila.enfileirar({ tipo: 'previa', titulo: 'depois', rodar: async () => 'ok' });
    await espera(5);

    fila.cancelar(esperando.tarefa.id);
    await expect(esperando.fim).rejects.toThrow('Tarefa cancelada.');
    fila.cancelar(rodando.tarefa.id);
    await expect(rodando.fim).rejects.toThrow('Tarefa cancelada.');
    expect(await depois.fim).toBe('ok'); // a fila segue depois do cancelamento
    expect(rodou).toBe(false);
    const estados = Object.fromEntries(fila.listar().map((t) => [t.titulo, t.estado]));
    expect(estados).toEqual({ longa: 'cancelada', nunca: 'cancelada', depois: 'concluida' });
  });

  it('uma falha fica registrada com a mensagem e não trava a fila', async () => {
    const fila = new FilaDeTarefas(() => {});
    const ruim = fila.enfileirar({ tipo: 'render', titulo: 'ruim', rodar: async () => Promise.reject(new Error('o ffmpeg falhou')) });
    const boa = fila.enfileirar({ tipo: 'render', titulo: 'boa', rodar: async () => 1 });
    await expect(ruim.fim).rejects.toThrow('o ffmpeg falhou');
    expect(await boa.fim).toBe(1);
    const t = fila.listar().find((x) => x.titulo === 'ruim');
    expect([t?.estado, t?.erro]).toEqual(['falhou', 'o ffmpeg falhou']);
  });

  it('guarda só as últimas terminadas', async () => {
    const fila = new FilaDeTarefas(() => {}, 2);
    const fins = [1, 2, 3].map((n) => fila.enfileirar({ tipo: 'previa', titulo: `t${n}`, rodar: async () => n }).fim);
    await Promise.all(fins);
    expect(fila.listar().map((t) => t.titulo)).toEqual(['t3', 't2']);
  });
});

// ---------- Fontes e editor ----------

const sonda = (caminho: string, extra: Partial<{ largura: number; altura: number }> = {}) => ({
  caminho,
  titulo: path.parse(caminho).name,
  duracao: 600,
  largura: 1920,
  altura: 1080,
  fps: 60,
  temAudio: true,
  ...extra,
});

function bancoComCriadores() {
  const banco = new Banco(':memory:');
  const cellbit = gravarCriador(
    banco,
    esquemaCriador.parse({
      nome: 'Cellbit',
      status: 'liberado',
      credito: '@cellbitlives',
      idioma: 'pt-BR',
      apelidos: [],
      canais: [],
      permissao: 'Libera cortes com crédito.',
      permissaoEm: '2026-11-20',
      comprovante: '',
      notas: '',
    }),
  );
  gravarCamera(banco, esquemaCamera.parse({ criadorId: cellbit.id, nome: 'principal', x: 0, y: 460, w: 384, h: 242, larguraRef: 1920, alturaRef: 1080, principal: true }));
  const speed = gravarCriador(
    banco,
    esquemaCriador.parse({ nome: 'Speed', status: 'pendente', credito: '@ishowspeed', idioma: 'en', apelidos: [], canais: [], permissao: '', permissaoEm: null, comprovante: '', notas: '' }),
  );
  const proprio = listarCriadores(banco).find((c) => c.tipo === 'proprio');
  if (!proprio) throw new Error('sem gameplay própria');
  return { banco, cellbit, speed, proprio };
}

const resultado = (pasta: string): ResultadoDoRender => ({
  pasta,
  arquivo: path.join(pasta, 'corte.mp4'),
  previa: path.join(pasta, 'previa.jpg'),
  layout: 'split',
  duracao: 21.5,
  legenda: 'sem legenda',
  blocos: 0,
  enfase: [{ t: 3.2, emoji: '💀' }],
  srtTexto: '1\n00:00:00,000 --> 00:00:01,000\nOI\n',
});

describe('fontes', () => {
  it('toda fonte aponta para um criador; o mesmo arquivo não entra duas vezes', () => {
    const { banco, cellbit, speed } = bancoComCriadores();
    const arquivo = path.join(tmp, 'live.mp4');
    fs.writeFileSync(arquivo, 'x');
    expect(() => gravarFonte(banco, sonda(arquivo), 9999)).toThrow('Escolha de quem é esse vídeo.');

    const f = gravarFonte(banco, sonda(arquivo), cellbit.id);
    expect([f.titulo, f.criador, f.direitos, f.existe, f.duracao]).toEqual(['live', 'Cellbit', 'ok', true, 600]);
    expect(f.video).toBe(`gume-media://fonte/${f.id}/video`);
    expect(caminhoDaFonte(banco, f.id)).toBe(arquivo);

    const de_novo = gravarFonte(banco, sonda(arquivo), speed.id);
    expect(de_novo.id).toBe(f.id);
    expect([de_novo.criador, de_novo.direitos]).toEqual(['Speed', 'ok']);
    expect(listarFontes(banco)).toHaveLength(1);

    const sumiu = gravarFonte(banco, sonda(path.join(tmp, 'nao-existe.mp4')), cellbit.id);
    expect(sumiu.existe).toBe(false);
    removerFonte(banco, sumiu.id);
    expect(listarFontes(banco)).toHaveLength(1);
  });
});

describe('editor de corte', () => {
  it('um corte novo parte do que se sabe do criador', () => {
    const { banco, cellbit, speed, proprio } = bancoComCriadores();
    const pastaCortes = path.join(tmp, 'c1');
    const arq = (nome: string): string => {
      const p = path.join(tmp, nome);
      fs.writeFileSync(p, 'x');
      return p;
    };
    const doCellbit = gravarFonte(banco, sonda(arq('cellbit.mp4')), cellbit.id);
    const doSpeed = gravarFonte(banco, sonda(arq('speed.mp4')), speed.id);
    const minha = gravarFonte(banco, sonda(arq('minha.mp4'), { largura: 1080, altura: 1920 }), proprio.id);

    const a = abrirCorte(banco, criarCorte(banco, pastaCortes, { fonteId: doCellbit.id }, true), tmp);
    expect(a.edicao).toMatchObject({ layout: 'split', camera: { x: 0, y: 460, w: 384, h: 242 }, legenda: { modo: 'nenhuma' }, gpu: true, trechos: [] });
    expect([a.criador, a.credito, a.direitos, a.video, a.previa, a.situacao]).toEqual(['Cellbit', '@cellbitlives', 'ok', null, null, 'rascunho']);
    expect(path.basename(a.pasta)).toMatch(/^\d{4}-\d{2}-\d{2}_cellbit$/);

    // fala em inglês: parte da transcrição
    const b = abrirCorte(banco, criarCorte(banco, pastaCortes, { fonteId: doSpeed.id, trechos: [{ inicio: 3700, fim: 3720 }], gancho: 'ELE CAIU DA MOTO' }, false), tmp);
    expect(b.edicao).toMatchObject({ layout: 'auto', camera: null, legenda: { modo: 'transcrever' }, gancho: 'ELE CAIU DA MOTO', gpu: false });
    expect([b.direitos, b.titulo, b.nome]).toEqual(['ok', 'ELE CAIU DA MOTO', 'ele-caiu-da-moto']);

    // vídeo em pé não usa webcam + jogo; nome repetido ganha sufixo
    const c = abrirCorte(banco, criarCorte(banco, pastaCortes, { fonteId: minha.id }, true), tmp);
    expect([c.edicao?.layout, c.credito, c.direitos]).toEqual(['auto', '', 'ok']);
    const d = abrirCorte(banco, criarCorte(banco, pastaCortes, { fonteId: minha.id }, true), tmp);
    expect(d.nome).toBe('minha-2');

    const lista = listarCortes(banco);
    expect(lista).toHaveLength(4);
    expect(lista.every((l) => l.editavel && !l.temVideo)).toBe(true);
    expect(resumoDeHoje(banco).contagens).toMatchObject({ cortes: 4, emEdicao: 4, prontosSemHorario: 0 });
  });

  it('grava a edição, sabe quando a prévia e o render ficaram para trás e monta o pedido do motor', () => {
    const { banco, cellbit } = bancoComCriadores();
    const pastaCortes = path.join(tmp, 'c2');
    const previas = path.join(tmp, 'p2');
    const arquivo = path.join(tmp, 'assalto.mp4');
    fs.writeFileSync(arquivo, 'x');
    const fonte = gravarFonte(banco, sonda(arquivo), cellbit.id);
    const id = criarCorte(banco, pastaCortes, { fonteId: fonte.id }, true);
    const inicial = abrirCorte(banco, id, previas);
    const edicao: EdicaoCorte = {
      ...(inicial.edicao as EdicaoCorte),
      trechos: [
        { inicio: 40, fim: 52 },
        { inicio: 10, fim: 20 },
      ],
      gancho: 'O ASSALTO DEU ERRADO',
    };
    gravarCorte(banco, esquemaGravarCorte.parse({ id, titulo: '', edicao, post: { legenda: 'Ele achou que ia ser fácil 💀', hashtags: '#gta6', ia: false } }));
    let corte = abrirCorte(banco, id, previas);
    expect(corte.titulo).toBe('O ASSALTO DEU ERRADO');
    expect(corte.edicao?.trechos).toEqual([
      { inicio: 10, fim: 20 },
      { inicio: 40, fim: 52 },
    ]);
    expect(corte.post).toMatchObject({ legenda: 'Ele achou que ia ser fácil 💀', hashtags: '#gta6', status: 'rascunho' });

    // prévia: só conta se o arquivo existir
    const pastaPrevia = path.join(previas, String(id));
    registrarPrevia(banco, id, chaveDaEdicao(corte.edicao as EdicaoCorte), resultado(pastaPrevia));
    expect(abrirCorte(banco, id, previas).previa).toBeNull();
    fs.mkdirSync(pastaPrevia, { recursive: true });
    fs.writeFileSync(path.join(pastaPrevia, 'corte.mp4'), 'x');
    corte = abrirCorte(banco, id, previas);
    expect(corte.previa).toMatchObject({ desatualizada: false, duracao: 21.5, layout: 'split', enfase: [{ t: 3.2, emoji: '💀' }] });
    expect(corte.previa?.video).toMatch(new RegExp(`^gume-media://previa/${id}/corte\\.mp4\\?v=\\d+$`));

    // o pedido do motor: prévia não escreve post; o render final leva o crédito na legenda
    const rascunho = pedidoDeRender(corte, { rascunho: true, pasta: pastaPrevia, cacheWhisper: 'w' });
    expect(rascunho).toMatchObject({ fonte: arquivo, rascunho: true, cam: '0,460,384,242', trechos: [[10, 20], [40, 52]], gancho: 'O ASSALTO DEU ERRADO', post: null });
    const final = pedidoDeRender(corte, { rascunho: false, pasta: corte.pasta, cacheWhisper: 'w' });
    expect(final.post).toMatchObject({ titulo: 'O ASSALTO DEU ERRADO', legenda: 'Ele achou que ia ser fácil 💀\n\n🎮 @cellbitlives', hashtags: '#gta6', direitos: true, ia: false });

    // render final
    fs.mkdirSync(corte.pasta, { recursive: true });
    fs.writeFileSync(path.join(corte.pasta, 'corte.mp4'), 'x');
    registrarRender(banco, id, chaveDaEdicao(corte.edicao as EdicaoCorte), resultado(corte.pasta));
    corte = abrirCorte(banco, id, previas);
    expect([!!corte.video, corte.renderDesatualizado, corte.duracao]).toEqual([true, false, 21.5]);
    expect(resumoDeHoje(banco).contagens).toMatchObject({ emEdicao: 0, prontosSemHorario: 1 });

    // trocar a placa de vídeo não muda o vídeo; trocar o gancho muda
    gravarCorte(banco, esquemaGravarCorte.parse({ id, titulo: corte.titulo, edicao: { ...corte.edicao, gpu: false }, post: corte.post }));
    expect(abrirCorte(banco, id, previas).previa?.desatualizada).toBe(false);
    gravarCorte(banco, esquemaGravarCorte.parse({ id, titulo: corte.titulo, edicao: { ...corte.edicao, gancho: 'OUTRO' }, post: corte.post }));
    corte = abrirCorte(banco, id, previas);
    expect([corte.previa?.desatualizada, corte.renderDesatualizado]).toEqual([true, true]);

    // fonte fora do lugar: não renderiza
    fs.rmSync(arquivo);
    expect(() => pedidoDeRender(abrirCorte(banco, id, previas), { rascunho: true, pasta: pastaPrevia, cacheWhisper: 'w' })).toThrow('saiu do lugar');

    removerCorte(banco, id);
    expect(() => abrirCorte(banco, id, previas)).toThrow('não existe mais');
    expect(fs.existsSync(path.join(corte.pasta, 'corte.mp4'))).toBe(true); // os arquivos ficam
  });

  it('valida a edição antes de renderizar, com mensagem para a pessoa', () => {
    const base: EdicaoCorte = {
      trechos: [{ inicio: 10, fim: 20 }],
      layout: 'blur',
      camera: null,
      x: 0.5,
      zoom: 1,
      gancho: '',
      ganchoSegundos: 0,
      legenda: { modo: 'nenhuma', arquivo: '', texto: '' },
      enfase: { modo: 'auto', pontos: [] },
      gpu: false,
      dublagem: false,
    };
    const problema = (e: EdicaoCorte): string | null => {
      const r = esquemaEdicao.safeParse(e);
      return r.success ? null : mensagemDeValidacao(r.error);
    };
    expect(problema(base)).toBeNull();
    expect(problema({ ...base, trechos: [] })).toMatch(/trecho/);
    expect(problema({ ...base, trechos: [{ inicio: 10, fim: 20 }, { inicio: 15, fim: 30 }] })).toMatch(/sobrep/);
    expect(problema({ ...base, layout: 'split' })).toMatch(/webcam|câmera/i);
    expect(problema({ ...base, legenda: { modo: 'arquivo', arquivo: '', texto: '' } })).toMatch(/arquivo/);
  });

  it('crédito e nome de pasta', () => {
    expect(legendaComCredito('Olha isso', '@cellbitlives')).toBe('Olha isso\n\n🎮 @cellbitlives');
    expect(legendaComCredito('Olha isso 🎮 @CellbitLives', '@cellbitlives')).toBe('Olha isso 🎮 @CellbitLives');
    expect(legendaComCredito('', '@x')).toBe('🎮 @x');
    expect(legendaComCredito(' Minha gameplay ', '')).toBe('Minha gameplay');
    expect(slug('ELE SÓ QUERIA O CARRO do Uber!')).toBe('ele-so-queria-o-carro-do-uber');
    expect(slug('💀')).toBe('corte');
  });
});

// ---------- IA ----------

const contexto: ContextoDoCorte = {
  conta: 'cortes de GTA 6',
  criador: 'Cellbit',
  proprio: false,
  credito: '@cellbitlives',
  idiomaDaFala: 'pt-BR',
  tituloDaFonte: 'live de GTA',
  duracao: 31,
  gancho: '',
  fala: '1\n00:00:00,000 --> 00:00:01,000\nmano olha isso\n',
  aprendizado: '',
  hashtagsDoRadar: [],
};

function clienteFalso(resposta: unknown): { cliente: ClienteIa; pedidos: Record<string, unknown>[] } {
  const pedidos: Record<string, unknown>[] = [];
  const cliente: ClienteIa = {
    messages: {
      parse: async (params) => {
        pedidos.push(params as Record<string, unknown>);
        if (resposta instanceof Error) throw resposta;
        return resposta as never;
      },
    },
  };
  return { cliente, pedidos };
}

describe('IA', () => {
  const esquema = z.object({ n: z.number() });
  const uso = { input_tokens: 120, output_tokens: 30, cache_read_input_tokens: 5, cache_creation_input_tokens: null };
  const pedido = { modelo: 'claude-opus-5-5', sistema: 's', conteudo: [{ type: 'text' as const, text: 'oi' }], esquema };

  it('devolve o dado validado e o uso de tokens', async () => {
    const { cliente, pedidos } = clienteFalso({ parsed_output: { n: 7 }, stop_reason: 'end_turn', usage: uso });
    expect(await pedir(cliente, pedido)).toEqual({ tipo: 'ok', dados: { n: 7 }, uso: { entrada: 120, saida: 30, cacheLeitura: 5, cacheEscrita: 0 } });
    expect(pedidos[0]).toMatchObject({ model: 'claude-opus-5-5', system: 's', messages: [{ role: 'user', content: [{ type: 'text', text: 'oi' }] }] });
    expect(pedidos[0]?.output_config).toBeTruthy();
    expect(pedidos[0]).not.toHaveProperty('thinking');
  });

  it('recusa, resposta cortada, formato errado e erro de rede viram "sem sugestão", nunca exceção', async () => {
    expect((await pedir(clienteFalso({ stop_reason: 'refusal', usage: uso }).cliente, pedido)).tipo).toBe('recusa');
    expect(await pedir(clienteFalso({ stop_reason: 'max_tokens', usage: uso }).cliente, pedido)).toMatchObject({ tipo: 'falha', mensagem: expect.stringContaining('longa demais') });
    expect(await pedir(clienteFalso({ parsed_output: { n: 'sete' }, stop_reason: 'end_turn', usage: uso }).cliente, pedido)).toMatchObject({
      tipo: 'falha',
      mensagem: 'A IA respondeu fora do formato esperado.',
    });
    expect(await pedir(clienteFalso(new Error('caiu')).cliente, pedido)).toEqual({ tipo: 'falha', mensagem: 'caiu', uso: null });
  });

  it('o pedido de gancho leva a fala do corte e o contexto da conta', async () => {
    const { cliente, pedidos } = clienteFalso({ parsed_output: { ganchos: [{ texto: 'ELE NÃO ESPERAVA', porque: 'reação aos 0:01' }] }, stop_reason: 'end_turn', usage: uso });
    const r = await sugerirGanchos(cliente, 'claude-opus-5-5', contexto);
    expect(r.tipo).toBe('ok');
    const enviado = JSON.stringify(pedidos[0]?.messages);
    expect(enviado).toContain('mano olha isso');
    expect(enviado).toContain('cortes de GTA 6');
    expect(enviado).toContain('@cellbitlives');
    expect(String(pedidos[0]?.system)).toContain('Até 7 palavras');
  });

  it('a revisão de legenda só vale se os tempos ficarem iguais', async () => {
    const original = '1\n00:00:00,000 --> 00:00:01,200\nformou aura\n\n2\n00:00:01,200 --> 00:00:02,000\nmano\n';
    const boa = original.replace('formou', 'farmou');
    expect(mesmosTempos(original, boa)).toBe(true);
    expect(mesmosTempos(original, boa.replace('01,200 --> 00:00:02,000', '01,300 --> 00:00:02,000'))).toBe(false);
    expect(mesmosTempos(original, '1\n00:00:00,000 --> 00:00:01,200\nfarmou aura mano\n')).toBe(false);
    expect(mesmosTempos('sem tempos', 'sem tempos')).toBe(false);

    const ok = await revisarLegenda(clienteFalso({ parsed_output: { srt: boa, mudancas: ['formou → farmou: gíria'] }, stop_reason: 'end_turn', usage: uso }).cliente, 'm', contexto, original, false);
    expect(ok).toMatchObject({ tipo: 'ok', dados: { mudancas: ['formou → farmou: gíria'] } });
    const mexeu = await revisarLegenda(
      clienteFalso({ parsed_output: { srt: '1\n00:00:00,000 --> 00:00:02,000\nfarmou aura mano\n', mudancas: [] }, stop_reason: 'end_turn', usage: uso }).cliente,
      'm',
      contexto,
      original,
      true,
    );
    expect(mexeu).toMatchObject({ tipo: 'falha', mensagem: expect.stringContaining('tempos da legenda') });
    expect(mexeu.uso).toEqual({ entrada: 120, saida: 30, cacheLeitura: 5, cacheEscrita: 0 }); // a chamada foi paga: entra no uso
  });

  it('a câmera achada é ajustada ao quadro', () => {
    const r = { encontrada: true, x: 3, y: 461, largura: 385, altura: 243, observacao: '' };
    expect(cameraNoQuadro(r, 1920, 1080)).toEqual({ x: 4, y: 462, w: 386, h: 244 });
    expect(cameraNoQuadro({ ...r, x: 1800, largura: 400 }, 1920, 1080)).toEqual({ x: 1800, y: 462, w: 120, h: 244 });
    expect(cameraNoQuadro({ ...r, largura: 40 }, 1920, 1080)).toBeNull();
    expect(cameraNoQuadro({ ...r, encontrada: false }, 1920, 1080)).toBeNull();
  });
});
