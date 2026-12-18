// As trilhas de sinal de um vídeo longo: uma linha por sinal (volume, reação na fala...), todas na mesma
// régua de tempo, com os candidatos marcados em faixas. Passar o mouse mostra o tempo e a força de cada
// sinal; clicar leva o vídeo para aquele ponto.
import { useRef, useState } from 'react';
import type { AnaliseDaFonte, Candidato } from '../../../../shared/tipos';
import { fmtTempo } from '../../ui/tempo';

const LARGURA = 1000;
const ALTURA = 40;

/** Área de 0 a 1 ao longo do tempo. O desenho estica na horizontal; a espessura do traço não. */
function caminhos(pontos: number[]): { linha: string; area: string } {
  if (!pontos.length) return { linha: '', area: '' };
  const passo = pontos.length > 1 ? LARGURA / (pontos.length - 1) : LARGURA;
  const y = (v: number): string => (ALTURA - 2 - Math.max(0, Math.min(1, v)) * (ALTURA - 6)).toFixed(1);
  const linha = pontos.map((v, i) => `${i ? 'L' : 'M'}${(i * passo).toFixed(1)} ${y(v)}`).join(' ');
  return { linha, area: `${linha} L${LARGURA} ${ALTURA} L0 ${ALTURA} Z` };
}

const valorEm = (pontos: number[], fracao: number): number => pontos[Math.min(pontos.length - 1, Math.max(0, Math.round(fracao * (pontos.length - 1))))] ?? 0;

export function Trilhas({
  analise,
  escolhido,
  aoIrPara,
  aoEscolher,
}: {
  analise: AnaliseDaFonte;
  escolhido: number | null;
  aoIrPara: (segundos: number) => void;
  aoEscolher: (candidato: Candidato) => void;
}) {
  const area = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const dur = Math.max(1, analise.duracao);
  // o combinado soma os sinais (pode passar de 1): entra normalizado pelo próprio pico
  const picoCombinado = Math.max(0.001, ...analise.combinado);
  const linhas = [
    ...analise.sinais.map((s) => ({ id: s.id, nome: s.nome, pontos: s.pontos, forte: false })),
    { id: 'combinado', nome: 'Tudo junto', pontos: analise.combinado.map((v) => v / picoCombinado), forte: true },
  ];
  const pct = (segundos: number): string => `${((Math.max(0, Math.min(dur, segundos)) / dur) * 100).toFixed(3)}%`;

  const fracaoDe = (clientX: number): number | null => {
    const caixa = area.current?.getBoundingClientRect();
    if (!caixa?.width) return null;
    return Math.max(0, Math.min(1, (clientX - caixa.left) / caixa.width));
  };

  const marcas = [0, 0.25, 0.5, 0.75, 1];
  const resumo = `${analise.sinais.map((s) => s.nome).join(', ') || 'Nenhum sinal'} ao longo de ${fmtTempo(dur, 0)}, com ${analise.candidatos.length} ${analise.candidatos.length === 1 ? 'candidato marcado' : 'candidatos marcados'}.`;

  return (
    <div className="trilhas">
      <div className="trilhas-nomes" aria-hidden="true">
        {linhas.map((l) => (
          <span key={l.id} className={l.forte ? 'trilha-nome forte' : 'trilha-nome'}>
            {l.nome}
          </span>
        ))}
      </div>
      <div
        className="trilhas-area"
        ref={area}
        onMouseMove={(e) => setCursor(fracaoDe(e.clientX))}
        onMouseLeave={() => setCursor(null)}
        onClick={(e) => {
          const f = fracaoDe(e.clientX);
          if (f !== null) aoIrPara(f * dur);
        }}
      >
        <div role="img" aria-label={resumo}>
          {linhas.map((l) => {
            const { linha, area: preenchimento } = caminhos(l.pontos);
            return (
              <svg key={l.id} className={l.forte ? 'trilha forte' : 'trilha'} viewBox={`0 0 ${LARGURA} ${ALTURA}`} preserveAspectRatio="none" aria-hidden="true">
                <path className="trilha-area" d={preenchimento} />
                <path className="trilha-linha" d={linha} vectorEffect="non-scaling-stroke" />
              </svg>
            );
          })}
        </div>

        {analise.candidatos.map((c) => (
          <button
            key={c.n}
            type="button"
            className={c.n === escolhido ? 'faixa on' : 'faixa'}
            style={{ left: pct(c.inicio), width: `max(10px, calc(${pct(c.fim)} - ${pct(c.inicio)}))` }}
            aria-label={`Candidato ${c.n}, de ${fmtTempo(c.inicio, 0)} a ${fmtTempo(c.fim, 0)}`}
            onClick={(e) => {
              e.stopPropagation();
              aoEscolher(c);
            }}
          >
            <span className="faixa-n tn">{c.n}</span>
          </button>
        ))}

        {cursor !== null && (
          <>
            <span className="trilhas-cursor" style={{ left: `${cursor * 100}%` }} aria-hidden="true" />
            <div className={cursor > 0.7 ? 'trilhas-dica esq' : 'trilhas-dica'} style={{ left: `${cursor * 100}%` }} aria-hidden="true">
              <strong className="tn">{fmtTempo(cursor * dur, 0)}</strong>
              {analise.sinais.map((s) => (
                <span key={s.id} className="tn">
                  {s.nome} {Math.round(valorEm(s.pontos, cursor) * 100)}%
                </span>
              ))}
            </div>
          </>
        )}

        <div className="trilhas-eixo lb tn" aria-hidden="true">
          {marcas.map((m) => (
            <span key={m} style={{ left: `${m * 100}%` }} className={m === 0 ? 'ini' : m === 1 ? 'fim' : undefined}>
              {fmtTempo(m * dur, 0)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
