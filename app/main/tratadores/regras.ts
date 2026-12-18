// Regras da conta: a lista que a pessoa escreve, a IA que entende uma regra nova e o Revisor, que confere
// cada corte contra elas (sozinho depois de cada prévia, ou quando a pessoa pede).
import fs from 'node:fs';
import path from 'node:path';
import { esquemaConferirRegras, esquemaDispensarRegra, esquemaId, esquemaLigada, esquemaRegra, esquemaTextoDaRegra } from '../../../shared/esquemas';
import type { CorteEditor, MapaDoQuadro, PainelDeRegras, Sugestao } from '../../../shared/tipos';
import { gravarAjuste, lerAjuste } from '../banco/ajustes';
import type { Banco } from '../banco/banco';
import { abrirCorte, chaveDaEdicao, legendaComCredito, mapaDoCorte, roteiroDaDublagem } from '../banco/editor';
import { chaveDaConferencia, conferenciaGuardada, dispensarRegra, gravarRegra, guardarConferencia, listarRegras, montarVereditos, regrasAtivas, removerRegra } from '../banco/regras';
import { bancoAtual, emitir, naPasta, noMotor } from '../estado';
import { conferirCorte, entenderRegra, type CorteParaConferir } from '../ia/regras';
import type { Esquemas, Tratadores } from '../ipc';
import { depoisDaPrevia } from './corte';
import { clienteDaIa, comoSugestao, registrarUso, semChave } from './ia';

type Canais = 'regras:abrir' | 'regras:gravar' | 'regras:remover' | 'regras:automatica' | 'ia:entenderRegra' | 'regras:conferir' | 'regras:dispensar';

const pastaPrevias = (): string => naPasta('cache', 'previas');

const painel = (banco: Banco): PainelDeRegras => ({
  regras: listarRegras(banco),
  automatica: lerAjuste(banco, 'regras.automatica', true),
  iaPronta: !!clienteDaIa(banco),
});

/** O vídeo que o Revisor vai olhar: a prévia em dia, senão o corte final em dia, senão nenhum. */
function videoParaConferir(banco: Banco, corte: CorteEditor): { base: 'previa' | 'final' | 'sem-video'; video: string | null; mapa: MapaDoQuadro | null; srt: string; layout: string | null } {
  if (corte.previa && !corte.previa.desatualizada) {
    return { base: 'previa', video: path.join(pastaPrevias(), String(corte.id), 'corte.mp4'), mapa: corte.previa.mapa, srt: corte.previa.legendaSrt, layout: corte.previa.layout };
  }
  if (corte.video && !corte.renderDesatualizado) {
    return { base: 'final', video: path.join(corte.pasta, 'corte.mp4'), mapa: mapaDoCorte(banco, corte.id, 'final'), srt: roteiroDaDublagem(banco, corte.id)?.roteiro ?? '', layout: null };
  }
  return { base: 'sem-video', video: null, mapa: null, srt: '', layout: null };
}

async function folhaDoCorte(corteId: number, video: string | null, de: 'previa' | 'final'): Promise<CorteParaConferir['quadros']> {
  if (!video || !fs.existsSync(video)) return null;
  try {
    const r = await noMotor<{ arquivo: string; tempos: number[]; colunas: number }>('folhaDeQuadros', {
      video,
      destino: path.join(pastaPrevias(), String(corteId), 'regras.jpg'),
      quadros: 6,
    });
    return { jpegBase64: fs.readFileSync(r.arquivo).toString('base64'), tempos: r.tempos, colunas: r.colunas, de };
  } catch (e) {
    // sem os quadros o Revisor ainda confere o que não depende de ver a tela
    console.warn('[gume] quadros para o Revisor:', e instanceof Error ? e.message.split('\n')[0] : e);
    return null;
  }
}

const emAndamento = new Map<number, Promise<Sugestao<CorteEditor>>>();

async function conferirAgora(corteId: number): Promise<Sugestao<CorteEditor>> {
  const banco = bancoAtual();
  const ia = clienteDaIa(banco);
  if (!ia) return semChave();
  const corte = abrirCorte(banco, corteId, pastaPrevias());
  const e = corte.edicao;
  if (!e) return { tipo: 'sem-sugestao', motivo: 'Esse corte veio da mesa antiga e não tem edição para conferir.' };
  const regras = regrasAtivas(banco);
  // a chave é a do corte como estava quando o Revisor começou: se mudar no meio, a conferência nasce "antiga"
  const chave = chaveDaConferencia(chaveDaEdicao(e), corte.post, regras);
  const { base, video, mapa, srt, layout } = videoParaConferir(banco, corte);
  const quadros = base === 'sem-video' ? null : await folhaDoCorte(corteId, video, base);
  const enquadramento = layout ?? e.layout;

  const r = await conferirCorte(ia.cliente, ia.modelo, regras, {
    conta: lerAjuste(banco, 'conta.sobre', ''),
    criador: corte.criador,
    credito: corte.credito,
    idiomaDaFala: corte.idioma,
    tituloDaFonte: corte.fonte?.titulo ?? corte.nome,
    duracao: e.trechos.reduce((s, t) => s + t.fim - t.inicio, 0),
    trechos: e.trechos.length,
    enquadramento,
    temCamera: mapa ? !!mapa.camera : enquadramento === 'split' && !!e.camera,
    gancho: e.gancho,
    ganchoSegundos: e.ganchoSegundos,
    ganchoPosicao: e.ganchoPosicao,
    legendaModo: e.legenda.modo,
    legendaSrt: e.legenda.modo === 'texto' && e.legenda.texto.trim() ? e.legenda.texto : srt,
    enfase: base === 'previa' && corte.previa ? corte.previa.enfase : e.enfase.modo === 'manual' ? e.enfase.pontos : [],
    dublagem: e.dublagem,
    postLegenda: legendaComCredito(corte.post.legenda, corte.credito),
    hashtags: corte.post.hashtags,
    mapa,
    quadros,
  });
  registrarUso(banco, 'regras', ia.modelo, corteId, r);
  if (r.tipo !== 'ok') return comoSugestao<unknown, CorteEditor>(r, () => null);

  guardarConferencia(banco, corteId, {
    chave,
    base,
    resumo: r.dados.resumo.trim(),
    vereditos: montarVereditos(regras, r.dados.vereditos, conferenciaGuardada(banco, corteId)?.vereditos ?? []),
  });
  emitir('regras:mudou', { corteId });
  return {
    tipo: 'ok',
    dados: abrirCorte(banco, corteId, pastaPrevias()),
    aviso: base === 'sem-video' ? 'Conferido sem ver o vídeo: faça a prévia para o Revisor olhar a tela.' : null,
  };
}

