// Fontes: os vídeos longos de onde saem os cortes. O arquivo fica onde está; o banco guarda o caminho.
import fs from 'node:fs';
import type { DireitosCorte, Fonte } from '../../../shared/tipos';
import { lerJson, type Banco, type Linha } from './banco';
import { ErroDeUso } from './criadores';

/** Endereço do vídeo de uma fonte no protocolo do app (ver app/main/midia.ts). */
export const enderecoDaFonte = (id: number): string => `gume-media://fonte/${id}/video`;

/** O que o motor devolve ao sondar um arquivo de vídeo. */
export interface SondaDeFonte {
  caminho: string;
  titulo: string;
  duracao: number;
  largura: number;
  altura: number;
  fps: number;
  temAudio: boolean;
}

const SELECAO = `
  select f.*, c.nome as criador,
    case when c.id is null then 'sem-criador' else 'ok' end as direitos,
    (select count(*) from cortes k where k.fonte_id = f.id) as cortes,
    exists (select 1 from analises a where a.fonte_id = f.id) as analisada
  from fontes f
  left join criadores c on c.id = f.criador_id`;

const numero = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function fonte(l: Linha): Fonte {
  const id = Number(l.id);
  const caminho = l.caminho ? String(l.caminho) : null;
  const existe = !!caminho && fs.existsSync(caminho);
  return {
    id,
    criadorId: numero(l.criador_id),
    criador: l.criador ? String(l.criador) : null,
    direitos: l.direitos as DireitosCorte,
    tipo: l.tipo === 'link' ? 'link' : 'arquivo',
    caminho,
    url: l.url ? String(l.url) : null,
    titulo: String(l.titulo),
    duracao: numero(l.duracao),
    largura: numero(l.largura),
    altura: numero(l.altura),
    fps: numero(l.fps),
    temAudio: Number(l.tem_audio) === 1,
    existe,
    apagadaEm: !existe && l.video_apagado_em ? String(l.video_apagado_em) : null,
    video: existe ? enderecoDaFonte(id) : null,
    cortes: Number(l.cortes),
    analisada: Number(l.analisada) === 1,
  };
}

export function listarFontes(banco: Banco): Fonte[] {
  return banco.todas(`${SELECAO} order by f.atualizado_em desc, f.id desc`).map(fonte);
}

export function fontePorId(banco: Banco, id: number): Fonte {
  const l = banco.uma(`${SELECAO} where f.id = :id`, { id });
  if (!l) throw new ErroDeUso('Essa fonte não existe mais.');
  return fonte(l);
}

/** Caminho em disco do vídeo de uma fonte, para o protocolo de mídia. */
export function caminhoDaFonte(banco: Banco, id: number): string | null {
  const l = banco.uma<{ caminho: string | null }>('select caminho from fontes where id = :id', { id });
  return l?.caminho ? String(l.caminho) : null;
}

/**
 * Registra (ou atualiza) um arquivo como fonte. Toda fonte aponta para um criador: é a trava de
 * direitos. `url` e `idExterno` vêm quando o arquivo foi baixado de um link.
 */
export function gravarFonte(
  banco: Banco,
  sonda: SondaDeFonte,
  criadorId: number,
  extra: { url?: string | null; idExterno?: string | null; titulo?: string; dados?: Record<string, unknown> } = {},
): Fonte {
  if (!banco.uma('select id from criadores where id = :id', { id: criadorId })) throw new ErroDeUso('Escolha de quem é esse vídeo.');
  const agora = new Date().toISOString();
  const campos = {
    criador_id: criadorId,
    caminho: sonda.caminho,
    url: extra.url ?? null,
    id_externo: extra.idExterno ?? null,
    titulo: extra.titulo || sonda.titulo,
    duracao: sonda.duracao,
    largura: sonda.largura,
    altura: sonda.altura,
    fps: sonda.fps,
    tem_audio: sonda.temAudio ? 1 : 0,
    dados: extra.dados ? JSON.stringify(extra.dados) : null,
    agora,
  };
  const ja = banco.uma<{ id: number }>('select id from fontes where caminho = :caminho', { caminho: sonda.caminho });
  if (ja) {
    banco.rodar(
      `update fontes set criador_id = :criador_id, url = coalesce(:url, url), id_externo = coalesce(:id_externo, id_externo),
         titulo = :titulo, duracao = :duracao, largura = :largura, altura = :altura, fps = :fps, tem_audio = :tem_audio,
         dados = coalesce(:dados, dados), video_apagado_em = null,
         atualizado_em = :agora
       where caminho = :caminho`,
      campos,
    );
    return fontePorId(banco, Number(ja.id));
  }
  const { id } = banco.rodar(
    `insert into fontes (criador_id, tipo, caminho, url, id_externo, titulo, duracao, largura, altura, fps, tem_audio, dados, criado_em, atualizado_em)
     values (:criador_id, case when :url is null then 'arquivo' else 'link' end, :caminho, :url, :id_externo, :titulo,
       :duracao, :largura, :altura, :fps, :tem_audio, coalesce(:dados, '{}'), :agora, :agora)`,
    campos,
  );
  return fontePorId(banco, id);
}

/** O que veio junto com o link (trechos mais repetidos, capítulos, onde o arquivo começa no vídeo original). */
export function dadosDaFonte(banco: Banco, id: number): Record<string, unknown> {
  const l = banco.uma<{ dados: string }>('select dados from fontes where id = :id', { id });
  return lerJson<Record<string, unknown>>(l?.dados, {});
}

/** Troca de quem é a fonte. Os cortes já feitos dela acompanham. */
export function definirCriadorDaFonte(banco: Banco, id: number, criadorId: number): Fonte {
  if (!banco.uma('select id from criadores where id = :id', { id: criadorId })) throw new ErroDeUso('Esse criador não existe mais.');
  banco.transacao(() => {
    const r = banco.rodar('update fontes set criador_id = :criadorId, atualizado_em = :agora where id = :id', {
      id,
      criadorId,
      agora: new Date().toISOString(),
    });
    if (!r.mudancas) throw new ErroDeUso('Essa fonte não existe mais.');
    banco.rodar('update cortes set criador_id = :criadorId where fonte_id = :id', { id, criadorId });
  });
  return fontePorId(banco, id);
}

/** Tira a fonte do app. O arquivo continua no disco e os cortes feitos dela continuam na lista. */
export function removerFonte(banco: Banco, id: number): void {
  banco.rodar('delete from fontes where id = :id', { id });
}
