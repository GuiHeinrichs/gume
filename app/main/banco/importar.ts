// Grava no banco o que o motor leu da mesa de cortes antiga (engine/importacao/mesa.mjs).
// Pode rodar de novo: cortes são reconhecidos pela pasta, criadores pelo nome, leituras pela data.
import type { ResumoImportacao } from '../../../shared/tipos';
import { gravarConfigMotor, lerConfigMotor, type ConfigMotor } from './ajustes';
import { horaLocal, type Banco } from './banco';

export interface CriadorDaMesa {
  nome: string;
  apelidos?: string[];
  status?: string;
  credito?: string;
  idioma?: string;
  permissao?: string;
  permissao_em?: string | null;
  canais?: { plataforma?: string; nome?: string; endereco?: string; id_canal?: string }[];
  notas?: string;
  cameras?: { nome?: string; x: number; y: number; w: number; h: number; principal?: boolean }[];
}

export interface CorteDaMesa {
  pasta: string;
  data: string;
  nome: string;
  titulo: string;
  fonteTitulo: string;
  fonteUrl: string | null;
  fonteLocal: string | null;
  duracao: number | null;
  layout: string | null;
  legenda: string | null;
  parametros: unknown;
  temVideo: boolean;
  temPrevia: boolean;
  credito: string | null;
  post: {
    legenda: string;
    hashtags: string;
    ia: boolean;
    status: 'rascunho' | 'agendado' | 'postado';
    publicarEm: string | null;
    enviadoEm: string | null;
  } | null;
}

/** Um vídeo da conta, como o motor lê do TikTok Studio (engine/desempenho/itens.mjs). */
export interface ItemLido {
  id: string;
  descricao: string;
  /** Segundos desde 1970, quando o TikTok informa. */
  publicadoEm?: number | null;
  duracao?: number | null;
  views: number | null;
  curtidas: number | null;
  comentarios: number | null;
  compartilhamentos: number | null;
  salvos: number | null;
}

export interface LeituraDaMesa {
  /** "AAAA-MM-DD" (leituras antigas) ou "AAAA-MM-DD HH:MM". */
  coletadoEm: string;
  itens: ItemLido[];
}

export interface DadosDaMesa {
  pasta: string;
  config: ConfigMotor | null;
  criadores: CriadorDaMesa[];
  cortes: CorteDaMesa[];
  leituras: LeituraDaMesa[];
}

const normalizar = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase();
/** "2026-12-02 9:05" → "2026-12-02 09:05", para comparar horários como texto. */
const hora = (s: string | null): string | null => (s ? s.replace(/ (\d):/, ' 0$1:') : null);

function importarCriadores(banco: Banco, criadores: CriadorDaMesa[], agora: string): ResumoImportacao['criadores'] {
  const resumo = { novos: 0, jaExistiam: 0 };
  for (const c of criadores) {
    if (!c?.nome) continue;
    // Quem já está no app não é sobrescrito: a tela Criadores é a fonte da verdade.
    if (banco.uma('select 1 from criadores where nome = :nome collate nocase', { nome: c.nome })) {
      resumo.jaExistiam++;
      continue;
    }
    const { id } = banco.rodar(
      `insert into criadores (nome, status, credito, idioma, apelidos, canais, permissao, permissao_em, notas, criado_em, atualizado_em)
       values (:nome, :status, :credito, :idioma, :apelidos, :canais, :permissao, :permissao_em, :notas, :agora, :agora)`,
      {
        nome: c.nome,
        status: 'liberado',
        credito: c.credito ?? '',
        idioma: c.idioma || 'pt-BR',
        apelidos: JSON.stringify(c.apelidos ?? []),
        canais: JSON.stringify(
          (c.canais ?? []).map((k) => ({
            plataforma: k.plataforma ?? '',
            nome: k.nome ?? '',
            endereco: k.endereco ?? '',
            idCanal: k.id_canal ?? '',
          })),
        ),
        permissao: c.permissao ?? '',
        permissao_em: c.permissao_em ?? null,
        notas: c.notas ?? '',
        agora,
      },
    );
    (c.cameras ?? []).forEach((cam, i) => {
      banco.rodar(
        `insert into perfis_camera (criador_id, nome, x, y, w, h, principal)
         values (:criador, :nome, :x, :y, :w, :h, :principal)`,
        {
          criador: id,
          nome: cam.nome || `posição ${i + 1}`,
          x: cam.x,
          y: cam.y,
          w: cam.w,
          h: cam.h,
          principal: cam.principal || (i === 0 && !c.cameras?.some((o) => o.principal)) ? 1 : 0,
        },
      );
    });
    resumo.novos++;
  }
  return resumo;
}

