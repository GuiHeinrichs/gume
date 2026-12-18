// Tratadores da Fila e do Desempenho: horários, envio ao TikTok pelo Publicador, coleta de métricas
// e o que a conta ensinou (que também alimenta Momentos e as sugestões da IA).
import {
  esquemaEnviar,
  esquemaFixarPost,
  esquemaId,
  esquemaLigada,
  esquemaMarcarHorario,
  esquemaMudancaNoPost,
  esquemaPostDaConta,
  esquemaPreferenciasDaFila,
  esquemaSituacaoDoPost,
} from '../../../shared/esquemas';
import type { EstadoDaConta, Fila, ModoDeEnvio, MudancaNoPost, Tarefa } from '../../../shared/tipos';
import { aplicarFixado, aplicarMudanca, conferirMudanca, gravarPostsDaConta, postDaConta, removerPostDaConta, abrirPostsDaConta } from '../banco/conta';
import { gravarAjuste, lerAjuste, lerConfigMotor } from '../banco/ajustes';
import { horaLocal, type Banco } from '../banco/banco';
import { abrirDesempenho, aprendizadoDaConta, avaliadorDeCandidatos, textoDoAprendizado } from '../banco/desempenho';
import { abrirFila, gravarPreferencias, lerPreferencias, marcarHorario, marcarSituacao, pedidoDePublicacao, planejadosParaEnviar, planoDoPost } from '../banco/fila';
import { gravarLeituras } from '../banco/importar';
import { bancoAtual, estado, fila, naPasta, noMotor, tarefaNoMotor } from '../estado';
import type { Esquemas, Tratadores } from '../ipc';
import { publicadorPeloNavegador } from '../publicar/navegador';
import { enviarPost, type Publicador } from '../publicar/publicador';
import { ErroDeCancelamento, type Controle } from '../tarefas';
import { ErroDeUso } from '../banco/criadores';
import { fontesDeContexto } from './ia';

type Canais =
  | 'fila:abrir'
  | 'fila:marcar'
  | 'fila:preferencias'
  | 'fila:conferir'
  | 'fila:enviar'
  | 'fila:enviarPlanejados'
  | 'fila:situacao'
  | 'tiktok:estado'
  | 'tiktok:entrar'
  | 'desempenho:abrir'
  | 'desempenho:coletar'
  | 'desempenho:automatica'
  | 'posts:abrir'
  | 'posts:atualizar'
  | 'posts:editar'
  | 'posts:fixar'
  | 'posts:excluir';

const CONTA = { tipo: 'conta', id: 0 } as const;

// ---------- Publicador ----------

const peloNavegador = publicadorPeloNavegador({ curta: (tarefa, params) => noMotor(tarefa, params), longa: (controle, tarefa, params) => tarefaNoMotor(controle, tarefa, params) });
let deTeste: Publicador | null = null;
/** Só nos testes de ponta a ponta: troca a conta do TikTok por uma de mentira (null volta ao normal). */
export function usarPublicadorDeTeste(publicador: Publicador | null): void {
  deTeste = publicador;
  conta = null;
  ultimoEnvio = 0;
}
const publicador = (): Publicador => deTeste ?? peloNavegador;

/** O que se sabe da conta desde a última conferência (conferir abre o Chrome do robô, então só a pedido). */
let conta: EstadoDaConta | null = null;
const lembrar = (c: Omit<EstadoDaConta, 'conferidaEm'>): EstadoDaConta => (conta = { ...c, conferidaEm: horaLocal() });

function ajustesDePublicar(banco: Banco): { folgaMinutos: number; pausa: [number, number] } {
  const p = (lerConfigMotor(banco).publicar ?? {}) as { agendar_min_minutos?: unknown; pausa_entre_posts_s?: unknown };
  const pausa = Array.isArray(p.pausa_entre_posts_s) && p.pausa_entre_posts_s.length === 2 ? p.pausa_entre_posts_s.map(Number) : [90, 180];
  return { folgaMinutos: Number(p.agendar_min_minutos) || 20, pausa: [pausa[0] ?? 90, pausa[1] ?? 180] };
}

