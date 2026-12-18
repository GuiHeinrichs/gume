import { useState } from 'react';
import type { EntradaCamera, EntradaCriador } from '../../../shared/esquemas';
import type { CanalCriador, Criador, PerfilCamera } from '../../../shared/tipos';
import { Icone } from '../ui/icones';
import { Aviso, Campo, Resultado, Tela, type Retorno } from '../ui/Tela';
import { chamar, mensagemDe, useChamada } from '../ui/useChamada';

const IDIOMAS = [
  { id: 'pt-BR', nome: 'Português (não pede legenda)' },
  { id: 'en', nome: 'Inglês (pede legenda traduzida)' },
  { id: 'es', nome: 'Espanhol (pede legenda traduzida)' },
];
const PLATAFORMAS = ['YouTube', 'Twitch', 'TikTok', 'Kick', 'Outra'];

const iniciais = (nome: string): string => (nome === 'Gameplay própria' ? 'Eu' : nome.trim().slice(0, 2));
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

function resumoDoCriador(c: Criador): string {
  if (c.tipo === 'proprio') return 'Gravações suas · não precisa de crédito';
  const credito = c.credito ? `Crédito ${c.credito}` : 'Sem crédito definido';
  return `${credito} · ${c.idioma === 'pt-BR' ? 'fala em português' : 'pede legenda traduzida'}`;
}

function LinhaCriador({ criador, ativo, aoEscolher }: { criador: Criador; ativo: boolean; aoEscolher: () => void }) {
  return (
    <button type="button" className="rw" aria-pressed={ativo} onClick={aoEscolher}>
      <span className={ativo ? 'av on' : 'av'} aria-hidden="true">
        {iniciais(criador.nome)}
      </span>
      <span className="rw-texto">
        <strong>{criador.nome}</strong>
        <span className="lb">{resumoDoCriador(criador)}</span>
      </span>
      <span className="tn lb">{plural(criador.cortes, 'corte', 'cortes')}</span>
      <Icone nome="seta" className="cv" />
    </button>
  );
}

// ---------- Câmeras ----------

const REF = { larguraRef: 1920, alturaRef: 1080 };

function QuadroDasCameras({ cameras }: { cameras: PerfilCamera[] }) {
  const ref = cameras[0] ?? { larguraRef: REF.larguraRef, alturaRef: REF.alturaRef };
  const pct = (valor: number, total: number): string => `${((valor / total) * 100).toFixed(2)}%`;
  return (
    <div className="quadro" style={{ aspectRatio: `${ref.larguraRef} / ${ref.alturaRef}` }} role="img" aria-label="Posições da webcam no quadro da live">
      {cameras.length === 0 && <span className="quadro-rotulo">nenhuma posição salva</span>}
      {cameras.map((c) => (
        <div
          key={c.id}
          className={c.principal ? 'quadro-cam pr' : 'quadro-cam'}
          style={{
            left: pct(c.x, c.larguraRef),
            top: pct(c.y, c.alturaRef),
            width: pct(c.w, c.larguraRef),
            height: pct(c.h, c.alturaRef),
          }}
        >
          {c.nome}
        </div>
      ))}
    </div>
  );
}

type RascunhoCamera = Omit<EntradaCamera, 'criadorId'>;

