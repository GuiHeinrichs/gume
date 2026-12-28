// Contrato entre a interface e o processo principal. Todo canal novo entra aqui primeiro:
// a ponte (preload), os tratadores (main) e as chamadas (renderer) são tipados a partir deste arquivo.
import type { EntradaCamera, EntradaCriador, EntradaGravarCorte, EntradaNovoCorte, EntradaRegra } from './esquemas';
import type {
  AjustesDaLimpeza,
  AjustesDoAssistente,
  AjustesFerramentas,
  AnaliseDaFonte,
  CameraAchada,
  Conversa,
  ConversaAberta,
  CorteEditor,
  Criador,
  MudancaNoPost,
  PostsDaConta,
  Tema,
  Desempenho,
  EstadoDaConta,
  EstadoIa,
  EstadoInicial,
  EventoDoAssistente,
  Fila,
  Fonte,
  FontesDoRadar,
  GanchoSugerido,
  LegendaRevisada,
  LinhaCorte,
  LinkLido,
  ListaDaLimpeza,
  ModoDeEnvio,
  Pauta,
  PerfilConferido,
  Radar,
  RaioX,
  SituacaoDaPauta,
  PostSugerido,
  PainelDaLimpeza,
  PainelDeRegras,
  RegraEntendida,
  ResumoHoje,
  ResumoImportacao,
  Sugestao,
  Tarefa,
  TesteIa,
  UsoIa,
} from './tipos';

export interface InfoApp {
  nome: string;
  versao: string;
  electron: string;
  chrome: string;
  node: string;
  empacotado: boolean;
  /** Versão do SQLite embutido, ou null se `node:sqlite` não estiver disponível. */
  sqlite: string | null;
  /** Onde o app guarda o próprio perfil (cache da interface, preferências). */
  pastaPerfil: string;
}

export interface ItemDiagnostico {
  nome: string;
  /** Para que o app usa esta ferramenta. */
  uso: string;
  caminho: string | null;
  /** Mensagem pronta para a pessoa quando a ferramenta não foi encontrada. */
  problema: string | null;
  /** O app faz tudo sem ela, menos um recurso à parte (a dublagem). */
  opcional: boolean;
  /** O app sabe instalar sozinho. */
  instalavel: boolean;
}

export interface DiagnosticoMotor {
  itens: ItemDiagnostico[];
}

interface C<P, R> {
  pedido: P;
  resposta: R;
}

export interface Contrato {
  'app:info': C<void, InfoApp>;
  /** Aparência do app (fica no perfil, vale antes da pasta de trabalho). */
  'tema:ler': C<void, Tema>;
  'tema:gravar': C<{ tema: Tema }, Tema>;
  'inicio:estado': C<void, EstadoInicial>;
  /** Abre o seletor do sistema. Devolve null se a pessoa cancelar. */
  'sistema:escolher': C<{ tipo: 'pasta' | 'executavel' | 'arquivo'; titulo?: string }, string | null>;
  /** Define (e cria, se preciso) a pasta de trabalho e abre o banco dela. */
  'pasta:definir': C<{ pasta: string }, EstadoInicial>;

  'motor:diagnostico': C<void, DiagnosticoMotor>;
  /** Põe na fila a instalação das ferramentas que faltam. */
  'motor:instalar': C<void, Tarefa>;
  'ajustes:ferramentas': C<void, AjustesFerramentas>;
  'ajustes:gravarFerramentas': C<AjustesFerramentas, AjustesFerramentas>;

  'ia:estado': C<void, EstadoIa>;
  'ia:definirChave': C<{ chave: string }, EstadoIa>;
  'ia:removerChave': C<void, EstadoIa>;
  'ia:definirModelo': C<{ modelo: string }, EstadoIa>;
  'ia:testar': C<void, TesteIa>;

  'criadores:listar': C<void, Criador[]>;
  'criadores:gravar': C<EntradaCriador, Criador>;
  'criadores:remover': C<number, null>;
  'cameras:gravar': C<EntradaCamera, Criador>;
  'cameras:remover': C<number, null>;

  'importar:mesa': C<{ pasta: string }, ResumoImportacao>;
  'hoje:resumo': C<void, ResumoHoje>;

  'fontes:listar': C<void, Fonte[]>;
  /** Registra um arquivo de vídeo como fonte. O arquivo fica onde está. */
  'fontes:adicionar': C<{ caminho: string; criadorId: number }, Fonte>;
  'fontes:definirCriador': C<{ id: number; criadorId: number }, Fonte>;
  /** Tira a fonte do app (o arquivo continua no disco). */
  'fontes:remover': C<number, null>;
  /** Extrai um quadro da fonte, no sistema de coordenadas da câmera. */
  'fontes:quadro': C<{ fonteId: number; t: number }, QuadroDaFonte>;

