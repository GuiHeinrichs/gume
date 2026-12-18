// Fase 8: os posts que já estão na conta do TikTok (tela Conta): retrato da leitura, ligação com o corte,
// o que o TikTok deixa mudar e o que acontece quando um post é excluído.
import { describe, expect, it } from 'vitest';
import { Banco } from '../../app/main/banco/banco';
import { abrirPostsDaConta, aplicarFixado, aplicarMudanca, conferirMudanca, gravarPostsDaConta, postDaConta, removerPostDaConta, type PostLido } from '../../app/main/banco/conta';
import { listarCortes } from '../../app/main/banco/editor';
import { gravarLeituras } from '../../app/main/banco/importar';
import { esquemaFixarPost, esquemaMudancaNoPost } from '../../shared/esquemas';

/** Quarta-feira, 2 de dezembro de 2026, 10:00 no relógio local. */
const AGORA = new Date(2026, 11, 2, 10, 0);
const seg = (d: Date): number => Math.floor(d.getTime() / 1000);
const diasAtras = (n: number): number => seg(new Date(AGORA.getTime() - n * 86_400_000));

const lido = (id: string, extra: Partial<PostLido> = {}): PostLido => ({
  id,
  descricao: `Post ${id.slice(-3)} 🎮 @cellbitlives #gta6`,
  publicadoEm: diasAtras(1),
  duracao: 31,
  views: 1000,
  curtidas: 80,
  comentarios: 3,
  compartilhamentos: 1,
  salvos: 2,
  quemVe: 'todos',
  fixado: false,
  agendadoPara: null,
  emAnalise: false,
  capa: 'https://p16-sign.tiktokcdn.com/capa.jpeg',
  permite: { editar: true, excluir: true, privacidade: true, fixar: true },
  ...extra,
});

/** Um corte com post já no ar, ligado ao vídeo do TikTok. */
function cenario() {
  const banco = new Banco(':memory:');
  const agora = new Date().toISOString();
  const { id: corteId } = banco.rodar(
    "insert into cortes (nome, pasta, titulo, data, criado_em, atualizado_em, tem_video) values ('ele-caiu', 'D:/cortes/ele-caiu', 'ELE CAIU', '2026-12-01', :agora, :agora, 1)",
    { agora },
  );
  banco.rodar("insert into posts (corte_id, legenda, status, tiktok_id, publicado_em) values (:corte, 'Post 001', 'postado', '7714823722762308001', '2026-12-01 18:00')", { corte: corteId });
  return { banco, corteId };
}

