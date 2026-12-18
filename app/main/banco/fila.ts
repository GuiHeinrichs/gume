// A Fila: o que está com horário (planejado, agendado no TikTok, no ar) e o que está pronto sem horário.
// O horário é sempre "AAAA-MM-DD HH:MM" no relógio da máquina.
import fs from 'node:fs';
import path from 'node:path';
import type { CorteForaDaFila, CorteSemHorario, EstadoDaConta, Fila, ModoDeEnvio, PostDaFila, ResultadoDoEnvio } from '../../../shared/tipos';
import { gravarAjuste, lerAjuste } from './ajustes';
import { horaLocal, type Banco } from './banco';
import { enderecoDaPrevia } from './cortes';
import { criadorPorId, ErroDeUso } from './criadores';
import { abrirCorte, legendaComCredito } from './editor';
import { travasDoCorte } from './regras';

export const HORARIOS_PADRAO = ['12:00', '18:00', '21:00'];
/** O TikTok só agenda até dez dias à frente. */
export const DIAS_DE_AGENDA = 10;
/** Quanto do passado a agenda ainda mostra. */
const DIAS_DE_HISTORICO = 35;

export interface PreferenciasDaFila {
  horarios: string[];
  modo: ModoDeEnvio;
}

export function lerPreferencias(banco: Banco): PreferenciasDaFila {
  const horarios = lerAjuste<string[]>(banco, 'fila.horarios', HORARIOS_PADRAO).filter((h) => /^\d{2}:\d{2}$/.test(h));
  return { horarios: horarios.length ? horarios : HORARIOS_PADRAO, modo: lerAjuste<ModoDeEnvio>(banco, 'fila.modo', 'revisao') === 'auto' ? 'auto' : 'revisao' };
}

export function gravarPreferencias(banco: Banco, p: PreferenciasDaFila): void {
  gravarAjuste(banco, 'fila.horarios', [...new Set(p.horarios)].sort());
  gravarAjuste(banco, 'fila.modo', p.modo);
}

/** "AAAA-MM-DD HH:MM" → Date no relógio local. null se o texto não for uma data de verdade. */
export function lerHorario(texto: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(texto);
  if (!m) return null;
  const [ano, mes, dia, hora, minuto] = m.slice(1).map(Number) as [number, number, number, number, number];
  const d = new Date(ano, mes - 1, dia, hora, minuto);
  return d.getMonth() === mes - 1 && d.getDate() === dia && hora < 24 && minuto < 60 ? d : null;
}

/** O próximo horário preferido que ainda está livre e longe o bastante de agora. */
export function proximoHorario(horarios: string[], ocupados: Set<string>, agora: Date, folgaMinutos: number): string | null {
  const minimo = agora.getTime() + folgaMinutos * 60_000;
  for (let dia = 0; dia < 14; dia++) {
    for (const h of [...horarios].sort()) {
      const [hora, minuto] = h.split(':').map(Number) as [number, number];
      const quando = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + dia, hora, minuto);
      const texto = horaLocal(quando);
      if (quando.getTime() >= minimo && !ocupados.has(texto)) return texto;
    }
  }
  return null;
}

interface LinhaDaFila {
  id: number;
  titulo: string;
  nome: string;
  duracao: number | null;
  tem_previa: number;
  editavel: number;
  criador: string | null;
  criador_status: string | null;
  status: string | null;
  publicar_em: string | null;
  enviado_em: string | null;
  publicado_em: string | null;
  tiktok_id: string | null;
}

const LINHAS = `
  select k.id, k.titulo, k.nome, k.duracao, k.tem_previa, k.edicao is not null as editavel,
    c.nome as criador, c.status as criador_status,
    p.status, p.publicar_em, p.enviado_em, p.publicado_em, p.tiktok_id
  from cortes k
  left join criadores c on c.id = k.criador_id
  left join posts p on p.corte_id = k.id
  where k.tem_video = 1`;

const noAr = (l: LinhaDaFila, agora: string): boolean =>
  l.status === 'postado' || (l.status === 'agendado' && String(l.publicar_em ?? '') <= agora) || (l.status !== 'agendado' && !!l.tiktok_id);

