import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { QuadroDaFonte } from '../../../../shared/ipc';
import type { CorteEditor, EdicaoCorte, LayoutCorte, ModoEnfase, ModoLegenda, PainelDeRegras, PontoEnfase, PosicaoDoGancho, RetanguloCamera, Trecho, Veredito } from '../../../../shared/tipos';
import { Andamento } from '../../ui/Andamento';
import { Icone } from '../../ui/icones';
import { Aviso, Campo, Resultado, Tela, type Retorno } from '../../ui/Tela';
import { fmtDuracao, fmtQuando, fmtTempo, lerTempo } from '../../ui/tempo';
import { chamar, mensagemDe, useChamada, type Chamada } from '../../ui/useChamada';
import { conhecerTarefa, emAndamento, useAoTerminar, useTarefaDe } from '../../ui/useTarefas';
import { MapaDoQuadroDesenho, ResumoDaConferencia, Vereditos } from '../regras/Vereditos';
import { AjudaDaIa } from './AjudaDaIa';

const LAYOUTS: { id: LayoutCorte; nome: string; ajuda: string }[] = [
  { id: 'split', nome: 'Webcam + jogo', ajuda: 'A webcam do streamer em cima e o jogo embaixo.' },
  { id: 'blur', nome: 'Fundo desfocado', ajuda: 'O vídeo inteiro no meio, com o próprio vídeo desfocado atrás.' },
  { id: 'crop', nome: 'Só o jogo', ajuda: 'Recorta a faixa vertical do jogo que você escolher.' },
  { id: 'fit', nome: 'Barras', ajuda: 'O vídeo inteiro com barras pretas em cima e embaixo.' },
  { id: 'auto', nome: 'Automático', ajuda: 'Fundo desfocado para vídeo deitado; tela cheia para vídeo em pé.' },
];

type Aba = 'fonte' | 'previa' | 'final';
type Mudar = (parcial: Partial<EdicaoCorte>) => void;

const duracaoDe = (trechos: Trecho[]): number => trechos.reduce((soma, t) => soma + Math.max(0, t.fim - t.inicio), 0);
const mesmaCamera = (a: RetanguloCamera | null, b: RetanguloCamera): boolean => !!a && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

// ---------- Peças ----------

/** Campo de tempo: aceita "7:34:31", "2:05,5" ou segundos; só confirma um tempo válido. */
function CampoTempo({ valor, rotulo, aoMudar }: { valor: number; rotulo: string; aoMudar: (segundos: number) => void }) {
  const [texto, setTexto] = useState(fmtTempo(valor));
  const [invalido, setInvalido] = useState(false);
  useEffect(() => {
    setTexto(fmtTempo(valor));
    setInvalido(false);
  }, [valor]);
  const confirmar = (): void => {
    const lido = lerTempo(texto);
    if (lido === null) return setInvalido(true);
    setInvalido(false);
    if (Math.abs(lido - valor) > 0.001) aoMudar(lido);
    else setTexto(fmtTempo(valor));
  };
  return (
    <input
      className="cp mono tn"
      aria-label={rotulo}
      aria-invalid={invalido || undefined}
      value={texto}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={confirmar}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      spellCheck={false}
    />
  );
}

function Segmentos<T extends string>({ rotulo, opcoes, valor, aoMudar }: { rotulo: string; opcoes: { id: T; nome: string }[]; valor: T; aoMudar: (id: T) => void }) {
  return (
    <div className="seg seg-quebra" role="group" aria-label={rotulo}>
      {opcoes.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === valor} onClick={() => aoMudar(o.id)}>
          {o.nome}
        </button>
      ))}
    </div>
  );
}

function Cartao({ titulo, nota, acoes, children }: { titulo: string; nota?: ReactNode; acoes?: ReactNode; children: ReactNode }) {
  return (
    <section className="cd" aria-label={titulo}>
      <div className="cartao-topo">
        <h2>{titulo}</h2>
        {acoes}
      </div>
      {children}
      {nota && <p className="lb cartao-nota">{nota}</p>}
    </section>
  );
}

/** Tira o corte da limpeza de espaço. Vale na hora, sem passar pelo salvamento da edição. */
function ManterSempre({ corte }: { corte: CorteEditor }) {
  const [manter, setManter] = useState(corte.manter);
  function mudar(valor: boolean): void {
    setManter(valor);
    chamar('limpeza:manter', { corteId: corte.id, manter: valor }).catch(() => setManter(!valor));
  }
  return (
    <label className="marca-caixa">
      <input type="checkbox" checked={manter} onChange={(e) => mudar(e.target.checked)} /> Manter sempre o vídeo (a limpeza não apaga)
    </label>
  );
}

// ---------- Player ----------

