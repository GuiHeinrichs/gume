import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ErroMotor } from '../../engine/nucleo/contexto.mjs';
import {
  fmtData, interpretarPost, lerAgenda, lerPost, listarFila, montarTexto, parseCsvLinha, registrar, validar,
} from '../../engine/publicar/post.mjs';
import { revisarJson3 } from '../../engine/corte/revisar-legenda.mjs';

const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-post-'));
const saida = path.join(raiz, 'output');
const dados = path.join(raiz, 'data');
afterAll(() => fs.rmSync(raiz, { recursive: true, force: true }));

// post.md no formato que o cortador gera e a skill preenche.
function postMd({ nome, legenda = 'Olha o que ele fez 💀\n\n🎮 @cellbitlives', hashtags = '#gta6 #gtavi', agendar = '', status = '', direitos = true, fonte } = {}) {
  return (
    `# TÍTULO DO CORTE\n\n` +
    `- Arquivo: ${path.join('output', nome, 'corte.mp4')}\n` +
    `- Fonte: ${fonte ?? 'LIVE — Lives do Cellbit (https://www.youtube.com/watch?v=abc) [1:00–1:30]'}\n` +
    `- Duração: 30s · layout split · com legenda\n\n` +
    `## Legenda do post (TikTok)\n\n${legenda}\n\n## Hashtags\n\n${hashtags}\n\n` +
    `## Publicação\n\n${status ? `- Status: ${status}\n` : ''}- Agendar: ${agendar}\n- Conteúdo gerado por IA: não\n\n` +
    `## Checklist antes de postar\n\n- [${direitos ? 'x' : ' '}] Tenho direito de usar essa fonte (gameplay própria ou criador que libera cortes, com crédito)\n`
  );
}

function criarCorte(nome, opcoes = {}, { comVideo = true } = {}) {
  const pasta = path.join(saida, nome);
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(path.join(pasta, 'post.md'), postMd({ nome, ...opcoes }));
  if (comVideo) fs.writeFileSync(path.join(pasta, 'corte.mp4'), 'x');
  return pasta;
}

beforeEach(() => {
  fs.rmSync(saida, { recursive: true, force: true });
  fs.rmSync(dados, { recursive: true, force: true });
  fs.mkdirSync(saida, { recursive: true });
  fs.mkdirSync(dados, { recursive: true });
});

describe('leitura do post.md', () => {
  it('lê título, legenda, hashtags, agenda, status, rótulo de IA e o vídeo do campo Arquivo', () => {
    const pasta = criarCorte('2026-11-26_a', { agendar: '2026-11-27 00:30', status: 'agendado para 2026-11-27 00:30 (enviado em 2026-11-27 00:06)' });
    const p = lerPost(path.join('output', '2026-11-26_a'), { raiz });
    expect(p).toMatchObject({
      pasta,
      titulo: 'TÍTULO DO CORTE',
      legenda: 'Olha o que ele fez 💀\n\n🎮 @cellbitlives',
      hashtags: '#gta6 #gtavi',
      agendar: '2026-11-27 00:30',
      status: 'agendado para 2026-11-27 00:30 (enviado em 2026-11-27 00:06)',
      ia: false,
      direitos: true,
      video: path.join(pasta, 'corte.mp4'),
    });
    expect(p.fonte).toContain('https://www.youtube.com/watch?v=abc');
  });

  it('trata o modelo ainda não preenchido como vazio', () => {
    const p = interpretarPost(postMd({ nome: 'x', legenda: '_(a preencher)_', hashtags: '_(a preencher)_', direitos: false }), { pasta: 'p', raiz });
    expect(p).toMatchObject({ legenda: '', hashtags: '', agendar: '', status: '', direitos: false });
  });

  it('aceita outro vídeo no lugar do corte.mp4 (versão dublada)', () => {
    criarCorte('2026-11-26_b');
    const p = lerPost(path.join('output', '2026-11-26_b'), { raiz, video: path.join('output', '2026-11-26_b', 'dublado', 'corte.mp4') });
    expect(p.video).toBe(path.join(saida, '2026-11-26_b', 'dublado', 'corte.mp4'));
  });

  it('reconhece "Conteúdo gerado por IA: sim"', () => {
    const md = postMd({ nome: 'x' }).replace('gerado por IA: não', 'gerado por IA: sim');
    expect(interpretarPost(md, { pasta: 'p', raiz }).ia).toBe(true);
  });

  it('avisa quando a pasta não tem post.md', () => {
    fs.mkdirSync(path.join(saida, 'vazia'));
    expect(() => lerPost(path.join('output', 'vazia'), { raiz })).toThrow(/Não achei post\.md/);
  });
});

