// Regras da conta: a pessoa escreve do jeito dela o que todo corte deve seguir. A IA lê essas regras em
// cada sugestão e o Revisor confere cada corte contra elas. A tela tem três partes: escrever (com a IA
// mostrando como entendeu antes de guardar), a lista com o histórico de cada regra, e a bancada de teste.
import { useEffect, useRef, useState } from 'react';
import type { EntradaRegra } from '../../../shared/esquemas';
import type { AreaDaRegra, CorteEditor, MapaDoQuadro, PainelDeRegras, Regra, RegraEntendida, RigorDaRegra } from '../../../shared/tipos';
import { Icone } from '../ui/icones';
import { Aviso, Resultado, Secao, Tela, type Retorno } from '../ui/Tela';
import { chamar, mensagemDe, useChamada } from '../ui/useChamada';
import { AREAS, MapaDoQuadroDesenho, ResumoDaConferencia, RIGORES, Vereditos } from './regras/Vereditos';
import type { AbaAjustes, IdTela } from './telas';

/** Regras prontas para começar com um clique. A primeira é o caso clássico: texto sobre a webcam. */
const IDEIAS: { texto: string; area: AreaDaRegra; rigor: RigorDaRegra; como: string }[] = [
  {
    texto: 'Nunca colocar texto (gancho, legenda ou emoji) em cima da câmera do streamer, quando o corte tiver câmera',
    area: 'tela',
    rigor: 'trava',
    como: 'Olha os quadros da prévia e o mapa do quadro para ver se algum texto cai na faixa da câmera.',
  },
  { texto: 'O gancho tem no máximo 7 palavras', area: 'gancho', rigor: 'trava', como: 'Conta as palavras do gancho.' },
  { texto: 'Sem palavrão escrito na tela: nem no gancho, nem na legenda', area: 'tela', rigor: 'aviso', como: 'Lê o gancho e a legenda queimada no vídeo.' },
  { texto: 'O corte tem entre 20 e 45 segundos', area: 'corte', rigor: 'aviso', como: 'Compara a duração do corte com a faixa pedida.' },
  { texto: 'A legenda do post termina com uma pergunta', area: 'post', rigor: 'aviso', como: 'Lê a última frase da legenda do post, antes do crédito.' },
  { texto: 'No máximo 5 hashtags por post', area: 'post', rigor: 'trava', como: 'Conta as hashtags do post.' },
];

/** O exemplo do desenho de abertura: o gancho padrão sobe 80 px para dentro da câmera. */
const MAPA_DE_EXEMPLO: MapaDoQuadro = {
  camera: { topo: 0, base: 608 },
  gancho: { topo: 482, base: 688 },
  legenda: { topo: 1330, base: 1548 },
  emoji: null,
};

type Rascunho = Omit<EntradaRegra, 'ativa'> & { ativa: boolean; duvida: string };

const novoRascunho = (r: Partial<Rascunho> & { texto: string }): Rascunho => ({ area: 'geral', rigor: 'aviso', como: '', duvida: '', ativa: true, ...r });

function Escolha<T extends string>({ rotulo, opcoes, valor, aoMudar }: { rotulo: string; opcoes: { id: T; nome: string }[]; valor: T; aoMudar: (id: T) => void }) {
  return (
    <div className="seg" role="group" aria-label={rotulo}>
      {opcoes.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === valor} onClick={() => aoMudar(o.id)}>
          {o.nome}
        </button>
      ))}
    </div>
  );
}

// ---------- Escrever ----------

/**
 * A caixa de escrever. Dois passos: a pessoa escreve do jeito dela; a IA devolve a regra como o Revisor
 * vai ler, com o assunto, o rigor e como confere. Nada é guardado antes de ela ver isso.
 */
