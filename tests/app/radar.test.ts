// Fase 5: o Radar (busca, raio-X, pautas, fontes) e a dublagem do corte (registro e publicação do dublado).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { lerConfigMotor, gravarConfigMotor } from '../../app/main/banco/ajustes';
import { Banco } from '../../app/main/banco/banco';
import { gravarCriador } from '../../app/main/banco/criadores';
import { abrirCorte, avisosDaDublagem, chaveDaEdicao, criarCorte, gravarCorte, registrarDublagem, registrarRender, roteiroDaDublagem } from '../../app/main/banco/editor';
import { pedidoDePublicacao } from '../../app/main/banco/fila';
import { gravarFonte } from '../../app/main/banco/fontes';
import {
  abrirRadar,
  chaveDoVideo,
  fontesDoRadar,
  gravarFontesDoRadar,
  guardarBusca,
  guardarLeitura,
  guardarPautas,
  guardarRaioX,
  hashtagsDoRadar,
  listarPautas,
  marcarPauta,
  type BuscaDoMotor,
} from '../../app/main/banco/radar';
import type { ClienteIa } from '../../app/main/ia/pedir';
import { lerViral, sugerirPautas, validarPautas } from '../../app/main/ia/radar';
import { esquemaCriador, esquemaFontesDoRadar, esquemaLinkExterno, esquemaPerfis } from '../../shared/esquemas';
import { idDoEndereco } from '../../shared/radar';
import { videoDoRadar } from '../../engine/tarefas/radar.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-radar-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const video = (id: string, canal: string, score: number): BuscaDoMotor['videos'][number] => ({
  plataforma: 'tiktok',
  id,
  url: `https://www.tiktok.com/@${canal}/video/${id}`,
  titulo: `viral ${id} #gta6`,
  canal,
  views: 100_000,
  curtidas: 9000,
  comentarios: 300,
  duracao: 31,
  publicadoEm: '2026-12-02T12:00:00.000Z',
  vph: 4000,
  outlier: 5.2,
  eng: 0.093,
  score,
  vertical: true,
  som: null,
});

function clienteFalso(parsed: unknown) {
  const pedidos: Record<string, unknown>[] = [];
  const cliente: ClienteIa = {
    messages: {
      parse: async (params) => {
        pedidos.push(params as Record<string, unknown>);
        return { parsed_output: parsed, stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 100 } } as never;
      },
    },
  };
  return { cliente, pedidos };
}