describe('validação antes de publicar', () => {
  it('passa um post completo de criador liberado', () => {
    criarCorte('ok');
    expect(validar(lerPost(path.join('output', 'ok'), { raiz }), { raiz })).toEqual([]);
  });

  it('aponta vídeo ausente e legenda vazia (o item de direito não segura mais)', () => {
    criarCorte('ruim', { legenda: '_(a preencher)_', direitos: false, fonte: 'gravacao.mp4 [0:10–0:40]' }, { comVideo: false });
    const erros = validar(lerPost(path.join('output', 'ruim'), { raiz }), { raiz });
    expect(erros).toHaveLength(2);
    expect(erros[0]).toMatch(/vídeo não encontrado/);
    expect(erros[1]).toMatch(/legenda do post está vazia/);
  });

  it('exige crédito @criador quando a fonte é de terceiro, salvo gameplay própria', () => {
    criarCorte('sem-credito', { legenda: 'Sem menção nenhuma' });
    const p = lerPost(path.join('output', 'sem-credito'), { raiz });
    expect(validar(p, { raiz })).toEqual([expect.stringMatching(/sem crédito/)]);
    expect(validar(p, { raiz, semCredito: true })).toEqual([]);
  });

  it('não exige crédito quando a fonte é um arquivo local', () => {
    criarCorte('local', { legenda: 'Minha gameplay', fonte: 'gravacao.mp4 [0:10–0:40]' });
    expect(validar(lerPost(path.join('output', 'local'), { raiz }), { raiz })).toEqual([]);
  });

  it('barra legenda + hashtags acima de 4000 caracteres', () => {
    criarCorte('longo', { legenda: '@a ' + 'x'.repeat(4000) });
    expect(validar(lerPost(path.join('output', 'longo'), { raiz }), { raiz })).toEqual([expect.stringMatching(/máximo 4000/)]);
  });

  it('monta o texto do post com uma linha em branco entre legenda e hashtags', () => {
    expect(montarTexto({ legenda: 'a\r\nb', hashtags: '#c' })).toBe('a\nb\n\n#c');
    expect(montarTexto({ legenda: 'a', hashtags: '' })).toBe('a');
  });
});

describe('agendamento', () => {
  it('lê data ISO e brasileira, arredondando os minutos para cima de 5 em 5', () => {
    expect(fmtData(lerAgenda('2026-11-27 18:30'))).toBe('2026-11-27 18:30');
    expect(fmtData(lerAgenda('2026-11-27 18:32'))).toBe('2026-11-27 18:35');
    expect(fmtData(lerAgenda('27/11/2026 18:58'))).toBe('2026-11-27 19:00');
    expect(fmtData(lerAgenda('2026-11-27T9:05'))).toBe('2026-11-27 09:05');
  });

  it('recusa texto que não é data', () => {
    expect(() => lerAgenda('amanhã cedo')).toThrow(ErroMotor);
  });
});