/** Liga o corte a um criador pelo crédito que está na legenda ou, na falta, pelo prefixo do nome. */
function acharCriador(banco: Banco, corte: CorteDaMesa): number | null {
  const criadores = banco.todas<{ id: number; credito: string; apelidos: string }>(
    "select id, credito, apelidos from criadores where tipo = 'terceiro'",
  );
  if (corte.credito) {
    const porCredito = criadores.find((c) => c.credito && c.credito.toLowerCase() === corte.credito?.toLowerCase());
    if (porCredito) return Number(porCredito.id);
  }
  const nome = corte.nome.toLowerCase();
  for (const c of criadores) {
    let apelidos: string[] = [];
    try {
      apelidos = JSON.parse(c.apelidos) as string[];
    } catch {
      /* apelidos inválidos não ligam nada */
    }
    if (apelidos.some((a) => nome === a.toLowerCase() || nome.startsWith(`${a.toLowerCase()}-`))) return Number(c.id);
  }
  return null;
}

function importarCortes(banco: Banco, cortes: CorteDaMesa[], agora: string): ResumoImportacao['cortes'] {
  const resumo = { novos: 0, atualizados: 0, semCriador: 0 };
  for (const k of cortes) {
    const campos = {
      nome: k.nome,
      pasta: k.pasta,
      data: k.data,
      titulo: k.titulo,
      fonte_titulo: k.fonteTitulo ?? '',
      fonte_url: k.fonteUrl,
      fonte_local: k.fonteLocal,
      duracao: k.duracao,
      layout: k.layout,
      legenda: k.legenda,
      parametros: k.parametros ? JSON.stringify(k.parametros) : null,
      tem_video: k.temVideo ? 1 : 0,
      tem_previa: k.temPrevia ? 1 : 0,
      agora,
    };
    const existente = banco.uma<{ id: number; criador_id: number | null }>(
      'select id, criador_id from cortes where pasta = :pasta',
      { pasta: k.pasta },
    );
    let corteId: number;
    let criadorId: number | null;
    if (existente) {
      corteId = Number(existente.id);
      // um criador já escolhido no app não muda numa nova importação
      criadorId = existente.criador_id === null ? acharCriador(banco, k) : Number(existente.criador_id);
      banco.rodar(
        `update cortes set nome = :nome, data = :data, titulo = :titulo, fonte_titulo = :fonte_titulo, fonte_url = :fonte_url,
           fonte_local = :fonte_local, duracao = :duracao, layout = :layout, legenda = :legenda, parametros = :parametros,
           tem_video = case when video_apagado_em is null then :tem_video else 1 end,
           video_apagado_em = case when :tem_video = 1 then null else video_apagado_em end, tem_previa = :tem_previa, criador_id = :criador, atualizado_em = :agora
         where pasta = :pasta`,
        { ...campos, criador: criadorId },
      );
      resumo.atualizados++;
    } else {
      criadorId = acharCriador(banco, k);
      corteId = banco.rodar(
        `insert into cortes (criador_id, nome, pasta, data, titulo, fonte_titulo, fonte_url, fonte_local, duracao, layout,
           legenda, parametros, tem_video, tem_previa, criado_em, atualizado_em)
         values (:criador, :nome, :pasta, :data, :titulo, :fonte_titulo, :fonte_url, :fonte_local, :duracao, :layout,
           :legenda, :parametros, :tem_video, :tem_previa, :agora, :agora)`,
        { ...campos, criador: criadorId },
      ).id;
      resumo.novos++;
    }
    if (criadorId === null) resumo.semCriador++;

    if (k.post) {
      // o post.md ainda manda no status, até a Fila do app assumir a publicação
      banco.rodar(
        `insert into posts (corte_id, legenda, hashtags, status, publicar_em, enviado_em, ia)
         values (:corte, :legenda, :hashtags, :status, :publicar_em, :enviado_em, :ia)
         on conflict (corte_id) do update set legenda = excluded.legenda, hashtags = excluded.hashtags,
           status = excluded.status, publicar_em = excluded.publicar_em, enviado_em = excluded.enviado_em, ia = excluded.ia`,
        {
          corte: corteId,
          legenda: k.post.legenda,
          hashtags: k.post.hashtags,
          status: k.post.status,
          publicar_em: hora(k.post.publicarEm),
          enviado_em: hora(k.post.enviadoEm),
          ia: k.post.ia ? 1 : 0,
        },
      );
    }
  }
  return resumo;
}

