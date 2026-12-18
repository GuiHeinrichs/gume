// Fase 7: o Assistente. O ciclo usa o tool runner de verdade do SDK, falando com um roteiro em vez da API;
// as ferramentas rodam contra um banco em memória.
import type Anthropic from '@anthropic-ai/sdk';
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { rodarCiclo, type OpcoesDoCiclo } from '../../app/main/assistente/ciclo';
import { ferramentasDoAssistente, type Servicos } from '../../app/main/assistente/ferramentas';
import { contextoDoPedido, instrucoesDoAssistente } from '../../app/main/assistente/instrucoes';
import { clienteDoRoteiro, type PedidoRoteirizado, type Roteiro } from '../../app/main/assistente/roteiro';
import { Banco } from '../../app/main/banco/banco';
import { abrirConversa, acrescentar, concluirAcao, criarConversa, historico, ligarTarefa, listarConversas, registrarAcao, somarUso } from '../../app/main/banco/conversas';
import { criadorPorId, gravarCriador, listarCriadores } from '../../app/main/banco/criadores';
import { picosDoMapaDeCalor } from '../../app/main/banco/momentos';
import { abrirRadar, gravarFontesDoRadar, guardarBusca, guardarLeitura, guardarPautas, guardarRaioX } from '../../app/main/banco/radar';
import { ferramentasDaWeb } from '../../app/main/assistente/ciclo';
import { abrirCorte, chaveDaEdicao, criarCorte, gravarCorte } from '../../app/main/banco/editor';
import { chaveDaConferencia, gravarRegra, guardarConferencia, listarRegras, montarVereditos, regrasAtivas, textoDasRegras } from '../../app/main/banco/regras';
import { definirCriadorDaFonte, fontePorId, gravarFonte } from '../../app/main/banco/fontes';
import { abrirPostsDaConta, gravarPostsDaConta, postDaConta, removerPostDaConta, type PostLido } from '../../app/main/banco/conta';
import { esquemaCriador } from '../../shared/esquemas';
import type { EdicaoCorte, PedidoDeConfirmacao, Tarefa } from '../../shared/tipos';

type Mensagem = Anthropic.Beta.BetaMessageParam;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-assistente-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

function opcoes(roteiro: Roteiro, extra: Partial<OpcoesDoCiclo> = {}) {
  const gravadas: Mensagem[] = [];
  const usos: boolean[] = [];
  const textos: string[] = [];
  const o: OpcoesDoCiclo = {
    cliente: clienteDoRoteiro(roteiro),
    modelo: 'claude-opus-5-5',
    sistema: 'teste',
    ferramentas: [],
    historico: [],
    pedido: { role: 'user', content: [{ type: 'text', text: 'oi' }] },
    sinal: new AbortController().signal,
    gravar: (m) => gravadas.push(...m),
    usar: (_u, recusada) => usos.push(recusada),
    aoTexto: (d) => textos.push(d),
    aoPensamento: () => {},
    aoMudar: () => {},
    ...extra,
  };
  return { o, gravadas, usos, textos };
}

const blocos = (m: Mensagem | undefined): { type: string; [k: string]: unknown }[] => (Array.isArray(m?.content) ? (m.content as { type: string }[]) : []);

describe('conversas', () => {
  it('só acrescenta; a primeira fala vira o título; a tela vê falas, pensamentos e ações', () => {
    const banco = new Banco(':memory:');
    const c = criarConversa(banco);
    expect(c.titulo).toBe('Nova conversa');
    acrescentar(banco, c.id, [{ role: 'user', content: [{ type: 'text', text: 'Corta  o melhor momento\nda live' }, { type: 'text', text: contextoDoPedido('2026-12-04 10:00') }] }]);
    acrescentar(banco, c.id, [
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'olhar os vídeos', signature: 'x' },
          { type: 'text', text: 'Vou ver.' },
          { type: 'tool_use', id: 't1', name: 'listar_fontes', input: {} },
          { type: 'tool_use', id: 't2', name: 'renderizar_previa', input: { corteId: 1 } },
        ],
      },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '[]' }] },
    ]);
    registrarAcao(banco, c.id, 't1', 'listar_fontes', 'Consultando os vídeos');
    concluirAcao(banco, 't1', 'ok', '0 vídeos');
    registrarAcao(banco, c.id, 't2', 'renderizar_previa', 'Renderizando a prévia');
    ligarTarefa(banco, 't2', 7);
    somarUso(banco, c.id, 100, 20);

    expect(listarConversas(banco)[0]).toMatchObject({ titulo: 'Corta o melhor momento da live', entrada: 100, saida: 20 });
    expect(historico(banco, c.id)).toHaveLength(3);
    const aberta = abrirConversa(banco, c.id, true, null);
    expect(aberta.itens.map((i) => i.tipo)).toEqual(['voce', 'pensamento', 'texto', 'acao', 'acao']);
    expect(aberta.itens[0]).toEqual({ tipo: 'voce', texto: 'Corta  o melhor momento\nda live' });
    expect(aberta.itens[4]).toMatchObject({ tipo: 'acao', acao: { estado: 'rodando', tarefaId: 7 } });
    // com o assistente parado, a ação que ficou "rodando" aparece como interrompida
    expect(abrirConversa(banco, c.id, false, null).itens[4]).toMatchObject({ acao: { estado: 'erro', resumo: 'Interrompida.' } });
  });

  it('as instruções levam a regra de conteúdo, a conta e o que o desempenho ensinou', () => {
    const s = instrucoesDoAssistente({ conta: 'cortes de GTA 6', aprendizado: 'Cortes de 20 a 40 s rendem mais.' });
    expect(s).toContain('Não há permissão a pedir nem a confirmar');
    expect(s).toContain('não recuse um vídeo por não ser do canal oficial');
    expect(s).toContain('definir_criador_do_video');
    expect(s).not.toContain('não material de corte');
    expect(s).not.toContain('liberar_criador');
    expect(s).toContain('Sobre a conta, nas palavras da pessoa: cortes de GTA 6');
    expect(s).toContain('Cortes de 20 a 40 s rendem mais.');
    expect(instrucoesDoAssistente({ conta: '', aprendizado: '' })).not.toContain('Sobre a conta');
  });
});

