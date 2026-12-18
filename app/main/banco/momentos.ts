// Momentos: a análise de um vídeo longo (sinais e candidatos), as sugestões da IA sobre ela e de qual
// criador cadastrado é o canal de um link (para o crédito e a câmera).
import type { AnaliseDaFonte, CanalCriador, Candidato, Criador, SinalDaAnalise, SugestaoDeMomento, Trecho } from '../../../shared/tipos';
import { lerJson, type Banco } from './banco';
import { gravarCriador, listarCriadores } from './criadores';

export interface CandidatoDoMotor {
  n: number;
  pico: number;
  inicio: number;
  fim: number;
  score: number;
  sinais: string[];
  capitulo: string | null;
  trecho: string;
  /** Nome do arquivo da folha de quadros na pasta da análise. */
  quadros: string | null;
}

/** O que o motor devolve ao analisar uma fonte (engine/tarefas/momentos.mjs). */
export interface AnaliseDoMotor {
  duracao: number;
  sinais: SinalDaAnalise[];
  combinado: number[];
  candidatos: CandidatoDoMotor[];
  notas: string[];
  falas: number;
}

export interface Fala {
  start: number;
  end: number;
  text: string;
}

interface SugestoesGuardadas {
  feitasEm: string;
  porCandidato: Record<string, SugestaoDeMomento>;
}

/** Guarda a análise nova. As sugestões da IA eram da análise anterior e saem junto. */
export function guardarAnalise(banco: Banco, fonteId: number, analise: AnaliseDoMotor): void {
  banco.rodar(
    `insert into analises (fonte_id, feita_em, dados, sugestoes) values (:fonteId, :agora, :dados, null)
     on conflict (fonte_id) do update set feita_em = excluded.feita_em, dados = excluded.dados, sugestoes = null`,
    { fonteId, agora: new Date().toISOString(), dados: JSON.stringify(analise) },
  );
}

export function guardarSugestoes(banco: Banco, fonteId: number, porCandidato: Record<string, SugestaoDeMomento>): void {
  const guardadas: SugestoesGuardadas = { feitasEm: new Date().toISOString(), porCandidato };
  banco.rodar('update analises set sugestoes = :sugestoes where fonte_id = :fonteId', { fonteId, sugestoes: JSON.stringify(guardadas) });
}

const sobrepoe = (a: Trecho, inicio: number, fim: number): boolean => a.fim > inicio && a.inicio < fim;

/**
 * A análise como a tela mostra: cada candidato com a folha de quadros, a sugestão da IA (se houver)
 * e os cortes que já saíram daquele pedaço do vídeo.
 * `avaliar(candidato)`: quanto o que a conta já ensinou favorece o candidato (0 = sem opinião) e por quê.
 */
export function abrirAnalise(
  banco: Banco,
  fonteId: number,
  aprendizado: { avaliar: (c: CandidatoDoMotor) => { nota: number; motivo: string | null }; aviso: string | null } | null = null,
): AnaliseDaFonte | null {
  const l = banco.uma<{ feita_em: string; dados: string; sugestoes: string | null }>('select feita_em, dados, sugestoes from analises where fonte_id = :fonteId', { fonteId });
  if (!l) return null;
  const analise = lerJson<AnaliseDoMotor | null>(l.dados, null);
  if (!analise) return null;
  const sugestoes = lerJson<SugestoesGuardadas | null>(l.sugestoes, null);
  const versao = encodeURIComponent(l.feita_em.replace(/\D/g, ''));

  const cortes = banco
    .todas<{ id: number; titulo: string; nome: string; edicao: string | null }>('select id, titulo, nome, edicao from cortes where fonte_id = :fonteId and edicao is not null', { fonteId })
    .map((k) => ({ id: Number(k.id), titulo: String(k.titulo || k.nome), trechos: lerJson<{ trechos?: Trecho[] } | null>(k.edicao, null)?.trechos ?? [] }));

  const candidatos: Candidato[] = analise.candidatos.map((c) => {
    const afinidade = aprendizado?.avaliar(c) ?? { nota: 0, motivo: null };
    return {
    n: c.n,
    pico: c.pico,
    inicio: c.inicio,
    fim: c.fim,
    score: c.score,
    sinais: c.sinais,
    capitulo: c.capitulo,
    trecho: c.trecho,
    quadros: c.quadros ? `gume-media://momento/${fonteId}/${c.quadros}?v=${versao}` : null,
    sugestao: sugestoes?.porCandidato[String(c.n)] ?? null,
    cortes: cortes.filter((k) => k.trechos.some((t) => sobrepoe(t, c.inicio, c.fim))).map((k) => ({ id: k.id, titulo: k.titulo })),
    afinidade: afinidade.nota,
    porqueCombina: afinidade.motivo,
    };
  });

  // Quem a IA indicou vem primeiro; depois, o que combina com o que a conta já ensinou; por fim, a força dos sinais.
  const ordenados = [...candidatos].sort(
    (a, b) => Number(!!b.sugestao) - Number(!!a.sugestao) || b.afinidade - a.afinidade || b.score - a.score || a.n - b.n,
  );

  return {
    fonteId,
    feitaEm: l.feita_em,
    duracao: analise.duracao,
    sinais: analise.sinais,
    combinado: analise.combinado,
    candidatos: ordenados,
    notas: analise.notas,
    temFala: analise.falas > 0,
    sugeridaEm: sugestoes?.feitasEm ?? null,
    avisoDoAprendizado: aprendizado?.aviso ?? null,
  };
}