  'cortes:listar': C<void, LinhaCorte[]>;
  'cortes:criar': C<EntradaNovoCorte, CorteEditor>;
  'cortes:abrir': C<number, CorteEditor>;
  'cortes:gravar': C<EntradaGravarCorte, CorteEditor>;
  /** Tira o corte do app (os arquivos continuam no disco). */
  'cortes:remover': C<number, null>;
  /** Põe na fila de tarefas a prévia de verdade (rascunho em 540 × 960). */
  'cortes:previa': C<number, Tarefa>;
  /** Põe na fila de tarefas o render final. */
  'cortes:renderizar': C<number, Tarefa>;

  /** Três ganchos para o corte, a partir do que é dito nos trechos. */
  'ia:sugerirGancho': C<number, Sugestao<GanchoSugerido[]>>;
  'ia:sugerirPost': C<number, Sugestao<PostSugerido>>;
  /** Corrige (ou traduz) a legenda do corte mantendo os tempos. */
  'ia:revisarLegenda': C<{ corteId: number; texto: string; traduzir: boolean }, Sugestao<LegendaRevisada>>;
  /** Procura a webcam num quadro da fonte. Devolve também o quadro, para conferir. */
  'ia:acharCamera': C<{ fonteId: number; t: number }, Sugestao<CameraAchada> & { quadro: QuadroDaFonte | null }>;
  'ia:uso': C<void, UsoIa>;
  /** Sobre o que é a conta, nas palavras da pessoa: entra no contexto das sugestões. */
  'conta:ler': C<void, { sobre: string }>;
  'conta:gravar': C<{ sobre: string }, { sobre: string }>;

  /** Lê o link e diz de quem é o canal. Só canal de criador liberado pode ser baixado. */
  'fontes:lerLink': C<{ url: string }, LinkLido>;
  /** Baixa o vídeo (ou só um pedaço) de um criador liberado e registra como fonte. */
  'fontes:baixar': C<{ url: string; inicio: number | null; fim: number | null }, Tarefa>;

  /** A análise guardada de uma fonte, ou null se ela ainda não foi analisada. */
  'momentos:abrir': C<number, AnaliseDaFonte | null>;
  /** Põe na fila a análise: volume, fala (se pedida) e candidatos. */
  'momentos:analisar': C<{ fonteId: number; transcrever: boolean }, Tarefa>;
  /** A IA lê os candidatos e diz quais valem corte e onde cortar. */
  'ia:sugerirMomentos': C<number, Sugestao<AnaliseDaFonte>>;

  'fila:abrir': C<void, Fila>;
  /** Põe o corte num horário ("AAAA-MM-DD HH:MM") ou tira da fila (null). Criador pendente não entra. */
  'fila:marcar': C<{ corteId: number; quando: string | null }, Fila>;
  'fila:preferencias': C<{ horarios: string[]; modo: ModoDeEnvio }, Fila>;
  /** O que impede o corte de ser publicado. Lista vazia = pode ir. */
  'fila:conferir': C<number, string[]>;
  /** Manda o corte ao TikTok: agenda para o horário planejado ou, com `agora`, publica já. */
  'fila:enviar': C<{ corteId: number; agora: boolean }, Tarefa>;
  /** Manda ao TikTok todos os planejados que já cabem na janela de agendamento. */
  'fila:enviarPlanejados': C<void, Tarefa[]>;
  /** Acerto à mão: marcar como publicado, ou devolver para a fila. */
  'fila:situacao': C<{ corteId: number; situacao: 'postado' | 'rascunho' }, Fila>;
  /** Confere se a conta do TikTok está conectada (abre o Chrome de publicação). */
  'tiktok:estado': C<void, EstadoDaConta>;
  'tiktok:entrar': C<void, Tarefa>;

  'desempenho:abrir': C<void, Desempenho>;
  /** Lê os números de todos os posts da conta. */
  'desempenho:coletar': C<void, Tarefa>;
  'desempenho:automatica': C<{ ligada: boolean }, Desempenho>;

  /** Os posts da conta do TikTok, como na última leitura (não abre o Chrome). */
  'posts:abrir': C<void, PostsDaConta>;
  /** Lê de novo a lista de posts no TikTok Studio (tarefa). */
  'posts:atualizar': C<void, Tarefa>;
  /** Edita um post já publicado: legenda, quem vê, comentários, reutilização (tarefa). */
  'posts:editar': C<MudancaNoPost, Tarefa>;
  'posts:fixar': C<{ id: string; fixar: boolean }, Tarefa>;
  /** Exclui o post da conta do TikTok. Não tem volta (tarefa). */
  'posts:excluir': C<{ id: string }, Tarefa>;