/** Confere o corte contra as regras. Sem `forcar`, devolve a conferência guardada quando ela ainda vale. */
export function conferirRegras(corteId: number, forcar: boolean): Promise<Sugestao<CorteEditor>> {
  const banco = bancoAtual();
  const corte = abrirCorte(banco, corteId, pastaPrevias());
  if (!regrasAtivas(banco).length) {
    return Promise.resolve({ tipo: 'sem-sugestao', motivo: 'A conta ainda não tem regras ligadas. Escreva a primeira na tela Regras.' });
  }
  // a conferência guardada vale enquanto o corte é o mesmo; a que foi feita sem ver o vídeo é refeita
  // assim que houver um vídeo em dia para olhar
  const viuOQueDa = corte.regras?.base !== 'sem-video' || videoParaConferir(banco, corte).base === 'sem-video';
  if (!forcar && corte.regras && !corte.regras.desatualizada && viuOQueDa) return Promise.resolve({ tipo: 'ok', dados: corte, aviso: null });
  const rodando = emAndamento.get(corteId);
  if (rodando) return rodando;
  const promessa = conferirAgora(corteId).finally(() => emAndamento.delete(corteId));
  emAndamento.set(corteId, promessa);
  return promessa;
}

// Depois de cada prévia o Revisor confere sozinho, sem segurar a fila de tarefas nem a tela.
depoisDaPrevia.conferir = (corteId) => {
  const avisar = (e: unknown): void => console.warn('[gume] conferência das regras:', e instanceof Error ? e.message : e);
  // nada daqui pode derrubar a prévia que acabou de ficar pronta
  try {
    const banco = bancoAtual();
    if (!lerAjuste(banco, 'regras.automatica', true) || !clienteDaIa(banco)) return;
    conferirRegras(corteId, false).catch(avisar);
  } catch (e) {
    avisar(e);
  }
};

export const tratadoresDeRegras: Pick<Tratadores, Canais> = {
  'regras:abrir': () => painel(bancoAtual()),
  'regras:gravar': (entrada) => {
    const banco = bancoAtual();
    gravarRegra(banco, entrada);
    return painel(banco);
  },
  'regras:remover': (id) => {
    const banco = bancoAtual();
    removerRegra(banco, id);
    return painel(banco);
  },
  'regras:automatica': ({ ligada }) => {
    const banco = bancoAtual();
    gravarAjuste(banco, 'regras.automatica', ligada);
    return painel(banco);
  },

  'ia:entenderRegra': async ({ texto }) => {
    const banco = bancoAtual();
    const ia = clienteDaIa(banco);
    if (!ia) return semChave();
    const r = await entenderRegra(ia.cliente, ia.modelo, { conta: lerAjuste(banco, 'conta.sobre', ''), rascunho: texto, existentes: regrasAtivas(banco) });
    registrarUso(banco, 'regra', ia.modelo, null, r);
    return comoSugestao(r, (d) => {
      const escrita = d.texto.trim().replace(/\s+/g, ' ').slice(0, 400);
      return escrita.length >= 4 ? { texto: escrita, area: d.area, rigor: d.rigor, como: d.como.trim().slice(0, 400), duvida: d.duvida.trim() } : null;
    });
  },

  'regras:conferir': ({ corteId, forcar }) => conferirRegras(corteId, forcar),
  'regras:dispensar': ({ corteId, regraId, dispensada }) => {
    const banco = bancoAtual();
    dispensarRegra(banco, corteId, regraId, dispensada);
    emitir('regras:mudou', { corteId });
    return abrirCorte(banco, corteId, pastaPrevias());
  },
};

export const esquemasDeRegras: Pick<Esquemas, Exclude<Canais, 'regras:abrir'>> = {
  'regras:gravar': esquemaRegra,
  'regras:remover': esquemaId,
  'regras:automatica': esquemaLigada,
  'ia:entenderRegra': esquemaTextoDaRegra,
  'regras:conferir': esquemaConferirRegras,
  'regras:dispensar': esquemaDispensarRegra,
};