const aFila = (banco: Banco): Fila => abrirFila(banco, { conta, folgaMinutos: ajustesDePublicar(banco).folgaMinutos });

// ---------- Envio ----------

/** Entre um envio e outro, uma pausa: vários posts em sequência parecem automação para o TikTok. */
let ultimoEnvio = 0;
async function esperarVez(controle: Controle, pausa: [number, number]): Promise<void> {
  if (!ultimoEnvio || deTeste) return;
  const total = (pausa[0] + Math.random() * (pausa[1] - pausa[0])) * 1000;
  const ate = ultimoEnvio + total;
  while (Date.now() < ate) {
    if (controle.sinal.aborted) throw new ErroDeCancelamento();
    controle.progresso(1 - (ate - Date.now()) / total, 'Pausa antes do próximo envio');
    await new Promise((ok) => setTimeout(ok, 500));
  }
}

/** Põe o envio na fila. `modoForcado`: o assistente publicando sozinho manda no automático (não há ninguém para clicar). */
export function enfileirarEnvio(corteId: number, agora: boolean, modoForcado?: ModoDeEnvio): Tarefa {
  const banco = bancoAtual();
  const alvo = { tipo: 'corte', id: corteId } as const;
  const emAndamento = fila.ativa('publicacao', alvo);
  if (emAndamento) return emAndamento;

  // as recusas previsíveis aparecem na hora, não depois de esperar a vez na fila de tarefas
  const plano = planoDoPost(banco, corteId);
  const pedido = pedidoDePublicacao(banco, corteId, naPasta('cache', 'previas'), agora ? null : plano.quando);
  const modo = modoForcado ?? lerPreferencias(banco).modo;
  const { folgaMinutos, pausa } = ajustesDePublicar(banco);

  const { tarefa } = fila.enfileirar({
    tipo: 'publicacao',
    titulo: `${agora ? 'Publicar' : 'Agendar'}: ${pedido.titulo}`,
    alvo,
    rodar: async (controle) => {
      await esperarVez(controle, pausa);
      try {
        return await enviarPost({ banco, publicador: publicador(), pastaPrevias: naPasta('cache', 'previas'), folgaMinutos }, controle, { corteId, agora, modo });
      } finally {
        ultimoEnvio = Date.now();
      }
    },
  });
  return tarefa;
}

// ---------- Coleta de métricas ----------

function enfileirarColeta(): Tarefa {
  const banco = bancoAtual();
  const emAndamento = fila.ativa('desempenho', CONTA);
  if (emAndamento) return emAndamento;
  gravarAjuste(banco, 'desempenho.ultimaTentativa', new Date().toISOString());
  const { tarefa } = fila.enfileirar({
    tipo: 'desempenho',
    titulo: 'Ler os números da conta',
    alvo: CONTA,
    rodar: async (controle) => {
      const itens = await publicador().lerDesempenho(controle);
      return banco.transacao(() => gravarLeituras(banco, [{ coletadoEm: horaLocal(), itens }]));
    },
  });
  return tarefa;
}

/** Com a coleta automática ligada, lê os números uma vez por dia enquanto o app está aberto. */
export function iniciarColetaDiaria(): void {
  const conferir = (): void => {
    const banco = estado.banco;
    if (!banco || deTeste) return;
    try {
      if (lerAjuste<boolean>(banco, 'desempenho.automatica', false) !== true) return;
      const ultima = Date.parse(lerAjuste(banco, 'desempenho.ultimaTentativa', ''));
      if (!Number.isNaN(ultima) && Date.now() - ultima < 20 * 3_600_000) return;
      enfileirarColeta();
    } catch (e) {
      console.error('[gume] coleta diária:', e);
    }
  };
  setTimeout(conferir, 90_000).unref();
  setInterval(conferir, 30 * 60_000).unref();
}

// ---------- Posts que já estão na conta ----------