  'radar:abrir': C<void, Radar>;
  /** Busca os virais no YouTube e nos perfis do TikTok monitorados. */
  'radar:buscar': C<{ dias: number; vertical: boolean }, Tarefa>;
  /** Raio-X de um viral: quadros do gancho e do vídeo todo, transcrição e comentários. */
  'radar:raioX': C<{ url: string }, Tarefa>;
  'radar:removerRaioX': C<string, Radar>;
  'radar:fontes': C<FontesDoRadar, Radar>;
  /** Confere perfis do TikTok antes de monitorar: existem? postam o tema da conta? */
  'radar:conferirPerfis': C<{ perfis: string[] }, PerfilConferido[]>;
  /** A IA lê o raio-X: gancho, formato, estrutura, edição e por que viralizou. */
  'ia:lerViral': C<string, Sugestao<RaioX>>;
  /** A IA transforma os virais estudados em pautas para cortes da conta. */
  'ia:sugerirPautas': C<void, Sugestao<Pauta[]>>;
  'pautas:marcar': C<{ id: number; situacao: SituacaoDaPauta }, Radar>;
  /** Abre um link do YouTube ou do TikTok no navegador do sistema. */
  'sistema:abrirLink': C<{ url: string }, null>;
  /** Dubla em pt-BR o corte renderizado (a legenda do corte é o roteiro). */
  'cortes:dublar': C<number, Tarefa>;

  /** As regras da conta: a IA segue em toda sugestão e o Revisor confere em cada corte. */
  'regras:abrir': C<void, PainelDeRegras>;
  'regras:gravar': C<EntradaRegra, PainelDeRegras>;
  'regras:remover': C<number, PainelDeRegras>;
  /** Liga ou desliga a conferência sozinha depois de cada prévia. */
  'regras:automatica': C<{ ligada: boolean }, PainelDeRegras>;
  /** A IA lê uma regra escrita à mão livre e diz como entendeu e como vai conferir. */
  'ia:entenderRegra': C<{ texto: string }, Sugestao<RegraEntendida>>;
  /** O Revisor confere o corte contra as regras (com `forcar`, mesmo que já esteja conferido). */
  'regras:conferir': C<{ corteId: number; forcar: boolean }, Sugestao<CorteEditor>>;
  /** Seguir mesmo assim: a regra quebrada deixa de segurar este corte (ou volta a segurar). */
  'regras:dispensar': C<{ corteId: number; regraId: number; dispensada: boolean }, CorteEditor>;

  'assistente:conversas': C<void, Conversa[]>;
  'assistente:nova': C<void, Conversa>;
  'assistente:abrir': C<number, ConversaAberta>;
  /** Manda um pedido ao assistente. Devolve na hora; o resto chega pelo evento assistente:mudou. */
  'assistente:enviar': C<{ conversaId: number; texto: string }, null>;
  'assistente:parar': C<number, null>;
  /** Responde a um pedido de confirmação do assistente (publicar). */
  'assistente:responder': C<{ pedidoId: string; aprovado: boolean }, null>;
  /** Apaga a conversa deste PC. */
  'assistente:remover': C<number, null>;
  'assistente:ajustes': C<void, AjustesDoAssistente>;
  'assistente:gravarAjustes': C<AjustesDoAssistente, AjustesDoAssistente>;

  /** Espaço em disco: os ajustes da limpeza e o que ela fez por último. */
  'limpeza:abrir': C<void, PainelDaLimpeza>;
  'limpeza:gravar': C<AjustesDaLimpeza, PainelDaLimpeza>;
  /** O que sairia com os ajustes atuais. Não apaga nada; ver a lista libera o automático. */
  'limpeza:conferir': C<void, ListaDaLimpeza>;
  'limpeza:manter': C<{ corteId: number; manter: boolean }, null>;
  /** Apaga de vez os vídeos escolhidos na lista, pela fila de tarefas. */
  'limpeza:limpar': C<{ cortes: number[]; fontes: number[] }, Tarefa>;

  'tarefas:listar': C<void, Tarefa[]>;
  'tarefas:cancelar': C<number, null>;
}

export interface QuadroDaFonte {
  endereco: string;
  largura: number;
  altura: number;
}