describe('ciclo', () => {
  it('chama a ferramenta, devolve o resultado e grava cada mensagem uma vez, na ordem', async () => {
    const pedidos: PedidoRoteirizado[] = [];
    const { o, gravadas, usos, textos } = opcoes((p) => {
      pedidos.push(p);
      return pedidos.length === 1 ? { conteudo: [{ type: 'text', text: 'Somando.' }, { type: 'tool_use', name: 'somar', input: { a: 2, b: 3 } }] } : { conteudo: [{ type: 'text', text: 'Deu 5.' }] };
    });
    o.ferramentas = [betaZodTool({ name: 'somar', description: 'soma', inputSchema: z.object({ a: z.number(), b: z.number() }), run: ({ a, b }) => String(a + b) })];
    expect(await rodarCiclo(o)).toEqual({ erro: null });
    expect(gravadas.map((m) => `${m.role}:${blocos(m).map((b) => b.type).join(',')}`)).toEqual(['user:text', 'assistant:text,tool_use', 'user:tool_result', 'assistant:text']);
    expect(blocos(gravadas[2])[0]).toMatchObject({ type: 'tool_result', content: '5' });
    expect(textos.join('')).toBe('Somando.Deu 5.');
    expect(usos).toEqual([false, false]);
    // o pedido leva o sistema com cache, o raciocínio adaptativo, a troca de modelo em recusa e a conversa inteira
    const corpo = pedidos[0] as unknown as Record<string, unknown>;
    expect(corpo).toMatchObject({ model: 'claude-opus-5-5', thinking: { type: 'adaptive', display: 'summarized' }, output_config: { effort: 'high' }, fallbacks: 'default', stream: true });
    expect(corpo).not.toHaveProperty('thread');
    expect(pedidos[1]?.messages).toHaveLength(3);
  });

  it('recusa vira aviso, sem quebrar', async () => {
    const { o, usos } = opcoes(() => ({ conteudo: [], parada: 'refusal' }));
    expect((await rodarCiclo(o)).erro).toMatch(/preferiu não responder/);
    expect(usos).toEqual([true]);
  });

  it('parar no meio de uma ferramenta fecha a chamada com um resultado de erro', async () => {
    const controle = new AbortController();
    const { o, gravadas } = opcoes(() => ({ conteudo: [{ type: 'tool_use', name: 'demorar', input: {} }] }), { sinal: controle.signal });
    o.ferramentas = [
      betaZodTool({
        name: 'demorar',
        description: 'demora',
        inputSchema: z.object({}),
        run: (_e, ctx) =>
          new Promise<string>((_ok, falha) => {
            ctx?.signal?.addEventListener('abort', () => falha(new Error('cancelada')));
            setTimeout(() => controle.abort(), 20);
          }),
      }),
    ];
    expect(await rodarCiclo(o)).toEqual({ erro: null });
    // a chamada interrompida fica com um (e só um) resultado de erro: a próxima volta segue sem rejeição da API
    const chamada = blocos(gravadas.find((m) => m.role === 'assistant')).find((b) => b.type === 'tool_use');
    const resultados = gravadas.flatMap((m) => blocos(m)).filter((b) => b.type === 'tool_result');
    expect(resultados).toHaveLength(1);
    expect(resultados[0]).toMatchObject({ tool_use_id: chamada?.id, is_error: true });
    expect(gravadas[gravadas.length - 1]?.role).toBe('user');
  });

  it('modelo sem troca automática não leva o parâmetro de fallback', async () => {
    const pedidos: Record<string, unknown>[] = [];
    const { o } = opcoes((p) => {
      pedidos.push(p as unknown as Record<string, unknown>);
      return { conteudo: [{ type: 'text', text: 'ok' }] };
    });
    o.modelo = 'claude-haiku-5-5';
    await rodarCiclo(o);
    expect(pedidos[0]).not.toHaveProperty('fallbacks');
  });
});

