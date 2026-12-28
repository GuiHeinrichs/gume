// Limpeza de espaço: apaga o vídeo de cortes já publicados há tempo e, se a pessoa quiser, os vídeos
// originais que o app baixou. O registro (título, legenda, miniatura, números) fica. Sem Electron.
//
// O que nunca entra: rascunho, corte na fila, corte marcado para manter, vídeo que a pessoa adicionou do
// computador e qualquer arquivo fora da pasta de trabalho. Na dúvida (sem data de publicação), fica.
import fs from 'node:fs';
import path from 'node:path';
import type { AjustesDaLimpeza, FeitoNaLimpeza, ItemDaLimpeza, ListaDaLimpeza, PainelDaLimpeza } from '../../../shared/tipos';
import type { Controle } from '../tarefas';
import { gravarAjuste, lerAjuste } from './ajustes';
import { horaLocal, lerJson, type Banco } from './banco';
import { BASE_DOS_CORTES } from './cortes';
import { ErroDeUso } from './criadores';

const PADRAO: AjustesDaLimpeza = { automatica: false, dias: 30, fontes: false };

export interface LugarDaLimpeza {
  pastaTrabalho: string;
  /** Há tarefa na fila mexendo neste corte ou nesta fonte? */
  ocupado?: (tipo: 'corte' | 'fonte', id: number) => boolean;
  agora?: Date;
}

interface Alvo extends ItemDaLimpeza {
  arquivos: string[];
}

interface LinhaDeCorte {
  id: number;
  titulo: string;
  nome: string;
  pasta: string;
  manter: number;
  fonte_id: number | null;
  fonte_local: string | null;
  render: string | null;
  dublagem: string | null;
  situacao: string;
  status: string | null;
  publicado_em: string | null;
  publicar_em: string | null;
  enviado_em: string | null;
}

// ---------- Ajustes ----------

const chaveDe = (a: Pick<AjustesDaLimpeza, 'dias' | 'fontes'>): string => `${a.dias}|${a.fontes}`;

export const lerAjustesDaLimpeza = (banco: Banco): AjustesDaLimpeza => ({ ...PADRAO, ...lerAjuste<Partial<AjustesDaLimpeza>>(banco, 'limpeza', {}) });

export function abrirLimpeza(banco: Banco): PainelDaLimpeza {
  const ajustes = lerAjustesDaLimpeza(banco);
  const l = banco.uma<{ feita_em: string; automatica: number; bytes: number; itens: string }>('select * from limpezas order by id desc limit 1');
  return {
    ajustes,
    conferida: lerAjuste(banco, 'limpeza.conferida', '') === chaveDe(ajustes),
    ultima: l ? { feitaEm: String(l.feita_em), automatica: Number(l.automatica) === 1, bytes: Number(l.bytes), itens: lerJson<string[]>(l.itens, []) } : null,
  };
}

/** O automático só liga depois de a pessoa ver a lista com estes mesmos ajustes: apagar não tem volta. */
export function gravarAjustesDaLimpeza(banco: Banco, novos: AjustesDaLimpeza): PainelDaLimpeza {
  if (novos.automatica && lerAjuste(banco, 'limpeza.conferida', '') !== chaveDe(novos)) {
    throw new ErroDeUso('Veja primeiro a lista do que seria apagado com estes ajustes.');
  }
  gravarAjuste(banco, 'limpeza', novos);
  return abrirLimpeza(banco);
}

export function manterCorte(banco: Banco, corteId: number, manter: boolean): void {
  const r = banco.rodar('update cortes set manter = :manter where id = :id', { id: corteId, manter: manter ? 1 : 0 });
  if (!r.mudancas) throw new ErroDeUso('Esse corte não existe mais.');
}

// ---------- O que pode sair ----------

/** O tamanho de um arquivo comum que está mesmo dentro de `raiz` (atalhos e junções não enganam), ou null. */
function tamanhoDentro(raiz: string, arquivo: string): number | null {
  try {
    const s = fs.lstatSync(arquivo);
    if (!s.isFile()) return null;
    const r = path.relative(fs.realpathSync.native(raiz), fs.realpathSync.native(arquivo));
    return !r || r.startsWith('..') || path.isAbsolute(r) ? null : s.size;
  } catch {
    return null;
  }
}