describe('radar', () => {
  it('o motor entrega cada vídeo num formato só', () => {
    expect(
      videoDoRadar({ platform: 'tiktok', id: 7, url: 'u', title: '  ele  roubou  ', channel: 'c', views: 10, vph: 2.6, outlier: 3.14159, eng: 0.123456, score: 80, vertical: true, timestamp: 1796169600, track: 'som original - c' }),
    ).toMatchObject({ plataforma: 'tiktok', id: '7', titulo: 'ele roubou', vph: 3, outlier: 3.1, eng: 0.1235, som: null, publicadoEm: new Date(1796169600 * 1000).toISOString() });
    expect(idDoEndereco('https://x')).toBe(idDoEndereco('https://x'));
    expect(idDoEndereco('https://x')).not.toBe(idDoEndereco('https://y'));
    expect(idDoEndereco('https://x')).toBeGreaterThan(0);
  });

  it('mostra no máximo 4 vídeos por canal e marca os que já têm raio-X', () => {
    const banco = new Banco(':memory:');
    expect(abrirRadar(banco).busca).toBeNull();
    const videos = [...Array.from({ length: 6 }, (_, i) => video(`a${i}`, 'perfila', 90 - i)), video('b1', 'perfilb', 50)];
    guardarBusca(banco, { dias: 7, videos, hashtags: [{ tag: '#gta6', n: 12 }, { tag: '#gtavi', n: 5 }], sons: [] });
    guardarRaioX(banco, { chave: chaveDoVideo(videos[6] ?? video('x', 'x', 0)), meta: { titulo: 'viral b1' }, gancho: null, visaoGeral: null, transcricao: '', comentarios: '' }, videos[6]?.url ?? '');
    const r = abrirRadar(banco);
    expect(r.busca?.total).toBe(7);
    expect(r.busca?.videos.map((v) => v.id)).toEqual(['a0', 'a1', 'a2', 'a3', 'b1']);
    expect(r.busca?.videos.find((v) => v.id === 'b1')?.temRaioX).toBe(true);
    expect(hashtagsDoRadar(banco)).toEqual(['#gta6', '#gtavi']);
  });

  it('raio-X: imagens pelo protocolo do app; tirar de novo apaga a leitura antiga', () => {
    const banco = new Banco(':memory:');
    const r = { chave: 'tiktok_123', meta: { plataforma: 'tiktok', titulo: 'ele caiu', canal: 'perfil', views: 5000, views_por_hora: 200, engajamento: 0.1 }, gancho: 'gancho.jpg', visaoGeral: null, transcricao: 'mano', comentarios: '[10 likes] kkkk' };
    guardarRaioX(banco, r, 'https://www.tiktok.com/@perfil/video/123');
    expect(() => guardarRaioX(banco, { ...r, chave: '../fora' }, 'u')).toThrow(/inválida/);
    const leitura = { gancho: 'queda no 1º segundo', formato: 'reação', estrutura: 'clímax aos 5 s', edicao: 'webcam em cima', porque: 'humor', serveDeReferencia: true, observacao: 'dá para fazer com o Cellbit' };
    guardarLeitura(banco, 'tiktok_123', leitura);
    const [x] = abrirRadar(banco).raiosX;
    expect(x).toMatchObject({ chave: 'tiktok_123', plataforma: 'tiktok', titulo: 'ele caiu', vph: 200, visaoGeral: null, leitura });
    expect(x?.gancho).toMatch(/^gume-media:\/\/raiox\/tiktok_123\/gancho\.jpg\?v=\d+$/);
    guardarRaioX(banco, r, 'https://www.tiktok.com/@perfil/video/123');
    expect(abrirRadar(banco).raiosX[0]?.leitura).toBeNull();
  });

  it('pautas: as novas primeiro; usada e descartada vão para o fim', () => {
    const banco = new Banco(':memory:');
    const base = { formato: 'reação', layout: 'split' as const, fonte: 'live do Cellbit', duracao: 30, referencia: null, porque: 'x' };
    guardarPautas(banco, [
      { ...base, gancho: 'PRIMEIRA' },
      { ...base, gancho: 'SEGUNDA' },
    ]);
    const [segunda, primeira] = listarPautas(banco);
    expect([segunda?.gancho, primeira?.gancho, primeira?.situacao]).toEqual(['SEGUNDA', 'PRIMEIRA', 'nova']);
    marcarPauta(banco, segunda?.id ?? 0, 'usada');
    expect(listarPautas(banco).map((p) => [p.gancho, p.situacao])).toEqual([
      ['PRIMEIRA', 'nova'],
      ['SEGUNDA', 'usada'],
    ]);
  });

  it('as fontes da busca ficam nos ajustes do motor, sem mexer no resto', () => {
    const banco = new Banco(':memory:');
    gravarConfigMotor(banco, { publicar: { porta: 9333 }, radar: { per_query: 25, tiktok_users: ['@velho'] } });
    expect(fontesDoRadar(lerConfigMotor(banco))).toEqual({ dias: 7, consultas: [], hashtags: [], canais: [], perfis: ['velho'], filtro: '' });
    gravarFontesDoRadar(banco, { dias: 3, consultas: ['gta 6 gameplay'], hashtags: ['#gta6'], canais: ['@canal'], perfis: ['@novo'], filtro: 'gta ?6' });
    expect(lerConfigMotor(banco)).toEqual({
      publicar: { porta: 9333 },
      radar: { per_query: 25, days: 3, youtube_queries: ['gta 6 gameplay'], youtube_hashtags: ['gta6'], youtube_channels: ['@canal'], tiktok_users: ['novo'], filter_regex: 'gta ?6' },
    });
  });

  it('os pedidos da interface são conferidos', () => {
    expect(esquemaLinkExterno.safeParse({ url: 'https://www.tiktok.com/@a/video/1' }).success).toBe(true);
    expect(esquemaLinkExterno.safeParse({ url: 'https://youtu.be/abc' }).success).toBe(true);
    expect(esquemaLinkExterno.safeParse({ url: 'http://www.youtube.com/watch?v=1' }).success).toBe(false);
    expect(esquemaLinkExterno.safeParse({ url: 'https://tiktok.com.golpe.io/x' }).success).toBe(false);
    expect(esquemaLinkExterno.safeParse({ url: 'file:///C:/Windows' }).success).toBe(false);
    expect(esquemaPerfis.safeParse({ perfis: ['@fulano', 'ciclano.gta'] }).success).toBe(true);
    expect(esquemaPerfis.safeParse({ perfis: ['https://tiktok.com/@x'] }).success).toBe(false);
    expect(esquemaFontesDoRadar.safeParse({ dias: 0, consultas: [], hashtags: [], canais: [], perfis: [], filtro: '' }).success).toBe(false);
  });
});