function Palco({
  corte,
  aba,
  setAba,
  video,
  aoTempo,
}: {
  corte: CorteEditor;
  aba: Aba;
  setAba: (aba: Aba) => void;
  video: React.RefObject<HTMLVideoElement | null>;
  aoTempo: (t: number) => void;
}) {
  const [naoToca, setNaoToca] = useState(false);
  const [zonas, setZonas] = useState(true);
  const [comDublagem, setComDublagem] = useState(true);
  const dublado = aba === 'final' && comDublagem && corte.dublagem?.video ? corte.dublagem.video : null;
  const noPalco = dublado ?? (aba === 'previa' ? corte.previa?.video : corte.video) ?? null;
  const abas: { id: Aba; nome: string }[] = [
    { id: 'fonte', nome: 'Vídeo original' },
    { id: 'previa', nome: corte.previa?.desatualizada ? 'Prévia (antiga)' : 'Prévia' },
    { id: 'final', nome: 'Corte pronto' },
  ];
  return (
    <section className="cd palco-cartao" aria-label="Vídeo">
      <div className="palco-topo">
        <Segmentos rotulo="O que mostrar" opcoes={abas} valor={aba} aoMudar={setAba} />
        {aba !== 'fonte' && (
          <label className="lb marca-caixa">
            <input type="checkbox" checked={zonas} onChange={(e) => setZonas(e.target.checked)} /> Área coberta pelo TikTok
          </label>
        )}
        {aba === 'final' && corte.dublagem?.video && (
          <label className="lb marca-caixa">
            <input type="checkbox" checked={comDublagem} onChange={(e) => setComDublagem(e.target.checked)} /> Com a dublagem
          </label>
        )}
      </div>

      {aba === 'fonte' &&
        (corte.fonte?.video && !naoToca ? (
          <video
            ref={video}
            className="palco-fonte"
            src={corte.fonte.video}
            controls
            preload="metadata"
            onTimeUpdate={(e) => aoTempo(e.currentTarget.currentTime)}
            onSeeked={(e) => aoTempo(e.currentTarget.currentTime)}
            onError={() => setNaoToca(true)}
          />
        ) : (
          <p className="aviso">
            {corte.fonte?.existe === false
              ? corte.fonte.apagadaEm
                ? `O vídeo original saiu na limpeza de ${fmtQuando(corte.fonte.apagadaEm)}. Para mudar este corte, baixe o vídeo de novo em Momentos.`
                : `O vídeo saiu do lugar: ${corte.fonte.caminho ?? ''}`
              : 'Este formato não toca dentro do app. Os tempos dos trechos e a prévia continuam funcionando: digite os tempos e renderize a prévia.'}
          </p>
        ))}

      {aba !== 'fonte' && (
        <div className="palco-vertical">
          {noPalco ? (
            <div className="palco-quadro">
              <video key={noPalco} src={noPalco} controls loop />
              {zonas && (
                <>
                  <span className="zona zona-lado" aria-hidden="true" />
                  <span className="zona zona-pe" aria-hidden="true" />
                </>
              )}
            </div>
          ) : (
            <p className="lb palco-vazio">
              {aba === 'previa'
                ? 'Ainda não há prévia. Ela é um render de verdade, em tamanho menor: o que aparece nela é o que sai no corte.'
                : corte.videoApagadoEm
                  ? `O vídeo saiu na limpeza de ${fmtQuando(corte.videoApagadoEm)}. Se o original ainda existir, renderize de novo.`
                  : 'O corte ainda não foi renderizado.'}
            </p>
          )}
          {aba === 'previa' && corte.previa && (
            <p className="lb">
              Prévia de {fmtQuando(corte.previa.feitaEm)} · {fmtDuracao(corte.previa.duracao)} · {corte.previa.layout}
              {corte.previa.desatualizada ? ' · a edição mudou depois dela' : ''}
            </p>
          )}
          {aba === 'final' && corte.video && corte.renderDesatualizado && <p className="lb">A edição mudou depois deste render.</p>}
        </div>
      )}
    </section>
  );
}

// ---------- Trechos ----------

function Trechos({ edicao, mudar, tempo, irPara, duracaoDaFonte }: { edicao: EdicaoCorte; mudar: Mudar; tempo: number; irPara: (t: number) => void; duracaoDaFonte: number | null }) {
  const trechos = edicao.trechos;
  const limite = duracaoDaFonte ?? Number.MAX_SAFE_INTEGER;
  const trocar = (i: number, parcial: Partial<Trecho>): void => mudar({ trechos: trechos.map((t, j) => (j === i ? { ...t, ...parcial } : t)) });
  const novo = (): void => {
    const inicio = Math.min(Math.max(0, Math.round(tempo * 10) / 10), Math.max(0, limite - 1));
    mudar({ trechos: [...trechos, { inicio, fim: Math.min(inicio + 15, limite) }].sort((a, b) => a.inicio - b.inicio) });
  };
  const total = duracaoDe(trechos);
  const bruto = trechos.length ? (trechos[trechos.length - 1]?.fim ?? 0) - (trechos[0]?.inicio ?? 0) : 0;
  const problemas = trechos.some((t) => t.fim <= t.inicio)
    ? 'Em algum trecho o fim vem antes do início.'
    : trechos.some((t, i) => i > 0 && t.inicio < (trechos[i - 1]?.fim ?? 0))
      ? 'Há trechos que se sobrepõem.'
      : null;

  return (
    <Cartao
      titulo="Trechos"
      acoes={
        <button type="button" className="bt pq" onClick={novo}>
          <Icone nome="mais" />
          Trecho em {fmtTempo(tempo, 0)}
        </button>
      }
      nota={
        trechos.length > 1
          ? `${fmtDuracao(bruto)} brutos, ${fmtDuracao(Math.max(0, bruto - total))} de tempo morto fora. O corte fica com ${fmtDuracao(total)}.`
          : trechos.length === 1
            ? `O corte fica com ${fmtDuracao(total)}. Mais de um trecho pula o tempo morto entre as falas.`
            : 'Ache o momento no vídeo original e marque onde o corte começa e termina.'
      }
    >
      {trechos.map((t, i) => (
        <div className="kv trecho" key={i}>
          <div className="trecho-linha">
            <span className="trecho-n tn">{i + 1}</span>
            <CampoTempo rotulo={`Início do trecho ${i + 1}`} valor={t.inicio} aoMudar={(v) => trocar(i, { inicio: v })} />
            <span className="lb">até</span>
            <CampoTempo rotulo={`Fim do trecho ${i + 1}`} valor={t.fim} aoMudar={(v) => trocar(i, { fim: v })} />
            <span className="lb tn trecho-dur">{fmtDuracao(Math.max(0, t.fim - t.inicio))}</span>
          </div>
          <div className="acoes">
            <button type="button" className="bt pq txt" onClick={() => irPara(t.inicio)}>
              Ver
            </button>
            <button type="button" className="bt pq txt" onClick={() => trocar(i, { inicio: Math.round(tempo * 10) / 10 })}>
              Começa aqui
            </button>
            <button type="button" className="bt pq txt" onClick={() => trocar(i, { fim: Math.round(tempo * 10) / 10 })}>
              Termina aqui
            </button>
            <button type="button" className="bt pq txt per" onClick={() => mudar({ trechos: trechos.filter((_, j) => j !== i) })} aria-label={`Remover o trecho ${i + 1}`}>
              Remover
            </button>
          </div>
        </div>
      ))}
      {problemas && (
        <p className="erro cartao-nota" role="alert">
          {problemas}
        </p>
      )}
    </Cartao>
  );
}

// ---------- Enquadramento ----------