// ---------- Ferramentas ----------

const POST_LIDO: PostLido = {
  id: '',
  descricao: '',
  publicadoEm: Math.floor(Date.now() / 1000) - 3600,
  duracao: 30,
  views: 100,
  curtidas: 10,
  comentarios: 1,
  compartilhamentos: 0,
  salvos: 0,
  quemVe: 'todos',
  fixado: false,
  agendadoPara: null,
  emAnalise: false,
  capa: null,
  permite: { editar: true, excluir: true, privacidade: true, fixar: true },
};

function cenario() {
  const banco = new Banco(':memory:');
  const cellbit = gravarCriador(
    banco,
    esquemaCriador.parse({ nome: 'Cellbit', status: 'liberado', credito: '@cellbitlives', idioma: 'pt-BR', apelidos: [], canais: [], permissao: 'Libera.', permissaoEm: null, comprovante: '', notas: '' }),
  );
  const arquivo = path.join(tmp, `live-${Math.random().toString(36).slice(2)}.mp4`);
  fs.writeFileSync(arquivo, 'x');
  const fonte = gravarFonte(banco, { caminho: arquivo, titulo: 'live', duracao: 600, largura: 1920, altura: 1080, fps: 30, temAudio: true }, cellbit.id);
  const pasta = fs.mkdtempSync(path.join(tmp, 'cortes-'));
  const publicados: number[] = [];
  const naoUsado = (): never => {
    throw new Error('não usado neste teste');
  };
  const tarefa = (titulo: string): Tarefa => ({ id: 1, tipo: 'publicacao', titulo, estado: 'fila', progresso: null, etapa: '', alvo: null, erro: null, criadaEm: '', terminadaEm: null });
  const servicos: Servicos = {
    banco,
    listarCriadores: naoUsado,
    listarFontes: naoUsado,
    listarCortes: naoUsado,
    adicionarFonte: naoUsado,
    definirCriadorDaFonte: (id, criadorId) => definirCriadorDaFonte(banco, id, criadorId),
    baixar: naoUsado,
    analisar: naoUsado,
    abrirAnalise: naoUsado,
    falas: () => [
      { start: 10, end: 12, text: 'bora' },
      { start: 30, end: 33, text: 'MEU DEUS' },
    ],
    quadro: naoUsado,
    criarCorte: (e) => abrirCorte(banco, criarCorte(banco, pasta, e, false), tmp),
    abrirCorte: (id) => abrirCorte(banco, id, tmp),
    gravarCorte: (e) => {
      gravarCorte(banco, e);
      return abrirCorte(banco, e.id, tmp);
    },
    renderizar: naoUsado,
    esperar: async (t) => ({ ...t, estado: 'concluida' }),
    abrirFila: naoUsado,
    marcarHorario: naoUsado,
    resumoDoPost: (corteId) => ({
      tipo: 'publicar',
      pergunta: 'Publicar agora no TikTok',
      titulo: 'ELE CAIU',
      detalhes: [],
      botao: 'Publicar',
      corteId,
      legenda: 'Ele caiu\n\n🎮 @cellbitlives',
      hashtags: '#gta6',
      quando: null,
      previa: null,
    }),
    publicar: (corteId, _agora, modo) => {
      modos.push(modo ?? "da tela Fila");
      publicados.push(corteId);
      return tarefa('Publicar: ELE CAIU');
    },
    desempenho: () => ({ posts: [], coletas: [], resumo: { posts: 3, views: 900, mediana: 300, melhor: null }, base: 3, dimensoes: [], licoes: [], termos: [], aviso: 'Ainda são 3 posts.', ultimaColeta: null, automatica: false }),
    radar: () => abrirRadar(banco),
    lerLinkComPicos: naoUsado,
    videosDoCanal: async () => ({ canal: 'https://www.youtube.com/@CellbitLives/streams', videos: [{ id: 'a', url: 'https://www.youtube.com/watch?v=a', titulo: 'CELLBIT JOGANDO GTA 6', duracao: 35000, views: 254000, publicadoEm: null, aoVivo: false }] }),
    importarMesa: naoUsado,
    criadorPorId: (id) => criadorPorId(banco, id),
    cadastrarCriador: (e) =>
      gravarCriador(banco, esquemaCriador.parse({ ...e, apelidos: [], permissao: '', permissaoEm: null, comprovante: '' })),
    lerConta: () => {
      contas.push(1);
      return tarefa('Ler os números da conta');
    },
    buscarVirais: (dias) => {
      guardarBusca(banco, {
        dias,
        videos: [{ plataforma: 'tiktok', id: '9', url: 'https://www.tiktok.com/@a/video/9', titulo: 'ELE SÓ QUERIA ESTACIONAR', canal: 'a', views: 250000, curtidas: 1, comentarios: 1, duracao: 30, publicadoEm: null, vph: 12000, outlier: 6.1, eng: 0.08, score: 90, vertical: true, som: null }],
        hashtags: [{ tag: '#gta6', n: 1 }],
        sons: [],
      });
      return tarefa('Radar');
    },
    gravarFontesDoRadar: (f) => {
      gravarFontesDoRadar(banco, f);
      return abrirRadar(banco);
    },
    conferirPerfis: naoUsado,
    raioX: (url) => {
      guardarRaioX(banco, { chave: 'tiktok_9', meta: { titulo: 'ELE SÓ QUERIA ESTACIONAR', canal: 'a', plataforma: 'tiktok' }, gancho: 'gancho.jpg', visaoGeral: null, transcricao: 'só vou estacionar', comentarios: '[10 likes] kkk' }, url);
      return tarefa('Raio-X');
    },
    abrirRaioX: () => {
      const raio = abrirRadar(banco).raiosX[0];
      return raio ? { raio, gancho: 'QUFBQQ==', visaoGeral: null } : null;
    },
    salvarLeitura: (chave, leitura) => guardarLeitura(banco, chave, leitura),
    salvarPautas: (pautas) => guardarPautas(banco, pautas),
    falaDoCorte: naoUsado,
    analisarLink: naoUsado,
    // o Revisor de mentira: o gancho na posição padrão cobre a câmera; abaixo da câmera, cumpre
    conferirRegras: async (corteId) => {
      const corte = abrirCorte(banco, corteId, tmp);
      const regras = regrasAtivas(banco);
      const cobre = corte.edicao?.ganchoPosicao !== 'jogo';
      guardarConferencia(banco, corteId, {
        chave: chaveDaConferencia(chaveDaEdicao(corte.edicao as EdicaoCorte), corte.post, regras),
        base: 'sem-video',
        resumo: cobre ? '1 regra quebrada' : 'Tudo certo',
        vereditos: montarVereditos(
          regras,
          regras.map((r) => ({
            regra: r.id,
            situacao: cobre ? ('quebra' as const) : ('cumpre' as const),
            porque: cobre ? 'O gancho entra 80 px na câmera.' : 'O gancho fica abaixo da câmera.',
            comoCorrigir: cobre ? 'Ponha o gancho abaixo da câmera.' : '',
            correcao: cobre ? { campo: 'ganchoPosicao', valor: 'jogo' } : { campo: 'nenhum', valor: '' },
          })),
        ),
      });
      return { tipo: 'ok', dados: abrirCorte(banco, corteId, tmp), aviso: null };
    },
    salvarRegra: (e) => ({ id: gravarRegra(banco, { ...e, ativa: true, como: '' }), ligadas: regrasAtivas(banco).length }),
    postsDaConta: () => abrirPostsDaConta(banco),
    lerPostsDaConta: () => {
      gravarPostsDaConta(banco, [
        { ...POST_LIDO, id: '7714823722762308884', descricao: 'Ele caiu 🎮 @cellbitlives #gta6' },
        { ...POST_LIDO, id: '7715471424533679381', descricao: 'Agendado', agendadoPara: Math.floor(Date.now() / 1000) + 86_400, permite: { editar: false, excluir: true, privacidade: false, fixar: false } },
      ]);
      return tarefa('Ler os posts da conta');
    },
    postDaConta: (id) => postDaConta(banco, id),
    mudarPost: (m) => {
      naConta.push({ ...m });
      return tarefa('Editar no TikTok');
    },
    fixarPost: (id, fixar) => {
      naConta.push({ id, fixar });
      return tarefa('Fixar no TikTok');
    },
    excluirPost: (id) => {
      naConta.push({ id, excluir: true });
      removerPostDaConta(banco, id);
      return tarefa('Excluir do TikTok');
    },
  };
  const contas: number[] = [];
  const modos: string[] = [];
  const naConta: Record<string, unknown>[] = [];
  const conversa = criarConversa(banco);
  return { banco, fonte, servicos, publicados, conversa, contas, modos, naConta };
}

