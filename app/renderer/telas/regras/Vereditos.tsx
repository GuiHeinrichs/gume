// O que o Revisor disse de um corte, do jeito que a pessoa lê: o mapa do quadro (onde cada coisa ficou
// no vídeo, com a invasão da câmera em vermelho) e um veredito por regra. Usado no editor e na tela Regras.
import type { AreaDaRegra, CampoDaCorrecao, ConferenciaDoCorte, FaixaDoQuadro, MapaDoQuadro, RigorDaRegra, SituacaoDaRegra, Veredito } from '../../../../shared/tipos';
import { Icone, type NomeIcone } from '../../ui/icones';
import { fmtQuando } from '../../ui/tempo';

export const AREAS: { id: AreaDaRegra; nome: string; sobre: string }[] = [
  { id: 'tela', nome: 'Na tela', sobre: 'O que aparece no vídeo e onde' },
  { id: 'gancho', nome: 'Gancho', sobre: 'O texto do gancho' },
  { id: 'legenda', nome: 'Legenda do vídeo', sobre: 'A legenda queimada no vídeo' },
  { id: 'post', nome: 'Post', sobre: 'Legenda do post e hashtags' },
  { id: 'corte', nome: 'Escolha do corte', sobre: 'Momento, duração, começo e fim' },
  { id: 'geral', nome: 'Geral', sobre: 'Vale para tudo' },
];

export const nomeDaArea = (area: AreaDaRegra): string => AREAS.find((a) => a.id === area)?.nome ?? 'Geral';

export const RIGORES: { id: RigorDaRegra; nome: string }[] = [
  { id: 'trava', nome: 'Segura a publicação' },
  { id: 'aviso', nome: 'Só avisa' },
];

const ALTURA = 1920;
const pct = (px: number): string => `${Math.max(0, Math.min(100, (px / ALTURA) * 100)).toFixed(2)}%`;
const faixa = (f: FaixaDoQuadro): { top: string; height: string } => ({ top: pct(f.topo), height: pct(f.base - f.topo) });

/** Quanto um texto entra na faixa da câmera, em pixels do vídeo (0 = fora). */
const invasao = (texto: FaixaDoQuadro | null, camera: FaixaDoQuadro | null): number =>
  texto && camera ? Math.max(0, Math.min(texto.base, camera.base) - Math.max(texto.topo, camera.topo)) : 0;

/** O que o mapa mostra, em frases (também é o texto alternativo do desenho). */
export function notasDoMapa(mapa: MapaDoQuadro): { texto: string; invade: boolean }[] {
  if (!mapa.camera) return [{ texto: 'Enquadramento sem câmera separada', invade: false }];
  const itens: [string, FaixaDoQuadro | null][] = [
    ['O gancho', mapa.gancho],
    ['A legenda', mapa.legenda],
    ['O emoji', mapa.emoji],
  ];
  return itens
    .filter(([, f]) => f)
    .map(([nome, f]) => {
      const px = invasao(f, mapa.camera);
      return px > 0 ? { texto: `${nome} entra ${px} px na câmera`, invade: true } : { texto: `${nome} fica fora da câmera`, invade: false };
    });
}

/**
 * O quadro do corte (9:16) em miniatura: a faixa da câmera, o gancho, a legenda e o emoji onde o
 * renderizador os pôs. Texto sobre a câmera aparece riscado em vermelho.
 */
