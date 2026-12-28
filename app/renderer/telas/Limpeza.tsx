// Ajustes → Espaço em disco: apagar os vídeos de cortes já publicados, à mão ou uma vez por dia.
import { useState } from 'react';
import type { AjustesDaLimpeza, ItemDaLimpeza, ListaDaLimpeza } from '../../../shared/tipos';
import { Andamento } from '../ui/Andamento';
import { Aviso, Resultado, Secao, type Retorno } from '../ui/Tela';
import { fmtQuando, fmtTamanho } from '../ui/tempo';
import { chamar, mensagemDe, useChamada } from '../ui/useChamada';
import { conhecerTarefa, emAndamento, useAoTerminar, useTarefaDe } from '../ui/useTarefas';

const DIAS = [7, 15, 30, 60, 90];
const videos = (n: number): string => `${n} ${n === 1 ? 'vídeo' : 'vídeos'}`;

function Itens({ titulo, itens, aoManter }: { titulo: string; itens: ItemDaLimpeza[]; aoManter?: (id: number) => void }) {
  if (!itens.length) return null;
  return (
    <div className="cd lista limpeza-itens" role="group" aria-label={titulo}>
      <div className="rw">
        <strong className="rw-texto">{titulo}</strong>
      </div>
      {itens.map((i) => (
        <div className="rw" key={i.id}>
          <span className="rw-texto">
            <span>{i.titulo}</span>
            <span className="lb">
              Parado desde {fmtQuando(i.quando)} · {fmtTamanho(i.bytes)}
            </span>
          </span>
          {aoManter && (
            <button type="button" className="bt pq txt" aria-label={`Manter sempre: ${i.titulo}`} onClick={() => aoManter(i.id)}>
              Manter sempre
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function EspacoEmDisco() {
  const [painel, refazer, definir] = useChamada('limpeza:abrir');
  const [lista, setLista] = useState<ListaDaLimpeza | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [retorno, setRetorno] = useState<Retorno>(null);
  const tarefa = useTarefaDe(['limpeza'], { tipo: 'limpeza', id: 0 });
  const limpando = emAndamento(tarefa);

  async function agir(acao: () => Promise<void>): Promise<void> {
    setOcupado(true);
    setRetorno(null);
    try {
      await acao();
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setOcupado(false);
    }
  }

  useAoTerminar(tarefa, (t) => {
    setLista(null);
    refazer();
    if (t.estado === 'concluida') setRetorno({ tipo: 'ok', texto: 'Limpeza concluída.' });
    else if (t.erro) setRetorno({ tipo: 'erro', texto: t.erro });
  });

  const conferir = (): Promise<void> =>
    agir(async () => {
      setLista(await chamar('limpeza:conferir'));
      refazer();
    });
  const gravar = (ajustes: AjustesDaLimpeza): Promise<void> => agir(async () => definir(await chamar('limpeza:gravar', ajustes)));
  // outra regra, outra lista: o automático volta a esperar a conferência
  const mudarRegra = (ajustes: AjustesDaLimpeza): Promise<void> => {
    setLista(null);
    return gravar({ ...ajustes, automatica: false });
  };
  const manter = (corteId: number, valor: boolean): Promise<void> =>
    agir(async () => {
      await chamar('limpeza:manter', { corteId, manter: valor });
      setLista(await chamar('limpeza:conferir'));
    });
  const apagar = (l: ListaDaLimpeza): Promise<void> =>
    agir(async () => conhecerTarefa(await chamar('limpeza:limpar', { cortes: l.cortes.map((i) => i.id), fontes: l.fontes.map((i) => i.id) })));

  return (
    <Secao
      titulo="Espaço em disco"
      nota="Só o vídeo sai: título, legenda, miniatura e números continuam no Gume. Rascunhos, cortes na fila e vídeos que você adicionou do computador nunca são apagados."
    >
      <Resultado chamada={painel}>
        {({ ajustes, conferida, ultima }) => (
          <>
            <div className="cd">
              <div className="rw">
                <label className="rw-texto" htmlFor="limpeza-dias">
                  <strong>Apagar cortes publicados há mais de</strong>
                </label>
                <select className="cp limpeza-dias" id="limpeza-dias" value={ajustes.dias} disabled={ocupado || limpando} onChange={(e) => void mudarRegra({ ...ajustes, dias: Number(e.target.value) })}>
                  {DIAS.map((d) => (
                    <option key={d} value={d}>
                      {d} dias
                    </option>
                  ))}
                </select>
              </div>
              <label className="rw">
                <span className="rw-texto">
                  <strong>Apagar também os vídeos originais</strong>
                  <span className="lb">Só os que o Gume baixou, parados pelo mesmo prazo e sem rascunho ou corte na fila. Para refazer um corte, seria preciso baixar de novo.</span>
                </span>
                <input type="checkbox" role="switch" className="interruptor" checked={ajustes.fontes} disabled={ocupado || limpando} onChange={(e) => void mudarRegra({ ...ajustes, fontes: e.target.checked })} />
              </label>
              <label className="rw">
                <span className="rw-texto">
                  <strong>Limpar sozinho, uma vez por dia</strong>
                  <span className="lb">{conferida ? 'Com o app aberto. Apaga sem perguntar.' : 'Para ligar, veja antes o que seria apagado com estes ajustes.'}</span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  className="interruptor"
                  checked={ajustes.automatica}
                  disabled={ocupado || (!conferida && !ajustes.automatica)}
                  onChange={(e) => void gravar({ ...ajustes, automatica: e.target.checked })}
                />
              </label>
              <div className="rw">
                <span className="rw-texto lb">
                  {ultima ? `Última limpeza em ${fmtQuando(ultima.feitaEm)}${ultima.automatica ? ' (automática)' : ''}: ${videos(ultima.itens.length)}, ${fmtTamanho(ultima.bytes)}.` : 'Nenhuma limpeza ainda.'}
                </span>
                <button type="button" className="bt pq" disabled={ocupado || limpando} onClick={() => void conferir()}>
                  Ver o que seria apagado
                </button>
              </div>
            </div>
            {ultima && (
              <details className="avancadas">
                <summary>O que saiu na última limpeza</summary>
                <p className="lb">{ultima.itens.join(' · ')}</p>
              </details>
            )}
          </>
        )}
      </Resultado>
      {tarefa && limpando && <Andamento tarefa={tarefa} />}
      {lista && !limpando && (
        <>
          <Itens titulo="Cortes publicados" itens={lista.cortes} aoManter={(id) => void manter(id, true)} />
          <Itens titulo="Vídeos originais" itens={lista.fontes} />
          {lista.mantidos.length > 0 && (
            <details className="avancadas">
              <summary>Mantidos sempre ({lista.mantidos.length})</summary>
              <div className="cd lista">
                {lista.mantidos.map((m) => (
                  <div className="rw" key={m.id}>
                    <span className="rw-texto">{m.titulo}</span>
                    <button type="button" className="bt pq txt" aria-label={`Deixar de manter: ${m.titulo}`} onClick={() => void manter(m.id, false)}>
                      Deixar de manter
                    </button>
                  </div>
                ))}
              </div>
            </details>
          )}
          {lista.bytes > 0 ? (
            <div className="acoes">
              <button type="button" className="bt per" disabled={ocupado} onClick={() => void apagar(lista)}>
                Apagar de vez {videos(lista.cortes.length + lista.fontes.length)} ({fmtTamanho(lista.bytes)})
              </button>
              <span className="lb">Não passa pela Lixeira.{lista.livre !== null && ` O disco tem ${fmtTamanho(lista.livre)} livres.`}</span>
            </div>
          ) : (
            <p className="lb">Nada para apagar com estes ajustes.</p>
          )}
        </>
      )}
      <Aviso retorno={retorno} />
    </Secao>
  );
}
