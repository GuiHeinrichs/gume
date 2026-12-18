// O painel de entrada: blocos que a pessoa reordena e esconde (Personalizar). Cada bloco lê o que
// precisa e some sozinho quando não tem o que dizer; a arrumação fica guardada neste computador.
import { useCallback, useState, type ReactNode } from 'react';
import type { Desempenho, LinhaCorte, Radar, ResumoHoje } from '../../../shared/tipos';
import { useAutomacao } from '../ui/automacao';
import { Icone, type NomeIcone } from '../ui/icones';
import { fmtQuando } from '../ui/tempo';
import { Resultado, Tela } from '../ui/Tela';
import { useChamada, type Chamada } from '../ui/useChamada';
import type { IdTela } from './telas';

const dataDeHoje = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const diaCurto = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'numeric' });
const numero = new Intl.NumberFormat('pt-BR');
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

const LAYOUTS: Record<string, string> = { split: 'webcam + jogo', blur: 'jogo com fundo desfocado', crop: 'jogo em tela cheia' };

function detalhes(c: LinhaCorte): string {
  const partes = [c.criador ?? 'Sem criador'];
  if (c.duracao) partes.push(`${Math.round(c.duracao)} s`);
  if (c.layout) partes.push(LAYOUTS[c.layout] ?? c.layout);
  return partes.join(' · ');
}

/** "2026-12-09 09:00" → dia curto e hora. */
function quando(publicarEm: string): { dia: string; hora: string } {
  const [data = '', hora = ''] = publicarEm.split(' ');
  const [ano, mes, dia] = data.split('-').map(Number);
  return { dia: diaCurto.format(new Date(ano ?? 0, (mes ?? 1) - 1, dia ?? 1)).replace('.', ''), hora };
}

function Miniatura({ corte }: { corte: LinhaCorte }) {
  return corte.previa ? <img className="mini" src={corte.previa} alt="" loading="lazy" /> : <span className="mini" aria-hidden="true" />;
}

// ---------- Arrumação dos blocos ----------

const BLOCOS = [
  { id: 'numeros', titulo: 'Números do dia', rotulo: 'Etapas', icone: 'hoje', tamanho: 'inteiro' },
  { id: 'proximo', titulo: 'Próximo passo', rotulo: 'Próximo passo', icone: 'ir', tamanho: 'inteiro' },
  { id: 'proximos', titulo: 'Próximos horários', rotulo: 'Próximos horários', icone: 'relogio', tamanho: 'medio' },
  { id: 'vistos', titulo: 'Mais vistos', rotulo: 'Mais vistos', icone: 'trofeu', tamanho: 'medio' },
  { id: 'desempenho', titulo: 'Desempenho da conta', rotulo: 'Desempenho da conta', icone: 'tendencia', tamanho: 'medio' },
  { id: 'licoes', titulo: 'O que a conta ensinou', rotulo: 'O que a conta ensinou', icone: 'licao', tamanho: 'medio' },
  { id: 'pautas', titulo: 'Pautas do Radar', rotulo: 'Pautas do Radar', icone: 'ideia', tamanho: 'medio' },
  { id: 'automacao', titulo: 'Modo automático', rotulo: 'Modo automático', icone: 'automatico', tamanho: 'medio' },
  { id: 'edicao', titulo: 'Em edição', rotulo: 'Em edição', icone: 'edicao', tamanho: 'medio' },
] as const satisfies readonly { id: string; titulo: string; rotulo: string; icone: NomeIcone; tamanho: 'inteiro' | 'medio' }[];

type IdBloco = (typeof BLOCOS)[number]['id'];
type DefBloco = (typeof BLOCOS)[number];
const PADRAO: IdBloco[] = BLOCOS.map((b) => b.id);
const CHAVE = 'gume.hoje.painel';

interface Arrumacao {
  ordem: IdBloco[];
  escondidos: IdBloco[];
}