describe('IA no radar', () => {
  it('a leitura do viral leva as imagens, a transcrição e os comentários', async () => {
    const { cliente, pedidos } = clienteFalso({ gancho: 'g', formato: 'f', estrutura: 'e', edicao: 'd', porque: 'p', serveDeReferencia: true, observacao: 'o' });
    const r = await lerViral(cliente, 'claude-opus-5-5', 'cortes de GTA 6', {
      titulo: 'ele caiu',
      canal: 'perfil',
      plataforma: 'tiktok',
      metricas: '5.000 views',
      transcricao: 'mano olha',
      comentarios: '[10 likes] kkkk',
      gancho: 'AAAA',
      visaoGeral: null,
    });
    expect(r.tipo).toBe('ok');
    const conteudo = (pedidos[0]?.messages as { content: { type: string }[] }[])[0]?.content ?? [];
    expect(conteudo.filter((b) => b.type === 'image')).toHaveLength(1);
    expect(JSON.stringify(conteudo)).toContain('mano olha');
    expect(JSON.stringify(conteudo)).toContain('kkkk');
    expect(String(pedidos[0]?.system)).toContain('pode até virar fonte de um corte nosso');
  });

  it('as pautas só usam fontes permitidas e a referência precisa ser um viral estudado', async () => {
    const { cliente, pedidos } = clienteFalso({ pautas: [] });
    await sugerirPautas(cliente, 'claude-opus-5-5', {
      conta: 'cortes de GTA 6',
      aprendizado: 'Cortes de 20 a 40 s rendem mais.',
      fontesPermitidas: ['Gameplay própria', 'Cellbit (fala em pt-BR, crédito @cellbitlives)'],
      hashtags: ['#gta6'],
      referencias: [{ url: 'https://www.tiktok.com/@a/video/1', titulo: 'v', canal: 'a', numeros: '1 view', leitura: '' }],
    });
    const texto = JSON.stringify(pedidos[0]?.messages);
    expect(texto).toContain('Cellbit (fala em pt-BR');
    expect(texto).toContain('Cortes de 20 a 40 s rendem mais.');
    expect(String(pedidos[0]?.system)).toContain('nunca o viral repostado igual');

    const conferidas = validarPautas(
      {
        pautas: [
          { gancho: '  ELE  SÓ QUERIA ', formato: 'crime pequeno', layout: 'split', fonte: 'live do Cellbit', duracao: 400, referencia: 'https://www.tiktok.com/@a/video/1', porque: 'x' },
          { gancho: 'OUTRA', formato: 'f', layout: 'blur', fonte: 'gameplay', duracao: 2, referencia: 'https://inventado.com/v', porque: 'y' },
          { gancho: '', formato: 'f', layout: 'auto', fonte: 'x', duracao: 30, referencia: '', porque: '' },
        ],
      },
      ['https://www.tiktok.com/@a/video/1'],
    );
    expect(conferidas.map((p) => [p.gancho, p.duracao, p.referencia])).toEqual([
      ['ELE SÓ QUERIA', 90, 'https://www.tiktok.com/@a/video/1'],
      ['OUTRA', 10, null],
    ]);
  });
});

