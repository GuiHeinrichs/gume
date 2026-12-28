// O corte como o editor do app o enxerga: a edição (trechos, enquadramento, gancho, legenda), o post,
// a última prévia e o último render. Sem Electron: o que depende de pasta chega por parâmetro.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { EntradaGravarCorte, EntradaNovoCorte } from '../../../shared/esquemas';
import type {
  CorteEditor,
  Criador,
  DireitosCorte,
  EdicaoCorte,
  Fonte,
  LinhaCorte,
  MapaDoQuadro,
  PontoEnfase,
  PostCorte,
  SituacaoCorte,
} from '../../../shared/tipos';
import { horaLocal, lerJson, type Banco, type Linha } from './banco';
import { BASE_DOS_CORTES, linhaDeCorte } from './cortes';
import { criadorPorId, ErroDeUso } from './criadores';
import { fontePorId } from './fontes';
import { chaveDaConferencia, conferenciaDoCorte, regrasAtivas, type ConferenciaGuardada } from './regras';

/** O que o motor devolve ao renderizar (prévia ou final). */
export interface ResultadoDoRender {
  pasta: string;
  arquivo: string;
  previa: string;
  layout: string;
  duracao: number;
  legenda: string;
  blocos: number;
  enfase: PontoEnfase[];
  srtTexto: string;
  /** Onde o render desenhou a câmera, o gancho, a legenda e o emoji (quadro de 1080 × 1920). */
  mapa?: MapaDoQuadro | null;
}

interface PreviaGuardada {
  chave: string;
  feitaEm: string;
  duracao: number;
  layout: string;
  legendaSrt: string;
  enfase: PontoEnfase[];
  mapa?: MapaDoQuadro | null;
}

interface RenderGuardado {
  chave: string;
  feitoEm: string;
  mapa?: MapaDoQuadro | null;
  /** A legenda do corte, nos tempos do corte (é o roteiro da dublagem). */
  srt?: string;
}

interface DublagemGuardada {
  /** A chave do render que foi dublado. */
  chave: string;
  feitaEm: string;
  avisos: string[];
}

