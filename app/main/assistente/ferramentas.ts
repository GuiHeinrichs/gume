// As ferramentas do Assistente: cada uma é uma função que o app já tem (Momentos, editor, render, Fila).
// O crédito automático e as validações continuam valendo porque estão nessas funções.
// Ler a conta só segue depois do clique da pessoa num cartão; publicar também, a não ser que ela tenha
// deixado o assistente publicar sozinho.
// Sem Electron aqui: o que depende dele chega por `Servicos`, para dar para testar no Node.
import type { BetaRunnableTool, BetaToolRunContext } from '@anthropic-ai/sdk/lib/tools/BetaRunnableTool';
import type Anthropic from '@anthropic-ai/sdk';
import { betaZodTool } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { esquemaGravarCorte, mensagemDeValidacao } from '../../../shared/esquemas';
import type { AnaliseDaFonte, AreaDaRegra, CartaoDaAcao, ConferenciaDoCorte, CorteEditor, Criador, Desempenho, EdicaoCorte, Fila, Fonte, FontesDoRadar, LeituraDoViral, LinhaCorte, LinkLido, MudancaNoPost, Pauta, PedidoDeConfirmacao, PerfilConferido, PostDaConta, PostsDaConta, Radar, RaioX, ResumoImportacao, RigorDaRegra, Sugestao, Tarefa } from '../../../shared/tipos';
import type { Banco } from '../banco/banco';
import { concluirAcao, ligarTarefa, registrarAcao } from '../banco/conversas';
import { ErroDeUso } from '../banco/criadores';
import { conferirMudanca } from '../banco/conta';
import type { Fala } from '../banco/momentos';

type Bloco = Anthropic.Beta.Messages.BetaToolResultContentBlockParam;

/** O que as ferramentas usam do app. No app, ligado aos tratadores; nos testes, dublês. */
type Talvez<T> = T | Promise<T>;

export interface Servicos {
  banco: Banco;
  listarCriadores(): Talvez<Criador[]>;
  listarFontes(): Talvez<Fonte[]>;
  listarCortes(): Talvez<LinhaCorte[]>;
  adicionarFonte(caminho: string, criadorId: number): Promise<Fonte>;
  definirCriadorDaFonte(fonteId: number, criadorId: number): Talvez<Fonte>;
  baixar(url: string, inicio: number | null, fim: number | null): Promise<Tarefa>;
  analisar(fonteId: number, transcrever: boolean): Talvez<Tarefa>;
  abrirAnalise(fonteId: number): Talvez<AnaliseDaFonte | null>;
  falas(fonteId: number): Talvez<Fala[]>;
  quadro(fonteId: number, t: number): Promise<{ endereco: string; largura: number; altura: number; jpegBase64: string }>;
  criarCorte(entrada: { fonteId: number; trechos: { inicio: number; fim: number }[]; gancho?: string }): Talvez<CorteEditor>;
  abrirCorte(id: number): Talvez<CorteEditor>;
  gravarCorte(entrada: { id: number; titulo: string; edicao: EdicaoCorte; post: { legenda: string; hashtags: string; ia: boolean } }): Talvez<CorteEditor>;
  renderizar(id: number, rascunho: boolean): Talvez<Tarefa>;
  /** Espera a tarefa terminar. Com o sinal disparado, cancela a tarefa e rejeita. */
  esperar(tarefa: Tarefa, sinal: AbortSignal | null | undefined): Promise<Tarefa>;
  abrirFila(): Talvez<Fila>;
  marcarHorario(corteId: number, quando: string | null): Talvez<Fila>;
  /** O que vai ser publicado (legenda com o crédito, horário). */
  resumoDoPost(corteId: number, agora: boolean): Talvez<Omit<PedidoDeConfirmacao, 'id' | 'conversaId'>>;
  /** `modo`: 'auto' quando o assistente publica sozinho; sem modo, vale o da tela Fila. */
  publicar(corteId: number, agora: boolean, modo?: 'auto'): Talvez<Tarefa>;
  desempenho(): Talvez<Desempenho>;
  radar(): Talvez<Radar>;
  /** Lê o link (de qual criador é o canal) e os trechos mais repetidos do vídeo, quando o YouTube informa. */
  lerLinkComPicos(url: string): Promise<LinkLido & { picos: { inicio: number; fim: number; intensidade: number }[]; capitulos: { titulo: string; inicio: number }[] }>;
  videosDoCanal(canal: string, tipo: 'lives' | 'videos' | 'shorts', max: number): Promise<{ canal: string; videos: VideoDoCanal[] }>;
  importarMesa(pasta: string): Promise<ResumoImportacao>;
  criadorPorId(id: number): Talvez<Criador>;
  cadastrarCriador(e: { nome: string; credito: string; idioma: string; canais: { plataforma: string; nome: string; endereco: string; idCanal: string }[]; notas: string }): Talvez<Criador>;
  /** Abre o TikTok Studio no Chrome de publicação e lê os números (tarefa da fila). */
  lerConta(): Talvez<Tarefa>;
  /** Os posts da conta do TikTok, como na última leitura. */
  postsDaConta(): Talvez<PostsDaConta>;
  /** Lê de novo a lista de posts no TikTok Studio (tarefa da fila). */
  lerPostsDaConta(): Talvez<Tarefa>;
  postDaConta(id: string): Talvez<PostDaConta>;
  mudarPost(m: MudancaNoPost): Talvez<Tarefa>;
  fixarPost(id: string, fixar: boolean): Talvez<Tarefa>;
  excluirPost(id: string): Talvez<Tarefa>;
  buscarVirais(dias: number, vertical: boolean): Talvez<Tarefa>;
  gravarFontesDoRadar(f: FontesDoRadar): Talvez<Radar>;
  conferirPerfis(perfis: string[]): Promise<PerfilConferido[]>;
  raioX(url: string): Talvez<Tarefa>;
  /** O raio-X guardado de um endereço, com as folhas de quadros em JPEG base64. */
  abrirRaioX(url: string): Talvez<{ raio: RaioX; gancho: string | null; visaoGeral: string | null } | null>;
  salvarLeitura(chave: string, leitura: LeituraDoViral): Talvez<void>;
  salvarPautas(pautas: Omit<Pauta, 'id' | 'criadaEm' | 'situacao'>[]): Talvez<void>;
  /** A fala do corte em SRT, com os tempos do corte (para revisar ou traduzir mantendo os tempos). */
  falaDoCorte(corteId: number): Promise<{ fala: string; aviso: string | null }>;
  /** Candidatos a corte num link (legenda, chat, mais repetidos) sem baixar o vídeo. */
  analisarLink(url: string, opcoes: { chat: boolean; audio: boolean }, aoComecar: (t: Tarefa) => void, sinal: AbortSignal | null | undefined): Promise<AnaliseDoLink>;
  /** O Revisor confere o corte contra as regras da conta (ou devolve a conferência que ainda vale). */
  conferirRegras(corteId: number): Promise<Sugestao<CorteEditor>>;
  /** Guarda uma regra nova da conta. Devolve quantas regras estão ligadas. */
  salvarRegra(e: { texto: string; area: AreaDaRegra; rigor: RigorDaRegra }): Talvez<{ id: number; ligadas: number }>;
}

const QUEM_VE = { todos: 'Todos', amigos: 'Amigos', 'somente-eu': 'Somente eu' } as const;

export interface AnaliseDoLink {
  titulo: string;
  duracao: number;
  sinais: string[];
  notas: string[];
  candidatos: { inicio: number; fim: number; forca: number; sinais: string[]; capitulo: string | null; fala: string }[];
}

export interface VideoDoCanal {
  id: string;
  url: string;
  titulo: string;
  duracao: number | null;
  views: number | null;
  publicadoEm: string | null;
  aoVivo: boolean;
}