/** Casa cada vídeo do TikTok com um post pelo começo da legenda (o TikTok junta legenda e hashtags). */
export function gravarLeituras(banco: Banco, leituras: LeituraDaMesa[]): ResumoImportacao['metricas'] {
  const resumo = { leituras: 0, linhas: 0, postsSemPar: 0 };
  const posts = banco
    .todas<{ id: number; legenda: string; tiktok_id: string | null }>('select id, legenda, tiktok_id from posts')
    .map((p) => ({ id: Number(p.id), tiktokId: p.tiktok_id, comeco: normalizar(p.legenda).slice(0, 48) }));
  const semPar = new Set<string>();

  for (const leitura of leituras) {
    resumo.leituras++;
    for (const item of leitura.itens) {
      const descricao = normalizar(item.descricao);
      const post =
        posts.find((p) => p.tiktokId === item.id) ??
        posts.find((p) => p.comeco.length >= 12 && descricao.startsWith(p.comeco));
      if (!post) {
        semPar.add(item.id);
        continue;
      }
      if (!post.tiktokId) {
        post.tiktokId = item.id;
        banco.rodar('update posts set tiktok_id = :tiktok where id = :id', { tiktok: item.id, id: post.id });
      }
      // o endereço do vídeo e a hora em que foi ao ar, quando ainda não se sabia
      banco.rodar('update posts set tiktok_url = coalesce(tiktok_url, :url), publicado_em = coalesce(:publicado, publicado_em) where id = :id', {
        id: post.id,
        url: `https://www.tiktok.com/@/video/${item.id}`,
        publicado: item.publicadoEm ? horaLocal(new Date(item.publicadoEm * 1000)) : null,
      });
      const { mudancas } = banco.rodar(
        `insert into metricas (post_id, coletado_em, views, curtidas, comentarios, compartilhamentos, salvos)
         values (:post, :quando, :views, :curtidas, :comentarios, :compartilhamentos, :salvos)
         on conflict (post_id, coletado_em) do update set views = excluded.views, curtidas = excluded.curtidas,
           comentarios = excluded.comentarios, compartilhamentos = excluded.compartilhamentos, salvos = excluded.salvos`,
        {
          post: post.id,
          quando: leitura.coletadoEm,
          views: item.views,
          curtidas: item.curtidas,
          comentarios: item.comentarios,
          compartilhamentos: item.compartilhamentos,
          salvos: item.salvos,
        },
      );
      resumo.linhas += mudancas;
    }
  }
  resumo.postsSemPar = semPar.size;
  return resumo;
}

export function importarMesa(banco: Banco, dados: DadosDaMesa, quando: Date = new Date()): ResumoImportacao {
  const agora = quando.toISOString();
  return banco.transacao(() => {
    const avisos: string[] = [];

    // Os ajustes do motor completam os do app, seção por seção (radar, whisper, publicar...): o que o app já tem
    // fica como está; o que ele ainda não tem vem do config.json.
    const atual = lerConfigMotor(banco);
    const faltando = dados.config ? Object.keys(dados.config).filter((secao) => !(secao in atual)) : [];
    const ajustesImportados = faltando.length > 0;
    if (dados.config && ajustesImportados) {
      const config = dados.config;
      gravarConfigMotor(banco, { ...atual, ...Object.fromEntries(faltando.map((secao) => [secao, config[secao]])) });
    }

    const criadores = importarCriadores(banco, dados.criadores, agora);
    const cortes = importarCortes(banco, dados.cortes, agora);
    const metricas = gravarLeituras(banco, dados.leituras);

    if (!dados.criadores.length) avisos.push('Não havia lista de criadores (data/criadores.json) na pasta importada.');
    if (cortes.semCriador) {
      avisos.push(`${cortes.semCriador} ${cortes.semCriador === 1 ? 'corte ficou' : 'cortes ficaram'} sem criador (sai sem crédito na legenda).`);
    }
    if (metricas.postsSemPar) {
      avisos.push(`${metricas.postsSemPar} ${metricas.postsSemPar === 1 ? 'vídeo da conta não casou' : 'vídeos da conta não casaram'} com nenhum corte.`);
    }
    return { origem: dados.pasta, cortes, criadores, metricas, ajustesImportados, avisos };
  });
}
