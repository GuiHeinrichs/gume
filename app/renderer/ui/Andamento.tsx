import type { Tarefa } from '../../../shared/tipos';
import { chamar } from './useChamada';

/** Uma tarefa em andamento: o que está sendo feito, quanto falta e o botão de cancelar. */
export function Andamento({ tarefa }: { tarefa: Tarefa }) {
  const pct = tarefa.progresso === null ? null : Math.round(tarefa.progresso * 100);
  return (
    <div className="cd andamento" role="status" aria-label="Andamento">
      <div className="andamento-linha">
        <strong>{tarefa.estado === 'fila' ? 'Na fila de tarefas' : tarefa.etapa}</strong>
        <span className="tn lb">{pct === null ? '' : `${pct}%`}</span>
        <button type="button" className="bt pq" onClick={() => void chamar('tarefas:cancelar', tarefa.id)}>
          Cancelar
        </button>
      </div>
      <div className={pct === null ? 'barra indefinida' : 'barra'} aria-hidden="true">
        <span style={pct === null ? undefined : { width: `${pct}%` }} />
      </div>
    </div>
  );
}
