// Sugestões da IA no editor. A chave fica no cofre e só este processo fala com a API; sem chave,
// com recusa ou com falha, a resposta é "sem sugestão" e o fluxo manual continua.
import fs from 'node:fs';
import path from 'node:path';
import { esquemaConta, esquemaId, esquemaQuadro, esquemaRevisarLegenda } from '../../../shared/esquemas';
import type { AreaDaRegra, CorteEditor, Sugestao, UsoIa } from '../../../shared/tipos';
import { gravarAjuste, lerAjuste } from '../banco/ajustes';
import type { Banco } from '../banco/banco';
import { ErroDeUso } from '../banco/criadores';
import { abrirCorte } from '../banco/editor';
import { fontePorId } from '../banco/fontes';
import { regrasAtivas, textoDasRegras } from '../banco/regras';
import { bancoAtual, estado, fila, naPasta, noMotor, tarefaNoMotor } from '../estado';
import { MODELO_PADRAO } from '../ia/chave';
import { criarCliente, type ClienteIa, type RespostaIa } from '../ia/pedir';
import { acharCamera, cameraNoQuadro, revisarLegenda, sugerirGanchos, sugerirPost, type ContextoDoCorte } from '../ia/sugestoes';
import type { Esquemas, Tratadores } from '../ipc';
import { quadroDaFonte } from './corte';

type Canais = 'ia:sugerirGancho' | 'ia:sugerirPost' | 'ia:revisarLegenda' | 'ia:acharCamera' | 'ia:uso' | 'conta:ler' | 'conta:gravar';

const SEM_CHAVE = 'Guarde sua chave da Anthropic em Ajustes para receber sugestões. Sem ela, o app continua funcionando no manual.';
const RECUSA = 'A IA preferiu não sugerir nada desta vez. Dá para seguir escrevendo à mão.';

/** Os testes de ponta a ponta trocam o cliente por um de mentira; no uso normal ele nasce da chave guardada. */
let clienteDeTeste: ClienteIa | null = null;
export function usarClienteDeTeste(cliente: ClienteIa | null): void {
  clienteDeTeste = cliente;
}

export function clienteDaIa(banco: Banco): { cliente: ClienteIa; modelo: string } | null {
  const modelo = lerAjuste(banco, 'ia.modelo', MODELO_PADRAO);
  if (clienteDeTeste) return { cliente: clienteDeTeste, modelo };
  const chave = estado.cofre?.lerChave();
  return chave ? { cliente: criarCliente(chave), modelo } : null;
}

export function registrarUso(banco: Banco, finalidade: string, modelo: string, corteId: number | null, r: RespostaIa<unknown>): void {
  if (!r.uso) return;
  banco.rodar(
    `insert into uso_ia (quando, finalidade, modelo, corte_id, entrada, saida, cache_leitura, cache_escrita, recusada)
     values (:quando, :finalidade, :modelo, :corteId, :entrada, :saida, :cacheLeitura, :cacheEscrita, :recusada)`,
    {
      quando: new Date().toISOString(),
      finalidade,
      modelo,
      corteId,
      entrada: r.uso.entrada,
      saida: r.uso.saida,
      cacheLeitura: r.uso.cacheLeitura,
      cacheEscrita: r.uso.cacheEscrita,
      recusada: r.tipo === 'recusa' ? 1 : 0,
    },
  );
}

export function usoDaIa(banco: Banco): UsoIa {
  const total = banco.uma<Record<string, number>>(
    `select count(*) as chamadas, coalesce(sum(entrada + cache_leitura + cache_escrita), 0) as entrada, coalesce(sum(saida), 0) as saida,
       coalesce(sum(recusada), 0) as recusadas, count(distinct corte_id) as cortes
     from uso_ia`,
  );
  const porFinalidade = banco.todas<Record<string, number | string>>(
    `select finalidade, count(*) as chamadas, sum(entrada + cache_leitura + cache_escrita) as entrada, sum(saida) as saida
     from uso_ia group by finalidade order by sum(entrada + saida) desc`,
  );
  return {
    chamadas: Number(total?.chamadas ?? 0),
    entrada: Number(total?.entrada ?? 0),
    saida: Number(total?.saida ?? 0),
    recusadas: Number(total?.recusadas ?? 0),
    cortes: Number(total?.cortes ?? 0),
    porFinalidade: porFinalidade.map((l) => ({ finalidade: String(l.finalidade), chamadas: Number(l.chamadas), entrada: Number(l.entrada), saida: Number(l.saida) })),
  };
}

export function comoSugestao<T, D>(r: RespostaIa<T>, converter: (dados: T) => D | null, aviso: string | null = null): Sugestao<D> {
  if (r.tipo === 'recusa') return { tipo: 'sem-sugestao', motivo: RECUSA };
  if (r.tipo === 'falha') return { tipo: 'sem-sugestao', motivo: r.mensagem };
  const dados = converter(r.dados);
  return dados === null ? { tipo: 'sem-sugestao', motivo: 'A IA não trouxe nada aproveitável desta vez.' } : { tipo: 'ok', dados, aviso };
}

