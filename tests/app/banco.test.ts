import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { aplicarFerramentas, aplicarWhisperInstalado, ferramentasDoMotor, gravarConfigMotor, lerConfigMotor } from '../../app/main/banco/ajustes';
import { Banco, horaLocal, VERSAO_DO_ESQUEMA } from '../../app/main/banco/banco';
import { resumoDeHoje } from '../../app/main/banco/cortes';
import { gravarCamera, gravarCriador, listarCriadores, removerCamera, removerCriador } from '../../app/main/banco/criadores';
import { importarMesa, type DadosDaMesa } from '../../app/main/banco/importar';
import { Cofre } from '../../app/main/cofre';
import { esquemaCamera, esquemaCriador, mensagemDeValidacao } from '../../shared/esquemas';
// @ts-expect-error módulos do motor são JavaScript sem tipos
import { criarContexto } from '../../engine/nucleo/index.mjs';
// @ts-expect-error módulos do motor são JavaScript sem tipos
import { lerMesa } from '../../engine/importacao/mesa.mjs';
// @ts-expect-error apoio de teste em JavaScript
import { montarMesa } from '../apoio/mesa-de-teste.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-banco-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const novoCriador = (extra: Record<string, unknown> = {}) =>
  esquemaCriador.parse({
    nome: 'Fulano',
    status: 'pendente',
    credito: '@fulano',
    idioma: 'pt-BR',
    apelidos: ['fulano'],
    canais: [],
    permissao: '',
    permissaoEm: null,
    comprovante: '',
    notas: '',
    ...extra,
  });

describe('banco', () => {
  it('cria o esquema, guarda a versão e reabre o mesmo arquivo sem migrar de novo', () => {
    const arquivo = path.join(tmp, 'a.db');
    const b = new Banco(arquivo);
    expect(b.uma<{ user_version: number }>('pragma user_version')?.user_version).toBe(VERSAO_DO_ESQUEMA);
    expect(listarCriadores(b).map((c) => [c.nome, c.tipo, c.status])).toEqual([['Gameplay própria', 'proprio', 'liberado']]);
    b.fechar();
    const de_novo = new Banco(arquivo);
    expect(listarCriadores(de_novo)).toHaveLength(1);
    de_novo.fechar();
  });

  it('desfaz tudo quando a transação falha', () => {
    const b = new Banco(':memory:');
    expect(() =>
      b.transacao(() => {
        b.rodar("insert into ajustes (chave, valor) values ('x', '1')");
        throw new Error('falhou no meio');
      }),
    ).toThrow('falhou no meio');
    expect(b.todas('select * from ajustes')).toEqual([]);
  });

  it('horaLocal usa o formato do post.md', () => {
    expect(horaLocal(new Date(2026, 11, 2, 9, 5))).toBe('2026-12-02 09:05');
  });
});

