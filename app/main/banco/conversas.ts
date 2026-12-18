// Conversas do Assistente. As mensagens ficam exatamente como a API devolveu (só se acrescenta, nunca se
// reescreve: o modelo confere o histórico entre uma volta e outra). O que cada ferramenta fez fica em `acoes`,
// para a tela desenhar os cartões sem ler o conteúdo do modelo.
import type Anthropic from '@anthropic-ai/sdk';
import type { AcaoDoAssistente, CartaoDaAcao, Conversa, ConversaAberta, ItemDaConversa, PedidoDeConfirmacao } from '../../../shared/tipos';
import { lerJson, type Banco } from './banco';
import { ErroDeUso } from './criadores';

type Mensagem = Anthropic.Beta.BetaMessageParam;
type Conteudo = Exclude<Mensagem['content'], undefined>;

export const TITULO_PADRAO = 'Nova conversa';
/** O bloco que o app junta a cada pedido (data e hora): vai para o modelo, mas não aparece como fala da pessoa. */
export const MARCA_DE_CONTEXTO = '<contexto-do-app>';

interface LinhaConversa {
  id: number;
  titulo: string;
  atualizada_em: string;
  entrada: number;
  saida: number;
}

const conversa = (l: LinhaConversa): Conversa => ({ id: Number(l.id), titulo: l.titulo, atualizadaEm: l.atualizada_em, entrada: Number(l.entrada), saida: Number(l.saida) });

export function criarConversa(banco: Banco, quando: Date = new Date()): Conversa {
  const agora = quando.toISOString();
  const { id } = banco.rodar('insert into conversas (criada_em, atualizada_em) values (:agora, :agora)', { agora });
  return conversaPorId(banco, id);
}

export function conversaPorId(banco: Banco, id: number): Conversa {
  const l = banco.uma<LinhaConversa>('select * from conversas where id = :id', { id });
  if (!l) throw new ErroDeUso('Essa conversa não existe mais.');
  return conversa(l);
}

export function listarConversas(banco: Banco): Conversa[] {
  return banco.todas<LinhaConversa>('select * from conversas order by atualizada_em desc, id desc').map(conversa);
}

export function removerConversa(banco: Banco, id: number): void {
  banco.rodar('delete from conversas where id = :id', { id });
}

/** O histórico no formato da API, na ordem em que aconteceu. */
export function historico(banco: Banco, id: number): Mensagem[] {
  return banco
    .todas<{ papel: 'user' | 'assistant'; conteudo: string }>('select papel, conteudo from mensagens where conversa_id = :id order by id', { id })
    .map((l) => ({ role: l.papel, content: lerJson<Conteudo>(l.conteudo, []) }) as Mensagem);
}

function textoDe(content: Mensagem['content']): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  const textos: string[] = [];
  for (const b of content) if (b.type === 'text' && !b.text.startsWith(MARCA_DE_CONTEXTO)) textos.push(b.text);
  return textos.join('\n');
}

/** Acrescenta mensagens ao fim da conversa. A primeira fala da pessoa vira o título. */
export function acrescentar(banco: Banco, id: number, mensagens: Mensagem[], quando: Date = new Date()): void {
  if (!mensagens.length) return;
  const agora = quando.toISOString();
  banco.transacao(() => {
    for (const m of mensagens) {
      banco.rodar('insert into mensagens (conversa_id, papel, conteudo, criada_em) values (:id, :papel, :conteudo, :agora)', {
        id,
        papel: m.role,
        conteudo: JSON.stringify(m.content),
        agora,
      });
    }
    const atual = conversaPorId(banco, id);
    const primeira = mensagens.find((m) => m.role === 'user' && textoDe(m.content).trim());
    const titulo = atual.titulo === TITULO_PADRAO && primeira ? textoDe(primeira.content).trim().replace(/\s+/g, ' ').slice(0, 60) : atual.titulo;
    banco.rodar('update conversas set atualizada_em = :agora, titulo = :titulo where id = :id', { id, agora, titulo });
  });
}

export function somarUso(banco: Banco, id: number, entrada: number, saida: number): void {
  banco.rodar('update conversas set entrada = entrada + :entrada, saida = saida + :saida where id = :id', { id, entrada, saida });
}

// ---------- Ações ----------

interface DadosDaAcao {
  tarefaId: number | null;
  cartao: CartaoDaAcao | null;
}

export function registrarAcao(banco: Banco, conversaId: number, toolUseId: string, nome: string, rotulo: string): void {
  banco.rodar(
    `insert into acoes (tool_use_id, conversa_id, nome, rotulo, estado, criada_em) values (:toolUseId, :conversaId, :nome, :rotulo, 'rodando', :agora)
     on conflict (tool_use_id) do update set estado = 'rodando', rotulo = excluded.rotulo`,
    { toolUseId, conversaId, nome, rotulo, agora: new Date().toISOString() },
  );
}

function dadosDaAcao(banco: Banco, toolUseId: string): DadosDaAcao {
  const l = banco.uma<{ dados: string | null }>('select dados from acoes where tool_use_id = :toolUseId', { toolUseId });
  return lerJson<DadosDaAcao>(l?.dados, { tarefaId: null, cartao: null });
}

export function ligarTarefa(banco: Banco, toolUseId: string, tarefaId: number): void {
  banco.rodar('update acoes set dados = :dados where tool_use_id = :toolUseId', { toolUseId, dados: JSON.stringify({ ...dadosDaAcao(banco, toolUseId), tarefaId }) });
}

