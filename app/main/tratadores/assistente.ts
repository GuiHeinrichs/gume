// Tratadores do Assistente: conversas, mandar um pedido, parar e responder às confirmações (publicar).
// O pedido roda em segundo plano; a tela acompanha pelo evento assistente:mudou.
import Anthropic from '@anthropic-ai/sdk';
import { randomUUID } from 'node:crypto';
import { esquemaAjustesDoAssistente, esquemaEnviarAoAssistente, esquemaId, esquemaResposta } from '../../../shared/esquemas';
import type { AjustesDoAssistente, EventoDoAssistente, PedidoDeConfirmacao } from '../../../shared/tipos';
import { gravarAjuste, lerAjuste } from '../banco/ajustes';
import { horaLocal, type Banco } from '../banco/banco';
import { abrirConversa, acrescentar, conversaPorId, criarConversa, historico, listarConversas, removerConversa, somarUso } from '../banco/conversas';
import { ErroDeUso } from '../banco/criadores';
import { ferramentasDaWeb, rodarCiclo } from '../assistente/ciclo';
import { ferramentasDoAssistente, type ContextoDasFerramentas } from '../assistente/ferramentas';
import { contextoDoPedido, instrucoesDoAssistente } from '../assistente/instrucoes';
import { clienteDoRoteiro, type Roteiro } from '../assistente/roteiro';
import { criarServicos } from '../assistente/servicos';
import { bancoAtual, emitir, estado } from '../estado';
import { MODELO_PADRAO } from '../ia/chave';
import type { RespostaIa } from '../ia/pedir';
import type { Esquemas, Tratadores } from '../ipc';
import { fontesDeContexto, registrarUso, regrasPara } from './ia';

type Canais =
  | 'assistente:conversas'
  | 'assistente:nova'
  | 'assistente:abrir'
  | 'assistente:enviar'
  | 'assistente:parar'
  | 'assistente:responder'
  | 'assistente:remover'
  | 'assistente:ajustes'
  | 'assistente:gravarAjustes';

const SEM_CHAVE = 'O assistente usa a sua chave da Anthropic. Guarde a chave em Ajustes para conversar com ele.';

/** Pedidos em andamento, por conversa. */
const rodando = new Map<number, AbortController>();
/** Confirmações esperando a resposta da pessoa. */
const pedidos = new Map<string, { pedido: PedidoDeConfirmacao; responder: (aprovado: boolean) => void }>();

let roteiro: Roteiro | null = null;
/** Só nos testes de ponta a ponta: troca a API por um roteiro (null volta ao normal). */
export function usarRoteiroDoAssistente(r: Roteiro | null): void {
  roteiro = r;
}

function clienteDoAssistente(banco: Banco): { cliente: Anthropic; modelo: string } | null {
  const modelo = lerAjuste(banco, 'ia.modelo', MODELO_PADRAO);
  if (roteiro) return { cliente: clienteDoRoteiro(roteiro), modelo };
  const chave = estado.cofre?.lerChave();
  // um pedido com várias ferramentas pode demorar: o limite de tempo é por resposta, não pelo pedido inteiro
  return chave ? { cliente: new Anthropic({ apiKey: chave, maxRetries: 2, timeout: 600_000 }), modelo } : null;
}

const avisar = (evento: EventoDoAssistente): void => emitir('assistente:mudou', evento);
const ajustesDoAssistente = (banco: Banco): AjustesDoAssistente => ({ publicarSozinho: lerAjuste<boolean>(banco, 'assistente.publicarSozinho', false) === true });
const pedidoDaConversa = (conversaId: number): PedidoDeConfirmacao | null => [...pedidos.values()].find((p) => p.pedido.conversaId === conversaId)?.pedido ?? null;