export function MapaDoQuadroDesenho({ mapa, nota }: { mapa: MapaDoQuadro; nota?: string }) {
  const notas = notasDoMapa(mapa);
  const cam = mapa.camera;
  const invasoes = [mapa.gancho, mapa.legenda, mapa.emoji]
    .map((f) => (f && cam && invasao(f, cam) > 0 ? { topo: Math.max(f.topo, cam.topo), base: Math.min(f.base, cam.base) } : null))
    .filter((f): f is FaixaDoQuadro => !!f);
  return (
    <figure className="mapa">
      <div className="mapa-quadro" role="img" aria-label={`Mapa do quadro. ${notas.map((n) => n.texto).join('. ')}.`}>
        {cam && (
          <>
            <span className="mapa-faixa mapa-camera" style={faixa(cam)}>
              câmera
            </span>
            <span className="mapa-faixa mapa-jogo" style={{ top: pct(cam.base), height: pct(ALTURA - cam.base) }}>
              jogo
            </span>
          </>
        )}
        {mapa.legenda && (
          <span className="mapa-faixa mapa-legenda" style={faixa(mapa.legenda)}>
            legenda
          </span>
        )}
        {mapa.gancho && (
          <span className="mapa-faixa mapa-gancho" style={faixa(mapa.gancho)}>
            gancho
          </span>
        )}
        {mapa.emoji && <span className="mapa-faixa mapa-emoji" style={faixa(mapa.emoji)} />}
        {invasoes.map((f, i) => (
          <span key={i} className="mapa-faixa mapa-invasao" style={faixa(f)} />
        ))}
      </div>
      <figcaption>
        <ul className="mapa-notas">
          {notas.map((n) => (
            <li key={n.texto} className={n.invade ? 'invade' : undefined}>
              {n.texto}
            </li>
          ))}
        </ul>
        {nota && <span className="lb">{nota}</span>}
      </figcaption>
    </figure>
  );
}

const SITUACOES: Record<SituacaoDaRegra, { nome: string; icone: NomeIcone; classe: string }> = {
  quebra: { nome: 'Quebra', icone: 'falhou', classe: 'quebra' },
  'nao-avaliada': { nome: 'Não deu para conferir', icone: 'duvida', classe: 'incerta' },
  cumpre: { nome: 'Cumpre', icone: 'feito', classe: 'cumpre' },
};

const ORDEM: SituacaoDaRegra[] = ['quebra', 'nao-avaliada', 'cumpre'];

const NOME_DO_CAMPO: Record<CampoDaCorrecao, string> = {
  gancho: 'Trocar o gancho por',
  ganchoPosicao: 'Mudar a posição do gancho para',
  legendaDoPost: 'Trocar a legenda do post por',
  hashtags: 'Trocar as hashtags por',
};

const valorDaCorrecao = (c: NonNullable<Veredito['correcao']>): string =>
  c.campo === 'ganchoPosicao' ? (c.valor === 'jogo' ? 'Abaixo da câmera' : 'Sobre a emenda') : c.valor;

/** Resumo em números: "3 cumprem · 1 quebra". */
export function contagem(c: ConferenciaDoCorte): { cumpre: number; quebra: number; incerta: number } {
  const de = (s: SituacaoDaRegra): number => c.vereditos.filter((v) => v.situacao === s).length;
  return { cumpre: de('cumpre'), quebra: de('quebra'), incerta: de('nao-avaliada') };
}