export function abrirFila(banco: Banco, opcoes: { conta: EstadoDaConta | null; folgaMinutos: number; agora?: Date }): Fila {
  const quando = opcoes.agora ?? new Date();
  const agora = horaLocal(quando);
  const limite = horaLocal(new Date(quando.getTime() - DIAS_DE_HISTORICO * 86_400_000));
  const agenda: PostDaFila[] = [];
  const semHorario: CorteSemHorario[] = [];
  const foraDaFila: CorteForaDaFila[] = [];

  for (const l of banco.todas<LinhaDaFila>(`${LINHAS} order by k.data desc, k.id desc`)) {
    const base: CorteSemHorario = {
      corteId: Number(l.id),
      titulo: String(l.titulo || l.nome),
      criador: l.criador ? String(l.criador) : null,
      duracao: l.duracao === null ? null : Number(l.duracao),
      previa: Number(l.tem_previa) === 1 ? enderecoDaPrevia(Number(l.id)) : null,
      editavel: Number(l.editavel) === 1,
    };
    if (noAr(l, agora)) {
      const foi = l.publicado_em ?? (l.status === 'agendado' ? l.publicar_em : l.enviado_em) ?? l.publicar_em;
      if (foi && foi >= limite) agenda.push({ ...base, situacao: 'no-ar', quando: foi, enviadoEm: l.enviado_em });
    } else if (l.status === 'agendado' && l.publicar_em) {
      agenda.push({ ...base, situacao: 'agendado', quando: l.publicar_em, enviadoEm: l.enviado_em });
    } else if (l.publicar_em) {
      agenda.push({ ...base, situacao: l.publicar_em > agora ? 'planejado' : 'atrasado', quando: l.publicar_em, enviadoEm: null });
    } else semHorario.push(base);
  }
  agenda.sort((a, b) => a.quando.localeCompare(b.quando) || a.corteId - b.corteId);

  const preferencias = lerPreferencias(banco);
  const ocupados = new Set(agenda.filter((p) => p.situacao !== 'no-ar').map((p) => p.quando));
  return {
    agenda,
    semHorario,
    foraDaFila,
    horarios: preferencias.horarios,
    modo: preferencias.modo,
    sugestao: proximoHorario(preferencias.horarios, ocupados, quando, opcoes.folgaMinutos),
    conta: opcoes.conta,
    folgaMinutos: opcoes.folgaMinutos,
    agora,
  };
}

function linhaDoCorte(banco: Banco, corteId: number): LinhaDaFila {
  const l = banco.uma<LinhaDaFila>(`${LINHAS.replace('where k.tem_video = 1', 'where k.id = :id')}`, { id: corteId });
  if (!l) throw new ErroDeUso('Esse corte não existe mais.');
  return l;
}

const jaEnviado = 'Esse corte já foi enviado ao TikTok: o horário agora se muda no TikTok Studio.';

/** Põe o corte num horário (ou tira, com null). */
export function marcarHorario(banco: Banco, corteId: number, quando: string | null, agora: Date = new Date()): void {
  const l = linhaDoCorte(banco, corteId);
  const temVideo = banco.uma<{ tem_video: number }>('select tem_video from cortes where id = :id', { id: corteId });
  if (Number(temVideo?.tem_video) !== 1) throw new ErroDeUso('Renderize o corte antes de pôr na fila.');
  if (l.status === 'agendado' || noAr(l, horaLocal(agora))) throw new ErroDeUso(jaEnviado);
  if (quando !== null) {
    const data = lerHorario(quando);
    if (!data) throw new ErroDeUso('Horário inválido.');
    if (data.getTime() <= agora.getTime()) throw new ErroDeUso('Escolha um horário à frente.');
    const ocupado = banco.uma<{ titulo: string }>(
      `select k.titulo from posts p join cortes k on k.id = p.corte_id
       where p.publicar_em = :quando and p.corte_id <> :id and p.status <> 'postado'`,
      { quando, id: corteId },
    );
    if (ocupado) throw new ErroDeUso(`Já existe um corte nesse horário: ${ocupado.titulo}.`);
  }
  banco.rodar(
    `insert into posts (corte_id, publicar_em) values (:id, :quando)
     on conflict (corte_id) do update set publicar_em = excluded.publicar_em`,
    { id: corteId, quando },
  );
}

/** Guarda o que o TikTok confirmou: agendado para um horário, ou publicado agora. */
export function registrarEnvio(banco: Banco, corteId: number, resultado: ResultadoDoEnvio, quando: string | null, agora: Date = new Date()): void {
  const enviado = horaLocal(agora);
  if (resultado.situacao === 'agendado' && quando) {
    banco.rodar("update posts set status = 'agendado', publicar_em = :quando, enviado_em = :enviado where corte_id = :id", { id: corteId, quando, enviado });
  } else if (resultado.situacao === 'postado') {
    banco.rodar("update posts set status = 'postado', enviado_em = :enviado, publicado_em = :enviado where corte_id = :id", { id: corteId, enviado });
  }
}