function EditorDeCamera({
  criadorId,
  camera,
  aoMudar,
  aoFechar,
}: {
  criadorId: number;
  camera: PerfilCamera | null;
  aoMudar: () => void;
  aoFechar: () => void;
}) {
  const [r, setR] = useState<RascunhoCamera>(
    camera
      ? { id: camera.id, nome: camera.nome, x: camera.x, y: camera.y, w: camera.w, h: camera.h, larguraRef: camera.larguraRef, alturaRef: camera.alturaRef, principal: camera.principal }
      : { nome: '', x: 0, y: 0, w: 480, h: 270, ...REF, principal: false },
  );
  const [ocupado, setOcupado] = useState(false);
  const [retorno, setRetorno] = useState<Retorno>(null);
  const base = `camera-${camera?.id ?? 'nova'}`;

  async function agir(acao: () => Promise<unknown>): Promise<void> {
    setOcupado(true);
    setRetorno(null);
    try {
      await acao();
      aoMudar();
      aoFechar();
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
      setOcupado(false);
    }
  }

  const numero = (campo: 'x' | 'y' | 'w' | 'h', rotulo: string) => (
    <label>
      <span className="lb">{rotulo}</span>
      <input
        className="cp tn"
        type="number"
        min={0}
        value={r[campo]}
        onChange={(e) => setR({ ...r, [campo]: Math.round(Number(e.target.value)) })}
      />
    </label>
  );

  return (
    <div className="kv">
      <label className="lb" htmlFor={`${base}-nome`}>
        {camera ? 'Editar posição' : 'Nova posição'}
      </label>
      <input
        id={`${base}-nome`}
        className="cp"
        placeholder="Nome, por exemplo: principal"
        value={r.nome}
        onChange={(e) => setR({ ...r, nome: e.target.value })}
      />
      <div className="cp-num">
        {numero('x', 'Esquerda')}
        {numero('y', 'Topo')}
        {numero('w', 'Largura')}
        {numero('h', 'Altura')}
      </div>
      <span className="lb">
        Em pixels de um quadro de {r.larguraRef} × {r.alturaRef}.
      </span>
      <label className="cp-linha">
        <input type="checkbox" checked={r.principal} onChange={(e) => setR({ ...r, principal: e.target.checked })} />
        <span>Usar como posição principal</span>
      </label>
      <Aviso retorno={retorno} />
      <div className="acoes">
        <button type="button" className="bt pq pr" disabled={ocupado} onClick={() => void agir(() => chamar('cameras:gravar', { ...r, criadorId }))}>
          Salvar posição
        </button>
        <button type="button" className="bt pq" disabled={ocupado} onClick={aoFechar}>
          Cancelar
        </button>
        {camera && (
          <button type="button" className="bt pq per" disabled={ocupado} onClick={() => void agir(() => chamar('cameras:remover', camera.id))}>
            Remover
          </button>
        )}
      </div>
    </div>
  );
}

