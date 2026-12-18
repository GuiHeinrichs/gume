import type { DireitosCorte, LinhaCorte, ResumoHoje, SituacaoCorte } from '../../../shared/tipos';
import { horaLocal, type Banco, type Linha } from './banco';

/** Endereço da miniatura de um corte no protocolo do app (ver app/main/midia.ts). */
export const enderecoDaPrevia = (corteId: number): string => `gume-media://corte/${corteId}/previa.jpg`;

// Situação do corte na data `:agora`: um agendamento cujo horário já passou está no ar.
// Direitos: só informa se o corte tem criador (para o crédito); não segura nada.
export const BASE_DOS_CORTES = `
  select k.id, k.titulo, k.nome, k.data, k.duracao, k.layout, k.tem_previa, k.tem_video, k.edicao is not null as editavel,
    c.nome as criador,
    case when c.id is null then 'sem-criador' else 'ok' end as direitos,
    case
      when p.status = 'postado' or (p.status = 'agendado' and p.publicar_em <= :agora) then 'no-ar'
      -- publicado por fora do robô: o post.md não tem status, mas o vídeo foi achado na conta
      when p.status = 'rascunho' and p.tiktok_id is not null then 'no-ar'
      when p.status = 'agendado' then 'agendado'
      else 'rascunho'
    end as situacao,
    p.publicar_em,
    m.views, m.curtidas
  from cortes k
  left join criadores c on c.id = k.criador_id
  left join posts p on p.corte_id = k.id
  left join metricas m on m.id = (
    select id from metricas where post_id = p.id order by coletado_em desc, id desc limit 1
  )`;

export function linhaDeCorte(l: Linha): LinhaCorte {
  const id = Number(l.id);
  return {
    id,
    titulo: String(l.titulo),
    nome: String(l.nome),
    data: String(l.data),
    criador: l.criador ? String(l.criador) : null,
    direitos: l.direitos as DireitosCorte,
    duracao: l.duracao === null ? null : Number(l.duracao),
    layout: l.layout ? String(l.layout) : null,
    situacao: l.situacao as SituacaoCorte,
    publicarEm: l.publicar_em ? String(l.publicar_em) : null,
    views: l.views === null || l.views === undefined ? null : Number(l.views),
    curtidas: l.curtidas === null || l.curtidas === undefined ? null : Number(l.curtidas),
    previa: Number(l.tem_previa) === 1 ? enderecoDaPrevia(id) : null,
    temVideo: Number(l.tem_video) === 1,
    editavel: Number(l.editavel) === 1,
  };
}

export function resumoDeHoje(banco: Banco, quando: Date = new Date()): ResumoHoje {
  const agora = horaLocal(quando);
  const c = banco.uma<Record<string, number>>(
    `with t as (${BASE_DOS_CORTES})
     select
       count(*) as cortes,
       coalesce(sum(situacao = 'rascunho' and publicar_em is null and tem_video = 1), 0) as prontos_sem_horario,
       coalesce(sum(tem_video = 0 and editavel = 1), 0) as em_edicao,
       coalesce(sum(situacao = 'agendado' or (situacao = 'rascunho' and publicar_em is not null)), 0) as na_fila,
       coalesce(sum(situacao = 'no-ar'), 0) as no_ar,
       0 as fora_da_fila
     from t`,
    { agora },
  );
  const coleta = banco.uma<{ quando: string | null }>('select max(coletado_em) as quando from metricas');

  return {
    contagens: {
      cortes: Number(c?.cortes ?? 0),
      prontosSemHorario: Number(c?.prontos_sem_horario ?? 0),
      emEdicao: Number(c?.em_edicao ?? 0),
      naFila: Number(c?.na_fila ?? 0),
      noAr: Number(c?.no_ar ?? 0),
      foraDaFila: Number(c?.fora_da_fila ?? 0),
      criadoresPendentes: 0,
    },
    proximos: banco
      .todas(
        `with t as (${BASE_DOS_CORTES})
         select * from t
         where situacao = 'agendado' or (situacao = 'rascunho' and publicar_em is not null)
         order by publicar_em limit 6`,
        { agora },
      )
      .map(linhaDeCorte),
    maisVistos: banco
      .todas(`with t as (${BASE_DOS_CORTES}) select * from t where situacao = 'no-ar' and views is not null order by views desc limit 5`, { agora })
      .map(linhaDeCorte),
    ultimaColeta: coleta?.quando ?? null,
  };
}

/** Pasta do corte em disco, para servir a miniatura. */
export function pastaDoCorte(banco: Banco, id: number): string | null {
  const l = banco.uma<{ pasta: string }>('select pasta from cortes where id = :id', { id });
  return l ? String(l.pasta) : null;
}