/** A análise como o motor guardou, para a IA trabalhar em cima. */
export function analiseDoMotor(banco: Banco, fonteId: number): AnaliseDoMotor | null {
  const l = banco.uma<{ dados: string }>('select dados from analises where fonte_id = :fonteId', { fonteId });
  return l ? lerJson<AnaliseDoMotor | null>(l.dados, null) : null;
}

const tempo = (s: number): string => {
  const t = Math.max(0, s);
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`;
};

/** A fala em volta de um trecho, uma linha por frase, com os tempos do vídeo em segundos. */
export function falasPerto(falas: Fala[], inicio: number, fim: number, margem = 20): string {
  return falas
    .filter((f) => f.end > inicio - margem && f.start < fim + margem)
    .map((f) => `[${f.start.toFixed(1)} → ${f.end.toFixed(1)}] ${f.text}`)
    .join('\n');
}

/**
 * Confere o que a IA propôs para um candidato: trechos dentro do vídeo e perto do candidato, em ordem,
 * sem sobreposição, somando de 8 a 90 segundos. Fora disso, a sugestão é descartada.
 */
export function validarSugestao(
  candidato: Pick<CandidatoDoMotor, 'inicio' | 'fim'>,
  bruta: { trechos: { inicio: number; fim: number }[]; gancho: string; porque: string },
  duracaoDaFonte: number,
): SugestaoDeMomento | null {
  const margem = 45;
  const trechos = bruta.trechos
    .map((t) => ({ inicio: Math.round(Math.max(0, t.inicio) * 10) / 10, fim: Math.round(Math.min(duracaoDaFonte, t.fim) * 10) / 10 }))
    .filter((t) => t.fim - t.inicio >= 1)
    .sort((a, b) => a.inicio - b.inicio);
  if (!trechos.length || trechos.length > 8) return null;
  for (const [i, t] of trechos.entries()) {
    if (t.inicio < candidato.inicio - margem || t.fim > candidato.fim + margem) return null;
    if (i > 0 && t.inicio < (trechos[i - 1]?.fim ?? 0)) return null;
  }
  const duracao = trechos.reduce((s, t) => s + t.fim - t.inicio, 0);
  if (duracao < 8 || duracao > 90) return null;
  const gancho = bruta.gancho.trim().replace(/\s+/g, ' ').slice(0, 120);
  return { trechos, gancho, porque: bruta.porque.trim(), duracao: Math.round(duracao * 10) / 10 };
}

// ---------- De quem é o canal de um link ----------

export interface CanalDoLink {
  nome: string;
  id: string;
  endereco: string;
  arroba: string;
}

const limpo = (texto: string): string =>
  texto
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.|m\.)?/, '')
    .replace(/[/?#]+$/, '');

/** Nome, @ ou crédito sem acento, espaço, ponto, traço e "@", para comparar "Cellbit Lives" com "@cellbitlives". */
const chave = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s@._-]+/g, '');

/**
 * De qual criador cadastrado é este canal? Primeiro pelos canais cadastrados (identificador, endereço, @);
 * se nenhum bater, pelo nome, apelido ou crédito do criador comparado com o nome e o @ do canal.
 */
export function criadorDoCanal(criadores: Criador[], plataforma: string, canal: CanalDoLink): Criador | null {
  const id = canal.id.trim().toLowerCase();
  const endereco = limpo(canal.endereco);
  const arroba = canal.arroba.trim().toLowerCase().replace(/^@/, '');
  const daPlataforma = (p: string): boolean => !p || !plataforma || p.trim().toLowerCase() === plataforma.toLowerCase();
  for (const criador of criadores) {
    for (const c of criador.canais) {
      if (!daPlataforma(c.plataforma)) continue;
      const idCanal = c.idCanal.trim().toLowerCase();
      if (idCanal && id && idCanal === id) return criador;
      const cadastrado = limpo(c.endereco);
      if (!cadastrado) continue;
      if (endereco && cadastrado === endereco) return criador;
      const arrobaCadastrada = /@([\w.-]+)$/.exec(cadastrado)?.[1];
      if (arroba && arrobaCadastrada && arrobaCadastrada === arroba) return criador;
      if (id && cadastrado.endsWith(`/${id}`)) return criador;
    }
  }
  const doCanal = [canal.nome, canal.arroba].map(chave).filter((k) => k.length >= 3);
  if (!doCanal.length) return null;
  for (const criador of criadores) {
    if (criador.tipo === 'proprio') continue;
    const nomes = [criador.nome, criador.credito, ...criador.apelidos].map(chave).filter((k) => k.length >= 3);
    if (nomes.some((n) => doCanal.includes(n))) return criador;
  }
  return null;
}

export const arrobaDoCanal = (canal: CanalDoLink): string => canal.arroba.trim().replace(/^@/, '');

/**
 * O criador do canal de um link: o cadastrado (ganhando o canal, se ainda não tinha, e o @ do canal como
 * crédito, se estava sem) ou um novo, com o nome e o @ do canal como crédito. Sem trava de permissão: o
 * cadastro serve para o crédito e a câmera. Sem crédito, o robô de publicação recusa corte de link.
 */
export function criadorDoLink(banco: Banco, link: { url: string; plataforma: string; canal: CanalDoLink }): Criador {
  const canal: CanalCriador = { plataforma: link.plataforma, nome: link.canal.nome, endereco: link.canal.endereco, idCanal: link.canal.id };
  const arroba = arrobaDoCanal(link.canal);
  const achado = criadorDoCanal(listarCriadores(banco), link.plataforma, link.canal);
  if (achado) {
    if (achado.tipo === 'proprio') return achado;
    // achado pelos canais (e não só pelo nome): o canal já está no cadastro
    const peloCanal = !!criadorDoCanal([{ ...achado, nome: '', credito: '', apelidos: [] }], link.plataforma, link.canal);
    const semCredito = !achado.credito.trim() && !!arroba;
    if (peloCanal && !semCredito) return achado;
    return gravarCriador(banco, {
      ...achado,
      status: 'liberado',
      credito: semCredito ? `@${arroba}`.slice(0, 80) : achado.credito,
      canais: peloCanal ? achado.canais : [...achado.canais, canal].slice(-20),
    });
  }
  return gravarCriador(banco, {
    nome: (link.canal.nome || arroba || 'Canal sem nome').slice(0, 80),
    status: 'liberado',
    credito: arroba ? `@${arroba}`.slice(0, 80) : '',
    idioma: 'pt-BR',
    apelidos: [],
    canais: [canal],
    permissao: '',
    permissaoEm: null,
    comprovante: '',
    notas: `Cadastrado sozinho ao baixar ${link.url}. Confira o crédito e o idioma da fala.`,
  });
}

export { tempo as tempoCurto };

/**
 * Os trechos mais repetidos de um vídeo do YouTube (o "mapa de calor"), para baixar só o que interessa de
 * uma live longa. Junta cada pico com uma folga em volta e devolve em ordem de tempo.
 */
export function picosDoMapaDeCalor(heatmap: unknown, quantos = 6, folga = 45): { inicio: number; fim: number; intensidade: number }[] {
  if (!Array.isArray(heatmap)) return [];
  const pontos = heatmap
    .map((h: { start_time?: unknown; end_time?: unknown; value?: unknown }) => ({ inicio: Number(h.start_time), fim: Number(h.end_time), valor: Number(h.value) }))
    .filter((p) => Number.isFinite(p.inicio) && Number.isFinite(p.fim) && Number.isFinite(p.valor) && p.fim > p.inicio);
  const escolhidos: { inicio: number; fim: number; valor: number }[] = [];
  for (const p of [...pontos].sort((a, b) => b.valor - a.valor)) {
    if (escolhidos.length >= quantos || p.valor < 0.2) break;
    if (escolhidos.some((e) => Math.abs((e.inicio + e.fim) / 2 - (p.inicio + p.fim) / 2) < 120)) continue;
    escolhidos.push(p);
  }
  return escolhidos
    .map((p) => ({ inicio: Math.max(0, Math.round(p.inicio - folga)), fim: Math.round(p.fim + folga), intensidade: Math.round(p.valor * 100) / 100 }))
    .sort((a, b) => a.inicio - b.inicio);
}