/** O que o processo principal avisa à interface sem ela pedir. */
export interface Eventos {
  /** Uma tarefa entrou na fila, andou, terminou, falhou ou foi cancelada. */
  'tarefas:mudou': Tarefa;
  /** O assistente escreveu, gravou algo ou terminou. */
  'assistente:mudou': EventoDoAssistente;
  /** O Revisor terminou de conferir um corte. */
  'regras:mudou': { corteId: number };
}
export type Evento = keyof Eventos;
export const EVENTOS = ['tarefas:mudou', 'assistente:mudou', 'regras:mudou'] as const satisfies readonly Evento[];
/** Canal único por onde os eventos viajam até a ponte. */
export const CANAL_DE_EVENTOS = 'gume:evento';

export type Canal = keyof Contrato;
export type Pedido<K extends Canal> = Contrato[K]['pedido'];
export type Resposta<K extends Canal> = Contrato[K]['resposta'];

/** Lista usada pela ponte para recusar qualquer canal fora do contrato. */
export const CANAIS = [
  'app:info',
  'tema:ler',
  'tema:gravar',
  'inicio:estado',
  'sistema:escolher',
  'pasta:definir',
  'motor:diagnostico',
  'motor:instalar',
  'ajustes:ferramentas',
  'ajustes:gravarFerramentas',
  'ia:estado',
  'ia:definirChave',
  'ia:removerChave',
  'ia:definirModelo',
  'ia:testar',
  'criadores:listar',
  'criadores:gravar',
  'criadores:remover',
  'cameras:gravar',
  'cameras:remover',
  'importar:mesa',
  'hoje:resumo',
  'fontes:listar',
  'fontes:adicionar',
  'fontes:definirCriador',
  'fontes:remover',
  'fontes:quadro',
  'cortes:listar',
  'cortes:criar',
  'cortes:abrir',
  'cortes:gravar',
  'cortes:remover',
  'cortes:previa',
  'cortes:renderizar',
  'ia:sugerirGancho',
  'ia:sugerirPost',
  'ia:revisarLegenda',
  'ia:acharCamera',
  'ia:uso',
  'conta:ler',
  'conta:gravar',
  'fontes:lerLink',
  'fontes:baixar',
  'momentos:abrir',
  'momentos:analisar',
  'ia:sugerirMomentos',
  'fila:abrir',
  'fila:marcar',
  'fila:preferencias',
  'fila:conferir',
  'fila:enviar',
  'fila:enviarPlanejados',
  'fila:situacao',
  'tiktok:estado',
  'tiktok:entrar',
  'desempenho:abrir',
  'desempenho:coletar',
  'desempenho:automatica',
  'posts:abrir',
  'posts:atualizar',
  'posts:editar',
  'posts:fixar',
  'posts:excluir',
  'radar:abrir',
  'radar:buscar',
  'radar:raioX',
  'radar:removerRaioX',
  'radar:fontes',
  'radar:conferirPerfis',
  'ia:lerViral',
  'ia:sugerirPautas',
  'pautas:marcar',
  'sistema:abrirLink',
  'cortes:dublar',
  'regras:abrir',
  'regras:gravar',
  'regras:remover',
  'regras:automatica',
  'ia:entenderRegra',
  'regras:conferir',
  'regras:dispensar',
  'assistente:conversas',
  'assistente:nova',
  'assistente:abrir',
  'assistente:enviar',
  'assistente:parar',
  'assistente:responder',
  'assistente:remover',
  'assistente:ajustes',
  'assistente:gravarAjustes',
  'limpeza:abrir',
  'limpeza:gravar',
  'limpeza:conferir',
  'limpeza:manter',
  'limpeza:limpar',
  'tarefas:listar',
  'tarefas:cancelar',
] as const satisfies readonly Canal[];

/** Falha de compilação se algum canal do contrato ficar fora da lista acima. */
export const LISTA_COMPLETA: Exclude<Canal, (typeof CANAIS)[number]> extends never ? true : never = true;

export type Argumentos<K extends Canal> = Pedido<K> extends void ? [] : [pedido: Pedido<K>];

/** O que a interface enxerga em `window.gume`. */
export interface PonteGume {
  chamar<K extends Canal>(canal: K, ...pedido: Argumentos<K>): Promise<Resposta<K>>;
  /** Escuta um evento do processo principal. Devolve a função que para de escutar. */
  aoEvento<E extends Evento>(evento: E, tratador: (dados: Eventos[E]) => void): () => void;
}

/** Erro que atravessa o IPC com mensagem pronta para mostrar. */
export interface FalhaIpc {
  mensagem: string;
  /** true quando é um erro previsto (ferramenta que falta, uso incorreto), não um defeito. */
  esperado: boolean;
}

/** Formato em que toda resposta viaja do processo principal até a ponte. */
export type Envelope<T> = { ok: true; valor: T } | { ok: false; falha: FalhaIpc };
