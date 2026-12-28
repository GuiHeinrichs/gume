import { useEffect, useState, type ReactNode } from 'react';
import type { DiagnosticoMotor, InfoApp, ItemDiagnostico } from '../../../shared/ipc';
import type { AjustesFerramentas, EstadoIa, EstadoInicial, ResumoImportacao, Tema, UsoIa } from '../../../shared/tipos';
import { Andamento } from '../ui/Andamento';
import { Icone, type NomeIcone } from '../ui/icones';
import { Aviso, Campo, Resultado, Secao, Tela, type Retorno } from '../ui/Tela';
import { chamar, mensagemDe, useChamada } from '../ui/useChamada';
import { conhecerTarefa, emAndamento, useAoTerminar, useTarefaDe } from '../ui/useTarefas';
import { EspacoEmDisco } from './Limpeza';
import type { AbaAjustes } from './telas';

const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

function Linha({ nome, detalhe, valor }: { nome: string; detalhe?: ReactNode; valor?: ReactNode }) {
  return (
    <div className="rw">
      <span className="rw-texto">
        <strong>{nome}</strong>
        {detalhe}
      </span>
      {valor !== undefined && <span className="rw-valor tn">{valor}</span>}
    </div>
  );
}

// ---------- Pasta de trabalho ----------

