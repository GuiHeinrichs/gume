import type { ReactNode } from 'react';
import type { Chamada } from './useChamada';

/** Moldura de uma tela: sobrelinha opcional, título grande, subtítulo e ações à direita. */
export function Tela({
  titulo,
  sobrelinha,
  subtitulo,
  acoes,
  classe,
  children,
}: {
  titulo: string;
  /** Classe da tela, para o layout dela em janelas largas (ex.: "tela-hoje"). */
  classe?: string;
  sobrelinha?: string;
  subtitulo?: string;
  acoes?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={classe ? `tela ${classe}` : 'tela'}>
      <header className="tela-topo">
        <div className="tela-titulo">
          {sobrelinha && <span className="lb">{sobrelinha}</span>}
          <h1>{titulo}</h1>
          {subtitulo && <p className="sub">{subtitulo}</p>}
        </div>
        {acoes}
      </header>
      {children}
    </div>
  );
}

/** Grupo com título pequeno em cima, no estilo das listas agrupadas do iOS. */
export function Secao({ titulo, nota, children }: { titulo: string; nota?: ReactNode; children: ReactNode }) {
  return (
    <section className="secao" aria-label={titulo}>
      <h2>{titulo}</h2>
      {children}
      {nota && <p className="lb">{nota}</p>}
    </section>
  );
}

/** Mostra o conteúdo quando a leitura volta; antes disso, o estado dela numa linha só. */
export function Resultado<T>({ chamada, children }: { chamada: Chamada<T>; children: (dados: T) => ReactNode }) {
  if (chamada.estado === 'pronto') return <>{children(chamada.dados)}</>;
  if (chamada.estado === 'carregando') return <div className="cd rw lb">Carregando…</div>;
  if (chamada.estado === 'sem-ponte') return <p className="aviso">Estes dados só aparecem com a interface aberta dentro do app.</p>;
  return (
    <p className="erro" role="alert">
      {chamada.mensagem}
    </p>
  );
}

/** Campo de formulário com rótulo em cima e ajuda embaixo. */
export function Campo({ rotulo, id, ajuda, children }: { rotulo: string; id: string; ajuda?: ReactNode; children: ReactNode }) {
  return (
    <div className="kv">
      <label className="lb" htmlFor={id}>
        {rotulo}
      </label>
      {children}
      {ajuda && <span className="lb">{ajuda}</span>}
    </div>
  );
}

/** Retorno de uma ação (salvar, importar, testar): sucesso ou erro, anunciado para leitor de tela. */
export type Retorno = { tipo: 'ok' | 'erro'; texto: string } | null;

export function Aviso({ retorno }: { retorno: Retorno }) {
  if (!retorno) return null;
  return (
    <p className={retorno.tipo === 'ok' ? 'ok' : 'erro'} role={retorno.tipo === 'ok' ? 'status' : 'alert'}>
      {retorno.texto}
    </p>
  );
}
