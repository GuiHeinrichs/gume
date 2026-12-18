import { useEffect, useRef, useState } from 'react';
import type { CorteSemHorario, Fila as DadosDaFila, PostDaFila, Tarefa } from '../../../shared/tipos';
import { Andamento } from '../ui/Andamento';
import { Icone } from '../ui/icones';
import { Aviso, Resultado, Tela, type Retorno } from '../ui/Tela';
import { fmtDuracao, fmtQuando } from '../ui/tempo';
import { chamar, mensagemDe, type Chamada } from '../ui/useChamada';
import { conhecerTarefa, emAndamento, useTarefas } from '../ui/useTarefas';

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const p2 = (n: number): string => String(n).padStart(2, '0');
const dataLocal = (d: Date): string => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
/** "AAAA-MM-DD HH:MM" ↔ o valor de um <input type="datetime-local">. */
const paraCampo = (q: string | null): string => (q ? q.replace(' ', 'T') : '');
const doCampo = (v: string): string => v.replace('T', ' ').slice(0, 16);
const comoData = (q: string): Date => new Date(q.replace(' ', 'T'));
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

const ROTULO: Record<PostDaFila['situacao'], { texto: string; classe: string }> = {
  planejado: { texto: 'Falta enviar', classe: 'ch y' },
  atrasado: { texto: 'Horário passou', classe: 'ch r' },
  agendado: { texto: 'Agendado no TikTok', classe: 'ch t' },
  'no-ar': { texto: 'No ar', classe: 'ch g' },
};

/** Recarrega a fila quando um envio (ou o login) termina, e diz como terminou. */
function useEnvios(aoTerminar: (t: Tarefa) => void): Tarefa[] {
  const todas = useTarefas();
  const vistas = useRef(new Set<number>());
  const acao = useRef(aoTerminar);
  acao.current = aoTerminar;
  const envios = todas.filter((t) => t.tipo === 'publicacao');
  useEffect(() => {
    for (const t of envios) {
      if (emAndamento(t)) vistas.current.add(t.id);
      else if (vistas.current.delete(t.id)) acao.current(t);
    }
  }, [envios]);
  return envios;
}

// ---------- Conta, modo e horários ----------