export function concluirAcao(banco: Banco, toolUseId: string, estado: AcaoDoAssistente['estado'], resumo: string, cartao: CartaoDaAcao | null = null): void {
  const dados = { ...dadosDaAcao(banco, toolUseId), cartao };
  banco.rodar('update acoes set estado = :estado, resumo = :resumo, dados = :dados where tool_use_id = :toolUseId', {
    toolUseId,
    estado,
    resumo: resumo.slice(0, 400),
    dados: JSON.stringify(dados),
  });
}

function acoesDaConversa(banco: Banco, conversaId: number, rodando: boolean): Map<string, AcaoDoAssistente> {
  const mapa = new Map<string, AcaoDoAssistente>();
  for (const l of banco.todas<{ tool_use_id: string; nome: string; rotulo: string; estado: AcaoDoAssistente['estado']; resumo: string; dados: string | null }>(
    'select * from acoes where conversa_id = :conversaId',
    { conversaId },
  )) {
    const dados = lerJson<DadosDaAcao>(l.dados, { tarefaId: null, cartao: null });
    // sem o assistente rodando, uma ação "rodando" ficou para trás (o app fechou no meio)
    const interrompida = !rodando && l.estado === 'rodando';
    mapa.set(l.tool_use_id, {
      id: l.tool_use_id,
      nome: l.nome,
      rotulo: l.rotulo,
      estado: interrompida ? 'erro' : l.estado,
      resumo: interrompida ? 'Interrompida.' : l.resumo,
      tarefaId: dados.tarefaId,
      cartao: dados.cartao,
    });
  }
  return mapa;
}

const dominio = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** Uma pesquisa ou leitura na web (ferramentas que rodam nos servidores da Anthropic) como ação na tela. */
function acaoDaWeb(uso: { id: string; name: string; input: unknown }, resultado: Record<string, unknown> | undefined): AcaoDoAssistente {
  const entrada = (uso.input ?? {}) as { query?: string; url?: string };
  const conteudo = resultado?.content;
  const erro = conteudo && !Array.isArray(conteudo) && typeof conteudo === 'object' && 'error_code' in conteudo ? String((conteudo as { error_code: unknown }).error_code) : null;
  if (uso.name === 'web_search') {
    const itens = Array.isArray(conteudo)
      ? (conteudo as { type?: string; title?: string; url?: string; page_age?: string | null }[])
          .filter((r) => r.type === 'web_search_result' && r.url)
          .map((r) => ({ titulo: r.title || r.url || '', url: r.url ?? '', detalhe: [dominio(r.url ?? ''), r.page_age].filter(Boolean).join(' · ') }))
      : [];
    return {
      id: uso.id,
      nome: 'web_search',
      rotulo: `Pesquisando na web: "${entrada.query ?? ''}"`,
      estado: !resultado ? 'rodando' : erro ? 'erro' : 'ok',
      resumo: erro ? `A pesquisa falhou (${erro}).` : resultado ? `${itens.length} ${itens.length === 1 ? 'resultado' : 'resultados'}` : '',
      tarefaId: null,
      cartao: itens.length ? { tipo: 'links', itens: itens.slice(0, 6) } : null,
    };
  }
  const pagina = conteudo && !Array.isArray(conteudo) && typeof conteudo === 'object' ? (conteudo as { url?: string; document?: { title?: string } }) : null;
  return {
    id: uso.id,
    nome: uso.name,
    rotulo: `Lendo a página ${dominio(entrada.url ?? pagina?.url ?? '')}`,
    estado: !resultado ? 'rodando' : erro ? 'erro' : 'ok',
    resumo: erro ? `Não deu para ler a página (${erro}).` : (pagina?.document?.title ?? ''),
    tarefaId: null,
    cartao: null,
  };
}

/** A conversa como a tela mostra: falas, textos do assistente, resumos do pensamento e cartões das ações. */
export function abrirConversa(banco: Banco, id: number, rodando: boolean, pedido: PedidoDeConfirmacao | null): ConversaAberta {
  const acoes = acoesDaConversa(banco, id, rodando);
  const itens: ItemDaConversa[] = [];
  const mensagens = historico(banco, id);
  // os resultados das ferramentas da web vêm na mesma resposta, num bloco à parte
  const daWeb = new Map<string, Record<string, unknown>>();
  for (const m of mensagens) {
    if (m.role !== 'assistant' || !Array.isArray(m.content)) continue;
    for (const b of m.content as unknown as Record<string, unknown>[]) {
      if ((b.type === 'web_search_tool_result' || b.type === 'web_fetch_tool_result') && typeof b.tool_use_id === 'string') daWeb.set(b.tool_use_id, b);
    }
  }
  for (const m of mensagens) {
    if (m.role === 'user') {
      const texto = textoDe(m.content).trim();
      if (texto) itens.push({ tipo: 'voce', texto });
      continue;
    }
    if (!m.content) continue;
    if (typeof m.content === 'string') {
      if (m.content.trim()) itens.push({ tipo: 'texto', texto: m.content });
      continue;
    }
    for (const b of m.content) {
      if (b.type === 'text' && b.text.trim()) itens.push({ tipo: 'texto', texto: b.text });
      else if (b.type === 'thinking' && b.thinking.trim()) itens.push({ tipo: 'pensamento', texto: b.thinking });
      else if (b.type === 'tool_use') {
        itens.push({ tipo: 'acao', acao: acoes.get(b.id) ?? { id: b.id, nome: b.name, rotulo: b.name, estado: 'ok', resumo: '', tarefaId: null, cartao: null } });
      } else if (b.type === 'server_tool_use' && (b.name === 'web_search' || b.name === 'web_fetch')) {
        itens.push({ tipo: 'acao', acao: acaoDaWeb(b, daWeb.get(b.id)) });
      }
    }
  }
  return { conversa: conversaPorId(banco, id), itens, rodando, pedido };
}
