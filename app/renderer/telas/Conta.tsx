import { useState } from 'react';
import type { PostDaConta, QuemVe, Tarefa } from '../../../shared/tipos';
import { Andamento } from '../ui/Andamento';
import { Icone } from '../ui/icones';
import { Aviso, Campo, Resultado, Tela, type Retorno } from '../ui/Tela';
import { fmtDuracao, fmtQuando } from '../ui/tempo';
import { chamar, mensagemDe, useChamada } from '../ui/useChamada';
import { conhecerTarefa, emAndamento, useAoTerminar, useTarefaDe } from '../ui/useTarefas';

const nf = new Intl.NumberFormat('pt-BR');
const num = (n: number | null): string => (n === null ? '—' : nf.format(n));
const QUEM_VE: Record<QuemVe, string> = { todos: 'Todos', amigos: 'Amigos', 'somente-eu': 'Somente eu' };
const LISTA = { tipo: 'conta', id: 1 } as const;
const ACAO = { tipo: 'post', id: 0 } as const;

const abrirLink = (url: string): void => void chamar('sistema:abrirLink', { url }).catch(() => null);

function Edicao({ post, ocupado, aoPedir, aoFechar }: { post: PostDaConta; ocupado: boolean; aoPedir: (t: Promise<Tarefa>, texto: string) => void; aoFechar: () => void }) {
  const [legenda, setLegenda] = useState(post.legenda);
  const [quemVe, setQuemVe] = useState<QuemVe>(post.quemVe ?? 'todos');
  const [comentarios, setComentarios] = useState<'manter' | 'sim' | 'nao'>('manter');
  const [reutilizacao, setReutilizacao] = useState<'manter' | 'sim' | 'nao'>('manter');
  const id = `post-${post.id}`;
  const mudouLegenda = legenda.trim() !== post.legenda.trim();
  const mudouQuemVe = quemVe !== (post.quemVe ?? 'todos');
  const algo = mudouLegenda || mudouQuemVe || comentarios !== 'manter' || reutilizacao !== 'manter';

  function salvar(): void {
    aoPedir(
      chamar('posts:editar', {
        id: post.id,
        ...(mudouLegenda ? { legenda: legenda.trim() } : {}),
        ...(mudouQuemVe ? { quemVe } : {}),
        ...(comentarios !== 'manter' ? { comentarios: comentarios === 'sim' } : {}),
        ...(reutilizacao !== 'manter' ? { reutilizacao: reutilizacao === 'sim' } : {}),
      }),
      'Edição enviada ao TikTok.',
    );
  }

  const tresEstados = (valor: 'manter' | 'sim' | 'nao', definir: (v: 'manter' | 'sim' | 'nao') => void, nome: string) => (
    <select id={`${id}-${nome}`} className="cp" value={valor} onChange={(e) => definir(e.target.value as 'manter' | 'sim' | 'nao')} disabled={!post.permite.editar}>
      <option value="manter">Deixar como está</option>
      <option value="sim">Permitir</option>
      <option value="nao">Não permitir</option>
    </select>
  );

  return (
    <div className="post-edicao" aria-label="Editar o post">
      <Campo
        rotulo="Legenda"
        id={`${id}-legenda`}
        ajuda={post.legendaEditavel ? 'O TikTok só deixa editar a legenda uma vez por dia e nos 7 primeiros dias depois de publicar.' : 'O TikTok não deixa mais editar a legenda deste post (passou de 7 dias, ou ele ainda não foi ao ar).'}
      >
        <textarea id={`${id}-legenda`} className="cp" rows={5} maxLength={4000} value={legenda} disabled={!post.legendaEditavel} onChange={(e) => setLegenda(e.target.value)} />
      </Campo>
      <div className="post-edicao-linha">
        <Campo rotulo="Quem pode ver" id={`${id}-quem`}>
          <select id={`${id}-quem`} className="cp" value={quemVe} disabled={!post.permite.privacidade} onChange={(e) => setQuemVe(e.target.value as QuemVe)}>
            {(Object.keys(QUEM_VE) as QuemVe[]).map((q) => (
              <option key={q} value={q}>
                {QUEM_VE[q]}
              </option>
            ))}
          </select>
        </Campo>
        <Campo rotulo="Comentários" id={`${id}-comentarios`}>
          {tresEstados(comentarios, setComentarios, 'comentarios')}
        </Campo>
        <Campo rotulo="Reutilização (dueto, costura)" id={`${id}-reutilizacao`}>
          {tresEstados(reutilizacao, setReutilizacao, 'reutilizacao')}
        </Campo>
      </div>
      <div className="acoes">
        <button type="button" className="bt pq pr" disabled={ocupado || !algo || (mudouLegenda && !legenda.trim())} onClick={salvar}>
          Salvar no TikTok
        </button>
        <button type="button" className="bt pq" onClick={aoFechar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

function Post({ post, ocupado, aoPedir }: { post: PostDaConta; ocupado: boolean; aoPedir: (t: Promise<Tarefa>, texto: string) => void }) {
  const [aberto, setAberto] = useState<'editar' | 'excluir' | null>(null);
  const quando = post.agendadoPara ? `agendado para ${fmtQuando(post.agendadoPara)}` : post.publicadoEm ? `no ar desde ${fmtQuando(post.publicadoEm)}` : null;
  const podeEditar = post.permite.editar || post.permite.privacidade;

  return (
    <div className="post-conta" aria-label={post.legenda.slice(0, 60) || post.id}>
      <div className="rw">
        {post.capa ? <img className="mini" src={post.capa} alt="" referrerPolicy="no-referrer" /> : <span className="mini" aria-hidden="true" />}
        <span className="rw-texto">
          <strong className="post-legenda">{post.legenda || '(sem legenda)'}</strong>
          <span className="lb">{[quando, fmtDuracao(post.duracao), post.corte ? `corte "${post.corte.titulo}"` : null].filter(Boolean).join(' · ')}</span>
          <span className="acoes">
            {post.agendadoPara && <span className="ch t">Agendado</span>}
            {post.emAnalise && <span className="ch y">Em análise</span>}
            {post.fixado && <span className="ch g">Fixado</span>}
            {post.quemVe && post.quemVe !== 'todos' && <span className="ch">{QUEM_VE[post.quemVe]}</span>}
          </span>
        </span>
        <span className="rw-valor tn">
          <strong style={{ color: 'var(--texto)' }}>{num(post.views)}</strong> views
          <br />
          <span className="lb">
            {num(post.curtidas)} curtidas · {num(post.comentarios)} coment.
          </span>
        </span>
      </div>
      <div className="acoes post-acoes">
        {podeEditar && (
          <button type="button" className="bt pq" aria-expanded={aberto === 'editar'} disabled={ocupado} onClick={() => setAberto(aberto === 'editar' ? null : 'editar')}>
            Editar
          </button>
        )}
        {post.permite.fixar && (
          <button type="button" className="bt pq" disabled={ocupado} onClick={() => aoPedir(chamar('posts:fixar', { id: post.id, fixar: !post.fixado }), post.fixado ? 'Pedido para desafixar enviado.' : 'Pedido para fixar enviado.')}>
            {post.fixado ? 'Desafixar' : 'Fixar no topo'}
          </button>
        )}
        {!post.agendadoPara && (
          <button type="button" className="bt pq txt" onClick={() => abrirLink(post.url)}>
            Ver no TikTok
          </button>
        )}
        {post.permite.excluir && (
          <button type="button" className="bt pq per" aria-expanded={aberto === 'excluir'} disabled={ocupado} onClick={() => setAberto(aberto === 'excluir' ? null : 'excluir')}>
            {post.agendadoPara ? 'Cancelar agendamento' : 'Excluir'}
          </button>
        )}
      </div>
      {aberto === 'editar' && <Edicao post={post} ocupado={ocupado} aoPedir={(t, texto) => { aoPedir(t, texto); setAberto(null); }} aoFechar={() => setAberto(null)} />}
      {aberto === 'excluir' && (
        <div className="post-excluir" role="alertdialog" aria-label="Confirmar exclusão">
          <p>
            <strong>{post.agendadoPara ? 'Cancelar o agendamento e tirar o post do TikTok?' : 'Excluir este post do TikTok?'}</strong> Não tem volta: o vídeo some da conta, com as views,
            curtidas e comentários. O arquivo no seu PC continua{post.corte ? ', e o corte volta para a lista de prontos para publicar' : ''}.
          </p>
          <div className="acoes">
            <button
              type="button"
              className="bt pq per"
              disabled={ocupado}
              onClick={() => {
                aoPedir(chamar('posts:excluir', { id: post.id }), post.agendadoPara ? 'Cancelando o agendamento no TikTok.' : 'Excluindo do TikTok.');
                setAberto(null);
              }}
            >
              {post.agendadoPara ? 'Cancelar agendamento' : 'Excluir de vez'}
            </button>
            <button type="button" className="bt pq" onClick={() => setAberto(null)}>
              Voltar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function Conta() {
  const [dados, recarregar] = useChamada('posts:abrir');
  const [retorno, setRetorno] = useState<Retorno>(null);
  const leitura = useTarefaDe(['desempenho'], LISTA);
  const acao = useTarefaDe(['publicacao'], ACAO);
  const lendo = emAndamento(leitura);
  const agindo = emAndamento(acao);

  useAoTerminar(leitura, (t) => {
    recarregar();
    if (t.estado === 'falhou') setRetorno({ tipo: 'erro', texto: t.erro ?? 'A leitura falhou.' });
    else if (t.estado === 'concluida') setRetorno({ tipo: 'ok', texto: 'Lista atualizada.' });
  });
  useAoTerminar(acao, (t) => {
    recarregar();
    if (t.estado === 'falhou') setRetorno({ tipo: 'erro', texto: t.erro ?? 'O TikTok não confirmou.' });
    else if (t.estado === 'concluida') setRetorno({ tipo: 'ok', texto: `O TikTok confirmou: ${t.titulo.replace(/:.*/, '').replace(' no TikTok', '').replace(' do TikTok', '').toLowerCase()}.` });
    else setRetorno({ tipo: 'ok', texto: 'Cancelado.' });
  });

  function pedir(t: Promise<Tarefa>, texto: string): void {
    setRetorno(null);
    t.then(
      (tarefa) => {
        conhecerTarefa(tarefa);
        setRetorno({ tipo: 'ok', texto });
      },
      (e: unknown) => setRetorno({ tipo: 'erro', texto: mensagemDe(e) }),
    );
  }

  const atualizar = (): void => pedir(chamar('posts:atualizar'), 'Lendo os posts no TikTok Studio.');

  return (
    <Resultado chamada={dados}>
      {(d) => (
        <Tela
          classe="tela-conta"
          titulo="Conta"
          subtitulo={d.lidaEm ? `Posts do TikTok, como estavam em ${fmtQuando(d.lidaEm)}` : 'Os posts que estão na sua conta do TikTok'}
          acoes={
            <button type="button" className="bt pr" disabled={lendo} onClick={atualizar}>
              Atualizar a lista
            </button>
          }
        >
          {leitura && lendo && <Andamento tarefa={leitura} />}
          {acao && agindo && <Andamento tarefa={acao} />}
          <Aviso retorno={retorno} />
          {!d.posts.length ? (
            <div className="cd vazio">
              <span className="ib">
                <Icone nome="conta" />
              </span>
              <h2>Nenhum post lido ainda</h2>
              <p>A leitura abre o TikTok Studio no Chrome de publicação e traz todos os posts da conta, inclusive os agendados. Depois dá para editar a legenda, mudar quem vê, fixar e excluir daqui.</p>
              <button type="button" className="bt pr" disabled={lendo} onClick={atualizar}>
                Ler os posts agora
              </button>
            </div>
          ) : (
            <section className="cd lista lista-larga" aria-label="Posts da conta">
              {d.posts.map((p) => (
                <Post key={p.id} post={p} ocupado={agindo} aoPedir={pedir} />
              ))}
            </section>
          )}
          <p className="lb">Cada ação abre o TikTok Studio no Chrome de publicação e roda na fila de tarefas, uma de cada vez. A lista mostra o que o app leu por último: atualize para ver mudanças feitas fora do Gume.</p>
        </Tela>
      )}
    </Resultado>
  );
}