/** Mesma regra do motor para nomes de pasta. */
export function slug(texto: string): string {
  return (
    String(texto || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'corte'
  );
}

/** Identifica uma edição pelo que muda o vídeo: serve para saber se a prévia ainda vale. */
export function chaveDaEdicao(edicao: EdicaoCorte): string {
  const { gpu: _gpu, ganchoPosicao, ...resto } = edicao;
  // a posição padrão fica de fora: assim a chave dos cortes feitos antes de a opção existir não muda
  const oQueMudaOVideo = ganchoPosicao && ganchoPosicao !== 'padrao' ? { ...resto, ganchoPosicao } : resto;
  return crypto.createHash('sha1').update(JSON.stringify(oQueMudaOVideo)).digest('hex').slice(0, 16);
}

/** "🎮 @criador" entra sozinho no fim da legenda, a não ser que a pessoa já tenha citado o criador. */
export function legendaComCredito(legenda: string, credito: string): string {
  const texto = legenda.trim();
  const marca = credito.trim();
  if (!marca || texto.toLowerCase().includes(marca.toLowerCase())) return texto;
  return texto ? `${texto}\n\n🎮 ${marca}` : `🎮 ${marca}`;
}

/** Ponto de partida de um corte novo, a partir do que se sabe do criador. */
export function edicaoInicial(criador: Criador | null, fonte: Fonte, gpu: boolean, inicial: Pick<EntradaNovoCorte, 'trechos' | 'gancho'> = {}): EdicaoCorte {
  const principal = criador?.cameras.find((c) => c.principal) ?? criador?.cameras[0] ?? null;
  const vertical = (fonte.altura ?? 0) > (fonte.largura ?? 0);
  const falaPortugues = !criador || /^pt/i.test(criador.idioma);
  return {
    trechos: [...(inicial.trechos ?? [])].sort((a, b) => a.inicio - b.inicio),
    layout: principal && !vertical ? 'split' : 'auto',
    camera: principal ? { x: principal.x, y: principal.y, w: principal.w, h: principal.h } : null,
    x: 0.5,
    zoom: 1,
    gancho: inicial.gancho ?? '',
    ganchoSegundos: 0,
    ganchoPosicao: 'padrao',
    // fala em português dispensa legenda; em outro idioma, parte da transcrição para traduzir
    legenda: { modo: falaPortugues ? 'nenhuma' : 'transcrever', arquivo: '', texto: '' },
    enfase: { modo: 'auto', pontos: [] },
    gpu,
    dublagem: false,
  };
}

const tempoNoNome = (s: number): string => {
  const t = Math.floor(s);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${p(Math.floor(t / 3600))}h${p(Math.floor((t % 3600) / 60))}m${p(t % 60)}`;
};

function pastaLivre(banco: Banco, pastaCortes: string, nome: string): { nome: string; pasta: string } {
  const data = horaLocal().slice(0, 10);
  for (let n = 1; ; n++) {
    const candidato = n === 1 ? nome : `${nome}-${n}`;
    const pasta = path.join(pastaCortes, `${data}_${candidato}`);
    if (!fs.existsSync(pasta) && !banco.uma('select 1 from cortes where pasta = :pasta', { pasta })) return { nome: candidato, pasta };
  }
}

/** Cria o corte (ainda sem vídeo) a partir de uma fonte. A pasta dele é definida aqui e não muda mais. */
export function criarCorte(banco: Banco, pastaCortes: string, entrada: EntradaNovoCorte, gpu: boolean): number {
  const fonte = fontePorId(banco, entrada.fonteId);
  const criador = fonte.criadorId ? criadorPorId(banco, fonte.criadorId) : null;
  const edicao = edicaoInicial(criador, fonte, gpu, entrada);
  const primeiro = edicao.trechos[0];
  const base = edicao.gancho || (primeiro ? `${fonte.titulo} ${tempoNoNome(primeiro.inicio)}` : fonte.titulo);
  const { nome, pasta } = pastaLivre(banco, pastaCortes, slug(base));
  const agora = new Date().toISOString();
  return banco.transacao(() => {
    const { id } = banco.rodar(
      `insert into cortes (criador_id, fonte_id, nome, pasta, data, titulo, fonte_titulo, fonte_url, fonte_local, edicao, criado_em, atualizado_em)
       values (:criador, :fonte, :nome, :pasta, :data, :titulo, :fonteTitulo, :fonteUrl, :fonteLocal, :edicao, :agora, :agora)`,
      {
        criador: fonte.criadorId,
        fonte: fonte.id,
        nome,
        pasta,
        data: horaLocal().slice(0, 10),
        titulo: edicao.gancho || fonte.titulo,
        fonteTitulo: fonte.titulo,
        fonteUrl: fonte.url,
        fonteLocal: fonte.caminho,
        edicao: JSON.stringify(edicao),
        agora,
      },
    );
    banco.rodar('insert into posts (corte_id) values (:id)', { id });
    return id;
  });
}

const situacaoDoPost = (p: Linha | undefined, agora: string): SituacaoCorte => {
  if (!p) return 'rascunho';
  if (p.status === 'postado' || (p.status === 'agendado' && String(p.publicar_em ?? '') <= agora)) return 'no-ar';
  if (p.status === 'rascunho' && p.tiktok_id) return 'no-ar';
  return p.status === 'agendado' ? 'agendado' : 'rascunho';
};

/** `pastaPrevias`: onde ficam as prévias (uma subpasta por corte). */
export function abrirCorte(banco: Banco, id: number, pastaPrevias: string): CorteEditor {
  const k = banco.uma('select * from cortes where id = :id', { id });
  if (!k) throw new ErroDeUso('Esse corte não existe mais.');
  const fonte = k.fonte_id ? fontePorId(banco, Number(k.fonte_id)) : null;
  const criador = k.criador_id ? criadorPorId(banco, Number(k.criador_id)) : null;
  const p = banco.uma('select * from posts where corte_id = :id', { id });
  const guardada = lerJson<EdicaoCorte | null>(k.edicao, null);
  // cortes guardados antes de a posição do gancho existir
  const edicao: EdicaoCorte | null = guardada ? { ...guardada, ganchoPosicao: guardada.ganchoPosicao ?? 'padrao' } : null;
  const chave = edicao ? chaveDaEdicao(edicao) : '';
  const previa = lerJson<PreviaGuardada | null>(k.previa, null);
  const render = lerJson<RenderGuardado | null>(k.render, null);
  const temVideo = Number(k.tem_video) === 1 && fs.existsSync(path.join(String(k.pasta), 'corte.mp4'));
  const temPrevia = !!previa && fs.existsSync(path.join(pastaPrevias, String(id), 'corte.mp4'));
  const dublagem = lerJson<DublagemGuardada | null>(k.dublagem, null);
  const temDublado = !!dublagem && fs.existsSync(path.join(String(k.pasta), 'dublado', 'corte.mp4'));
  const versao = (texto: string): string => encodeURIComponent(texto.replace(/\D/g, ''));

  const post: PostCorte = {
    legenda: p ? String(p.legenda) : '',
    hashtags: p ? String(p.hashtags) : '',
    ia: Number(p?.ia ?? 0) === 1,
    status: p?.status === 'agendado' || p?.status === 'postado' ? p.status : 'rascunho',
    publicarEm: p?.publicar_em ? String(p.publicar_em) : null,
  };
  const direitos: DireitosCorte = criador ? 'ok' : 'sem-criador';

  return {
    id,
    nome: String(k.nome),
    titulo: String(k.titulo),
    pasta: String(k.pasta),
    fonte,
    criadorId: criador?.id ?? null,
    criador: criador?.nome ?? null,
    credito: criador?.credito ?? '',
    idioma: criador?.idioma ?? 'pt-BR',
    direitos,
    cameras: criador?.cameras ?? [],
    edicao,
    post,
    previa:
      previa && temPrevia
        ? {
            video: `gume-media://previa/${id}/corte.mp4?v=${versao(previa.feitaEm)}`,
            feitaEm: previa.feitaEm,
            desatualizada: previa.chave !== chave,
            duracao: previa.duracao,
            layout: previa.layout,
            legendaSrt: previa.legendaSrt,
            enfase: previa.enfase,
            mapa: previa.mapa ?? null,
          }
        : null,
    video: temVideo ? `gume-media://corte/${id}/corte.mp4?v=${versao(render?.feitoEm ?? String(k.atualizado_em))}` : null,
    videoApagadoEm: !temVideo && k.video_apagado_em ? String(k.video_apagado_em) : null,
    manter: Number(k.manter) === 1,
    renderDesatualizado: temVideo && !!edicao && render?.chave !== chave,
    dublagem: dublagem
      ? {
          video: temDublado ? `gume-media://corte/${id}/dublado.mp4?v=${versao(dublagem.feitaEm)}` : null,
          feitaEm: dublagem.feitaEm,
          desatualizada: !render || dublagem.chave !== render.chave || render.chave !== chave,
          avisos: dublagem.avisos,
        }
      : null,
    duracao: k.duracao === null ? null : Number(k.duracao),
    situacao: situacaoDoPost(p, horaLocal()),
    regras: conferenciaDoCorte(lerJson<ConferenciaGuardada | null>(k.conferencia, null), chaveDaConferencia(chave, post, regrasAtivas(banco))),
  };
}

