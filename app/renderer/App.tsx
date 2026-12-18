import { useEffect, useRef, useState } from 'react';
import type { EstadoInicial } from '../../shared/tipos';
import { Ajustes } from './telas/Ajustes';
import { Assistente } from './telas/Assistente';
import { BoasVindas } from './telas/BoasVindas';
import { Corte } from './telas/Corte';
import { Criadores } from './telas/Criadores';
import { Conta } from './telas/Conta';
import { Desempenho } from './telas/Desempenho';
import { Fila } from './telas/Fila';
import { Hoje } from './telas/Hoje';
import { Momentos } from './telas/Momentos';
import { Radar } from './telas/Radar';
import { Regras } from './telas/Regras';
import type { AbaAjustes, IdTela } from './telas/telas';
import { Guia, guiaVisto, marcarGuiaVisto } from './ui/Guia';
import { Lateral, useLateralRecolhida } from './ui/Lateral';
import { Resultado } from './ui/Tela';
import { useChamada } from './ui/useChamada';

function Casca({ estado, aoMudarPasta }: { estado: EstadoInicial; aoMudarPasta: (novo: EstadoInicial) => void }) {
  const [atual, setAtual] = useState<IdTela>('hoje');
  const [corteAberto, setCorteAberto] = useState<number | null>(null);
  const conteudo = useRef<HTMLElement>(null);

  // Cada tela começa do topo.
  useEffect(() => {
    conteudo.current?.scrollTo({ top: 0 });
  }, [atual, corteAberto]);

  /** Abre um corte no editor (ou, com null, a lista de cortes). */
  const abrirCorte = (id: number | null): void => {
    setCorteAberto(id);
    setAtual('corte');
  };
  const [abaDosAjustes, setAbaDosAjustes] = useState<AbaAjustes | null>(null);
  const irPara = (id: IdTela, aba?: AbaAjustes): void => {
    if (id === 'corte') setCorteAberto(null);
    setAbaDosAjustes(id === 'ajustes' ? (aba ?? null) : null);
    setAtual(id);
  };
  // o guia de configuração abre sozinho no primeiro acesso; depois, só a pedido
  const [guia, setGuia] = useState(() => !guiaVisto());
  const fecharGuia = (): void => {
    marcarGuiaVisto();
    setGuia(false);
  };
  const abrirGuia = (): void => setGuia(true);

  const [recolhida, alternarLateral] = useLateralRecolhida();

  return (
    <div className={recolhida ? 'app lateral-recolhida' : 'app'}>
      <div className="arrasto" aria-hidden="true" />
      <Lateral atual={atual} recolhida={recolhida} aoAlternar={alternarLateral} irPara={irPara} />
      <main className="conteudo" ref={conteudo}>
        {atual === 'hoje' && <Hoje irPara={irPara} aoAbrirCorte={abrirCorte} aoAbrirGuia={abrirGuia} />}
        {atual === 'assistente' && <Assistente aoAbrirCorte={abrirCorte} aoIrPara={irPara} />}
        {atual === 'radar' && <Radar aoIrPara={irPara} />}
        {atual === 'momentos' && <Momentos aoAbrirCorte={abrirCorte} />}
        {atual === 'corte' && <Corte corteId={corteAberto} aoAbrir={abrirCorte} aoIrPara={irPara} />}
        {atual === 'fila' && <Fila aoAbrirCorte={abrirCorte} aoIrPara={irPara} />}
        {atual === 'conta' && <Conta />}
        {atual === 'desempenho' && <Desempenho aoAbrirCorte={abrirCorte} />}
        {atual === 'criadores' && <Criadores />}
        {atual === 'regras' && <Regras aoAbrirCorte={abrirCorte} aoIrPara={irPara} />}
        {atual === 'ajustes' && <Ajustes estado={estado} aoMudarPasta={aoMudarPasta} abaInicial={abaDosAjustes} aoAbrirGuia={abrirGuia} />}
      </main>
      <Guia aberto={guia} aoFechar={fecharGuia} irPara={irPara} />
    </div>
  );
}

export function App() {
  const [inicio, , definirInicio] = useChamada('inicio:estado');

  if (inicio.estado !== 'pronto') {
    return (
      <div className="entrada">
        <div className="arrasto" aria-hidden="true" />
        <div style={{ width: 'min(520px, 100%)' }}>
          <Resultado chamada={inicio}>{() => null}</Resultado>
        </div>
      </div>
    );
  }
  if (!inicio.dados.pastaTrabalho) return <BoasVindas estado={inicio.dados} aoDefinir={definirInicio} />;
  // A chave troca a casca inteira quando a pasta muda: cada tela relê os dados do banco novo.
  return <Casca key={inicio.dados.pastaTrabalho} estado={inicio.dados} aoMudarPasta={definirInicio} />;
}
