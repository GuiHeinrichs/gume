// Limpeza de espaço: o que pode sair, o que nunca sai, e o registro que fica. Arquivos de verdade numa pasta temporária.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Banco } from '../../app/main/banco/banco';
import { resumoDeHoje } from '../../app/main/banco/cortes';
import { listarCriadores } from '../../app/main/banco/criadores';
import { abrirCorte, criarCorte, registrarRender } from '../../app/main/banco/editor';
import { gravarFonte, listarFontes } from '../../app/main/banco/fontes';
import { abrirLimpeza, conferirLimpeza, gravarAjustesDaLimpeza, limpar, listarLimpeza, manterCorte, type LugarDaLimpeza } from '../../app/main/banco/limpeza';
import type { Controle } from '../../app/main/tarefas';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-limpeza-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const AGORA = new Date(2026, 11, 28, 12, 0);
const VELHO = '2026-11-01 18:00';
const RECENTE = '2026-12-20 18:00';
const controle: Controle = { sinal: new AbortController().signal, progresso: () => {} };
const antigo = new Date(2026, 9, 1).toISOString();

function cenario(fontes = true) {
  const pasta = fs.mkdtempSync(path.join(tmp, 'trabalho-'));
  for (const s of ['cortes', 'fontes', 'cache']) fs.mkdirSync(path.join(pasta, s));
  const banco = new Banco(path.join(pasta, 'gume.db'));
  const criador = listarCriadores(banco)[0]!.id;
  gravarAjustesDaLimpeza(banco, { automatica: false, dias: 30, fontes });
  const lugar: LugarDaLimpeza = { pastaTrabalho: pasta, agora: AGORA };

  const fonte = (nome: string, o: { link?: boolean; fora?: boolean } = {}): { id: number; arquivo: string } => {
    const arquivo = path.join(o.fora ? fs.mkdtempSync(path.join(tmp, 'fora-')) : path.join(pasta, 'fontes'), `${nome}.mp4`);
    fs.writeFileSync(arquivo, 'o'.repeat(1000));
    const f = gravarFonte(banco, { caminho: arquivo, titulo: nome, duracao: 600, largura: 1920, altura: 1080, fps: 30, temAudio: true }, criador, {
      url: o.link === false ? null : `https://youtu.be/${nome}`,
    });
    banco.rodar('update fontes set criado_em = :d, atualizado_em = :d where id = :id', { id: f.id, d: antigo });
    return { id: f.id, arquivo };
  };
  /** Um corte renderizado há tempo, com o post no estado pedido. */
  const corte = (fonteId: number, titulo: string, post: { status?: string; publicado?: string | null; publicarEm?: string | null }): { id: number; video: string } => {
    const id = criarCorte(banco, path.join(pasta, 'cortes'), { fonteId, trechos: [{ inicio: 1, fim: 9 }], gancho: titulo }, false);
    const dir = abrirCorte(banco, id, tmp).pasta;
    fs.mkdirSync(dir, { recursive: true });
    const video = path.join(dir, 'corte.mp4');
    fs.writeFileSync(video, 'v'.repeat(500));
    fs.writeFileSync(path.join(dir, 'previa.jpg'), 'j');
    registrarRender(banco, id, 'chave', { pasta: dir, arquivo: video, previa: path.join(dir, 'previa.jpg'), layout: 'split', duracao: 8, legenda: '', srtTexto: null, enfase: [], mapa: null } as never);
    banco.rodar("update cortes set render = json_set(render, '$.feitoEm', :d) where id = :id", { id, d: antigo });
    banco.rodar('update posts set status = :s, publicado_em = :p, publicar_em = :q where corte_id = :id', { id, s: post.status ?? 'rascunho', p: post.publicado ?? null, q: post.publicarEm ?? null });
    return { id, video };
  };
  return { banco, pasta, lugar, fonte, corte };
}