/** O que é dito nos trechos: o texto revisado, a legenda da última prévia ou uma transcrição feita agora. */
export async function falaDoCorte(corte: CorteEditor): Promise<{ fala: string; aviso: string | null }> {
  const e = corte.edicao;
  if (!e || !e.trechos.length) throw new ErroDeUso('Marque os trechos do corte antes de pedir sugestão.');
  if (e.legenda.modo === 'texto' && e.legenda.texto.trim()) return { fala: e.legenda.texto, aviso: null };
  if (corte.previa && !corte.previa.desatualizada && corte.previa.legendaSrt.trim()) return { fala: corte.previa.legendaSrt, aviso: null };
  if (!corte.fonte?.caminho || !corte.fonte.existe) return { fala: '', aviso: 'Sugestão feita sem ouvir o corte: o vídeo da fonte saiu do lugar.' };

  const { fim } = fila.enfileirar({
    tipo: 'transcricao',
    titulo: `Transcrição: ${corte.titulo || corte.nome}`,
    alvo: { tipo: 'corte', id: corte.id },
    rodar: (controle) =>
      tarefaNoMotor<{ disponivel: boolean; srt: string }>(controle, 'falaDosTrechos', {
        fonte: corte.fonte?.caminho,
        trechos: e.trechos.map((t) => [t.inicio, t.fim]),
        pasta: naPasta('cache', 'previas', String(corte.id)),
        cacheWhisper: naPasta('cache', 'whisper'),
      }),
  });
  try {
    const r = await fim;
    if (!r.disponivel) return { fala: '', aviso: 'Sugestão feita sem ouvir o corte: o Whisper não está configurado em Ajustes.' };
    return { fala: r.srt, aviso: r.srt.trim() ? null : 'A transcrição não achou fala nos trechos.' };
  } catch (erro) {
    return { fala: '', aviso: `Sugestão feita sem ouvir o corte: a transcrição falhou (${erro instanceof Error ? erro.message.split('\n')[0] : String(erro)}).` };
  }
}

/** Preenchido pelas fases de desempenho e radar: o que a conta ensinou e as hashtags em alta. */
export const fontesDeContexto: {
  aprendizado: (banco: Banco) => string;
  hashtagsDoRadar: (banco: Banco) => string[];
  /** Quanto cada candidato de Momentos combina com o que a conta já ensinou. null = ainda sem dados. */
  afinidade: (banco: Banco) => { avaliar: (c: { inicio: number; fim: number; trecho: string }) => { nota: number; motivo: string | null }; aviso: string | null } | null;
} = {
  aprendizado: () => '',
  hashtagsDoRadar: () => [],
  afinidade: () => null,
};

/** As regras da conta que falam destes assuntos, prontas para entrar nas instruções de um pedido. */
export const regrasPara = (banco: Banco, ...areas: AreaDaRegra[]): string => textoDasRegras(regrasAtivas(banco, areas.length ? areas : undefined));

async function contextoDoCorte(banco: Banco, corte: CorteEditor, areas: AreaDaRegra[]): Promise<{ contexto: ContextoDoCorte; aviso: string | null }> {
  const { fala, aviso } = await falaDoCorte(corte);
  const e = corte.edicao;
  return {
    aviso,
    contexto: {
      conta: lerAjuste(banco, 'conta.sobre', ''),
      criador: corte.criador,
      proprio: !corte.credito && corte.direitos === 'ok' && corte.criador === 'Gameplay própria',
      credito: corte.credito,
      idiomaDaFala: corte.idioma,
      tituloDaFonte: corte.fonte?.titulo ?? corte.nome,
      duracao: e ? e.trechos.reduce((s, t) => s + t.fim - t.inicio, 0) : (corte.duracao ?? 0),
      gancho: e?.gancho ?? '',
      fala,
      aprendizado: fontesDeContexto.aprendizado(banco),
      hashtagsDoRadar: fontesDeContexto.hashtagsDoRadar(banco),
      regras: regrasPara(banco, ...areas),
    },
  };
}

export const semChave = <T>(): Sugestao<T> => ({ tipo: 'sem-sugestao', motivo: SEM_CHAVE });

