// Publicador que usa o Chrome do robô (engine/publicar): o mesmo caminho do comando publicar.
// Atenção: automação de navegador serve ao uso próprio. Para vender o app, entra no lugar deste um
// Publicador pela API oficial do TikTok.
import type { EstadoDaConta, ResultadoDoEnvio } from '../../../shared/tipos';
import type { PedidoDePublicacao } from '../banco/fila';
import type { PostLido } from '../banco/conta';
import type { ItemLido } from '../banco/importar';
import type { Controle } from '../tarefas';
import type { OpcoesDeEnvio, Publicador } from './publicador';

type Conta = Omit<EstadoDaConta, 'conferidaEm'>;

export interface MotorDoPublicador {
  /** Tarefa curta, fora da fila. */
  curta<R>(tarefa: string, params: unknown): Promise<R>;
  /** Tarefa da fila, com andamento e cancelamento. */
  longa<R>(controle: Controle, tarefa: string, params: unknown): Promise<R>;
}

export function publicadorPeloNavegador(motor: MotorDoPublicador): Publicador {
  const doPost = (p: PedidoDePublicacao): Record<string, unknown> => ({ pasta: p.pasta, video: p.video, post: p.post, semCredito: p.semCredito });
  const publicar = (controle: Controle, p: PedidoDePublicacao, quando: string | null, o: OpcoesDeEnvio): Promise<ResultadoDoEnvio> =>
    motor.longa<ResultadoDoEnvio>(controle, 'publicarCorte', { ...doPost(p), quando, auto: o.auto, espera: o.esperaMinutos });

  return {
    validar: async (p) => (await motor.curta<{ erros: string[] }>('conferirPost', doPost(p))).erros,
    enviar: (controle, p, o) => publicar(controle, p, null, o),
    agendar: (controle, p, quando, o) => publicar(controle, p, quando, o),
    status: () => motor.curta<Conta>('contaTikTok', {}),
    entrar: (controle) => motor.longa<Conta>(controle, 'entrarNoTikTok', { timeout: 600 }),
    lerDesempenho: async (controle) => (await motor.longa<{ itens: ItemLido[] }>(controle, 'lerDesempenho', {})).itens,
    listarPosts: async (controle) => (await motor.longa<{ posts: PostLido[] }>(controle, 'listarPosts', {})).posts,
    editarPost: async (controle, id, m) => {
      await motor.longa(controle, 'editarPost', { id, ...m });
    },
    mudarQuemVe: async (controle, id, quemVe) => {
      await motor.longa(controle, 'privacidadeDoPost', { id, quemVe });
    },
    fixarPost: async (controle, id, fixar) => {
      await motor.longa(controle, 'fixarPost', { id, fixar });
    },
    excluirPost: async (controle, id) => {
      await motor.longa(controle, 'excluirPost', { id });
    },
  };
}