function UmVeredito({
  v,
  antiga,
  aoAplicar,
  aoDispensar,
}: {
  v: Veredito;
  antiga: boolean;
  aoAplicar?: (correcao: NonNullable<Veredito['correcao']>) => void;
  aoDispensar?: (regraId: number, dispensada: boolean) => void;
}) {
  const s = SITUACOES[v.situacao];
  const segura = v.situacao === 'quebra' && v.rigor === 'trava' && !v.dispensada;
  return (
    <li className={`veredito ${s.classe}${v.dispensada ? ' dispensada' : ''}`}>
      <span className="veredito-marca" aria-hidden="true">
        <Icone nome={s.icone} tamanho={13} traco={3} />
      </span>
      <div className="veredito-corpo">
        <p className="veredito-regra">
          <span className="so-leitor">{s.nome}: </span>
          {v.texto}
        </p>
        {v.porque && <p className="lb">{v.porque}</p>}
        {v.situacao === 'quebra' && (
          <>
            {segura && (
              <span className="ch r">
                <Icone nome="trava" tamanho={12} traco={2.4} />
                Segura a publicação
              </span>
            )}
            {v.dispensada && <span className="ch">Você decidiu seguir mesmo assim</span>}
            {v.comoCorrigir && !v.dispensada && <p className="veredito-como">{v.comoCorrigir}</p>}
            {v.correcao && !v.dispensada && (
              <div className="veredito-correcao">
                <span className="lb">{NOME_DO_CAMPO[v.correcao.campo]}</span>
                <p>{valorDaCorrecao(v.correcao)}</p>
              </div>
            )}
            {(aoAplicar || aoDispensar) && !antiga && (
              <div className="acoes">
                {aoAplicar && v.correcao && !v.dispensada && (
                  <button type="button" className="bt pq pr" onClick={() => v.correcao && aoAplicar(v.correcao)}>
                    <Icone nome="corrigir" tamanho={16} />
                    Aplicar correção
                  </button>
                )}
                {aoDispensar && (
                  <button type="button" className="bt pq txt" onClick={() => aoDispensar(v.regraId, !v.dispensada)}>
                    {v.dispensada ? 'Voltar a valer neste corte' : 'Seguir mesmo assim'}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </li>
  );
}

/**
 * Os vereditos de um corte. O que quebra vem primeiro e aberto; o que cumpre fica recolhido numa linha.
 * `aoAplicar` e `aoDispensar` só existem onde dá para mexer no corte (o editor).
 */
export function Vereditos({
  conferencia,
  aoAplicar,
  aoDispensar,
}: {
  conferencia: ConferenciaDoCorte;
  aoAplicar?: (correcao: NonNullable<Veredito['correcao']>) => void;
  aoDispensar?: (regraId: number, dispensada: boolean) => void;
}) {
  const ordenados = [...conferencia.vereditos].sort((a, b) => ORDEM.indexOf(a.situacao) - ORDEM.indexOf(b.situacao));
  const atencao = ordenados.filter((v) => v.situacao !== 'cumpre');
  const cumprem = ordenados.filter((v) => v.situacao === 'cumpre');
  const item = (v: Veredito) => <UmVeredito key={v.regraId} v={v} antiga={conferencia.desatualizada} aoAplicar={aoAplicar} aoDispensar={aoDispensar} />;
  return (
    <div className="vereditos">
      {atencao.length > 0 && <ul>{atencao.map(item)}</ul>}
      {cumprem.length > 0 &&
        (atencao.length > 0 ? (
          <details className="vereditos-cumprem">
            <summary>
              {cumprem.length} {cumprem.length === 1 ? 'regra cumprida' : 'regras cumpridas'}
            </summary>
            <ul>{cumprem.map(item)}</ul>
          </details>
        ) : (
          <ul>{cumprem.map(item)}</ul>
        ))}
    </div>
  );
}

/** A linha de cima de uma conferência: o placar em chips e de onde o Revisor olhou. */
export function ResumoDaConferencia({ conferencia }: { conferencia: ConferenciaDoCorte }) {
  const n = contagem(conferencia);
  const base = conferencia.base === 'previa' ? 'olhando a prévia' : conferencia.base === 'final' ? 'olhando o corte pronto' : 'sem ver o vídeo';
  return (
    <div className="conf-resumo">
      <div className="acoes">
        {n.quebra > 0 && (
          <span className="ch r">
            {n.quebra} {n.quebra === 1 ? 'quebra' : 'quebram'}
          </span>
        )}
        {n.incerta > 0 && <span className="ch y">{n.incerta} sem conferir</span>}
        {n.cumpre > 0 && (
          <span className="ch g">
            {n.cumpre} {n.cumpre === 1 ? 'cumpre' : 'cumprem'}
          </span>
        )}
      </div>
      <span className="lb">
        Conferido em {fmtQuando(conferencia.feitaEm)}, {base}
      </span>
    </div>
  );
}