/** "AAAA-MM-DD HH:MM" (horário local) ou ISO → milissegundos. NaN se não for data. */
const emMs = (texto: string | null | undefined): number => (texto ? Date.parse(texto.includes('T') ? texto : texto.replace(' ', 'T')) : NaN);

/** Desde quando o corte está parado: a publicação ou o último render, o que veio depois. null = não dá para saber. */
function paradoDesde(k: LinhaDeCorte): number | null {
  if (k.situacao !== 'no-ar') return null;
  const foi = emMs(k.publicado_em ?? (k.status === 'agendado' ? k.publicar_em : k.enviado_em));
  if (Number.isNaN(foi)) return null;
  const depois = [lerJson<{ feitoEm?: string } | null>(k.render, null)?.feitoEm, lerJson<{ feitaEm?: string } | null>(k.dublagem, null)?.feitaEm];
  return Math.max(foi, ...depois.map(emMs).filter((n) => !Number.isNaN(n)));
}

const mesmoArquivo = (a: string, b: string): boolean => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function acharAlvos(banco: Banco, lugar: LugarDaLimpeza): { cortes: Alvo[]; fontes: Alvo[]; mantidos: { id: number; titulo: string }[] } {
  const { dias, fontes: comFontes } = lerAjustesDaLimpeza(banco);
  const agora = lugar.agora ?? new Date();
  const limite = agora.getTime() - dias * 86_400_000;
  const ocupado = lugar.ocupado ?? (() => false);
  const linhas = banco.todas<LinhaDeCorte>(
    `with t as (${BASE_DOS_CORTES})
     select k.id, k.titulo, k.nome, k.pasta, k.manter, k.fonte_id, k.fonte_local, k.render, k.dublagem, t.situacao,
       p.status, p.publicado_em, p.publicar_em, p.enviado_em
     from cortes k join t on t.id = k.id left join posts p on p.corte_id = k.id
     order by k.data, k.id`,
    { agora: horaLocal(agora) },
  );
  const liberado = (k: LinhaDeCorte): boolean => {
    const desde = paradoDesde(k);
    return Number(k.manter) !== 1 && desde !== null && desde <= limite && !ocupado('corte', Number(k.id));
  };
  const alvo = (raiz: string, id: number, titulo: string, desde: number, candidatos: string[]): Alvo | null => {
    const achados = candidatos.map((a) => ({ a, bytes: tamanhoDentro(raiz, a) })).filter((x): x is { a: string; bytes: number } => x.bytes !== null);
    if (!achados.length) return null;
    return { id, titulo, quando: horaLocal(new Date(desde)), bytes: achados.reduce((s, x) => s + x.bytes, 0), arquivos: achados.map((x) => x.a) };
  };

  const cortes: Alvo[] = [];
  for (const k of linhas) {
    if (!liberado(k)) continue;
    const a = alvo(lugar.pastaTrabalho, Number(k.id), String(k.titulo || k.nome), paradoDesde(k) ?? 0, [
      path.join(k.pasta, 'corte.mp4'),
      path.join(k.pasta, 'dublado', 'corte.mp4'),
      path.join(lugar.pastaTrabalho, 'cache', 'previas', String(k.id), 'corte.mp4'),
    ]);
    if (a) cortes.push(a);
  }

  const fontes: Alvo[] = [];
  if (comFontes) {
    const baixadas = banco.todas<{ id: number; titulo: string; caminho: string; criado_em: string; atualizado_em: string; feita_em: string | null }>(
      `select f.id, f.titulo, f.caminho, f.criado_em, f.atualizado_em, a.feita_em
       from fontes f left join analises a on a.fonte_id = f.id
       where f.tipo = 'link' and f.caminho is not null order by f.criado_em, f.id`,
    );
    for (const f of baixadas) {
      const usos = linhas.filter((k) => Number(k.fonte_id) === Number(f.id) || (k.fonte_local && mesmoArquivo(k.fonte_local, f.caminho)));
      if (ocupado('fonte', Number(f.id)) || !usos.every(liberado)) continue;
      const datas = [f.criado_em, f.atualizado_em, f.feita_em].map(emMs).filter((n) => !Number.isNaN(n));
      const desde = Math.max(...datas, ...usos.map((k) => paradoDesde(k) ?? Infinity));
      if (!datas.length || desde > limite) continue;
      const a = alvo(path.join(lugar.pastaTrabalho, 'fontes'), Number(f.id), String(f.titulo), desde, [f.caminho]);
      if (a) fontes.push(a);
    }
  }
  const mantidos = linhas.filter((k) => Number(k.manter) === 1).map((k) => ({ id: Number(k.id), titulo: String(k.titulo || k.nome) }));
  return { cortes, fontes, mantidos };
}