function PastaDeTrabalho({ estado, aoMudar }: { estado: EstadoInicial; aoMudar: (novo: EstadoInicial) => void }) {
  const [retorno, setRetorno] = useState<Retorno>(null);

  async function trocar(): Promise<void> {
    setRetorno(null);
    try {
      const pasta = await chamar('sistema:escolher', { tipo: 'pasta', titulo: 'Pasta de trabalho do Gume' });
      if (pasta) aoMudar(await chamar('pasta:definir', { pasta }));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  return (
    <Secao
      titulo="Pasta de trabalho"
      nota="Banco de dados, fontes e cortes novos ficam aqui. Trocar de pasta não move o que já existe: o app passa a usar os dados da pasta escolhida."
    >
      <div className="cd lista">
        <div className="rw">
          <span className="rw-texto">
            <span className="caminho">{estado.pastaTrabalho}</span>
          </span>
          <button type="button" className="bt pq" onClick={() => void trocar()}>
            Trocar…
          </button>
        </div>
      </div>
      <Aviso retorno={retorno} />
    </Secao>
  );
}

// ---------- Ferramentas ----------

type CampoTexto = Exclude<keyof AjustesFerramentas, 'chromePorta'>;

interface DefFerramenta {
  campo: CampoTexto;
  /** Nome do item correspondente no diagnóstico do motor. */
  diagnostico: string;
  procurar: 'executavel' | 'pasta' | 'arquivo';
  automatico?: boolean;
}

const PRINCIPAIS: DefFerramenta[] = [
  { campo: 'ffmpeg', diagnostico: 'ffmpeg', procurar: 'executavel', automatico: true },
  { campo: 'ffprobe', diagnostico: 'ffprobe', procurar: 'executavel', automatico: true },
  { campo: 'ytdlp', diagnostico: 'yt-dlp', procurar: 'executavel', automatico: true },
  { campo: 'whisperPython', diagnostico: 'Whisper', procurar: 'executavel' },
  { campo: 'dublagemPython', diagnostico: 'Dublagem', procurar: 'executavel' },
  { campo: 'chrome', diagnostico: 'Chrome', procurar: 'executavel' },
];

const DETALHES: { campo: CampoTexto; rotulo: string; ajuda: string; procurar?: 'pasta' | 'arquivo' }[] = [
  { campo: 'whisperModelos', rotulo: 'Modelos do Whisper', ajuda: 'Pasta onde ficam os modelos de transcrição.', procurar: 'pasta' },
  { campo: 'whisperPasta', rotulo: 'Pasta do Whisper', ajuda: 'Onde ficam os caches da transcrição.', procurar: 'pasta' },
  { campo: 'whisperModelo', rotulo: 'Modelo de transcrição', ajuda: 'Por exemplo: large-v3-turbo.' },
  { campo: 'dublagemPasta', rotulo: 'Pasta da dublagem', ajuda: 'Onde ficam os modelos de separação de voz.', procurar: 'pasta' },
  { campo: 'chromePerfil', rotulo: 'Perfil do Chrome para publicar', ajuda: 'Guarda a sessão do TikTok. Não compartilhe esta pasta.', procurar: 'pasta' },
  { campo: 'youtubeCookies', rotulo: 'Cookies do YouTube', ajuda: 'Arquivo opcional, para vídeos que pedem login.', procurar: 'arquivo' },
];

function Ferramentas() {
  const [diagnostico, conferir] = useChamada('motor:diagnostico');
  const [guardadas, relerGuardadas, definirGuardadas] = useChamada('ajustes:ferramentas');
  const instalacao = useTarefaDe(['instalacao'], { tipo: 'ferramentas', id: 0 });
  useAoTerminar(instalacao, (t) => {
    conferir();
    relerGuardadas();
    if (t.estado === 'concluida') setRetorno({ tipo: 'ok', texto: 'Ferramentas instaladas. O modelo de transcrição é baixado na primeira vez que você usar.' });
    else if (t.estado === 'falhou') setRetorno({ tipo: 'erro', texto: t.erro ?? 'A instalação falhou.' });
    else setRetorno({ tipo: 'ok', texto: 'Instalação cancelada.' });
  });
  const [rascunho, setRascunho] = useState<AjustesFerramentas | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [retorno, setRetorno] = useState<Retorno>(null);
  const [abertas, setAbertas] = useState<CampoTexto[]>([]);

  const originais = guardadas.estado === 'pronto' ? guardadas.dados : null;
  useEffect(() => {
    if (originais) setRascunho(originais);
  }, [originais]);

  if (!originais || !rascunho) return <Resultado chamada={guardadas}>{() => null}</Resultado>;

  const itens: ItemDiagnostico[] = diagnostico.estado === 'pronto' ? (diagnostico.dados as DiagnosticoMotor).itens : [];
  const mudou = JSON.stringify(rascunho) !== JSON.stringify(originais);
  const mudar = <K extends keyof AjustesFerramentas>(campo: K, valor: AjustesFerramentas[K]): void => {
    setRascunho({ ...rascunho, [campo]: valor });
    setRetorno(null);
  };

  async function procurar(campo: CampoTexto, tipo: 'executavel' | 'pasta' | 'arquivo'): Promise<void> {
    try {
      const escolhido = await chamar('sistema:escolher', { tipo });
      if (escolhido) mudar(campo, escolhido);
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  async function instalar(): Promise<void> {
    setRetorno(null);
    try {
      conhecerTarefa(await chamar('motor:instalar'));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  async function salvar(): Promise<void> {
    if (!rascunho) return;
    setOcupado(true);
    try {
      definirGuardadas(await chamar('ajustes:gravarFerramentas', rascunho));
      setRetorno({ tipo: 'ok', texto: 'Ferramentas salvas.' });
      conferir();
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setOcupado(false);
    }
  }

  const conferindo = diagnostico.estado === 'carregando';
  const faltando = itens.filter((i) => i.problema && !i.opcional).map((i) => i.nome);
  const daParaInstalar = itens.some((i) => i.problema && i.instalavel);
  const instalando = emAndamento(instalacao);

  return (
    <>
      <div className={faltando.length ? 'cd ferramentas-resumo falta' : 'cd ferramentas-resumo'} role="status">
        <span className="ib">
          <Icone nome={faltando.length ? 'ferramentas' : 'feito'} traco={faltando.length ? 1.75 : 2.4} />
        </span>
        <span className="rw-texto">
          <strong>{conferindo ? 'Conferindo as ferramentas…' : faltando.length ? `Falta encontrar: ${faltando.join(', ')}` : `Tudo certo: ${plural(itens.filter((i) => !i.problema).length, 'ferramenta encontrada', 'ferramentas encontradas')}`}</strong>
          <span className="lb">
            {daParaInstalar
              ? 'O Gume baixa o que falta pelo winget e monta o Whisper na pasta de trabalho. Ao instalar, você aceita as licenças de cada programa. Pode levar alguns minutos e, com placa NVIDIA, passar de 1 GB.'
              : 'As ferramentas são encontradas sozinhas. Só mexa num caminho se quiser usar outra cópia.'}
          </span>
        </span>
        {daParaInstalar && (
          <button type="button" className="bt pq pr" disabled={conferindo || instalando || mudou} title={mudou ? 'Salve ou desfaça as mudanças antes' : undefined} onClick={() => void instalar()}>
            Instalar o que falta
          </button>
        )}
        <button type="button" className="bt pq" disabled={conferindo || instalando} onClick={conferir}>
          Conferir de novo
        </button>
      </div>
      {instalacao && instalando && <Andamento tarefa={instalacao} />}

      <Secao titulo="Ferramentas do motor">
        <div className="cd">
          {PRINCIPAIS.map((f) => {
            const item = itens.find((i) => i.nome === f.diagnostico);
            const id = `ferramenta-${f.campo}`;
            const aberta = abertas.includes(f.campo) || !!item?.problema || rascunho[f.campo] !== originais[f.campo];
            return (
              <div className="kv" key={f.campo}>
                <div className="cp-linha">
                  <label className="rw-texto" htmlFor={id}>
                    <strong>{f.diagnostico}</strong>
                    <span className="lb">{item?.uso ?? ' '}</span>
                  </label>
                  {conferindo && <span className="ch">Conferindo…</span>}
                  {item && (item.problema ? <span className={item.opcional ? 'ch' : 'ch r'}>{item.opcional ? 'Opcional' : 'Faltando'}</span> : <span className="ch g">Encontrado</span>)}
                  {!aberta && (
                    <button type="button" className="bt pq txt" aria-label={`Alterar o caminho de ${f.diagnostico}`} onClick={() => setAbertas([...abertas, f.campo])}>
                      Alterar
                    </button>
                  )}
                </div>
                {aberta ? (
                  <div className="cp-linha">
                    <input
                      id={id}
                      className="cp mono"
                      value={rascunho[f.campo]}
                      placeholder={f.automatico ? (item?.caminho ? `Automático: ${item.caminho}` : 'Automático') : 'Caminho do programa'}
                      onChange={(e) => mudar(f.campo, e.target.value)}
                      spellCheck={false}
                    />
                    <button type="button" className="bt pq" onClick={() => void procurar(f.campo, f.procurar)}>
                      Procurar…
                    </button>
                  </div>
                ) : (
                  item?.caminho && (
                    <span className="caminho lb caminho-curto" title={item.caminho}>
                      {item.caminho}
                    </span>
                  )
                )}
                {item?.problema && <span className="lb">{item.problema}</span>}
              </div>
            );
          })}
        </div>
      </Secao>

      <details className="avancadas">
        <summary>Opções avançadas</summary>
        <div className="cd">
          {DETALHES.map((d) => {
            const id = `detalhe-${d.campo}`;
            return (
              <Campo key={d.campo} rotulo={d.rotulo} id={id} ajuda={d.ajuda}>
                <div className="cp-linha">
                  <input id={id} className={d.procurar ? 'cp mono' : 'cp'} value={rascunho[d.campo]} onChange={(e) => mudar(d.campo, e.target.value)} spellCheck={false} />
                  {d.procurar && (
                    <button type="button" className="bt pq" onClick={() => void procurar(d.campo, d.procurar ?? 'pasta')}>
                      Procurar…
                    </button>
                  )}
                </div>
              </Campo>
            );
          })}
          <Campo rotulo="Porta do Chrome" id="detalhe-porta" ajuda="Porta local usada para controlar o Chrome na publicação.">
            <input id="detalhe-porta" className="cp tn" type="number" min={1024} max={65535} style={{ maxWidth: 160 }} value={rascunho.chromePorta} onChange={(e) => mudar('chromePorta', Number(e.target.value))} />
          </Campo>
        </div>
      </details>

      <Aviso retorno={retorno} />
      {mudou && (
        <div className="acoes">
          <button type="button" className="bt pr" disabled={ocupado} onClick={() => void salvar()}>
            Salvar ferramentas
          </button>
          <button type="button" className="bt" disabled={ocupado} onClick={() => setRascunho(originais)}>
            Desfazer
          </button>
        </div>
      )}
    </>
  );
}

// ---------- IA ----------

function Ia() {
  const [ia, , definirIa] = useChamada('ia:estado');
  const [chave, setChave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [retorno, setRetorno] = useState<Retorno>(null);

  async function agir(acao: () => Promise<EstadoIa>, sucesso: string): Promise<void> {
    setOcupado(true);
    setRetorno(null);
    try {
      definirIa(await acao());
      setRetorno({ tipo: 'ok', texto: sucesso });
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setOcupado(false);
    }
  }

  async function testar(): Promise<void> {
    setOcupado(true);
    setRetorno(null);
    try {
      const r = await chamar('ia:testar');
      setRetorno({ tipo: r.ok ? 'ok' : 'erro', texto: r.mensagem });
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Secao
      titulo="Inteligência artificial"
      nota="A chave fica cifrada neste computador e só o app a usa, para falar direto com a Anthropic. Sem chave, tudo continua funcionando no manual."
    >
      <Resultado chamada={ia}>
        {(dados) => (
          <>
            <div className="cd">
              <div className="kv">
                <div className="cp-linha">
                  <label className="rw-texto" htmlFor="ia-chave">
                    <strong>Chave da Anthropic</strong>
                    <span className="lb">
                      {dados.temChave ? `Guardada. Termina em ${dados.final ?? '····'}.` : 'Nenhuma chave guardada.'}
                    </span>
                  </label>
                  {dados.temChave ? <span className="ch g">Configurada</span> : <span className="ch">Sem chave</span>}
                </div>
                {dados.cifraDisponivel ? (
                  <div className="cp-linha">
                    <input
                      id="ia-chave"
                      className="cp mono"
                      type="password"
                      autoComplete="off"
                      placeholder={dados.temChave ? 'Cole outra chave para substituir' : 'Cole a chave aqui'}
                      value={chave}
                      onChange={(e) => setChave(e.target.value)}
                    />
                    <button
                      type="button"
                      className="bt pq"
                      disabled={ocupado || chave.trim().length === 0}
                      onClick={() =>
                        void agir(async () => {
                          const novo = await chamar('ia:definirChave', { chave });
                          setChave('');
                          return novo;
                        }, 'Chave guardada.')
                      }
                    >
                      Guardar
                    </button>
                  </div>
                ) : (
                  <p className="aviso">Este sistema não oferece armazenamento cifrado, então o app não guarda a chave.</p>
                )}
                {dados.temChave && (
                  <div className="acoes">
                    <button type="button" className="bt pq" disabled={ocupado} onClick={() => void testar()}>
                      Testar chave
                    </button>
                    <button
                      type="button"
                      className="bt pq per"
                      disabled={ocupado}
                      onClick={() => void agir(() => chamar('ia:removerChave'), 'Chave removida.')}
                    >
                      Remover chave
                    </button>
                  </div>
                )}
              </div>
              <Campo rotulo="Modelo" id="ia-modelo" ajuda="Usado nas sugestões de gancho, momentos e legenda.">
                <select
                  id="ia-modelo"
                  className="cp"
                  value={dados.modelo}
                  disabled={ocupado}
                  onChange={(e) => void agir(() => chamar('ia:definirModelo', { modelo: e.target.value }), 'Modelo salvo.')}
                >
                  {dados.modelos.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nome}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
            <Aviso retorno={retorno} />
          </>
        )}
      </Resultado>
    </Secao>
  );
}

// ---------- Conta e uso da IA ----------

function Conta() {
  const [conta, , definirConta] = useChamada('conta:ler');
  const [sobre, setSobre] = useState<string | null>(null);
  const [retorno, setRetorno] = useState<Retorno>(null);
  const guardado = conta.estado === 'pronto' ? conta.dados.sobre : null;
  useEffect(() => {
    if (guardado !== null) setSobre(guardado);
  }, [guardado]);

  async function salvar(): Promise<void> {
    try {
      definirConta(await chamar('conta:gravar', { sobre: sobre ?? '' }));
      setRetorno({ tipo: 'ok', texto: 'Descrição salva.' });
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  return (
    <Secao titulo="Sua conta" nota="Entra no contexto de toda sugestão da IA. Sem isso, ela só sabe o que está no corte.">
      <Resultado chamada={conta}>
        {() => (
          <>
            <div className="cd">
              <Campo rotulo="Sobre o que é a conta" id="conta-sobre" ajuda="Por exemplo: cortes de GTA 6 para o público brasileiro, humor de live, sem palavrão na tela.">
                <textarea
                  className="cp"
                  id="conta-sobre"
                  rows={3}
                  maxLength={600}
                  value={sobre ?? ''}
                  onChange={(e) => {
                    setSobre(e.target.value);
                    setRetorno(null);
                  }}
                />
              </Campo>
            </div>
            <Aviso retorno={retorno} />
            <div className="acoes">
              <button type="button" className="bt pr" disabled={sobre === null || sobre.trim() === (guardado ?? '')} onClick={() => void salvar()}>
                Salvar descrição
              </button>
            </div>
          </>
        )}
      </Resultado>
    </Secao>
  );
}

const milhares = new Intl.NumberFormat('pt-BR');
const FINALIDADES: Record<string, string> = {
  gancho: 'Ganchos',
  post: 'Legenda e hashtags do post',
  revisao: 'Revisão de legenda',
  traducao: 'Tradução de legenda',
  camera: 'Posição da webcam',
  momentos: 'Escolha de momentos',
  'raio-x': 'Raio-X de virais',
  pautas: 'Pautas',
  dublagem: 'Roteiro de dublagem',
  horario: 'Horário do post',
  assistente: 'Assistente',
};

function UsoDaIa({ uso }: { uso: UsoIa }) {
  if (!uso.chamadas) return <div className="cd rw lb">Nenhuma sugestão pedida ainda.</div>;
  const tokens = (entrada: number, saida: number): string => `${milhares.format(entrada)} de entrada · ${milhares.format(saida)} de saída`;
  return (
    <div className="cd lista">
      <Linha
        nome="Total"
        detalhe={<span className="lb">{plural(uso.chamadas, 'chamada', 'chamadas')}{uso.recusadas ? ` · ${plural(uso.recusadas, 'recusada', 'recusadas')}` : ''}</span>}
        valor={tokens(uso.entrada, uso.saida)}
      />
      {uso.cortes > 0 && (
        <Linha
          nome="Média por corte"
          detalhe={<span className="lb">{plural(uso.cortes, 'corte usou IA', 'cortes usaram IA')}</span>}
          valor={`${milhares.format(Math.round((uso.entrada + uso.saida) / uso.cortes))} tokens`}
        />
      )}
      {uso.porFinalidade.map((f) => (
        <Linha
          key={f.finalidade}
          nome={FINALIDADES[f.finalidade] ?? f.finalidade}
          detalhe={<span className="lb">{plural(f.chamadas, 'chamada', 'chamadas')}</span>}
          valor={tokens(f.entrada, f.saida)}
        />
      ))}
    </div>
  );
}

// ---------- Importação ----------

function ResumoDaImportacao({ r }: { r: ResumoImportacao }) {
  return (
    <div className="cd lista" role="status">
      <Linha nome="Cortes" valor={`${plural(r.cortes.novos, 'novo', 'novos')} · ${plural(r.cortes.atualizados, 'atualizado', 'atualizados')}`} />
      <Linha
        nome="Criadores"
        valor={`${plural(r.criadores.novos, 'novo', 'novos')} · ${plural(r.criadores.jaExistiam, 'já existia', 'já existiam')}`}
      />
      <Linha
        nome="Desempenho"
        valor={`${plural(r.metricas.leituras, 'leitura', 'leituras')} · ${plural(r.metricas.linhas, 'post com números', 'posts com números')}`}
      />
      <Linha nome="Ajustes do motor" valor={r.ajustesImportados ? 'completados com o config.json' : 'mantidos os do app'} />
      {r.avisos.map((a) => (
        <div className="rw lb" key={a}>
          {a}
        </div>
      ))}
    </div>
  );
}

function Importacao({ sugestao }: { sugestao: string | null }) {
  const [pasta, setPasta] = useState(sugestao ?? '');
  const [ocupado, setOcupado] = useState(false);
  const [resumo, setResumo] = useState<ResumoImportacao | null>(null);
  const [retorno, setRetorno] = useState<Retorno>(null);

  async function procurar(): Promise<void> {
    try {
      const escolhida = await chamar('sistema:escolher', { tipo: 'pasta', titulo: 'Pasta da mesa de cortes' });
      if (escolhida) setPasta(escolhida);
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  async function importar(): Promise<void> {
    setOcupado(true);
    setRetorno(null);
    try {
      setResumo(await chamar('importar:mesa', { pasta }));
    } catch (e) {
      setResumo(null);
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Secao
      titulo="Importar da mesa de cortes"
      nota="Traz os cortes já renderizados, os criadores, as leituras de desempenho e os ajustes da pasta dos comandos antigos. Os vídeos ficam onde estão; pode importar de novo quando quiser, sem duplicar."
    >
      <div className="cd">
        <Campo rotulo="Pasta da mesa de cortes" id="importar-pasta">
          <div className="cp-linha">
            <input id="importar-pasta" className="cp mono" value={pasta} onChange={(e) => setPasta(e.target.value)} spellCheck={false} />
            <button type="button" className="bt pq" onClick={() => void procurar()}>
              Procurar…
            </button>
          </div>
        </Campo>
      </div>
      <div className="acoes">
        <button type="button" className="bt pr" disabled={ocupado || !pasta.trim()} onClick={() => void importar()}>
          {ocupado ? 'Importando…' : 'Importar'}
        </button>
      </div>
      <Aviso retorno={retorno} />
      {resumo && <ResumoDaImportacao r={resumo} />}
    </Secao>
  );
}

// ---------- Sobre ----------

function Sobre({ dados }: { dados: InfoApp }) {
  return (
    <div className="cd lista">
      <Linha nome="Versão" valor={dados.empacotado ? dados.versao : `${dados.versao} (desenvolvimento)`} />
      <Linha nome="Electron" valor={dados.electron} />
      <Linha nome="Chromium" valor={dados.chrome} />
      <Linha nome="Node" valor={dados.node} />
      <Linha nome="SQLite" valor={dados.sqlite ?? 'indisponível'} />
      <Linha nome="Perfil do app" detalhe={<span className="caminho">{dados.pastaPerfil}</span>} />
    </div>
  );
}

const TEMAS: { id: Tema; rotulo: string }[] = [
  { id: 'sistema', rotulo: 'Igual ao Windows' },
  { id: 'claro', rotulo: 'Claro' },
  { id: 'escuro', rotulo: 'Escuro' },
];

function Aparencia() {
  const [tema, setTema] = useState<Tema | null>(null);
  const [retorno, setRetorno] = useState<Retorno>(null);
  useEffect(() => {
    void chamar('tema:ler').then(setTema, () => setTema('sistema'));
  }, []);
  async function escolher(novo: Tema): Promise<void> {
    const antes = tema;
    setTema(novo);
    setRetorno(null);
    try {
      setTema(await chamar('tema:gravar', { tema: novo }));
    } catch (e) {
      setTema(antes);
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }
  return (
    <Secao titulo="Aparência">
      <div className="cd">
        <div className="rw aparencia">
          <span className="rw-texto">
            <strong>Tema</strong>
            <span className="lb">Claro, escuro ou seguir o modo do Windows.</span>
          </span>
          <div className="seg" role="group" aria-label="Tema">
            {TEMAS.map((t) => (
              <button key={t.id} type="button" aria-pressed={tema === t.id} onClick={() => void escolher(t.id)}>
                {t.rotulo}
              </button>
            ))}
          </div>
        </div>
      </div>
      <Aviso retorno={retorno} />
    </Secao>
  );
}

const ABAS: { id: AbaAjustes; rotulo: string; icone: NomeIcone }[] = [
  { id: 'geral', rotulo: 'Geral', icone: 'ajustes' },
  { id: 'ia', rotulo: 'Inteligência artificial', icone: 'ia' },
  { id: 'ferramentas', rotulo: 'Ferramentas', icone: 'ferramentas' },
  { id: 'avancado', rotulo: 'Avançado', icone: 'sobre' },
];

function GuiaDeConfiguracao({ aoAbrir }: { aoAbrir: () => void }) {
  return (
    <div className="cd ajustes-guia">
      <span className="ib">
        <Icone nome="guia" />
      </span>
      <span className="rw-texto">
        <strong>Guia de configuração</strong>
        <span className="lb">O que precisa estar pronto para o Gume achar, cortar, publicar e medir sozinho, com tudo num lugar só.</span>
      </span>
      <button type="button" className="bt pq" onClick={aoAbrir}>
        Abrir o guia
      </button>
    </div>
  );
}

export function Ajustes({
  estado,
  aoMudarPasta,
  abaInicial,
  aoAbrirGuia,
}: {
  estado: EstadoInicial;
  aoMudarPasta: (novo: EstadoInicial) => void;
  /** A aba em que a tela abre, quando alguém manda a pessoa direto para um ajuste. */
  abaInicial?: AbaAjustes | null;
  aoAbrirGuia: () => void;
}) {
  const [aba, setAba] = useState<AbaAjustes>(abaInicial ?? 'geral');
  useEffect(() => {
    if (abaInicial) setAba(abaInicial);
  }, [abaInicial]);
  const [info] = useChamada('app:info');
  const [uso] = useChamada('ia:uso');
  return (
    <Tela titulo="Ajustes" classe="tela-ajustes">
      <div className="abas" role="tablist" aria-label="Seções dos ajustes">
        {ABAS.map((a) => (
          <button key={a.id} type="button" role="tab" id={`aba-${a.id}`} aria-selected={aba === a.id} aria-controls="painel-da-aba" onClick={() => setAba(a.id)}>
            <Icone nome={a.icone} tamanho={17} />
            {a.rotulo}
          </button>
        ))}
      </div>
      <div className="ajustes-aba" role="tabpanel" id="painel-da-aba" aria-labelledby={`aba-${aba}`}>
        {aba === 'geral' && (
          <>
            <GuiaDeConfiguracao aoAbrir={aoAbrirGuia} />
            <Aparencia />
            <Conta />
            <PastaDeTrabalho estado={estado} aoMudar={aoMudarPasta} />
            <EspacoEmDisco key={estado.pastaTrabalho} />
          </>
        )}
        {aba === 'ia' && (
          <>
            <Ia />
            <Secao titulo="Uso da IA" nota="Tokens gastos com a sua chave nesta pasta de trabalho. O preço de cada token está na sua conta da Anthropic.">
              <Resultado chamada={uso}>{(dados) => <UsoDaIa uso={dados} />}</Resultado>
            </Secao>
          </>
        )}
        {aba === 'ferramentas' && <Ferramentas />}
        {aba === 'avancado' && (
          <>
            <Importacao sugestao={estado.sugestaoImportacao} />
            <Secao titulo="Sobre">
              <Resultado chamada={info}>{(dados) => <Sobre dados={dados} />}</Resultado>
            </Secao>
          </>
        )}
      </div>
    </Tela>
  );
}
