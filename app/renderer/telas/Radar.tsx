import { useEffect, useRef, useState } from 'react';
import { idDoEndereco } from '../../../shared/radar';
import type { FontesDoRadar, Pauta, PerfilConferido, Radar as DadosDoRadar, RaioX, Tarefa, VideoDoRadar } from '../../../shared/tipos';
import { Andamento } from '../ui/Andamento';
import { Icone } from '../ui/icones';
import { Aviso, Campo, Resultado, Tela, type Retorno } from '../ui/Tela';
import { fmtDuracao, fmtQuando } from '../ui/tempo';
import { chamar, mensagemDe, useChamada } from '../ui/useChamada';
import { conhecerTarefa, emAndamento, useAoTerminar, useTarefaDe, useTarefas } from '../ui/useTarefas';

const nf = new Intl.NumberFormat('pt-BR');
const num = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : nf.format(Math.round(n)));
const pct = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : `${(n * 100).toFixed(1).replace('.', ',')}%`);
const LAYOUTS: Record<Pauta['layout'], string> = { split: 'Webcam + jogo', blur: 'Fundo desfocado', crop: 'Só o jogo', auto: 'Automático' };

function idade(iso: string | null): string {
  if (!iso) return '';
  const h = Math.max(1, Math.round((Date.now() - Date.parse(iso)) / 3_600_000));
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} dias`;
}

const abrirLink = (url: string): void => void chamar('sistema:abrirLink', { url }).catch(() => null);

function Link({ url, children }: { url: string; children: React.ReactNode }) {
  return (
    <button type="button" className="bt pq txt" onClick={() => abrirLink(url)}>
      {children}
    </button>
  );
}

// ---------- A busca ----------

function Videos({ videos, raiosEmAndamento, aoRaioX, aoVer }: { videos: VideoDoRadar[]; raiosEmAndamento: Set<string>; aoRaioX: (v: VideoDoRadar) => void; aoVer: (chave: string) => void }) {
  return (
    <div className="cd lista virais">
      <div className="rw viral cabeca lb" aria-hidden="true">
        <span>#</span>
        <span>Vídeo</span>
        <span className="tn">views/h</span>
        <span className="tn">fora da curva</span>
        <span className="tn">engaj.</span>
        <span />
      </div>
      {videos.map((v, i) => (
        <div className="rw viral" key={v.chave} role="group" aria-label={v.titulo || v.url}>
          <span className="tn lb">{i + 1}</span>
          <span className="rw-texto">
            <strong>{v.titulo || '(sem título)'}</strong>
            <span className="lb">
              {[v.plataforma === 'tiktok' ? 'TikTok' : v.vertical ? 'Shorts' : 'YouTube', v.canal, `${num(v.views)} views`, fmtDuracao(v.duracao), v.publicadoEm ? `há ${idade(v.publicadoEm)}` : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
          <span className="tn">{num(v.vph)}</span>
          <span className="tn">{v.outlier ? `${String(v.outlier).replace('.', ',')}x` : '—'}</span>
          <span className="tn">{pct(v.eng)}</span>
          <span className="acoes">
            <Link url={v.url}>Abrir</Link>
            {v.temRaioX ? (
              <button type="button" className="bt pq" onClick={() => aoVer(v.chave)}>
                Ver raio-X
              </button>
            ) : (
              <button type="button" className="bt pq" disabled={raiosEmAndamento.has(v.url)} onClick={() => aoRaioX(v)}>
                {raiosEmAndamento.has(v.url) ? 'Tirando…' : 'Raio-X'}
              </button>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

// ---------- Raio-X ----------

function CartaoDoRaioX({ r, aoMudar, aoRemover }: { r: RaioX; aoMudar: (r: RaioX) => void; aoRemover: () => void }) {
  const [lendo, setLendo] = useState(false);
  const [recado, setRecado] = useState<string | null>(null);
  async function ler(): Promise<void> {
    setLendo(true);
    setRecado(null);
    try {
      const s = await chamar('ia:lerViral', r.chave);
      if (s.tipo === 'ok') aoMudar(s.dados);
      else setRecado(s.motivo);
    } catch (e) {
      setRecado(mensagemDe(e));
    } finally {
      setLendo(false);
    }
  }
  const l = r.leitura;
  return (
    <section className="cd raiox" id={`raiox-${r.chave}`} aria-label={`Raio-X: ${r.titulo}`}>
      <div className="rw">
        <span className="rw-texto">
          <strong>{r.titulo || r.url}</strong>
          <span className="lb">
            {[r.plataforma === 'tiktok' ? 'TikTok' : 'YouTube', r.canal, `${num(r.views)} views`, r.vph ? `${num(r.vph)}/h` : null, r.eng !== null ? `engajamento ${pct(r.eng)}` : null, fmtDuracao(r.duracao), r.som ? `som: ${r.som}` : null]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        {l && (l.serveDeReferencia ? <span className="ch g">Serve de referência</span> : <span className="ch">Não serve para a conta</span>)}
        <Link url={r.url}>Abrir</Link>
        <button type="button" className="bt pq txt" onClick={aoRemover}>
          Remover
        </button>
      </div>
      {(r.gancho || r.visaoGeral) && (
        <div className="kv raiox-quadros">
          {r.gancho && (
            <figure>
              <figcaption className="lb">Os 3 primeiros segundos</figcaption>
              <img src={r.gancho} alt="Quadros dos 3 primeiros segundos" loading="lazy" />
            </figure>
          )}
          {r.visaoGeral && (
            <figure>
              <figcaption className="lb">O vídeo todo, em 12 quadros</figcaption>
              <img src={r.visaoGeral} alt="12 quadros do vídeo" loading="lazy" />
            </figure>
          )}
        </div>
      )}
      {l ? (
        <dl className="kv leitura">
          <dt>Gancho</dt>
          <dd>{l.gancho}</dd>
          <dt>Formato</dt>
          <dd>{l.formato}</dd>
          <dt>Estrutura</dt>
          <dd>{l.estrutura}</dd>
          <dt>Edição</dt>
          <dd>{l.edicao}</dd>
          <dt>Por que viralizou</dt>
          <dd>{l.porque}</dd>
          <dt>Para os nossos cortes</dt>
          <dd>{l.observacao}</dd>
        </dl>
      ) : (
        <div className="kv">
          <div className="acoes">
            <button type="button" className="bt pq pr" disabled={lendo} onClick={() => void ler()}>
              {lendo ? 'A IA está olhando o vídeo…' : 'Pedir a leitura da IA'}
            </button>
          </div>
          {recado && (
            <p className="aviso" role="status">
              {recado}
            </p>
          )}
        </div>
      )}
      <div className="kv">
        <details>
          <summary className="lb">Transcrição</summary>
          <pre className="raiox-texto">{r.transcricao || 'Sem fala ou sem legenda disponível.'}</pre>
        </details>
        <details>
          <summary className="lb">Comentários mais curtidos</summary>
          <pre className="raiox-texto">{r.comentarios || 'Indisponíveis.'}</pre>
        </details>
      </div>
    </section>
  );
}

// ---------- Pautas ----------

function Pautas({ pautas, podePedir, aoMudar, aoIrParaMomentos }: { pautas: Pauta[]; podePedir: boolean; aoMudar: (r: DadosDoRadar) => void; aoIrParaMomentos: () => void }) {
  const [pedindo, setPedindo] = useState(false);
  const [recado, setRecado] = useState<Retorno>(null);
  const [verTodas, setVerTodas] = useState(false);
  const novas = pautas.filter((p) => p.situacao === 'nova');
  const outras = pautas.filter((p) => p.situacao !== 'nova');

  async function pedir(): Promise<void> {
    setPedindo(true);
    setRecado(null);
    try {
      const s = await chamar('ia:sugerirPautas');
      if (s.tipo === 'ok') {
        aoMudar(await chamar('radar:abrir'));
        setRecado({ tipo: 'ok', texto: 'Pautas novas logo abaixo.' });
      } else setRecado({ tipo: 'erro', texto: s.motivo });
    } catch (e) {
      setRecado({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setPedindo(false);
    }
  }
  const marcar = (id: number, situacao: Pauta['situacao']): void =>
    void chamar('pautas:marcar', { id, situacao }).then(aoMudar, (e: unknown) => setRecado({ tipo: 'erro', texto: mensagemDe(e) }));

  const cartao = (p: Pauta) => (
    <section className={p.situacao === 'nova' ? 'cd pauta' : 'cd pauta feita'} key={p.id} aria-label={`Pauta: ${p.gancho}`}>
      <div className="rw">
        <span className="rw-texto">
          <strong>{p.gancho}</strong>
          <span className="lb">
            {p.formato} · {LAYOUTS[p.layout]} · cerca de {p.duracao} s
          </span>
        </span>
        {p.situacao !== 'nova' && <span className="ch">{p.situacao === 'usada' ? 'Usada' : 'Descartada'}</span>}
      </div>
      <div className="kv">
        <span>
          <span className="lb">Onde procurar: </span>
          {p.fonte}
        </span>
        <span className="lb">{p.porque}</span>
        <div className="acoes">
          {p.situacao === 'nova' ? (
            <>
              <button type="button" className="bt pq pr" onClick={aoIrParaMomentos}>
                Procurar em Momentos
              </button>
              <button type="button" className="bt pq" onClick={() => marcar(p.id, 'usada')}>
                Já usei
              </button>
              <button type="button" className="bt pq txt" onClick={() => marcar(p.id, 'descartada')}>
                Descartar
              </button>
            </>
          ) : (
            <button type="button" className="bt pq txt" onClick={() => marcar(p.id, 'nova')}>
              Voltar para as novas
            </button>
          )}
          {p.referencia && <Link url={p.referencia}>Ver o viral que inspirou</Link>}
        </div>
      </div>
    </section>
  );

  return (
    <section className="bloco" aria-label="Pautas">
      <div className="cand-cabecalho">
        <h2 className="h2">Pautas</h2>
        <button type="button" className="bt pq" disabled={pedindo || !podePedir} onClick={() => void pedir()}>
          {pedindo ? 'A IA está montando as pautas…' : 'Sugerir pautas com a IA'}
        </button>
      </div>
      <span className="lb">Os virais dão a ideia e também podem virar fonte. Em todo caso o corte sai transformado: gancho, legenda e edição seus.</span>
      <Aviso retorno={recado} />
      {novas.length === 0 && <div className="cd rw lb">{podePedir ? 'Nenhuma pauta nova. Peça à IA a partir dos virais estudados.' : 'Busque os virais primeiro: as pautas saem deles.'}</div>}
      {novas.map(cartao)}
      {outras.length > 0 && (
        <button type="button" className="bt pq txt" onClick={() => setVerTodas((v) => !v)}>
          {verTodas ? 'Esconder as usadas e descartadas' : `Ver ${outras.length} usadas ou descartadas`}
        </button>
      )}
      {verTodas && outras.map(cartao)}
    </section>
  );
}

// ---------- Fontes da busca ----------

const linhas = (texto: string): string[] =>
  texto
    .split(/\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);

function Fontes({ fontes, aoMudar }: { fontes: FontesDoRadar; aoMudar: (r: DadosDoRadar) => void }) {
  const [aberto, setAberto] = useState(!fontes.consultas.length && !fontes.perfis.length && !fontes.canais.length && !fontes.hashtags.length);
  const [f, setF] = useState({
    dias: String(fontes.dias),
    consultas: fontes.consultas.join('\n'),
    hashtags: fontes.hashtags.join('\n'),
    canais: fontes.canais.join('\n'),
    perfis: fontes.perfis.map((p) => `@${p}`).join('\n'),
    filtro: fontes.filtro,
  });
  const [retorno, setRetorno] = useState<Retorno>(null);
  const [conferidos, setConferidos] = useState<PerfilConferido[] | null>(null);
  const [conferindo, setConferindo] = useState(false);

  async function salvar(): Promise<void> {
    setRetorno(null);
    try {
      aoMudar(
        await chamar('radar:fontes', {
          dias: Number(f.dias) || 7,
          consultas: linhas(f.consultas),
          hashtags: linhas(f.hashtags),
          canais: linhas(f.canais),
          perfis: linhas(f.perfis),
          filtro: f.filtro.trim(),
        }),
      );
      setRetorno({ tipo: 'ok', texto: 'Fontes do radar salvas.' });
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }
  async function conferir(): Promise<void> {
    setConferindo(true);
    setRetorno(null);
    setConferidos(null);
    try {
      setConferidos(await chamar('radar:conferirPerfis', { perfis: linhas(f.perfis).slice(0, 10) }));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setConferindo(false);
    }
  }

  return (
    <section className="cd" aria-label="Fontes do radar">
      <div className="rw">
        <span className="rw-texto">
          <strong>Onde o radar procura</strong>
          <span className="lb">
            {[`${fontes.consultas.length} buscas`, `${fontes.hashtags.length} hashtags`, `${fontes.canais.length} canais de Shorts`, `${fontes.perfis.length} perfis do TikTok`, `últimos ${fontes.dias} dias`].join(' · ')}
          </span>
        </span>
        <button type="button" className="bt pq" onClick={() => setAberto((a) => !a)}>
          {aberto ? 'Fechar' : 'Editar'}
        </button>
      </div>
      {aberto && (
        <>
          <div className="fontes-grade kv">
            <Campo rotulo="Buscas no YouTube" id="radar-consultas" ajuda="Uma por linha. Ex.: minecraft hardcore">
              <textarea className="cp" id="radar-consultas" rows={4} value={f.consultas} onChange={(e) => setF({ ...f, consultas: e.target.value })} />
            </Campo>
            <Campo rotulo="Hashtags de Shorts" id="radar-hashtags" ajuda="Uma por linha, sem #.">
              <textarea className="cp" id="radar-hashtags" rows={4} value={f.hashtags} onChange={(e) => setF({ ...f, hashtags: e.target.value })} />
            </Campo>
            <Campo rotulo="Canais de Shorts do YouTube" id="radar-canais" ajuda="@canal ou endereço, um por linha.">
              <textarea className="cp" id="radar-canais" rows={4} value={f.canais} onChange={(e) => setF({ ...f, canais: e.target.value })} />
            </Campo>
            <Campo rotulo="Perfis do TikTok" id="radar-perfis" ajuda="A busca por hashtag do TikTok não funciona: o radar olha estes perfis. Confira antes de pôr na lista.">
              <textarea className="cp" id="radar-perfis" rows={4} value={f.perfis} onChange={(e) => setF({ ...f, perfis: e.target.value })} />
            </Campo>
            <Campo rotulo="Janela (dias)" id="radar-dias">
              <input className="cp tn" id="radar-dias" type="number" min={1} max={30} value={f.dias} onChange={(e) => setF({ ...f, dias: e.target.value })} />
            </Campo>
            <Campo rotulo="Filtro de tema" id="radar-filtro" ajuda="Opcional. Só entra vídeo cujo título ou tags batem com esta expressão. Vazio = entra tudo.">
              <input className="cp mono" id="radar-filtro" value={f.filtro} onChange={(e) => setF({ ...f, filtro: e.target.value })} placeholder="Ex.: minecraft|hardcore" />
            </Campo>
          </div>
          <div className="kv">
            <div className="acoes">
              <button type="button" className="bt pr" onClick={() => void salvar()}>
                Salvar fontes
              </button>
              <button type="button" className="bt" disabled={conferindo || !linhas(f.perfis).length} onClick={() => void conferir()}>
                {conferindo ? 'Conferindo os perfis…' : 'Conferir os perfis do TikTok'}
              </button>
            </div>
            <Aviso retorno={retorno} />
          </div>
          {conferidos && (
            <div className="kv">
              <div className="cd lista" role="table" aria-label="Perfis conferidos">
                {conferidos.map((p) => (
                  <div className="rw" role="row" key={p.perfil}>
                    <span className="rw-texto" role="cell">
                      <strong>@{p.perfil}</strong>
                      <span className="lb">
                        {p.existe
                          ? [
                              p.temaPct === null ? null : `${p.temaPct}% do tema`,
                              `${p.recentes} ${p.temaPct === null ? 'posts' : 'do tema'} nos últimos 14 dias`,
                              `views medianas ${num(p.medianaDoTema ?? p.mediana)}`,
                              p.porSemana ? `${String(p.porSemana).replace('.', ',')} posts/semana` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : 'Não encontrado ou conta privada.'}
                      </span>
                    </span>
                    {!p.existe ? <span className="ch r">Não serve</span> : (p.temaPct ?? 100) >= 30 && p.recentes > 0 ? <span className="ch g">Bom para o radar</span> : <span className="ch y">{p.temaPct === null ? 'Sem posts recentes' : 'Pouco do tema'}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Os raios-X em andamento ou recentes; chama `aoTerminar` quando um que esta tela viu rodar termina. */
function useRaiosX(aoTerminar: (t: Tarefa) => void): Tarefa[] {
  const raios = useTarefas().filter((t) => t.tipo === 'raio-x');
  const vistos = useRef(new Set<number>());
  const acao = useRef(aoTerminar);
  acao.current = aoTerminar;
  useEffect(() => {
    for (const t of raios) {
      if (emAndamento(t)) vistos.current.add(t.id);
      else if (vistos.current.delete(t.id)) acao.current(t);
    }
  }, [raios]);
  return raios;
}

// ---------- A tela ----------

export function Radar({ aoIrPara }: { aoIrPara: (tela: 'momentos') => void }) {
  const [radar, recarregar, definir] = useChamada('radar:abrir');
  const [dias, setDias] = useState<number | null>(null);
  const [retorno, setRetorno] = useState<Retorno>(null);
  const busca = useTarefaDe(['radar'], { tipo: 'radar', id: 0 });
  useAoTerminar(busca, (t) => {
    recarregar();
    if (t.estado === 'concluida') setRetorno({ tipo: 'ok', texto: 'Busca pronta.' });
    else if (t.estado === 'falhou') setRetorno({ tipo: 'erro', texto: `${t.erro ?? 'A busca falhou.'} Se o YouTube ou o TikTok começaram a falhar, atualize o yt-dlp.` });
    else setRetorno({ tipo: 'ok', texto: 'Busca cancelada.' });
  });
  const raios = useRaiosX((t) => {
    recarregar();
    if (t.estado === 'falhou') setRetorno({ tipo: 'erro', texto: t.erro ?? 'O raio-X falhou.' });
    else if (t.estado === 'concluida') setRetorno({ tipo: 'ok', texto: 'Raio-X pronto: está na seção Raio-X, logo abaixo.' });
  });
  const emRaioX = new Set(raios.filter(emAndamento).map((t) => t.alvo?.id));

  async function buscar(d: number): Promise<void> {
    setRetorno(null);
    try {
      conhecerTarefa(await chamar('radar:buscar', { dias: d, vertical: false }));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }
  async function raioX(url: string): Promise<void> {
    setRetorno(null);
    try {
      conhecerTarefa(await chamar('radar:raioX', { url }));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }
  const ver = (chave: string): void => document.getElementById(`raiox-${chave}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <Resultado chamada={radar}>
      {(r) => {
        const janela = dias ?? r.fontes.dias;
        const buscando = emAndamento(busca);
        const semFontes = !r.fontes.consultas.length && !r.fontes.hashtags.length && !r.fontes.canais.length && !r.fontes.perfis.length;
        const andamentos = raios.filter(emAndamento);
        const pedidos = new Set(r.busca?.videos.filter((v) => emRaioX.has(idDoEndereco(v.url))).map((v) => v.url));
        return (
          <Tela
            classe="tela-radar"
            titulo="Radar"
            subtitulo={r.busca ? `Busca de ${fmtQuando(r.busca.feitaEm)} · ${r.busca.total} vídeos nos últimos ${r.busca.dias} dias` : 'O que está viralizando agora, como referência para os seus cortes'}
            acoes={
              <div className="acoes">
                <div className="seg" role="group" aria-label="Janela da busca">
                  {[2, 7, 14].map((d) => (
                    <button key={d} type="button" aria-pressed={janela === d} onClick={() => setDias(d)}>
                      {d} dias
                    </button>
                  ))}
                </div>
                <button type="button" className="bt pr" disabled={buscando || semFontes} onClick={() => void buscar(janela)}>
                  Buscar virais
                </button>
              </div>
            }
          >
            {busca && buscando && <Andamento tarefa={busca} />}
            {andamentos.map((t) => (
              <Andamento key={t.id} tarefa={t} />
            ))}
            <Aviso retorno={retorno} />
            {semFontes && <p className="aviso">Diga onde o radar procura (buscas, hashtags, canais ou perfis) antes da primeira busca.</p>}

            {r.busca ? (
              <section className="bloco" aria-label="Virais">
                <h2 className="h2">Os que mais sobem agora</h2>
                <span className="lb">views/h é a velocidade; "fora da curva" compara com a base do próprio canal (3x ou mais = furou a bolha do criador).</span>
                {r.busca.videos.length ? (
                  <Videos videos={r.busca.videos} raiosEmAndamento={pedidos} aoRaioX={(v) => void raioX(v.url)} aoVer={ver} />
                ) : (
                  <div className="cd rw lb">Nenhum vídeo do tema nessa janela. Aumente os dias ou revise as fontes.</div>
                )}
                {(r.busca.hashtags.length > 0 || r.busca.sons.length > 0) && (
                  <div className="cd kv">
                    {r.busca.hashtags.length > 0 && (
                      <>
                        <span className="lb">Hashtags que mais aparecem no topo (entram nas sugestões de post)</span>
                        <div className="acoes">
                          {r.busca.hashtags.map((h) => (
                            <span className="ch t" key={h.tag}>
                              {h.tag} <span className="tn">{h.n}</span>
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                    {r.busca.sons.length > 0 && (
                      <>
                        <span className="lb">Sons repetidos no TikTok</span>
                        <div className="acoes">
                          {r.busca.sons.map((s) => (
                            <span className="ch" key={s.som}>
                              {s.som} <span className="tn">{s.n}</span>
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </section>
            ) : (
              !semFontes && (
                <div className="cd vazio">
                  <span className="ib">
                    <Icone nome="radar" />
                  </span>
                  <h2>Nenhuma busca ainda</h2>
                  <p>O radar procura vídeos curtos do tema no YouTube e nos perfis do TikTok que você monitora, e mede o que está subindo mais rápido.</p>
                  <button type="button" className="bt pr" disabled={buscando} onClick={() => void buscar(janela)}>
                    Buscar virais
                  </button>
                </div>
              )
            )}

            <section className="bloco" aria-label="Raio-X">
              <h2 className="h2">Raio-X</h2>
              <RaioXPorLink aoPedir={(url) => void raioX(url)} />
              {r.raiosX.length === 0 && <div className="cd rw lb">Tire o raio-X de 3 a 5 virais para entender o gancho, o formato e por que funcionaram.</div>}
              {r.raiosX.map((x) => (
                <CartaoDoRaioX
                  key={x.chave}
                  r={x}
                  aoMudar={(novo) => definir({ ...r, raiosX: r.raiosX.map((y) => (y.chave === novo.chave ? novo : y)) })}
                  aoRemover={() => void chamar('radar:removerRaioX', x.chave).then(definir, (e: unknown) => setRetorno({ tipo: 'erro', texto: mensagemDe(e) }))}
                />
              ))}
            </section>

            <Pautas pautas={r.pautas} podePedir={!!r.busca || r.raiosX.length > 0} aoMudar={definir} aoIrParaMomentos={() => aoIrPara('momentos')} />
            <Fontes fontes={r.fontes} aoMudar={definir} />
          </Tela>
        );
      }}
    </Resultado>
  );
}

function RaioXPorLink({ aoPedir }: { aoPedir: (url: string) => void }) {
  const [url, setUrl] = useState('');
  return (
    <div className="cd kv">
      <label className="lb" htmlFor="raiox-link">
        Raio-X de um vídeo específico
      </label>
      <div className="cp-linha">
        <input className="cp mono" id="raiox-link" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.tiktok.com/@perfil/video/…" spellCheck={false} />
        <button
          type="button"
          className="bt pq"
          disabled={!url.trim()}
          onClick={() => {
            aoPedir(url.trim());
            setUrl('');
          }}
        >
          Tirar raio-X
        </button>
      </div>
    </div>
  );
}
