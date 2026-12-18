// IA com a chave da própria pessoa. Só o processo principal fala com a API.
import Anthropic from '@anthropic-ai/sdk';
import type { TesteIa } from '../../../shared/tipos';

export const MODELO_PADRAO = 'claude-opus-5-5';

export const MODELOS = [
  { id: 'claude-opus-5-5', nome: 'Claude Opus 5.5 (padrão)' },
  { id: 'claude-sonnet-5-5', nome: 'Claude Sonnet 5.5 (mais rápido e barato)' },
  { id: 'claude-haiku-5-5', nome: 'Claude Haiku 5.5 (o mais barato)' },
];

/** Confere a chave consultando o modelo escolhido. Não gasta tokens. */
export async function testarChave(chave: string, modelo: string): Promise<TesteIa> {
  const cliente = new Anthropic({ apiKey: chave, maxRetries: 0, timeout: 15_000 });
  try {
    const info = await cliente.models.retrieve(modelo);
    return { ok: true, mensagem: `Chave aceita. Modelo disponível: ${info.display_name}.` };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) {
      return { ok: false, mensagem: 'A Anthropic recusou a chave. Confira se ela foi copiada inteira e se continua ativa.' };
    }
    if (e instanceof Anthropic.PermissionDeniedError) {
      return { ok: false, mensagem: 'A chave é válida, mas não tem permissão para este modelo.' };
    }
    if (e instanceof Anthropic.NotFoundError) {
      return { ok: false, mensagem: `A chave é válida, mas o modelo "${modelo}" não existe para ela. Escolha outro modelo.` };
    }
    if (e instanceof Anthropic.RateLimitError) {
      return { ok: false, mensagem: 'A chave é válida, mas atingiu o limite de uso agora. Tente de novo em instantes.' };
    }
    if (e instanceof Anthropic.APIConnectionError) {
      return { ok: false, mensagem: 'Não consegui falar com a Anthropic. Confira a conexão com a internet.' };
    }
    if (e instanceof Anthropic.APIError) {
      return { ok: false, mensagem: `A Anthropic respondeu com erro ${e.status ?? 'desconhecido'}. Tente de novo mais tarde.` };
    }
    throw e;
  }
}