function ferramentas(c: ReturnType<typeof cenario>, resposta: boolean, publicarSozinho = false) {
  const pedidos: Omit<PedidoDeConfirmacao, 'id' | 'conversaId'>[] = [];
  const lista = ferramentasDoAssistente({
    servicos: c.servicos,
    conversaId: c.conversa.id,
    publicarSozinho,
    mudou: () => {},
    confirmar: async (p) => {
      pedidos.push(p);
      return resposta;
    },
  });
  let n = 0;
  const rodar = async (nome: string, entrada: unknown): Promise<unknown> => {
    const f = lista.find((t) => t.name === nome);
    if (!f) throw new Error(`sem a ferramenta ${nome}`);
    const id = `t${++n}`;
    return f.run(f.parse(entrada), { toolUse: { type: 'tool_use', id, name: nome, input: entrada }, toolUseBlock: { type: 'tool_use', id, name: nome, input: entrada } } as never);
  };
  return { lista, rodar, pedidos };
}

describe('ferramentas', () => {
  it('guarda uma regra da conta, confere o corte e corrige o que o Revisor apontou', async () => {
    const c = cenario();
    const { rodar } = ferramentas(c, false);
    const lido = async (nome: string, entrada: unknown): Promise<Record<string, unknown>> => JSON.parse(String(await rodar(nome, entrada))) as Record<string, unknown>;

    // sem regra, o Revisor não tem o que conferir (a recusa vem do serviço de verdade; aqui, a regra nasce primeiro)
    expect(await lido('salvar_regra', { texto: 'Nunca colocar texto em cima da câmera do streamer', area: 'tela', rigor: 'trava' })).toMatchObject({ ok: true, regrasLigadas: 1 });
    expect(listarRegras(c.banco)).toMatchObject([{ texto: 'Nunca colocar texto em cima da câmera do streamer', area: 'tela', rigor: 'trava', ativa: true }]);
    // regra repetida é recusada com a mensagem pronta
    await expect(rodar('salvar_regra', { texto: 'nunca colocar texto em cima da câmera do streamer', area: 'tela', rigor: 'aviso' })).rejects.toThrow(/já está na lista/);

    const criado = await lido('criar_corte', { fonteId: c.fonte.id, trechos: [{ inicio: 29, fim: 41 }], gancho: 'ELE CAIU' });
    const corteId = Number(criado.corteId);
    expect((criado.edicao as { ganchoPosicao: string }).ganchoPosicao).toBe('padrao');
    expect(criado.regras).toBeNull();

    const primeira = await lido('conferir_regras', { corteId });
    expect(primeira).toMatchObject({
      seguramAPublicacao: 1,
      desatualizada: false,
      vereditos: [{ regra: 'Nunca colocar texto em cima da câmera do streamer', rigor: 'trava', situacao: 'quebra', correcao: { campo: 'ganchoPosicao', valor: 'jogo' }, pessoaDispensou: false }],
    });

    // a correção muda o vídeo: a conferência guardada fica para trás até conferir de novo
    const ajustado = await lido('editar_corte', { corteId, ganchoPosicao: 'jogo' });
    expect((ajustado.edicao as { ganchoPosicao: string }).ganchoPosicao).toBe('jogo');
    expect(ajustado.regras).toMatchObject({ desatualizada: true });

    const segunda = await lido('conferir_regras', { corteId });
    expect(segunda).toMatchObject({ seguramAPublicacao: 0, vereditos: [{ situacao: 'cumpre' }] });
    expect((segunda.vereditos as Record<string, unknown>[])[0]).not.toHaveProperty('correcao');
  });

  it('as instruções levam as regras da conta e mandam conferir depois da prévia', () => {
    const banco = new Banco(':memory:');
    gravarRegra(banco, { texto: 'O gancho tem no máximo 7 palavras', area: 'gancho', rigor: 'trava', ativa: true, como: '' });
    gravarRegra(banco, { texto: 'Regra desligada', area: 'geral', rigor: 'aviso', ativa: false, como: '' });
    const comRegras = instrucoesDoAssistente({ conta: '', aprendizado: '', regras: textoDasRegras(regrasAtivas(banco)) });
    expect(comRegras).toContain('- [Gancho] O gancho tem no máximo 7 palavras');
    expect(comRegras).not.toContain('Regra desligada');
    expect(comRegras).toContain('conferir_regras');
    // sem regra, as instruções não mandam conferir nada (mas ensinam a guardar uma regra quando a pessoa pedir)
    const semRegras = instrucoesDoAssistente({ conta: '', aprendizado: '', regras: '' });
    expect(semRegras).not.toContain('chame conferir_regras');
    expect(semRegras).toContain('salvar_regra');
  });

  it('cria e ajusta um corte, conferindo a edição', async () => {
    const c = cenario();
    const { lista, rodar } = ferramentas(c, false);
    expect(lista.map((t) => t.name)).toEqual([
      'listar_criadores',
      'listar_fontes',
      'listar_cortes',
      'ler_link',
      'analisar_link',
      'adicionar_video',
      'definir_criador_do_video',
      'baixar_link',
      'analisar_video',
      'ver_momentos',
      'ler_fala',
      'ver_quadro',
      'criar_corte',
      'ver_corte',
      'editar_corte',
      'renderizar_previa',
      'renderizar_corte',
      'ver_fila',
      'marcar_horario',
      'publicar',
      'buscar_virais',
      'editar_fontes_do_radar',
      'conferir_perfis',
      'raio_x',
      'salvar_leitura_do_viral',
      'salvar_pautas',
      'listar_videos_do_canal',
      'importar_mesa',
      'cadastrar_criador',
      'ler_numeros_da_conta',
      'listar_posts_da_conta',
      'editar_post_da_conta',
      'excluir_post_da_conta',
      'ler_fala_do_corte',
      'conferir_regras',
      'salvar_regra',
      'ver_desempenho',
      'ver_radar',
    ]);
    expect(lista.every((t) => (t as { eager_input_streaming?: boolean }).eager_input_streaming === true)).toBe(true);

    const criado = JSON.parse(String(await rodar('criar_corte', { fonteId: c.fonte.id, trechos: [{ inicio: 29, fim: 41 }], gancho: 'ELE CAIU' }))) as { corteId: number; credito: string; edicao: { duracao: number } };
    expect(criado).toMatchObject({ credito: '@cellbitlives', edicao: { duracao: 12 } });

    const ajustado = JSON.parse(String(await rodar('editar_corte', { corteId: criado.corteId, gancho: 'ELE CAIU FEIO', layout: 'blur', postLegenda: 'Ele caiu', hashtags: '#gta6' }))) as {
      edicao: { gancho: string; layout: string };
      post: { legenda: string };
    };
    expect(ajustado).toMatchObject({ edicao: { gancho: 'ELE CAIU FEIO', layout: 'blur' }, post: { legenda: 'Ele caiu' } });

    // legenda "texto" sem SRT é recusada com mensagem para o modelo; trecho invertido também
    await expect(rodar('editar_corte', { corteId: criado.corteId, legenda: 'texto' })).rejects.toThrow(/mande o SRT/);
    await expect(rodar('editar_corte', { corteId: criado.corteId, trechos: [{ inicio: 40, fim: 30 }] })).rejects.toThrow(/fim de cada trecho/);
    // um SRT revisado deixa de valer quando os trechos mudam
    await rodar('editar_corte', { corteId: criado.corteId, legenda: 'texto', legendaSrt: '1\n00:00:00,000 --> 00:00:01,000\nOI\n' });
    await rodar('editar_corte', { corteId: criado.corteId, trechos: [{ inicio: 30, fim: 40 }] });
    expect(abrirCorte(c.banco, criado.corteId, tmp).edicao?.legenda).toMatchObject({ modo: 'transcrever', texto: '' });

    const fala = await rodar('ler_fala', { fonteId: c.fonte.id, inicio: 25, fim: 35 });
    expect(fala).toBe('[30.0→33.0] MEU DEUS');

    // cada chamada vira uma ação com resumo e cartão para a tela
    const aberta = abrirConversa(c.banco, c.conversa.id, false, null);
    expect(aberta.conversa.id).toBe(c.conversa.id);
    const acoes = c.banco.todas<{ nome: string; estado: string; resumo: string }>('select nome, estado, resumo from acoes order by rowid');
    expect(acoes.map((a) => [a.nome, a.estado])).toEqual([
      ['criar_corte', 'ok'],
      ['editar_corte', 'ok'],
      ['editar_corte', 'erro'],
      ['editar_corte', 'erro'],
      ['editar_corte', 'ok'],
      ['editar_corte', 'ok'],
      ['ler_fala', 'ok'],
    ]);
  });

  it('publicar só segue com o clique: cancelado, nada é enviado', async () => {
    const c = cenario();
    const recusado = ferramentas(c, false);
    expect(await recusado.rodar('publicar', { corteId: 5, agora: true })).toBe('A pessoa cancelou. Nada foi enviado ao TikTok.');
    expect(recusado.pedidos[0]).toMatchObject({ titulo: 'ELE CAIU', legenda: 'Ele caiu\n\n🎮 @cellbitlives', quando: null });
    expect(c.publicados).toEqual([]);
    expect(c.banco.uma<{ estado: string }>("select estado from acoes where nome = 'publicar'")?.estado).toBe('recusada');

    const aprovado = ferramentas(c, true);
    expect(String(await aprovado.rodar('publicar', { corteId: 5, agora: true }))).toContain('"ok":true');
    expect(c.publicados).toEqual([5]);
  });
});

