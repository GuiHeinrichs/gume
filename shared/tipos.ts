// Formas dos dados que atravessam o IPC. O que entra pela interface é validado em shared/esquemas.ts.

export type StatusCriador = 'liberado' | 'pendente';
export type TipoCriador = 'proprio' | 'terceiro';

export interface CanalCriador {
  plataforma: string;
  nome: string;
  endereco: string;
  /** Identificador do canal na plataforma, quando conhecido (é o que liga um link ao criador). */
  idCanal: string;
}

export interface PerfilCamera {
  id: number;
  criadorId: number;
  nome: string;
  /** Retângulo da webcam no quadro original, em pixels do quadro de referência. */
  x: number;
  y: number;
  w: number;
  h: number;
  larguraRef: number;
  alturaRef: number;
  principal: boolean;
}

export interface Criador {
  id: number;
  nome: string;
  tipo: TipoCriador;
  status: StatusCriador;
  /** Texto que entra sozinho na legenda do post, depois de "🎮". */
  credito: string;
  /** Idioma da fala: "pt-BR", "en"... Decide se o corte pede legenda traduzida. */
  idioma: string;
  /** Prefixos usados no nome dos cortes antigos, para ligar corte e criador na importação. */
  apelidos: string[];
  canais: CanalCriador[];
  /** Como a permissão foi dada, nas suas palavras. */
  permissao: string;
  permissaoEm: string | null;
  /** Link ou arquivo que comprova a permissão. */
  comprovante: string;
  notas: string;
  cameras: PerfilCamera[];
  /** Quantos cortes apontam para este criador. */
  cortes: number;
  /** Sempre 0: não há mais trava de permissão (o campo fica para a tela antiga). */
  cortesForaDaFila: number;
}

/** rascunho: ainda não enviado ao TikTok · agendado: enviado, com horário à frente · no-ar: publicado. */
export type SituacaoCorte = 'rascunho' | 'agendado' | 'no-ar';
export type DireitosCorte = 'ok' | 'pendente' | 'sem-criador';

export interface LinhaCorte {
  id: number;
  titulo: string;
  nome: string;
  data: string;
  criador: string | null;
  direitos: DireitosCorte;
  duracao: number | null;
  layout: string | null;
  situacao: SituacaoCorte;
  /** "AAAA-MM-DD HH:MM" no horário local, quando há horário. */
  publicarEm: string | null;
  views: number | null;
  curtidas: number | null;
  /** Endereço da miniatura (protocolo gume-media), quando o corte tem prévia. */
  previa: string | null;
  /** false enquanto o corte só existe como edição, sem vídeo renderizado. */
  temVideo: boolean;
  /** true quando o corte foi feito no app e pode ser reaberto no editor. */
  editavel: boolean;
}

export interface ResumoHoje {
  contagens: {
    cortes: number;
    prontosSemHorario: number;
    /** Cortes começados no editor que ainda não foram renderizados. */
    emEdicao: number;
    naFila: number;
    noAr: number;
    foraDaFila: number;
    criadoresPendentes: number;
  };
  /** Próximos horários: agendados à frente e rascunhos com horário marcado. */
  proximos: LinhaCorte[];
  maisVistos: LinhaCorte[];
  /** Data da leitura de desempenho mais recente. */
  ultimaColeta: string | null;
}

export interface ResumoImportacao {
  origem: string;
  cortes: { novos: number; atualizados: number; semCriador: number };
  criadores: { novos: number; jaExistiam: number };
  metricas: { leituras: number; linhas: number; postsSemPar: number };
  /** true se os ajustes do motor vieram do config.json; false se o app já tinha os seus. */
  ajustesImportados: boolean;
  avisos: string[];
}

/** Caminhos e opções das ferramentas externas. Texto vazio = não configurado (ou busca automática). */
export interface AjustesFerramentas {
  ffmpeg: string;
  ffprobe: string;
  ytdlp: string;
  whisperPython: string;
  whisperModelos: string;
  whisperPasta: string;
  whisperModelo: string;
  dublagemPython: string;
  dublagemPasta: string;
  chrome: string;
  chromePerfil: string;
  chromePorta: number;
  youtubeCookies: string;
}