const LISTA_DA_CONTA = { tipo: 'conta', id: 1 } as const;
// Ações num post da conta (uma de cada vez, na fila de tarefas).
const POST_DA_CONTA = { tipo: 'post', id: 0 } as const;

/** Lê a lista de posts no TikTok Studio: troca o retrato da tela Conta e grava os números (como a coleta). */
export function enfileirarLeituraDosPosts(): Tarefa {
  const banco = bancoAtual();
  const emAndamento = fila.ativa('desempenho', LISTA_DA_CONTA);
  if (emAndamento) return emAndamento;
  const { tarefa } = fila.enfileirar({
    tipo: 'desempenho',
    titulo: 'Ler os posts da conta',
    alvo: LISTA_DA_CONTA,
    rodar: async (controle) => {
      const posts = await publicador().listarPosts(controle);
      const agora = horaLocal();
      gravarPostsDaConta(banco, posts, agora);
      banco.transacao(() => gravarLeituras(banco, [{ coletadoEm: agora, itens: posts }]));
      return { posts: posts.length };
    },
  });
  return tarefa;
}

const curta = (texto: string, n = 40): string => (texto.length > n ? `${texto.slice(0, n - 1)}…` : texto);

/** Edita um post já publicado. As recusas previsíveis (agendado, fora dos 7 dias) aparecem na hora. */
export function enfileirarMudancaNoPost(m: MudancaNoPost): Tarefa {
  const banco = bancoAtual();
  const post = postDaConta(banco, m.id);
  const { id, ...mudanca } = m;
  conferirMudanca(post, mudanca);
  const { tarefa } = fila.enfileirar({
    tipo: 'publicacao',
    titulo: `Editar no TikTok: ${curta(post.legenda || id)}`,
    alvo: POST_DA_CONTA,
    rodar: async (controle) => {
      if (mudanca.quemVe !== undefined) {
        await publicador().mudarQuemVe(controle, id, mudanca.quemVe);
        aplicarMudanca(banco, { id, quemVe: mudanca.quemVe });
      }
      const { legenda, comentarios, reutilizacao } = mudanca;
      if (legenda !== undefined || comentarios !== undefined || reutilizacao !== undefined) {
        await publicador().editarPost(controle, id, { legenda, comentarios, reutilizacao });
        aplicarMudanca(banco, { id, legenda });
      }
      return { id };
    },
  });
  return tarefa;
}

export function enfileirarFixar(id: string, fixar: boolean): Tarefa {
  const banco = bancoAtual();
  const post = postDaConta(banco, id);
  if (!post.permite.fixar) throw new ErroDeUso(post.agendadoPara ? 'Post agendado: só dá para fixar depois que ele for ao ar.' : 'O TikTok não deixa fixar este post agora.');
  const { tarefa } = fila.enfileirar({
    tipo: 'publicacao',
    titulo: `${fixar ? 'Fixar' : 'Desafixar'} no TikTok: ${curta(post.legenda || id)}`,
    alvo: POST_DA_CONTA,
    rodar: async (controle) => {
      await publicador().fixarPost(controle, id, fixar);
      aplicarFixado(banco, id, fixar);
      return { id, fixado: fixar };
    },
  });
  return tarefa;
}

/** Exclui o post da conta. O corte de origem volta a poder ser publicado. */
export function enfileirarExclusao(id: string): Tarefa {
  const banco = bancoAtual();
  const post = postDaConta(banco, id);
  if (!post.permite.excluir) throw new ErroDeUso('O TikTok não deixa excluir este post agora.');
  const { tarefa } = fila.enfileirar({
    tipo: 'publicacao',
    titulo: `${post.agendadoPara ? 'Cancelar o agendamento' : 'Excluir do TikTok'}: ${curta(post.legenda || id)}`,
    alvo: POST_DA_CONTA,
    rodar: async (controle) => {
      await publicador().excluirPost(controle, id);
      return removerPostDaConta(banco, id);
    },
  });
  return tarefa;
}

