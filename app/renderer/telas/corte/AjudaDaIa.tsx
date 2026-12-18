// Botões de sugestão da IA no editor. A IA sugere, a pessoa escolhe: nada entra no corte sem um clique.
// Sem chave (ou quando a IA não responde), aparece o motivo e o caminho manual continua ali ao lado.
import { useState, type ReactNode } from 'react';
import type { QuadroDaFonte } from '../../../../shared/ipc';
import type { CorteEditor, GanchoSugerido, LegendaRevisada, PostSugerido, RetanguloCamera, Sugestao } from '../../../../shared/tipos';
import { chamar, mensagemDe } from '../../ui/useChamada';

type Estado<T> = { fase: 'parado' } | { fase: 'pedindo' } | { fase: 'pronto'; sugestao: Sugestao<T> } | { fase: 'erro'; mensagem: string };

function usePedido<T>(): [Estado<T>, (pedir: () => Promise<Sugestao<T>>) => void, () => void] {
  const [estado, setEstado] = useState<Estado<T>>({ fase: 'parado' });
  const pedir = (fn: () => Promise<Sugestao<T>>): void => {
    setEstado({ fase: 'pedindo' });
    fn().then(
      (sugestao) => setEstado({ fase: 'pronto', sugestao }),
      (e: unknown) => setEstado({ fase: 'erro', mensagem: mensagemDe(e) }),
    );
  };
  return [estado, pedir, () => setEstado({ fase: 'parado' })];
}

/** Motivo de não haver sugestão, ou o aviso que acompanha uma sugestão. */
function Recado<T>({ estado }: { estado: Estado<T> }) {
  if (estado.fase === 'erro') {
    return (
      <p className="erro" role="alert">
        {estado.mensagem}
      </p>
    );
  }
  if (estado.fase !== 'pronto') return null;
  if (estado.sugestao.tipo === 'sem-sugestao') {
    return (
      <p className="aviso" role="status">
        {estado.sugestao.motivo}
      </p>
    );
  }
  return estado.sugestao.aviso ? <p className="lb">{estado.sugestao.aviso}</p> : null;
}

function Botao<T>({ estado, rotulo, pedindo, aoClicar }: { estado: Estado<T>; rotulo: string; pedindo: string; aoClicar: () => void }) {
  return (
    <button type="button" className="bt pq" disabled={estado.fase === 'pedindo'} onClick={aoClicar}>
      {estado.fase === 'pedindo' ? pedindo : rotulo}
    </button>
  );
}

const Linha = ({ children }: { children: ReactNode }) => <div className="kv">{children}</div>;

function Gancho({ corte, aoEscolher }: { corte: CorteEditor; aoEscolher: (gancho: string) => void }) {
  const [estado, pedir] = usePedido<GanchoSugerido[]>();
  const ganchos = estado.fase === 'pronto' && estado.sugestao.tipo === 'ok' ? estado.sugestao.dados : [];
  return (
    <Linha>
      <div className="acoes">
        <Botao estado={estado} rotulo={ganchos.length ? 'Sugerir outros' : 'Sugerir ganchos'} pedindo="Ouvindo o corte…" aoClicar={() => pedir(() => chamar('ia:sugerirGancho', corte.id))} />
      </div>
      {ganchos.length > 0 && (
        <div className="lista sugestoes" role="group" aria-label="Ganchos sugeridos">
          {ganchos.map((g) => (
            <button key={g.texto} type="button" className="rw" onClick={() => aoEscolher(g.texto)}>
              <span className="rw-texto">
                <strong>{g.texto}</strong>
                <span className="lb">{g.porque}</span>
              </span>
              <span className="ch t">Usar</span>
            </button>
          ))}
        </div>
      )}
      <Recado estado={estado} />
    </Linha>
  );
}

