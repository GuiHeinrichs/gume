import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { AcaoDoAssistente, CartaoDaAcao, Conversa, ConversaAberta, EventoDoAssistente, ItemDaConversa, PedidoDeConfirmacao } from '../../../shared/tipos';
import { Andamento } from '../ui/Andamento';
import { Icone, type NomeIcone } from '../ui/icones';
import { Selo } from '../ui/Marca';
import { Aviso, type Retorno } from '../ui/Tela';
import { fmtDuracao, fmtQuando, fmtTempo } from '../ui/tempo';
import { chamar, mensagemDe } from '../ui/useChamada';
import { trechosDoTexto } from '../ui/texto';
import { useTarefas } from '../ui/useTarefas';

const nf = new Intl.NumberFormat('pt-BR');
const SUGESTOES = [
  'O que está bombando no tema da conta agora? Me dá 3 pautas.',
  'Pega a última live de um dos meus criadores e me dá 3 cortes de uns 30 segundos.',
  'Acha os melhores momentos do último vídeo que eu adicionei e renderiza as prévias.',
  'O que o desempenho da conta já ensinou?',
];

// ---------- Texto do assistente (markdown simples, sem HTML) ----------

function emLinha(texto: string): ReactNode[] {
  return texto.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((parte, i) => {
    if (/^\*\*[^*]+\*\*$/.test(parte)) return <strong key={i}>{parte.slice(2, -2)}</strong>;
    if (/^`[^`]+`$/.test(parte)) return <code key={i}>{parte.slice(1, -1)}</code>;
    return parte;
  });
}

function TextoDoAssistente({ texto }: { texto: string }) {
  return (
    <div className="fala-gume">
      {trechosDoTexto(texto).map((t, i) => {
        if (t.tipo === 'lista') {
          return (
            <ul key={i}>
              {t.itens.map((item, j) => (
                <li key={j}>{emLinha(item)}</li>
              ))}
            </ul>
          );
        }
        if (t.tipo === 'numerada') {
          return (
            <ol key={i} start={t.inicio}>
              {t.itens.map((item, j) => (
                <li key={j}>{emLinha(item)}</li>
              ))}
            </ol>
          );
        }
        if (t.tipo === 'titulo') {
          return (
            <p key={i} className="fala-titulo">
              <strong>{emLinha(t.texto.replace(/\*\*/g, ''))}</strong>
            </p>
          );
        }
        return (
          <p key={i}>
            {t.linhas.map((l, j) => (
              <span key={j}>
                {j > 0 && <br />}
                {emLinha(l)}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}

// ---------- Ações e cartões ----------

function Cartao({ cartao, aoAbrirCorte }: { cartao: CartaoDaAcao; aoAbrirCorte: (id: number) => void }) {
  if (cartao.tipo === 'video') {
    return (
      <div className="cartao-video">
        <video src={cartao.video} controls loop preload="metadata" />
        <div className="cartao-video-texto">
          <strong>{cartao.titulo}</strong>
          <span className="lb">
            {cartao.final ? 'Corte final' : 'Prévia'} · {fmtDuracao(cartao.duracao)}
          </span>
          <button type="button" className="bt pq" onClick={() => aoAbrirCorte(cartao.corteId)}>
            Abrir no editor
          </button>
        </div>
      </div>
    );
  }
  if (cartao.tipo === 'corte') {
    return (
      <button type="button" className="bt pq txt" onClick={() => aoAbrirCorte(cartao.corteId)}>
        Abrir no editor
      </button>
    );
  }
  if (cartao.tipo === 'quadro') return <img className="cartao-quadro" src={cartao.endereco} alt="Quadro do vídeo" loading="lazy" />;
  if (cartao.tipo === 'links') {
    return (
      <ul className="cartao-links">
        {cartao.itens.map((l) => (
          <li key={l.url}>
            {ABRE_NO_NAVEGADOR.test(l.url) ? (
              <button type="button" className="link" onClick={() => void chamar('sistema:abrirLink', { url: l.url }).catch(() => null)}>
                {l.titulo}
              </button>
            ) : (
              <span className="link-texto" title={l.url}>
                {l.titulo}
              </span>
            )}
            {l.detalhe && <span className="lb"> · {l.detalhe}</span>}
          </li>
        ))}
      </ul>
    );
  }
  if (cartao.tipo === 'raiox') {
    return (
      <div className="cartao-raiox">
        {cartao.gancho && <img src={cartao.gancho} alt="Os 3 primeiros segundos" loading="lazy" />}
        {cartao.visaoGeral && <img src={cartao.visaoGeral} alt="O vídeo todo em 12 quadros" loading="lazy" />}
      </div>
    );
  }
  return (
    <div className="cartao-candidatos">
      {cartao.itens.map((c) => (
        <figure key={c.n} title={c.trecho}>
          {c.quadros ? <img src={c.quadros} alt="" loading="lazy" /> : <span className="sem-quadro" aria-hidden="true" />}
          <figcaption className="lb tn">
            {c.n} · {fmtTempo(c.inicio, 0)} a {fmtTempo(c.fim, 0)}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

const MARCA: Record<AcaoDoAssistente['estado'], NomeIcone | null> = { rodando: null, ok: 'feito', erro: 'falhou', recusada: 'recusado' };
const ROTULO_DA_CONFIRMACAO: Record<PedidoDeConfirmacao['tipo'], string> = {
  publicar: 'Confirmar publicação',
  'ler-conta': 'Confirmar leitura da conta',
  'editar-post': 'Confirmar mudança no post',
  'excluir-post': 'Confirmar exclusão do post',
};
/** O app só abre no navegador links do YouTube e do TikTok (os demais aparecem como texto). */
const ABRE_NO_NAVEGADOR = /^https:\/\/([\w-]+\.)*(youtube\.com|youtu\.be|tiktok\.com)\//;

function Acao({ acao, aoAbrirCorte }: { acao: AcaoDoAssistente; aoAbrirCorte: (id: number) => void }) {
  const tarefa = useTarefas().find((t) => t.id === acao.tarefaId) ?? null;
  return (
    <div className={`acao acao-${acao.estado}`} role="group" aria-label={acao.rotulo}>
      <div className="acao-linha">
        <span className="acao-marca" aria-hidden="true">
          {MARCA[acao.estado] && <Icone nome={MARCA[acao.estado] ?? 'feito'} tamanho={12} traco={3} />}
        </span>
        <span className="acao-texto">
          <strong>{acao.rotulo}</strong>
          {acao.resumo && <span className="lb">{acao.resumo}</span>}
        </span>
      </div>
      {acao.estado === 'rodando' && tarefa && (tarefa.estado === 'fila' || tarefa.estado === 'rodando') && <Andamento tarefa={tarefa} />}
      {acao.cartao && acao.estado !== 'erro' && <Cartao cartao={acao.cartao} aoAbrirCorte={aoAbrirCorte} />}
    </div>
  );
}

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

/**
 * Passos seguidos do assistente numa linha do tempo compacta. Nos pedidos antigos, a lista fecha num
 * resumo ("6 passos"), mas os cartões que importam (vídeo, prévia, candidatos, links) continuam à vista.
 */
function Passos({ acoes, aberto, aoAbrirCorte }: { acoes: AcaoDoAssistente[]; aberto: boolean; aoAbrirCorte: (id: number) => void }) {
  const [abrir, setAbrir] = useState(aberto);
  useEffect(() => setAbrir(aberto), [aberto]);
  const erros = acoes.filter((a) => a.estado === 'erro').length;
  const rodando = acoes.some((a) => a.estado === 'rodando');
  if (abrir || rodando) {
    return (
      <div className="passos">
        {acoes.length > 2 && !rodando && (
          <button type="button" className="passos-resumo" aria-expanded="true" onClick={() => setAbrir(false)}>
            <span className="passos-seta on" aria-hidden="true">
              <Icone nome="seta" />
            </span>
            {plural(acoes.length, 'passo', 'passos')}
          </button>
        )}
        {acoes.map((a) => (
          <Acao key={a.id} acao={a} aoAbrirCorte={aoAbrirCorte} />
        ))}
      </div>
    );
  }
  const cartoes = acoes.filter((a) => a.cartao && a.estado !== 'erro' && a.cartao.tipo !== 'corte');
  return (
    <div className="passos fechados">
      <button type="button" className="passos-resumo" aria-expanded="false" onClick={() => setAbrir(true)}>
        <span className="passos-seta" aria-hidden="true">
          <Icone nome="seta" />
        </span>
        {plural(acoes.length, 'passo', 'passos')}
        <span className="lb"> · {acoes.map((a) => a.rotulo).slice(0, 3).join(', ')}{acoes.length > 3 ? '…' : ''}</span>
        {erros > 0 && <span className="ch r">{plural(erros, 'falhou', 'falharam')}</span>}
      </button>
      {cartoes.map((a) => a.cartao && <Cartao key={a.id} cartao={a.cartao} aoAbrirCorte={aoAbrirCorte} />)}
    </div>
  );
}

type Bloco = Exclude<ItemDaConversa, { tipo: 'acao' }> | { tipo: 'passos'; acoes: AcaoDoAssistente[] };
interface Turno {
  pedido: string | null;
  blocos: Bloco[];
}

/** Cada pedido da pessoa abre um turno; passos seguidos viram um bloco só. */
function emTurnos(itens: ItemDaConversa[]): Turno[] {
  const turnos: Turno[] = [];
  let atual: Turno | null = null;
  for (const item of itens) {
    if (item.tipo === 'voce') {
      atual = { pedido: item.texto, blocos: [] };
      turnos.push(atual);
      continue;
    }
    if (!atual) {
      atual = { pedido: null, blocos: [] };
      turnos.push(atual);
    }
    const ultimo = atual.blocos.at(-1);
    if (item.tipo === 'acao') {
      if (ultimo?.tipo === 'passos') ultimo.acoes.push(item.acao);
      else atual.blocos.push({ tipo: 'passos', acoes: [item.acao] });
    } else atual.blocos.push(item);
  }
  return turnos;
}

function Confirmacao({ pedido, aoResponder }: { pedido: PedidoDeConfirmacao; aoResponder: (aprovado: boolean) => void }) {
  return (
    <section className="cd confirmar" aria-label={ROTULO_DA_CONFIRMACAO[pedido.tipo]}>
      <div className="kv">
        <span className="confirmar-selo">
          <span className="ponto-vivo" aria-hidden="true" />
          Precisa do seu clique
        </span>
        <span className="lb">{pedido.pergunta}</span>
        <strong>{pedido.titulo}</strong>
        {pedido.detalhes.map((d) => (
          <p key={d} className="confirmar-detalhe">
            {d}
          </p>
        ))}
        {!!pedido.legenda && (
          <p className="confirmar-legenda">
            {pedido.legenda}
            {pedido.hashtags ? `\n\n${pedido.hashtags}` : ''}
          </p>
        )}
        {pedido.previa && <video className="confirmar-video" src={pedido.previa} controls preload="metadata" />}
        <div className="acoes">
          <button type="button" className={pedido.tipo === 'excluir-post' ? 'bt per' : 'bt pr'} onClick={() => aoResponder(true)}>
            {pedido.botao}
          </button>
          <button type="button" className="bt" onClick={() => aoResponder(false)}>
            Cancelar
          </button>
        </div>
      </div>
    </section>
  );
}

// ---------- A conversa ----------

function Chat({ conversaId, aoAbrirCorte, aoMudarLista, aviso }: { conversaId: number; aoAbrirCorte: (id: number) => void; aoMudarLista: () => void; aviso: ReactNode }) {
  const [aberta, setAberta] = useState<ConversaAberta | null>(null);
  const [rascunho, setRascunho] = useState({ texto: '', pensamento: '' });
  const [texto, setTexto] = useState('');
  const [retorno, setRetorno] = useState<Retorno>(null);
  const area = useRef<HTMLDivElement>(null);
  const trilho = useRef<HTMLDivElement>(null);
  // "colado no fim": a conversa abre na última mensagem e acompanha o que chega, até a pessoa rolar para cima
  const colado = useRef(true);
  const ultimoTopo = useRef(0);
  const descer = useCallback((): void => {
    const el = area.current;
    if (!el) return;
    colado.current = true;
    el.scrollTop = el.scrollHeight;
    ultimoTopo.current = el.scrollTop;
  }, []);
  const aoRolar = (): void => {
    const el = area.current;
    if (!el) return;
    // só descola quando a pessoa sobe; conteúdo crescendo (uma imagem que carregou) não conta
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 240) colado.current = true;
    else if (el.scrollTop < ultimoTopo.current - 4) colado.current = false;
    ultimoTopo.current = el.scrollTop;
  };

  const recarregar = useCallback(() => {
    chamar('assistente:abrir', conversaId).then(setAberta, (e: unknown) => setRetorno({ tipo: 'erro', texto: mensagemDe(e) }));
  }, [conversaId]);

  useEffect(() => {
    setAberta(null);
    setRascunho({ texto: '', pensamento: '' });
    setRetorno(null);
    recarregar();
    return window.gume?.aoEvento('assistente:mudou', (ev: EventoDoAssistente) => {
      if (ev.conversaId !== conversaId) return;
      if (ev.tipo === 'texto') setRascunho((r) => ({ ...r, texto: r.texto + ev.delta }));
      else if (ev.tipo === 'pensamento') setRascunho((r) => ({ ...r, pensamento: r.pensamento + ev.delta }));
      else {
        // o que chegou aos poucos já está gravado: a conversa relida mostra no lugar certo
        setRascunho({ texto: '', pensamento: '' });
        recarregar();
        if (ev.tipo === 'fim') {
          aoMudarLista();
          if (ev.erro) setRetorno({ tipo: 'erro', texto: ev.erro });
          // a resposta final sempre aparece, mesmo que a pessoa tenha rolado para cima
          colado.current = true;
        }
      }
    });
  }, [conversaId, recarregar, aoMudarLista]);

  // ao abrir e a cada novidade: vai para a última mensagem, se estava no fim (ao abrir, sempre)
  useLayoutEffect(() => {
    if (colado.current) descer();
  }, [aberta, rascunho, descer]);

  // imagens e vídeos dos cartões crescem depois de carregar: continua na última mensagem
  useEffect(() => {
    const el = trilho.current;
    if (!el) return;
    const observador = new ResizeObserver(() => {
      if (colado.current) descer();
    });
    observador.observe(el);
    return () => observador.disconnect();
  }, [descer]);

  async function enviar(pedido = texto): Promise<void> {
    const limpo = pedido.trim();
    if (!limpo) return;
    setRetorno(null);
    try {
      await chamar('assistente:enviar', { conversaId, texto: limpo });
      setTexto('');
      aoMudarLista();
      recarregar();
      descer();
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }
  async function anexar(): Promise<void> {
    const arquivo = await chamar('sistema:escolher', { tipo: 'arquivo', titulo: 'Escolha o vídeo' }).catch(() => null);
    if (arquivo) setTexto((t) => `${t.trim() ? `${t.trim()}\n` : ''}Vídeo: ${arquivo}`);
  }
  const teclas = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void enviar();
    }
  };

  const rodando = aberta?.rodando ?? false;
  const vazia = aberta !== null && aberta.itens.length === 0;
  const turnos = aberta ? emTurnos(aberta.itens) : [];
  const tokens = aberta ? aberta.conversa.entrada + aberta.conversa.saida : 0;

  // a caixa cresce com o texto, até umas 8 linhas
  const caixa = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [texto]);

  return (
    <section className="chat" aria-label="Conversa">
      <header className="chat-topo">
        <div className="chat-titulo">
          <h2>{aberta?.conversa.titulo ?? 'Conversa'}</h2>
          <span className="lb tn">{tokens > 0 ? `${nf.format(tokens)} tokens nesta conversa` : 'Conversa nova'}</span>
        </div>
        {rodando && (
          <span className="chat-estado" role="status">
            <span className="ponto-vivo" aria-hidden="true" />
            Trabalhando
          </span>
        )}
      </header>
      {aviso}
      <div className="chat-mensagens" ref={area} onScroll={aoRolar}>
        <div className="chat-trilho" ref={trilho}>
          {vazia && (
            <div className="chat-vazio">
              <Selo tamanho={52} />
              <h2>O que vamos cortar?</h2>
              <p className="lb">Peça em português. O assistente usa as ferramentas do Gume: acha momentos, corta, renderiza a prévia e prepara o post. Publicar só com o seu clique.</p>
              <div className="sugestoes-chat">
                {SUGESTOES.map((s) => (
                  <button key={s} type="button" className="sugestao" onClick={() => void enviar(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {turnos.map((turno, t) => {
            const ultimo = t === turnos.length - 1;
            return (
              <div className="turno" key={t}>
                {turno.pedido !== null && <p className="fala-voce">{turno.pedido}</p>}
                {(turno.blocos.length > 0 || (ultimo && (rodando || rascunho.texto || rascunho.pensamento || aberta?.pedido))) && (
                  <div className="resposta">
                    <span className="resposta-selo">
                      <Selo tamanho={26} />
                    </span>
                    <div className="resposta-corpo">
                      {turno.blocos.map((b, i) => {
                        if (b.tipo === 'texto') return <TextoDoAssistente key={i} texto={b.texto} />;
                        if (b.tipo === 'pensamento') {
                          return (
                            <details key={i} className="pensamento">
                              <summary>Pensou</summary>
                              <p>{b.texto}</p>
                            </details>
                          );
                        }
                        if (b.tipo === 'aviso') return <p key={i} className="aviso">{b.texto}</p>;
                        if (b.tipo === 'passos') return <Passos key={b.acoes[0]?.id ?? i} acoes={b.acoes} aberto={ultimo} aoAbrirCorte={aoAbrirCorte} />;
                        return null;
                      })}
                      {ultimo && rascunho.pensamento && !rascunho.texto && (
                        <p className="pensamento-agora" role="status">
                          <span className="brilho">Pensando…</span> {rascunho.pensamento.slice(-160)}
                        </p>
                      )}
                      {ultimo && rascunho.texto && <TextoDoAssistente texto={rascunho.texto} />}
                      {ultimo && rodando && !rascunho.texto && !rascunho.pensamento && !aberta?.pedido && (
                        <p className="trabalhando" role="status">
                          <span className="brilho">Trabalhando…</span>
                        </p>
                      )}
                      {ultimo && aberta?.pedido && (
                        <Confirmacao
                          pedido={aberta.pedido}
                          aoResponder={(aprovado) =>
                            void chamar('assistente:responder', { pedidoId: aberta.pedido?.id ?? '', aprovado }).then(recarregar, (e: unknown) => setRetorno({ tipo: 'erro', texto: mensagemDe(e) }))
                          }
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <Aviso retorno={retorno} />
      <div className="chat-caixa">
        <div className="chat-campo">
          <button type="button" className="chat-icone" aria-label="Anexar vídeo" title="Anexar um vídeo do computador" onClick={() => void anexar()}>
            <Icone nome="clipe" />
          </button>
          <textarea
            ref={caixa}
            aria-label="Pedido ao assistente"
            rows={1}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={teclas}
            placeholder="Peça um corte, uma pauta ou um ajuste…"
          />
          {rodando ? (
            <button type="button" className="chat-enviar parar" aria-label="Parar" title="Parar" onClick={() => void chamar('assistente:parar', conversaId)}>
              <Icone nome="parar" />
            </button>
          ) : (
            <button type="button" className="chat-enviar" aria-label="Enviar" title="Enviar (Enter)" disabled={!texto.trim()} onClick={() => void enviar()}>
              <Icone nome="enviar" />
            </button>
          )}
        </div>
        <span className="chat-dica lb">Enter envia · Shift + Enter quebra a linha</span>
      </div>
    </section>
  );
}

// ---------- A tela ----------

export function Assistente({ aoAbrirCorte, aoIrPara }: { aoAbrirCorte: (id: number) => void; aoIrPara: (tela: 'ajustes') => void }) {
  const [conversas, setConversas] = useState<Conversa[] | null>(null);
  const [atual, setAtual] = useState<number | null>(null);
  const [temChave, setTemChave] = useState(true);
  const [retorno, setRetorno] = useState<Retorno>(null);

  const listar = useCallback(() => {
    chamar('assistente:conversas').then(
      (lista) => {
        setConversas(lista);
        setAtual((a) => (a !== null && lista.some((c) => c.id === a) ? a : (lista[0]?.id ?? null)));
      },
      (e: unknown) => setRetorno({ tipo: 'erro', texto: mensagemDe(e) }),
    );
  }, []);
  const [publicarSozinho, setPublicarSozinho] = useState(false);
  useEffect(() => {
    listar();
    chamar('ia:estado').then((ia) => setTemChave(ia.temChave), () => null);
    chamar('assistente:ajustes').then((a) => setPublicarSozinho(a.publicarSozinho), () => null);
  }, [listar]);

  function mudarPublicacao(ligado: boolean): void {
    setPublicarSozinho(ligado);
    chamar('assistente:gravarAjustes', { publicarSozinho: ligado }).then(
      (a) => setPublicarSozinho(a.publicarSozinho),
      (e: unknown) => {
        setPublicarSozinho(!ligado);
        setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
      },
    );
  }

  async function nova(): Promise<void> {
    try {
      const c = await chamar('assistente:nova');
      setConversas((l) => [c, ...(l ?? [])]);
      setAtual(c.id);
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }
  async function remover(id: number): Promise<void> {
    try {
      await chamar('assistente:remover', id);
      if (atual === id) setAtual(null);
      listar();
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  // sem conversa nenhuma, já começa uma (uma só, mesmo com o efeito rodando duas vezes em desenvolvimento)
  const criando = useRef(false);
  useEffect(() => {
    if (!conversas || conversas.length > 0 || criando.current) return;
    criando.current = true;
    void nova().finally(() => {
      criando.current = false;
    });
  }, [conversas?.length]);

  const semChave = !temChave && (
    <div className="aviso aviso-acao chat-aviso">
      <span>O assistente usa a sua chave da Anthropic, e ela ainda não está guardada.</span>
      <button type="button" className="bt pq" onClick={() => aoIrPara('ajustes')}>
        Ir para Ajustes
      </button>
    </div>
  );

  return (
    <div className="tela assistente">
      <h1 className="so-leitor">Assistente</h1>
      <Aviso retorno={retorno} />
      <div className="assistente-corpo">
        <aside className="assistente-lado">
          <button type="button" className="bt pr nova-conversa" onClick={() => void nova()}>
            <Icone nome="mais" />
            Nova conversa
          </button>
          <nav className="conversas" aria-label="Conversas">
            <span className="lb conversas-titulo">Conversas</span>
            {(conversas ?? []).map((c) => (
              <div key={c.id} className={c.id === atual ? 'conversa on' : 'conversa'}>
                <button type="button" className="conversa-abrir" aria-current={c.id === atual ? 'true' : undefined} onClick={() => setAtual(c.id)}>
                  <strong>{c.titulo}</strong>
                  <span className="lb">{fmtQuando(c.atualizadaEm)}</span>
                </button>
                <button type="button" className="conversa-apagar" aria-label={`Apagar a conversa ${c.titulo}`} title="Apagar a conversa" onClick={() => void remover(c.id)}>
                  <Icone nome="lixo" />
                </button>
              </div>
            ))}
          </nav>
          <label className="publicar-sozinho">
            <span>
              <strong>Publicar sem pedir confirmação</strong>
              <span className="lb">
                {publicarSozinho
                  ? 'Quando você pedir para publicar ou agendar, ele manda direto ao TikTok, com o robô clicando em Publicar.'
                  : 'Hoje ele mostra um cartão e espera o seu clique antes de publicar ou agendar.'}
              </span>
            </span>
            <input type="checkbox" role="switch" className="interruptor" checked={publicarSozinho} onChange={(e) => mudarPublicacao(e.target.checked)} />
          </label>
        </aside>
        {atual !== null && <Chat key={atual} conversaId={atual} aoAbrirCorte={aoAbrirCorte} aoMudarLista={listar} aviso={semChave} />}
      </div>
    </div>
  );
}