function Cameras({ criador, aoMudar }: { criador: Criador; aoMudar: () => void }) {
  const [editando, setEditando] = useState<number | 'nova' | null>(null);
  const n = criador.cameras.length;
  return (
    <div className="bloco">
      <h3 className="h2" style={{ fontSize: 17 }}>
        Onde fica a câmera
      </h3>
      <div className="cd">
        <div className="kv">
          <QuadroDasCameras cameras={criador.cameras} />
          <span className="lb">
            {n === 0
              ? 'Sem posição salva, o corte sai só com o jogo.'
              : `${plural(n, 'posição salva', 'posições salvas')}. No corte, você escolhe qual vale para cada trecho.`}
          </span>
        </div>
        {criador.cameras.map((c) =>
          editando === c.id ? (
            <EditorDeCamera key={c.id} criadorId={criador.id} camera={c} aoMudar={aoMudar} aoFechar={() => setEditando(null)} />
          ) : (
            <button type="button" className="rw sp" key={c.id} onClick={() => setEditando(c.id)}>
              <span className="rw-texto">
                <strong>{c.nome}</strong>
                <span className="lb tn">
                  {c.x}, {c.y} · {c.w} × {c.h}
                </span>
              </span>
              {c.principal && <span className="ch y">Principal</span>}
              <Icone nome="seta" className="cv" />
            </button>
          ),
        )}
        {editando === 'nova' ? (
          <EditorDeCamera criadorId={criador.id} camera={null} aoMudar={aoMudar} aoFechar={() => setEditando(null)} />
        ) : (
          <div className="kv">
            <button type="button" className="bt pq" style={{ alignSelf: 'flex-start' }} onClick={() => setEditando('nova')}>
              <Icone nome="mais" />
              Adicionar posição
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Ficha do criador ----------

const VAZIO: EntradaCriador = {
  nome: '',
  status: 'liberado',
  credito: '',
  idioma: 'pt-BR',
  apelidos: [],
  canais: [],
  permissao: '',
  permissaoEm: null,
  comprovante: '',
  notas: '',
};

const paraRascunho = (c: Criador): EntradaCriador => ({
  id: c.id,
  nome: c.nome,
  status: c.status,
  credito: c.credito,
  idioma: c.idioma,
  apelidos: c.apelidos,
  canais: c.canais,
  permissao: c.permissao,
  permissaoEm: c.permissaoEm,
  comprovante: c.comprovante,
  notas: c.notas,
});

function Canais({ canais, aoMudar }: { canais: CanalCriador[]; aoMudar: (novos: CanalCriador[]) => void }) {
  const trocar = (i: number, mudanca: Partial<CanalCriador>): void =>
    aoMudar(canais.map((c, j) => (j === i ? { ...c, ...mudanca } : c)));
  return (
    <div className="kv">
      <span className="lb">Onde ficam as lives e os vídeos</span>
      {canais.map((canal, i) => (
        <div className="cp-linha" key={i}>
          <select
            className="cp"
            style={{ flex: '0 0 124px' }}
            aria-label={`Plataforma do canal ${i + 1}`}
            value={PLATAFORMAS.includes(canal.plataforma) ? canal.plataforma : 'Outra'}
            onChange={(e) => trocar(i, { plataforma: e.target.value })}
          >
            {PLATAFORMAS.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <input
            className="cp"
            aria-label={`Endereço do canal ${i + 1}`}
            placeholder="Endereço do canal"
            value={canal.endereco}
            onChange={(e) => trocar(i, { endereco: e.target.value })}
            spellCheck={false}
          />
          <button type="button" className="bt pq" aria-label={`Remover canal ${i + 1}`} onClick={() => aoMudar(canais.filter((_, j) => j !== i))}>
            Remover
          </button>
        </div>
      ))}
      <button
        type="button"
        className="bt pq"
        style={{ alignSelf: 'flex-start' }}
        onClick={() => aoMudar([...canais, { plataforma: 'YouTube', nome: '', endereco: '', idCanal: '' }])}
      >
        <Icone nome="mais" />
        Adicionar canal
      </button>
      <span className="lb">Ao baixar um link, o canal é ligado ao criador (ou vira um criador novo, com o @ do canal como crédito).</span>
    </div>
  );
}

function Ficha({
  criador,
  aoSalvar,
  aoRemover,
  aoMudar,
}: {
  criador: Criador | null;
  aoSalvar: (salvo: Criador) => void;
  aoRemover: () => void;
  aoMudar: () => void;
}) {
  const [r, setR] = useState<EntradaCriador>(criador ? paraRascunho(criador) : VAZIO);
  const [ocupado, setOcupado] = useState(false);
  const [confirmarRemocao, setConfirmarRemocao] = useState(false);
  const [retorno, setRetorno] = useState<Retorno>(null);

  const proprio = criador?.tipo === 'proprio';
  const mudar = (mudanca: Partial<EntradaCriador>): void => {
    setR({ ...r, ...mudanca });
    setRetorno(null);
  };

  async function salvar(): Promise<void> {
    setOcupado(true);
    try {
      const salvo = await chamar('criadores:gravar', r);
      setR(paraRascunho(salvo));
      setRetorno({ tipo: 'ok', texto: 'Criador salvo.' });
      aoSalvar(salvo);
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setOcupado(false);
    }
  }

  async function remover(): Promise<void> {
    if (!criador) return;
    setOcupado(true);
    try {
      await chamar('criadores:remover', criador.id);
      aoRemover();
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
      setOcupado(false);
    }
  }

  return (
    <section className="col-b" aria-label={criador?.nome ?? 'Novo criador'}>
      <div className="cd cartao-topo">
        <span className="av on gd" aria-hidden="true">
          {iniciais(r.nome || '+')}
        </span>
        <h2>{r.nome || 'Novo criador'}</h2>
      </div>

      {proprio ? (
        <div className="cd">
          <div className="kv">
            <span className="lb">Crédito</span>
            <span>Gravações suas: sem crédito na legenda.</span>
          </div>
          <Campo rotulo="Anotações" id="criador-notas">
            <textarea id="criador-notas" className="cp" value={r.notas} onChange={(e) => mudar({ notas: e.target.value })} />
          </Campo>
        </div>
      ) : (
        <div className="cd">
          <Campo rotulo="Nome" id="criador-nome">
            <input id="criador-nome" className="cp" value={r.nome} onChange={(e) => mudar({ nome: e.target.value })} />
          </Campo>
          <Campo rotulo="Crédito que entra sozinho na legenda" id="criador-credito" ajuda="Aparece depois de 🎮. Use o @ do TikTok quando existir.">
            <input id="criador-credito" className="cp" value={r.credito} onChange={(e) => mudar({ credito: e.target.value })} spellCheck={false} />
          </Campo>
          <Campo rotulo="Idioma da fala" id="criador-idioma">
            <select id="criador-idioma" className="cp" value={r.idioma} onChange={(e) => mudar({ idioma: e.target.value })}>
              {!IDIOMAS.some((i) => i.id === r.idioma) && <option value={r.idioma}>{r.idioma}</option>}
              {IDIOMAS.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.nome}
                </option>
              ))}
            </select>
          </Campo>
          <Canais canais={r.canais} aoMudar={(canais) => mudar({ canais })} />
          <Campo rotulo="Anotações" id="criador-notas">
            <textarea id="criador-notas" className="cp" value={r.notas} onChange={(e) => mudar({ notas: e.target.value })} />
          </Campo>
        </div>
      )}

      <Aviso retorno={retorno} />
      <div className="acoes">
        <button type="button" className="bt pr" disabled={ocupado} onClick={() => void salvar()}>
          {criador ? 'Salvar' : 'Adicionar criador'}
        </button>
        {criador && !proprio && !confirmarRemocao && (
          <button type="button" className="bt per" disabled={ocupado} onClick={() => setConfirmarRemocao(true)}>
            Remover…
          </button>
        )}
        {criador && confirmarRemocao && (
          <>
            <button type="button" className="bt per" disabled={ocupado} onClick={() => void remover()}>
              Remover {criador.nome}
            </button>
            <button type="button" className="bt" disabled={ocupado} onClick={() => setConfirmarRemocao(false)}>
              Manter
            </button>
          </>
        )}
      </div>
      {confirmarRemocao && criador && criador.cortes > 0 && (
        <p className="lb">
          {plural(criador.cortes, 'corte fica', 'cortes ficam')} sem criador (e sem crédito na legenda). Os vídeos não são apagados.
        </p>
      )}

      {criador && !proprio && <Cameras criador={criador} aoMudar={aoMudar} />}
    </section>
  );
}

// ---------- Tela ----------

function Lista({ titulo, criadores, selecionado, aoEscolher }: { titulo: string; criadores: Criador[]; selecionado: number | 'novo' | null; aoEscolher: (id: number) => void }) {
  if (criadores.length === 0) return null;
  return (
    <div className="bloco">
      <h2 className="h2">{titulo}</h2>
      <div className="cd lista">
        {criadores.map((c) => (
          <LinhaCriador key={c.id} criador={c} ativo={selecionado === c.id} aoEscolher={() => aoEscolher(c.id)} />
        ))}
      </div>
    </div>
  );
}

function Conteudo({ criadores, recarregar }: { criadores: Criador[]; recarregar: () => void }) {
  const [selecionado, setSelecionado] = useState<number | 'novo' | null>(
    () => criadores.find((c) => c.tipo === 'terceiro')?.id ?? criadores[0]?.id ?? null,
  );
  const atual = typeof selecionado === 'number' ? (criadores.find((c) => c.id === selecionado) ?? null) : null;

  return (
    <Tela
      titulo="Criadores"
      subtitulo="De quem são os vídeos, como creditar e onde fica a câmera de cada um."
      acoes={
        <button type="button" className="bt pr" onClick={() => setSelecionado('novo')}>
          <Icone nome="mais" />
          Adicionar criador
        </button>
      }
    >
      <div className="cols">
        <section className="col-a" aria-label="Fontes">
          <Lista titulo="Criadores" criadores={criadores} selecionado={selecionado} aoEscolher={setSelecionado} />
        </section>
        {(atual || selecionado === 'novo') && (
          <Ficha
            key={selecionado === 'novo' ? 'novo' : atual?.id}
            criador={atual}
            aoSalvar={(salvo) => {
              setSelecionado(salvo.id);
              recarregar();
            }}
            aoRemover={() => {
              setSelecionado(null);
              recarregar();
            }}
            aoMudar={recarregar}
          />
        )}
      </div>
    </Tela>
  );
}

export function Criadores() {
  const [criadores, recarregar] = useChamada('criadores:listar');
  if (criadores.estado !== 'pronto') {
    return (
      <Tela titulo="Criadores">
        <Resultado chamada={criadores}>{() => null}</Resultado>
      </Tela>
    );
  }
  return <Conteudo criadores={criadores.dados} recarregar={recarregar} />;
}