function Post({ corte, aoEscolher }: { corte: CorteEditor; aoEscolher: (post: PostSugerido) => void }) {
  const [estado, pedir, limpar] = usePedido<PostSugerido>();
  const sugestao = estado.fase === 'pronto' && estado.sugestao.tipo === 'ok' ? estado.sugestao.dados : null;
  return (
    <Linha>
      <div className="acoes">
        <Botao estado={estado} rotulo={sugestao ? 'Sugerir outra' : 'Sugerir legenda e hashtags'} pedindo="Escrevendo…" aoClicar={() => pedir(() => chamar('ia:sugerirPost', corte.id))} />
      </div>
      {sugestao && (
        <div className="sugestao" role="group" aria-label="Legenda sugerida">
          <p>{sugestao.legenda}</p>
          <p className="lb">{sugestao.hashtags}</p>
          <div className="acoes">
            <button
              type="button"
              className="bt pq pr"
              onClick={() => {
                aoEscolher(sugestao);
                limpar();
              }}
            >
              Usar esta
            </button>
            <button type="button" className="bt pq txt" onClick={limpar}>
              Dispensar
            </button>
          </div>
        </div>
      )}
      <Recado estado={estado} />
    </Linha>
  );
}

function Legenda({ corte, texto, aoRevisar }: { corte: CorteEditor; texto: string; aoRevisar: (texto: string) => void }) {
  const [estado, pedir, limpar] = usePedido<LegendaRevisada>();
  const falaPortugues = /^pt/i.test(corte.idioma);
  const revisada = estado.fase === 'pronto' && estado.sugestao.tipo === 'ok' ? estado.sugestao.dados : null;
  const rodar = (traduzir: boolean): void => pedir(() => chamar('ia:revisarLegenda', { corteId: corte.id, texto, traduzir }));
  return (
    <Linha>
      <div className="acoes">
        {!falaPortugues && <Botao estado={estado} rotulo="Traduzir para o português" pedindo="Traduzindo…" aoClicar={() => rodar(true)} />}
        <Botao estado={estado} rotulo="Conferir nomes e gírias" pedindo="Conferindo…" aoClicar={() => rodar(false)} />
      </div>
      {revisada && (
        <div className="sugestao" role="group" aria-label="Legenda revisada">
          {revisada.mudancas.length ? (
            <ul>
              {revisada.mudancas.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          ) : (
            <p>A IA não achou nada para mudar.</p>
          )}
          <div className="acoes">
            {revisada.mudancas.length > 0 && (
              <button
                type="button"
                className="bt pq pr"
                onClick={() => {
                  aoRevisar(revisada.texto);
                  limpar();
                }}
              >
                Aplicar no texto
              </button>
            )}
            <button type="button" className="bt pq txt" onClick={limpar}>
              Dispensar
            </button>
          </div>
        </div>
      )}
      <Recado estado={estado} />
    </Linha>
  );
}

function Camera({ corte, tempo, aoAchar }: { corte: CorteEditor; tempo: number; aoAchar: (camera: RetanguloCamera, quadro: QuadroDaFonte) => void }) {
  const [fase, setFase] = useState<'parado' | 'pedindo'>('parado');
  const [recado, setRecado] = useState<{ tipo: 'aviso' | 'erro' | 'ok'; texto: string } | null>(null);
  async function achar(): Promise<void> {
    if (!corte.fonte) return;
    setFase('pedindo');
    setRecado(null);
    try {
      const r = await chamar('ia:acharCamera', { fonteId: corte.fonte.id, t: tempo });
      if (r.tipo === 'ok' && r.quadro) {
        aoAchar(r.dados.camera, r.quadro);
        setRecado({ tipo: 'ok', texto: `${r.dados.observacao || 'Webcam encontrada.'} Confira o retângulo no quadro antes de renderizar.` });
      } else if (r.tipo === 'sem-sugestao') {
        setRecado({ tipo: 'aviso', texto: r.motivo });
      }
    } catch (e) {
      setRecado({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setFase('parado');
    }
  }
  return (
    <>
      <button type="button" className="bt pq" disabled={fase === 'pedindo'} onClick={() => void achar()}>
        {fase === 'pedindo' ? 'Procurando a webcam…' : 'Achar a webcam com a IA'}
      </button>
      {recado && (
        <p className={recado.tipo === 'ok' ? 'ok' : recado.tipo} role={recado.tipo === 'erro' ? 'alert' : 'status'} style={{ flexBasis: '100%' }}>
          {recado.texto}
        </p>
      )}
    </>
  );
}

export const AjudaDaIa = { Gancho, Post, Legenda, Camera };
