// A barra lateral: marca, seções agrupadas pelo caminho do corte (criar → publicar), o que está
// rodando agora e o modo recolhido (só ícones). O destaque da tela ativa é um elemento só, que
// desliza até o item escolhido.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GRUPOS, TELAS, type DefTela, type IdTela } from '../telas/telas';
import { Icone } from './icones';
import { Selo } from './Marca';
import { chamar } from './useChamada';
import { emAndamento, useTarefas } from './useTarefas';

const CHAVE = 'gume.lateral.recolhida';

/** Recolhida ou não: a escolha fica guardada neste computador. Ctrl+B alterna. */
export function useLateralRecolhida(): [boolean, () => void] {
  const [recolhida, setRecolhida] = useState(() => {
    try {
      return localStorage.getItem(CHAVE) === '1';
    } catch {
      return false;
    }
  });
  const alternar = useCallback(() => {
    setRecolhida((r) => {
      try {
        localStorage.setItem(CHAVE, r ? '0' : '1');
      } catch {
        // sem armazenamento local, a escolha vale só até fechar o app
      }
      return !r;
    });
  }, []);
  useEffect(() => {
    const tecla = (e: KeyboardEvent): void => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        alternar();
      }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [alternar]);
  return [recolhida, alternar];
}

interface Aviso {
  n: number;
  texto: string;
}

function ItemNav({ tela, atual, recolhida, aviso, irPara }: { tela: DefTela; atual: IdTela; recolhida: boolean; aviso: Aviso | null; irPara: (id: IdTela) => void }) {
  const dica = [recolhida ? tela.rotulo : null, aviso?.texto].filter(Boolean).join(' · ');
  return (
    <button type="button" className="nv" aria-current={tela.id === atual ? 'page' : undefined} title={dica || undefined} onClick={() => irPara(tela.id)}>
      <Icone nome={tela.icone} tamanho={19} />
      <span className="nv-rotulo">{tela.rotulo}</span>
      {aviso && (
        <span className="nv-conta tn" aria-hidden="true">
          {aviso.n > 99 ? '99+' : aviso.n}
        </span>
      )}
    </button>
  );
}

/** O que está rodando agora, no pé da barra: visível de qualquer tela. */
function TarefasAgora({ recolhida, aoExpandir }: { recolhida: boolean; aoExpandir: () => void }) {
  const ativas = useTarefas().filter(emAndamento);
  const atual = ativas.find((t) => t.estado === 'rodando') ?? ativas[0];
  if (!atual) return null;
  const pct = atual.progresso === null ? null : Math.round(atual.progresso * 100);
  const detalhe = [atual.estado === 'fila' ? 'Na fila' : atual.etapa, pct === null ? null : `${pct}%`, ativas.length > 1 ? `mais ${ativas.length - 1} na fila` : null].filter(Boolean).join(' · ');
  if (recolhida) {
    return (
      <div className="lateral-pe" role="status" aria-label="Tarefas em andamento">
        <button type="button" className="tarefa-mini" title={[atual.titulo, detalhe].filter(Boolean).join(' · ')} aria-label={`${atual.titulo}. Abrir a barra lateral`} onClick={aoExpandir}>
          <span className="tarefa-giro" aria-hidden="true" />
        </button>
      </div>
    );
  }
  return (
    <div className="lateral-pe" role="status" aria-label="Tarefas em andamento">
      <div className="tarefa-agora">
        <span className="tarefa-topo">
          <span className="tarefa-giro" aria-hidden="true" />
          <strong>{atual.titulo}</strong>
        </span>
        <span className="lb">{detalhe}</span>
        <div className={pct === null ? 'barra indefinida' : 'barra'} aria-hidden="true">
          <span style={pct === null ? undefined : { width: `${pct}%` }} />
        </div>
        <button type="button" className="bt pq txt" onClick={() => void chamar('tarefas:cancelar', atual.id)}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

export function Lateral({ atual, recolhida, aoAlternar, irPara }: { atual: IdTela; recolhida: boolean; aoAlternar: () => void; irPara: (id: IdTela) => void }) {
  const nav = useRef<HTMLElement>(null);
  const [fio, setFio] = useState<{ y: number; h: number } | null>(null);

  // quantos cortes prontos esperam um horário: aparece ao lado de Fila
  const [semHorario, setSemHorario] = useState(0);
  const rodando = useTarefas().filter(emAndamento).length;
  useEffect(() => {
    let vale = true;
    chamar('hoje:resumo').then(
      (r) => vale && setSemHorario(r.contagens.prontosSemHorario),
      () => null,
    );
    return () => {
      vale = false;
    };
  }, [atual, rodando]);

  // o destaque desliza até o item da tela ativa
  useLayoutEffect(() => {
    const item = nav.current?.querySelector<HTMLElement>('[aria-current="page"]');
    setFio(item ? { y: item.offsetTop, h: item.offsetHeight } : null);
  }, [atual, recolhida]);

  const avisoDe = (t: DefTela): Aviso | null =>
    t.id === 'fila' && semHorario > 0 ? { n: semHorario, texto: `${semHorario} ${semHorario === 1 ? 'corte pronto' : 'cortes prontos'} sem horário` } : null;

  return (
    <aside className={recolhida ? 'lateral recolhida' : 'lateral'}>
      <div className="lateral-painel">
        <header className="lateral-topo">
          <div className="marca">
            <Selo tamanho={30} />
            <strong>Gume</strong>
          </div>
          <button type="button" className="lateral-alternar" aria-label={recolhida ? 'Abrir a barra lateral' : 'Recolher a barra lateral'} aria-expanded={!recolhida} title={`${recolhida ? 'Abrir' : 'Recolher'} (Ctrl+B)`} onClick={aoAlternar}>
            <Icone nome={recolhida ? 'expandir' : 'recolher'} tamanho={18} />
          </button>
        </header>
        <nav className="lateral-nav" aria-label="Seções" ref={nav}>
          {fio && <span className="nv-fio" aria-hidden="true" style={{ transform: `translateY(${fio.y}px)`, height: fio.h }} />}
          {GRUPOS.map((g) => (
            <div className="nv-bloco" key={g.id}>
              {g.rotulo && <span className="nv-grupo">{g.rotulo}</span>}
              {TELAS.filter((t) => t.grupo === g.id).map((t) => (
                <ItemNav key={t.id} tela={t} atual={atual} recolhida={recolhida} aviso={avisoDe(t)} irPara={irPara} />
              ))}
            </div>
          ))}
        </nav>
        <TarefasAgora recolhida={recolhida} aoExpandir={aoAlternar} />
      </div>
    </aside>
  );
}