describe('criadores', () => {
  const b = new Banco(':memory:');

  it('não pede permissão: criador sem permissão descrita é aceito', () => {
    expect(esquemaCriador.safeParse({ ...novoCriador(), status: 'liberado' }).success).toBe(true);
    const r = esquemaCriador.safeParse({ ...novoCriador(), nome: '' });
    expect(r.success).toBe(false);
    if (!r.success) expect(mensagemDeValidacao(r.error)).toMatch(/nome/);
  });

  it('cria, edita e recusa nome repetido', () => {
    const criado = gravarCriador(b, novoCriador());
    // sem trava de permissão: todo criador entra liberado
    expect(criado).toMatchObject({ nome: 'Fulano', status: 'liberado', cortes: 0, cameras: [] });
    const editado = gravarCriador(b, novoCriador({ id: criado.id, status: 'liberado', permissao: 'Liberou no Discord.', permissaoEm: '2026-12-01' }));
    expect(editado).toMatchObject({ id: criado.id, status: 'liberado', permissaoEm: '2026-12-01' });
    expect(() => gravarCriador(b, novoCriador({ nome: 'fulano' }))).toThrow(/Já existe um criador/);
  });

  it('mantém uma posição de câmera principal por criador', () => {
    const { id } = listarCriadores(b).find((c) => c.nome === 'Fulano')!;
    const camera = (extra: Record<string, unknown>) =>
      esquemaCamera.parse({ criadorId: id, nome: 'canto', x: 0, y: 0, w: 400, h: 300, larguraRef: 1920, alturaRef: 1080, principal: false, ...extra });

    let criador = gravarCamera(b, camera({ nome: 'esquerda' }));
    expect(criador.cameras.map((c) => [c.nome, c.principal])).toEqual([['esquerda', true]]); // a única vira principal
    criador = gravarCamera(b, camera({ nome: 'direita', x: 1500, principal: true }));
    expect(criador.cameras.map((c) => [c.nome, c.principal])).toEqual([['direita', true], ['esquerda', false]]);
    removerCamera(b, criador.cameras[0]!.id);
    expect(listarCriadores(b).find((c) => c.id === id)!.cameras.map((c) => [c.nome, c.principal])).toEqual([['esquerda', true]]);
  });

  it('recusa câmera que não cabe no quadro', () => {
    const r = esquemaCamera.safeParse({ criadorId: 1, nome: 'x', x: 1800, y: 0, w: 400, h: 300, larguraRef: 1920, alturaRef: 1080, principal: false });
    expect(r.success).toBe(false);
  });

  it('não deixa remover nem mudar os direitos da gameplay própria', () => {
    const propria = listarCriadores(b).find((c) => c.tipo === 'proprio')!;
    expect(() => removerCriador(b, propria.id)).toThrow(/não pode ser removida/);
    const depois = gravarCriador(b, novoCriador({ id: propria.id, nome: 'Outro nome', status: 'pendente', notas: 'gravo no PS5' }));
    expect(depois).toMatchObject({ nome: 'Gameplay própria', status: 'liberado', notas: 'gravo no PS5' });
  });

  it('remove o criador e as câmeras dele', () => {
    const { id } = listarCriadores(b).find((c) => c.nome === 'Fulano')!;
    removerCriador(b, id);
    expect(listarCriadores(b).map((c) => c.nome)).toEqual(['Gameplay própria']);
    expect(b.todas('select * from perfis_camera')).toEqual([]);
  });
});

describe('ajustes das ferramentas', () => {
  it('troca só os caminhos e preserva o resto do config do motor', () => {
    const config = { radar: { buscas: ['gta 6'] }, whisper: { python: 'a', device: 'cuda' }, publicar: { pausa_entre_posts_s: [90, 180] } };
    const f = ferramentasDoMotor(config);
    expect(f).toMatchObject({ whisperPython: 'a', ffmpeg: '', chromePorta: 9333 });
    const novo = aplicarFerramentas(config, { ...f, ffmpeg: 'D:\\ffmpeg.exe', chromePorta: 9444 });
    expect(novo).toMatchObject({
      radar: { buscas: ['gta 6'] },
      ferramentas: { ffmpeg: 'D:\\ffmpeg.exe' },
      whisper: { python: 'a', device: 'cuda' },
      publicar: { pausa_entre_posts_s: [90, 180], porta: 9444 },
    });
  });
});