/** Acerto à mão: "já publiquei por fora" ou "não foi, volta para a fila". */
export function marcarSituacao(banco: Banco, corteId: number, situacao: 'postado' | 'rascunho', agora: Date = new Date()): void {
  linhaDoCorte(banco, corteId);
  banco.rodar('insert into posts (corte_id) values (:id) on conflict (corte_id) do nothing', { id: corteId });
  if (situacao === 'postado') {
    banco.rodar(
      "update posts set status = 'postado', enviado_em = coalesce(enviado_em, :agora), publicado_em = coalesce(publicado_em, :agora) where corte_id = :id",
      { id: corteId, agora: horaLocal(agora) },
    );
  } else {
    banco.rodar("update posts set status = 'rascunho', enviado_em = null, publicado_em = null where corte_id = :id and tiktok_id is null", { id: corteId });
    const ficou = banco.uma<{ tiktok_id: string | null }>('select tiktok_id from posts where corte_id = :id', { id: corteId });
    if (ficou?.tiktok_id) throw new ErroDeUso('Esse corte foi encontrado na conta do TikTok: ele está no ar.');
  }
}

/** Horário planejado e estado do post, para quem vai enviar. */
export function planoDoPost(banco: Banco, corteId: number, agora: Date = new Date()): { quando: string | null; enviado: boolean } {
  const l = linhaDoCorte(banco, corteId);
  return { quando: l.publicar_em, enviado: l.status === 'agendado' || noAr(l, horaLocal(agora)) };
}

/** Planejados que já dá para mandar ao TikTok: horário à frente (com folga) e dentro da janela de agendamento. */
export function planejadosParaEnviar(banco: Banco, folgaMinutos: number, agora: Date = new Date()): number[] {
  const minimo = horaLocal(new Date(agora.getTime() + folgaMinutos * 60_000));
  const maximo = horaLocal(new Date(agora.getTime() + DIAS_DE_AGENDA * 86_400_000));
  return abrirFila(banco, { conta: null, folgaMinutos, agora })
    .agenda.filter((p) => p.situacao === 'planejado' && p.quando >= minimo && p.quando <= maximo)
    .map((p) => p.corteId);
}

/** O que o Publicador recebe para um corte. */
export interface PedidoDePublicacao {
  corteId: number;
  titulo: string;
  pasta: string;
  video: string;
  /** Gameplay própria: não exige "@criador" na legenda. */
  semCredito: boolean;
  /** O post como está no app, para regravar o post.md antes de enviar. null: o post.md do corte é o que vale (mesa antiga). */
  post: Record<string, unknown> | null;
}

/** Monta o pedido com o que está no banco agora (legenda com o crédito, horário, dublagem). */
export function pedidoDePublicacao(banco: Banco, corteId: number, pastaPrevias: string, quando: string | null): PedidoDePublicacao {
  const corte = abrirCorte(banco, corteId, pastaPrevias);
  const dublado = !!corte.edicao?.dublagem;
  if (dublado && (!corte.dublagem?.video || corte.dublagem.desatualizada)) {
    throw new ErroDeUso('Este corte está marcado para dublagem, mas a versão dublada não está pronta ou ficou para trás. Dublar de novo no editor.');
  }
  // regra de trava que o Revisor viu quebrada neste corte, como ele está agora, segura a publicação
  const travas = travasDoCorte(corte.regras);
  if (travas.length) {
    const outras = travas.length > 1 ? ` Há mais ${travas.length - 1} no editor.` : '';
    throw new ErroDeUso(`As regras da conta seguram este corte. ${travas[0]}${outras} Corrija no editor ou, na regra, escolha "Seguir mesmo assim".`);
  }
  const video = dublado ? path.join(corte.pasta, 'dublado', 'corte.mp4') : path.join(corte.pasta, 'corte.mp4');
  if (!fs.existsSync(video)) throw new ErroDeUso('O vídeo do corte não está na pasta. Renderize de novo.');
  const criador = corte.criadorId ? criadorPorId(banco, corte.criadorId) : null;
  const k = banco.uma<{ layout: string | null; legenda: string | null; fonte_titulo: string; fonte_url: string | null }>(
    'select layout, legenda, fonte_titulo, fonte_url from cortes where id = :id',
    { id: corteId },
  );
  const fonte = corte.fonte?.url ? `${corte.fonte.titulo} (${corte.fonte.url})` : (corte.fonte?.titulo ?? k?.fonte_titulo ?? '');
  return {
    corteId,
    titulo: corte.titulo || corte.nome,
    pasta: corte.pasta,
    video,
    semCredito: criador?.tipo === 'proprio',
    post: corte.edicao
      ? {
          titulo: corte.titulo || corte.edicao.gancho || corte.nome,
          fonte,
          duracao: corte.duracao,
          layout: k?.layout ?? '',
          comLegenda: !!k?.legenda && !/^sem/i.test(k.legenda),
          legenda: legendaComCredito(corte.post.legenda, corte.credito),
          hashtags: corte.post.hashtags,
          agendar: quando ?? '',
          // voz gerada por IA: o TikTok pede o rótulo
          ia: corte.post.ia || dublado,
          direitos: true,
        }
      : null,
  };
}
