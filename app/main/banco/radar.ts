// Radar: a última busca de virais, os raios-X dos que valem estudo e as pautas que saíram deles.
// Viral de outro perfil serve de ideia (tema, gancho, formato) e também de fonte de corte, transformado.
import type { BuscaDoRadar, FontesDoRadar, LeituraDoViral, Pauta, RaioX, Radar, SituacaoDaPauta, VideoDoRadar } from '../../../shared/tipos';
import { gravarConfigMotor, lerConfigMotor, type ConfigMotor } from './ajustes';
import { lerJson, type Banco } from './banco';

/** Vídeos que a tela mostra da busca: os melhores, no máximo 4 por criador (como o comando radar). */
const MOSTRAR = 30;
const POR_CANAL = 4;

export interface BuscaDoMotor {
  dias: number;
  videos: Omit<VideoDoRadar, 'chave' | 'temRaioX'>[];
  hashtags: { tag: string; n: number }[];
  sons: { som: string; n: number }[];
}

export interface RaioXDoMotor {
  chave: string;
  meta: {
    plataforma?: string;
    url?: string;
    titulo?: string;
    canal?: string;
    views?: number | null;
    views_por_hora?: number | null;
    engajamento?: number | null;
    duracao?: number | null;
    formato?: string | null;
    som?: string | null;
    publicado?: string | null;
  };
  gancho: string | null;
  visaoGeral: string | null;
  transcricao: string;
  comentarios: string;
}

export const chaveDoVideo = (v: { plataforma: string; id: string }): string => `${v.plataforma}_${v.id}`.replace(/[^\w.-]+/g, '_');
export const CHAVE_VALIDA = /^[\w.-]{3,120}$/;

export function guardarBusca(banco: Banco, busca: BuscaDoMotor, quando: Date = new Date()): void {
  banco.rodar('insert into radar_buscas (feita_em, dias, dados) values (:quando, :dias, :dados)', {
    quando: quando.toISOString(),
    dias: busca.dias,
    dados: JSON.stringify(busca),
  });
  // guarda só as últimas buscas
  banco.rodar('delete from radar_buscas where id not in (select id from radar_buscas order by id desc limit 20)');
}

function ultimaBusca(banco: Banco, comRaioX: Set<string>): BuscaDoRadar | null {
  const l = banco.uma<{ feita_em: string; dias: number; dados: string }>('select feita_em, dias, dados from radar_buscas order by id desc limit 1');
  const b = l ? lerJson<BuscaDoMotor | null>(l.dados, null) : null;
  if (!l || !b) return null;
  const porCanal = new Map<string, number>();
  const videos = b.videos
    .filter((v) => {
      const n = (porCanal.get(v.canal) ?? 0) + 1;
      porCanal.set(v.canal, n);
      return n <= POR_CANAL;
    })
    .slice(0, MOSTRAR)
    .map((v): VideoDoRadar => {
      const chave = chaveDoVideo(v);
      return { ...v, chave, temRaioX: comRaioX.has(chave) };
    });
  return { feitaEm: l.feita_em, dias: Number(l.dias), total: b.videos.length, videos, hashtags: b.hashtags.slice(0, 15), sons: b.sons.slice(0, 8) };
}

/** As hashtags que mais aparecem nos virais da última busca, para as sugestões de post. */
export function hashtagsDoRadar(banco: Banco): string[] {
  const l = banco.uma<{ dados: string }>('select dados from radar_buscas order by id desc limit 1');
  return (lerJson<BuscaDoMotor | null>(l?.dados, null)?.hashtags ?? []).slice(0, 10).map((h) => h.tag);
}

export function guardarRaioX(banco: Banco, r: RaioXDoMotor, url: string, quando: Date = new Date()): void {
  if (!CHAVE_VALIDA.test(r.chave)) throw new Error(`chave de raio-X inválida: ${r.chave}`);
  banco.rodar(
    `insert into raios_x (chave, url, feito_em, dados, leitura) values (:chave, :url, :quando, :dados, null)
     on conflict (chave) do update set url = excluded.url, feito_em = excluded.feito_em, dados = excluded.dados, leitura = null`,
    { chave: r.chave, url, quando: quando.toISOString(), dados: JSON.stringify(r) },
  );
}

export function guardarLeitura(banco: Banco, chave: string, leitura: LeituraDoViral): void {
  banco.rodar('update raios_x set leitura = :leitura where chave = :chave', { chave, leitura: JSON.stringify(leitura) });
}

export function removerRaioX(banco: Banco, chave: string): void {
  banco.rodar('delete from raios_x where chave = :chave', { chave });
}