describe('o que a limpeza escolhe', () => {
  it('só o corte publicado há mais tempo que o prazo', () => {
    const { banco, lugar, fonte, corte } = cenario();
    const f = fonte('live').id;
    const sai = corte(f, 'velho', { status: 'postado', publicado: VELHO });
    const agendadoQueFoi = corte(f, 'agendado que foi', { status: 'agendado', publicarEm: VELHO });
    corte(f, 'recente', { status: 'postado', publicado: RECENTE });
    corte(f, 'rascunho', {});
    corte(f, 'planejado atrasado', { publicarEm: VELHO });
    corte(f, 'na fila', { status: 'agendado', publicarEm: '2026-12-30 12:00' });
    corte(f, 'sem data', { status: 'postado' });
    const mantido = corte(f, 'mantido', { status: 'postado', publicado: VELHO });
    manterCorte(banco, mantido.id, true);
    const refeito = corte(f, 'renderizado de novo', { status: 'postado', publicado: VELHO });
    banco.rodar("update cortes set render = json_set(render, '$.feitoEm', :d) where id = :id", { id: refeito.id, d: new Date(2026, 11, 27).toISOString() });
    const l = listarLimpeza(banco, lugar);
    expect(l.cortes.map((c) => c.id)).toEqual([sai.id, agendadoQueFoi.id]);
    expect(l.mantidos.map((c) => c.id)).toEqual([mantido.id]);
    // a mesma live ainda serve aos outros cortes
    expect(l.fontes).toEqual([]);
    expect(l.bytes).toBe(1000);
    // com uma tarefa mexendo nele, espera
    expect(listarLimpeza(banco, { ...lugar, ocupado: (t, id) => t === 'corte' && id === sai.id }).cortes.map((c) => c.id)).toEqual([agendadoQueFoi.id]);
    banco.fechar();
  });

  it('original só sai se foi baixado pelo app, está na pasta e ninguém mais usa', () => {
    const { banco, lugar, fonte, corte } = cenario();
    const livre = fonte('livre');
    corte(livre.id, 'a', { status: 'postado', publicado: VELHO });
    const nunca = fonte('nunca-cortado');
    corte(fonte('com-rascunho').id, 'b', {});
    corte(fonte('da-pessoa', { link: false }).id, 'c', { status: 'postado', publicado: VELHO });
    corte(fonte('fora', { fora: true }).id, 'd', { status: 'postado', publicado: VELHO });
    const nova = fonte('baixada-ontem');
    banco.rodar('update fontes set criado_em = :d where id = :id', { id: nova.id, d: new Date(2026, 11, 27).toISOString() });
    expect(listarLimpeza(banco, lugar).fontes.map((f) => f.id).sort()).toEqual([livre.id, nunca.id].sort());
    gravarAjustesDaLimpeza(banco, { automatica: false, dias: 30, fontes: false });
    expect(listarLimpeza(banco, lugar).fontes).toEqual([]);
    banco.fechar();
  });

  it('nada fora da pasta de trabalho, nem por um atalho de pasta', () => {
    const { banco, pasta, lugar, fonte, corte } = cenario(false);
    const f = fonte('live').id;
    const fora = fs.mkdtempSync(path.join(tmp, 'alheia-'));
    fs.writeFileSync(path.join(fora, 'corte.mp4'), 'x');
    const a = corte(f, 'importado', { status: 'postado', publicado: VELHO });
    banco.rodar('update cortes set pasta = :p where id = :id', { id: a.id, p: fora });
    const b = corte(f, 'por atalho', { status: 'postado', publicado: VELHO });
    const atalho = path.join(pasta, 'cortes', 'atalho');
    fs.symlinkSync(fora, atalho, 'junction');
    banco.rodar('update cortes set pasta = :p where id = :id', { id: b.id, p: atalho });
    expect(listarLimpeza(banco, lugar).cortes).toEqual([]);
    banco.fechar();
  });
});

describe('apagar', () => {
  it('sai o vídeo e fica o registro', async () => {
    const { banco, pasta, lugar, fonte, corte } = cenario();
    const f = fonte('live');
    const k = corte(f.id, 'velho', { status: 'postado', publicado: VELHO });
    const antes = resumoDeHoje(banco, AGORA).contagens;
    const r = await limpar(banco, lugar, null, controle);
    expect(r).toMatchObject({ bytes: 1500, falhas: [] });
    expect([fs.existsSync(k.video), fs.existsSync(f.arquivo)]).toEqual([false, false]);
    const c = abrirCorte(banco, k.id, tmp);
    expect(fs.existsSync(path.join(c.pasta, 'previa.jpg'))).toBe(true);
    expect(c).toMatchObject({ titulo: 'velho', video: null, videoApagadoEm: '2026-12-28 12:00', situacao: 'no-ar' });
    expect(listarFontes(banco)[0]).toMatchObject({ existe: false, apagadaEm: '2026-12-28 12:00' });
    // continua publicado; não volta para "em edição"
    expect(resumoDeHoje(banco, AGORA).contagens).toEqual(antes);
    expect(abrirLimpeza(banco).ultima).toMatchObject({ automatica: true, bytes: 1500, itens: ['velho', 'live'] });
    expect(listarLimpeza(banco, lugar).bytes).toBe(0);
    // renderizado de novo, o vídeo volta a valer
    fs.writeFileSync(k.video, 'v');
    registrarRender(banco, k.id, 'chave', { pasta, arquivo: k.video, previa: '', layout: 'split', duracao: 8, legenda: '', srtTexto: null, enfase: [], mapa: null } as never);
    expect(abrirCorte(banco, k.id, tmp)).toMatchObject({ videoApagadoEm: null });
    banco.fechar();
  });

  it('só o que a pessoa viu, e as regras valem de novo na hora', async () => {
    const { banco, lugar, fonte, corte } = cenario();
    const f = fonte('live').id;
    const a = corte(f, 'a', { status: 'postado', publicado: VELHO });
    const b = corte(f, 'b', { status: 'postado', publicado: VELHO });
    const c = corte(f, 'c', { status: 'postado', publicado: VELHO });
    manterCorte(banco, b.id, true);
    const r = await limpar(banco, lugar, { cortes: [a.id, b.id], fontes: [f] }, controle);
    expect(r.itens).toEqual(['a']);
    expect([a, b, c].map((k) => fs.existsSync(k.video))).toEqual([false, true, true]);
    banco.fechar();
  });

  it('cancelada, para antes de apagar', async () => {
    const { banco, lugar, fonte, corte } = cenario();
    const k = corte(fonte('live').id, 'a', { status: 'postado', publicado: VELHO });
    const r = await limpar(banco, lugar, null, { ...controle, sinal: AbortSignal.abort() });
    expect([r.bytes, fs.existsSync(k.video), abrirLimpeza(banco).ultima]).toEqual([0, true, null]);
    banco.fechar();
  });
});

describe('automático', () => {
  it('vem desligado e só liga depois de ver a lista com os mesmos ajustes', () => {
    const banco = new Banco(':memory:');
    const lugar = { pastaTrabalho: tmp, agora: AGORA };
    expect(abrirLimpeza(banco)).toMatchObject({ ajustes: { automatica: false, dias: 30, fontes: false }, conferida: false, ultima: null });
    const ligar = (dias: number) => gravarAjustesDaLimpeza(banco, { automatica: true, dias, fontes: false });
    expect(() => ligar(30)).toThrow('Veja primeiro');
    conferirLimpeza(banco, lugar);
    expect(ligar(30).ajustes.automatica).toBe(true);
    expect(() => ligar(7)).toThrow('Veja primeiro');
  });
});