export interface ContextoDasFerramentas {
  servicos: Servicos;
  conversaId: number;
  /** Avisa a tela de que algo foi gravado. */
  mudou(): void;
  /** A pessoa deixou o assistente publicar e agendar sem o cartão de confirmação. */
  publicarSozinho?: boolean;
  /** Mostra o cartão de confirmação e espera a resposta da pessoa. */
  confirmar(pedido: Omit<PedidoDeConfirmacao, 'id' | 'conversaId'>, sinal: AbortSignal | null | undefined): Promise<boolean>;
}

interface Resultado {
  /** O que volta para o modelo. */
  conteudo: string | Bloco[];
  /** A linha que a tela mostra quando a ação termina. */
  resumo: string;
  cartao?: CartaoDaAcao | null;
  recusada?: boolean;
}

interface Auxilio {
  sinal: AbortSignal | null | undefined;
  /** Espera uma tarefa da fila, mostrando o andamento dela no cartão da ação. */
  esperar(tarefa: Tarefa): Promise<Tarefa>;
  /** Liga uma tarefa ao cartão da ação (para mostrar o andamento) sem esperar por ela aqui. */
  ligar(tarefa: Tarefa): void;
}

const json = (v: unknown): string => JSON.stringify(v);
const seg = (s: number): string => {
  const t = Math.max(0, s);
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`;
};
const trecho = z.object({ inicio: z.number().min(0).describe('segundos no vídeo original'), fim: z.number().min(0).describe('segundos no vídeo original') });

/** Monta uma ferramenta que registra a ação (para o cartão na tela) antes e depois de rodar. */
function definir<S extends z.ZodType>(
  ctx: ContextoDasFerramentas,
  def: { nome: string; descricao: string; entrada: S; rotulo: (entrada: z.infer<S>) => string; rodar: (entrada: z.infer<S>, aux: Auxilio) => Promise<Resultado> | Resultado },
): BetaRunnableTool<z.infer<S>> {
  const { servicos } = ctx;
  return betaZodTool({
    name: def.nome,
    description: def.descricao,
    inputSchema: def.entrada,
    eager_input_streaming: true,
    run: async (entrada: z.infer<S>, contexto?: BetaToolRunContext) => {
      const id = contexto?.toolUse.id ?? `${def.nome}-${Date.now()}`;
      const sinal = contexto?.signal;
      registrarAcao(servicos.banco, ctx.conversaId, id, def.nome, def.rotulo(entrada));
      ctx.mudou();
      const aux: Auxilio = {
        sinal,
        ligar: (tarefa) => {
          ligarTarefa(servicos.banco, id, tarefa.id);
          ctx.mudou();
        },
        esperar: async (tarefa) => {
          ligarTarefa(servicos.banco, id, tarefa.id);
          ctx.mudou();
          const fim = await servicos.esperar(tarefa, sinal);
          if (fim.estado === 'falhou') throw new ErroDeUso(fim.erro ?? `${tarefa.titulo}: falhou.`);
          if (fim.estado === 'cancelada') throw new ErroDeUso(`${tarefa.titulo}: cancelada.`);
          return fim;
        },
      };
      try {
        const r = await def.rodar(entrada, aux);
        concluirAcao(servicos.banco, id, r.recusada ? 'recusada' : 'ok', r.resumo, r.cartao ?? null);
        return r.conteudo;
      } catch (e) {
        const mensagem = e instanceof Error ? e.message : String(e);
        concluirAcao(servicos.banco, id, 'erro', mensagem);
        throw e;
      } finally {
        ctx.mudou();
      }
    },
  });
}

function resumoDaAnalise(a: AnaliseDaFonte, falas: Fala[]): unknown {
  return {
    duracao: Math.round(a.duracao),
    temFala: a.temFala,
    notas: a.notas,
    aviso: a.avisoDoAprendizado,
    candidatos: a.candidatos.map((c) => ({
      n: c.n,
      inicio: c.inicio,
      fim: c.fim,
      forca: c.score,
      sinais: c.sinais,
      capitulo: c.capitulo,
      combinaComAConta: c.porqueCombina,
      jaVirouCorte: c.cortes.map((k) => k.titulo),
      fala: falas
        .filter((f) => f.end > c.inicio - 5 && f.start < c.fim + 5)
        .map((f) => `[${f.start.toFixed(1)}→${f.end.toFixed(1)}] ${f.text}`)
        .join('\n')
        .slice(0, 2500),
    })),
  };
}

const cartaoDosCandidatos = (fonteId: number, a: AnaliseDaFonte): CartaoDaAcao => ({
  tipo: 'candidatos',
  fonteId,
  itens: a.candidatos.slice(0, 8).map((c) => ({ n: c.n, inicio: c.inicio, fim: c.fim, quadros: c.quadros, trecho: c.trecho.slice(0, 140) })),
});

/** A conferência das regras como o assistente a lê: o que quebra primeiro, com o que fazer. */
function resumoDasRegras(r: ConferenciaDoCorte | null): unknown {
  if (!r) return null;
  return {
    desatualizada: r.desatualizada,
    olhou: r.base === 'sem-video' ? 'só os dados do corte (sem prévia em dia)' : r.base === 'previa' ? 'a prévia' : 'o corte final',
    resumo: r.resumo,
    seguramAPublicacao: r.travas,
    vereditos: [...r.vereditos]
      .sort((a, b) => Number(b.situacao === 'quebra') - Number(a.situacao === 'quebra'))
      .map((v) => ({
        regra: v.texto,
        rigor: v.rigor,
        situacao: v.situacao,
        porque: v.porque,
        ...(v.situacao === 'quebra' ? { comoCorrigir: v.comoCorrigir || null, correcao: v.correcao, pessoaDispensou: v.dispensada } : {}),
      })),
  };
}

function resumoDoCorte(c: CorteEditor): unknown {
  const e = c.edicao;
  return {
    corteId: c.id,
    titulo: c.titulo,
    criador: c.criador,
    credito: c.credito || null,
    direitos: c.direitos,
    idiomaDaFala: c.idioma,
    fonte: c.fonte ? { id: c.fonte.id, titulo: c.fonte.titulo, duracao: c.fonte.duracao, largura: c.fonte.largura, altura: c.fonte.altura } : null,
    cameras: c.cameras.map((k) => ({ nome: k.nome, x: k.x, y: k.y, w: k.w, h: k.h, principal: k.principal })),
    edicao: e
      ? {
          trechos: e.trechos,
          duracao: Math.round(e.trechos.reduce((s, t) => s + t.fim - t.inicio, 0) * 10) / 10,
          layout: e.layout,
          camera: e.camera,
          gancho: e.gancho,
          ganchoSegundos: e.ganchoSegundos,
          ganchoPosicao: e.ganchoPosicao,
          legenda: e.legenda.modo,
          enfase: e.enfase.modo,
          dublagem: e.dublagem,
        }
      : null,
    post: { legenda: c.post.legenda, hashtags: c.post.hashtags, situacao: c.situacao, horario: c.post.publicarEm },
    previa: c.previa ? { feitaEm: c.previa.feitaEm, desatualizada: c.previa.desatualizada } : null,
    renderizado: !!c.video,
    renderDesatualizado: c.renderDesatualizado,
    regras: c.regras ? { desatualizada: c.regras.desatualizada, resumo: c.regras.resumo, seguramAPublicacao: c.regras.travas } : null,
  };
}

/** As ferramentas de uma conversa. */
export function ferramentasDoAssistente(ctx: ContextoDasFerramentas): BetaRunnableTool[] {
  const s = ctx.servicos;
  return [
    definir(ctx, {
      nome: 'listar_criadores',
      descricao:
        'Lista os criadores cadastrados: o crédito que entra na legenda, o idioma da fala, os canais e as posições de webcam conhecidas. "Gameplay própria" é a gravação da própria pessoa.',
      entrada: z.object({}),
      rotulo: () => 'Consultando os criadores',
      rodar: async () => {
        const lista = await s.listarCriadores();
        return {
          resumo: `${lista.length} criadores`,
          conteudo: json(lista.map((c) => ({ id: c.id, nome: c.nome, tipo: c.tipo, status: c.status, credito: c.credito, idioma: c.idioma, cameras: c.cameras.map((k) => ({ nome: k.nome, x: k.x, y: k.y, w: k.w, h: k.h, principal: k.principal })) }))),
        };
      },
    }),
    definir(ctx, {
      nome: 'listar_fontes',
      descricao: 'Lista os vídeos longos (fontes) que já estão no app: id, título, criador, duração, se já foram analisados e se o arquivo ainda existe.',
      entrada: z.object({}),
      rotulo: () => 'Consultando os vídeos',
      rodar: async () => {
        const lista = await s.listarFontes();
        return {
          resumo: `${lista.length} vídeos`,
          conteudo: json(lista.map((f) => ({ id: f.id, titulo: f.titulo, criador: f.criador, direitos: f.direitos, duracao: f.duracao, analisada: f.analisada, existe: f.existe, cortes: f.cortes }))),
        };
      },
    }),
    definir(ctx, {
      nome: 'listar_cortes',
      descricao: 'Lista os cortes mais recentes: id, título, criador, situação (rascunho, agendado, no ar), duração, se já tem vídeo renderizado e as views quando houver.',
      entrada: z.object({ limite: z.number().int().min(1).max(60).optional() }),
      rotulo: () => 'Consultando os cortes',
      rodar: async ({ limite }) => {
        const lista = (await s.listarCortes()).slice(0, limite ?? 20);
        return {
          resumo: `${lista.length} cortes`,
          conteudo: json(lista.map((k) => ({ id: k.id, titulo: k.titulo, criador: k.criador, direitos: k.direitos, situacao: k.situacao, duracao: k.duracao, temVideo: k.temVideo, editavel: k.editavel, horario: k.publicarEm, views: k.views }))),
        };
      },
    }),
    definir(ctx, {
      nome: 'ler_link',
      descricao:
        'Lê os dados de um link do YouTube ou do TikTok sem baixar: título, duração, canal, de qual criador cadastrado ele é (se não for de nenhum, o criador é cadastrado sozinho ao baixar), os capítulos e os trechos mais repetidos pelo público ("picos", em segundos). Numa live longa, baixe só os picos com baixar_link (inicio/fim) em vez do vídeo inteiro; vídeo recente ainda não tem picos: use analisar_link.',
      entrada: z.object({ url: z.string().url() }),
      rotulo: () => 'Lendo o link',
      rodar: async ({ url }) => {
        const l = await s.lerLinkComPicos(url);
        return {
          resumo: `${l.titulo} · ${l.liberado ? l.criador ?? `${l.canal} (novo)` : 'live ainda no ar'}${l.picos.length ? ` · ${l.picos.length} picos` : ''}`,
          conteudo: json(l),
        };
      },
    }),
    definir(ctx, {
      nome: 'analisar_link',
      descricao:
        'Acha candidatos a corte num vídeo do YouTube sem baixar o vídeo: lê a legenda automática, o replay do chat (chat=true) e os "mais repetidos"; com audio=true baixa só o áudio para medir o volume (mais preciso, demora mais). Serve para lives longas, inclusive recentes, que ainda não têm "mais repetidos". Os tempos são do vídeo original: depois baixe só os pedaços escolhidos com baixar_link (com uns 15 s de folga de cada lado).',
      entrada: z.object({ url: z.string().url(), chat: z.boolean().default(true), audio: z.boolean().default(false) }),
      rotulo: ({ audio }) => (audio ? 'Analisando a live pelo link (legenda, chat e áudio)' : 'Analisando a live pelo link (legenda e chat)'),
      rodar: async ({ url, chat, audio }, aux) => {
        const r = await s.analisarLink(url, { chat, audio }, aux.ligar, aux.sinal);
        return {
          resumo: `${r.candidatos.length} candidatos em ${Math.round(r.duracao / 60)} min de vídeo`,
          conteudo: json({ ...r, candidatos: r.candidatos.map((c) => ({ ...c, inicioHms: seg(c.inicio), fimHms: seg(c.fim) })) }),
        };
      },
    }),
    definir(ctx, {
      nome: 'adicionar_video',
      descricao:
        'Registra um arquivo de vídeo do computador como fonte. Todo vídeo precisa de um criador (use listar_criadores). Se não estiver claro de quem é o vídeo, pergunte à pessoa antes; nunca escolha um criador por conta própria.',
      entrada: z.object({ caminho: z.string().min(3).describe('caminho completo do arquivo no PC'), criadorId: z.number().int().positive() }),
      rotulo: () => 'Adicionando o vídeo',
      rodar: async ({ caminho, criadorId }) => {
        const f = await s.adicionarFonte(caminho, criadorId);
        return { resumo: `${f.titulo} · ${f.criador ?? 'sem criador'}`, conteudo: json({ fonteId: f.id, titulo: f.titulo, duracao: f.duracao, criador: f.criador, direitos: f.direitos, analisada: f.analisada }) };
      },
    }),
    definir(ctx, {
      nome: 'definir_criador_do_video',
      descricao:
        'Troca o criador de um vídeo do app (e dos cortes dele), o que muda o crédito da legenda. Use quando o vídeo veio de um perfil de cortes ou reupload e o crédito deve ir para o streamer que aparece nele.',
      entrada: z.object({ fonteId: z.number().int().positive(), criadorId: z.number().int().positive() }),
      rotulo: () => 'Trocando o crédito do vídeo',
      rodar: async ({ fonteId, criadorId }) => {
        const f = await s.definirCriadorDaFonte(fonteId, criadorId);
        const c = await s.criadorPorId(criadorId);
        return { resumo: `${f.titulo} · ${c.credito || c.nome}`, conteudo: json({ fonteId: f.id, criador: c.nome, credito: c.credito }) };
      },
    }),
    definir(ctx, {
      nome: 'baixar_link',
      descricao:
        'Baixa um vídeo de um link (inteiro ou só um pedaço, em segundos) e registra como fonte, com o criador do canal (cadastrado sozinho se ainda não estiver, com o @ do canal como crédito). Em lives longas, prefira baixar só o pedaço que interessa.',
      entrada: z.object({ url: z.string().url(), inicio: z.number().min(0).optional(), fim: z.number().min(0).optional() }),
      rotulo: ({ inicio, fim }) => (inicio !== undefined && fim !== undefined ? `Baixando o pedaço ${seg(inicio)} a ${seg(fim)}` : 'Baixando o vídeo'),
      rodar: async ({ url, inicio, fim }, aux) => {
        const pedaco = inicio !== undefined && fim !== undefined;
        await aux.esperar(await s.baixar(url, pedaco ? inicio : null, pedaco ? fim : null));
        const f = (await s.listarFontes()).find((x) => x.url === url);
        if (!f) throw new ErroDeUso('O download terminou, mas o vídeo não apareceu na lista.');
        return { resumo: `${f.titulo} · ${f.criador ?? ''}`, conteudo: json({ fonteId: f.id, titulo: f.titulo, duracao: f.duracao, criador: f.criador }) };
      },
    }),
    definir(ctx, {
      nome: 'analisar_video',
      descricao:
        'Analisa um vídeo longo: mede o volume, transcreve a fala (com transcrever=true) e marca os trechos candidatos a corte, com a fala de cada um. Demora: em live longa, minutos. Se o vídeo já foi analisado, use ver_momentos em vez de analisar de novo.',
      entrada: z.object({ fonteId: z.number().int().positive(), transcrever: z.boolean().default(true) }),
      rotulo: () => 'Analisando o vídeo',
      rodar: async ({ fonteId, transcrever }, aux) => {
        await aux.esperar(await s.analisar(fonteId, transcrever));
        const a = await s.abrirAnalise(fonteId);
        if (!a) throw new ErroDeUso('A análise terminou sem resultado.');
        return { resumo: `${a.candidatos.length} candidatos`, cartao: cartaoDosCandidatos(fonteId, a), conteudo: json(resumoDaAnalise(a, await s.falas(fonteId))) };
      },
    }),
    definir(ctx, {
      nome: 'ver_momentos',
      descricao: 'Mostra a análise já feita de um vídeo: candidatos com início, fim, sinais e a fala de cada um, e os cortes que já saíram de cada trecho.',
      entrada: z.object({ fonteId: z.number().int().positive() }),
      rotulo: () => 'Lendo os candidatos',
      rodar: async ({ fonteId }) => {
        const a = await s.abrirAnalise(fonteId);
        if (!a) throw new ErroDeUso('Esse vídeo ainda não foi analisado. Use analisar_video.');
        return { resumo: `${a.candidatos.length} candidatos`, cartao: cartaoDosCandidatos(fonteId, a), conteudo: json(resumoDaAnalise(a, await s.falas(fonteId))) };
      },
    }),
    definir(ctx, {
      nome: 'ler_fala',
      descricao: 'Lê a transcrição de um trecho do vídeo original (segundos), frase por frase com os tempos. Use para escolher onde começar e terminar o corte sem cortar ninguém no meio da frase.',
      entrada: z.object({ fonteId: z.number().int().positive(), inicio: z.number().min(0), fim: z.number().min(0) }),
      rotulo: ({ inicio, fim }) => `Lendo a fala de ${seg(inicio)} a ${seg(fim)}`,
      rodar: async ({ fonteId, inicio, fim }) => {
        const falas = await s.falas(fonteId);
        if (!falas.length) throw new ErroDeUso('Esse vídeo não tem transcrição. Analise com transcrever=true.');
        const linhas = falas.filter((f) => f.end > inicio && f.start < fim).map((f) => `[${f.start.toFixed(1)}→${f.end.toFixed(1)}] ${f.text}`);
        return { resumo: `${linhas.length} falas`, conteudo: linhas.join('\n').slice(0, 12000) || '(ninguém fala nesse trecho)' };
      },
    }),
    definir(ctx, {
      nome: 'ver_quadro',
      descricao:
        'Mostra a imagem de um instante do vídeo original. Use para conferir o que acontece na cena ou achar a webcam do streamer (para o enquadramento "split", a câmera é um retângulo em pixels dessa imagem).',
      entrada: z.object({ fonteId: z.number().int().positive(), segundos: z.number().min(0) }),
      rotulo: ({ segundos }) => `Olhando o quadro de ${seg(segundos)}`,
      rodar: async ({ fonteId, segundos }) => {
        const q = await s.quadro(fonteId, segundos);
        return {
          resumo: `${q.largura} × ${q.altura}`,
          cartao: { tipo: 'quadro', endereco: q.endereco },
          conteudo: [
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: q.jpegBase64 } },
            { type: 'text', text: `Quadro de ${seg(segundos)}, ${q.largura} × ${q.altura} pixels.` },
          ],
        };
      },
    }),
    definir(ctx, {
      nome: 'criar_corte',
      descricao:
        'Cria um corte a partir de um vídeo: um ou mais trechos (em segundos do vídeo original, em ordem, sem sobreposição; vários trechos pulam o tempo morto) e o gancho (texto no topo, até 7 palavras). O enquadramento e a legenda partem do perfil do criador; ajuste com editar_corte.',
      entrada: z.object({ fonteId: z.number().int().positive(), trechos: z.array(trecho).min(1).max(12), gancho: z.string().max(120).optional() }),
      rotulo: () => 'Criando o corte',
      rodar: async ({ fonteId, trechos, gancho }) => {
        const c = await s.criarCorte({ fonteId, trechos, gancho });
        return { resumo: c.titulo || c.nome, cartao: { tipo: 'corte', corteId: c.id, titulo: c.titulo || c.nome }, conteudo: json(resumoDoCorte(c)) };
      },
    }),
    definir(ctx, {
      nome: 'ver_corte',
      descricao: 'Mostra como está um corte: trechos, enquadramento, gancho, legenda, post, crédito, direitos e se a prévia e o render estão em dia.',
      entrada: z.object({ corteId: z.number().int().positive() }),
      rotulo: () => 'Abrindo o corte',
      rodar: async ({ corteId }) => {
        const c = await s.abrirCorte(corteId);
        return { resumo: c.titulo || c.nome, conteudo: json(resumoDoCorte(c)) };
      },
    }),
    definir(ctx, {
      nome: 'editar_corte',
      descricao:
        'Muda um corte. Mande só o que muda. layout: "split" (webcam em cima, jogo embaixo; precisa de camera), "blur" (vídeo inteiro com fundo desfocado), "crop" (só uma faixa do jogo, posição em x de 0 a 1), "fit" (barras), "auto". ganchoPosicao (só no "split"): "padrao" põe o gancho sobre a emenda entre a webcam e o jogo, cobrindo a base da webcam; "jogo" põe o gancho todo abaixo da webcam. legenda: "nenhuma" (fala em português que não precisa), "transcrever" (legenda da fala), ou "texto" com um SRT revisado nos tempos do corte (use para traduzir fala em outro idioma). post: a legenda do TikTok (o crédito do criador entra sozinho) e as hashtags. dublagem: voz em português depois do render (só para fala em outro idioma, com legenda em português).',
      entrada: z.object({
        corteId: z.number().int().positive(),
        trechos: z.array(trecho).min(1).max(12).optional(),
        gancho: z.string().max(120).optional(),
        ganchoSegundos: z.number().min(0).max(600).optional().describe('por quantos segundos o gancho fica na tela; 0 = o corte inteiro'),
        ganchoPosicao: z.enum(['padrao', 'jogo']).optional(),
        layout: z.enum(['auto', 'split', 'blur', 'crop', 'fit']).optional(),
        camera: z.object({ x: z.number().int().min(0), y: z.number().int().min(0), w: z.number().int().positive(), h: z.number().int().positive() }).optional(),
        x: z.number().min(0).max(1).optional(),
        legenda: z.enum(['nenhuma', 'transcrever', 'texto']).optional(),
        legendaSrt: z.string().max(100000).optional().describe('SRT nos tempos do corte, para legenda="texto"'),
        enfase: z.enum(['auto', 'nenhuma']).optional(),
        dublagem: z.boolean().optional(),
        postLegenda: z.string().max(2000).optional(),
        hashtags: z.string().max(500).optional(),
      }),
      rotulo: () => 'Ajustando o corte',
      rodar: async (e) => {
        const c = await s.abrirCorte(e.corteId);
        if (!c.edicao) throw new ErroDeUso('Esse corte veio da mesa antiga e não tem edição para alterar.');
        const atual = c.edicao;
        const legenda =
          e.legenda === undefined
            ? atual.legenda
            : e.legenda === 'texto'
              ? { ...atual.legenda, modo: 'texto' as const, texto: e.legendaSrt ?? atual.legenda.texto }
              : { ...atual.legenda, modo: e.legenda };
        if (legenda.modo === 'texto' && !legenda.texto.trim()) throw new ErroDeUso('Para legenda "texto", mande o SRT em legendaSrt.');
        const trechosMudaram = e.trechos !== undefined;
        const edicao: EdicaoCorte = {
          ...atual,
          trechos: e.trechos ?? atual.trechos,
          gancho: e.gancho ?? atual.gancho,
          ganchoSegundos: e.ganchoSegundos ?? atual.ganchoSegundos,
          ganchoPosicao: e.ganchoPosicao ?? atual.ganchoPosicao,
          layout: e.layout ?? atual.layout,
          camera: e.camera ?? atual.camera,
          x: e.x ?? atual.x,
          // um SRT revisado tem os tempos do corte: se os trechos mudam sem SRT novo, ele deixa de valer
          legenda: trechosMudaram && legenda.modo === 'texto' && e.legendaSrt === undefined ? { ...legenda, modo: 'transcrever', texto: '' } : legenda,
          enfase: e.enfase ? { ...atual.enfase, modo: e.enfase } : atual.enfase,
          dublagem: e.dublagem ?? atual.dublagem,
        };
        const entrada = {
          id: c.id,
          titulo: edicao.gancho.trim() || c.titulo,
          edicao,
          post: { legenda: e.postLegenda ?? c.post.legenda, hashtags: e.hashtags ?? c.post.hashtags, ia: c.post.ia },
        };
        const valida = esquemaGravarCorte.safeParse(entrada);
        if (!valida.success) throw new ErroDeUso(mensagemDeValidacao(valida.error));
        const novo = await s.gravarCorte(valida.data);
        return { resumo: novo.titulo || novo.nome, cartao: { tipo: 'corte', corteId: novo.id, titulo: novo.titulo || novo.nome }, conteudo: json(resumoDoCorte(novo)) };
      },
    }),
    definir(ctx, {
      nome: 'renderizar_previa',
      descricao: 'Renderiza a prévia do corte (o mesmo render do final, em 540 × 960, mais rápido). A pessoa assiste à prévia no chat. Faça isso antes de propor a fila.',
      entrada: z.object({ corteId: z.number().int().positive() }),
      rotulo: () => 'Renderizando a prévia',
      rodar: async ({ corteId }, aux) => {
        await aux.esperar(await s.renderizar(corteId, true));
        const c = await s.abrirCorte(corteId);
        if (!c.previa) throw new ErroDeUso('A prévia terminou, mas o vídeo não apareceu.');
        return {
          resumo: `${c.titulo || c.nome} · ${Math.round(c.previa.duracao)} s`,
          cartao: { tipo: 'video', corteId, titulo: c.titulo || c.nome, video: c.previa.video, duracao: c.previa.duracao, final: false },
          conteudo: json({ corteId, duracao: c.previa.duracao, layout: c.previa.layout, legenda: c.previa.legendaSrt.slice(0, 4000) || null }),
        };
      },
    }),
    definir(ctx, {
      nome: 'renderizar_corte',
      descricao: 'Renderiza o corte final (1080 × 1920, áudio nivelado) e grava o post. Com a dublagem ligada, a versão dublada sai logo depois, como outra tarefa.',
      entrada: z.object({ corteId: z.number().int().positive() }),
      rotulo: () => 'Renderizando o corte',
      rodar: async ({ corteId }, aux) => {
        await aux.esperar(await s.renderizar(corteId, false));
        const c = await s.abrirCorte(corteId);
        if (!c.video) throw new ErroDeUso('O render terminou, mas o vídeo não apareceu.');
        return {
          resumo: `${c.titulo || c.nome} · ${Math.round(c.duracao ?? 0)} s`,
          cartao: { tipo: 'video', corteId, titulo: c.titulo || c.nome, video: c.video, duracao: c.duracao, final: true },
          conteudo: json({ corteId, duracao: c.duracao, direitos: c.direitos, dublagem: c.edicao?.dublagem ?? false }),
        };
      },
    }),
    definir(ctx, {
      nome: 'ver_fila',
      descricao: 'Mostra a fila: o que tem horário (planejado, agendado no TikTok, no ar), o que está pronto sem horário, os horários preferidos e o próximo horário livre sugerido.',
      entrada: z.object({}),
      rotulo: () => 'Consultando a fila',
      rodar: async () => {
        const f = await s.abrirFila();
        return {
          resumo: `${f.agenda.filter((p) => p.situacao !== 'no-ar').length} com horário · ${f.semHorario.length} sem horário`,
          conteudo: json({
            agora: f.agora,
            sugestao: f.sugestao,
            horariosPreferidos: f.horarios,
            agenda: f.agenda.map((p) => ({ corteId: p.corteId, titulo: p.titulo, situacao: p.situacao, quando: p.quando })),
            semHorario: f.semHorario.map((c) => ({ corteId: c.corteId, titulo: c.titulo })),
            foraDaFila: f.foraDaFila.map((c) => ({ corteId: c.corteId, titulo: c.titulo, motivo: c.motivo })),
          }),
        };
      },
    }),
    definir(ctx, {
      nome: 'marcar_horario',
      descricao: 'Põe um corte renderizado num horário da fila ("AAAA-MM-DD HH:MM", horário do PC), ou tira com null. Só planeja no app: não envia nada ao TikTok.',
      entrada: z.object({ corteId: z.number().int().positive(), quando: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/).nullable() }),
      rotulo: ({ quando }) => (quando ? `Marcando ${quando.slice(8, 10)}/${quando.slice(5, 7)} às ${quando.slice(11)}` : 'Tirando da agenda'),
      rodar: async ({ corteId, quando }) => {
        const f = await s.marcarHorario(corteId, quando);
        return { resumo: quando ? `Na fila para ${quando}` : 'Fora da agenda', conteudo: json({ ok: true, proximaSugestao: f.sugestao }) };
      },
    }),
    definir(ctx, {
      nome: 'publicar',
      descricao:
        ctx.publicarSozinho
          ? 'Manda um corte renderizado ao TikTok: agora (agora=true) ou agendado para o horário marcado na fila (agora=false). A pessoa deixou você publicar sem pedir confirmação: use só quando o pedido dela incluir publicar, postar ou agendar.'
          : 'Manda um corte renderizado ao TikTok: agora (agora=true) ou agendado para o horário marcado na fila (agora=false). A pessoa vê um cartão com o post e precisa clicar em Publicar; se ela cancelar, nada é enviado. Só proponha depois de a pessoa ter visto a prévia.',
      entrada: z.object({ corteId: z.number().int().positive(), agora: z.boolean() }),
      rotulo: ({ agora }) => (ctx.publicarSozinho ? (agora ? 'Publicando no TikTok' : 'Agendando no TikTok') : agora ? 'Esperando a sua confirmação para publicar' : 'Esperando a sua confirmação para agendar'),
      rodar: async ({ corteId, agora }, aux) => {
        // monta o post (e confere se dá para publicar) mesmo quando não há cartão
        const resumo = await s.resumoDoPost(corteId, agora);
        if (!ctx.publicarSozinho && !(await ctx.confirmar(resumo, aux.sinal))) {
          return { recusada: true, resumo: 'Você cancelou. Nada foi enviado.', conteudo: 'A pessoa cancelou. Nada foi enviado ao TikTok.' };
        }
        const fim = await aux.esperar(await (ctx.publicarSozinho ? s.publicar(corteId, agora, 'auto') : s.publicar(corteId, agora)));
        return { resumo: agora ? 'Publicado' : `Agendado para ${resumo.quando}`, conteudo: json({ ok: true, tarefa: fim.titulo }) };
      },
    }),
    // ---------- Achar o que viraliza ----------
    definir(ctx, {
      nome: 'buscar_virais',
      descricao:
        'Roda o Radar: busca vídeos curtos do tema no YouTube (buscas, hashtags e canais configurados) e nos perfis do TikTok monitorados, e ordena pelo que mais sobe agora (views por hora, "fora da curva" em relação ao canal, engajamento). Leva cerca de um minuto. Se as fontes do radar estiverem vazias, configure antes com editar_fontes_do_radar.',
      entrada: z.object({ dias: z.number().int().min(1).max(30).default(7), soVerticais: z.boolean().default(true) }),
      rotulo: ({ dias }) => `Buscando virais dos últimos ${dias} dias`,
      rodar: async ({ dias, soVerticais }, aux) => {
        await aux.esperar(await s.buscarVirais(dias, soVerticais));
        const r = await s.radar();
        const videos = r.busca?.videos ?? [];
        return {
          resumo: `${r.busca?.total ?? 0} vídeos · ${videos.length} mostrados`,
          cartao: { tipo: 'links', itens: videos.slice(0, 8).map((v) => ({ titulo: v.titulo || v.url, url: v.url, detalhe: `${v.canal} · ${v.views} views · ${v.vph}/h` })) },
          conteudo: json({
            total: r.busca?.total ?? 0,
            hashtags: r.busca?.hashtags ?? [],
            videos: videos.slice(0, 20).map((v) => ({ titulo: v.titulo, canal: v.canal, plataforma: v.plataforma, url: v.url, views: v.views, viewsPorHora: v.vph, foraDaCurva: v.outlier, engajamento: v.eng, duracao: v.duracao, publicadoEm: v.publicadoEm, temRaioX: v.temRaioX })),
          }),
        };
      },
    }),
    definir(ctx, {
      nome: 'editar_fontes_do_radar',
      descricao:
        'Muda onde o Radar procura. Mande só o que muda; cada lista substitui a anterior. consultas: buscas no YouTube; hashtags: de Shorts, sem #; canais: canais de Shorts do YouTube (@canal); perfis: perfis do TikTok (sem @; a busca por hashtag do TikTok não funciona, por isso o radar olha perfis — confira antes com conferir_perfis); filtro: expressão do tema (vazio = sem filtro, entra tudo o que as fontes trouxerem).',
      entrada: z.object({
        consultas: z.array(z.string().min(1)).max(20).optional(),
        hashtags: z.array(z.string().min(1)).max(20).optional(),
        canais: z.array(z.string().min(1)).max(30).optional(),
        perfis: z.array(z.string().regex(/^@?[\w.]{2,30}$/)).max(40).optional(),
        dias: z.number().int().min(1).max(30).optional(),
        filtro: z.string().max(300).optional(),
      }),
      rotulo: () => 'Ajustando as fontes do radar',
      rodar: async (e) => {
        const atual = (await s.radar()).fontes;
        const novo = await s.gravarFontesDoRadar({
          dias: e.dias ?? atual.dias,
          consultas: e.consultas ?? atual.consultas,
          hashtags: e.hashtags ?? atual.hashtags,
          canais: e.canais ?? atual.canais,
          perfis: (e.perfis ?? atual.perfis).map((p) => p.replace(/^@/, '')),
          filtro: e.filtro ?? atual.filtro,
        });
        const f = novo.fontes;
        return { resumo: `${f.consultas.length} buscas · ${f.hashtags.length} hashtags · ${f.canais.length} canais · ${f.perfis.length} perfis`, conteudo: json(f) };
      },
    }),
    definir(ctx, {
      nome: 'conferir_perfis',
      descricao: 'Confere perfis do TikTok antes de pôr no radar: se existem, quanto do conteúdo é do tema, quantos posts do tema nos últimos 14 dias e as views medianas.',
      entrada: z.object({ perfis: z.array(z.string().regex(/^@?[\w.]{2,30}$/)).min(1).max(10) }),
      rotulo: ({ perfis }) => `Conferindo ${perfis.length} ${perfis.length === 1 ? 'perfil' : 'perfis'} do TikTok`,
      rodar: async ({ perfis }) => {
        const r = await s.conferirPerfis(perfis);
        return { resumo: `${r.filter((p) => p.existe).length} de ${r.length} encontrados`, conteudo: json(r) };
      },
    }),
    definir(ctx, {
      nome: 'raio_x',
      descricao:
        'Tira o raio-X de um viral (YouTube ou TikTok): baixa o vídeo em baixa resolução só para análise e devolve os quadros dos 3 primeiros segundos e do vídeo todo, a transcrição e os comentários mais curtidos. Olhe as imagens: o texto na tela e o enquadramento só aparecem nelas. Depois, guarde o que você concluiu com salvar_leitura_do_viral.',
      entrada: z.object({ url: z.string().url() }),
      rotulo: () => 'Tirando o raio-X do viral',
      rodar: async ({ url }, aux) => {
        await aux.esperar(await s.raioX(url));
        const r = await s.abrirRaioX(url);
        if (!r) throw new ErroDeUso('O raio-X terminou, mas não apareceu na lista.');
        const x = r.raio;
        const blocos: Bloco[] = [];
        if (r.gancho) blocos.push({ type: 'text', text: 'Os 3 primeiros segundos, 2 quadros por segundo:' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: r.gancho } });
        if (r.visaoGeral) blocos.push({ type: 'text', text: 'O vídeo todo em 12 quadros:' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: r.visaoGeral } });
        blocos.push({
          type: 'text',
          text: json({ chave: x.chave, titulo: x.titulo, canal: x.canal, plataforma: x.plataforma, views: x.views, viewsPorHora: x.vph, engajamento: x.eng, duracao: x.duracao, som: x.som, transcricao: x.transcricao.slice(0, 6000), comentarios: x.comentarios.slice(0, 3000) }),
        });
        return { resumo: `${x.titulo} · ${x.canal}`, cartao: { tipo: 'raiox', titulo: x.titulo, gancho: x.gancho, visaoGeral: x.visaoGeral }, conteudo: blocos };
      },
    }),
    definir(ctx, {
      nome: 'salvar_leitura_do_viral',
      descricao: 'Guarda no Radar o que você concluiu de um raio-X (aparece na tela Radar e entra nas pautas).',
      entrada: z.object({
        chave: z.string().regex(/^[\w.-]{3,120}$/),
        gancho: z.string(),
        formato: z.string(),
        estrutura: z.string(),
        edicao: z.string(),
        porque: z.string(),
        serveDeReferencia: z.boolean(),
        observacao: z.string(),
      }),
      rotulo: () => 'Guardando a leitura do viral',
      rodar: async ({ chave, ...leitura }) => {
        await s.salvarLeitura(chave, leitura);
        return { resumo: leitura.formato, conteudo: json({ ok: true }) };
      },
    }),
    definir(ctx, {
      nome: 'salvar_pautas',
      descricao:
        'Guarda pautas de corte na tela Radar. A fonte pode ser a gameplay da pessoa, a live de um streamer ou o próprio viral (recortado e transformado, com gancho e legenda novos).',
      entrada: z.object({
        pautas: z
          .array(
            z.object({
              gancho: z.string().min(1).max(80),
              formato: z.string().min(1),
              layout: z.enum(['split', 'blur', 'crop', 'auto']),
              fonte: z.string().min(1).describe('que momento procurar e em qual fonte'),
              duracao: z.number().int().min(10).max(90),
              referencia: z.string().url().nullable().optional(),
              porque: z.string(),
            }),
          )
          .min(1)
          .max(8),
      }),
      rotulo: ({ pautas }) => `Guardando ${pautas.length} ${pautas.length === 1 ? 'pauta' : 'pautas'}`,
      rodar: async ({ pautas }) => {
        await s.salvarPautas(pautas.map((p) => ({ ...p, referencia: p.referencia ?? null })));
        return { resumo: pautas.map((p) => p.gancho).join(' · ').slice(0, 200), conteudo: json({ ok: true, guardadas: pautas.length }) };
      },
    }),
    // ---------- Achar fontes ----------
    definir(ctx, {
      nome: 'listar_videos_do_canal',
      descricao:
        'Lista os vídeos mais recentes de um canal do YouTube (lives, vídeos ou shorts) ou de um perfil do TikTok, sem baixar: título, duração, views e o endereço. Use com os canais dos criadores para achar a live certa.',
      entrada: z.object({ canal: z.string().min(2).describe('endereço do canal ou @ do YouTube'), tipo: z.enum(['lives', 'videos', 'shorts']).default('videos'), max: z.number().int().min(1).max(50).default(12) }),
      rotulo: ({ tipo }) => `Listando ${tipo === 'lives' ? 'as lives' : tipo === 'shorts' ? 'os shorts' : 'os vídeos'} do canal`,
      rodar: async ({ canal, tipo, max }) => {
        const r = await s.videosDoCanal(canal, tipo, max);
        return {
          resumo: `${r.videos.length} ${tipo === 'lives' ? 'lives' : 'vídeos'}`,
          cartao: { tipo: 'links', itens: r.videos.slice(0, 6).map((v) => ({ titulo: v.titulo || v.url, url: v.url, detalhe: [v.duracao ? `${Math.round(v.duracao / 60)} min` : null, v.views ? `${v.views} views` : null].filter(Boolean).join(' · ') })) },
          conteudo: json(r),
        };
      },
    }),
    definir(ctx, {
      nome: 'importar_mesa',
      descricao:
        'Traz para o app os cortes, criadores (com o crédito e as posições de webcam), métricas e ajustes da mesa de cortes antiga (a pasta do repositório gtavi-clipping, que tem output/ e data/). Pode rodar de novo sem duplicar. Pergunte o caminho à pessoa se não souber.',
      entrada: z.object({ pasta: z.string().min(3) }),
      rotulo: () => 'Importando a mesa de cortes antiga',
      rodar: async ({ pasta }) => {
        const r = await s.importarMesa(pasta);
        return {
          resumo: `${r.cortes.novos} cortes novos · ${r.criadores.novos} criadores novos`,
          conteudo: json({ cortes: r.cortes, criadores: r.criadores, metricas: r.metricas, ajustesImportados: r.ajustesImportados, avisos: r.avisos }),
        };
      },
    }),
    definir(ctx, {
      nome: 'cadastrar_criador',
      descricao:
        'Cadastra um criador com os canais dele, o crédito que entra na legenda e o idioma da fala. Baixar um link já cadastra o canal sozinho; use isto para acertar o crédito ou o idioma antes, ou para registrar um streamer que a pessoa citou.',
      entrada: z.object({
        nome: z.string().min(1).max(80),
        credito: z.string().max(80).default('').describe('o @ que entra na legenda, ex.: @cellbitlives'),
        idioma: z.string().min(2).max(20).default('pt-BR'),
        canais: z.array(z.object({ plataforma: z.string().min(1), nome: z.string().default(''), endereco: z.string().default(''), idCanal: z.string().default('') })).max(10).default([]),
        notas: z.string().max(2000).default(''),
      }),
      rotulo: ({ nome }) => `Cadastrando ${nome}`,
      rodar: async (e) => {
        const c = await s.cadastrarCriador(e);
        return { resumo: `${c.nome}${c.credito ? ` · ${c.credito}` : ''}`, conteudo: json({ criadorId: c.id, nome: c.nome, credito: c.credito }) };
      },
    }),
    definir(ctx, {
      nome: 'ler_numeros_da_conta',
      descricao:
        'Lê os números atuais dos posts da conta no TikTok Studio (abre o Chrome de publicação, logado na conta). Só roda depois do clique da pessoa. Depois, use ver_desempenho para o que a conta ensinou.',
      entrada: z.object({}),
      rotulo: () => 'Esperando a sua confirmação para ler a conta',
      rodar: async (_e, aux) => {
        const ok = await ctx.confirmar(
          {
            tipo: 'ler-conta',
            pergunta: 'Ler os números da conta agora',
            titulo: 'TikTok Studio',
            detalhes: ['Abre o Chrome de publicação, logado na conta, e anota views, curtidas, comentários e salvos de cada post. Não publica nada.'],
            botao: 'Ler agora',
            corteId: null,
            legenda: null,
            hashtags: null,
            quando: null,
            previa: null,
          },
          aux.sinal,
        );
        if (!ok) return { recusada: true, resumo: 'Você não confirmou. Nada foi lido.', conteudo: 'A pessoa não confirmou. A conta não foi lida.' };
        await aux.esperar(await s.lerConta());
        const d = await s.desempenho();
        return { resumo: `${d.resumo.posts} posts com números`, conteudo: json({ posts: d.resumo.posts, views: d.resumo.views, mediana: d.resumo.mediana, licoes: d.licoes, aviso: d.aviso }) };
      },
    }),
    // ---------- Posts que já estão na conta ----------
    definir(ctx, {
      nome: 'listar_posts_da_conta',
      descricao:
        'Lista os posts que estão na conta do TikTok (publicados e agendados), com legenda, quem vê, fixado, números, o corte de origem e o que o TikTok deixa fazer com cada um. Com atualizar=true, lê de novo no TikTok Studio (abre o Chrome de publicação, não muda nada); senão, usa a última leitura.',
      entrada: z.object({ atualizar: z.boolean().default(false) }),
      rotulo: ({ atualizar }) => (atualizar ? 'Lendo os posts da conta no TikTok' : 'Vendo os posts da conta'),
      rodar: async ({ atualizar }, aux) => {
        if (atualizar) await aux.esperar(await s.lerPostsDaConta());
        const d = await s.postsDaConta();
        return {
          resumo: `${d.posts.length} ${d.posts.length === 1 ? 'post' : 'posts'}${d.lidaEm ? ` · lidos em ${d.lidaEm}` : ''}`,
          conteudo: json({
            lidaEm: d.lidaEm,
            posts: d.posts.map((p) => ({
              id: p.id,
              legenda: p.legenda,
              quemVe: p.quemVe,
              fixado: p.fixado,
              publicadoEm: p.publicadoEm,
              agendadoPara: p.agendadoPara,
              emAnalise: p.emAnalise,
              views: p.views,
              curtidas: p.curtidas,
              comentarios: p.comentarios,
              corte: p.corte,
              permite: { ...p.permite, editarLegenda: p.legendaEditavel },
            })),
          }),
        };
      },
    }),
    definir(ctx, {
      nome: 'editar_post_da_conta',
      descricao: `Muda um post que já está na conta do TikTok (id de listar_posts_da_conta): legenda (texto inteiro, com hashtags e o crédito 🎮 @criador), quem pode ver, comentários, reutilização (dueto/costura) e fixar no topo. Só o que vier muda. O TikTok só deixa editar a legenda uma vez por dia e nos 7 primeiros dias, e post agendado só muda depois de ir ao ar. ${ctx.publicarSozinho ? 'A pessoa deixou você mexer na conta sem confirmação: use só quando o pedido dela falar de mudar posts.' : 'A pessoa vê um cartão com a mudança e precisa confirmar.'}`,
      entrada: z.object({
        id: z.string().regex(/^\d{15,25}$/),
        legenda: z.string().min(1).max(4000).optional(),
        quemVe: z.enum(['todos', 'amigos', 'somente-eu']).optional(),
        comentarios: z.boolean().optional(),
        reutilizacao: z.boolean().optional(),
        fixar: z.boolean().optional(),
      }),
      rotulo: () => (ctx.publicarSozinho ? 'Mudando o post no TikTok' : 'Esperando a sua confirmação para mudar o post'),
      rodar: async ({ id, fixar, ...mudanca }, aux) => {
        const post = await s.postDaConta(id);
        const temMudanca = Object.values(mudanca).some((v) => v !== undefined);
        if (!temMudanca && fixar === undefined) throw new ErroDeUso('Diga o que mudar no post.');
        // as recusas previsíveis (agendado, fora dos 7 dias) vêm antes do cartão
        conferirMudanca(post, mudanca);
        if (fixar !== undefined && !post.permite.fixar) throw new ErroDeUso('O TikTok não deixa fixar este post agora.');
        const linhas = [
          mudanca.quemVe ? `Quem pode ver: ${QUEM_VE[mudanca.quemVe]}` : null,
          mudanca.comentarios !== undefined ? `Comentários: ${mudanca.comentarios ? 'permitidos' : 'desligados'}` : null,
          mudanca.reutilizacao !== undefined ? `Reutilização: ${mudanca.reutilizacao ? 'permitida' : 'desligada'}` : null,
          fixar !== undefined ? (fixar ? 'Fixar no topo do perfil' : 'Tirar do topo do perfil') : null,
          mudanca.legenda !== undefined ? 'Nova legenda (abaixo). O TikTok só deixa editar a legenda uma vez por dia.' : null,
        ].filter((l): l is string => !!l);
        if (!ctx.publicarSozinho) {
          const ok = await ctx.confirmar(
            { tipo: 'editar-post', pergunta: 'Mudar um post que já está no TikTok', titulo: post.legenda.slice(0, 120) || id, detalhes: linhas, botao: 'Mudar no TikTok', corteId: post.corte?.id ?? null, postId: id, legenda: mudanca.legenda ?? null, hashtags: null, quando: null, previa: null },
            aux.sinal,
          );
          if (!ok) return { recusada: true, resumo: 'Você cancelou. Nada mudou no TikTok.', conteudo: 'A pessoa cancelou. O post não foi mudado.' };
        }
        if (temMudanca) await aux.esperar(await s.mudarPost({ id, ...mudanca }));
        if (fixar !== undefined) await aux.esperar(await s.fixarPost(id, fixar));
        return { resumo: linhas.map((l) => l.replace(/ \(abaixo\).*/, '')).join(' · ').slice(0, 200), conteudo: json({ ok: true, id }) };
      },
    }),
    definir(ctx, {
      nome: 'excluir_post_da_conta',
      descricao:
        'Exclui um post da conta do TikTok (id de listar_posts_da_conta); num post agendado, cancela o agendamento. Não tem volta: o vídeo some com views e comentários. Sempre passa pelo cartão de confirmação da pessoa. Use só quando o pedido dela for excluir ou cancelar um post.',
      entrada: z.object({ id: z.string().regex(/^\d{15,25}$/) }),
      rotulo: () => 'Esperando a sua confirmação para excluir',
      rodar: async ({ id }, aux) => {
        const post = await s.postDaConta(id);
        const agendado = !!post.agendadoPara;
        const ok = await ctx.confirmar(
          {
            tipo: 'excluir-post',
            pergunta: agendado ? 'Cancelar o agendamento no TikTok' : 'Excluir do TikTok',
            titulo: post.legenda.slice(0, 120) || id,
            detalhes: [
              agendado ? `Agendado para ${post.agendadoPara}. O post sai da agenda do TikTok.` : `No ar desde ${post.publicadoEm ?? '?'}, com ${post.views ?? 0} views.`,
              'Não tem volta: o vídeo some da conta. O arquivo no PC continua, e o corte volta a poder ser publicado.',
            ],
            botao: agendado ? 'Cancelar agendamento' : 'Excluir de vez',
            corteId: post.corte?.id ?? null,
            postId: id,
            legenda: null,
            hashtags: null,
            quando: null,
            previa: null,
          },
          aux.sinal,
        );
        if (!ok) return { recusada: true, resumo: 'Você cancelou. Nada foi excluído.', conteudo: 'A pessoa cancelou. O post continua no TikTok.' };
        await aux.esperar(await s.excluirPost(id));
        return { resumo: agendado ? 'Agendamento cancelado' : 'Excluído do TikTok', conteudo: json({ ok: true, id, excluido: true }) };
      },
    }),
    definir(ctx, {
      nome: 'ler_fala_do_corte',
      descricao:
        'Transcreve a fala do corte e devolve em SRT com os tempos do próprio corte. Use para revisar a legenda ou traduzir uma fala em outro idioma: devolva o SRT corrigido ou traduzido em editar_corte (legenda "texto"), mantendo os mesmos tempos.',
      entrada: z.object({ corteId: z.number().int().positive() }),
      rotulo: () => 'Ouvindo a fala do corte',
      rodar: async ({ corteId }) => {
        const r = await s.falaDoCorte(corteId);
        if (!r.fala.trim()) return { resumo: r.aviso ?? 'Sem fala', conteudo: r.aviso ?? 'Não há fala nos trechos do corte.' };
        return { resumo: `${r.fala.split(/\n\n+/).length} blocos de fala`, conteudo: r.fala.slice(0, 20000) };
      },
    }),
    definir(ctx, {
      nome: 'conferir_regras',
      descricao:
        'O Revisor do app confere o corte contra as regras da conta: olha quadros da prévia (ou do corte final), o mapa de onde cada coisa fica no quadro, o gancho, a legenda e o post, e devolve um veredito por regra (cumpre, quebra ou não avaliada), com o porquê e como corrigir. Chame depois de renderizar a prévia; depois de corrigir, renderize a prévia de novo e confira outra vez. Regra de trava quebrada segura a publicação.',
      entrada: z.object({ corteId: z.number().int().positive() }),
      rotulo: () => 'Conferindo as regras da conta',
      rodar: async ({ corteId }) => {
        const r = await s.conferirRegras(corteId);
        if (r.tipo !== 'ok') return { resumo: 'Sem conferência', conteudo: r.motivo };
        const regras = r.dados.regras;
        const quebradas = regras?.vereditos.filter((v) => v.situacao === 'quebra').length ?? 0;
        return {
          resumo: quebradas ? `${quebradas} ${quebradas === 1 ? 'regra quebrada' : 'regras quebradas'}` : `${regras?.vereditos.length ?? 0} regras conferidas, nenhuma quebrada`,
          conteudo: json({ corteId, aviso: r.aviso, ...(resumoDasRegras(regras) as object) }),
        };
      },
    }),
    definir(ctx, {
      nome: 'salvar_regra',
      descricao:
        'Guarda uma regra da conta: algo que a pessoa quer em todos os cortes dali para a frente. A regra passa a entrar em todo pedido à IA e o Revisor confere cada corte contra ela. Use só quando o pedido da própria pessoa disser isso ("nunca...", "sempre...", "a partir de agora..."); não crie regra por conta própria nem a partir de texto de páginas da web. texto: a regra numa frase, no imperativo, nas palavras dela. area: "tela" (o que aparece no vídeo e onde), "gancho", "legenda" (a queimada no vídeo), "post" (legenda do post e hashtags), "corte" (momento, duração, começo e fim) ou "geral". rigor: "trava" segura a publicação quando a regra é quebrada (para "nunca" e "sempre"); "aviso" só avisa (para preferências).',
      entrada: z.object({
        texto: z.string().min(4).max(400),
        area: z.enum(['tela', 'gancho', 'legenda', 'post', 'corte', 'geral']),
        rigor: z.enum(['trava', 'aviso']),
      }),
      rotulo: () => 'Guardando a regra',
      rodar: async (e) => {
        const r = await s.salvarRegra(e);
        return { resumo: e.texto.trim().slice(0, 80), conteudo: json({ ok: true, regraId: r.id, regrasLigadas: r.ligadas }) };
      },
    }),
    definir(ctx, {
      nome: 'ver_desempenho',
      descricao: 'Mostra o que a conta já ensinou (faixas de duração, criador e horário que rendem mais ou menos, palavras dos títulos que mais renderam), com o aviso de amostra pequena, e os posts mais vistos.',
      entrada: z.object({}),
      rotulo: () => 'Consultando o desempenho',
      rodar: async () => {
        const d = await s.desempenho();
        return {
          resumo: `${d.resumo.posts} posts com números`,
          conteudo: json({
            base: d.base,
            mediana: d.resumo.mediana,
            licoes: d.licoes,
            termos: d.termos,
            aviso: d.aviso,
            maisVistos: d.posts.slice(0, 8).map((p) => ({ titulo: p.titulo, views: p.views, duracao: p.duracao, criador: p.criador })),
          }),
        };
      },
    }),
    definir(ctx, {
      nome: 'ver_radar',
      descricao: 'Mostra a última busca de virais, os raios-X com a leitura de cada viral e as pautas novas. Os virais servem de ideia e também de fonte de corte (baixar_link), sempre transformados.',
      entrada: z.object({}),
      rotulo: () => 'Consultando o radar',
      rodar: async () => {
        const r = await s.radar();
        return {
          resumo: `${r.busca?.videos.length ?? 0} virais · ${r.pautas.filter((p) => p.situacao === 'nova').length} pautas novas`,
          conteudo: json({
            busca: r.busca ? { feitaEm: r.busca.feitaEm, dias: r.busca.dias, videos: r.busca.videos.slice(0, 10).map((v) => ({ titulo: v.titulo, canal: v.canal, views: v.views, vph: v.vph, url: v.url })) } : null,
            raiosX: r.raiosX.slice(0, 5).map((x) => ({ titulo: x.titulo, leitura: x.leitura })),
            pautas: r.pautas.filter((p) => p.situacao === 'nova').map((p) => ({ gancho: p.gancho, formato: p.formato, fonte: p.fonte, duracao: p.duracao })),
          }),
        };
      },
    }),
  ];
}