export interface EstadoIa {
  /** false quando o sistema não oferece armazenamento cifrado; a chave não é gravada nesse caso. */
  cifraDisponivel: boolean;
  temChave: boolean;
  /** Últimos 4 caracteres da chave, para reconhecer qual está guardada. */
  final: string | null;
  modelo: string;
  modelos: { id: string; nome: string }[];
}

export interface TesteIa {
  ok: boolean;
  mensagem: string;
}

export interface EstadoInicial {
  /** null enquanto a pessoa não escolheu onde o app guarda os dados. */
  pastaTrabalho: string | null;
  sugestaoPasta: string;
  /** Pasta da mesa de cortes antiga, quando o app roda de dentro dela. */
  sugestaoImportacao: string | null;
}

// ---------- Tarefas longas (render, transcrição, publicação...) ----------

/** Aparência: seguir o Windows, ou sempre claro ou escuro. */
export type Tema = 'sistema' | 'claro' | 'escuro';

export type EstadoTarefa = 'fila' | 'rodando' | 'concluida' | 'falhou' | 'cancelada';
export type TipoTarefa =
  | 'previa'
  | 'render'
  | 'transcricao'
  | 'momentos'
  | 'download'
  | 'dublagem'
  | 'publicacao'
  | 'desempenho'
  | 'radar'
  | 'raio-x'
  | 'instalacao'
  | 'limpeza';

export interface AlvoTarefa {
  tipo: 'corte' | 'fonte' | 'radar' | 'conta' | 'post' | 'ferramentas' | 'limpeza';
  id: number;
}

export interface Tarefa {
  id: number;
  tipo: TipoTarefa;
  titulo: string;
  estado: EstadoTarefa;
  /** De 0 a 1, ou null quando não dá para medir. */
  progresso: number | null;
  /** O que está sendo feito agora, numa frase curta. */
  etapa: string;
  alvo: AlvoTarefa | null;
  erro: string | null;
  criadaEm: string;
  terminadaEm: string | null;
}

// ---------- Fontes (vídeos longos de onde saem os cortes) ----------

export interface Fonte {
  id: number;
  criadorId: number | null;
  criador: string | null;
  direitos: DireitosCorte;
  tipo: 'arquivo' | 'link';
  caminho: string | null;
  url: string | null;
  titulo: string;
  duracao: number | null;
  largura: number | null;
  altura: number | null;
  fps: number | null;
  temAudio: boolean;
  /** false quando o arquivo saiu do lugar. */
  existe: boolean;
  /** Quando a limpeza apagou o arquivo (null = não foi ela). */
  apagadaEm: string | null;
  /** Endereço do vídeo no protocolo do app, para tocar na interface. */
  video: string | null;
  cortes: number;
  /** Já passou pela análise de momentos. */
  analisada: boolean;
}

// ---------- Editor de corte ----------

export type LayoutCorte = 'auto' | 'split' | 'blur' | 'crop' | 'fit';

/** Tempos em segundos do vídeo original. */
export interface Trecho {
  inicio: number;
  fim: number;
}