// O que a conta ensinou entra no contexto das sugestões da IA e na ordem dos candidatos de Momentos.
fontesDeContexto.aprendizado = (banco) => textoDoAprendizado(aprendizadoDaConta(banco));
fontesDeContexto.afinidade = (banco) => avaliadorDeCandidatos(aprendizadoDaConta(banco));

export const tratadoresDaFila: Pick<Tratadores, Canais> = {
  'fila:abrir': () => aFila(bancoAtual()),
  'fila:marcar': ({ corteId, quando }) => {
    const banco = bancoAtual();
    marcarHorario(banco, corteId, quando);
    return aFila(banco);
  },
  'fila:preferencias': (preferencias) => {
    const banco = bancoAtual();
    gravarPreferencias(banco, preferencias);
    return aFila(banco);
  },
  'fila:conferir': (corteId) => {
    const banco = bancoAtual();
    return publicador().validar(pedidoDePublicacao(banco, corteId, naPasta('cache', 'previas'), planoDoPost(banco, corteId).quando));
  },
  'fila:enviar': ({ corteId, agora }) => enfileirarEnvio(corteId, agora),
  'fila:enviarPlanejados': () => {
    const banco = bancoAtual();
    // um corte que não pode ir (regra quebrada, dublagem para trás) não segura os outros
    const tarefas: Tarefa[] = [];
    let recusa: unknown = null;
    for (const id of planejadosParaEnviar(banco, ajustesDePublicar(banco).folgaMinutos)) {
      try {
        tarefas.push(enfileirarEnvio(id, false));
      } catch (e) {
        if (!(e instanceof ErroDeUso)) throw e;
        recusa ??= e;
      }
    }
    if (!tarefas.length && recusa) throw recusa;
    return tarefas;
  },
  'fila:situacao': ({ corteId, situacao }) => {
    const banco = bancoAtual();
    marcarSituacao(banco, corteId, situacao);
    return aFila(banco);
  },

  'tiktok:estado': async () => lembrar(await publicador().status()),
  'tiktok:entrar': () => {
    bancoAtual();
    const emAndamento = fila.ativa('publicacao', CONTA);
    if (emAndamento) return emAndamento;
    const { tarefa } = fila.enfileirar({
      tipo: 'publicacao',
      titulo: 'Entrar no TikTok',
      alvo: CONTA,
      rodar: async (controle) => lembrar(await publicador().entrar(controle)),
    });
    return tarefa;
  },

  'desempenho:abrir': () => abrirDesempenho(bancoAtual()),
  'desempenho:coletar': () => enfileirarColeta(),
  'desempenho:automatica': ({ ligada }) => {
    const banco = bancoAtual();
    gravarAjuste(banco, 'desempenho.automatica', ligada);
    return abrirDesempenho(banco);
  },

  'posts:abrir': () => abrirPostsDaConta(bancoAtual()),
  'posts:atualizar': () => enfileirarLeituraDosPosts(),
  'posts:editar': (m) => enfileirarMudancaNoPost(m),
  'posts:fixar': ({ id, fixar }) => enfileirarFixar(id, fixar),
  'posts:excluir': ({ id }) => enfileirarExclusao(id),
};

export const esquemasDaFila: Pick<
  Esquemas,
  Exclude<Canais, 'fila:abrir' | 'fila:enviarPlanejados' | 'tiktok:estado' | 'tiktok:entrar' | 'desempenho:abrir' | 'desempenho:coletar' | 'posts:abrir' | 'posts:atualizar'>
> = {
  'fila:marcar': esquemaMarcarHorario,
  'fila:preferencias': esquemaPreferenciasDaFila,
  'fila:conferir': esquemaId,
  'fila:enviar': esquemaEnviar,
  'fila:situacao': esquemaSituacaoDoPost,
  'desempenho:automatica': esquemaLigada,
  'posts:editar': esquemaMudancaNoPost,
  'posts:fixar': esquemaFixarPost,
  'posts:excluir': esquemaPostDaConta,
};