function Compositor({
  painel,
  editando,
  aoGuardar,
  aoSairDaEdicao,
}: {
  painel: PainelDeRegras;
  editando: Regra | null;
  aoGuardar: (painel: PainelDeRegras) => void;
  aoSairDaEdicao: () => void;
}) {
  const [texto, setTexto] = useState('');
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [fase, setFase] = useState<'parado' | 'entendendo' | 'guardando'>('parado');
  const [retorno, setRetorno] = useState<Retorno>(null);
  const caixa = useRef<HTMLTextAreaElement>(null);
  const cartao = useRef<HTMLElement>(null);

  // editar uma regra da lista abre o mesmo formulário, já preenchido
  useEffect(() => {
    if (!editando) return;
    setRascunho({ id: editando.id, texto: editando.texto, area: editando.area, rigor: editando.rigor, como: editando.como, ativa: editando.ativa, duvida: '' });
    setRetorno(null);
    cartao.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [editando]);

  // a IA costuma devolver a regra com ponto final: a comparação ignora caixa e pontuação nas pontas
  const simples = (t: string): string => t.toLocaleLowerCase('pt-BR').replace(/^[\s"“”'.!]+|[\s"“”'.!]+$/g, '');
  const jaTem = (t: string): boolean => painel.regras.some((r) => simples(r.texto) === simples(t));
  const ideias = IDEIAS.filter((i) => !jaTem(i.texto));
  const escrito = texto.trim();

  async function entender(): Promise<void> {
    if (escrito.length < 4) return;
    setRetorno(null);
    if (!painel.iaPronta) {
      setRascunho(novoRascunho({ texto: escrito }));
      return;
    }
    setFase('entendendo');
    try {
      const r = await chamar('ia:entenderRegra', { texto: escrito });
      if (r.tipo === 'ok') setRascunho(novoRascunho(r.dados satisfies RegraEntendida));
      else {
        // a IA não respondeu: a regra pode ser guardada como foi escrita
        setRascunho(novoRascunho({ texto: escrito }));
        setRetorno({ tipo: 'erro', texto: `${r.motivo} Você pode guardar a regra como escreveu.` });
      }
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setFase('parado');
    }
  }

  async function guardar(): Promise<void> {
    if (!rascunho) return;
    setFase('guardando');
    setRetorno(null);
    try {
      const { duvida: _duvida, ...entrada } = rascunho;
      aoGuardar(await chamar('regras:gravar', entrada));
      setRetorno({ tipo: 'ok', texto: rascunho.id ? 'Regra atualizada.' : 'Regra guardada. Ela já vale para as próximas sugestões e conferências.' });
      setRascunho(null);
      setTexto('');
      aoSairDaEdicao();
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setFase('parado');
    }
  }

  const voltar = (): void => {
    if (!rascunho?.id) setTexto(rascunho?.texto ?? texto);
    setRascunho(null);
    setRetorno(null);
    aoSairDaEdicao();
    setTimeout(() => caixa.current?.focus(), 0);
  };

  return (
    <section className="cd compositor" aria-label="Escrever uma regra" ref={cartao}>
      {!rascunho ? (
        <>
          <label className="compositor-titulo" htmlFor="regra-nova">
            Escreva uma regra do seu jeito
          </label>
          <textarea
            id="regra-nova"
            ref={caixa}
            className="cp compositor-caixa"
            rows={2}
            maxLength={400}
            value={texto}
            placeholder="Nunca colocar texto em cima da cam do streamer, quando tiver cam"
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void entender();
              }
            }}
          />
          <div className="compositor-pe">
            <span className="lb">
              {painel.iaPronta
                ? 'Antes de guardar, você vê como o Revisor entendeu e como ele vai conferir.'
                : 'Sem a chave da IA, a regra é guardada como você escreveu.'}
            </span>
            <button type="button" className="bt pr" disabled={escrito.length < 4 || fase !== 'parado'} onClick={() => void entender()}>
              {fase === 'entendendo' ? 'Lendo a regra…' : painel.iaPronta ? 'Ver como o Revisor entende' : 'Continuar'}
            </button>
          </div>
          {ideias.length > 0 && (
            <div className="compositor-ideias">
              <span className="lb">Ou comece por uma destas:</span>
              <div className="ideias">
                {ideias.map((i) => (
                  <button key={i.texto} type="button" className="ideia" onClick={() => setRascunho(novoRascunho(i))}>
                    {i.texto}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="entendida">
          <h2 className="compositor-titulo">{rascunho.id ? 'Editar a regra' : painel.iaPronta ? 'Como o Revisor entendeu' : 'Confira antes de guardar'}</h2>
          <textarea
            className="cp entendida-texto"
            aria-label="Texto da regra"
            rows={2}
            maxLength={400}
            value={rascunho.texto}
            onChange={(e) => setRascunho({ ...rascunho, texto: e.target.value })}
          />
          {rascunho.duvida && (
            <p className="aviso entendida-duvida">
              <Icone nome="duvida" tamanho={16} />
              <span>
                {rascunho.duvida} Se for o caso, ajuste o texto acima para tirar a dúvida.
              </span>
            </p>
          )}
          <dl className="entendida-campos">
            <div>
              <dt className="lb">Sobre o quê</dt>
              <dd>
                <select className="cp" aria-label="Assunto da regra" value={rascunho.area} onChange={(e) => setRascunho({ ...rascunho, area: e.target.value as AreaDaRegra })}>
                  {AREAS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nome}
                    </option>
                  ))}
                </select>
                <span className="lb">{AREAS.find((a) => a.id === rascunho.area)?.sobre}</span>
              </dd>
            </div>
            <div>
              <dt className="lb">Quando um corte quebrar a regra</dt>
              <dd>
                <Escolha rotulo="Quando um corte quebrar a regra" opcoes={RIGORES} valor={rascunho.rigor} aoMudar={(rigor) => setRascunho({ ...rascunho, rigor })} />
                <span className="lb">
                  {rascunho.rigor === 'trava'
                    ? 'O corte não vai para o TikTok até você corrigir ou decidir seguir mesmo assim.'
                    : 'O corte pode ser publicado; o aviso aparece no editor.'}
                </span>
              </dd>
            </div>
            {rascunho.como && (
              <div className="entendida-como">
                <dt className="lb">Como o Revisor confere</dt>
                <dd>
                  <Icone nome="revisor" tamanho={18} />
                  <span>{rascunho.como}</span>
                </dd>
              </div>
            )}
          </dl>
          <div className="acoes">
            <button type="button" className="bt pr" disabled={rascunho.texto.trim().length < 4 || fase !== 'parado'} onClick={() => void guardar()}>
              {fase === 'guardando' ? 'Guardando…' : rascunho.id ? 'Salvar mudanças' : 'Guardar regra'}
            </button>
            <button type="button" className="bt" disabled={fase !== 'parado'} onClick={voltar}>
              {rascunho.id ? 'Cancelar' : 'Voltar a escrever'}
            </button>
          </div>
        </div>
      )}
      <Aviso retorno={retorno} />
    </section>
  );
}

// ---------- A lista ----------

const SLOTS = 12;

/** Como a regra se saiu nos últimos cortes conferidos: um ponto por corte, o mais novo à direita. */
function Placar({ regra }: { regra: Regra }) {
  const pontos = [...regra.placar].reverse();
  const cumpridas = pontos.filter((p) => p.situacao === 'cumpre').length;
  const quebradas = pontos.filter((p) => p.situacao === 'quebra').length;
  const frase = !pontos.length
    ? 'Ainda não conferida em nenhum corte'
    : quebradas
      ? `Quebrada em ${quebradas} de ${pontos.length} ${pontos.length === 1 ? 'corte conferido' : 'cortes conferidos'}`
      : `Cumprida ${pontos.length === 1 ? 'no corte conferido' : `nos ${pontos.length} cortes conferidos`}${cumpridas < pontos.length ? ' (alguns sem dar para conferir)' : ''}`;
  return (
    <div className="placar">
      <span className="placar-pontos" aria-hidden="true">
        {Array.from({ length: SLOTS - pontos.length }, (_, i) => (
          <i key={`sem-${i}`} />
        ))}
        {pontos.map((p) => (
          <i key={p.corteId} className={p.situacao} title={`${p.titulo}: ${p.situacao === 'cumpre' ? 'cumpriu' : p.situacao === 'quebra' ? 'quebrou' : 'não deu para conferir'}`} />
        ))}
      </span>
      <span className="lb">{frase}</span>
    </div>
  );
}

function LinhaDaRegra({ regra, ocupado, aoMudar, aoEditar, aoApagar }: { regra: Regra; ocupado: boolean; aoMudar: (parcial: Partial<EntradaRegra>) => void; aoEditar: () => void; aoApagar: () => void }) {
  const [confirmando, setConfirmando] = useState(false);
  return (
    <li className={regra.ativa ? 'regra' : 'regra desligada'}>
      <input
        type="checkbox"
        className="interruptor"
        checked={regra.ativa}
        disabled={ocupado}
        aria-label={`Regra ligada: ${regra.texto}`}
        onChange={(e) => aoMudar({ ativa: e.target.checked })}
      />
      <div className="regra-corpo">
        <p className="regra-texto">{regra.texto}</p>
        {regra.como && <p className="lb">{regra.como}</p>}
        <Placar regra={regra} />
      </div>
      <div className="regra-lado">
        <button
          type="button"
          className={regra.rigor === 'trava' ? 'rigor trava' : 'rigor'}
          disabled={ocupado}
          aria-label={`${regra.rigor === 'trava' ? 'Segura a publicação' : 'Só avisa'}. Clique para trocar.`}
          title="Clique para trocar"
          onClick={() => aoMudar({ rigor: regra.rigor === 'trava' ? 'aviso' : 'trava' })}
        >
          <Icone nome={regra.rigor === 'trava' ? 'trava' : 'alerta'} tamanho={14} traco={2.2} />
          {regra.rigor === 'trava' ? 'Segura a publicação' : 'Só avisa'}
        </button>
        <div className="acoes">
          {confirmando ? (
            <>
              <button type="button" className="bt pq per" disabled={ocupado} onClick={aoApagar}>
                Apagar
              </button>
              <button type="button" className="bt pq" onClick={() => setConfirmando(false)}>
                Manter
              </button>
            </>
          ) : (
            <>
              <button type="button" className="bt pq txt" onClick={aoEditar}>
                Editar
              </button>
              <button type="button" className="bt pq txt per" onClick={() => setConfirmando(true)} aria-label={`Apagar a regra: ${regra.texto}`}>
                Apagar
              </button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

// ---------- Bancada de teste ----------

/** Escolhe um corte e mostra o que o Revisor diz dele com as regras de agora. */
function Bancada({ painel, aoAbrirCorte, aoConferir }: { painel: PainelDeRegras; aoAbrirCorte: (id: number) => void; aoConferir: () => void }) {
  const [cortes] = useChamada('cortes:listar');
  const [corteId, setCorteId] = useState<number | null>(null);
  const [corte, setCorte] = useState<CorteEditor | null>(null);
  const [conferindo, setConferindo] = useState(false);
  const [retorno, setRetorno] = useState<Retorno>(null);
  const editaveis = cortes.estado === 'pronto' ? cortes.dados.filter((c) => c.editavel).slice(0, 40) : [];
  const primeiro = editaveis[0]?.id ?? null;
  const escolhido = corteId ?? primeiro;
  const ligadas = painel.regras.filter((r) => r.ativa).length;

  useEffect(() => {
    if (escolhido === null) return;
    let ativo = true;
    setRetorno(null);
    chamar('cortes:abrir', escolhido).then(
      (c) => ativo && setCorte(c),
      () => ativo && setCorte(null),
    );
    return () => {
      ativo = false;
    };
  }, [escolhido]);

  async function conferir(): Promise<void> {
    if (escolhido === null) return;
    setConferindo(true);
    setRetorno(null);
    try {
      const r = await chamar('regras:conferir', { corteId: escolhido, forcar: true });
      if (r.tipo === 'ok') {
        setCorte(r.dados);
        setRetorno(r.aviso ? { tipo: 'ok', texto: r.aviso } : null);
        aoConferir();
      } else setRetorno({ tipo: 'erro', texto: r.motivo });
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setConferindo(false);
    }
  }

  const conferencia = corte && corte.id === escolhido ? corte.regras : null;
  const mapa = corte && corte.id === escolhido ? (corte.previa?.mapa ?? null) : null;

  return (
    <Secao titulo="Bancada de teste" nota="Mudou ou escreveu uma regra? Passe um corte que você conhece por aqui e veja se o Revisor julga como você julgaria.">
      <div className="cd bancada">
        {cortes.estado === 'pronto' && !editaveis.length ? (
          <p className="lb bancada-vazia">Quando houver um corte no editor, ele aparece aqui para testar as regras.</p>
        ) : (
          <>
            <div className="bancada-topo">
              <select className="cp" aria-label="Corte para testar" value={escolhido ?? ''} onChange={(e) => setCorteId(Number(e.target.value))}>
                {editaveis.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.titulo || c.nome}
                  </option>
                ))}
              </select>
              <button type="button" className="bt pr" disabled={conferindo || escolhido === null || !ligadas || !painel.iaPronta} onClick={() => void conferir()}>
                <Icone nome="revisor" tamanho={18} />
                {conferindo ? 'O Revisor está olhando…' : 'Conferir este corte'}
              </button>
            </div>
            {!ligadas && <p className="lb bancada-vazia">Ligue ou escreva uma regra para testar.</p>}
            {ligadas > 0 && !painel.iaPronta && <p className="lb bancada-vazia">O Revisor precisa da chave da IA para conferir.</p>}
            <Aviso retorno={retorno} />
            {conferencia && (
              <div className={conferindo ? 'bancada-resultado esperando' : 'bancada-resultado'}>
                {mapa && <MapaDoQuadroDesenho mapa={mapa} nota="Como saiu na prévia" />}
                <div className="bancada-vereditos">
                  <ResumoDaConferencia conferencia={conferencia} />
                  {conferencia.desatualizada && <p className="lb">O corte ou as regras mudaram depois desta conferência. Confira de novo para ver o resultado de agora.</p>}
                  <Vereditos conferencia={conferencia} />
                  <div className="acoes">
                    <button type="button" className="bt pq" onClick={() => escolhido !== null && aoAbrirCorte(escolhido)}>
                      Abrir no editor
                      <Icone nome="ir" tamanho={16} />
                    </button>
                  </div>
                </div>
              </div>
            )}
            {!conferencia && ligadas > 0 && painel.iaPronta && !conferindo && <p className="lb bancada-vazia">Este corte ainda não foi conferido.</p>}
          </>
        )}
      </div>
    </Secao>
  );
}

// ---------- Como funciona (só enquanto não há regra) ----------

function ComoFunciona() {
  return (
    <section className="cd como-funciona" aria-label="Como as regras funcionam">
      <MapaDoQuadroDesenho mapa={MAPA_DE_EXEMPLO} nota="Um exemplo: é assim que o Revisor enxerga o quadro" />
      <ol>
        <li>
          <strong>Você escreve a regra uma vez</strong>
          <span className="lb">Em português, do jeito que você fala. Vale para a conta inteira.</span>
        </li>
        <li>
          <strong>A IA passa a seguir</strong>
          <span className="lb">Ganchos, legendas, posts, momentos e o Assistente leem as regras antes de sugerir qualquer coisa.</span>
        </li>
        <li>
          <strong>O Revisor confere cada prévia</strong>
          <span className="lb">Ele olha o vídeo pronto e o mapa do quadro, diz o que quebrou e oferece a correção com um clique.</span>
        </li>
        <li>
          <strong>Regra que segura não deixa passar</strong>
          <span className="lb">O corte só vai para o TikTok depois de corrigido, ou se você decidir seguir mesmo assim.</span>
        </li>
      </ol>
    </section>
  );
}

// ---------- A tela ----------

export function Regras({ aoAbrirCorte, aoIrPara }: { aoAbrirCorte: (id: number) => void; aoIrPara: (tela: IdTela, aba?: AbaAjustes) => void }) {
  const [chamada, refazer, definir] = useChamada('regras:abrir');
  const [editando, setEditando] = useState<Regra | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [retorno, setRetorno] = useState<Retorno>(null);

  async function agir(acao: () => Promise<PainelDeRegras>): Promise<void> {
    setOcupado(true);
    setRetorno(null);
    try {
      definir(await acao());
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Tela classe="tela-regras" titulo="Regras" subtitulo="O que todo corte da conta deve seguir. A IA lê antes de sugerir; o Revisor confere antes de publicar.">
      <Resultado chamada={chamada}>
        {(painel) => {
          const ligadas = painel.regras.filter((r) => r.ativa).length;
          const grupos = AREAS.map((a) => ({ ...a, regras: painel.regras.filter((r) => r.area === a.id) })).filter((g) => g.regras.length);
          const mudar = (regra: Regra, parcial: Partial<EntradaRegra>): Promise<void> =>
            agir(() => chamar('regras:gravar', { id: regra.id, texto: regra.texto, area: regra.area, rigor: regra.rigor, ativa: regra.ativa, como: regra.como, ...parcial }));
          return (
            <>
              {!painel.iaPronta && (
                <div className="aviso aviso-acao">
                  <span>Sem a chave da IA, as regras ficam guardadas, mas ninguém as segue nem confere.</span>
                  <button type="button" className="bt pq" onClick={() => aoIrPara('ajustes', 'ia')}>
                    Guardar a chave
                  </button>
                </div>
              )}
              <div className="regras-colunas">
                <div className="regras-principal">
                  <Compositor painel={painel} editando={editando} aoGuardar={definir} aoSairDaEdicao={() => setEditando(null)} />
                  <Aviso retorno={retorno} />

                  {!painel.regras.length && <ComoFunciona />}

                  {grupos.map((g) => (
                    <Secao key={g.id} titulo={g.nome}>
                      <ul className="cd regras-lista">
                        {g.regras.map((r) => (
                          <LinhaDaRegra
                            key={r.id}
                            regra={r}
                            ocupado={ocupado}
                            aoMudar={(parcial) => void mudar(r, parcial)}
                            aoEditar={() => setEditando(r)}
                            aoApagar={() => void agir(() => chamar('regras:remover', r.id))}
                          />
                        ))}
                      </ul>
                    </Secao>
                  ))}
                </div>

                {painel.regras.length > 0 && (
                  <div className="regras-lateral">
                    <Secao titulo="O Revisor">
                      <div className="cd">
                        <label className="rw revisor-auto">
                          <span className="rw-texto">
                            <strong>Conferir sozinho depois de cada prévia</strong>
                            <span className="lb">
                              {ligadas === 1 ? '1 regra ligada' : `${ligadas} regras ligadas`}. Cada conferência é uma chamada à IA, com seis quadros do corte.
                            </span>
                          </span>
                          <input
                            type="checkbox"
                            className="interruptor"
                            checked={painel.automatica}
                            disabled={ocupado}
                            onChange={(e) => void agir(() => chamar('regras:automatica', { ligada: e.target.checked }))}
                          />
                        </label>
                      </div>
                    </Secao>
                    <Bancada painel={painel} aoAbrirCorte={aoAbrirCorte} aoConferir={refazer} />
                  </div>
                )}
              </div>
            </>
          );
        }}
      </Resultado>
    </Tela>
  );
}
