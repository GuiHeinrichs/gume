// Uma chamada estruturada à API do Claude: entra um pedido com esquema, sai um dado já validado,
// uma recusa ou uma falha com mensagem pronta. Sem Electron e com o cliente injetável, para testar.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { z } from 'zod';

export interface UsoDaChamada {
  entrada: number;
  saida: number;
  cacheLeitura: number;
  cacheEscrita: number;
}

export type BlocoDeConteudo =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg' | 'image/png'; data: string } };

export interface PedidoIa<T> {
  modelo: string;
  /** Quem a IA é e o que se espera dela nesta tarefa. */
  sistema: string;
  conteudo: BlocoDeConteudo[];
  esquema: z.ZodType<T>;
}

export type RespostaIa<T> =
  | { tipo: 'ok'; dados: T; uso: UsoDaChamada }
  /** A API recusou responder: o app segue sem sugestão. */
  | { tipo: 'recusa'; uso: UsoDaChamada }
  | { tipo: 'falha'; mensagem: string; uso: UsoDaChamada | null };

interface RespostaDoCliente {
  parsed_output?: unknown;
  stop_reason?: string | null;
  usage?: {
    input_tokens?: number | null;
    output_tokens?: number | null;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  } | null;
}

/** O pedaço do cliente da Anthropic que o app usa. Nos testes entra um cliente de mentira. */
export interface ClienteIa {
  messages: { parse(params: never): Promise<RespostaDoCliente> };
}

export function criarCliente(chave: string): ClienteIa {
  return new Anthropic({ apiKey: chave, maxRetries: 2, timeout: 180_000 }) as unknown as ClienteIa;
}

const usoDe = (r: RespostaDoCliente): UsoDaChamada => ({
  entrada: r.usage?.input_tokens ?? 0,
  saida: r.usage?.output_tokens ?? 0,
  cacheLeitura: r.usage?.cache_read_input_tokens ?? 0,
  cacheEscrita: r.usage?.cache_creation_input_tokens ?? 0,
});

export function mensagemDoErro(e: unknown, modelo: string): string {
  if (e instanceof Anthropic.AuthenticationError) return 'A Anthropic recusou a chave. Confira a chave em Ajustes.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'A chave não tem permissão para este modelo. Troque o modelo em Ajustes.';
  if (e instanceof Anthropic.NotFoundError) return `O modelo "${modelo}" não existe para esta chave. Troque o modelo em Ajustes.`;
  if (e instanceof Anthropic.RateLimitError) return 'A chave atingiu o limite de uso agora. Tente de novo em instantes.';
  if (e instanceof Anthropic.APIConnectionError) return 'Não consegui falar com a Anthropic. Confira a conexão com a internet.';
  if (e instanceof Anthropic.APIError) return `A Anthropic respondeu com erro ${e.status ?? 'desconhecido'}. Tente de novo mais tarde.`;
  return e instanceof Error ? e.message : String(e);
}

/** As regras da conta entram no fim das instruções: valem por cima dos critérios gerais da tarefa. */
export const comRegras = (sistema: string, regras: string | undefined): string => (regras?.trim() ? `${sistema}

${regras.trim()}` : sistema);

export async function pedir<T>(cliente: ClienteIa, pedido: PedidoIa<T>): Promise<RespostaIa<T>> {
  let resposta: RespostaDoCliente;
  try {
    const params = {
      model: pedido.modelo,
      max_tokens: 16000,
      system: pedido.sistema,
      messages: [{ role: 'user', content: pedido.conteudo }],
      output_config: { format: zodOutputFormat(pedido.esquema) },
    };
    resposta = await cliente.messages.parse(params as never);
  } catch (e) {
    return { tipo: 'falha', mensagem: mensagemDoErro(e, pedido.modelo), uso: null };
  }
  const uso = usoDe(resposta);
  if (resposta.stop_reason === 'refusal') return { tipo: 'recusa', uso };
  if (resposta.stop_reason === 'max_tokens') return { tipo: 'falha', mensagem: 'A resposta da IA ficou longa demais e foi cortada.', uso };
  const lido = pedido.esquema.safeParse(resposta.parsed_output);
  if (!lido.success) return { tipo: 'falha', mensagem: 'A IA respondeu fora do formato esperado.', uso };
  return { tipo: 'ok', dados: lido.data, uso };
}