/** Retângulo da webcam no quadro de 1920 × 1080 (ou 1080 × 1920 se a fonte for vertical). */
export interface RetanguloCamera {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Zoom seco numa reação, no tempo do corte, com emoji opcional. */
export interface PontoEnfase {
  t: number;
  emoji: string | null;
}

export type ModoLegenda = 'nenhuma' | 'transcrever' | 'arquivo' | 'texto';
/** padrao: sobre a emenda webcam/jogo (cobre a base da câmera) · jogo: todo abaixo da câmera, sobre o jogo. */
export type PosicaoDoGancho = 'padrao' | 'jogo';

/** Uma faixa vertical do quadro de 1080 × 1920, em pixels a partir do topo. */
export interface FaixaDoQuadro {
  topo: number;
  base: number;
}

/** Onde o render desenhou cada coisa (a faixa do gancho é estimada pelo número de linhas). */
export interface MapaDoQuadro {
  camera: FaixaDoQuadro | null;
  gancho: FaixaDoQuadro | null;
  legenda: FaixaDoQuadro | null;
  emoji: FaixaDoQuadro | null;
}
export type ModoEnfase = 'auto' | 'nenhuma' | 'manual';

export interface EdicaoCorte {
  trechos: Trecho[];
  layout: LayoutCorte;
  camera: RetanguloCamera | null;
  /** Posição horizontal do jogo no enquadramento, de 0 (esquerda) a 1 (direita). */
  x: number;
  zoom: number;
  gancho: string;
  /** Por quantos segundos o gancho fica na tela; 0 = o corte inteiro. */
  ganchoSegundos: number;
  /** Onde o gancho fica no enquadramento "Webcam + jogo": sobre a emenda (padrão) ou todo abaixo da câmera. */
  ganchoPosicao: PosicaoDoGancho;
  legenda: {
    modo: ModoLegenda;
    /** Arquivo .srt/.vtt/.json3 com os tempos do vídeo original (modo "arquivo"). */
    arquivo: string;
    /** Legenda revisada, em SRT com os tempos do corte (modo "texto"). */
    texto: string;
  };
  enfase: { modo: ModoEnfase; pontos: PontoEnfase[] };
  /** Renderiza pela placa de vídeo (NVENC). */
  gpu: boolean;
  /** Troca a voz original por voz em português (fontes em outro idioma). */
  dublagem: boolean;
}

export interface PostCorte {
  legenda: string;
  hashtags: string;
  ia: boolean;
  status: 'rascunho' | 'agendado' | 'postado';
  publicarEm: string | null;
}

export interface PreviaCorte {
  /** Endereço do vídeo de prévia (540 × 960). */
  video: string;
  feitaEm: string;
  /** true quando a edição mudou depois desta prévia. */
  desatualizada: boolean;
  duracao: number;
  layout: string;
  /** Legenda que saiu na prévia, em SRT com os tempos do corte (vazio se não houve). */
  legendaSrt: string;
  /** Zooms que entraram na prévia (os automáticos aparecem aqui). */
  enfase: PontoEnfase[];
  /** Onde cada coisa ficou no quadro (null nas prévias feitas antes de o app guardar isso). */
  mapa: MapaDoQuadro | null;
}

export interface CorteEditor {
  id: number;
  nome: string;
  titulo: string;
  pasta: string;
  fonte: Fonte | null;
  criadorId: number | null;
  criador: string | null;
  /** Texto que entra sozinho na legenda do post. */
  credito: string;
  idioma: string;
  direitos: DireitosCorte;
  cameras: PerfilCamera[];
  /** null nos cortes importados da mesa antiga: eles não têm edição para reabrir. */
  edicao: EdicaoCorte | null;
  post: PostCorte;
  previa: PreviaCorte | null;
  /** Endereço do corte renderizado, quando existe. */
  video: string | null;
  /** Quando a limpeza apagou o vídeo (null = não apagou, ou o corte foi renderizado de novo). */
  videoApagadoEm: string | null;
  /** A limpeza nunca apaga o vídeo deste corte. */
  manter: boolean;
  /** true quando a edição mudou depois do último render. */
  renderDesatualizado: boolean;
  /** A versão dublada em pt-BR, quando o corte foi dublado. */
  dublagem: DublagemDoCorte | null;
  duracao: number | null;
  situacao: SituacaoCorte;
  /** O que o Revisor disse deste corte contra as regras da conta (null = ainda não conferido). */
  regras: ConferenciaDoCorte | null;
}

// ---------- Limpeza de espaço ----------

export interface AjustesDaLimpeza {
  /** Apaga sozinha, uma vez por dia. */
  automatica: boolean;
  /** Só sai o que foi publicado há mais dias do que isto. */
  dias: number;
  /** Inclui os vídeos originais que o app baixou. */
  fontes: boolean;
}

export interface PainelDaLimpeza {
  ajustes: AjustesDaLimpeza;
  /** A pessoa já viu a lista com estes ajustes (sem isso o automático não liga). */
  conferida: boolean;
  ultima: { feitaEm: string; automatica: boolean; bytes: number; itens: string[] } | null;
}

export interface ItemDaLimpeza {
  id: number;
  titulo: string;
  quando: string;
  bytes: number;
}

export interface ListaDaLimpeza {
  cortes: ItemDaLimpeza[];
  fontes: ItemDaLimpeza[];
  mantidos: { id: number; titulo: string }[];
  bytes: number;
  /** Espaço livre no disco da pasta de trabalho. */
  livre: number | null;
}

export interface FeitoNaLimpeza {
  bytes: number;
  itens: string[];
  falhas: string[];
}

// ---------- Regras da conta e o Revisor ----------

/** Do que a regra fala: decide em quais pedidos à IA ela entra e o que o Revisor olha. */
export type AreaDaRegra = 'tela' | 'gancho' | 'legenda' | 'post' | 'corte' | 'geral';
/** trava: quebrada, segura a publicação · aviso: só aparece no editor. */
export type RigorDaRegra = 'trava' | 'aviso';
export type SituacaoDaRegra = 'cumpre' | 'quebra' | 'nao-avaliada';

export interface Regra {
  id: number;
  /** A regra, nas palavras da pessoa (ou como ela aceitou a versão da IA). */
  texto: string;
  area: AreaDaRegra;
  rigor: RigorDaRegra;
  ativa: boolean;
  /** Como o Revisor confere esta regra, numa frase (vazio quando foi escrita sem a IA). */
  como: string;
  criadaEm: string;
  /** Os últimos cortes conferidos com esta regra, do mais novo para o mais antigo. */
  placar: { corteId: number; titulo: string; situacao: SituacaoDaRegra }[];
}

/** O que a IA entendeu de uma regra escrita à mão livre. */
export interface RegraEntendida {
  texto: string;
  area: AreaDaRegra;
  rigor: RigorDaRegra;
  como: string;
  /** Uma pergunta, quando a regra pode ser lida de dois jeitos (vazio = está clara). */
  duvida: string;
}

/** O que o editor consegue trocar com um clique para cumprir uma regra. */
export type CampoDaCorrecao = 'gancho' | 'ganchoPosicao' | 'legendaDoPost' | 'hashtags';

export interface Veredito {
  regraId: number;
  /** A regra como estava quando o corte foi conferido. */
  texto: string;
  area: AreaDaRegra;
  rigor: RigorDaRegra;
  situacao: SituacaoDaRegra;
  porque: string;
  comoCorrigir: string;
  correcao: { campo: CampoDaCorrecao; valor: string } | null;
  /** A pessoa decidiu seguir mesmo assim, neste corte: a regra deixa de segurar a publicação. */
  dispensada: boolean;
}

export interface ConferenciaDoCorte {
  feitaEm: string;
  /** A edição, o post ou as regras mudaram depois desta conferência. */
  desatualizada: boolean;
  /** O que o Revisor viu: os quadros da prévia, os do corte final, ou só os textos e números. */
  base: 'previa' | 'final' | 'sem-video';
  resumo: string;
  vereditos: Veredito[];
  /** Regras de trava quebradas e não dispensadas: enquanto houver, o corte não é publicado. */
  travas: number;
}

export interface PainelDeRegras {
  regras: Regra[];
  /** Conferir sozinho depois de cada prévia. */
  automatica: boolean;
  /** false sem chave da Anthropic: as regras ficam guardadas, mas ninguém as lê. */
  iaPronta: boolean;
}

// ---------- Sugestões da IA ----------

/** A IA sugere e a pessoa decide. Sem chave, com recusa ou com falha, o app segue no manual. */
export type Sugestao<T> = { tipo: 'ok'; dados: T; aviso: string | null } | { tipo: 'sem-sugestao'; motivo: string };

export interface GanchoSugerido {
  texto: string;
  porque: string;
}

export interface PostSugerido {
  legenda: string;
  hashtags: string;
}

export interface LegendaRevisada {
  texto: string;
  mudancas: string[];
}

export interface CameraAchada {
  camera: RetanguloCamera;
  observacao: string;
}

export interface UsoIa {
  chamadas: number;
  entrada: number;
  saida: number;
  recusadas: number;
  /** Cortes diferentes que usaram IA: serve para a média de tokens por corte. */
  cortes: number;
  porFinalidade: { finalidade: string; chamadas: number; entrada: number; saida: number }[];
}

// ---------- Momentos ----------

/** Um sinal ao longo do vídeo, de 0 a 1, reduzido a poucos pontos para desenhar. */
export interface SinalDaAnalise {
  id: string;
  nome: string;
  pontos: number[];
}

/** Como a IA cortaria um candidato. */
export interface SugestaoDeMomento {
  trechos: Trecho[];
  gancho: string;
  porque: string;
  duracao: number;
}

export interface Candidato {
  n: number;
  /** Segundo do pico dos sinais. */
  pico: number;
  inicio: number;
  fim: number;
  score: number;
  /** Sinais que pesaram, já com a força: "volume 42%". */
  sinais: string[];
  capitulo: string | null;
  /** O que é dito no trecho (começo da transcrição). */
  trecho: string;
  /** Folha de quadros do candidato, no protocolo do app. */
  quadros: string | null;
  sugestao: SugestaoDeMomento | null;
  /** Cortes que já saíram deste pedaço do vídeo. */
  cortes: { id: number; titulo: string }[];
  /** Quanto o candidato combina com o que a conta já ensinou (0 = sem opinião). */
  afinidade: number;
  /** Por que o candidato combina com o que a conta já ensinou (quando combina). */
  porqueCombina: string | null;
}

export interface AnaliseDaFonte {
  fonteId: number;
  feitaEm: string;
  duracao: number;
  sinais: SinalDaAnalise[];
  /** Soma dos sinais, suavizada: é dela que saem os picos. */
  combinado: number[];
  /** Na ordem em que vale olhar: indicados pela IA, depois afinidade com a conta, depois força dos sinais. */
  candidatos: Candidato[];
  notas: string[];
  temFala: boolean;
  sugeridaEm: string | null;
  avisoDoAprendizado: string | null;
}

/** O que o app descobre de um link antes de baixar. */
export interface LinkLido {
  url: string;
  titulo: string;
  duracao: number;
  canal: string;
  criadorId: number | null;
  criador: string | null;
  /** false só quando a live ainda está no ar. */
  liberado: boolean;
  recado: string;
  aoVivo: boolean;
}

// ---------- Fila (horários e publicação) ----------

/** planejado: com horário no app, ainda não enviado · atrasado: o horário passou sem envio · agendado: já está no TikTok. */
export type SituacaoNaFila = 'planejado' | 'atrasado' | 'agendado' | 'no-ar';
/** revisao: o app preenche e a pessoa clica em Publicar · auto: o app publica sozinho. */
export type ModoDeEnvio = 'revisao' | 'auto';

export interface CorteSemHorario {
  corteId: number;
  titulo: string;
  criador: string | null;
  duracao: number | null;
  previa: string | null;
  editavel: boolean;
}

export interface PostDaFila extends CorteSemHorario {
  situacao: SituacaoNaFila;
  /** "AAAA-MM-DD HH:MM" no relógio da máquina. */
  quando: string;
  enviadoEm: string | null;
}

export interface CorteForaDaFila extends CorteSemHorario {
  /** O que a trava de direitos está esperando. */
  motivo: string;
}

export interface EstadoDaConta {
  /** false quando falta configurar o Chrome de publicação em Ajustes. */
  configurada: boolean;
  /** null quando não deu para conferir. */
  logado: boolean | null;
  recado: string;
  conferidaEm: string | null;
}

export interface Fila {
  /** Tudo que tem data: planejados, agendados no TikTok e o que foi ao ar nas últimas semanas. */
  agenda: PostDaFila[];
  /** Renderizados, com direitos em ordem, esperando um horário. */
  semHorario: CorteSemHorario[];
  /** Renderizados que a trava de direitos segura. */
  foraDaFila: CorteForaDaFila[];
  /** Horários preferidos, "HH:MM". */
  horarios: string[];
  /** O próximo horário preferido livre. */
  sugestao: string | null;
  modo: ModoDeEnvio;
  /** O que se sabe da conta do TikTok desde a última conferência; null se ainda não foi conferida. */
  conta: EstadoDaConta | null;
  /** Com quantos minutos de antecedência, no mínimo, o TikTok aceita agendar. */
  folgaMinutos: number;
  /** A hora do processo principal quando a fila foi lida. */
  agora: string;
}

export interface ResultadoDoEnvio {
  situacao: 'agendado' | 'postado' | 'preenchido' | 'nao-publicado';
  detalhe: string;
}

// ---------- Desempenho ----------

export interface PostMedido {
  corteId: number;
  titulo: string;
  criador: string | null;
  duracao: number | null;
  /** Quando foi ao ar, se o app sabe. */
  publicadoEm: string | null;
  views: number;
  curtidas: number | null;
  comentarios: number | null;
  compartilhamentos: number | null;
  salvos: number | null;
  previa: string | null;
  url: string | null;
  editavel: boolean;
}

export interface FaixaDeDesempenho {
  rotulo: string;
  posts: number;
  /** Mediana de views dos posts da faixa. */
  mediana: number;
  /** A faixa rende bem mais (ou bem menos) que a conta, com posts suficientes para dizer isso. */
  destaque: 'mais' | 'menos' | null;
}

export interface DimensaoDeDesempenho {
  id: string;
  nome: string;
  faixas: FaixaDeDesempenho[];
}

export interface ColetaDeDesempenho {
  quando: string;
  /** Views somadas de todos os posts lidos nesta coleta. */
  views: number;
  posts: number;
}

// ---------- Posts da conta do TikTok (tela Conta) ----------

export type QuemVe = 'todos' | 'amigos' | 'somente-eu';

/** O que o TikTok deixa fazer com o post agora (agendado ou em análise trava algumas ações). */
export interface PermissoesDoPost {
  editar: boolean;
  excluir: boolean;
  privacidade: boolean;
  fixar: boolean;
}

/** Um post da conta, como o TikTok Studio mostrou na última leitura. */
export interface PostDaConta {
  /** Identificador do vídeo no TikTok. */
  id: string;
  legenda: string;
  quemVe: QuemVe | null;
  fixado: boolean;
  /** "AAAA-MM-DD HH:MM", hora local. */
  publicadoEm: string | null;
  agendadoPara: string | null;
  emAnalise: boolean;
  duracao: number | null;
  views: number | null;
  curtidas: number | null;
  comentarios: number | null;
  capa: string | null;
  url: string;
  permite: PermissoesDoPost;
  /** O corte do Gume que virou este post, quando o app sabe. */
  corte: { id: number; titulo: string } | null;
  /** A legenda só pode ser editada nos 7 primeiros dias (e uma vez por dia). */
  legendaEditavel: boolean;
}

export interface PostsDaConta {
  posts: PostDaConta[];
  /** Quando a lista foi lida do TikTok ("AAAA-MM-DD HH:MM"), ou null se nunca. */
  lidaEm: string | null;
}

/** O que mudar num post já publicado. Só o que vier muda. */
export interface MudancaNoPost {
  id: string;
  legenda?: string;
  quemVe?: QuemVe;
  comentarios?: boolean;
  reutilizacao?: boolean;
}

export interface Desempenho {
  /** Do mais visto para o menos, com os números da coleta mais recente. */
  posts: PostMedido[];
  coletas: ColetaDeDesempenho[];
  resumo: { posts: number; views: number; mediana: number; melhor: { titulo: string; views: number } | null };
  /** Quantos posts entraram na comparação (com pelo menos um dia no ar). */
  base: number;
  dimensoes: DimensaoDeDesempenho[];
  /** O que a conta ensinou, em frases. */
  licoes: string[];
  termos: string[];
  /** Aviso de amostra pequena, quando é o caso. */
  aviso: string | null;
  ultimaColeta: string | null;
  /** Ler os números sozinho, uma vez por dia, com o app aberto. */
  automatica: boolean;
}

// ---------- Dublagem ----------

export interface DublagemDoCorte {
  /** Endereço do vídeo dublado (protocolo gume-media), ou null se o arquivo sumiu. */
  video: string | null;
  feitaEm: string;
  /** O corte foi renderizado de novo depois da dublagem: ela precisa ser refeita. */
  desatualizada: boolean;
  /** Falas que a conferência marcou (pouco claras ou corridas demais). */
  avisos: string[];
}

// ---------- Radar ----------

export interface VideoDoRadar {
  plataforma: 'youtube' | 'tiktok';
  id: string;
  url: string;
  titulo: string;
  canal: string;
  views: number;
  curtidas: number | null;
  comentarios: number | null;
  duracao: number | null;
  /** ISO, quando a plataforma informa. */
  publicadoEm: string | null;
  /** Views por hora desde a publicação: o sinal principal de algo subindo agora. */
  vph: number;
  /** Views ÷ base do canal (mediana dos vídeos do perfil, ou inscritos). */
  outlier: number | null;
  /** (curtidas + comentários + compartilhamentos) ÷ views. */
  eng: number;
  score: number;
  vertical: boolean;
  som: string | null;
  chave: string;
  temRaioX: boolean;
}

export interface BuscaDoRadar {
  feitaEm: string;
  dias: number;
  /** Quantos vídeos entraram na busca (a lista mostra os melhores, no máximo 4 por canal). */
  total: number;
  videos: VideoDoRadar[];
  hashtags: { tag: string; n: number }[];
  sons: { som: string; n: number }[];
}

export interface LeituraDoViral {
  gancho: string;
  formato: string;
  estrutura: string;
  edicao: string;
  porque: string;
  serveDeReferencia: boolean;
  observacao: string;
}

export interface RaioX {
  chave: string;
  url: string;
  feitoEm: string;
  plataforma: 'youtube' | 'tiktok';
  titulo: string;
  canal: string;
  views: number | null;
  vph: number | null;
  eng: number | null;
  duracao: number | null;
  formato: string | null;
  som: string | null;
  /** Folhas de quadros pelo protocolo do app: os 3 primeiros segundos e o vídeo todo. */
  gancho: string | null;
  visaoGeral: string | null;
  transcricao: string;
  comentarios: string;
  leitura: LeituraDoViral | null;
}

export type SituacaoDaPauta = 'nova' | 'usada' | 'descartada';

export interface Pauta {
  id: number;
  criadaEm: string;
  gancho: string;
  formato: string;
  layout: 'split' | 'blur' | 'crop' | 'auto';
  fonte: string;
  /** Duração-alvo, em segundos. */
  duracao: number;
  /** O viral que inspirou, quando há. */
  referencia: string | null;
  porque: string;
  situacao: SituacaoDaPauta;
}

export interface FontesDoRadar {
  dias: number;
  consultas: string[];
  hashtags: string[];
  /** Canais de Shorts do YouTube. */
  canais: string[];
  /** Perfis do TikTok monitorados, sem @. */
  perfis: string[];
  /** Expressão que diz o que é do tema da conta (vazio = sem filtro). */
  filtro: string;
}

export interface Radar {
  busca: BuscaDoRadar | null;
  raiosX: RaioX[];
  pautas: Pauta[];
  fontes: FontesDoRadar;
}

export interface PerfilConferido {
  perfil: string;
  existe: boolean;
  nome: string | null;
  posts: number;
  /** % dos posts recentes que são do tema da conta, ou null quando não há filtro de tema. */
  temaPct: number | null;
  /** Posts do tema (ou todos, sem filtro) nos últimos 14 dias. */
  recentes: number;
  mediana: number | null;
  medianaDoTema: number | null;
  porSemana: number | null;
  ultimoPostHoras: number | null;
}

// ---------- Assistente ----------

export interface Conversa {
  id: number;
  titulo: string;
  atualizadaEm: string;
  /** Tokens somados de todas as voltas da conversa. */
  entrada: number;
  saida: number;
}

/** O que a tela mostra junto de uma ação, além da linha de resumo. */
export type CartaoDaAcao =
  | { tipo: 'video'; corteId: number; titulo: string; video: string; duracao: number | null; final: boolean }
  | { tipo: 'corte'; corteId: number; titulo: string }
  | { tipo: 'candidatos'; fonteId: number; itens: { n: number; inicio: number; fim: number; quadros: string | null; trecho: string }[] }
  | { tipo: 'quadro'; endereco: string }
  | { tipo: 'links'; itens: { titulo: string; url: string; detalhe: string }[] }
  | { tipo: 'raiox'; titulo: string; gancho: string | null; visaoGeral: string | null };

export interface AcaoDoAssistente {
  /** O id da chamada de ferramenta. */
  id: string;
  nome: string;
  /** O que está sendo feito, numa frase curta ("Renderizando a prévia"). */
  rotulo: string;
  estado: 'rodando' | 'ok' | 'erro' | 'recusada';
  resumo: string;
  /** A tarefa da fila que a ação está esperando, para a tela mostrar o andamento. */
  tarefaId: number | null;
  cartao: CartaoDaAcao | null;
}

export type ItemDaConversa =
  | { tipo: 'voce'; texto: string }
  | { tipo: 'texto'; texto: string }
  | { tipo: 'pensamento'; texto: string }
  | { tipo: 'acao'; acao: AcaoDoAssistente }
  | { tipo: 'aviso'; texto: string };

/** Um pedido do assistente que só segue com o clique da pessoa. */
export interface PedidoDeConfirmacao {
  id: string;
  conversaId: number;
  /** publicar: mandar ao TikTok · ler-conta: abrir o TikTok Studio e ler os números · editar-post e excluir-post: mexer num post que já está na conta. */
  tipo: 'publicar' | 'ler-conta' | 'editar-post' | 'excluir-post';
  /** A frase do topo do cartão ("Publicar agora no TikTok"). */
  pergunta: string;
  titulo: string;
  /** Linhas de detalhe (o que vai acontecer). */
  detalhes: string[];
  /** O texto do botão que aprova. */
  botao: string;
  corteId: number | null;
  /** O post do TikTok, em editar-post e excluir-post. */
  postId?: string | null;
  legenda: string | null;
  hashtags: string | null;
  /** "AAAA-MM-DD HH:MM" quando é para agendar; null para publicar agora. */
  quando: string | null;
  previa: string | null;
}

export interface ConversaAberta {
  conversa: Conversa;
  itens: ItemDaConversa[];
  rodando: boolean;
  pedido: PedidoDeConfirmacao | null;
}

/** O que a pessoa deixou o assistente fazer sem perguntar. */
export interface AjustesDoAssistente {
  /** Publicar e agendar no TikTok sem o cartão de confirmação (só quando ela pedir para publicar). */
  publicarSozinho: boolean;
}

/** O que o processo principal avisa enquanto o assistente trabalha. */
export type EventoDoAssistente =
  | { conversaId: number; tipo: 'texto' | 'pensamento'; delta: string }
  /** Algo foi gravado (mensagem, ação, pedido): a tela relê a conversa. */
  | { conversaId: number; tipo: 'mudou' }
  | { conversaId: number; tipo: 'fim'; erro: string | null };
