// Uma volta do Assistente: manda o pedido, deixa o tool runner do SDK chamar as ferramentas até o modelo
// terminar, e grava cada mensagem exatamente como veio (nada antigo é reescrito). Sem Electron aqui.
import Anthropic from '@anthropic-ai/sdk';
import type { BetaRunnableTool } from '@anthropic-ai/sdk/lib/tools/BetaRunnableTool';
import { mensagemDoErro } from '../ia/pedir';

type Mensagem = Anthropic.Beta.BetaMessageParam;

export interface UsoDaVolta {
  entrada: number;
  saida: number;
  cacheLeitura: number;
  cacheEscrita: number;
}

export interface OpcoesDoCiclo {
  cliente: Anthropic;
  modelo: string;
  sistema: string;
  /** As ferramentas do app e as que rodam nos servidores da Anthropic (pesquisa e leitura na web). */
  ferramentas: (BetaRunnableTool | Anthropic.Beta.BetaToolUnion)[];
  /** O que já está gravado da conversa. */
  historico: Mensagem[];
  /** O pedido novo da pessoa. */
  pedido: Mensagem;
  sinal: AbortSignal;
  gravar(mensagens: Mensagem[]): void;
  usar(uso: UsoDaVolta, recusada: boolean): void;
  aoTexto(delta: string): void;
  aoPensamento(delta: string): void;
  aoMudar(): void;
}

/** Modelos que aceitam a troca automática de modelo quando o principal recusa ("default"). */
const COM_FALLBACK = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-opus-5', 'claude-fable-5-2', 'claude-fable-5-1']);
/** Pesquisa e leitura na web, nos servidores da Anthropic. Os modelos mais novos usam a versão que filtra os resultados. */
export function ferramentasDaWeb(modelo: string): Anthropic.Beta.BetaToolUnion[] {
  const nova = !/haiku/.test(modelo);
  return [
    nova ? { type: 'web_search_20260209', name: 'web_search', max_uses: 8 } : { type: 'web_search_20250305', name: 'web_search', max_uses: 8 },
    nova ? { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 6 } : { type: 'web_fetch_20250910', name: 'web_fetch', max_uses: 6 },
  ];
}

/** Quantas idas e voltas com ferramentas cabem num pedido. */
export const LIMITE_DE_PASSOS = 80;

const usoDe = (m: Anthropic.Beta.BetaMessage): UsoDaVolta => ({
  entrada: m.usage.input_tokens ?? 0,
  saida: m.usage.output_tokens ?? 0,
  cacheLeitura: m.usage.cache_read_input_tokens ?? 0,
  cacheEscrita: m.usage.cache_creation_input_tokens ?? 0,
});

const chamadasDe = (m: Mensagem | undefined): string[] =>
  m && m.role === 'assistant' && Array.isArray(m.content) ? m.content.flatMap((b) => (b.type === 'tool_use' ? [b.id] : [])) : [];

/**
 * Roda um pedido até o fim. Devolve o erro para mostrar à pessoa, ou null. Se a volta parar no meio
 * (a pessoa clicou em Parar, deu erro, acabou o limite de passos), as chamadas de ferramenta que ficaram
 * sem resposta ganham um resultado de erro, para a próxima volta seguir sem rejeição da API.
 */
export async function rodarCiclo(o: OpcoesDoCiclo): Promise<{ erro: string | null }> {
  let ultima: Mensagem | undefined = o.pedido;
  const gravar = (mensagens: Mensagem[]): void => {
    if (!mensagens.length) return;
    o.gravar(mensagens);
    ultima = mensagens[mensagens.length - 1];
    o.aoMudar();
  };
  const fecharPendentes = (motivo: string): void => {
    const ids = chamadasDe(ultima);
    if (ids.length) gravar([{ role: 'user', content: ids.map((id) => ({ type: 'tool_result' as const, tool_use_id: id, content: motivo, is_error: true })) }]);
  };

  gravar([o.pedido]);
  const mensagens = [...o.historico, o.pedido];
  const runner = o.cliente.beta.messages.toolRunner(
    {
      model: o.modelo,
      max_tokens: 64000,
      system: [{ type: 'text', text: o.sistema, cache_control: { type: 'ephemeral' } }],
      cache_control: { type: 'ephemeral' },
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort: 'high' },
      tools: o.ferramentas,
      messages: mensagens,
      // a conversa vai inteira a cada volta e fica só neste computador (sem conversa guardada no servidor)
      thread: false,
      max_iterations: LIMITE_DE_PASSOS,
      ...(COM_FALLBACK.has(o.modelo) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      stream: true,
    },
    { signal: o.sinal },
  );

  let gravadas = mensagens.length;
  let recusa = false;
  try {
    for await (const stream of runner) {
      // os resultados das ferramentas da volta anterior já estão no histórico do runner
      const novas = runner.params.messages.slice(gravadas);
      gravar(novas);
      gravadas += novas.length;

      stream.on('text', (delta) => o.aoTexto(delta));
      stream.on('thinking', (delta) => o.aoPensamento(delta));
      const resposta = await stream.finalMessage();
      gravar([{ role: 'assistant', content: resposta.content }]);
      gravadas += 1;
      recusa = resposta.stop_reason === 'refusal';
      o.usar(usoDe(resposta), recusa);
    }
    gravar(runner.params.messages.slice(gravadas));
    if (chamadasDe(ultima).length) {
      fecharPendentes('Limite de passos deste pedido. Resuma para a pessoa o que já foi feito e o que falta.');
      return { erro: `O assistente chegou ao limite de ${LIMITE_DE_PASSOS} passos neste pedido. Peça para ele continuar.` };
    }
    return { erro: recusa ? 'O modelo preferiu não responder a este pedido. Tente pedir de outro jeito.' : null };
  } catch (e) {
    if (o.sinal.aborted) {
      fecharPendentes('A pessoa interrompeu.');
      return { erro: null };
    }
    fecharPendentes('Falhou antes de terminar.');
    return { erro: e instanceof Anthropic.APIError || e instanceof Anthropic.APIConnectionError ? mensagemDoErro(e, o.modelo) : e instanceof Error ? e.message : String(e) };
  }
}
