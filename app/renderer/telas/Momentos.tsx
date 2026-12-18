import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnaliseDaFonte, Candidato, Criador, Fonte, LinkLido, Trecho } from '../../../shared/tipos';
import { Andamento } from '../ui/Andamento';
import { Icone } from '../ui/icones';
import { Aviso, Campo, Resultado, Tela, type Retorno } from '../ui/Tela';
import { fmtDuracao, fmtQuando, fmtTempo, lerTempo } from '../ui/tempo';
import { chamar, mensagemDe, useChamada, type Chamada } from '../ui/useChamada';
import { conhecerTarefa, emAndamento, useAoTerminar, useTarefaDe } from '../ui/useTarefas';
import { Trilhas } from './momentos/Trilhas';

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

// ---------- Trazer um vídeo ----------

/** Registra um arquivo do computador como fonte. Todo vídeo aponta para um criador. */
function NovoArquivo({ criadores, aoRegistrar, aoFechar }: { criadores: Criador[]; aoRegistrar: (fonte: Fonte) => void; aoFechar: () => void }) {
  const [caminho, setCaminho] = useState('');
  const [criadorId, setCriadorId] = useState<number | ''>('');
  const [retorno, setRetorno] = useState<Retorno>(null);
  const [ocupado, setOcupado] = useState(false);

  async function procurar(): Promise<void> {
    const escolhido = await chamar('sistema:escolher', { tipo: 'arquivo', titulo: 'Escolha o vídeo' }).catch(() => null);
    if (escolhido) setCaminho(escolhido);
  }
  async function registrar(): Promise<void> {
    setRetorno(null);
    if (!caminho.trim()) return setRetorno({ tipo: 'erro', texto: 'Escolha o arquivo de vídeo.' });
    if (criadorId === '') return setRetorno({ tipo: 'erro', texto: 'Diga de quem é esse vídeo: todo corte aponta para um criador.' });
    setOcupado(true);
    try {
      aoRegistrar(await chamar('fontes:adicionar', { caminho: caminho.trim(), criadorId }));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
      setOcupado(false);
    }
  }

  return (
    <section className="cd" aria-label="Vídeo do computador">
      <div className="cartao-topo">
        <h2>Vídeo do computador</h2>
        <button type="button" className="bt pq txt" onClick={aoFechar}>
          Fechar
        </button>
      </div>
      <Campo rotulo="Arquivo de vídeo" id="mo-caminho" ajuda="O arquivo fica onde está; o Gume só guarda o caminho.">
        <div className="cp-linha">
          <input className="cp mono" id="mo-caminho" value={caminho} onChange={(e) => setCaminho(e.target.value)} placeholder="D:\gravacoes\live.mp4" spellCheck={false} />
          <button type="button" className="bt pq" onClick={() => void procurar()}>
            Procurar…
          </button>
        </div>
      </Campo>
      <Campo rotulo="De quem é o vídeo" id="mo-criador" ajuda="O crédito entra sozinho na legenda.">
        <select className="cp" id="mo-criador" value={criadorId} onChange={(e) => setCriadorId(e.target.value === '' ? '' : Number(e.target.value))}>
          <option value="">Escolha…</option>
          {criadores.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </select>
      </Campo>
      <div className="kv">
        <div className="acoes">
          <button type="button" className="bt pr" disabled={ocupado} onClick={() => void registrar()}>
            {ocupado ? 'Lendo o vídeo…' : 'Adicionar vídeo'}
          </button>
        </div>
        <Aviso retorno={retorno} />
      </div>
    </section>
  );
}

/** Baixa um vídeo de um link de qualquer canal; o canal vira o criador (crédito) do vídeo. */
function NovoLink({ aoBaixar, aoFechar }: { aoBaixar: () => void; aoFechar: () => void }) {
  const [url, setUrl] = useState('');
  const [lido, setLido] = useState<LinkLido | null>(null);
  const [pedaco, setPedaco] = useState(false);
  const [inicio, setInicio] = useState('');
  const [fim, setFim] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [retorno, setRetorno] = useState<Retorno>(null);
  const tarefa = useTarefaDe(['download'], { tipo: 'fonte', id: 0 });
  useAoTerminar(tarefa, (t) => {
    if (t.estado === 'concluida') {
      setRetorno({ tipo: 'ok', texto: 'Vídeo baixado. Ele já está na lista abaixo.' });
      setLido(null);
      setUrl('');
      aoBaixar();
    } else if (t.estado === 'falhou') setRetorno({ tipo: 'erro', texto: t.erro ?? 'O download falhou.' });
    else setRetorno({ tipo: 'ok', texto: 'Download cancelado.' });
  });

  async function conferir(): Promise<void> {
    setOcupado(true);
    setRetorno(null);
    setLido(null);
    try {
      setLido(await chamar('fontes:lerLink', { url: url.trim() }));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setOcupado(false);
    }
  }

  async function baixar(): Promise<void> {
    if (!lido) return;
    setRetorno(null);
    let de: number | null = null;
    let ate: number | null = null;
    if (pedaco) {
      de = lerTempo(inicio);
      ate = lerTempo(fim);
      if (de === null || ate === null) return setRetorno({ tipo: 'erro', texto: 'Escreva o início e o fim como 1:02:30 ou 45:10.' });
    }
    try {
      conhecerTarefa(await chamar('fontes:baixar', { url: lido.url, inicio: de, fim: ate }));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  const baixando = emAndamento(tarefa);
  return (
    <section className="cd" aria-label="Vídeo de um link">
      <div className="cartao-topo">
        <h2>Vídeo de um link</h2>
        <button type="button" className="bt pq txt" onClick={aoFechar}>
          Fechar
        </button>
      </div>
      <Campo rotulo="Endereço do vídeo" id="mo-link" ajuda="Qualquer canal serve, inclusive perfis de cortes. O Gume liga o vídeo ao criador do canal para o crédito.">
        <div className="cp-linha">
          <input
            className="cp mono"
            id="mo-link"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setLido(null);
            }}
            placeholder="https://www.youtube.com/watch?v=…"
            spellCheck={false}
          />
          <button type="button" className="bt pq" disabled={ocupado || !url.trim() || baixando} onClick={() => void conferir()}>
            {ocupado ? 'Conferindo…' : 'Conferir o link'}
          </button>
        </div>
      </Campo>

      {lido && (
        <div className="kv">
          <strong>{lido.titulo}</strong>
          <span className="lb">
            {lido.canal} · {fmtDuracao(lido.duracao) || 'duração desconhecida'}
          </span>
          <p className={lido.liberado ? 'ok' : 'aviso'} role="status">
            {lido.recado}
          </p>
          {lido.liberado && (
            <>
              <label className="marca-caixa">
                <input type="checkbox" checked={pedaco} onChange={(e) => setPedaco(e.target.checked)} /> Baixar só um pedaço
              </label>
              {pedaco ? (
                <div className="trecho-linha">
                  <input className="cp mono tn" aria-label="Início do pedaço" placeholder="1:02:30" value={inicio} onChange={(e) => setInicio(e.target.value)} />
                  <span className="lb">até</span>
                  <input className="cp mono tn" aria-label="Fim do pedaço" placeholder="1:20:00" value={fim} onChange={(e) => setFim(e.target.value)} />
                </div>
              ) : (
                lido.duracao > 3600 && (
                  <span className="lb">
                    São {fmtDuracao(lido.duracao)} de vídeo: baixar inteiro demora e ocupa bastante espaço. Se você já sabe a região, baixe só o pedaço.
                  </span>
                )
              )}
              <div className="acoes">
                <button type="button" className="bt pr" disabled={baixando} onClick={() => void baixar()}>
                  {pedaco ? 'Baixar o pedaço' : 'Baixar o vídeo'}
                </button>
              </div>
            </>
          )}
        </div>
      )}
      {tarefa && baixando && (
        <div className="kv">
          <Andamento tarefa={tarefa} />
        </div>
      )}
      <div className="kv">
        <Aviso retorno={retorno} />
      </div>
    </section>
  );
}

// ---------- Lista de vídeos ----------

function Lista({ aoAbrir }: { aoAbrir: (fonteId: number) => void }) {
  const [fontes, recarregar] = useChamada('fontes:listar');
  const [criadores] = useChamada('criadores:listar');
  const [painel, setPainel] = useState<'arquivo' | 'link' | null>(null);

  return (
    <Tela
      classe="tela-momentos"
      titulo="Momentos"
      subtitulo="Ache o que vale cortar dentro de um vídeo longo."
      acoes={
        <>
          <button type="button" className="bt" onClick={() => setPainel('link')}>
            Baixar de um link
          </button>
          <button type="button" className="bt pr" onClick={() => setPainel('arquivo')}>
            <Icone nome="mais" />
            Adicionar vídeo
          </button>
        </>
      }
    >
      {painel === 'arquivo' && (
        <Resultado chamada={criadores}>{(cs) => <NovoArquivo criadores={cs} aoRegistrar={(f) => aoAbrir(f.id)} aoFechar={() => setPainel(null)} />}</Resultado>
      )}
      {painel === 'link' && <NovoLink aoBaixar={recarregar} aoFechar={() => setPainel(null)} />}

      <Resultado chamada={fontes}>
        {(lista) =>
          lista.length === 0 ? (
            !painel && (
              <div className="cd vazio">
                <span className="ib">
                  <Icone nome="momentos" />
                </span>
                <h2>Nenhum vídeo ainda</h2>
                <p>Adicione uma gravação sua ou a live de qualquer streamer. O Gume mede o volume, lê a fala e aponta onde olhar.</p>
                <button type="button" className="bt pr" onClick={() => setPainel('arquivo')}>
                  Adicionar vídeo
                </button>
              </div>
            )
          ) : (
            <section className="bloco" aria-label="Vídeos">
              <h2 className="h2">Vídeos</h2>
              <div className="cd lista lista-larga">
                {lista.map((f) => (
                  <button key={f.id} type="button" className="rw" disabled={!f.existe} onClick={() => aoAbrir(f.id)}>
                    <span className="rw-texto">
                      <strong>{f.titulo}</strong>
                      <span className="lb">
                        {[f.criador ?? 'Sem criador', fmtDuracao(f.duracao), f.cortes ? plural(f.cortes, 'corte', 'cortes') : null].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {!f.existe ? (
                      <span className="ch r">Arquivo fora do lugar</span>
                    ) : f.direitos !== 'ok' ? (
                      <span className="ch y">Permissão não confirmada</span>
                    ) : f.analisada ? (
                      <span className="ch g">Analisado</span>
                    ) : (
                      <span className="ch">Sem análise</span>
                    )}
                    <Icone nome="seta" className="cv" />
                  </button>
                ))}
              </div>
            </section>
          )
        }
      </Resultado>
    </Tela>
  );
}

// ---------- Um vídeo e seus candidatos ----------

function CartaoDoCandidato({
  c,
  aberto,
  aoVer,
  aoCortar,
  aoAbrirCorte,
}: {
  c: Candidato;
  aberto: boolean;
  aoVer: () => void;
  aoCortar: (trechos: Trecho[], gancho?: string) => void;
  aoAbrirCorte: (id: number) => void;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (aberto) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [aberto]);
  const s = c.sugestao;
  return (
    <section ref={ref} className={aberto ? 'cd cand on' : 'cd cand'} aria-label={`Candidato ${c.n}`}>
      <div className="cand-topo">
        <span className="faixa-n tn" aria-hidden="true">
          {c.n}
        </span>
        <span className="rw-texto">
          <strong className="tn">
            {fmtTempo(c.inicio, 0)} a {fmtTempo(c.fim, 0)} · {fmtDuracao(c.fim - c.inicio)}
          </strong>
          <span className="lb">{[c.capitulo, c.sinais.join(' · ') || 'pico combinado dos sinais'].filter(Boolean).join(' · ')}</span>
        </span>
        {s && <span className="ch t">Indicado pela IA</span>}
        {c.afinidade > 0 && <span className="ch g">Combina com o que rende</span>}
      </div>
      {c.quadros && <img className="cand-quadros" src={c.quadros} alt="" loading="lazy" />}
      {c.trecho && <p className="cand-texto">{c.trecho}</p>}
      {c.porqueCombina && <p className="lb">Pelo desempenho da conta: {c.porqueCombina}.</p>}
      {s && (
        <div className="sugestao" role="group" aria-label="Sugestão da IA">
          <strong>{s.gancho || 'Sem gancho sugerido'}</strong>
          <p>{s.porque}</p>
          <p className="lb tn">
            {s.trechos.map((t) => `${fmtTempo(t.inicio)} a ${fmtTempo(t.fim)}`).join(' + ')} · {fmtDuracao(s.duracao)}
            {s.trechos.length > 1 ? ' sem o tempo morto' : ''}
          </p>
        </div>
      )}
      {c.cortes.length > 0 && (
        <div className="acoes">
          <span className="lb">Já virou corte:</span>
          {c.cortes.map((k) => (
            <button key={k.id} type="button" className="bt pq txt" onClick={() => aoAbrirCorte(k.id)}>
              {k.titulo}
            </button>
          ))}
        </div>
      )}
      <div className="acoes">
        {s && (
          <button type="button" className="bt pq pr" onClick={() => aoCortar(s.trechos, s.gancho)}>
            Cortar como a IA sugeriu
          </button>
        )}
        <button type="button" className={s ? 'bt pq' : 'bt pq pr'} onClick={() => aoCortar([{ inicio: c.inicio, fim: c.fim }])}>
          {s ? 'Cortar o candidato inteiro' : 'Abrir no editor'}
        </button>
        <button type="button" className="bt pq txt" onClick={aoVer}>
          Ver no vídeo
        </button>
      </div>
    </section>
  );
}

function Video({ fonte, aoAbrirCorte, aoVoltar }: { fonte: Fonte; aoAbrirCorte: (id: number) => void; aoVoltar: () => void }) {
  const [analise, setAnalise] = useState<Chamada<AnaliseDaFonte | null>>({ estado: 'carregando' });
  const [transcrever, setTranscrever] = useState(true);
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const [retorno, setRetorno] = useState<Retorno>(null);
  const [recadoDaIa, setRecadoDaIa] = useState<{ tipo: 'ok' | 'aviso'; texto: string } | null>(null);
  const [pedindoIa, setPedindoIa] = useState(false);
  const [naoToca, setNaoToca] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  const carregar = useCallback(() => {
    chamar('momentos:abrir', fonte.id).then(
      (dados) => setAnalise({ estado: 'pronto', dados }),
      (e: unknown) => setAnalise({ estado: 'erro', mensagem: mensagemDe(e) }),
    );
  }, [fonte.id]);
  useEffect(carregar, [carregar]);

  const tarefa = useTarefaDe(['momentos'], { tipo: 'fonte', id: fonte.id });
  useAoTerminar(tarefa, (t) => {
    carregar();
    if (t.estado === 'concluida') setRetorno({ tipo: 'ok', texto: 'Análise pronta.' });
    else if (t.estado === 'falhou') setRetorno({ tipo: 'erro', texto: t.erro ?? 'A análise falhou.' });
    else setRetorno({ tipo: 'ok', texto: 'Análise cancelada.' });
  });
  const analisando = emAndamento(tarefa);

  async function analisar(): Promise<void> {
    setRetorno(null);
    setRecadoDaIa(null);
    try {
      conhecerTarefa(await chamar('momentos:analisar', { fonteId: fonte.id, transcrever }));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  async function pedirIa(): Promise<void> {
    setPedindoIa(true);
    setRecadoDaIa(null);
    setRetorno(null);
    try {
      const r = await chamar('ia:sugerirMomentos', fonte.id);
      if (r.tipo === 'ok') {
        setAnalise({ estado: 'pronto', dados: r.dados });
        const indicados = r.dados.candidatos.filter((c) => c.sugestao).length;
        setRecadoDaIa({
          tipo: indicados ? 'ok' : 'aviso',
          texto: [indicados ? `A IA indicou ${plural(indicados, 'candidato', 'candidatos')}. Eles vêm primeiro na lista.` : null, r.aviso].filter(Boolean).join(' '),
        });
      } else setRecadoDaIa({ tipo: 'aviso', texto: r.motivo });
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setPedindoIa(false);
    }
  }

  async function cortar(trechos: Trecho[], gancho?: string): Promise<void> {
    setRetorno(null);
    try {
      const corte = await chamar('cortes:criar', { fonteId: fonte.id, trechos, gancho: gancho || undefined });
      aoAbrirCorte(corte.id);
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  const irPara = (segundos: number): void => {
    if (!video.current) return;
    video.current.currentTime = segundos;
    video.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const dados = analise.estado === 'pronto' ? analise.dados : null;
  return (
    <Tela
      classe="tela-analise"
      titulo={fonte.titulo}
      sobrelinha="Momentos"
      subtitulo={[fonte.criador ?? 'Sem criador', fmtDuracao(fonte.duracao), dados ? `analisado em ${fmtQuando(dados.feitaEm)}` : null].filter(Boolean).join(' · ')}
      acoes={
        <>
          <button type="button" className="bt" onClick={aoVoltar}>
            Todos os vídeos
          </button>
          <button type="button" className={dados ? 'bt' : 'bt pr'} disabled={analisando} onClick={() => void analisar()}>
            {dados ? 'Analisar de novo' : 'Analisar'}
          </button>
        </>
      }
    >
      {fonte.direitos !== 'ok' && <p className="aviso">Este vídeo está sem criador: os cortes dele saem sem crédito na legenda.</p>}
      {tarefa && analisando && <Andamento tarefa={tarefa} />}
      <Aviso retorno={retorno} />

      {!analisando && (
        <label className="marca-caixa lb">
          <input type="checkbox" checked={transcrever} onChange={(e) => setTranscrever(e.target.checked)} /> Transcrever a fala na análise (acha reações, alinha os cortes às frases e
          deixa a IA opinar)
        </label>
      )}

      {fonte.video && !naoToca ? (
        <video ref={video} className="palco-fonte" src={fonte.video} controls preload="metadata" onError={() => setNaoToca(true)} />
      ) : (
        <p className="aviso">Este formato não toca dentro do app. A análise e os cortes funcionam do mesmo jeito.</p>
      )}

      <Resultado chamada={analise}>
        {(a) =>
          !a ? (
            !analisando && (
              <div className="cd vazio">
                <span className="ib">
                  <Icone nome="momentos" />
                </span>
                <h2>Ainda sem análise</h2>
                <p>A análise mede o volume do vídeo inteiro, lê a fala e marca os trechos com mais chance de render corte.</p>
                <button type="button" className="bt pr" onClick={() => void analisar()}>
                  Analisar
                </button>
              </div>
            )
          ) : (
            <>
              <section className="cd" aria-label="Sinais ao longo do vídeo">
                <div className="cartao-topo">
                  <h2>Sinais ao longo do vídeo</h2>
                </div>
                <div className="kv">
                  <Trilhas
                    analise={a}
                    escolhido={escolhido}
                    aoIrPara={irPara}
                    aoEscolher={(c) => {
                      setEscolhido(c.n);
                      irPara(c.inicio);
                    }}
                  />
                  <span className="lb">As faixas numeradas são os candidatos. Clique em qualquer ponto para levar o vídeo até lá.</span>
                </div>
                {a.notas.map((n) => (
                  <p className="lb cartao-nota" key={n}>
                    {n}
                  </p>
                ))}
              </section>

              <section className="bloco" aria-label="Candidatos">
                <div className="cand-cabecalho">
                  <h2 className="h2">{a.candidatos.length ? plural(a.candidatos.length, 'candidato', 'candidatos') : 'Nenhum candidato'}</h2>
                  {a.candidatos.length > 0 && (
                    <button type="button" className="bt pq" disabled={pedindoIa} onClick={() => void pedirIa()}>
                      {pedindoIa ? 'A IA está lendo os candidatos…' : a.sugeridaEm ? 'Pedir outra opinião da IA' : 'Pedir a opinião da IA'}
                    </button>
                  )}
                </div>
                {recadoDaIa && (
                  <p className={recadoDaIa.tipo} role="status">
                    {recadoDaIa.texto}
                  </p>
                )}
                {a.avisoDoAprendizado && <p className="lb">{a.avisoDoAprendizado}</p>}
                {a.candidatos.length === 0 && (
                  <div className="cd rw lb">Os sinais não apontaram nenhum trecho. Assista ao vídeo e marque os trechos direto no editor de corte.</div>
                )}
                {a.candidatos.map((c) => (
                  <CartaoDoCandidato
                    key={c.n}
                    c={c}
                    aberto={c.n === escolhido}
                    aoVer={() => {
                      setEscolhido(c.n);
                      irPara(c.inicio);
                    }}
                    aoCortar={(trechos, gancho) => void cortar(trechos, gancho)}
                    aoAbrirCorte={aoAbrirCorte}
                  />
                ))}
              </section>
            </>
          )
        }
      </Resultado>
    </Tela>
  );
}

/** A tela Momentos: a lista de vídeos ou, com um vídeo aberto, a análise dele. */
export function Momentos({ aoAbrirCorte }: { aoAbrirCorte: (id: number) => void }) {
  const [fonteId, setFonteId] = useState<number | null>(null);
  const [fonte, setFonte] = useState<Chamada<Fonte> | null>(null);

  useEffect(() => {
    if (fonteId === null) return setFonte(null);
    let ativo = true;
    setFonte({ estado: 'carregando' });
    chamar('fontes:listar').then(
      (lista) => {
        if (!ativo) return;
        const achada = lista.find((f) => f.id === fonteId);
        setFonte(achada ? { estado: 'pronto', dados: achada } : { estado: 'erro', mensagem: 'Esse vídeo não está mais no app.' });
      },
      (e: unknown) => ativo && setFonte({ estado: 'erro', mensagem: mensagemDe(e) }),
    );
    return () => {
      ativo = false;
    };
  }, [fonteId]);

  if (fonteId === null || !fonte) return <Lista aoAbrir={setFonteId} />;
  if (fonte.estado !== 'pronto') {
    return (
      <Tela
        titulo="Momentos"
        acoes={
          <button type="button" className="bt" onClick={() => setFonteId(null)}>
            Todos os vídeos
          </button>
        }
      >
        <Resultado chamada={fonte}>{() => null}</Resultado>
      </Tela>
    );
  }
  return <Video key={fonte.dados.id} fonte={fonte.dados} aoAbrirCorte={aoAbrirCorte} aoVoltar={() => setFonteId(null)} />;
}