const semArquivos = ({ id, titulo, quando, bytes }: Alvo): ItemDaLimpeza => ({ id, titulo, quando, bytes });

export function listarLimpeza(banco: Banco, lugar: LugarDaLimpeza): ListaDaLimpeza {
  const { cortes, fontes, mantidos } = acharAlvos(banco, lugar);
  let livre: number | null = null;
  try {
    const s = fs.statfsSync(lugar.pastaTrabalho);
    livre = s.bavail * s.bsize;
  } catch {}
  return { cortes: cortes.map(semArquivos), fontes: fontes.map(semArquivos), mantidos, bytes: [...cortes, ...fontes].reduce((s, a) => s + a.bytes, 0), livre };
}

/** A lista mostrada à pessoa. Vê-la é o que libera o automático com os ajustes atuais. */
export function conferirLimpeza(banco: Banco, lugar: LugarDaLimpeza): ListaDaLimpeza {
  const lista = listarLimpeza(banco, lugar);
  gravarAjuste(banco, 'limpeza.conferida', chaveDe(lerAjustesDaLimpeza(banco)));
  return lista;
}

// ---------- Apagar ----------

/**
 * Apaga os vídeos. `escolhidos` são os que a pessoa viu na lista (null = automático, tudo o que pode sair).
 * As regras são conferidas de novo aqui: entre a lista e a vez na fila, um corte pode ter mudado.
 */
export async function limpar(
  banco: Banco,
  lugar: LugarDaLimpeza,
  escolhidos: { cortes: number[]; fontes: number[] } | null,
  controle: Controle,
): Promise<FeitoNaLimpeza> {
  const achados = acharAlvos(banco, lugar);
  const alvos = [
    ...achados.cortes.filter((a) => !escolhidos || escolhidos.cortes.includes(a.id)).map((a) => ({ ...a, tabela: 'cortes' as const })),
    ...achados.fontes.filter((a) => !escolhidos || escolhidos.fontes.includes(a.id)).map((a) => ({ ...a, tabela: 'fontes' as const })),
  ];
  const itens: string[] = [];
  const falhas: string[] = [];
  let bytes = 0;
  try {
    for (const [n, a] of alvos.entries()) {
      if (controle.sinal.aborted) break;
      controle.progresso(n / alvos.length, `Apagando ${n + 1} de ${alvos.length}`);
      let saiu = 0;
      for (const arquivo of a.arquivos) {
        try {
          const tamanho = fs.statSync(arquivo).size;
          await fs.promises.unlink(arquivo);
          saiu += tamanho;
        } catch {
          falhas.push(a.titulo);
        }
      }
      if (!saiu) continue;
      bytes += saiu;
      itens.push(a.titulo);
      const principal = a.arquivos[0];
      if (principal && !fs.existsSync(principal)) banco.rodar(`update ${a.tabela} set video_apagado_em = :agora where id = :id`, { id: a.id, agora: horaLocal(lugar.agora) });
    }
  } finally {
    if (itens.length) {
      banco.rodar('insert into limpezas (feita_em, automatica, bytes, itens) values (:agora, :automatica, :bytes, :itens)', {
        agora: horaLocal(lugar.agora),
        automatica: escolhidos ? 0 : 1,
        bytes,
        itens: JSON.stringify(itens),
      });
    }
  }
  return { bytes, itens, falhas: [...new Set(falhas)] };
}
