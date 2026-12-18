import { useCallback, useEffect, useState } from 'react';
import type { Argumentos, Canal, Resposta } from '../../../shared/ipc';

const SEM_PONTE = 'Esta ação só funciona com a interface aberta dentro do app.';

/** Chama o processo principal. O erro que volta já traz a mensagem pronta para mostrar. */
export function chamar<K extends Canal>(canal: K, ...pedido: Argumentos<K>): Promise<Resposta<K>> {
  if (!window.gume) return Promise.reject(new Error(SEM_PONTE));
  return window.gume.chamar(canal, ...pedido);
}

export const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export type Chamada<T> =
  | { estado: 'carregando' }
  | { estado: 'pronto'; dados: T }
  | { estado: 'erro'; mensagem: string }
  /** A interface foi aberta fora do app (num navegador), sem a ponte para o processo principal. */
  | { estado: 'sem-ponte' };

type CanalSemPedido = { [K in Canal]: Argumentos<K> extends [] ? K : never }[Canal];

/**
 * Faz uma leitura sem parâmetros ao processo principal e acompanha o resultado.
 * `refazer` busca de novo mantendo na tela o que já estava (sem piscar "carregando").
 */
export function useChamada<K extends CanalSemPedido>(canal: K): [Chamada<Resposta<K>>, () => void, (dados: Resposta<K>) => void] {
  const [resultado, setResultado] = useState<Chamada<Resposta<K>>>({ estado: 'carregando' });
  const [rodada, setRodada] = useState(0);

  useEffect(() => {
    const ponte = window.gume;
    if (!ponte) {
      setResultado({ estado: 'sem-ponte' });
      return;
    }
    let ativo = true;
    (ponte.chamar as (c: Canal) => Promise<Resposta<K>>)(canal).then(
      (dados) => ativo && setResultado({ estado: 'pronto', dados }),
      (e: unknown) => ativo && setResultado({ estado: 'erro', mensagem: mensagemDe(e) }),
    );
    return () => {
      ativo = false;
    };
  }, [canal, rodada]);

  const refazer = useCallback(() => setRodada((n) => n + 1), []);
  const definir = useCallback((dados: Resposta<K>) => setResultado({ estado: 'pronto', dados }), []);
  return [resultado, refazer, definir];
}
