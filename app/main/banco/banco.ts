// Banco do app: um arquivo SQLite (gume.db) dentro da pasta de trabalho.
// Este módulo e os vizinhos não dependem do Electron, para poderem ser testados direto no Node.
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

/** Cada item é uma versão do esquema. Nunca edite uma versão já publicada: acrescente outra. */
const MIGRACOES: string[] = [
  `
  create table ajustes (
    chave text primary key,
    valor text not null
  ) strict;

  create table criadores (
    id integer primary key,
    nome text not null unique collate nocase,
    tipo text not null default 'terceiro' check (tipo in ('proprio', 'terceiro')),
    status text not null default 'pendente' check (status in ('liberado', 'pendente')),
    credito text not null default '',
    idioma text not null default 'pt-BR',
    apelidos text not null default '[]',
    canais text not null default '[]',
    permissao text not null default '',
    permissao_em text,
    comprovante text not null default '',
    notas text not null default '',
    criado_em text not null,
    atualizado_em text not null
  ) strict;

  create table perfis_camera (
    id integer primary key,
    criador_id integer not null references criadores (id) on delete cascade,
    nome text not null,
    x integer not null,
    y integer not null,
    w integer not null,
    h integer not null,
    largura_ref integer not null default 1920,
    altura_ref integer not null default 1080,
    principal integer not null default 0
  ) strict;
  create index perfis_camera_criador on perfis_camera (criador_id);

  create table cortes (
    id integer primary key,
    criador_id integer references criadores (id) on delete set null,
    nome text not null,
    pasta text not null unique,
    data text not null,
    titulo text not null default '',
    fonte_titulo text not null default '',
    fonte_url text,
    fonte_local text,
    duracao real,
    layout text,
    legenda text,
    parametros text,
    tem_video integer not null default 0,
    tem_previa integer not null default 0,
    criado_em text not null,
    atualizado_em text not null
  ) strict;
  create index cortes_criador on cortes (criador_id);

  create table posts (
    id integer primary key,
    corte_id integer not null unique references cortes (id) on delete cascade,
    legenda text not null default '',
    hashtags text not null default '',
    status text not null default 'rascunho' check (status in ('rascunho', 'agendado', 'postado')),
    publicar_em text,
    enviado_em text,
    ia integer not null default 0,
    tiktok_id text,
    tiktok_url text
  ) strict;

  create table metricas (
    id integer primary key,
    post_id integer not null references posts (id) on delete cascade,
    coletado_em text not null,
    views integer,
    curtidas integer,
    comentarios integer,
    compartilhamentos integer,
    salvos integer,
    unique (post_id, coletado_em)
  ) strict;

  insert into criadores (nome, tipo, status, notas, criado_em, atualizado_em)
  values ('Gameplay própria', 'proprio', 'liberado', 'Gravações suas. Não precisa de crédito.', datetime('now'), datetime('now'));
  `,
  // 2: fontes, edição do corte no app, registro de tarefas e de uso da IA
  `
  create table fontes (
    id integer primary key,
    criador_id integer references criadores (id) on delete set null,
    tipo text not null default 'arquivo' check (tipo in ('arquivo', 'link')),
    caminho text,
    url text,
    id_externo text,
    titulo text not null,
    duracao real,
    largura integer,
    altura integer,
    fps real,
    tem_audio integer not null default 1,
    dados text not null default '{}',
    criado_em text not null,
    atualizado_em text not null
  ) strict;
  create unique index fontes_caminho on fontes (caminho) where caminho is not null;
  create unique index fontes_url on fontes (url) where url is not null;

  alter table cortes add column fonte_id integer references fontes (id) on delete set null;
  alter table cortes add column edicao text;
  alter table cortes add column previa text;
  alter table cortes add column render text;

  create table tarefas (
    id integer primary key,
    tipo text not null,
    titulo text not null,
    estado text not null,
    alvo_tipo text,
    alvo_id integer,
    erro text,
    criada_em text not null,
    terminada_em text
  ) strict;

  create table uso_ia (
    id integer primary key,
    quando text not null,
    finalidade text not null,
    modelo text not null,
    corte_id integer references cortes (id) on delete set null,
    entrada integer not null default 0,
    saida integer not null default 0,
    cache_leitura integer not null default 0,
    cache_escrita integer not null default 0,
    recusada integer not null default 0
  ) strict;
  `,
  // 3: análise de momentos; o mesmo link pode virar mais de uma fonte (pedaços diferentes)
  `
  drop index fontes_url;
  create index fontes_url on fontes (url);

  create table analises (
    fonte_id integer primary key references fontes (id) on delete cascade,
    feita_em text not null,
    dados text not null,
    sugestoes text
  ) strict;
  `,
  // 4: a hora em que o post foi ao ar de verdade, segundo o TikTok
  `
  alter table posts add column publicado_em text;
  `,
  // 5: radar (buscas, raios-X e pautas) e a dublagem do corte
  `
  create table radar_buscas (
    id integer primary key,
    feita_em text not null,
    dias integer not null,
    dados text not null
  ) strict;

  create table raios_x (
    chave text primary key,
    url text not null,
    feito_em text not null,
    dados text not null,
    leitura text
  ) strict;

  create table pautas (
    id integer primary key,
    criada_em text not null,
    dados text not null,
    situacao text not null default 'nova' check (situacao in ('nova', 'usada', 'descartada'))
  ) strict;

  alter table cortes add column dublagem text;
  `,
  // 6: o Assistente (conversas, as mensagens como a API devolveu, e o que cada ferramenta fez)
  `
  create table conversas (
    id integer primary key,
    titulo text not null default 'Nova conversa',
    criada_em text not null,
    atualizada_em text not null,
    entrada integer not null default 0,
    saida integer not null default 0
  ) strict;

  create table mensagens (
    id integer primary key,
    conversa_id integer not null references conversas (id) on delete cascade,
    papel text not null check (papel in ('user', 'assistant')),
    conteudo text not null,
    criada_em text not null
  ) strict;
  create index mensagens_conversa on mensagens (conversa_id, id);

  create table acoes (
    tool_use_id text primary key,
    conversa_id integer not null references conversas (id) on delete cascade,
    nome text not null,
    rotulo text not null,
    estado text not null check (estado in ('rodando', 'ok', 'erro', 'recusada')),
    resumo text not null default '',
    dados text,
    criada_em text not null
  ) strict;
  create index acoes_conversa on acoes (conversa_id);
  `,
  // 7: sem trava de permissão. Todo criador pode virar corte; o cadastro serve para o crédito e a câmera.
  `update criadores set status = 'liberado';`,
  // 8: o retrato dos posts da conta do TikTok (tela Conta), trocado inteiro a cada leitura.
  `
  create table posts_tiktok (
    id text primary key,
    legenda text not null default '',
    quem_ve text,
    fixado integer not null default 0,
    publicado_em text,
    agendado_para text,
    em_analise integer not null default 0,
    duracao real,
    views integer,
    curtidas integer,
    comentarios integer,
    capa text,
    permite text not null default '{}',
    lido_em text not null
  ) strict;
  `,
  // 9: as regras da conta (a IA segue, o Revisor confere) e o que o Revisor disse de cada corte.
  `
  create table regras (
    id integer primary key,
    texto text not null,
    area text not null default 'geral' check (area in ('tela', 'gancho', 'legenda', 'post', 'corte', 'geral')),
    rigor text not null default 'aviso' check (rigor in ('trava', 'aviso')),
    ativa integer not null default 1,
    como text not null default '',
    criada_em text not null,
    atualizada_em text not null
  ) strict;

  alter table cortes add column conferencia text;
  `,
  // 10: limpeza de espaço. O corte cujo vídeo saiu continua com tem_video = 1: ele foi feito e publicado, e
  // tem_video = 0 quer dizer "em edição". O que saiu, e quando, fica em video_apagado_em.
  `
  alter table cortes add column manter integer not null default 0;
  alter table cortes add column video_apagado_em text;
  alter table fontes add column video_apagado_em text;

  create table limpezas (
    id integer primary key,
    feita_em text not null,
    automatica integer not null default 0,
    bytes integer not null,
    itens text not null
  ) strict;
  `,
];