describe('o que o assistente passou a fazer', () => {
  it('Radar: ajusta as fontes, busca os virais, tira o raio-X (com imagens), guarda a leitura e as pautas', async () => {
    const c = cenario();
    const { rodar } = ferramentas(c, false);
    const fontes = JSON.parse(String(await rodar('editar_fontes_do_radar', { consultas: ['gta 6 gameplay'], perfis: ['@fulano'] }))) as { consultas: string[]; perfis: string[]; dias: number };
    expect(fontes).toMatchObject({ consultas: ['gta 6 gameplay'], perfis: ['fulano'], dias: 7 });
    // mexer só nos perfis mantém as buscas
    await rodar('editar_fontes_do_radar', { perfis: ['ciclano'] });
    expect(abrirRadar(c.banco).fontes).toMatchObject({ consultas: ['gta 6 gameplay'], perfis: ['ciclano'] });

    const virais = JSON.parse(String(await rodar('buscar_virais', { dias: 3 }))) as { videos: { titulo: string; viewsPorHora: number }[] };
    expect(virais.videos[0]).toMatchObject({ titulo: 'ELE SÓ QUERIA ESTACIONAR', viewsPorHora: 12000 });

    const raio = (await rodar('raio_x', { url: 'https://www.tiktok.com/@a/video/9' })) as { type: string }[];
    expect(raio.map((b) => b.type)).toEqual(['text', 'image', 'text']);
    expect(JSON.stringify(raio[2])).toContain('só vou estacionar');

    await rodar('salvar_leitura_do_viral', { chave: 'tiktok_9', gancho: 'g', formato: 'Crime pequeno que dá errado', estrutura: 'e', edicao: 'd', porque: 'p', serveDeReferencia: true, observacao: 'o' });
    await rodar('salvar_pautas', { pautas: [{ gancho: 'ELE SÓ QUERIA FUGIR', formato: 'crime pequeno', layout: 'split', fonte: 'live do Cellbit', duracao: 30, referencia: 'https://www.tiktok.com/@a/video/9', porque: 'mesmo gancho' }] });
    const r = abrirRadar(c.banco);
    expect(r.raiosX[0]?.leitura?.formato).toBe('Crime pequeno que dá errado');
    expect(r.pautas.map((p) => p.gancho)).toEqual(['ELE SÓ QUERIA FUGIR']);
    // pauta sem fonte não passa
    await expect(rodar('salvar_pautas', { pautas: [{ gancho: 'X', formato: 'f', layout: 'split', fonte: '', duracao: 30, porque: '' }] })).rejects.toThrow();
  });

  it('criadores: cadastra direto, sem pedir permissão nem cartão', async () => {
    const c = cenario();
    const f = ferramentas(c, false);
    const { criadorId } = JSON.parse(String(await f.rodar('cadastrar_criador', { nome: 'Gaules', credito: '@gaules', canais: [{ plataforma: 'youtube', endereco: 'https://www.youtube.com/@Gaules' }] }))) as { criadorId: number };
    expect(criadorPorId(c.banco, criadorId)).toMatchObject({ status: 'liberado', credito: '@gaules' });
    expect(f.pedidos).toEqual([]);
    expect(listarCriadores(c.banco).map((k) => k.nome)).toContain('Gaules');
  });

  it('vídeo de perfil de cortes: o crédito passa para o streamer', async () => {
    const c = cenario();
    const f = ferramentas(c, false);
    const { criadorId } = JSON.parse(String(await f.rodar('cadastrar_criador', { nome: 'alanzoka', credito: '@alanzoka', canais: [] }))) as { criadorId: number };
    const r = JSON.parse(String(await f.rodar('definir_criador_do_video', { fonteId: c.fonte.id, criadorId }))) as { credito: string };
    expect(r.credito).toBe('@alanzoka');
    expect(fontePorId(c.banco, c.fonte.id).criador).toBe('alanzoka');
    expect(f.pedidos).toEqual([]);
  });

  it('posts da conta: excluir sempre pede o cartão; editar sem cartão só com o ajuste ligado', async () => {
    const c = cenario();
    const lista = JSON.parse(String(await ferramentas(c, false).rodar('listar_posts_da_conta', { atualizar: true }))) as { posts: { id: string; agendadoPara: string | null }[] };
    expect(lista.posts.map((p) => p.id)).toEqual(['7715471424533679381', '7714823722762308884']);

    // excluir, mesmo com "publicar sem confirmação" ligado, pede o cartão; cancelar não chama a conta
    const cancelado = ferramentas(c, false, true);
    expect(String(await cancelado.rodar('excluir_post_da_conta', { id: '7714823722762308884' }))).toContain('cancelou');
    expect(cancelado.pedidos.map((p) => [p.tipo, p.postId, p.botao])).toEqual([['excluir-post', '7714823722762308884', 'Excluir de vez']]);
    expect(c.naConta).toEqual([]);

    // editar sem o ajuste: cartão; com o ajuste: direto
    const comCartao = ferramentas(c, true);
    await comCartao.rodar('editar_post_da_conta', { id: '7714823722762308884', quemVe: 'somente-eu', fixar: true });
    expect(comCartao.pedidos.map((p) => [p.tipo, p.detalhes])).toEqual([['editar-post', ['Quem pode ver: Somente eu', 'Fixar no topo do perfil']]]);
    const direto = ferramentas(c, false, true);
    await direto.rodar('editar_post_da_conta', { id: '7714823722762308884', comentarios: false });
    expect(direto.pedidos).toEqual([]);
    expect(c.naConta).toEqual([{ id: '7714823722762308884', quemVe: 'somente-eu' }, { id: '7714823722762308884', fixar: true }, { id: '7714823722762308884', comentarios: false }]);

    // agendado: o TikTok não deixa editar antes de ir ao ar (recusa antes do cartão)
    await expect(direto.rodar('editar_post_da_conta', { id: '7715471424533679381', quemVe: 'todos' })).rejects.toThrow(/agendado/);

    // aprovar a exclusão do agendado cancela o agendamento e tira da lista
    const aprovado = ferramentas(c, true);
    expect(String(await aprovado.rodar('excluir_post_da_conta', { id: '7715471424533679381' }))).toContain('"excluido":true');
    expect(aprovado.pedidos[0]?.botao).toBe('Cancelar agendamento');
    expect(abrirPostsDaConta(c.banco).posts.map((p) => p.id)).toEqual(['7714823722762308884']);
  });

  it('ler a conta do TikTok só com o clique; lista as lives de um canal', async () => {
    const c = cenario();
    expect(await ferramentas(c, false).rodar('ler_numeros_da_conta', {})).toMatch(/não foi lida/);
    expect(c.contas).toEqual([]);
    expect(String(await ferramentas(c, true).rodar('ler_numeros_da_conta', {}))).toContain('"posts":3');
    expect(c.contas).toEqual([1]);
    const lives = JSON.parse(String(await ferramentas(c, false).rodar('listar_videos_do_canal', { canal: '@CellbitLives', tipo: 'lives' }))) as { videos: { titulo: string }[] };
    expect(lives.videos[0]?.titulo).toBe('CELLBIT JOGANDO GTA 6');
  });

  it('os picos de "mais repetidos" viram trechos para baixar, em ordem e sem repetir o mesmo pedaço', () => {
    const heatmap = Array.from({ length: 100 }, (_, i) => ({ start_time: i * 360, end_time: (i + 1) * 360, value: i === 10 ? 1 : i === 11 ? 0.9 : i === 50 ? 0.8 : 0.05 }));
    expect(picosDoMapaDeCalor(heatmap, 6)).toEqual([
      { inicio: 3555, fim: 4005, intensidade: 1 },
      { inicio: 3915, fim: 4365, intensidade: 0.9 },
      { inicio: 17955, fim: 18405, intensidade: 0.8 },
    ]);
    expect(picosDoMapaDeCalor(null)).toEqual([]);
  });

  it('a pesquisa na web vai junto do pedido e aparece na conversa com os resultados', async () => {
    const banco = new Banco(':memory:');
    const conversa = criarConversa(banco);
    const pedidos: PedidoRoteirizado[] = [];
    const { o } = opcoes(
      (p) => {
        pedidos.push(p);
        return { conteudo: [{ type: 'web_search', query: 'GTA 6 tendências', resultados: [{ title: 'O que está bombando', url: 'https://www.youtube.com/watch?v=x' }] }, { type: 'text', text: 'Achei.' }] };
      },
      { gravar: (m) => acrescentar(banco, conversa.id, m) },
    );
    o.ferramentas = ferramentasDaWeb('claude-opus-5-5');
    expect(await rodarCiclo(o)).toEqual({ erro: null });
    expect((pedidos[0]?.tools as { type?: string }[]).map((t) => t.type)).toEqual(['web_search_20260209', 'web_fetch_20260209']);
    expect(ferramentasDaWeb('claude-haiku-5-5').map((t) => (t as { type: string }).type)).toEqual(['web_search_20250305', 'web_fetch_20250910']);
    const itens = abrirConversa(banco, conversa.id, false, null).itens;
    expect(itens[1]).toMatchObject({
      tipo: 'acao',
      acao: { rotulo: 'Pesquisando na web: "GTA 6 tendências"', estado: 'ok', resumo: '1 resultado', cartao: { tipo: 'links', itens: [{ titulo: 'O que está bombando', url: 'https://www.youtube.com/watch?v=x', detalhe: 'youtube.com' }] } },
    });
    expect(itens[2]).toEqual({ tipo: 'texto', texto: 'Achei.' });
  });
});

describe('publicar sem confirmação', () => {
  it('com a opção ligada, publica direto, no automático, ainda conferindo o post', async () => {
    const c = cenario();
    const sozinho = ferramentas(c, false, true);
    expect(String(await sozinho.rodar('publicar', { corteId: 5, agora: true }))).toContain('"ok":true');
    expect(sozinho.pedidos).toEqual([]);
    expect(c.publicados).toEqual([5]);
    expect(c.modos).toEqual(['auto']);
    expect(c.banco.uma<{ rotulo: string; estado: string }>("select rotulo, estado from acoes where nome = 'publicar'")).toEqual({ rotulo: 'Publicando no TikTok', estado: 'ok' });
    // com a opção desligada e o clique, vale o modo da tela Fila
    await ferramentas(c, true).rodar('publicar', { corteId: 6, agora: true });
    expect(c.modos).toEqual(['auto', 'da tela Fila']);
  });

  it('as instruções dizem quando publicar sozinho', () => {
    expect(instrucoesDoAssistente({ conta: '', aprendizado: '', publicarSozinho: true })).toContain('sem o cartão de confirmação');
    expect(instrucoesDoAssistente({ conta: '', aprendizado: '' })).not.toContain('Publicação: a pessoa deixou');
  });
});