/** O mapa do quadro do último render (prévia ou final), para o Revisor conferir as regras de tela. */
export function mapaDoCorte(banco: Banco, id: number, base: 'previa' | 'final'): MapaDoQuadro | null {
  const k = banco.uma<{ previa: string | null; render: string | null }>('select previa, render from cortes where id = :id', { id });
  const guardado = lerJson<{ mapa?: MapaDoQuadro | null } | null>(base === 'previa' ? k?.previa : k?.render, null);
  return guardado?.mapa ?? null;
}

/** Guarda a edição e o post. Depois de enviado ao TikTok, o corte não muda mais por aqui. */
export function gravarCorte(banco: Banco, e: EntradaGravarCorte): void {
  const k = banco.uma<{ id: number; edicao: string | null }>('select id, edicao from cortes where id = :id', { id: e.id });
  if (!k) throw new ErroDeUso('Esse corte não existe mais.');
  if (!k.edicao) throw new ErroDeUso('Esse corte veio da mesa antiga e não tem edição para alterar.');
  const edicao: EdicaoCorte = { ...e.edicao, trechos: [...e.edicao.trechos].sort((a, b) => a.inicio - b.inicio) };
  banco.transacao(() => {
    banco.rodar('update cortes set titulo = :titulo, edicao = :edicao, atualizado_em = :agora where id = :id', {
      id: e.id,
      titulo: e.titulo || edicao.gancho || '',
      edicao: JSON.stringify(edicao),
      agora: new Date().toISOString(),
    });
    banco.rodar(
      `insert into posts (corte_id, legenda, hashtags, ia) values (:id, :legenda, :hashtags, :ia)
       on conflict (corte_id) do update set legenda = excluded.legenda, hashtags = excluded.hashtags, ia = excluded.ia`,
      { id: e.id, legenda: e.post.legenda, hashtags: e.post.hashtags, ia: e.post.ia ? 1 : 0 },
    );
  });
}

/** Tira o corte do app. Os arquivos continuam no disco. */
export function removerCorte(banco: Banco, id: number): void {
  banco.rodar('delete from cortes where id = :id', { id });
}