describe('importação da mesa de cortes', () => {
  const b = new Banco(':memory:');
  let dados: DadosDaMesa;
  const agora = new Date(2026, 11, 3, 12, 0); // 03/12/2026 12:00

  beforeAll(async () => {
    const mesa = montarMesa(path.join(tmp, 'mesa'));
    dados = await lerMesa({ pasta: mesa }, criarContexto({ raiz: mesa }));
  });

  it('o motor lê cortes, post de cada um, criadores e leituras, sem gravar nada', () => {
    expect(dados.cortes.map((c) => c.nome)).toEqual(['alanzoka-pesca', 'gringo-dinheiro', 'cellbit-uber', 'cellbit-baleia', 'cellbit-bike']);
    const uber = dados.cortes.find((c) => c.nome === 'cellbit-uber')!;
    expect(uber).toMatchObject({
      data: '2026-12-01',
      titulo: 'ELE SÓ QUERIA O CARRO DO UBER',
      fonteTitulo: 'Live do Cellbit',
      fonteUrl: 'https://www.youtube.com/watch?v=abc',
      duracao: 29.2,
      layout: 'split',
      temVideo: true,
      temPrevia: true,
      credito: '@cellbitlives',
      post: { status: 'postado', publicarEm: '2026-12-01 18:30', hashtags: '#gta6 #gtavi' },
    });
    // sem post.md: a fonte vem da última linha do log antigo
    expect(dados.cortes.find((c) => c.nome === 'gringo-dinheiro')).toMatchObject({
      post: null,
      fonteUrl: 'https://www.youtube.com/watch?v=novo',
      duracao: 41,
      layout: 'split',
    });
    expect(dados.leituras.map((l) => [l.coletadoEm, l.itens.length])).toEqual([['2026-12-02', 2], ['2026-12-03', 1]]);
    expect(dados.leituras[0]!.itens[0]).toMatchObject({ id: '7000000000000000001', views: 1473, curtidas: 142, salvos: 3 });
  });

  it('grava tudo e resume o que aconteceu', () => {
    const resumo = importarMesa(b, dados, agora);
    expect(resumo).toMatchObject({
      cortes: { novos: 5, atualizados: 0, semCriador: 1 },
      criadores: { novos: 3, jaExistiam: 0 },
      metricas: { leituras: 2, linhas: 2, postsSemPar: 1 },
      ajustesImportados: true,
    });
    expect(resumo.avisos).toEqual([
      '1 corte ficou sem criador (sai sem crédito na legenda).',
      '1 vídeo da conta não casou com nenhum corte.',
    ]);
    expect(ferramentasDoMotor(lerConfigMotor(b))).toMatchObject({ whisperPython: 'D:\\whisper\\python.exe', chrome: 'C:\\chrome.exe' });
  });

  it('liga cada corte ao criador, sem trava de permissão', () => {
    const criadores = Object.fromEntries(listarCriadores(b).map((c) => [c.nome, c]));
    expect(criadores['Cellbit']).toMatchObject({ status: 'liberado', cortes: 3, cortesForaDaFila: 0 });
    expect(criadores['Cellbit']!.cameras.map((c) => [c.nome, c.x, c.principal])).toEqual([
      ['principal', 4, true],
      ['com o navegador aberto', 1392, false],
    ]);
    expect(criadores['Cellbit']!.canais[0]).toMatchObject({ plataforma: 'YouTube', idCanal: 'UC2' });
    // pendente na mesa antiga ou sem permissão descrita: entra liberado do mesmo jeito
    expect(criadores['alanzoka']).toMatchObject({ status: 'liberado', cortes: 1, cortesForaDaFila: 0 });
    expect(criadores['Sem prova']).toMatchObject({ status: 'liberado' });
  });

  it('resume o dia: prontos, fila e no ar (sem trava, nada fica fora da fila)', () => {
    const r = resumoDeHoje(b, agora);
    // o corte do alanzoka e o sem criador também estão prontos
    expect(r.contagens).toEqual({ cortes: 5, prontosSemHorario: 3, emEdicao: 0, naFila: 1, noAr: 1, foraDaFila: 0, criadoresPendentes: 0 });
    expect(r.proximos.map((c) => [c.nome, c.situacao, c.publicarEm])).toEqual([['cellbit-bike', 'agendado', '2026-12-09 09:00']]);
    // a leitura mais recente vale, e o vídeo foi reconhecido pelo id mesmo com a legenda mudada
    expect(r.maisVistos.map((c) => [c.nome, c.views, c.curtidas, c.previa])).toEqual([
      ['cellbit-uber', 1600, 150, expect.stringMatching(/^gume-media:\/\/corte\/\d+\/previa\.jpg$/)],
    ]);
    expect(r.ultimaColeta).toBe('2026-12-03');
  });

  it('um agendamento cujo horário passou conta como no ar', () => {
    const r = resumoDeHoje(b, new Date(2026, 11, 9, 9, 1));
    expect(r.contagens).toMatchObject({ naFila: 0, noAr: 2 });
  });

  it('corte sem status no post.md, mas achado na conta do TikTok, conta como no ar', () => {
    const copia = new Banco(':memory:');
    const baleia = { item_id: '7000000000000000009', id: '7000000000000000009', descricao: 'Achou uma baleia encalhada na praia e foi conferir #gta6', views: 90, curtidas: 4, comentarios: 0, compartilhamentos: 0, salvos: 0 };
    importarMesa(copia, { ...dados, leituras: [{ coletadoEm: '2026-12-03', itens: [baleia] }] }, agora);
    const r = resumoDeHoje(copia, agora);
    expect(r.contagens).toMatchObject({ prontosSemHorario: 2, noAr: 2 });
    expect(r.maisVistos.map((c) => c.nome)).toEqual(['cellbit-baleia']);
  });

  it('importar de novo atualiza sem duplicar e respeita o que foi mudado no app', () => {
    const cellbit = listarCriadores(b).find((c) => c.nome === 'Cellbit')!;
    gravarCriador(b, esquemaCriador.parse({ ...cellbit, credito: '@cellbit', permissaoEm: cellbit.permissaoEm }));
    const propria = listarCriadores(b).find((c) => c.tipo === 'proprio')!;
    b.rodar("update cortes set criador_id = :id where nome = 'gringo-dinheiro'", { id: propria.id });

    const resumo = importarMesa(b, dados, agora);
    expect(resumo).toMatchObject({
      cortes: { novos: 0, atualizados: 5, semCriador: 0 },
      criadores: { novos: 0, jaExistiam: 3 },
      ajustesImportados: false,
    });
    expect(listarCriadores(b).find((c) => c.nome === 'Cellbit')!.credito).toBe('@cellbit');
    expect(b.uma<{ n: number }>('select count(*) as n from metricas')?.n).toBe(2);
    expect(b.uma<{ n: number }>('select count(*) as n from posts')?.n).toBe(4);
  });

  it('o Whisper instalado pelo app troca só o ambiente, sem mexer no modelo escolhido', () => {
    const config = { radar: { days: 3 }, whisper: { python: 'velho', home: 'velha', model: 'large-v3', models_dir: 'D:\\modelos' } };
    expect(aplicarWhisperInstalado(config, { python: 'novo', home: 'nova' })).toEqual({
      radar: { days: 3 },
      whisper: { python: 'novo', home: 'nova', model: 'large-v3', models_dir: 'D:\\modelos' },
    });
  });

  it('os ajustes da mesa completam os do app, sem trocar o que o app já tem', () => {
    const parcial = new Banco(':memory:');
    gravarConfigMotor(parcial, { radar: { days: 14, youtube_queries: ['GTA 6'] } });
    const r = importarMesa(parcial, { ...dados, config: { radar: { days: 7 }, publicar: { perfil: 'D:\\perfil', porta: 9333 }, youtube_cookies: 'D:\\cookies.txt' } }, agora);
    expect(r.ajustesImportados).toBe(true);
    expect(lerConfigMotor(parcial)).toEqual({ radar: { days: 14, youtube_queries: ['GTA 6'] }, publicar: { perfil: 'D:\\perfil', porta: 9333 }, youtube_cookies: 'D:\\cookies.txt' });
    // de novo, nada falta: nada muda
    expect(importarMesa(parcial, { ...dados, config: { radar: { days: 7 }, publicar: { perfil: 'X' } } }, agora).ajustesImportados).toBe(false);
    expect(lerConfigMotor(parcial).publicar).toEqual({ perfil: 'D:\\perfil', porta: 9333 });
  });

  it('recusa pasta que não é uma mesa de cortes', async () => {
    const vazia = fs.mkdtempSync(path.join(tmp, 'vazia-'));
    await expect(lerMesa({ pasta: vazia }, criarContexto({ raiz: vazia }))).rejects.toThrow(/Não achei a mesa de cortes/);
  });
});