describe('dublagem do corte', () => {
  it('o render guarda o roteiro; a dublagem fica para trás quando o corte é renderizado de novo; o dublado sai com rótulo de IA', () => {
    const banco = new Banco(':memory:');
    const speed = gravarCriador(
      banco,
      esquemaCriador.parse({ nome: 'Speed', status: 'liberado', credito: '@ishowspeed', idioma: 'en', apelidos: [], canais: [], permissao: 'Libera.', permissaoEm: null, comprovante: '', notas: '' }),
    );
    const arquivo = path.join(tmp, 'speed.mp4');
    fs.writeFileSync(arquivo, 'x');
    const fonte = gravarFonte(banco, { caminho: arquivo, titulo: 'live', duracao: 600, largura: 1920, altura: 1080, fps: 30, temAudio: true }, speed.id);
    const id = criarCorte(banco, path.join(tmp, 'cortes'), { fonteId: fonte.id, trechos: [{ inicio: 10, fim: 40 }], gancho: 'ELE CAIU' }, false);
    const corte = abrirCorte(banco, id, tmp);
    if (!corte.edicao) throw new Error('sem edição');
    gravarCorte(banco, { id, titulo: 'ELE CAIU', edicao: { ...corte.edicao, dublagem: true }, post: { legenda: 'Ele caiu 💀', hashtags: '#gta6', ia: false } });
    fs.mkdirSync(corte.pasta, { recursive: true });
    fs.writeFileSync(path.join(corte.pasta, 'corte.mp4'), 'x');
    const render = (srt: string) => ({ pasta: corte.pasta, arquivo: path.join(corte.pasta, 'corte.mp4'), previa: path.join(corte.pasta, 'previa.jpg'), layout: 'blur', duracao: 30, legenda: 'pt', blocos: 2, enfase: [], srtTexto: srt });

    const edicao = abrirCorte(banco, id, tmp).edicao;
    if (!edicao) throw new Error('sem edição');
    const k1 = chaveDaEdicao(edicao);
    registrarRender(banco, id, k1, render('1\n00:00:00,000 --> 00:00:02,000\nele caiu\n'));
    expect(roteiroDaDublagem(banco, id)).toEqual({ roteiro: '1\n00:00:00,000 --> 00:00:02,000\nele caiu\n', chave: k1 });
    // marcado para dublar, mas sem o dublado: não sai
    expect(() => pedidoDePublicacao(banco, id, tmp, null)).toThrow(/versão dublada não está pronta/);

    fs.mkdirSync(path.join(corte.pasta, 'dublado'), { recursive: true });
    fs.writeFileSync(path.join(corte.pasta, 'dublado', 'corte.mp4'), 'x');
    registrarDublagem(banco, id, k1, avisosDaDublagem([{ n: 1, texto: 'ele caiu', rate: 30, nota: 0.5 }]));
    const dublado = abrirCorte(banco, id, tmp);
    expect(dublado.dublagem).toMatchObject({ video: expect.stringMatching(/^gume-media:\/\/corte\/\d+\/dublado\.mp4\?v=\d+$/), avisos: ['Fala 1 pouco clara (50% entendido): "ele caiu"', 'Fala 1 corrida (+30%): encurte o texto da legenda nesse ponto.'] });
    const p = pedidoDePublicacao(banco, id, tmp, null);
    expect(p.video).toBe(path.join(corte.pasta, 'dublado', 'corte.mp4'));
    expect(p.post).toMatchObject({ ia: true, legenda: 'Ele caiu 💀\n\n🎮 @ishowspeed' });

    // mudou a edição: a dublagem fica para trás, e continua para trás depois do render novo
    const editada = { ...edicao, gancho: 'ELE CAIU FEIO' };
    gravarCorte(banco, { id, titulo: 'ELE CAIU FEIO', edicao: editada, post: { legenda: 'Ele caiu 💀', hashtags: '#gta6', ia: false } });
    expect(abrirCorte(banco, id, tmp).dublagem?.desatualizada).toBe(true);
    registrarRender(banco, id, chaveDaEdicao(editada), render('1\n00:00:00,000 --> 00:00:02,000\nele caiu feio\n'));
    expect(abrirCorte(banco, id, tmp).dublagem?.desatualizada).toBe(true);
    expect(() => pedidoDePublicacao(banco, id, tmp, null)).toThrow(/ficou para trás/);
  });
});