export function registrarPrevia(banco: Banco, id: number, chave: string, r: ResultadoDoRender): void {
  const previa: PreviaGuardada = { chave, feitaEm: new Date().toISOString(), duracao: r.duracao, layout: r.layout, legendaSrt: r.srtTexto, enfase: r.enfase, mapa: r.mapa ?? null };
  banco.rodar('update cortes set previa = :previa where id = :id', { id, previa: JSON.stringify(previa) });
}

export function registrarRender(banco: Banco, id: number, chave: string, r: ResultadoDoRender): void {
  const agora = new Date().toISOString();
  const render: RenderGuardado = { chave, feitoEm: agora, srt: r.srtTexto, mapa: r.mapa ?? null };
  banco.rodar(
    `update cortes set tem_video = 1, tem_previa = :temPrevia, duracao = :duracao, layout = :layout, legenda = :legenda,
       render = :render, video_apagado_em = null, atualizado_em = :agora
     where id = :id`,
    {
      id,
      temPrevia: fs.existsSync(r.previa) ? 1 : 0,
      duracao: r.duracao,
      layout: r.layout,
      legenda: r.legenda,
      render: JSON.stringify(render),
      agora,
    },
  );
}

/** O que o motor recebe para renderizar (ver engine/tarefas/corte.mjs). */
export function pedidoDeRender(
  corte: CorteEditor,
  opcoes: { rascunho: boolean; pasta: string; cacheWhisper: string },
): Record<string, unknown> {
  const e = corte.edicao;
  if (!e || !corte.fonte?.caminho) throw new ErroDeUso('Esse corte não tem fonte para renderizar.');
  if (!corte.fonte.existe) throw new ErroDeUso(`O vídeo da fonte saiu do lugar: ${corte.fonte.caminho}`);
  const cam = e.camera;
  return {
    fonte: corte.fonte.caminho,
    pasta: opcoes.pasta,
    nome: corte.nome,
    rascunho: opcoes.rascunho,
    gpu: e.gpu,
    trechos: e.trechos.map((t) => [t.inicio, t.fim]),
    layout: e.layout,
    cam: e.layout === 'split' && cam ? `${cam.x},${cam.y},${cam.w},${cam.h}` : null,
    x: e.x,
    zoom: e.zoom,
    gancho: e.gancho,
    ganchoSegundos: e.ganchoSegundos,
    ganchoPosicao: e.ganchoPosicao,
    legenda: e.legenda,
    enfase: e.enfase,
    cacheWhisper: opcoes.cacheWhisper,
    post: opcoes.rascunho
      ? null
      : {
          titulo: corte.titulo || e.gancho || corte.nome,
          fonte: corte.fonte.url ? `${corte.fonte.titulo} (${corte.fonte.url})` : corte.fonte.titulo,
          legenda: legendaComCredito(corte.post.legenda, corte.credito),
          hashtags: corte.post.hashtags,
          agendar: corte.post.status === 'rascunho' ? (corte.post.publicarEm ?? '') : '',
          ia: corte.post.ia,
          direitos: true,
        },
  };
}

/** Todos os cortes, do mais novo para o mais antigo. */
export function listarCortes(banco: Banco, quando: Date = new Date()): LinhaCorte[] {
  return banco.todas(`with t as (${BASE_DOS_CORTES}) select * from t order by data desc, id desc`, { agora: horaLocal(quando) }).map(linhaDeCorte);
}

/** O roteiro da dublagem: a legenda do último render final, nos tempos do corte. */
export function roteiroDaDublagem(banco: Banco, id: number): { roteiro: string; chave: string } | null {
  const k = banco.uma<{ render: string | null }>('select render from cortes where id = :id', { id });
  const render = lerJson<RenderGuardado | null>(k?.render, null);
  return render ? { roteiro: render.srt ?? '', chave: render.chave } : null;
}

export function registrarDublagem(banco: Banco, id: number, chave: string, avisos: string[]): void {
  const d: DublagemGuardada = { chave, feitaEm: new Date().toISOString(), avisos };
  banco.rodar('update cortes set dublagem = :d where id = :id', { id, d: JSON.stringify(d) });
}

/** Avisos da conferência da dublagem: fala que o Whisper não entendeu ou que precisou correr demais. */
export function avisosDaDublagem(falas: { n: number; texto: string; rate: number; nota: number | null }[]): string[] {
  return falas.flatMap((f) => {
    const avisos: string[] = [];
    if (f.nota !== null && f.nota < 0.75) avisos.push(`Fala ${f.n} pouco clara (${Math.round(f.nota * 100)}% entendido): "${f.texto}"`);
    if (f.rate > 25) avisos.push(`Fala ${f.n} corrida (+${f.rate}%): encurte o texto da legenda nesse ponto.`);
    return avisos;
  });
}