describe('fila', () => {
  const agora = new Date(2026, 10, 27, 12, 0).getTime(); // 27/11/2026 12:00, hora local

  it('lista só os cortes com horário e ainda não enviados, em ordem de horário', () => {
    criarCorte('c-tarde', { agendar: '2026-11-27 21:00' });
    criarCorte('a-cedo', { agendar: '2026-11-27 18:00' });
    criarCorte('ja-agendado', { agendar: '2026-11-27 19:00', status: 'agendado para 2026-11-27 19:00 (enviado em 2026-11-27 10:00)' });
    criarCorte('ja-postado', { agendar: '2026-11-26 19:00', status: 'postado em 2026-11-26 19:00' });
    criarCorte('sem-horario');
    const fila = listarFila({ saida, raiz, agora });
    expect(fila.map((i) => path.basename(i.pasta))).toEqual(['a-cedo', 'c-tarde']);
    expect(fila.every((i) => i.erros.length === 0)).toBe(true);
    expect(fmtData(fila[0].dt)).toBe('2026-11-27 18:00');
  });

  it('marca horário no passado, perto demais ou além de 10 dias', () => {
    criarCorte('passado', { agendar: '2026-11-27 11:00' });
    criarCorte('perto', { agendar: '2026-11-27 12:10' });
    criarCorte('longe', { agendar: '2026-12-10 12:00' });
    criarCorte('invalido', { agendar: 'sexta à noite' });
    const erros = Object.fromEntries(listarFila({ saida, raiz, agora, agendarMinMinutos: 20 }).map((i) => [path.basename(i.pasta), i.erros]));
    expect(erros.passado).toEqual([expect.stringMatching(/no passado/)]);
    expect(erros.perto).toEqual([expect.stringMatching(/perto demais/)]);
    expect(erros.longe).toEqual([expect.stringMatching(/10 dias/)]);
    expect(erros.invalido).toEqual([expect.stringMatching(/inválida/)]);
  });
});

describe('registro do status', () => {
  it('grava o status no post.md e a forma curta na linha do corte em cortes.csv', () => {
    criarCorte('reg', { agendar: '2026-11-27 18:00' });
    const arquivo = path.join('output', 'reg', 'corte.mp4');
    const csv = path.join(dados, 'cortes.csv');
    fs.writeFileSync(csv, [
      'data,nome,fonte,inicio,fim,duracao,layout,arquivo,status,tiktok_url',
      `"2026-11-27","outro","f","0:00","0:30","30","split","${path.join('output', 'outro', 'corte.mp4')}","pronto",""`,
      `"2026-11-27","reg","com, vírgula","0:00","0:30","30","split","${arquivo}","pronto",""`,
    ].join('\n'));
    const p = lerPost(path.join('output', 'reg'), { raiz });
    registrar(p, 'agendado para 2026-11-27 18:00 (enviado em 2026-11-27 12:00)', { raiz, dados });

    const md = fs.readFileSync(p.postFile, 'utf8');
    expect(md).toContain('## Publicação\n\n- Status: agendado para 2026-11-27 18:00 (enviado em 2026-11-27 12:00)\n- Agendar: 2026-11-27 18:00');
    const linhas = fs.readFileSync(csv, 'utf8').split('\n').map(parseCsvLinha);
    expect(linhas[1][8]).toBe('pronto'); // outro corte não muda
    expect(linhas[2][8]).toBe('agendado para 2026-11-27 18:00');
    expect(linhas[2][2]).toBe('com, vírgula');
  });

  it('substitui um status anterior em vez de duplicar', () => {
    criarCorte('reg2', { agendar: '2026-11-27 18:00', status: 'preenchido' });
    const p = lerPost(path.join('output', 'reg2'), { raiz });
    registrar(p, 'postado em 2026-11-27 18:01', { raiz, dados });
    const md = fs.readFileSync(p.postFile, 'utf8');
    expect(md.match(/^- Status:/gm)).toHaveLength(1);
    expect(md).toContain('- Status: postado em 2026-11-27 18:01');
  });

  it('parseCsvLinha entende aspas duplicadas e vírgula dentro do campo', () => {
    expect(parseCsvLinha('"a","b ""c""","d,e",')).toEqual(['a', 'b "c"', 'd,e', '']);
  });
});

