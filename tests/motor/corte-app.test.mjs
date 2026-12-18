// O caminho do app até o cortador: argumentos do corte, post.md, registro no log e ajustes padrão.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { registrarNoLog } from '../../engine/corte/index.mjs';
import { CONFIG_PADRAO, comPadroes, mesclar } from '../../engine/nucleo/config-padrao.mjs';
import { interpretarPost, montarPostMd, parseCsvLinha, validar } from '../../engine/publicar/post.mjs';
import { argumentosDoCorte } from '../../engine/tarefas/corte.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-corte-app-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const base = { fonte: 'D:/v/live.mp4', pasta: 'D:/gume/cortes/2026-12-02_teste', nome: 'teste', trechos: [[10, 20.5], [30, 41]] };

describe('argumentosDoCorte', () => {
  it('traduz a edição do app para os argumentos do cortador', () => {
    const a = argumentosDoCorte({
      ...base,
      rascunho: true,
      gpu: true,
      layout: 'split',
      cam: '0,460,385,242',
      x: 0.4,
      zoom: 1,
      gancho: 'ELE SÓ PEDIU UMA BIKE',
      ganchoSegundos: 3,
      legenda: { modo: 'transcrever' },
      enfase: { modo: 'auto', pontos: [] },
      cacheWhisper: 'D:/gume/cache/whisper',
    });
    expect(a).toMatchObject({
      _: ['D:/v/live.mp4'],
      trechos: '10-20.5,30-41',
      pasta: base.pasta,
      name: 'teste',
      'sem-registro': true,
      rascunho: true,
      gpu: true,
      layout: 'split',
      cam: '0,460,385,242',
      x: 0.4,
      'game-x': 0.4,
      hook: 'ELE SÓ PEDIU UMA BIKE',
      'hook-secs': 3,
      whisper: true,
      'cache-whisper': 'D:/gume/cache/whisper',
    });
    expect(a.punch).toBeUndefined(); // ênfase automática: o cortador decide
    expect(a.subs).toBeUndefined();
  });

  it('sem legenda, layout automático e sem ênfase', () => {
    const a = argumentosDoCorte({ ...base, layout: 'auto', legenda: { modo: 'nenhuma' }, enfase: { modo: 'nenhuma' } });
    expect(a.layout).toBeUndefined();
    expect(a.subs).toBe('none');
    expect(a.punch).toBe('none');
    expect(a.rascunho).toBeUndefined();
    expect(a.gpu).toBeUndefined();
  });

  it('texto revisado vira um arquivo na pasta do corte; arquivo de legenda entra como está', () => {
    const texto = argumentosDoCorte({ ...base, legenda: { modo: 'texto', texto: '1\n00:00:00,000 --> 00:00:01,000\noi\n' } });
    expect(texto['subs-corte']).toBe(path.join(base.pasta, 'legenda-editada.srt'));
    expect(texto.subs).toBeUndefined();
    const arquivo = argumentosDoCorte({ ...base, legenda: { modo: 'arquivo', arquivo: 'D:/v/live.srt' } });
    expect(arquivo.subs).toBe('D:/v/live.srt');
    // texto escolhido mas vazio: não há o que queimar
    expect(argumentosDoCorte({ ...base, legenda: { modo: 'texto', texto: '' } }).subs).toBe('none');
  });

  it('ênfase manual sai em ordem de tempo, com o emoji de cada ponto', () => {
    const a = argumentosDoCorte({ ...base, enfase: { modo: 'manual', pontos: [{ t: 12.5, emoji: '💀' }, { t: 3, emoji: null }] } });
    expect(a.punch).toBe('3.00,12.50');
    expect(a.emojis).toBe('none,💀');
    expect(argumentosDoCorte({ ...base, enfase: { modo: 'manual', pontos: [] } }).punch).toBe('none');
  });

  it('o gancho abaixo da câmera vira --hook-pos jogo; a posição padrão não manda nada', () => {
    expect(argumentosDoCorte({ ...base, ganchoPosicao: 'jogo' })['hook-pos']).toBe('jogo');
    expect(argumentosDoCorte({ ...base, ganchoPosicao: 'padrao' })).not.toHaveProperty('hook-pos');
    expect(argumentosDoCorte(base)).not.toHaveProperty('hook-pos');
  });
});