function Enquadramento({ corte, edicao, mudar, tempo }: { corte: CorteEditor; edicao: EdicaoCorte; mudar: Mudar; tempo: number }) {
  const [quadro, setQuadro] = useState<QuadroDaFonte | null>(null);
  const [retorno, setRetorno] = useState<Retorno>(null);
  const [carregando, setCarregando] = useState(false);
  const layout = LAYOUTS.find((l) => l.id === edicao.layout);
  const cam = edicao.camera;
  const perfil = corte.cameras.find((c) => mesmaCamera(cam, c));
  const vertical = (corte.fonte?.altura ?? 0) > (corte.fonte?.largura ?? 0);
  const ref = quadro ?? { largura: vertical ? 1080 : 1920, altura: vertical ? 1920 : 1080 };

  async function verQuadro(): Promise<void> {
    if (!corte.fonte) return;
    setCarregando(true);
    setRetorno(null);
    try {
      setQuadro(await chamar('fontes:quadro', { fonteId: corte.fonte.id, t: tempo || edicao.trechos[0]?.inicio || 0 }));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setCarregando(false);
    }
  }

  const numero = (campo: keyof RetanguloCamera, rotulo: string) => (
    <label>
      <span className="lb">{rotulo}</span>
      <input
        className="cp tn"
        type="number"
        min={0}
        value={cam?.[campo] ?? 0}
        onChange={(e) => mudar({ camera: { ...(cam ?? { x: 0, y: 0, w: 480, h: 270 }), [campo]: Math.max(0, Math.round(Number(e.target.value) || 0)) } })}
      />
    </label>
  );
  const pct = (valor: number, total: number): string => `${Math.min(100, (valor / total) * 100).toFixed(2)}%`;

  return (
    <Cartao titulo="Enquadramento" nota={layout?.ajuda}>
      <div className="kv">
        <Segmentos rotulo="Enquadramento" opcoes={LAYOUTS} valor={edicao.layout} aoMudar={(id) => mudar({ layout: id })} />
      </div>

      {edicao.layout === 'split' && (
        <>
          <Campo
            rotulo="Onde está a webcam"
            id="ed-camera"
            ajuda={
              corte.cameras.length
                ? `Posições salvas no perfil de ${corte.criador ?? 'criador'}. Se a câmera mudou de lugar nesta live, ajuste os números abaixo.`
                : 'Este criador ainda não tem posição de câmera salva. Ajuste os números olhando o quadro; para reaproveitar depois, salve em Criadores.'
            }
          >
            <select
              className="cp"
              id="ed-camera"
              value={perfil ? String(perfil.id) : 'outra'}
              onChange={(e) => {
                const escolhido = corte.cameras.find((c) => String(c.id) === e.target.value);
                if (escolhido) mudar({ camera: { x: escolhido.x, y: escolhido.y, w: escolhido.w, h: escolhido.h } });
              }}
            >
              {corte.cameras.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome} · {c.x}, {c.y} · {c.w} × {c.h}
                </option>
              ))}
              <option value="outra">Outra posição</option>
            </select>
          </Campo>
          <div className="kv">
            <div className="cp-num">
              {numero('x', 'Esquerda')}
              {numero('y', 'Topo')}
              {numero('w', 'Largura')}
              {numero('h', 'Altura')}
            </div>
            <div className="quadro" style={{ aspectRatio: `${ref.largura} / ${ref.altura}` }} role="img" aria-label="Posição da webcam no quadro do vídeo">
              {quadro ? <img src={quadro.endereco} alt="" /> : <span className="quadro-rotulo">quadro de {ref.largura} × {ref.altura}</span>}
              {cam && (
                <div className="quadro-cam pr" style={{ left: pct(cam.x, ref.largura), top: pct(cam.y, ref.altura), width: pct(cam.w, ref.largura), height: pct(cam.h, ref.altura) }}>
                  webcam
                </div>
              )}
            </div>
            <div className="acoes">
              <button type="button" className="bt pq" disabled={carregando} onClick={() => void verQuadro()}>
                {carregando ? 'Buscando o quadro…' : `Ver o quadro em ${fmtTempo(tempo || edicao.trechos[0]?.inicio || 0, 0)}`}
              </button>
              <AjudaDaIa.Camera corte={corte} tempo={tempo || edicao.trechos[0]?.inicio || 0} aoAchar={(camera, q) => { mudar({ camera }); setQuadro(q); }} />
            </div>
            <Aviso retorno={retorno} />
          </div>
        </>
      )}

      {(edicao.layout === 'split' || edicao.layout === 'crop') && (
        <Campo rotulo="Faixa do jogo que aparece" id="ed-x" ajuda="Esquerda, centro ou direita do quadro original.">
          <input id="ed-x" type="range" min={0} max={1} step={0.05} value={edicao.x} onChange={(e) => mudar({ x: Number(e.target.value) })} />
        </Campo>
      )}
      {edicao.layout === 'blur' && (
        <Campo rotulo="Zoom do vídeo" id="ed-zoom" ajuda="Acima de 1, o vídeo cresce e as laterais saem do quadro.">
          <input id="ed-zoom" type="range" min={1} max={2} step={0.05} value={edicao.zoom} onChange={(e) => mudar({ zoom: Number(e.target.value) })} />
        </Campo>
      )}
    </Cartao>
  );
}

// ---------- Gancho, legenda, ênfase ----------

const POSICOES_DO_GANCHO: { id: PosicaoDoGancho; nome: string }[] = [
  { id: 'padrao', nome: 'Sobre a emenda' },
  { id: 'jogo', nome: 'Abaixo da câmera' },
];