function lerArrumacao(): Arrumacao {
  try {
    const g = JSON.parse(localStorage.getItem(CHAVE) ?? 'null') as Partial<Arrumacao> | null;
    const vale = (x: unknown): x is IdBloco => PADRAO.includes(x as IdBloco);
    const ordem = [...new Set((g?.ordem ?? []).filter(vale))];
    // bloco que nasceu depois da última arrumação entra no fim
    return { ordem: [...ordem, ...PADRAO.filter((id) => !ordem.includes(id))], escondidos: (g?.escondidos ?? []).filter(vale) };
  } catch {
    return { ordem: PADRAO, escondidos: [] };
  }
}

function useArrumacao() {
  const [a, setA] = useState<Arrumacao>(lerArrumacao);
  const gravar = useCallback((nova: Arrumacao) => {
    setA(nova);
    try {
      localStorage.setItem(CHAVE, JSON.stringify(nova));
    } catch {
      // sem armazenamento local, a arrumação vale só até fechar o app
    }
  }, []);
  /** Troca o bloco de lugar com o vizinho visível (antes: -1, depois: +1). */
  const mover = (id: IdBloco, passo: -1 | 1): void => {
    const visiveis = a.ordem.filter((x) => !a.escondidos.includes(x));
    const vizinho = visiveis[visiveis.indexOf(id) + passo];
    if (!vizinho) return;
    const ordem = [...a.ordem];
    const [i, j] = [ordem.indexOf(id), ordem.indexOf(vizinho)];
    [ordem[i], ordem[j]] = [vizinho, id];
    gravar({ ...a, ordem });
  };
  const esconder = (id: IdBloco): void => gravar({ ...a, escondidos: [...a.escondidos, id] });
  const mostrar = (id: IdBloco): void => gravar({ ...a, escondidos: a.escondidos.filter((x) => x !== id) });
  const restaurar = (): void => gravar({ ordem: PADRAO, escondidos: [] });
  return { ...a, mover, esconder, mostrar, restaurar };
}

/** A moldura de um bloco: ícone, título, uma ação à direita e, ao personalizar, os controles de lugar. */
function Bloco({
  def,
  semTopo,
  acao,
  controles,
  children,
}: {
  def: DefBloco;
  /** Bloco que já se explica sozinho (números, próximo passo): o título só aparece ao personalizar. */
  semTopo?: boolean;
  acao?: ReactNode;
  controles: ReactNode;
  children: ReactNode;
}) {
  const classe = `painel-bloco t-${def.tamanho}${controles ? ' editando' : ''}`;
  const topo = (!semTopo || controles) && (
    <header className="painel-topo">
      <span className="painel-icone" aria-hidden="true">
        <Icone nome={def.icone} tamanho={17} />
      </span>
      <h2>{def.titulo}</h2>
      {controles ?? acao}
    </header>
  );
  // os dois primeiros blocos trazem a própria região lá dentro (os nomes antigos continuam valendo)
  if (semTopo) {
    return (
      <div className={classe}>
        {topo}
        {children}
      </div>
    );
  }
  return (
    <section className={classe} aria-label={def.rotulo}>
      {topo}
      {children}
    </section>
  );
}

function Link({ children, aoAbrir }: { children: ReactNode; aoAbrir: () => void }) {
  return (
    <button type="button" className="painel-link" onClick={aoAbrir}>
      {children}
      <Icone nome="seta" tamanho={14} traco={2.2} />
    </button>
  );
}

// ---------- Blocos ----------

function Atalho({ rotulo, legenda, valor, icone, destaque, aoAbrir }: { rotulo: string; legenda: string; valor: number; icone: NomeIcone; destaque?: boolean; aoAbrir: () => void }) {
  return (
    <button type="button" className="cd tl" onClick={aoAbrir}>
      <span className="tl-topo">
        <span className={destaque ? 'ib y' : 'ib'}>
          <Icone nome={icone} />
        </span>
        <strong className="tn tl-num">{valor}</strong>
      </span>
      <strong>{rotulo}</strong>
      <span className="lb">{legenda}</span>
    </button>
  );
}

