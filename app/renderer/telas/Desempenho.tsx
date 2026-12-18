import { useRef, useState } from 'react';
import type { ColetaDeDesempenho, Desempenho as DadosDoDesempenho, DimensaoDeDesempenho } from '../../../shared/tipos';
import { Andamento } from '../ui/Andamento';
import { Icone } from '../ui/icones';
import { Aviso, Resultado, Tela, type Retorno } from '../ui/Tela';
import { fmtDuracao, fmtQuando } from '../ui/tempo';
import { chamar, mensagemDe, useChamada } from '../ui/useChamada';
import { conhecerTarefa, emAndamento, useAoTerminar, useTarefaDe } from '../ui/useTarefas';

const nf = new Intl.NumberFormat('pt-BR');
const num = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : nf.format(n));
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;
const quandoFoi = (q: string): string => (q.length === 10 ? `${q.slice(8, 10)}/${q.slice(5, 7)}` : fmtQuando(q));

// ---------- Números do topo ----------

function Numeros({ d }: { d: DadosDoDesempenho }) {
  const r = d.resumo;
  return (
    <section className="numeros" aria-label="Resumo">
      <div className="cd numero">
        <span className="lb">Posts com números</span>
        <strong className="tn">{num(r.posts)}</strong>
      </div>
      <div className="cd numero">
        <span className="lb">Views somadas</span>
        <strong className="tn">{num(r.views)}</strong>
      </div>
      <div className="cd numero">
        <span className="lb">Mediana por post</span>
        <strong className="tn">{num(r.mediana)}</strong>
      </div>
      <div className="cd numero">
        <span className="lb">Mais visto</span>
        <strong className="tn">{r.melhor ? num(r.melhor.views) : '—'}</strong>
        {r.melhor && <span className="lb numero-nota">{r.melhor.titulo}</span>}
      </div>
    </section>
  );
}

// ---------- Faixas: uma régua só para todas as dimensões ----------