describe('posts da conta', () => {
  it('cada leitura troca o retrato; agendados em cima e o corte de origem ligado', () => {
    const { banco, corteId } = cenario();
    gravarPostsDaConta(banco, [lido('7714823722762309999'), lido('7714823722762308002')], '2026-12-01 09:00');
    gravarPostsDaConta(
      banco,
      [
        lido('7714823722762308001', { publicadoEm: diasAtras(1) }),
        lido('7714823722762308002', { publicadoEm: diasAtras(9), fixado: true }),
        lido('7715471424533670003', { publicadoEm: seg(new Date(2026, 11, 3, 18, 0)), agendadoPara: seg(new Date(2026, 11, 3, 18, 0)), permite: { editar: false, excluir: true, privacidade: false, fixar: false } }),
      ],
      '2026-12-02 10:00',
    );
    const d = abrirPostsDaConta(banco, AGORA);
    expect(d.lidaEm).toBe('2026-12-02 10:00');
    expect(d.posts.map((p) => p.id)).toEqual(['7715471424533670003', '7714823722762308001', '7714823722762308002']);
    const [agendado, recente, antigo] = d.posts;
    expect(agendado).toMatchObject({ agendadoPara: '2026-12-03 18:00', publicadoEm: null, legendaEditavel: false });
    expect(recente).toMatchObject({ corte: { id: corteId, titulo: 'ELE CAIU' }, legendaEditavel: true, url: 'https://www.tiktok.com/@/video/7714823722762308001', capa: 'https://p16-sign.tiktokcdn.com/capa.jpeg' });
    expect(antigo).toMatchObject({ corte: null, fixado: true, legendaEditavel: false });
  });

  it('confere a mudança antes de abrir o Chrome', () => {
    const { banco } = cenario();
    gravarPostsDaConta(banco, [
      lido('7714823722762308001'),
      lido('7714823722762308002', { publicadoEm: diasAtras(9) }),
      lido('7715471424533670003', { agendadoPara: seg(new Date(2026, 11, 3, 18, 0)), permite: { editar: false, excluir: true, privacidade: false, fixar: false } }),
    ]);
    const post = (id: string) => postDaConta(banco, id, AGORA);
    expect(() => conferirMudanca(post('7714823722762308001'), { legenda: 'nova', quemVe: 'somente-eu', comentarios: false })).not.toThrow();
    expect(() => conferirMudanca(post('7714823722762308002'), { legenda: 'nova' })).toThrow(/7 primeiros dias/);
    expect(() => conferirMudanca(post('7714823722762308002'), { quemVe: 'somente-eu', reutilizacao: false })).not.toThrow();
    expect(() => conferirMudanca(post('7715471424533670003'), { quemVe: 'todos' })).toThrow(/agendado/);
    expect(() => conferirMudanca(post('7715471424533670003'), { comentarios: true })).toThrow(/exclua e agende de novo/);
    expect(() => postDaConta(banco, '7000000000000000000')).toThrow(/Atualize a lista/);

    aplicarMudanca(banco, { id: '7714823722762308001', legenda: 'Legenda nova', quemVe: 'somente-eu' });
    aplicarFixado(banco, '7714823722762308001', true);
    expect(post('7714823722762308001')).toMatchObject({ legenda: 'Legenda nova', quemVe: 'somente-eu', fixado: true });
  });

  it('excluir tira da lista e devolve o corte para publicar de novo, sem os números do post que sumiu', () => {
    const { banco, corteId } = cenario();
    gravarPostsDaConta(banco, [lido('7714823722762308001'), lido('7714823722762308002')]);
    banco.transacao(() => gravarLeituras(banco, [{ coletadoEm: '2026-12-02 09:00', itens: [lido('7714823722762308001')] }]));
    expect(listarCortes(banco).find((k) => k.id === corteId)?.situacao).toBe('no-ar');

    expect(removerPostDaConta(banco, '7714823722762308001')).toEqual({ corteId });
    expect(abrirPostsDaConta(banco).posts.map((p) => p.id)).toEqual(['7714823722762308002']);
    expect(banco.uma('select tiktok_id, status, publicado_em from posts where corte_id = :id', { id: corteId })).toEqual({ tiktok_id: null, status: 'rascunho', publicado_em: null });
    expect(banco.todas('select * from metricas')).toEqual([]);
    expect(listarCortes(banco).find((k) => k.id === corteId)?.situacao).toBe('rascunho');
    // post que não saiu do Gume: só some da lista
    expect(removerPostDaConta(banco, '7714823722762308002')).toEqual({ corteId: null });
  });

  it('esquemas: identificador do TikTok, legenda e pelo menos uma mudança', () => {
    expect(esquemaMudancaNoPost.safeParse({ id: '7714823722762308001', quemVe: 'amigos' }).success).toBe(true);
    expect(esquemaMudancaNoPost.safeParse({ id: '7714823722762308001' }).success).toBe(false);
    expect(esquemaMudancaNoPost.safeParse({ id: '123', quemVe: 'todos' }).success).toBe(false);
    expect(esquemaMudancaNoPost.safeParse({ id: '7714823722762308001', legenda: '   ' }).success).toBe(false);
    expect(esquemaMudancaNoPost.safeParse({ id: '7714823722762308001', legenda: 'x'.repeat(4001) }).success).toBe(false);
    expect(esquemaMudancaNoPost.safeParse({ id: '7714823722762308001', quemVe: 'seguidores' }).success).toBe(false);
    expect(esquemaFixarPost.safeParse({ id: '7714823722762308001', fixar: true }).success).toBe(true);
  });
});
