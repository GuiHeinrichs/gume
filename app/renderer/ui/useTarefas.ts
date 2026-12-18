// As tarefas longas do app (render, transcrição, publicação) vistas pela interface. Uma única escuta
// dos eventos do processo principal alimenta todas as telas.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { AlvoTarefa, Tarefa, TipoTarefa } from '../../../shared/tipos';

let tarefas: Tarefa[] = [];
let ligado = false;
const ouvintes = new Set<() => void>();

const avisar = (): void => ouvintes.forEach((fn) => fn());

function receber(t: Tarefa): void {
  tarefas = [t, ...tarefas.filter((x) => x.id !== t.id)].sort((a, b) => b.id - a.id).slice(0, 60);
  avisar();
}

function ligar(): void {
  const ponte = window.gume;
  if (ligado || !ponte) return;
  ligado = true;
  ponte.aoEvento('tarefas:mudou', receber);
  void ponte.chamar('tarefas:listar').then(
    (lista) => {
      const conhecidas = new Set(tarefas.map((t) => t.id));
      tarefas = [...tarefas, ...lista.filter((t) => !conhecidas.has(t.id))].sort((a, b) => b.id - a.id);
      avisar();
    },
    () => {},
  );
}

function assinar(fn: () => void): () => void {
  ligar();
  ouvintes.add(fn);
  return () => {
    ouvintes.delete(fn);
  };
}

export const emAndamento = (t: Tarefa | null | undefined): boolean => !!t && (t.estado === 'fila' || t.estado === 'rodando');

/** Todas as tarefas conhecidas, da mais nova para a mais antiga. */
export function useTarefas(): Tarefa[] {
  return useSyncExternalStore(assinar, () => tarefas);
}

/** A tarefa mais recente de um dos tipos para um alvo (um corte, uma fonte). */
export function useTarefaDe(tipos: TipoTarefa[], alvo: AlvoTarefa | null): Tarefa | null {
  const todas = useTarefas();
  if (!alvo) return null;
  return todas.find((t) => tipos.includes(t.tipo) && t.alvo?.tipo === alvo.tipo && t.alvo.id === alvo.id) ?? null;
}

/**
 * Chama `fn` uma vez quando a tarefa termina (concluída, com falha ou cancelada). Só vale para tarefas
 * que esta tela viu em andamento: uma tarefa que já estava terminada quando a tela abriu não dispara.
 */
export function useAoTerminar(tarefa: Tarefa | null, fn: (tarefa: Tarefa) => void): void {
  const acompanhadas = useRef(new Set<number>());
  const acao = useRef(fn);
  acao.current = fn;
  useEffect(() => {
    if (!tarefa) return;
    if (emAndamento(tarefa)) {
      acompanhadas.current.add(tarefa.id);
      return;
    }
    if (!acompanhadas.current.delete(tarefa.id)) return;
    acao.current(tarefa);
  }, [tarefa]);
}

/** Avisa a interface de uma tarefa que acabou de ser pedida, sem esperar o evento do processo principal. */
export function conhecerTarefa(t: Tarefa): void {
  if (!tarefas.some((x) => x.id === t.id)) receber(t);
}
