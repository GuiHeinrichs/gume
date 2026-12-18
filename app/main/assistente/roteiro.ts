// Dublê da API do Claude para os testes do Assistente: um `fetch` que responde cada pedido com uma mensagem
// roteirizada, no mesmo formato de streaming (SSE) da API. O cliente do SDK e o tool runner são os de verdade.
import Anthropic from '@anthropic-ai/sdk';

export type BlocoRoteirizado =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string }
  | { type: 'tool_use'; name: string; input: Record<string, unknown>; id?: string }
  /** Uma pesquisa na web feita no servidor, já com os resultados. */
  | { type: 'web_search'; query: string; resultados: { title: string; url: string }[] };

export interface RespostaRoteirizada {
  conteudo: BlocoRoteirizado[];
  parada?: 'end_turn' | 'tool_use' | 'refusal' | 'max_tokens';
  uso?: { entrada: number; saida: number };
}

/** O pedido como o roteiro enxerga: o corpo JSON que o SDK mandou. */
export interface PedidoRoteirizado {
  model: string;
  messages: Anthropic.Beta.BetaMessageParam[];
  tools?: { name?: string }[];
  system?: unknown;
}

export type Roteiro = (pedido: PedidoRoteirizado) => RespostaRoteirizada | Promise<RespostaRoteirizada>;

let contador = 0;

function sse(resposta: RespostaRoteirizada, modelo: string): string {
  const eventos: [string, unknown][] = [];
  const temFerramenta = resposta.conteudo.some((b) => b.type === 'tool_use');
  eventos.push([
    'message_start',
    {
      type: 'message_start',
      message: {
        id: `msg_teste_${++contador}`,
        type: 'message',
        role: 'assistant',
        model: modelo,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: resposta.uso?.entrada ?? 100, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    },
  ]);
  let index = -1;
  for (const b of resposta.conteudo) {
    index++;
    if (b.type === 'web_search') {
      // a pesquisa roda no servidor: o bloco da chamada e o bloco do resultado vêm na mesma resposta
      const id = `srvtoolu_teste_${++contador}`;
      eventos.push(['content_block_start', { type: 'content_block_start', index, content_block: { type: 'server_tool_use', id, name: 'web_search', input: {} } }]);
      eventos.push(['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ query: b.query }) } }]);
      eventos.push(['content_block_stop', { type: 'content_block_stop', index }]);
      index++;
      const content = b.resultados.map((r) => ({ type: 'web_search_result', title: r.title, url: r.url, encrypted_content: 'conteudo-de-teste', page_age: null }));
      eventos.push(['content_block_start', { type: 'content_block_start', index, content_block: { type: 'web_search_tool_result', tool_use_id: id, content } }]);
      eventos.push(['content_block_stop', { type: 'content_block_stop', index }]);
      continue;
    }
    if (b.type === 'text') {
      eventos.push(['content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }]);
      // em pedaços, como o streaming de verdade
      for (const pedaco of b.text.match(/.{1,24}/gs) ?? []) eventos.push(['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: pedaco } }]);
    } else if (b.type === 'thinking') {
      eventos.push(['content_block_start', { type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '', signature: '' } }]);
      eventos.push(['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking: b.thinking } }]);
      eventos.push(['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: 'assinatura-de-teste' } }]);
    } else {
      eventos.push(['content_block_start', { type: 'content_block_start', index, content_block: { type: 'tool_use', id: b.id ?? `toolu_teste_${++contador}`, name: b.name, input: {} } }]);
      eventos.push(['content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }]);
    }
    eventos.push(['content_block_stop', { type: 'content_block_stop', index }]);
  }
  eventos.push([
    'message_delta',
    { type: 'message_delta', delta: { stop_reason: resposta.parada ?? (temFerramenta ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { output_tokens: resposta.uso?.saida ?? 50 } },
  ]);
  eventos.push(['message_stop', { type: 'message_stop' }]);
  return eventos.map(([nome, dados]) => `event: ${nome}\ndata: ${JSON.stringify(dados)}\n\n`).join('');
}

/** Um `fetch` que responde cada pedido à API com o que o roteiro mandar. */
export function fetchDoRoteiro(roteiro: Roteiro): typeof fetch {
  return async (_url, init) => {
    if (init?.signal?.aborted) throw new DOMException('Pedido cancelado.', 'AbortError');
    const corpo = JSON.parse(String(init?.body ?? '{}')) as PedidoRoteirizado;
    const resposta = await roteiro(corpo);
    return new Response(sse(resposta, corpo.model), { status: 200, headers: { 'content-type': 'text/event-stream', 'request-id': 'req_teste' } });
  };
}

/** Um cliente do SDK de verdade, falando com o roteiro em vez da API. */
export function clienteDoRoteiro(roteiro: Roteiro): Anthropic {
  return new Anthropic({ apiKey: 'chave-de-teste', fetch: fetchDoRoteiro(roteiro), maxRetries: 0 });
}