function Gancho({ corte, edicao, mudar }: { corte: CorteEditor; edicao: EdicaoCorte; mudar: Mudar }) {
  const palavras = edicao.gancho.trim() ? edicao.gancho.trim().split(/\s+/).length : 0;
  return (
    <Cartao titulo="Gancho na tela">
      <Campo
        rotulo="Texto"
        id="ed-gancho"
        ajuda={`${palavras} ${palavras === 1 ? 'palavra' : 'palavras'} · até 7 costuma caber em duas linhas · sai em maiúsculas`}
      >
        <input className="cp" id="ed-gancho" value={edicao.gancho} maxLength={120} onChange={(e) => mudar({ gancho: e.target.value })} placeholder="ELE SÓ PEDIU UMA BIKE" />
      </Campo>
      <AjudaDaIa.Gancho corte={corte} aoEscolher={(gancho) => mudar({ gancho })} />
      <Campo rotulo="Fica na tela por" id="ed-gancho-seg" ajuda="0 = o corte inteiro.">
        <div className="cp-linha">
          <input
            className="cp tn"
            id="ed-gancho-seg"
            type="number"
            min={0}
            max={600}
            step={0.5}
            style={{ maxWidth: 120 }}
            value={edicao.ganchoSegundos}
            onChange={(e) => mudar({ ganchoSegundos: Math.max(0, Number(e.target.value) || 0) })}
          />
          <span className="lb">segundos</span>
        </div>
      </Campo>
      {edicao.layout === 'split' && (
        <div className="kv">
          <span className="lb">Onde fica</span>
          <Segmentos rotulo="Posição do gancho" opcoes={POSICOES_DO_GANCHO} valor={edicao.ganchoPosicao} aoMudar={(ganchoPosicao) => mudar({ ganchoPosicao })} />
          <span className="lb">
            {edicao.ganchoPosicao === 'jogo'
              ? 'O gancho fica todo sobre o jogo, logo abaixo da webcam.'
              : 'O gancho fica na divisa entre a webcam e o jogo: a parte de cima dele cobre a base da webcam.'}
          </span>
        </div>
      )}
    </Cartao>
  );
}

const MODOS_LEGENDA: { id: ModoLegenda; nome: string }[] = [
  { id: 'nenhuma', nome: 'Sem legenda' },
  { id: 'transcrever', nome: 'Palavra a palavra' },
  { id: 'texto', nome: 'Texto revisado' },
  { id: 'arquivo', nome: 'Arquivo' },
];

function Legenda({ corte, edicao, mudar }: { corte: CorteEditor; edicao: EdicaoCorte; mudar: Mudar }) {
  const legenda = edicao.legenda;
  const daPrevia = corte.previa?.legendaSrt ?? '';
  const falaPortugues = /^pt/i.test(corte.idioma);
  const trocar = (parcial: Partial<EdicaoCorte['legenda']>): void => mudar({ legenda: { ...legenda, ...parcial } });

  async function procurar(): Promise<void> {
    const escolhido = await chamar('sistema:escolher', { tipo: 'arquivo', titulo: 'Arquivo de legenda (.srt, .vtt, .json3)' }).catch(() => null);
    if (escolhido) trocar({ arquivo: escolhido });
  }

  return (
    <Cartao
      titulo="Legenda"
      nota={
        falaPortugues
          ? 'A fala já é em português: sem legenda costuma bastar. Palavrão fica censurado só na escrita.'
          : `A fala é em ${corte.idioma}: transcreva, renderize a prévia e traduza o texto antes do corte final.`
      }
    >
      <div className="kv">
        <Segmentos
          rotulo="Legenda"
          opcoes={MODOS_LEGENDA}
          valor={legenda.modo}
          aoMudar={(modo) => trocar({ modo, texto: modo === 'texto' && !legenda.texto ? daPrevia : legenda.texto })}
        />
        {legenda.modo === 'transcrever' && <span className="lb">O app transcreve a fala dos trechos na primeira prévia e guarda o resultado.</span>}
      </div>
      {legenda.modo === 'arquivo' && (
        <Campo rotulo="Arquivo de legenda" id="ed-legenda-arq" ajuda="Com os tempos do vídeo original (.srt, .vtt ou .json3).">
          <div className="cp-linha">
            <input className="cp mono" id="ed-legenda-arq" value={legenda.arquivo} onChange={(e) => trocar({ arquivo: e.target.value })} spellCheck={false} />
            <button type="button" className="bt pq" onClick={() => void procurar()}>
              Procurar…
            </button>
          </div>
        </Campo>
      )}
      {legenda.modo === 'texto' && (
        <Campo
          rotulo="Texto da legenda"
          id="ed-legenda-txt"
          ajuda="Formato SRT, com os tempos do corte. Corrija nomes e palavras; mantenha as linhas de tempo. Se mudar os trechos, transcreva de novo."
        >
          <textarea className="cp mono" id="ed-legenda-txt" rows={10} value={legenda.texto} onChange={(e) => trocar({ texto: e.target.value })} spellCheck={false} />
        </Campo>
      )}
      {legenda.modo === 'texto' && !legenda.texto && !daPrevia && (
        <p className="aviso cartao-nota">Ainda não há texto: escolha "Palavra a palavra", renderize a prévia e volte aqui para revisar o que saiu.</p>
      )}
      {legenda.modo === 'transcrever' && daPrevia && (
        <div className="kv">
          <span className="lb">A última prévia saiu com legenda. Para corrigir ou traduzir o texto:</span>
          <div className="acoes">
            <button type="button" className="bt pq" onClick={() => trocar({ modo: 'texto', texto: daPrevia })}>
              Revisar o texto
            </button>
          </div>
        </div>
      )}
      {legenda.modo === 'texto' && legenda.texto && <AjudaDaIa.Legenda corte={corte} texto={legenda.texto} aoRevisar={(texto) => trocar({ texto })} />}
    </Cartao>
  );
}

const MODOS_ENFASE: { id: ModoEnfase; nome: string }[] = [
  { id: 'auto', nome: 'Automática' },
  { id: 'manual', nome: 'Escolhida por você' },
  { id: 'nenhuma', nome: 'Sem zoom' },
];