function Faixas({ dimensao, maximo, mediana }: { dimensao: DimensaoDeDesempenho; maximo: number; mediana: number }) {
  const [dica, setDica] = useState<number | null>(null);
  const pct = (v: number): string => `${Math.min(100, (v / Math.max(1, maximo)) * 100).toFixed(2)}%`;
  return (
    <div className="cd faixas" role="group" aria-label={dimensao.nome}>
      <strong className="faixas-titulo">{dimensao.nome}</strong>
      <div className="faixas-linhas">
        {dimensao.faixas.map((f, i) => (
          <div
            key={f.rotulo}
            className="faixa-linha"
            onMouseEnter={() => setDica(i)}
            onMouseLeave={() => setDica((atual) => (atual === i ? null : atual))}
          >
            <span className="faixa-rotulo">{f.rotulo}</span>
            <span className="faixa-trilho">
              <span className={f.destaque === 'mais' ? 'faixa-barra forte' : 'faixa-barra'} style={{ width: pct(f.mediana) }} />
              <span className="faixa-media" style={{ left: pct(mediana) }} aria-hidden="true" />
              {dica === i && (
                <span className="faixa-dica" role="tooltip">
                  <strong className="tn">{num(f.mediana)} views</strong>
                  <span>mediana de {plural(f.posts, 'post', 'posts')}</span>
                  <span>conta: {num(mediana)}</span>
                </span>
              )}
            </span>
            <span className="faixa-valor tn">{num(f.mediana)}</span>
            <span className="faixa-posts lb tn" title={`${f.posts} ${f.posts === 1 ? 'post' : 'posts'} nesta faixa`}>{f.posts}</span>
            {f.destaque === 'mais' ? <span className="ch g">rende mais</span> : f.destaque === 'menos' ? <span className="ch">rende menos</span> : <span />}
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Views somadas a cada leitura ----------

const L = 1000;
const A = 160;
function Evolucao({ coletas }: { coletas: ColetaDeDesempenho[] }) {
  const area = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const maximo = Math.max(1, ...coletas.map((c) => c.views));
  const x = (i: number): number => (coletas.length > 1 ? (i / (coletas.length - 1)) * L : L / 2);
  const y = (v: number): number => A - 4 - (v / maximo) * (A - 16);
  const linha = coletas.map((c, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(c.views).toFixed(1)}`).join(' ');
  const atual = cursor === null ? null : coletas[cursor];
  const resumo = `Views somadas em ${plural(coletas.length, 'leitura', 'leituras')}: de ${num(coletas[0]?.views)} em ${quandoFoi(coletas[0]?.quando ?? '')} a ${num(coletas.at(-1)?.views)} em ${quandoFoi(coletas.at(-1)?.quando ?? '')}.`;

  return (
    <div
      className="evolucao"
      ref={area}
      onMouseMove={(e) => {
        const caixa = area.current?.getBoundingClientRect();
        if (!caixa?.width) return;
        const f = Math.max(0, Math.min(1, (e.clientX - caixa.left) / caixa.width));
        setCursor(Math.round(f * (coletas.length - 1)));
      }}
      onMouseLeave={() => setCursor(null)}
    >
      <span className="evolucao-max lb tn" aria-hidden="true">
        {num(maximo)} views
      </span>
      <svg viewBox={`0 0 ${L} ${A}`} preserveAspectRatio="none" role="img" aria-label={resumo}>
        <line className="evolucao-base" x1="0" x2={L} y1={A - 4} y2={A - 4} vectorEffect="non-scaling-stroke" />
        <path className="evolucao-linha" d={linha} vectorEffect="non-scaling-stroke" />
      </svg>
      {coletas.map((c, i) => (
        <span key={c.quando} className={i === cursor ? 'evolucao-ponto on' : 'evolucao-ponto'} style={{ left: `${(x(i) / L) * 100}%`, top: `calc(${((y(c.views) / A) * 100).toFixed(2)}% - ${((y(c.views) / A) * 22).toFixed(1)}px)` }} aria-hidden="true" />
      ))}
      {atual && cursor !== null && (
        <>
          <span className="trilhas-cursor" style={{ left: `${(x(cursor) / L) * 100}%`, bottom: 0 }} aria-hidden="true" />
          <div className={x(cursor) / L > 0.7 ? 'trilhas-dica esq' : 'trilhas-dica'} style={{ left: `${(x(cursor) / L) * 100}%` }} aria-hidden="true">
            <strong className="tn">{quandoFoi(atual.quando)}</strong>
            <span className="tn">{num(atual.views)} views somadas</span>
            <span className="tn">{plural(atual.posts, 'post lido', 'posts lidos')}</span>
          </div>
        </>
      )}
      <div className="trilhas-eixo lb tn" aria-hidden="true">
        <span className="ini" style={{ left: 0 }}>
          {quandoFoi(coletas[0]?.quando ?? '')}
        </span>
        <span className="fim" style={{ left: '100%' }}>
          {quandoFoi(coletas.at(-1)?.quando ?? '')}
        </span>
      </div>
    </div>
  );
}

// ---------- A tela ----------

export function Desempenho({ aoAbrirCorte }: { aoAbrirCorte: (id: number) => void }) {
  const [dados, recarregar, definir] = useChamada('desempenho:abrir');
  const [retorno, setRetorno] = useState<Retorno>(null);
  const tarefa = useTarefaDe(['desempenho'], { tipo: 'conta', id: 0 });
  useAoTerminar(tarefa, (t) => {
    recarregar();
    if (t.estado === 'concluida') setRetorno({ tipo: 'ok', texto: 'Números atualizados.' });
    else if (t.estado === 'falhou') setRetorno({ tipo: 'erro', texto: t.erro ?? 'A leitura falhou.' });
    else setRetorno({ tipo: 'ok', texto: 'Leitura cancelada.' });
  });
  const lendo = emAndamento(tarefa);

  async function coletar(): Promise<void> {
    setRetorno(null);
    try {
      conhecerTarefa(await chamar('desempenho:coletar'));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  return (
    <Resultado chamada={dados}>
      {(d) => {
        const maximo = Math.max(1, ...d.dimensoes.flatMap((x) => x.faixas.map((f) => f.mediana)));
        return (
          <Tela
            classe="tela-desempenho"
            titulo="Desempenho"
            subtitulo={d.ultimaColeta ? `Números da leitura de ${quandoFoi(d.ultimaColeta)}` : 'Ainda sem números da conta'}
            acoes={
              <button type="button" className="bt pr" disabled={lendo} onClick={() => void coletar()}>
                Ler os números agora
              </button>
            }
          >
            {tarefa && lendo && <Andamento tarefa={tarefa} />}
            <Aviso retorno={retorno} />

            {!d.posts.length ? (
              <div className="cd vazio">
                <span className="ib">
                  <Icone nome="desempenho" />
                </span>
                <h2>Ainda sem números</h2>
                <p>A leitura abre o TikTok Studio no Chrome de publicação e anota views, curtidas, comentários e salvos de cada post. Com o tempo, o Gume compara e diz o que rende mais na sua conta.</p>
                <button type="button" className="bt pr" disabled={lendo} onClick={() => void coletar()}>
                  Ler os números agora
                </button>
              </div>
            ) : (
              <>
                <Numeros d={d} />

                <section className="bloco" aria-label="O que a conta ensinou">
                  <h2 className="h2">O que a conta ensinou</h2>
                  {d.aviso && <p className="aviso">{d.aviso}</p>}
                  {d.licoes.length > 0 ? (
                    <div className="cd lista">
                      {d.licoes.map((l) => (
                        <p className="rw" key={l}>
                          {l}
                        </p>
                      ))}
                    </div>
                  ) : (
                    d.base >= 6 && <div className="cd rw lb">Por enquanto nenhuma faixa se destaca: os posts rendem parecido entre si.</div>
                  )}
                  {d.termos.length > 0 && (
                    <div className="cd kv">
                      <span className="lb">Palavras que se repetem nos títulos dos posts que mais renderam</span>
                      <div className="acoes">
                        {d.termos.map((t) => (
                          <span className="ch t" key={t}>
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {d.dimensoes.length > 0 && (
                    <>
                      <span className="lb">
                        Mediana de views por post em cada faixa, todas na mesma régua. A marca vertical é a mediana da conta ({num(d.resumo.mediana)}); o número cinza à direita é quantos posts
                        entraram na faixa. Posts com menos de um dia no ar ficam de fora.
                      </span>
                      <div className="faixas-grade">
                        {d.dimensoes.map((x) => (
                          <Faixas key={x.id} dimensao={x} maximo={maximo} mediana={d.resumo.mediana} />
                        ))}
                      </div>
                    </>
                  )}
                  <span className="lb">Isso também entra na ordem dos candidatos em Momentos e nas sugestões da IA.</span>
                </section>

                <section className="bloco" aria-label="Views a cada leitura">
                  <h2 className="h2">Views a cada leitura</h2>
                  <div className="cd kv">
                    {d.coletas.length >= 2 ? (
                      <Evolucao coletas={d.coletas} />
                    ) : (
                      <span className="lb">A curva aparece a partir da segunda leitura. Com a leitura diária ligada, isso acontece sozinho.</span>
                    )}
                  </div>
                </section>

                <section className="bloco" aria-label="Posts">
                  <h2 className="h2">Posts, do mais visto para o menos</h2>
                  <div className="cd lista lista-larga">
                    {d.posts.map((p) => (
                      <div className="rw" key={p.corteId}>
                        {p.previa ? <img className="mini" src={p.previa} alt="" /> : <span className="mini" aria-hidden="true" />}
                        <span className="rw-texto">
                          <strong>{p.titulo}</strong>
                          <span className="lb">{[p.criador, fmtDuracao(p.duracao), p.publicadoEm ? `no ar desde ${quandoFoi(p.publicadoEm)}` : null].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="rw-valor tn">
                          <strong style={{ color: 'var(--texto)' }}>{num(p.views)}</strong> views
                          <br />
                          <span className="lb">
                            {num(p.curtidas)} curtidas · {num(p.comentarios)} coment. · {num(p.salvos)} salvos
                          </span>
                        </span>
                        {p.editavel && (
                          <button type="button" className="bt pq txt" onClick={() => aoAbrirCorte(p.corteId)}>
                            Abrir
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}

            <section className="cd" aria-label="Leitura dos números">
              <label className="rw marca-caixa">
                <input
                  type="checkbox"
                  checked={d.automatica}
                  onChange={(e) => {
                    const ligada = e.target.checked;
                    // marca na hora; se o processo principal recusar, volta ao que estava
                    definir({ ...d, automatica: ligada });
                    void chamar('desempenho:automatica', { ligada }).then(definir, (erro: unknown) => {
                      definir({ ...d, automatica: !ligada });
                      setRetorno({ tipo: 'erro', texto: mensagemDe(erro) });
                    });
                  }}
                />
                <span className="rw-texto">
                  <strong>Ler os números sozinho, uma vez por dia</strong>
                  <span className="lb">Enquanto o app estiver aberto. Usa o Chrome de publicação, logado na conta.</span>
                </span>
              </label>
            </section>
          </Tela>
        );
      }}
    </Resultado>
  );
}
