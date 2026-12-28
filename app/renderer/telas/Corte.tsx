import { useState } from 'react';
import type { Criador, Fonte, LinhaCorte } from '../../../shared/tipos';
import { Icone } from '../ui/icones';
import { Aviso, Campo, Resultado, Tela, type Retorno } from '../ui/Tela';
import { fmtDuracao } from '../ui/tempo';
import { chamar, mensagemDe, useChamada } from '../ui/useChamada';
import { Editor } from './corte/Editor';
import type { IdTela } from './telas';

const dataCurta = (data: string): string => data.split('-').reverse().slice(0, 2).join('/');

function situacaoDoCorte(c: LinhaCorte): { texto: string; classe: string } {
  if (!c.temVideo && c.editavel) return { texto: 'Em edição', classe: 'ch t' };
  if (c.situacao === 'no-ar') return { texto: 'No ar', classe: 'ch g' };
  if (c.situacao === 'agendado') return { texto: 'Agendado', classe: 'ch t' };
  if (c.direitos !== 'ok') return { texto: 'Fora da fila', classe: 'ch y' };
  return { texto: c.publicarEm ? 'Com horário' : 'Pronto', classe: 'ch' };
}

function LinhaDeCorte({ corte, aoAbrir }: { corte: LinhaCorte; aoAbrir: (id: number) => void }) {
  const situacao = situacaoDoCorte(corte);
  const detalhe = [corte.criador ?? 'Sem criador', fmtDuracao(corte.duracao), dataCurta(corte.data)].filter(Boolean).join(' · ');
  const conteudo = (
    <>
      {corte.previa ? <img className="mini" src={corte.previa} alt="" /> : <span className="mini" aria-hidden="true" />}
      <span className="rw-texto">
        <strong>{corte.titulo || corte.nome}</strong>
        <span className="lb">{detalhe}</span>
      </span>
      <span className={situacao.classe}>{situacao.texto}</span>
    </>
  );
  if (!corte.editavel) return <div className="rw">{conteudo}</div>;
  return (
    <button type="button" className="rw" onClick={() => aoAbrir(corte.id)}>
      {conteudo}
      <Icone nome="seta" className="cv" />
    </button>
  );
}