describe('cofre', () => {
  // cifra de mentira, reversível, só para conferir que o texto puro não vai para o disco
  const cifra = {
    disponivel: () => true,
    cifrar: (t: string) => Buffer.from(t.split('').reverse().join(''), 'utf8'),
    decifrar: (d: Buffer) => d.toString('utf8').split('').reverse().join(''),
  };

  it('guarda a chave cifrada, lembra só o final e a pasta de trabalho', () => {
    const pasta = path.join(tmp, 'perfil');
    const cofre = new Cofre(pasta, cifra);
    expect(cofre.preferencias()).toEqual({ pastaTrabalho: null, tema: 'sistema', finalDaChave: null });
    cofre.definirPastaDeTrabalho('D:\\Gume');
    cofre.guardarChave('chave-de-teste-abcdefghij-9876');
    const emDisco = fs.readdirSync(pasta).map((f) => fs.readFileSync(path.join(pasta, f), 'utf8')).join('\n');
    expect(emDisco).not.toContain('chave-de-teste');
    cofre.definirTema('escuro');
    expect(new Cofre(pasta, cifra).preferencias()).toEqual({ pastaTrabalho: 'D:\\Gume', tema: 'escuro', finalDaChave: '9876' });
    expect(cofre.lerChave()).toBe('chave-de-teste-abcdefghij-9876');
    cofre.removerChave();
    expect(cofre.temChave()).toBe(false);
    expect(cofre.preferencias().finalDaChave).toBeNull();
  });

  it('não guarda nada quando o sistema não cifra', () => {
    const cofre = new Cofre(path.join(tmp, 'perfil-sem-cifra'), { ...cifra, disponivel: () => false });
    expect(() => cofre.guardarChave('chave-de-teste-abcdefghij-9876')).toThrow(/não oferece armazenamento cifrado/);
    expect(cofre.temChave()).toBe(false);
  });
});