describe('montarPostMd', () => {
  it('escreve um post.md que a publicação lê de volta', () => {
    const pasta = path.join(tmp, 'output', '2026-12-02_teste');
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(path.join(pasta, 'corte.mp4'), 'x');
    const md = montarPostMd({
      titulo: 'ELE SÓ PEDIU UMA BIKE',
      arquivo: path.join(pasta, 'corte.mp4'),
      fonte: 'live do Cellbit (https://www.youtube.com/watch?v=abc)',
      duracao: 31.4,
      layout: 'split',
      comLegenda: false,
      legenda: 'Ele achou que ia ser fácil 💀\n\n🎮 @cellbitlives',
      hashtags: '#gta6 #gtavi',
      agendar: '2026-12-09 18:30',
      ia: true,
      direitos: true,
    });
    const p = interpretarPost(md, { pasta, raiz: tmp });
    expect(p.titulo).toBe('ELE SÓ PEDIU UMA BIKE');
    expect(p.legenda).toBe('Ele achou que ia ser fácil 💀\n\n🎮 @cellbitlives');
    expect(p.hashtags).toBe('#gta6 #gtavi');
    expect(p.agendar).toBe('2026-12-09 18:30');
    expect(p.ia).toBe(true);
    expect(p.direitos).toBe(true);
    expect(validar(p, { raiz: tmp })).toEqual([]);
    expect(md).toContain('- Duração: 31s · layout split · sem legenda');
  });

  it('sem legenda, a publicação recusa (o item de direito não segura mais)', () => {
    const pasta = path.join(tmp, 'output', '2026-12-02_vazio');
    fs.mkdirSync(pasta, { recursive: true });
    fs.writeFileSync(path.join(pasta, 'corte.mp4'), 'x');
    const p = interpretarPost(montarPostMd({ titulo: 'T', arquivo: path.join(pasta, 'corte.mp4') }), { pasta, raiz: tmp });
    expect(p.legenda).toBe('');
    expect(p.direitos).toBe(false);
    expect(validar(p, { raiz: tmp })).toEqual([expect.stringMatching(/legenda do post está vazia/)]);
  });
});

describe('registrarNoLog', () => {
  const campos = (arquivo, dur) => ['2026-12-02', 'teste', 'fonte', '1:00', '1:30', dur, 'split', arquivo];

  it('rerrenderizar atualiza a linha do corte em vez de duplicar, e mantém o status', () => {
    const log = path.join(tmp, 'data-nova', 'cortes.csv'); // a pasta ainda não existe
    registrarNoLog(log, campos('output/a/corte.mp4', '30'));
    registrarNoLog(log, campos('output/b/corte.mp4', '20'));
    // a publicação marcou o primeiro como agendado
    const linhas = fs.readFileSync(log, 'utf8').split('\n');
    linhas[1] = linhas[1].replace('"pronto",""', '"agendado","https://tiktok.com/x"');
    fs.writeFileSync(log, linhas.join('\n'));

    registrarNoLog(log, campos('output\\a\\corte.mp4', '32'));
    const depois = fs.readFileSync(log, 'utf8').trim().split('\n').slice(1).map(parseCsvLinha);
    expect(depois).toHaveLength(2);
    expect(depois[0].slice(5, 10)).toEqual(['32', 'split', 'output\\a\\corte.mp4', 'agendado', 'https://tiktok.com/x']);
    expect(depois[1][8]).toBe('pronto');
  });
});

describe('ajustes padrão do motor', () => {
  it('o que a pessoa definiu vence; o que falta vem do padrão', () => {
    expect(mesclar({ a: 1, b: { c: 2, d: 3 }, l: [1, 2] }, { b: { c: 9 }, l: [7], novo: 'x' })).toEqual({ a: 1, b: { c: 9, d: 3 }, l: [7], novo: 'x' });
  });

  it('um app sem config.json importado ainda sabe cortar', () => {
    const c = comPadroes({});
    expect(c.corte).toEqual(CONFIG_PADRAO.corte);
    expect(c.corte.largura ?? c.corte.width ?? Object.keys(c.corte).length).toBeTruthy();
    expect(comPadroes(undefined).momentos).toEqual(CONFIG_PADRAO.momentos);
    expect(comPadroes({ whisper: { python: 'D:/py.exe' } }).whisper.python).toBe('D:/py.exe');
  });
});