function Numeros({ r, irPara }: { r: ResumoHoje; irPara: (tela: IdTela) => void }) {
  const c = r.contagens;
  return (
    <section className="grade" aria-label="Etapas">
      <Atalho rotulo="Corte" legenda={c.emEdicao ? `prontos, sem horário · ${c.emEdicao} em edição` : 'prontos, sem horário'} valor={c.prontosSemHorario} icone="corte" destaque aoAbrir={() => irPara('corte')} />
      <Atalho rotulo="Fila" legenda="com horário à frente" valor={c.naFila} icone="fila" aoAbrir={() => irPara('fila')} />
      <Atalho rotulo="Desempenho" legenda="posts no ar" valor={c.noAr} icone="desempenho" aoAbrir={() => irPara('desempenho')} />
    </section>
  );
}

function ProximoPasso({ r, irPara }: { r: ResumoHoje; irPara: (tela: IdTela) => void }) {
  const { prontosSemHorario } = r.contagens;
  if (prontosSemHorario === 0) return <div className="cd rw lb">Nada pendente: todo corte pronto já tem horário.</div>;
  return (
    <section className="cd destaque" aria-label="Próximo passo">
      <div className="destaque-texto">
        <span className="ch y">Próximo passo</span>
        <h2>{plural(prontosSemHorario, 'corte pronto está sem horário', 'cortes prontos estão sem horário')}</h2>
        <p>Na Fila, cada um ganha um horário (o Gume sugere o próximo livre) e vai para o TikTok agendado.</p>
      </div>
      <button type="button" className="bt" onClick={() => irPara('fila')}>
        Ver a fila
      </button>
    </section>
  );
}

function Proximos({ r }: { r: ResumoHoje }) {
  if (r.proximos.length === 0) return <div className="cd rw lb">Nada agendado à frente.</div>;
  return (
    <div className="cd lista">
      {r.proximos.map((corte) => {
        const q = quando(corte.publicarEm ?? '');
        return (
          <div className="rw" key={corte.id}>
            <span className="rw-hora">
              <strong className="tn">{q.hora}</strong>
              <span className="lb">{q.dia}</span>
            </span>
            <span className="rw-texto">
              <strong>{corte.titulo}</strong>
              <span className="lb">{detalhes(corte)}</span>
            </span>
            {corte.situacao === 'agendado' ? <span className="ch">Agendado</span> : <span className="ch y">Falta enviar</span>}
          </div>
        );
      })}
    </div>
  );
}

function Vistos({ r }: { r: ResumoHoje }) {
  if (r.maisVistos.length === 0) return <div className="cd rw lb">Ainda sem leitura de desempenho.</div>;
  return (
    <>
      <div className="cd lista">
        {r.maisVistos.map((corte) => (
          <div className="rw" key={corte.id}>
            <Miniatura corte={corte} />
            <span className="rw-texto">
              <strong>{corte.titulo}</strong>
              <span className="lb">{detalhes(corte)}</span>
            </span>
            <span className="rw-valor">
              <strong className="tn" style={{ color: 'var(--texto)' }}>
                {numero.format(corte.views ?? 0)}
              </strong>
              <br />
              <span className="lb">views</span>
            </span>
          </div>
        ))}
      </div>
      {r.ultimaColeta && <p className="lb painel-nota">Números da leitura de {r.ultimaColeta.length === 10 ? r.ultimaColeta.split('-').reverse().join('/') : fmtQuando(r.ultimaColeta)}.</p>}
    </>
  );
}