function Conta({ fila, aoMudar }: { fila: DadosDaFila; aoMudar: (f: DadosDaFila) => void }) {
  const [conferindo, setConferindo] = useState(false);
  const [horarios, setHorarios] = useState(fila.horarios.join(', '));
  const [retorno, setRetorno] = useState<Retorno>(null);
  const entrando = useTarefas().find((t) => t.tipo === 'publicacao' && t.alvo?.tipo === 'conta' && emAndamento(t));
  const c = fila.conta;

  async function conferir(): Promise<void> {
    setConferindo(true);
    setRetorno(null);
    try {
      await chamar('tiktok:estado');
      aoMudar(await chamar('fila:abrir'));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setConferindo(false);
    }
  }
  async function preferencias(mudanca: Partial<{ horarios: string[]; modo: DadosDaFila['modo'] }>): Promise<void> {
    setRetorno(null);
    try {
      const lista = horarios
        .split(/[\s,;]+/)
        .map((h) => h.trim())
        .filter(Boolean)
        .map((h) => (/^\d:\d{2}$/.test(h) ? `0${h}` : h));
      const nova = await chamar('fila:preferencias', { horarios: mudanca.horarios ?? lista, modo: mudanca.modo ?? fila.modo });
      setHorarios(nova.horarios.join(', '));
      aoMudar(nova);
      if (mudanca.horarios) setRetorno({ tipo: 'ok', texto: 'Horários salvos.' });
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  return (
    <section className="cd" aria-label="Conta e envio">
      <div className="rw">
        <span className="rw-texto">
          <strong>Conta do TikTok</strong>
          <span className="lb">
            {c ? `${c.recado} Conferida em ${fmtQuando(c.conferidaEm)}.` : 'Ainda não conferida. Conferir abre o Chrome de publicação, com o perfil próprio do Gume.'}
          </span>
        </span>
        {c?.logado === true && <span className="ch g">Conectada</span>}
        {c?.logado === false && (
          <button type="button" className="bt pq pr" disabled={!!entrando} onClick={() => void chamar('tiktok:entrar').then(conhecerTarefa, (e: unknown) => setRetorno({ tipo: 'erro', texto: mensagemDe(e) }))}>
            Entrar no TikTok
          </button>
        )}
        <button type="button" className="bt pq" disabled={conferindo} onClick={() => void conferir()}>
          {conferindo ? 'Conferindo…' : 'Conferir a conta'}
        </button>
      </div>
      {entrando && (
        <div className="kv">
          <Andamento tarefa={entrando} />
        </div>
      )}
      <div className="rw">
        <span className="rw-texto">
          <strong>Ao enviar</strong>
          <span className="lb">
            {fila.modo === 'revisao'
              ? 'O Gume preenche o post no TikTok Studio e espera você conferir e clicar em Publicar.'
              : 'O Gume publica (ou agenda) sozinho, depois de conferir a legenda e a verificação de música.'}
          </span>
        </span>
        <div className="seg" role="group" aria-label="Modo de envio">
          <button type="button" aria-pressed={fila.modo === 'revisao'} onClick={() => void preferencias({ modo: 'revisao' })}>
            Eu clico em Publicar
          </button>
          <button type="button" aria-pressed={fila.modo === 'auto'} onClick={() => void preferencias({ modo: 'auto' })}>
            Publica sozinho
          </button>
        </div>
      </div>
      <div className="rw">
        <label className="rw-texto" htmlFor="fila-horarios">
          <strong>Horários preferidos</strong>
          <span className="lb">O Gume sugere o próximo horário livre desta lista.</span>
        </label>
        <input className="cp mono tn horarios" id="fila-horarios" value={horarios} onChange={(e) => setHorarios(e.target.value)} placeholder="12:00, 18:00, 21:00" />
        <button
          type="button"
          className="bt pq"
          onClick={() =>
            void preferencias({
              horarios: horarios
                .split(/[\s,;]+/)
                .filter(Boolean)
                .map((h) => (/^\d:\d{2}$/.test(h) ? `0${h}` : h)),
            })
          }
        >
          Salvar
        </button>
      </div>
      {retorno && (
        <div className="kv">
          <Aviso retorno={retorno} />
        </div>
      )}
    </section>
  );
}

// ---------- A semana ----------

function Semana({ fila, escolhido, aoEscolher }: { fila: DadosDaFila; escolhido: number | null; aoEscolher: (id: number) => void }) {
  const [semana, setSemana] = useState(0);
  const hoje = comoData(fila.agora);
  const dias = Array.from({ length: 7 }, (_, i) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + semana * 7 + i));
  const hojeTexto = dataLocal(hoje);
  const doDia = (d: Date): PostDaFila[] => fila.agenda.filter((p) => p.quando.startsWith(dataLocal(d)));
  const titulo =
    semana === 0 ? 'Próximos 7 dias' : `${p2(dias[0]?.getDate() ?? 0)}/${p2((dias[0]?.getMonth() ?? 0) + 1)} a ${p2(dias[6]?.getDate() ?? 0)}/${p2((dias[6]?.getMonth() ?? 0) + 1)}`;

  return (
    <section className="bloco" aria-label="Semana">
      <div className="cand-cabecalho">
        <h2 className="h2">{titulo}</h2>
        <div className="acoes">
          <button type="button" className="bt pq" onClick={() => setSemana((s) => s - 1)}>
            Semana anterior
          </button>
          {semana !== 0 && (
            <button type="button" className="bt pq" onClick={() => setSemana(0)}>
              Hoje
            </button>
          )}
          <button type="button" className="bt pq" onClick={() => setSemana((s) => s + 1)}>
            Próxima semana
          </button>
        </div>
      </div>
      <div className="semana">
        {dias.map((d) => {
          const itens = doDia(d);
          const ehHoje = dataLocal(d) === hojeTexto;
          return (
            <div key={dataLocal(d)} className={ehHoje ? 'cd dia hoje' : 'cd dia'} role="group" aria-label={`${DIAS[d.getDay()]} ${p2(d.getDate())}/${p2(d.getMonth() + 1)}`}>
              <div className="dia-topo">
                <span className="lb">{ehHoje ? 'hoje' : DIAS[d.getDay()]}</span>
                <strong className="tn">{p2(d.getDate())}</strong>
              </div>
              {itens.length === 0 && <span className="dia-vazio lb">—</span>}
              {itens.map((p) => (
                <button
                  key={p.corteId}
                  type="button"
                  className={`post-fila ${p.situacao}${p.corteId === escolhido ? ' on' : ''}`}
                  aria-label={`${p.quando.slice(11)} ${p.titulo}, ${ROTULO[p.situacao].texto}`}
                  onClick={() => aoEscolher(p.corteId)}
                >
                  <strong className="tn">{p.quando.slice(11)}</strong>
                  <span>{p.titulo}</span>
                  <span className="post-fila-estado">{ROTULO[p.situacao].texto}</span>
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---------- O corte escolhido ----------

function Escolhido({
  fila,
  corte,
  post,
  envio,
  aoMudar,
  aoFechar,
}: {
  fila: DadosDaFila;
  corte: CorteSemHorario;
  post: PostDaFila | null;
  envio: Tarefa | null;
  aoMudar: (f: DadosDaFila) => void;
  aoFechar: () => void;
}) {
  const [horario, setHorario] = useState(paraCampo(post?.quando ?? fila.sugestao));
  const [retorno, setRetorno] = useState<Retorno>(null);
  const [problemas, setProblemas] = useState<string[] | null>(null);
  const situacao = post?.situacao ?? null;
  const enviado = situacao === 'agendado' || situacao === 'no-ar';
  const enviando = emAndamento(envio);
  const minimo = comoData(fila.agora).getTime() + fila.folgaMinutos * 60_000;
  const dentroDaJanela = !!post && comoData(post.quando).getTime() >= minimo && comoData(post.quando).getTime() <= comoData(fila.agora).getTime() + 10 * 86_400_000;

  const fazer = async (acao: () => Promise<DadosDaFila | Tarefa | string[]>, ok?: string): Promise<void> => {
    setRetorno(null);
    try {
      const r = await acao();
      if (Array.isArray(r)) setProblemas(r);
      else if ('agenda' in r) aoMudar(r);
      else conhecerTarefa(r);
      if (ok) setRetorno({ tipo: 'ok', texto: ok });
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  };
  const marcar = (): Promise<void> => {
    if (!horario) {
      setRetorno({ tipo: 'erro', texto: 'Escolha o dia e a hora.' });
      return Promise.resolve();
    }
    return fazer(() => chamar('fila:marcar', { corteId: corte.corteId, quando: doCampo(horario) }), `Horário marcado: ${fmtQuando(doCampo(horario))}.`);
  };

  return (
    <section className="cd escolhido" aria-label="Corte escolhido">
      <div className="rw">
        {corte.previa && <img className="mini" src={corte.previa} alt="" />}
        <span className="rw-texto">
          <strong>{corte.titulo}</strong>
          <span className="lb">{[corte.criador ?? 'Sem criador', fmtDuracao(corte.duracao)].filter(Boolean).join(' · ')}</span>
        </span>
        {situacao && <span className={ROTULO[situacao].classe}>{ROTULO[situacao].texto}</span>}
        <button type="button" className="bt pq txt" onClick={aoFechar}>
          Fechar
        </button>
      </div>

      {situacao === 'agendado' && post && (
        <div className="kv">
          <p className="lb">
            Já está agendado no TikTok para {fmtQuando(post.quando)}. Para mudar o horário ou cancelar, use o TikTok Studio: o Gume não mexe em post já enviado.
          </p>
          <div className="acoes">
            <button type="button" className="bt pq" onClick={() => void fazer(() => chamar('fila:situacao', { corteId: corte.corteId, situacao: 'rascunho' }), 'O corte voltou para a fila.')}>
              Não foi agendado: devolver para a fila
            </button>
          </div>
        </div>
      )}
      {situacao === 'no-ar' && post && <p className="kv lb">No ar desde {fmtQuando(post.quando)}.</p>}

      {!enviado && (
        <>
          <div className="kv">
            <label className="lb" htmlFor="fila-horario">
              {post ? 'Horário planejado' : 'Escolha o horário'}
            </label>
            <div className="cp-linha">
              <input className="cp tn" id="fila-horario" type="datetime-local" value={horario} onChange={(e) => setHorario(e.target.value)} />
              <button type="button" className={post ? 'bt pq' : 'bt pq pr'} disabled={enviando} onClick={() => void marcar()}>
                {post ? 'Mudar horário' : 'Pôr na fila'}
              </button>
            </div>
            {!post && fila.sugestao && horario === paraCampo(fila.sugestao) && <span className="lb">É o próximo horário preferido livre.</span>}
            {situacao === 'atrasado' && <p className="aviso">O horário passou sem o corte ser enviado. Marque outro, ou publique agora.</p>}
          </div>
          <div className="kv">
            <div className="acoes">
              {situacao === 'planejado' && (
                <button
                  type="button"
                  className="bt pq pr"
                  disabled={enviando || !dentroDaJanela}
                  title={dentroDaJanela ? undefined : 'O TikTok agenda com pelo menos alguns minutos e no máximo 10 dias de antecedência.'}
                  onClick={() => void fazer(() => chamar('fila:enviar', { corteId: corte.corteId, agora: false }))}
                >
                  Agendar no TikTok
                </button>
              )}
              <button type="button" className="bt pq" disabled={enviando} onClick={() => void fazer(() => chamar('fila:enviar', { corteId: corte.corteId, agora: true }))}>
                Publicar agora
              </button>
              <button type="button" className="bt pq txt" disabled={enviando} onClick={() => void fazer(() => chamar('fila:conferir', corte.corteId))}>
                Conferir o post
              </button>
              {post && (
                <button type="button" className="bt pq txt" disabled={enviando} onClick={() => void fazer(() => chamar('fila:marcar', { corteId: corte.corteId, quando: null }), 'O corte saiu da agenda.')}>
                  Tirar da agenda
                </button>
              )}
              <button
                type="button"
                className="bt pq txt"
                disabled={enviando}
                onClick={() => void fazer(() => chamar('fila:situacao', { corteId: corte.corteId, situacao: 'postado' }), 'Marcado como publicado.')}
              >
                Já publiquei por fora
              </button>
            </div>
            {situacao === 'planejado' && !dentroDaJanela && (
              <span className="lb">O TikTok só agenda até 10 dias à frente: este corte pode ser enviado mais perto da data.</span>
            )}
          </div>
        </>
      )}

      {envio && enviando && (
        <div className="kv">
          <Andamento tarefa={envio} />
        </div>
      )}
      {problemas && (
        <div className="kv" role="status">
          {problemas.length === 0 ? (
            <p className="ok">O post está pronto para sair: vídeo, legenda, crédito e direitos conferidos.</p>
          ) : (
            <div className="aviso">
              <strong>Antes de publicar:</strong>
              <ul>
                {problemas.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {retorno && (
        <div className="kv">
          <Aviso retorno={retorno} />
        </div>
      )}
    </section>
  );
}

// ---------- A tela ----------

export function Fila({ aoAbrirCorte, aoIrPara }: { aoAbrirCorte: (id: number) => void; aoIrPara: (tela: 'criadores' | 'corte') => void }) {
  const [fila, setFila] = useState<Chamada<DadosDaFila>>({ estado: 'carregando' });
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const [retorno, setRetorno] = useState<Retorno>(null);

  const carregar = (): void => {
    chamar('fila:abrir').then(
      (dados) => setFila({ estado: 'pronto', dados }),
      (e: unknown) => setFila({ estado: 'erro', mensagem: mensagemDe(e) }),
    );
  };
  useEffect(carregar, []);

  const envios = useEnvios((t) => {
    carregar();
    if (t.alvo?.tipo === 'conta') return;
    if (t.estado === 'concluida') setRetorno({ tipo: 'ok', texto: `${t.titulo.replace(/^(Agendar|Publicar): /, '')}: ${t.titulo.startsWith('Agendar') ? 'agendado no TikTok' : 'publicado'}.` });
    else if (t.estado === 'falhou') setRetorno({ tipo: 'erro', texto: t.erro ?? 'O envio falhou.' });
    else setRetorno({ tipo: 'ok', texto: 'Envio cancelado.' });
  });

  const mudar = (dados: DadosDaFila): void => setFila({ estado: 'pronto', dados });

  return (
    <Resultado chamada={fila}>
      {(f) => {
        const minimo = comoData(f.agora).getTime() + f.folgaMinutos * 60_000;
        const limite = comoData(f.agora).getTime() + 10 * 86_400_000;
        const prontos = f.agenda.filter((p) => p.situacao === 'planejado' && comoData(p.quando).getTime() >= minimo && comoData(p.quando).getTime() <= limite);
        const atrasados = f.agenda.filter((p) => p.situacao === 'atrasado');
        const postEscolhido = f.agenda.find((p) => p.corteId === escolhido) ?? null;
        const corteEscolhido: CorteSemHorario | null = postEscolhido ?? f.semHorario.find((c) => c.corteId === escolhido) ?? null;
        const envioDe = (id: number): Tarefa | null => envios.find((t) => t.alvo?.tipo === 'corte' && t.alvo.id === id) ?? null;
        const vazia = !f.agenda.length && !f.semHorario.length && !f.foraDaFila.length;

        return (
          <Tela
            classe="tela-fila"
            titulo="Fila"
            subtitulo={`${plural(f.agenda.filter((p) => p.situacao === 'planejado' || p.situacao === 'agendado').length, 'post com horário à frente', 'posts com horário à frente')} · ${plural(f.semHorario.length, 'pronto sem horário', 'prontos sem horário')}`}
            acoes={
              prontos.length > 0 && (
                <button
                  type="button"
                  className="bt pr"
                  onClick={() =>
                    void chamar('fila:enviarPlanejados').then(
                      (ts) => {
                        ts.forEach(conhecerTarefa);
                        setRetorno({ tipo: 'ok', texto: `${plural(ts.length, 'corte foi', 'cortes foram')} para a fila de envio. Um de cada vez, com uma pausa entre eles.` });
                      },
                      (e: unknown) => setRetorno({ tipo: 'erro', texto: mensagemDe(e) }),
                    )
                  }
                >
                  Agendar {plural(prontos.length, 'planejado', 'planejados')} no TikTok
                </button>
              )
            }
          >
            <Aviso retorno={retorno} />
            {atrasados.length > 0 && (
              <p className="aviso">
                {plural(atrasados.length, 'corte passou do horário', 'cortes passaram do horário')} sem ser enviado. Abra na semana para marcar outro horário ou publicar agora.
              </p>
            )}

            {vazia ? (
              <div className="cd vazio">
                <span className="ib">
                  <Icone nome="fila" />
                </span>
                <h2>Nenhum corte renderizado ainda</h2>
                <p>Quando um corte fica pronto no editor, ele aparece aqui para ganhar um horário.</p>
                <button type="button" className="bt pr" onClick={() => aoIrPara('corte')}>
                  Ir para os cortes
                </button>
              </div>
            ) : (
              <>
                <Semana fila={f} escolhido={escolhido} aoEscolher={setEscolhido} />
                {corteEscolhido && (
                  <Escolhido key={corteEscolhido.corteId} fila={f} corte={corteEscolhido} post={postEscolhido} envio={envioDe(corteEscolhido.corteId)} aoMudar={mudar} aoFechar={() => setEscolhido(null)} />
                )}

                <section className="bloco" aria-label="Prontos sem horário">
                  <h2 className="h2">Prontos sem horário</h2>
                  {f.semHorario.length === 0 ? (
                    <div className="cd rw lb">Todo corte pronto já tem horário.</div>
                  ) : (
                    <div className="cd lista">
                      {f.semHorario.map((c) => (
                        <div className="rw" key={c.corteId}>
                          {c.previa && <img className="mini" src={c.previa} alt="" />}
                          <span className="rw-texto">
                            <strong>{c.titulo}</strong>
                            <span className="lb">{[c.criador ?? 'Sem criador', fmtDuracao(c.duracao)].filter(Boolean).join(' · ')}</span>
                          </span>
                          {c.editavel && (
                            <button type="button" className="bt pq txt" onClick={() => aoAbrirCorte(c.corteId)}>
                              Editar
                            </button>
                          )}
                          <button type="button" className="bt pq" onClick={() => setEscolhido(c.corteId)}>
                            Escolher horário
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {f.foraDaFila.length > 0 && (
                  <section className="bloco" aria-label="Fora da fila">
                    <h2 className="h2">Fora da fila</h2>
                    <span className="lb">Cortes de criador sem permissão confirmada não ganham horário nem são publicados.</span>
                    <div className="cd lista">
                      {f.foraDaFila.map((c) => (
                        <div className="rw" key={c.corteId}>
                          {c.previa && <img className="mini" src={c.previa} alt="" />}
                          <span className="rw-texto">
                            <strong>{c.titulo}</strong>
                            <span className="lb">{c.motivo}</span>
                          </span>
                          <button type="button" className="bt pq" onClick={() => aoIrPara('criadores')}>
                            Resolver em Criadores
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}

            <Conta fila={f} aoMudar={mudar} />
          </Tela>
        );
      }}
    </Resultado>
  );
}