export function raioXDoMotor(banco: Banco, chave: string): (RaioXDoMotor & { url: string }) | null {
  const l = banco.uma<{ url: string; dados: string }>('select url, dados from raios_x where chave = :chave', { chave });
  const r = l ? lerJson<RaioXDoMotor | null>(l.dados, null) : null;
  return l && r ? { ...r, url: l.url } : null;
}

export function listarRaiosX(banco: Banco): RaioX[] {
  return banco
    .todas<{ chave: string; url: string; feito_em: string; dados: string; leitura: string | null }>('select * from raios_x order by feito_em desc')
    .flatMap((l): RaioX[] => {
      const r = lerJson<RaioXDoMotor | null>(l.dados, null);
      if (!r) return [];
      const v = encodeURIComponent(l.feito_em.replace(/\D/g, ''));
      const imagem = (arquivo: string | null): string | null => (arquivo ? `gume-media://raiox/${l.chave}/${arquivo}?v=${v}` : null);
      const m = r.meta;
      return [
        {
          chave: l.chave,
          url: l.url,
          feitoEm: l.feito_em,
          plataforma: m.plataforma === 'tiktok' ? 'tiktok' : 'youtube',
          titulo: String(m.titulo ?? ''),
          canal: String(m.canal ?? ''),
          views: m.views ?? null,
          vph: m.views_por_hora ?? null,
          eng: m.engajamento ?? null,
          duracao: m.duracao ?? null,
          formato: m.formato ?? null,
          som: m.som ?? null,
          gancho: imagem(r.gancho),
          visaoGeral: imagem(r.visaoGeral),
          transcricao: r.transcricao,
          comentarios: r.comentarios,
          leitura: lerJson<LeituraDoViral | null>(l.leitura, null),
        },
      ];
    });
}

// ---------- Pautas ----------

type PautaNova = Omit<Pauta, 'id' | 'criadaEm' | 'situacao'>;

export function guardarPautas(banco: Banco, pautas: PautaNova[], quando: Date = new Date()): void {
  banco.transacao(() => {
    for (const p of pautas) banco.rodar('insert into pautas (criada_em, dados) values (:quando, :dados)', { quando: quando.toISOString(), dados: JSON.stringify(p) });
  });
}

export function listarPautas(banco: Banco): Pauta[] {
  const ordem: Record<SituacaoDaPauta, number> = { nova: 0, usada: 1, descartada: 2 };
  return banco
    .todas<{ id: number; criada_em: string; dados: string; situacao: SituacaoDaPauta }>('select * from pautas order by id desc')
    .flatMap((l): Pauta[] => {
      const p = lerJson<PautaNova | null>(l.dados, null);
      return p ? [{ ...p, id: Number(l.id), criadaEm: l.criada_em, situacao: l.situacao }] : [];
    })
    .sort((a, b) => ordem[a.situacao] - ordem[b.situacao] || b.id - a.id);
}

export function marcarPauta(banco: Banco, id: number, situacao: SituacaoDaPauta): void {
  banco.rodar('update pautas set situacao = :situacao where id = :id', { id, situacao });
}

// ---------- Fontes da busca (ajustes do motor, no formato do config.json) ----------

const lista = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : []);

export function fontesDoRadar(config: ConfigMotor): FontesDoRadar {
  const r = (config.radar ?? {}) as Record<string, unknown>;
  return {
    dias: Number(r.days) || 7,
    consultas: lista(r.youtube_queries),
    hashtags: lista(r.youtube_hashtags),
    canais: lista(r.youtube_channels),
    perfis: lista(r.tiktok_users).map((u) => u.replace(/^@/, '')),
    filtro: typeof r.filter_regex === 'string' ? r.filter_regex : '',
  };
}

export function gravarFontesDoRadar(banco: Banco, f: FontesDoRadar): void {
  const config = lerConfigMotor(banco);
  const radar = (config.radar ?? {}) as Record<string, unknown>;
  gravarConfigMotor(banco, {
    ...config,
    radar: {
      ...radar,
      days: f.dias,
      youtube_queries: f.consultas,
      youtube_hashtags: f.hashtags.map((h) => h.replace(/^#/, '')),
      youtube_channels: f.canais,
      tiktok_users: f.perfis.map((u) => u.replace(/^@/, '')),
      filter_regex: f.filtro,
    },
  });
}

export function abrirRadar(banco: Banco): Radar {
  const raiosX = listarRaiosX(banco);
  return {
    busca: ultimaBusca(banco, new Set(raiosX.map((r) => r.chave))),
    raiosX,
    pautas: listarPautas(banco),
    fontes: fontesDoRadar(lerConfigMotor(banco)),
  };
}