/** A curva das views somadas a cada leitura, em miniatura. */
function Curva({ pontos }: { pontos: number[] }) {
  const [L, A] = [240, 56];
  const [min, max] = [Math.min(...pontos), Math.max(...pontos)];
  const x = (i: number): number => (i / (pontos.length - 1)) * L;
  const y = (v: number): number => A - 4 - ((v - min) / Math.max(1, max - min)) * (A - 8);
  const linha = pontos.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return (
    <svg className="painel-curva" viewBox={`0 0 ${L} ${A}`} preserveAspectRatio="none" role="img" aria-label={`Views somadas em ${pontos.length} leituras: de ${numero.format(pontos[0] ?? 0)} a ${numero.format(pontos.at(-1) ?? 0)}`}>
      <path className="painel-curva-area" d={`${linha} L${L} ${A} L0 ${A} Z`} />
      <path className="painel-curva-linha" d={linha} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function ResumoDoDesempenho({ d }: { d: Desempenho }) {
  if (!d.resumo.posts) return <div className="cd rw lb">Ainda sem números. A primeira leitura da conta fica em Desempenho.</div>;
  const pontos = d.coletas.map((c) => c.views);
  const anterior = pontos.at(-2);
  const ganho = anterior === undefined ? null : (pontos.at(-1) ?? 0) - anterior;
  return (
    <div className="cd painel-cartao">
      <div className="painel-trio">
        <span>
          <strong className="tn">{numero.format(d.resumo.views)}</strong>
          <span className="lb">views somadas</span>
        </span>
        <span>
          <strong className="tn">{numero.format(d.resumo.mediana)}</strong>
          <span className="lb">mediana por post</span>
        </span>
        <span>
          <strong className="tn">{numero.format(d.resumo.posts)}</strong>
          <span className="lb">posts com números</span>
        </span>
      </div>
      {pontos.length >= 2 ? <Curva pontos={pontos} /> : <span className="lb">A curva aparece a partir da segunda leitura.</span>}
      <span className="lb">
        {ganho !== null && ganho > 0 ? `${numero.format(ganho)} views a mais desde a leitura anterior. ` : ''}
        {d.ultimaColeta ? `Última leitura: ${d.ultimaColeta.length === 10 ? d.ultimaColeta.split('-').reverse().join('/') : fmtQuando(d.ultimaColeta)}.` : ''}
      </span>
    </div>
  );
}

function Licoes({ d }: { d: Desempenho }) {
  if (d.licoes.length === 0) return <div className="cd rw lb">{d.aviso ?? 'Por enquanto nenhuma faixa se destaca: os posts rendem parecido entre si.'}</div>;
  return (
    <>
      <div className="cd lista">
        {d.licoes.slice(0, 4).map((l) => (
          <p className="rw" key={l}>
            {l}
          </p>
        ))}
      </div>
      {d.aviso && <p className="lb painel-nota">{d.aviso}</p>}
    </>
  );
}

function Pautas({ r }: { r: Radar }) {
  const novas = r.pautas.filter((p) => p.situacao === 'nova');
  if (novas.length === 0) {
    return <div className="cd rw lb">{r.busca ? 'Nenhuma pauta nova. Peça pautas no Radar, a partir dos virais estudados.' : 'O Radar ainda não rodou. A primeira busca traz os virais e as pautas.'}</div>;
  }
  return (
    <>
      <div className="cd lista">
        {novas.slice(0, 4).map((p) => (
          <div className="rw" key={p.id}>
            <span className="rw-texto">
              <strong>{p.gancho}</strong>
              <span className="lb">
                {p.formato} · {p.duracao} s
              </span>
            </span>
          </div>
        ))}
      </div>
      {r.busca && (
        <p className="lb painel-nota">
          {plural(novas.length, 'pauta nova', 'pautas novas')} · {plural(r.busca.total, 'vídeo', 'vídeos')} na busca de {fmtQuando(r.busca.feitaEm)}.
        </p>
      )}
    </>
  );
}

function EmEdicao({ cortes, aoAbrirCorte }: { cortes: LinhaCorte[]; aoAbrirCorte: (id: number) => void }) {
  const lista = cortes.filter((c) => c.editavel && !c.temVideo);
  if (lista.length === 0) return <div className="cd rw lb">Nenhum corte parado no editor.</div>;
  return (
    <div className="cd lista">
      {lista.slice(0, 4).map((c) => (
        <button type="button" className="rw" key={c.id} onClick={() => aoAbrirCorte(c.id)}>
          <Miniatura corte={c} />
          <span className="rw-texto">
            <strong>{c.titulo}</strong>
            <span className="lb">{detalhes(c)}</span>
          </span>
          <Icone nome="seta" className="cv" />
        </button>
      ))}
    </div>
  );
}

function Automatico({ aoAbrirGuia }: { aoAbrirGuia: () => void }) {
  const a = useAutomacao();
  const itens = [...a.passos.map((p) => ({ id: p.id, texto: p.titulo, pronto: p.pronto })), ...a.interruptores.map((i) => ({ id: i.id, texto: i.titulo, pronto: i.ligado as boolean | null }))];
  const faltam = itens.filter((i) => i.pronto !== true);
  return (
    <div className="cd painel-cartao">
      <div className="painel-progresso">
        <strong className="tn">
          {a.prontos} de {a.total}
        </strong>
        <div className="barra" aria-hidden="true">
          <span style={{ width: `${Math.round((a.prontos / a.total) * 100)}%` }} />
        </div>
      </div>
      {faltam.length === 0 ? (
        <span className="lb">Tudo pronto: o Gume acha, corta, publica e mede sozinho.</span>
      ) : (
        <ul className="painel-faltam">
          {faltam.slice(0, 4).map((i) => (
            <li key={i.id}>
              <span className={i.pronto === false ? 'guia-marca falta' : 'guia-marca'} aria-hidden="true" />
              {i.texto}
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="bt pq" onClick={aoAbrirGuia}>
        Abrir o guia de configuração
      </button>
    </div>
  );
}

// ---------- A tela ----------

/** O estado de uma leitura numa linha, enquanto o bloco não tem dados. */
function Carga<T>({ chamada, children }: { chamada: Chamada<T>; children: (dados: T) => ReactNode }) {
  if (chamada.estado === 'pronto') return <>{children(chamada.dados)}</>;
  if (chamada.estado === 'carregando') return <div className="cd rw lb">Carregando…</div>;
  return <Resultado chamada={chamada}>{children}</Resultado>;
}

function Painel({ r, irPara, aoAbrirCorte, aoAbrirGuia, editando, aoConcluir }: { r: ResumoHoje; irPara: (tela: IdTela) => void; aoAbrirCorte: (id: number) => void; aoAbrirGuia: () => void; editando: boolean; aoConcluir: () => void }) {
  const arrumacao = useArrumacao();
  const [desempenho] = useChamada('desempenho:abrir');
  const [radar] = useChamada('radar:abrir');
  const [cortes] = useChamada('cortes:listar');

  if (r.contagens.cortes === 0) {
    return (
      <div className="cd vazio">
        <span className="ib">
          <Icone nome="corte" />
        </span>
        <h2>Nenhum corte no app ainda</h2>
        <p>Comece um corte de um vídeo seu, ou importe os cortes, criadores e métricas da mesa de cortes antiga. Os vídeos ficam onde estão.</p>
        <div className="acoes">
          <button type="button" className="bt pr" onClick={() => irPara('corte')}>
            Novo corte
          </button>
          <button type="button" className="bt" onClick={() => irPara('ajustes')}>
            Ir para a importação
          </button>
          <button type="button" className="bt" onClick={aoAbrirGuia}>
            Guia de configuração
          </button>
        </div>
      </div>
    );
  }

  const visiveis = arrumacao.ordem.filter((id) => !arrumacao.escondidos.includes(id));
  const controles = (def: DefBloco): ReactNode =>
    editando ? (
      <span className="painel-controles">
        <button type="button" className="painel-botao" aria-label={`Mover ${def.titulo} para antes`} title="Mover para antes" disabled={visiveis[0] === def.id} onClick={() => arrumacao.mover(def.id, -1)}>
          <Icone nome="subir" tamanho={16} />
        </button>
        <button type="button" className="painel-botao" aria-label={`Mover ${def.titulo} para depois`} title="Mover para depois" disabled={visiveis.at(-1) === def.id} onClick={() => arrumacao.mover(def.id, 1)}>
          <Icone nome="descer" tamanho={16} />
        </button>
        <button type="button" className="painel-botao" aria-label={`Esconder ${def.titulo}`} title="Esconder" onClick={() => arrumacao.esconder(def.id)}>
          <Icone nome="ocultar" tamanho={16} />
        </button>
      </span>
    ) : null;

  const conteudo: Record<IdBloco, { semTopo?: boolean; acao?: ReactNode; corpo: ReactNode }> = {
    numeros: { semTopo: true, corpo: <Numeros r={r} irPara={irPara} /> },
    proximo: { semTopo: true, corpo: <ProximoPasso r={r} irPara={irPara} /> },
    proximos: { acao: <Link aoAbrir={() => irPara('fila')}>Fila</Link>, corpo: <Proximos r={r} /> },
    vistos: { acao: <Link aoAbrir={() => irPara('desempenho')}>Desempenho</Link>, corpo: <Vistos r={r} /> },
    desempenho: { acao: <Link aoAbrir={() => irPara('desempenho')}>Detalhes</Link>, corpo: <Carga chamada={desempenho}>{(d) => <ResumoDoDesempenho d={d} />}</Carga> },
    licoes: { acao: <Link aoAbrir={() => irPara('desempenho')}>Faixas</Link>, corpo: <Carga chamada={desempenho}>{(d) => <Licoes d={d} />}</Carga> },
    pautas: { acao: <Link aoAbrir={() => irPara('radar')}>Radar</Link>, corpo: <Carga chamada={radar}>{(x) => <Pautas r={x} />}</Carga> },
    automacao: { corpo: <Automatico aoAbrirGuia={aoAbrirGuia} /> },
    edicao: { acao: <Link aoAbrir={() => irPara('corte')}>Cortes</Link>, corpo: <Carga chamada={cortes}>{(lista) => <EmEdicao cortes={lista} aoAbrirCorte={aoAbrirCorte} />}</Carga> },
  };

  return (
    <>
      {editando && (
        <div className="cd painel-barra" role="region" aria-label="Personalizar o painel">
          <span className="rw-texto">
            <strong>Personalizando o painel</strong>
            <span className="lb">Use as setas de cada bloco para mudar a ordem e o olho para esconder. Fica guardado neste computador.</span>
          </span>
          <button type="button" className="bt pq" onClick={arrumacao.restaurar}>
            <Icone nome="restaurar" tamanho={16} />
            Restaurar o padrão
          </button>
          <button type="button" className="bt pq pr" onClick={aoConcluir}>
            Concluir
          </button>
        </div>
      )}
      <div className="painel">
        {visiveis.map((id) => {
          const def = BLOCOS.find((b) => b.id === id);
          if (!def) return null;
          // sem nada pendente, o "próximo passo" não ocupa lugar (só aparece ao personalizar)
          if (id === 'proximo' && r.contagens.prontosSemHorario === 0 && !editando) return null;
          const c = conteudo[id];
          return (
            <Bloco key={id} def={def} semTopo={c.semTopo} acao={c.acao} controles={controles(def)}>
              {c.corpo}
            </Bloco>
          );
        })}
      </div>
      {editando && arrumacao.escondidos.length > 0 && (
        <section className="cd painel-escondidos" aria-label="Blocos escondidos">
          <strong>Blocos escondidos</strong>
          <div className="acoes">
            {arrumacao.escondidos.map((id) => {
              const def = BLOCOS.find((b) => b.id === id);
              return (
                def && (
                  <button type="button" className="bt pq" key={id} onClick={() => arrumacao.mostrar(id)}>
                    <Icone nome="mostrar" tamanho={16} />
                    {def.titulo}
                  </button>
                )
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

export function Hoje({ irPara, aoAbrirCorte, aoAbrirGuia }: { irPara: (tela: IdTela) => void; aoAbrirCorte: (id: number) => void; aoAbrirGuia: () => void }) {
  const [resumo] = useChamada('hoje:resumo');
  const [editando, setEditando] = useState(false);
  const temCortes = resumo.estado === 'pronto' && resumo.dados.contagens.cortes > 0;
  return (
    <Tela
      classe="tela-hoje"
      titulo="Hoje"
      sobrelinha={dataDeHoje.format(new Date())}
      acoes={
        <>
          {temCortes && (
            <button type="button" className="bt" aria-pressed={editando} onClick={() => setEditando((e) => !e)}>
              <Icone nome="personalizar" tamanho={18} />
              {editando ? 'Concluir' : 'Personalizar'}
            </button>
          )}
          <button type="button" className="bt" onClick={() => irPara('momentos')}>
            Analisar um vídeo
          </button>
          <button type="button" className="bt pr" onClick={() => irPara('corte')}>
            <Icone nome="mais" />
            Novo corte
          </button>
        </>
      }
    >
      <Resultado chamada={resumo}>{(r) => <Painel r={r} irPara={irPara} aoAbrirCorte={aoAbrirCorte} aoAbrirGuia={aoAbrirGuia} editando={editando} aoConcluir={() => setEditando(false)} />}</Resultado>
    </Tela>
  );
}