export const VERSAO_DO_ESQUEMA = MIGRACOES.length;

export type Linha = Record<string, unknown>;
type Parametros = Record<string, SQLInputValue>;

export class Banco {
  private readonly db: DatabaseSync;

  constructor(readonly arquivo: string) {
    this.db = new DatabaseSync(arquivo);
    this.db.exec('pragma foreign_keys = on');
    if (arquivo !== ':memory:') this.db.exec('pragma journal_mode = wal');
    this.migrar();
  }

  private migrar(): void {
    const atual = Number((this.db.prepare('pragma user_version').get() as { user_version: number }).user_version);
    if (atual > MIGRACOES.length) {
      throw new Error('Este banco foi criado por uma versão mais nova do Gume. Atualize o app para abrir esta pasta.');
    }
    for (let versao = atual; versao < MIGRACOES.length; versao++) {
      this.transacao(() => {
        this.db.exec(MIGRACOES[versao] ?? '');
        this.db.exec(`pragma user_version = ${versao + 1}`);
      });
    }
  }

  /** Roda tudo ou nada. Transações não se aninham. */
  transacao<T>(fn: () => T): T {
    this.db.exec('begin immediate');
    try {
      const resultado = fn();
      this.db.exec('commit');
      return resultado;
    } catch (e) {
      this.db.exec('rollback');
      throw e;
    }
  }

  todas<T = Linha>(sql: string, parametros: Parametros = {}): T[] {
    return this.db.prepare(sql).all(parametros) as T[];
  }

  uma<T = Linha>(sql: string, parametros: Parametros = {}): T | undefined {
    return this.db.prepare(sql).get(parametros) as T | undefined;
  }

  /** Devolve o id da linha inserida (ou 0 quando não é um insert). */
  rodar(sql: string, parametros: Parametros = {}): { id: number; mudancas: number } {
    const r = this.db.prepare(sql).run(parametros);
    return { id: Number(r.lastInsertRowid), mudancas: Number(r.changes) };
  }

  fechar(): void {
    this.db.close();
  }
}

/** "AAAA-MM-DD HH:MM" no horário local: o mesmo formato do post.md, comparável como texto. */
export function horaLocal(d: Date = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function lerJson<T>(texto: unknown, padrao: T): T {
  if (typeof texto !== 'string') return padrao;
  try {
    return JSON.parse(texto) as T;
  } catch {
    return padrao;
  }
}
