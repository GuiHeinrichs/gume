import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { z } from 'zod';
import { mensagemDeValidacao } from '../../shared/esquemas';
import type { Canal, Envelope, Pedido, Resposta } from '../../shared/ipc';

export type Tratadores = {
  [K in Canal]: (pedido: Pedido<K>) => Resposta<K> | Promise<Resposta<K>>;
};

/** Todo canal que recebe parâmetros precisa de um esquema: o pedido só chega ao tratador depois de validado. */
export type Esquemas = {
  [K in Canal as Pedido<K> extends void ? never : K]: z.ZodType<Pedido<K>>;
};

const esperado = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { esperado?: unknown }).esperado === true;

/**
 * Liga cada canal do contrato ao seu tratador. A resposta viaja num envelope para que a mensagem
 * de erro chegue inteira à interface (o Electron, sozinho, embrulha o erro num texto técnico).
 */
export function registrarIpc(
  tratadores: Tratadores,
  esquemas: Esquemas,
  confiavel: (evento: IpcMainInvokeEvent) => boolean,
): void {
  for (const canal of Object.keys(tratadores) as Canal[]) {
    const tratar = tratadores[canal] as (pedido: unknown) => unknown;
    const esquema = (esquemas as Partial<Record<Canal, z.ZodType>>)[canal];

    ipcMain.handle(canal, async (evento, pedido: unknown): Promise<Envelope<unknown>> => {
      if (!confiavel(evento)) return { ok: false, falha: { mensagem: 'Origem não autorizada.', esperado: false } };
      try {
        let entrada: unknown = undefined;
        if (esquema) {
          const lido = esquema.safeParse(pedido);
          if (!lido.success) return { ok: false, falha: { mensagem: mensagemDeValidacao(lido.error), esperado: true } };
          entrada = lido.data;
        }
        return { ok: true, valor: await tratar(entrada) };
      } catch (e) {
        if (!esperado(e)) console.error(`[ipc] ${canal}:`, e);
        return { ok: false, falha: { mensagem: e instanceof Error ? e.message : String(e), esperado: esperado(e) } };
      }
    });
  }
}
