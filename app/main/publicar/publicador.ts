// O Publicador é a única porta do app para a conta do TikTok. A Fila e o Desempenho só falam com esta
// interface; hoje quem está atrás dela é o Chrome do robô (navegador.ts). O encaixe para a API oficial
// do TikTok é um segundo Publicador, sem mexer em quem chama.
import type { EstadoDaConta, ModoDeEnvio, QuemVe, ResultadoDoEnvio } from '../../../shared/tipos';
import type { Banco } from '../banco/banco';
import type { PostLido } from '../banco/conta';
import { ErroDeUso } from '../banco/criadores';
import { DIAS_DE_AGENDA, lerHorario, pedidoDePublicacao, planoDoPost, registrarEnvio, type PedidoDePublicacao } from '../banco/fila';
import type { ItemLido } from '../banco/importar';
import type { Controle } from '../tarefas';

export interface OpcoesDeEnvio {
  /** true: publica (ou agenda) sozinho. false: preenche o formulário e espera o clique da pessoa. */
  auto: boolean;
  /** No modo de conferência, quantos minutos esperar pelo clique. */
  esperaMinutos: number;
}

export interface Publicador {
  /** O que impede este corte de sair (legenda vazia, vídeo que falta...). Vazio = pode ir. */
  validar(pedido: PedidoDePublicacao): Promise<string[]>;
  /** Publica agora. */
  enviar(controle: Controle, pedido: PedidoDePublicacao, opcoes: OpcoesDeEnvio): Promise<ResultadoDoEnvio>;
  /** Agenda no próprio TikTok para "AAAA-MM-DD HH:MM". */
  agendar(controle: Controle, pedido: PedidoDePublicacao, quando: string, opcoes: OpcoesDeEnvio): Promise<ResultadoDoEnvio>;
  /** A conta está conectada? */
  status(): Promise<Omit<EstadoDaConta, 'conferidaEm'>>;
  /** Abre o login e espera a pessoa entrar. */
  entrar(controle: Controle): Promise<Omit<EstadoDaConta, 'conferidaEm'>>;
  /** Os números de todos os posts da conta. */
  lerDesempenho(controle: Controle): Promise<ItemLido[]>;
  /** Todos os posts da conta, com quem vê, agendamento e o que o TikTok deixa fazer com cada um. */
  listarPosts(controle: Controle): Promise<PostLido[]>;
  /** Muda legenda e permissões de um post já publicado. Só o que vier muda. */
  editarPost(controle: Controle, id: string, mudanca: { legenda?: string; comentarios?: boolean; reutilizacao?: boolean }): Promise<void>;
  mudarQuemVe(controle: Controle, id: string, quemVe: QuemVe): Promise<void>;
  fixarPost(controle: Controle, id: string, fixar: boolean): Promise<void>;
  /** Exclui o post da conta (também cancela um agendamento). Não tem volta. */
  excluirPost(controle: Controle, id: string): Promise<void>;
}

export interface PedidoDeEnvio {
  corteId: number;
  /** true: publica já, ignorando o horário planejado. */
  agora: boolean;
  modo: ModoDeEnvio;
}

export interface AmbienteDeEnvio {
  banco: Banco;
  publicador: Publicador;
  pastaPrevias: string;
  folgaMinutos: number;
  esperaMinutos?: number;
  relogio?: () => Date;
}

const diaEHora = (quando: string): string => `${quando.slice(8, 10)}/${quando.slice(5, 7)} às ${quando.slice(11)}`;

/**
 * Manda um corte ao TikTok: confere o horário, pede ao Publicador para validar e
 * enviar, e só registra o que o TikTok confirmou. Qualquer coisa fora disso vira erro com mensagem pronta.
 */
export async function enviarPost(amb: AmbienteDeEnvio, controle: Controle, pedido: PedidoDeEnvio): Promise<ResultadoDoEnvio> {
  const agora = (amb.relogio ?? (() => new Date()))();
  const plano = planoDoPost(amb.banco, pedido.corteId, agora);
  if (plano.enviado) throw new ErroDeUso('Esse corte já foi enviado ao TikTok.');

  let quando: string | null = null;
  if (!pedido.agora) {
    quando = plano.quando;
    const data = quando ? lerHorario(quando) : null;
    if (!quando || !data) throw new ErroDeUso('Marque um horário para o corte, ou escolha publicar agora.');
    if (data.getTime() < agora.getTime() + amb.folgaMinutos * 60_000) {
      throw new ErroDeUso(`O horário (${diaEHora(quando)}) já passou ou está a menos de ${amb.folgaMinutos} minutos. Marque outro, ou publique agora.`);
    }
    if (data.getTime() > agora.getTime() + DIAS_DE_AGENDA * 86_400_000) {
      throw new ErroDeUso(`O TikTok só agenda até ${DIAS_DE_AGENDA} dias à frente. Este corte (${diaEHora(quando)}) pode ser enviado mais perto da data.`);
    }
  }

  const post = pedidoDePublicacao(amb.banco, pedido.corteId, amb.pastaPrevias, quando);
  const erros = await amb.publicador.validar(post);
  if (erros.length) throw new ErroDeUso(`Não dá para publicar "${post.titulo}": ${erros.join('; ')}.`);

  const opcoes: OpcoesDeEnvio = { auto: pedido.modo === 'auto', esperaMinutos: amb.esperaMinutos ?? 20 };
  const resultado = quando ? await amb.publicador.agendar(controle, post, quando, opcoes) : await amb.publicador.enviar(controle, post, opcoes);
  if (resultado.situacao === 'agendado' || resultado.situacao === 'postado') {
    registrarEnvio(amb.banco, pedido.corteId, resultado, quando, (amb.relogio ?? (() => new Date()))());
    return resultado;
  }
  // O formulário ficou preenchido no Chrome, mas a publicação não foi vista: nada é registrado.
  throw new ErroDeUso(
    'O post ficou preenchido no Chrome, mas não vi a publicação. Se você clicou em Publicar, marque o corte como publicado; se não, é só enviar de novo.',
  );
}
