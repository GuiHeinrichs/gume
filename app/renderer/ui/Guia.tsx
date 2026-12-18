// Guia de configuração: aparece no primeiro acesso e pode ser reaberto por Ajustes ou pelo painel Hoje.
// Mostra o que precisa estar pronto para o Gume trabalhar sozinho e deixa ligar o automático ali mesmo.
import { useEffect, useRef } from 'react';
import type { AbaAjustes, IdTela } from '../telas/telas';
import { useAutomacao, type PassoDaAutomacao } from './automacao';
import { Icone } from './icones';
import { Selo } from './Marca';

const CHAVE = 'gume.guia.visto';

/** O guia já foi visto neste computador? */
export function guiaVisto(): boolean {
  try {
    return localStorage.getItem(CHAVE) === '1';
  } catch {
    return true;
  }
}

export function marcarGuiaVisto(): void {
  try {
    localStorage.setItem(CHAVE, '1');
  } catch {
    // sem armazenamento local, o guia volta a aparecer na próxima abertura
  }
}

function Estado({ passo }: { passo: PassoDaAutomacao }) {
  if (passo.pronto === true) {
    return (
      <span className="guia-marca feito" aria-hidden="true">
        <Icone nome="feito" tamanho={13} traco={3} />
      </span>
    );
  }
  return <span className={passo.pronto === false ? 'guia-marca falta' : 'guia-marca'} aria-hidden="true" />;
}

export function Guia({ aberto, aoFechar, irPara }: { aberto: boolean; aoFechar: () => void; irPara: (tela: IdTela, aba?: AbaAjustes) => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const a = useAutomacao(aberto);

  useEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    if (aberto && !d.open) d.showModal();
    if (!aberto && d.open) d.close();
  }, [aberto]);

  const abrir = (p: PassoDaAutomacao): void => {
    aoFechar();
    irPara(p.destino.tela, p.destino.aba);
  };
  const pct = Math.round((a.prontos / a.total) * 100);

  return (
    <dialog
      ref={dialogo}
      className="guia"
      aria-labelledby="guia-titulo"
      onClose={aoFechar}
      onClick={(e) => {
        // clique fora do cartão fecha
        if (e.target === dialogo.current) aoFechar();
      }}
    >
      {aberto && (
        <div className="guia-cartao">
          <header className="guia-topo">
            <Selo tamanho={40} />
            <div className="guia-titulo">
              <h2 id="guia-titulo">Deixe o Gume trabalhando sozinho</h2>
              <p>Com isto pronto, você pede no Assistente e ele acha os momentos, corta, agenda no TikTok e aprende com os números.</p>
            </div>
            <button type="button" className="guia-fechar" aria-label="Fechar o guia" onClick={aoFechar}>
              <Icone nome="fechar" tamanho={18} />
            </button>
          </header>

          <div className="guia-progresso" role="status">
            <div className="barra" aria-hidden="true">
              <span style={{ width: `${pct}%` }} />
            </div>
            <span className="lb tn">
              {a.prontos} de {a.total} prontos
            </span>
          </div>

          <div className="guia-corpo">
            <section className="guia-secao" aria-label="O que precisa estar pronto">
              <h3>O que precisa estar pronto</h3>
              <ul className="guia-lista">
                {a.passos.map((p) => (
                  <li key={p.id} className="guia-passo">
                    <Estado passo={p} />
                    <span className="guia-texto">
                      <strong>{p.titulo}</strong>
                      <span className="lb">{p.porque}</span>
                      <span className={p.pronto === true ? 'guia-estado e-pronto' : p.pronto === false ? 'guia-estado e-falta' : 'guia-estado'}>
                        <span className="so-leitor">{p.pronto === true ? 'Pronto: ' : p.pronto === false ? 'Falta: ' : ''}</span>
                        {p.estado}
                      </span>
                    </span>
                    <span className="guia-acoes">
                      {p.id === 'tiktok' && p.pronto !== true && (
                        <button type="button" className="bt pq" disabled={a.conferindo} onClick={() => void a.conferirTikTok()}>
                          {a.conferindo ? 'Conferindo…' : 'Conferir agora'}
                        </button>
                      )}
                      {p.pronto !== true && (
                        <button type="button" className="bt pq txt" onClick={() => abrir(p)}>
                          {p.destino.rotulo}
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="guia-secao" aria-label="Ligar o automático">
              <h3>Ligar o automático</h3>
              <ul className="guia-lista">
                {a.interruptores.map((i) => (
                  <li key={i.id}>
                    <label className="guia-passo guia-interruptor">
                      <span className="guia-texto">
                        <strong>{i.titulo}</strong>
                        <span className="lb">{i.detalhe}</span>
                      </span>
                      <input type="checkbox" role="switch" className="interruptor" checked={i.ligado} onChange={(e) => void a.mudar(i.id, e.target.checked)} />
                    </label>
                  </li>
                ))}
              </ul>
            </section>
            {a.erro && (
              <p className="erro" role="alert">
                {a.erro}
              </p>
            )}
          </div>

          <footer className="guia-pe">
            <span className="lb">Dá para abrir este guia de novo em Ajustes.</span>
            <button type="button" className="bt" onClick={aoFechar}>
              {a.prontos === a.total ? 'Concluir' : 'Agora não'}
            </button>
            <button type="button" className="bt pr" onClick={() => { aoFechar(); irPara('assistente'); }}>
              Ir para o Assistente
            </button>
          </footer>
        </div>
      )}
    </dialog>
  );
}