/** Escolhe a fonte (um arquivo já registrado ou um novo) e começa um corte dela. */
function NovoCorte({ fontes, criadores, aoCriar, aoFechar }: { fontes: Fonte[]; criadores: Criador[]; aoCriar: (id: number) => void; aoFechar: () => void }) {
  const [fonteId, setFonteId] = useState<number | 'nova'>(fontes[0]?.id ?? 'nova');
  const [caminho, setCaminho] = useState('');
  const [criadorId, setCriadorId] = useState<number | ''>('');
  const [retorno, setRetorno] = useState<Retorno>(null);
  const [ocupado, setOcupado] = useState(false);
  const criador = criadores.find((c) => c.id === criadorId);

  async function procurar(): Promise<void> {
    try {
      const escolhido = await chamar('sistema:escolher', { tipo: 'arquivo', titulo: 'Escolha o vídeo' });
      if (escolhido) setCaminho(escolhido);
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  async function comecar(): Promise<void> {
    setOcupado(true);
    setRetorno(null);
    try {
      let id = fonteId;
      if (id === 'nova') {
        if (!caminho.trim()) throw new Error('Escolha o arquivo de vídeo.');
        if (criadorId === '') throw new Error('Diga de quem é esse vídeo: todo corte aponta para um criador.');
        id = (await chamar('fontes:adicionar', { caminho: caminho.trim(), criadorId })).id;
      }
      const corte = await chamar('cortes:criar', { fonteId: id });
      aoCriar(corte.id);
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
      setOcupado(false);
    }
  }

  return (
    <section className="cd" aria-label="Novo corte">
      <div className="cartao-topo">
        <h2>Novo corte</h2>
        <button type="button" className="bt pq txt" onClick={aoFechar}>
          Fechar
        </button>
      </div>
      <Campo rotulo="De qual vídeo" id="nc-fonte">
        <select className="cp" id="nc-fonte" value={fonteId} onChange={(e) => setFonteId(e.target.value === 'nova' ? 'nova' : Number(e.target.value))}>
          {fontes.map((f) => (
            <option key={f.id} value={f.id} disabled={!f.existe}>
              {f.titulo} · {f.criador ?? 'sem criador'} · {fmtDuracao(f.duracao)}
              {f.existe ? '' : f.apagadaEm ? ' · apagado na limpeza' : ' · arquivo fora do lugar'}
            </option>
          ))}
          <option value="nova">Outro arquivo de vídeo…</option>
        </select>
      </Campo>
      {fonteId === 'nova' && (
        <>
          <Campo rotulo="Arquivo de vídeo" id="nc-caminho" ajuda="O arquivo fica onde está; o Gume só guarda o caminho.">
            <div className="cp-linha">
              <input className="cp mono" id="nc-caminho" value={caminho} onChange={(e) => setCaminho(e.target.value)} placeholder="D:\gravacoes\live.mp4" spellCheck={false} />
              <button type="button" className="bt pq" onClick={() => void procurar()}>
                Procurar…
              </button>
            </div>
          </Campo>
          <Campo
            rotulo="De quem é o vídeo"
            id="nc-criador"
            ajuda="O crédito entra sozinho na legenda."
          >
            <select className="cp" id="nc-criador" value={criadorId} onChange={(e) => setCriadorId(e.target.value === '' ? '' : Number(e.target.value))}>
              <option value="">Escolha…</option>
              {criadores.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </Campo>
        </>
      )}
      <div className="kv">
        <div className="acoes">
          <button type="button" className="bt pr" disabled={ocupado} onClick={() => void comecar()}>
            {ocupado ? 'Abrindo…' : 'Começar o corte'}
          </button>
        </div>
        <Aviso retorno={retorno} />
      </div>
    </section>
  );
}

function Lista({ aoAbrir }: { aoAbrir: (id: number) => void }) {
  const [cortes] = useChamada('cortes:listar');
  const [fontes] = useChamada('fontes:listar');
  const [criadores] = useChamada('criadores:listar');
  const [novo, setNovo] = useState(false);

  return (
    <Tela
      classe="tela-corte"
      titulo="Corte"
      subtitulo="Enquadre, escreva o gancho, confira a prévia e renderize."
      acoes={
        !novo && (
          <button type="button" className="bt pr" onClick={() => setNovo(true)}>
            <Icone nome="mais" />
            Novo corte
          </button>
        )
      }
    >
      {novo && (
        <Resultado chamada={fontes}>
          {(fs) => <Resultado chamada={criadores}>{(cs) => <NovoCorte fontes={fs} criadores={cs} aoCriar={aoAbrir} aoFechar={() => setNovo(false)} />}</Resultado>}
        </Resultado>
      )}
      <Resultado chamada={cortes}>
        {(lista) => {
          const emEdicao = lista.filter((c) => c.editavel && !c.temVideo);
          const prontos = lista.filter((c) => c.temVideo || !c.editavel);
          if (!lista.length && !novo) {
            return (
              <div className="cd vazio">
                <span className="ib">
                  <Icone nome="corte" />
                </span>
                <h2>Nenhum corte ainda</h2>
                <p>Comece por um vídeo seu ou de qualquer streamer.</p>
                <button type="button" className="bt pr" onClick={() => setNovo(true)}>
                  Novo corte
                </button>
              </div>
            );
          }
          return (
            <>
              {emEdicao.length > 0 && (
                <section className="bloco" aria-label="Em edição">
                  <h2 className="h2">Em edição</h2>
                  <div className="cd lista lista-larga">
                    {emEdicao.map((c) => (
                      <LinhaDeCorte key={c.id} corte={c} aoAbrir={aoAbrir} />
                    ))}
                  </div>
                </section>
              )}
              {prontos.length > 0 && (
                <section className="bloco" aria-label="Renderizados">
                  <h2 className="h2">Renderizados</h2>
                  <div className="cd lista lista-larga">
                    {prontos.map((c) => (
                      <LinhaDeCorte key={c.id} corte={c} aoAbrir={aoAbrir} />
                    ))}
                  </div>
                  <p className="lb">Os cortes importados da mesa antiga aparecem aqui, mas não têm edição para reabrir.</p>
                </section>
              )}
            </>
          );
        }}
      </Resultado>
    </Tela>
  );
}

/** A tela Corte: a lista de cortes ou, com um corte aberto, o editor dele. */
export function Corte({ corteId, aoAbrir, aoIrPara }: { corteId: number | null; aoAbrir: (id: number | null) => void; aoIrPara: (tela: IdTela) => void }) {
  if (corteId === null) return <Lista aoAbrir={aoAbrir} />;
  return <Editor key={corteId} corteId={corteId} aoVoltar={() => aoAbrir(null)} aoAbrirRegras={() => aoIrPara('regras')} />;
}