function enviar(conversaId: number, texto: string): void {
  const banco = bancoAtual();
  conversaPorId(banco, conversaId);
  if (rodando.has(conversaId)) throw new ErroDeUso('O assistente ainda está trabalhando nesta conversa. Espere ou clique em Parar.');
  const ia = clienteDoAssistente(banco);
  if (!ia) throw new ErroDeUso(SEM_CHAVE);

  const controle = new AbortController();
  rodando.set(conversaId, controle);
  const mudou = (): void => avisar({ conversaId, tipo: 'mudou' });
  const { publicarSozinho } = ajustesDoAssistente(banco);
  const ctx: ContextoDasFerramentas = {
    servicos: criarServicos(),
    conversaId,
    mudou,
    publicarSozinho,
    confirmar: (resumo, sinal) =>
      new Promise<boolean>((ok) => {
        const id = randomUUID();
        const terminar = (aprovado: boolean): void => {
          if (!pedidos.delete(id)) return;
          sinal?.removeEventListener('abort', recusar);
          ok(aprovado);
          mudou();
        };
        const recusar = (): void => terminar(false);
        sinal?.addEventListener('abort', recusar, { once: true });
        pedidos.set(id, { pedido: { ...resumo, id, conversaId }, responder: terminar });
        mudou();
      }),
  };

  void rodarCiclo({
    cliente: ia.cliente,
    modelo: ia.modelo,
    sistema: instrucoesDoAssistente({ conta: lerAjuste(banco, 'conta.sobre', ''), aprendizado: fontesDeContexto.aprendizado(banco), publicarSozinho, regras: regrasPara(banco) }),
    ferramentas: [...ferramentasDoAssistente(ctx), ...ferramentasDaWeb(ia.modelo)],
    historico: historico(banco, conversaId),
    pedido: { role: 'user', content: [{ type: 'text', text: texto }, { type: 'text', text: contextoDoPedido(horaLocal()) }] },
    sinal: controle.signal,
    gravar: (mensagens) => acrescentar(banco, conversaId, mensagens),
    usar: (uso, recusada) => {
      somarUso(banco, conversaId, uso.entrada, uso.saida);
      const r: RespostaIa<unknown> = recusada ? { tipo: 'recusa', uso } : { tipo: 'ok', dados: null, uso };
      registrarUso(banco, 'assistente', ia.modelo, null, r);
    },
    aoTexto: (delta) => avisar({ conversaId, tipo: 'texto', delta }),
    aoPensamento: (delta) => avisar({ conversaId, tipo: 'pensamento', delta }),
    aoMudar: mudou,
  })
    .catch((e: unknown) => ({ erro: e instanceof Error ? e.message : String(e) }))
    .then(({ erro }) => {
      rodando.delete(conversaId);
      for (const [id, p] of pedidos) if (p.pedido.conversaId === conversaId) p.responder(false);
      if (erro) console.warn('[gume] assistente:', erro);
      avisar({ conversaId, tipo: 'fim', erro });
    });
}

/** O app está fechando: para tudo que o assistente estiver fazendo. */
export function pararAssistente(): void {
  for (const controle of rodando.values()) controle.abort();
}

export const tratadoresDoAssistente: Pick<Tratadores, Canais> = {
  'assistente:conversas': () => listarConversas(bancoAtual()),
  'assistente:nova': () => criarConversa(bancoAtual()),
  'assistente:abrir': (id) => abrirConversa(bancoAtual(), id, rodando.has(id), pedidoDaConversa(id)),
  'assistente:enviar': ({ conversaId, texto }) => {
    enviar(conversaId, texto);
    return null;
  },
  'assistente:parar': (id) => {
    rodando.get(id)?.abort();
    return null;
  },
  'assistente:responder': ({ pedidoId, aprovado }) => {
    const p = pedidos.get(pedidoId);
    if (!p) throw new ErroDeUso('Esse pedido já foi respondido.');
    p.responder(aprovado);
    return null;
  },
  'assistente:ajustes': () => ajustesDoAssistente(bancoAtual()),
  'assistente:gravarAjustes': (ajustes) => {
    const banco = bancoAtual();
    gravarAjuste(banco, 'assistente.publicarSozinho', ajustes.publicarSozinho);
    return ajustesDoAssistente(banco);
  },
  'assistente:remover': (id) => {
    if (rodando.has(id)) throw new ErroDeUso('Pare o assistente antes de apagar a conversa.');
    removerConversa(bancoAtual(), id);
    return null;
  },
};

export const esquemasDoAssistente: Pick<Esquemas, Exclude<Canais, 'assistente:conversas' | 'assistente:nova' | 'assistente:ajustes'>> = {
  'assistente:gravarAjustes': esquemaAjustesDoAssistente,
  'assistente:abrir': esquemaId,
  'assistente:enviar': esquemaEnviarAoAssistente,
  'assistente:parar': esquemaId,
  'assistente:responder': esquemaResposta,
  'assistente:remover': esquemaId,
};