export const tratadoresDeIa: Pick<Tratadores, Canais> = {
  'ia:sugerirGancho': async (corteId) => {
    const banco = bancoAtual();
    const ia = clienteDaIa(banco);
    if (!ia) return semChave();
    const corte = abrirCorte(banco, corteId, naPasta('cache', 'previas'));
    const { contexto, aviso } = await contextoDoCorte(banco, corte, ['gancho', 'tela']);
    const r = await sugerirGanchos(ia.cliente, ia.modelo, contexto);
    registrarUso(banco, 'gancho', ia.modelo, corteId, r);
    return comoSugestao(
      r,
      (d) => {
        const ganchos = d.ganchos.map((g) => ({ texto: g.texto.trim().slice(0, 120), porque: g.porque.trim() })).filter((g) => g.texto);
        return ganchos.length ? ganchos.slice(0, 5) : null;
      },
      aviso,
    );
  },

  'ia:sugerirPost': async (corteId) => {
    const banco = bancoAtual();
    const ia = clienteDaIa(banco);
    if (!ia) return semChave();
    const corte = abrirCorte(banco, corteId, naPasta('cache', 'previas'));
    const { contexto, aviso } = await contextoDoCorte(banco, corte, ['post']);
    const r = await sugerirPost(ia.cliente, ia.modelo, contexto);
    registrarUso(banco, 'post', ia.modelo, corteId, r);
    return comoSugestao(
      r,
      (d) => {
        const hashtags = d.hashtags
          .map((h) => h.trim().replace(/\s+/g, ''))
          .filter(Boolean)
          .map((h) => (h.startsWith('#') ? h : `#${h}`));
        const legenda = d.legenda.trim();
        return legenda ? { legenda: legenda.slice(0, 4000), hashtags: [...new Set(hashtags)].slice(0, 8).join(' ') } : null;
      },
      aviso,
    );
  },

  'ia:revisarLegenda': async ({ corteId, texto, traduzir }) => {
    const banco = bancoAtual();
    const ia = clienteDaIa(banco);
    if (!ia) return semChave();
    const corte = abrirCorte(banco, corteId, naPasta('cache', 'previas'));
    const e = corte.edicao;
    const contexto: ContextoDoCorte = {
      conta: lerAjuste(banco, 'conta.sobre', ''),
      criador: corte.criador,
      proprio: corte.criador === 'Gameplay própria',
      credito: corte.credito,
      idiomaDaFala: corte.idioma,
      tituloDaFonte: corte.fonte?.titulo ?? corte.nome,
      duracao: e ? e.trechos.reduce((s, t) => s + t.fim - t.inicio, 0) : (corte.duracao ?? 0),
      gancho: e?.gancho ?? '',
      fala: '',
      aprendizado: '',
      hashtagsDoRadar: [],
      regras: regrasPara(banco, 'legenda'),
    };
    const r = await revisarLegenda(ia.cliente, ia.modelo, contexto, texto, traduzir);
    registrarUso(banco, traduzir ? 'traducao' : 'revisao', ia.modelo, corteId, r);
    return comoSugestao(r, (d) => ({ texto: d.srt.trim() + '\n', mudancas: d.mudancas.map((m) => m.trim()).filter(Boolean) }));
  },

  'ia:acharCamera': async ({ fonteId, t }) => {
    const banco = bancoAtual();
    const ia = clienteDaIa(banco);
    if (!ia) return { ...semChave(), quadro: null };
    const fonte = fontePorId(banco, fonteId);
    if (!fonte.caminho || !fonte.existe) throw new ErroDeUso('O vídeo da fonte saiu do lugar.');
    const quadro = await quadroDaFonte(fonteId, t);
    const comGrade = naPasta('cache', 'quadros', String(fonteId), `grade-${Math.round(t * 10)}.jpg`);
    if (!fs.existsSync(comGrade)) await noMotor('tirarQuadro', { caminho: fonte.caminho, t, destino: comGrade, grade: true });
    const jpegBase64 = fs.readFileSync(path.resolve(comGrade)).toString('base64');
    const r = await acharCamera(ia.cliente, ia.modelo, { jpegBase64, largura: quadro.largura, altura: quadro.altura });
    registrarUso(banco, 'camera', ia.modelo, null, r);
    if (r.tipo === 'ok' && !r.dados.encontrada) {
      return { tipo: 'sem-sugestao', motivo: `A IA não viu webcam neste quadro${r.dados.observacao ? ` (${r.dados.observacao})` : ''}. Tente outro momento do vídeo.`, quadro };
    }
    const sugestao = comoSugestao(r, (d) => {
      const camera = cameraNoQuadro(d, quadro.largura, quadro.altura);
      return camera ? { camera, observacao: d.observacao.trim() } : null;
    });
    return { ...sugestao, quadro };
  },

  'ia:uso': () => usoDaIa(bancoAtual()),

  'conta:ler': () => ({ sobre: lerAjuste(bancoAtual(), 'conta.sobre', '') }),
  'conta:gravar': ({ sobre }) => {
    gravarAjuste(bancoAtual(), 'conta.sobre', sobre.trim());
    return { sobre: sobre.trim() };
  },
};

export const esquemasDeIa: Pick<Esquemas, Exclude<Canais, 'ia:uso' | 'conta:ler'>> = {
  'conta:gravar': esquemaConta,
  'ia:sugerirGancho': esquemaId,
  'ia:sugerirPost': esquemaId,
  'ia:revisarLegenda': esquemaRevisarLegenda,
  'ia:acharCamera': esquemaQuadro,
};