function Enfase({ corte, edicao, mudar }: { corte: CorteEditor; edicao: EdicaoCorte; mudar: Mudar }) {
  const enfase = edicao.enfase;
  const daPrevia = corte.previa?.enfase ?? [];
  const pontos = enfase.pontos;
  const trocar = (i: number, parcial: Partial<PontoEnfase>): void =>
    mudar({ enfase: { ...enfase, pontos: pontos.map((p, j) => (j === i ? { ...p, ...parcial } : p)) } });
  return (
    <Cartao
      titulo="Ênfase"
      nota={
        enfase.modo === 'auto'
          ? 'Zoom seco e emoji nas reações mais fortes da legenda. Sem legenda, não há reação para achar: nada entra.'
          : enfase.modo === 'manual'
            ? 'Tempos contados a partir do começo do corte.'
            : undefined
      }
    >
      <div className="kv">
        <Segmentos rotulo="Ênfase" opcoes={MODOS_ENFASE} valor={enfase.modo} aoMudar={(modo) => mudar({ enfase: { ...enfase, modo } })} />
      </div>
      {enfase.modo === 'auto' && daPrevia.length > 0 && (
        <div className="kv">
          <span className="lb">Na última prévia entraram: {daPrevia.map((p) => `${fmtTempo(p.t)}${p.emoji ? ` ${p.emoji}` : ''}`).join(' · ')}</span>
          <div className="acoes">
            <button type="button" className="bt pq" onClick={() => mudar({ enfase: { modo: 'manual', pontos: daPrevia } })}>
              Ajustar esses pontos
            </button>
          </div>
        </div>
      )}
      {enfase.modo === 'manual' && (
        <>
          {pontos.map((p, i) => (
            <div className="kv" key={i}>
              <div className="trecho-linha">
                <CampoTempo rotulo={`Tempo do zoom ${i + 1}`} valor={p.t} aoMudar={(t) => trocar(i, { t })} />
                <input
                  className="cp"
                  aria-label={`Emoji do zoom ${i + 1}`}
                  placeholder="emoji (opcional)"
                  value={p.emoji ?? ''}
                  maxLength={8}
                  onChange={(e) => trocar(i, { emoji: e.target.value.trim() || null })}
                />
                <button type="button" className="bt pq txt per" onClick={() => mudar({ enfase: { ...enfase, pontos: pontos.filter((_, j) => j !== i) } })}>
                  Remover
                </button>
              </div>
            </div>
          ))}
          <div className="kv">
            <div className="acoes">
              <button type="button" className="bt pq" onClick={() => mudar({ enfase: { ...enfase, pontos: [...pontos, { t: (pontos[pontos.length - 1]?.t ?? 0) + 5, emoji: null }] } })}>
                <Icone nome="mais" />
                Adicionar zoom
              </button>
            </div>
          </div>
        </>
      )}
    </Cartao>
  );
}

// ---------- Post e checklist ----------

type CamposDoPost = { legenda: string; hashtags: string; ia: boolean };

function Post({ corte, post, mudarPost }: { corte: CorteEditor; post: CamposDoPost; mudarPost: (parcial: Partial<CamposDoPost>) => void }) {
  const citado = !!corte.credito && post.legenda.toLowerCase().includes(corte.credito.toLowerCase());
  return (
    <Cartao
      titulo="Post"
      nota={
        corte.credito
          ? citado
            ? `O crédito ${corte.credito} já está na legenda.`
            : `O crédito entra sozinho no fim da legenda: 🎮 ${corte.credito}`
          : corte.direitos === 'ok'
            ? 'Fonte sem crédito definido (gameplay própria não precisa).'
            : undefined
      }
    >
      <Campo rotulo="Legenda do post" id="ed-post-legenda" ajuda={`${post.legenda.length} de 4000 caracteres`}>
        <textarea className="cp" id="ed-post-legenda" rows={4} value={post.legenda} maxLength={4000} onChange={(e) => mudarPost({ legenda: e.target.value })} />
      </Campo>
      <Campo rotulo="Hashtags" id="ed-post-hashtags">
        <input className="cp" id="ed-post-hashtags" value={post.hashtags} maxLength={600} onChange={(e) => mudarPost({ hashtags: e.target.value })} placeholder="#cortes #live" />
      </Campo>
      <AjudaDaIa.Post corte={corte} aoEscolher={(sugestao) => mudarPost(sugestao)} />
      <div className="kv">
        <label className="marca-caixa">
          <input type="checkbox" checked={post.ia} onChange={(e) => mudarPost({ ia: e.target.checked })} /> Marcar como conteúdo gerado por IA (voz dublada, por exemplo)
        </label>
      </div>
    </Cartao>
  );
}