describe('revisão de legenda', () => {
  const json3 = () => ({
    events: [
      { tStartMs: 1000, segs: [{ utf8: 'o', tOffsetMs: 0 }, { utf8: ' vaco', tOffsetMs: 500 }, { utf8: ' chegou', tOffsetMs: 900 }] },
      { tStartMs: 3000, segs: [{ utf8: 'lixo da transcrição.', tOffsetMs: 0 }] },
      { tStartMs: 5000, segs: [{ utf8: 'fica igual', tOffsetMs: 0 }] },
    ],
  });

  it('troca texto redistribuindo as palavras no mesmo intervalo e leva os tempos para o vídeo original', () => {
    const { json3: out, alteracoes } = revisarJson3(json3(), { trocas: [['VACO', 'vácuo']], inicioS: 60 });
    expect(alteracoes).toEqual([{ de: 'o vaco chegou', para: 'o vácuo chegou' }]);
    expect(out.events[0]).toEqual({
      tStartMs: 61000,
      segs: [{ utf8: ' o', tOffsetMs: 0 }, { utf8: ' vácuo', tOffsetMs: 450 }, { utf8: ' chegou', tOffsetMs: 900 }],
    });
    expect(out.events[2].tStartMs).toBe(65000);
  });

  it('remove a fala inteira quando o texto some', () => {
    const { json3: out, alteracoes } = revisarJson3(json3(), { remover: ['lixo da transcrição'] });
    expect(out.events).toHaveLength(2);
    expect(alteracoes).toEqual([{ de: 'lixo da transcrição.', para: '' }]);
  });
});

describe('itens lidos do TikTok Studio', async () => {
  const { normalizarItens } = await import('../../engine/desempenho/itens.mjs');
  it('um formato só, com números de verdade e a duração em segundos', () => {
    expect(
      normalizarItens([
        { item_id: '7714162375846579464', desc: 'Lucia 🚲', play_count: '1473', like_count: '142', comment_count: '0', share_count: '2', favorite_count: '3', post_time: '1796169600', create_time: '1796093399', duration: 37313 },
        { aweme_id: '123', desc: 'outro', stats: { play_count: 10, digg_count: 1 } },
        { sem: 'id' },
      ]),
    ).toEqual([
      { id: '7714162375846579464', descricao: 'Lucia 🚲', publicadoEm: 1796169600, duracao: 37.3, views: 1473, curtidas: 142, comentarios: 0, compartilhamentos: 2, salvos: 3 },
      { id: '123', descricao: 'outro', publicadoEm: null, duracao: null, views: 10, curtidas: 1, comentarios: null, compartilhamentos: null, salvos: null },
    ]);
    expect(normalizarItens(null)).toEqual([]);
  });

  it('o retrato do post: quem vê, agendado, fixado e o que o TikTok deixa fazer', async () => {
    const { normalizarPosts } = await import('../../engine/desempenho/itens.mjs');
    const perm = (t) => ({ can_edit: { show_type: t }, can_delete: { show_type: 2 }, can_change_privacy: { show_type: t }, can_pin: { show_type: t } });
    const [publicado, agendado, escondido] = normalizarPosts(
      [
        { item_id: '7714823722762308884', desc: 'no ar', play_count: '149', status: 102, visibility: 1, is_pinned: true, schedule_time: '1796247381', permissions: perm(2), cover_url: ['https://x/a.webp', 'https://x/a.jpeg'] },
        { item_id: '7715471424533679381', desc: 'agendado', play_count: '0', status: 140, visibility: 1, schedule_time: '1796482800', permissions: perm(3) },
        { item_id: '7715537048530242836', desc: 'só eu', play_count: '0', status: 141, visibility: 2, schedule_time: '1796413462', permissions: perm(2) },
        { item_id: '7715537048530242836', desc: 'só eu, de novo' },
      ],
      1796400000,
    );
    expect(publicado).toMatchObject({ quemVe: 'todos', fixado: true, agendadoPara: null, emAnalise: false, capa: 'https://x/a.jpeg', permite: { editar: true, excluir: true, privacidade: true, fixar: true } });
    expect(agendado).toMatchObject({ agendadoPara: 1796482800, permite: { editar: false, excluir: true, privacidade: false, fixar: false } });
    expect(escondido).toMatchObject({ quemVe: 'somente-eu', emAnalise: true, agendadoPara: null });
    expect(normalizarPosts(null)).toEqual([]);
  });
});