function Dublagem({ corte, edicao, mudar, aoDublar, ocupado }: { corte: CorteEditor; edicao: EdicaoCorte; mudar: Mudar; aoDublar: () => void; ocupado: boolean }) {
  const falaPortugues = /^pt/i.test(corte.idioma);
  if (falaPortugues && !edicao.dublagem && !corte.dublagem) return null;
  const d = corte.dublagem;
  return (
    <Cartao
      titulo="Dublagem"
      nota="A voz é gerada (edge-tts) e o vídeo dublado sai com o rótulo de conteúdo gerado por IA. O som do jogo continua o original."
    >
      <div className="kv">
        <label className="marca-caixa">
          <input type="checkbox" checked={edicao.dublagem} onChange={(e) => mudar({ dublagem: e.target.checked })} /> Dublar em português depois do render
        </label>
        <span className="lb">Troca a voz original por uma voz brasileira, encaixada no tempo de cada fala. A legenda em português do corte é o roteiro da voz.</span>
        {edicao.dublagem && edicao.legenda.modo === 'nenhuma' && <p className="aviso">Sem legenda não há roteiro: escolha uma legenda e traduza para o português.</p>}
      </div>
      {(d || (edicao.dublagem && corte.video)) && (
        <div className="kv">
          {d && (
            <span className="lb">
              Dublado em {fmtQuando(d.feitaEm)}
              {d.desatualizada ? ' · o corte foi renderizado de novo depois: dublar outra vez' : ''}
              {!d.video ? ' · o arquivo dublado não está mais na pasta' : ''}
            </span>
          )}
          {d && d.avisos.length > 0 && (
            <ul className="lb">
              {d.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
          {corte.video && (
            <div className="acoes">
              <button type="button" className="bt pq" disabled={ocupado} onClick={aoDublar}>
                {d ? 'Dublar de novo' : 'Dublar agora'}
              </button>
            </div>
          )}
        </div>
      )}
    </Cartao>
  );
}

/** A linha das regras na lista "Antes de ir para a fila". */
function itemDasRegras(corte: CorteEditor): { ok: boolean; texto: string } {
  const r = corte.regras;
  if (!r) return { ok: false, texto: 'Regras da conta ainda não conferidas neste corte' };
  if (r.desatualizada) return { ok: false, texto: 'O corte mudou depois da conferência das regras' };
  if (r.travas) return { ok: false, texto: r.travas === 1 ? 'Uma regra quebrada segura a publicação' : `${r.travas} regras quebradas seguram a publicação` };
  const avisos = r.vereditos.filter((v) => v.situacao === 'quebra' && !v.dispensada).length;
  return { ok: true, texto: avisos ? 'Regras conferidas: há avisos, mas nada segura a publicação' : 'Regras da conta conferidas' };
}

// ---------- Regras da conta ----------

type Correcao = NonNullable<Veredito['correcao']>;

/** O que o Revisor disse deste corte, com a correção a um clique. */
function RegrasDoCorte({
  corte,
  painel,
  conferindo,
  recado,
  rodando,
  aoConferir,
  aoPrevia,
  aoAplicar,
  aoDispensar,
  aoAbrirRegras,
}: {
  corte: CorteEditor;
  painel: PainelDeRegras;
  conferindo: boolean;
  recado: Retorno;
  rodando: boolean;
  aoConferir: () => void;
  aoPrevia: () => void;
  aoAplicar: (correcao: Correcao) => void;
  aoDispensar: (regraId: number, dispensada: boolean) => void;
  aoAbrirRegras: () => void;
}) {
  const ligadas = painel.regras.filter((r) => r.ativa).length;
  const c = corte.regras;
  if (!ligadas) {
    return (
      <Cartao titulo="Regras da conta">
        <div className="kv">
          <span className="lb">Escreva uma vez o que todo corte deve seguir ("nunca colocar texto em cima da câmera") e o Revisor confere cada prévia por você.</span>
          <div className="acoes">
            <button type="button" className="bt pq" onClick={aoAbrirRegras}>
              Escrever regras
            </button>
          </div>
        </div>
      </Cartao>
    );
  }
  const previaVelha = !corte.previa || corte.previa.desatualizada;
  return (
    <Cartao
      titulo="Regras da conta"
      acoes={
        <button type="button" className="bt pq" disabled={conferindo || !painel.iaPronta} onClick={aoConferir}>
          <Icone nome="revisor" tamanho={16} />
          {conferindo ? 'O Revisor está olhando…' : c ? 'Conferir de novo' : 'Conferir agora'}
        </button>
      }
    >
      <div className={conferindo ? 'kv regras-do-corte esperando' : 'kv regras-do-corte'} aria-busy={conferindo}>
        {!painel.iaPronta && <p className="aviso">O Revisor precisa da chave da IA. Guarde a chave em Ajustes.</p>}
        {painel.iaPronta && !c && !conferindo && (
          <span className="lb">
            O Revisor ainda não olhou este corte. {painel.automatica ? 'Ele confere sozinho quando a prévia fica pronta.' : 'Renderize a prévia e clique em Conferir agora.'}
          </span>
        )}
        {c && (
          <>
            <ResumoDaConferencia conferencia={c} />
            {c.desatualizada && (
              <div className="aviso aviso-acao">
                <span>{previaVelha ? 'O corte mudou depois desta conferência. Renderize a prévia e o Revisor olha de novo.' : 'O post ou as regras mudaram depois desta conferência.'}</span>
                {previaVelha ? (
                  <button type="button" className="bt pq" disabled={rodando} onClick={aoPrevia}>
                    Renderizar prévia
                  </button>
                ) : (
                  <button type="button" className="bt pq" disabled={conferindo || !painel.iaPronta} onClick={aoConferir}>
                    Conferir de novo
                  </button>
                )}
              </div>
            )}
            <div className="conf-corpo">
              {corte.previa?.mapa && <MapaDoQuadroDesenho mapa={corte.previa.mapa} nota={corte.previa.desatualizada ? 'Como saiu na prévia antiga' : 'Como saiu na prévia'} />}
              <Vereditos conferencia={c} aoAplicar={aoAplicar} aoDispensar={aoDispensar} />
            </div>
          </>
        )}
        <Aviso retorno={recado} />
        <div className="acoes">
          <button type="button" className="bt pq txt" onClick={aoAbrirRegras}>
            {ligadas === 1 ? 'Ver a regra da conta' : `Ver as ${ligadas} regras da conta`}
          </button>
        </div>
      </div>
    </Cartao>
  );
}

function Conferencia({ corte, edicao, post, comRegras }: { corte: CorteEditor; edicao: EdicaoCorte; post: CamposDoPost; comRegras: boolean }) {
  const itens: { ok: boolean; texto: string }[] = [
    {
      ok: corte.direitos === 'ok' && (!!corte.credito || corte.criador === 'Gameplay própria'),
      texto:
        corte.direitos !== 'ok'
          ? 'Corte sem criador: sai sem crédito na legenda'
          : corte.credito
            ? `Crédito ${corte.credito} na legenda`
            : corte.criador === 'Gameplay própria'
              ? 'Gameplay própria, sem crédito'
              : `${corte.criador ?? 'O criador'} está sem crédito definido`,
    },
    { ok: !!edicao.gancho.trim(), texto: edicao.gancho.trim() ? 'Gancho escrito' : 'Sem gancho na tela' },
    {
      ok: !!corte.previa && !corte.previa.desatualizada,
      texto: !corte.previa ? 'Prévia ainda não renderizada' : corte.previa.desatualizada ? 'A edição mudou depois da prévia' : 'Prévia confere com a edição',
    },
    { ok: !!post.legenda.trim(), texto: post.legenda.trim() ? 'Legenda do post escrita' : 'Legenda do post vazia' },
    {
      ok: !!corte.video && !corte.renderDesatualizado,
      texto: !corte.video ? 'Corte ainda não renderizado' : corte.renderDesatualizado ? 'A edição mudou depois do render' : 'Corte renderizado, áudio nivelado para o TikTok',
    },
    ...(edicao.dublagem
      ? [
          {
            ok: !!corte.dublagem?.video && !corte.dublagem.desatualizada,
            texto: !corte.dublagem ? 'Dublagem ainda não feita' : corte.dublagem.desatualizada ? 'A dublagem ficou para trás do render' : 'Versão dublada pronta',
          },
        ]
      : []),
    ...(comRegras ? [itemDasRegras(corte)] : []),
  ];
  return (
    <Cartao titulo="Antes de ir para a fila">
      <ul className="conferencia">
        {itens.map((item) => (
          <li key={item.texto} className={item.ok ? 'feito' : undefined}>
            <span className="conferencia-marca" aria-hidden="true">
              {item.ok && <Icone nome="feito" tamanho={12} traco={3.2} />}
            </span>
            <span>
              <span className="so-leitor">{item.ok ? 'Feito: ' : 'Falta: '}</span>
              {item.texto}
            </span>
          </li>
        ))}
      </ul>
    </Cartao>
  );
}

// ---------- A mesa ----------

function Mesa({ inicial, aoVoltar, aoAbrirRegras }: { inicial: CorteEditor; aoVoltar: () => void; aoAbrirRegras: () => void }) {
  const [corte, setCorte] = useState(inicial);
  const [edicao, setEdicao] = useState<EdicaoCorte>(inicial.edicao as EdicaoCorte);
  const [post, setPost] = useState<CamposDoPost>({ legenda: inicial.post.legenda, hashtags: inicial.post.hashtags, ia: inicial.post.ia });
  const [aba, setAba] = useState<Aba>(inicial.fonte?.video ? 'fonte' : inicial.previa ? 'previa' : 'fonte');
  const [tempo, setTempo] = useState(0);
  const [pendente, setPendente] = useState(false);
  const [retorno, setRetorno] = useState<Retorno>(null);
  const video = useRef<HTMLVideoElement | null>(null);

  // ----- gravação automática -----
  const atual = useRef({ edicao, post });
  atual.current = { edicao, post };
  const sujo = useRef(false);
  const relogio = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emCurso = useRef<Promise<unknown> | null>(null);

  const gravar = useCallback(async (): Promise<void> => {
    if (relogio.current) clearTimeout(relogio.current);
    if (emCurso.current) await emCurso.current.catch(() => null);
    if (!sujo.current) return;
    sujo.current = false;
    const { edicao: e, post: p } = atual.current;
    const envio = chamar('cortes:gravar', { id: inicial.id, titulo: e.gancho.trim() || inicial.fonte?.titulo || inicial.nome, edicao: e, post: p }).then(
      (novo) => {
        setCorte(novo);
        setPendente(sujo.current);
      },
      (erro: unknown) => {
        sujo.current = true;
        throw erro;
      },
    );
    emCurso.current = envio;
    try {
      await envio;
    } finally {
      emCurso.current = null;
    }
  }, [inicial]);

  const marcar = useCallback((): void => {
    sujo.current = true;
    setPendente(true);
    if (relogio.current) clearTimeout(relogio.current);
    relogio.current = setTimeout(() => {
      gravar().then(
        () => setRetorno((r) => (r?.tipo === 'erro' ? null : r)),
        (e: unknown) => setRetorno({ tipo: 'erro', texto: `Não consegui salvar: ${mensagemDe(e)}` }),
      );
    }, 600);
  }, [gravar]);

  // ao sair do editor, o que faltava salvar é salvo
  useEffect(
    () => () => {
      void gravar().catch(() => null);
    },
    [gravar],
  );

  const mudar: Mudar = (parcial) => {
    setEdicao((e) => {
      const novo = { ...e, ...parcial };
      // o texto revisado tem os tempos do corte: se os trechos mudam, ele deixa de valer
      if (parcial.trechos && e.legenda.modo === 'texto') novo.legenda = { ...e.legenda, modo: 'transcrever', texto: '' };
      return novo;
    });
    marcar();
  };
  const mudarPost = (parcial: Partial<CamposDoPost>): void => {
    setPost((p) => ({ ...p, ...parcial }));
    marcar();
  };

  // ----- regras da conta -----
  const [painelDeRegras] = useChamada('regras:abrir');
  const regras = painelDeRegras.estado === 'pronto' ? painelDeRegras.dados : null;
  const regrasLigadas = regras ? regras.regras.filter((r) => r.ativa).length : 0;
  const [conferindo, setConferindo] = useState(false);
  const [recadoDasRegras, setRecadoDasRegras] = useState<Retorno>(null);

  const conferir = useCallback(
    async (forcar: boolean): Promise<void> => {
      setConferindo(true);
      setRecadoDasRegras(null);
      try {
        await gravar();
        const r = await chamar('regras:conferir', { corteId: inicial.id, forcar });
        if (r.tipo === 'ok') {
          setCorte(r.dados);
          setRecadoDasRegras(r.aviso ? { tipo: 'ok', texto: r.aviso } : null);
        } else setRecadoDasRegras({ tipo: 'erro', texto: r.motivo });
      } catch (e) {
        setRecadoDasRegras({ tipo: 'erro', texto: mensagemDe(e) });
      } finally {
        setConferindo(false);
      }
    },
    [gravar, inicial.id],
  );

  // o Revisor também confere em segundo plano (depois da prévia, a pedido do Assistente): a tela acompanha
  useEffect(
    () =>
      window.gume?.aoEvento('regras:mudou', ({ corteId }) => {
        if (corteId === inicial.id) void chamar('cortes:abrir', inicial.id).then(setCorte, () => null);
      }),
    [inicial.id],
  );

  const aplicarCorrecao = (c: Correcao): void => {
    if (c.campo === 'gancho') mudar({ gancho: c.valor });
    else if (c.campo === 'ganchoPosicao') mudar({ ganchoPosicao: c.valor === 'jogo' ? 'jogo' : 'padrao' });
    else if (c.campo === 'legendaDoPost') mudarPost({ legenda: c.valor });
    else mudarPost({ hashtags: c.valor });
    const mudaOVideo = c.campo === 'gancho' || c.campo === 'ganchoPosicao';
    setRecadoDasRegras({ tipo: 'ok', texto: mudaOVideo ? 'Correção aplicada. Renderize a prévia para o Revisor olhar de novo.' : 'Correção aplicada no post. Confira de novo para ver o resultado.' });
  };
  const dispensar = (regraId: number, dispensada: boolean): void => {
    chamar('regras:dispensar', { corteId: inicial.id, regraId, dispensada }).then(setCorte, (e: unknown) => setRecadoDasRegras({ tipo: 'erro', texto: mensagemDe(e) }));
  };

  // ----- tarefas deste corte -----
  const tarefa = useTarefaDe(['previa', 'render'], { tipo: 'corte', id: inicial.id });
  useAoTerminar(tarefa, (t) => {
    void chamar('cortes:abrir', inicial.id).then(setCorte, () => null);
    if (t.estado === 'concluida') {
      setAba(t.tipo === 'previa' ? 'previa' : 'final');
      setRetorno({ tipo: 'ok', texto: t.tipo === 'previa' ? 'Prévia pronta.' : 'Corte renderizado.' });
      // a conferência automática já começou no processo principal: este pedido só acompanha a mesma
      if (t.tipo === 'previa' && regras?.automatica && regras.iaPronta && regrasLigadas > 0) void conferir(false);
    } else if (t.estado === 'falhou') {
      setRetorno({ tipo: 'erro', texto: t.erro ?? 'A tarefa falhou.' });
    } else {
      setRetorno({ tipo: 'ok', texto: 'Tarefa cancelada.' });
    }
  });

  const dublagem = useTarefaDe(['dublagem'], { tipo: 'corte', id: inicial.id });
  useAoTerminar(dublagem, (t) => {
    void chamar('cortes:abrir', inicial.id).then(setCorte, () => null);
    if (t.estado === 'concluida') {
      setAba('final');
      setRetorno({ tipo: 'ok', texto: 'Dublagem pronta.' });
    } else if (t.estado === 'falhou') setRetorno({ tipo: 'erro', texto: t.erro ?? 'A dublagem falhou.' });
    else setRetorno({ tipo: 'ok', texto: 'Dublagem cancelada.' });
  });

  async function pedir(canal: 'cortes:previa' | 'cortes:renderizar' | 'cortes:dublar'): Promise<void> {
    setRetorno(null);
    try {
      await gravar();
      conhecerTarefa(await chamar(canal, inicial.id));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  const irPara = (t: number): void => {
    setAba('fonte');
    setTempo(t);
    // o vídeo pode estar sendo montado agora (troca de aba)
    setTimeout(() => {
      if (video.current) video.current.currentTime = t;
    }, 0);
  };

  const rodando = emAndamento(tarefa);
  const total = duracaoDe(edicao.trechos);
  const resumo = [
    corte.criador ?? 'Sem criador',
    edicao.trechos.length ? `${fmtDuracao(total)} · ${edicao.trechos.length} ${edicao.trechos.length === 1 ? 'trecho' : 'trechos'}` : 'sem trechos',
    '1080 × 1920',
    pendente ? 'salvando…' : 'salvo',
  ].join(' · ');

  return (
    <Tela
      titulo={edicao.gancho.trim() || corte.fonte?.titulo || corte.nome}
      sobrelinha={corte.fonte ? corte.fonte.titulo : 'Corte'}
      subtitulo={resumo}
      acoes={
        <>
          <button type="button" className="bt" onClick={aoVoltar}>
            Todos os cortes
          </button>
          <button type="button" className="bt" disabled={rodando} onClick={() => void pedir('cortes:previa')}>
            Renderizar prévia
          </button>
          <button type="button" className="bt pr" disabled={rodando} onClick={() => void pedir('cortes:renderizar')}>
            Renderizar corte
          </button>
        </>
      }
    >
      {tarefa && rodando && <Andamento tarefa={tarefa} />}
      {dublagem && emAndamento(dublagem) && <Andamento tarefa={dublagem} />}
      <Aviso retorno={retorno} />
      {corte.post.status !== 'rascunho' && (
        <p className="aviso">Este corte já foi enviado ao TikTok. Mudar a edição e renderizar de novo não altera o vídeo que está lá.</p>
      )}
      <div className="cols">
        <div className="col-a">
          <Palco corte={corte} aba={aba} setAba={setAba} video={video} aoTempo={setTempo} />
          {regras && (
            <RegrasDoCorte
              corte={corte}
              painel={regras}
              conferindo={conferindo}
              recado={recadoDasRegras}
              rodando={rodando}
              aoConferir={() => void conferir(true)}
              aoPrevia={() => void pedir('cortes:previa')}
              aoAplicar={aplicarCorrecao}
              aoDispensar={dispensar}
              aoAbrirRegras={aoAbrirRegras}
            />
          )}
          <Trechos edicao={edicao} mudar={mudar} tempo={tempo} irPara={irPara} duracaoDaFonte={corte.fonte?.duracao ?? null} />
          <Post corte={corte} post={post} mudarPost={mudarPost} />
        </div>
        <div className="col-b">
          <Enquadramento corte={corte} edicao={edicao} mudar={mudar} tempo={tempo} />
          <Gancho corte={corte} edicao={edicao} mudar={mudar} />
          <Legenda corte={corte} edicao={edicao} mudar={mudar} />
          <Dublagem corte={corte} edicao={edicao} mudar={mudar} ocupado={rodando || emAndamento(dublagem)} aoDublar={() => void pedir('cortes:dublar')} />
          <Enfase corte={corte} edicao={edicao} mudar={mudar} />
          <Cartao titulo="Render">
            <div className="kv">
              <label className="marca-caixa">
                <input type="checkbox" checked={edicao.gpu} onChange={(e) => mudar({ gpu: e.target.checked })} /> Usar a placa de vídeo (NVENC)
              </label>
              <span className="lb">Mais rápido. Desmarque se o render falhar por causa da placa.</span>
              <ManterSempre corte={corte} />
            </div>
          </Cartao>
          <Conferencia corte={corte} edicao={edicao} post={post} comRegras={regrasLigadas > 0} />
        </div>
      </div>
    </Tela>
  );
}

/** Editor de um corte: carrega o corte e abre a mesa. */
export function Editor({ corteId, aoVoltar, aoAbrirRegras }: { corteId: number; aoVoltar: () => void; aoAbrirRegras: () => void }) {
  const [carga, setCarga] = useState<Chamada<CorteEditor>>({ estado: 'carregando' });
  useEffect(() => {
    let ativo = true;
    chamar('cortes:abrir', corteId).then(
      (dados) => ativo && setCarga({ estado: 'pronto', dados }),
      (e: unknown) => ativo && setCarga({ estado: 'erro', mensagem: mensagemDe(e) }),
    );
    return () => {
      ativo = false;
    };
  }, [corteId]);

  if (carga.estado !== 'pronto' || !carga.dados.edicao) {
    return (
      <Tela
        titulo="Corte"
        acoes={
          <button type="button" className="bt" onClick={aoVoltar}>
            Todos os cortes
          </button>
        }
      >
        <Resultado chamada={carga}>{() => <p className="aviso">Esse corte veio da mesa antiga e não tem edição para reabrir.</p>}</Resultado>
      </Tela>
    );
  }
  return <Mesa inicial={carga.dados} aoVoltar={aoVoltar} aoAbrirRegras={aoAbrirRegras} />;
}
