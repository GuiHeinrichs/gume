// Validação do que a interface manda ao processo principal. O processo principal nunca confia
// no formato do pedido: cada canal com parâmetros passa por um destes esquemas antes do tratador.
import { z } from 'zod';

const texto = (max: number) => z.string().trim().max(max);
const caminho = texto(1024);
const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use a data no formato AAAA-MM-DD');
const id = z.number().int().positive();

export const esquemaCanal = z.object({
  plataforma: texto(40).min(1, 'informe a plataforma'),
  nome: texto(120),
  endereco: texto(500),
  idCanal: texto(120),
});

export const esquemaCriador = z
  .object({
    id: id.optional(),
    nome: texto(80).min(1, 'informe o nome'),
    /** Sem trava de permissão: todo criador fica "liberado". O campo segue para os dados antigos. */
    status: z.enum(['liberado', 'pendente']).default('liberado'),
    credito: texto(80),
    idioma: texto(20).min(1, 'informe o idioma da fala'),
    apelidos: z.array(texto(40).min(1)).max(20),
    canais: z.array(esquemaCanal).max(20),
    permissao: texto(2000),
    permissaoEm: data.nullable(),
    comprovante: texto(1000),
    notas: texto(4000),
  });

export const esquemaCamera = z.object({
  id: id.optional(),
  criadorId: id,
  nome: texto(60).min(1, 'dê um nome à posição'),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  w: z.number().int().positive('a largura precisa ser maior que zero'),
  h: z.number().int().positive('a altura precisa ser maior que zero'),
  larguraRef: z.number().int().positive(),
  alturaRef: z.number().int().positive(),
  principal: z.boolean(),
}).refine((c) => c.x + c.w <= c.larguraRef && c.y + c.h <= c.alturaRef, {
  message: 'a câmera precisa caber dentro do quadro',
});

export const esquemaFerramentas = z.object({
  ffmpeg: caminho,
  ffprobe: caminho,
  ytdlp: caminho,
  whisperPython: caminho,
  whisperModelos: caminho,
  whisperPasta: caminho,
  whisperModelo: texto(80),
  dublagemPython: caminho,
  dublagemPasta: caminho,
  chrome: caminho,
  chromePerfil: caminho,
  chromePorta: z.number().int().min(1024, 'use uma porta entre 1024 e 65535').max(65535, 'use uma porta entre 1024 e 65535'),
  youtubeCookies: caminho,
});

export const esquemaId = id;
export const esquemaPasta = z.object({ pasta: caminho.min(1, 'escolha uma pasta') });
export const esquemaEscolha = z.object({ tipo: z.enum(['pasta', 'executavel', 'arquivo']), titulo: texto(120).optional() });
export const esquemaChave = z.object({ chave: z.string().trim().min(20, 'a chave parece curta demais').max(400) });
export const esquemaModelo = z.object({ modelo: texto(80).min(1) });
export const esquemaTema = z.object({ tema: z.enum(['sistema', 'claro', 'escuro']) });

// ---------- Fontes e editor de corte ----------

const tempo = z.number().min(0).max(60 * 60 * 48);

export const esquemaTrecho = z
  .object({ inicio: tempo, fim: tempo })
  .refine((t) => t.fim > t.inicio, { message: 'o fim de cada trecho precisa vir depois do início' });

export const esquemaRetangulo = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  w: z.number().int().positive(),
  h: z.number().int().positive(),
});

/** A edição como ela é guardada: pode estar incompleta (sem trecho, sem câmera) enquanto a pessoa monta o corte. */
export const esquemaEdicaoGuardada = z.object({
    trechos: z.array(esquemaTrecho).max(40),
    layout: z.enum(['auto', 'split', 'blur', 'crop', 'fit']),
    camera: esquemaRetangulo.nullable(),
    x: z.number().min(0).max(1),
    zoom: z.number().min(0.5).max(3),
    gancho: texto(120),
    ganchoSegundos: z.number().min(0).max(600),
    // cortes guardados antes de a opção existir não têm o campo
    ganchoPosicao: z.enum(['padrao', 'jogo']).default('padrao'),
    legenda: z.object({
      modo: z.enum(['nenhuma', 'transcrever', 'arquivo', 'texto']),
      arquivo: caminho,
      texto: z.string().max(200_000),
    }),
    enfase: z.object({
      modo: z.enum(['auto', 'nenhuma', 'manual']),
      pontos: z.array(z.object({ t: tempo, emoji: z.string().trim().max(16).nullable() })).max(40),
    }),
    gpu: z.boolean(),
    dublagem: z.boolean(),
  });

/** A edição pronta para renderizar. */
export const esquemaEdicao = esquemaEdicaoGuardada.superRefine((e, ctx) => {
    if (!e.trechos.length) ctx.addIssue({ code: 'custom', message: 'marque pelo menos um trecho' });
    const ordenados = [...e.trechos].sort((a, b) => a.inicio - b.inicio);
    if (ordenados.some((t, i) => i > 0 && t.inicio < (ordenados[i - 1]?.fim ?? 0))) {
      ctx.addIssue({ code: 'custom', message: 'os trechos se sobrepõem' });
    }
    if (e.layout === 'split' && !e.camera) {
      ctx.addIssue({ code: 'custom', message: 'para "Webcam + jogo", escolha a posição da câmera' });
    }
    if (e.legenda.modo === 'arquivo' && !e.legenda.arquivo) {
      ctx.addIssue({ code: 'custom', message: 'escolha o arquivo de legenda' });
    }
  });

export const esquemaNovaFonte = z.object({ caminho: caminho.min(1, 'escolha o arquivo de vídeo'), criadorId: id });
export const esquemaCriadorDaFonte = z.object({ id, criadorId: id });
export const esquemaQuadro = z.object({ fonteId: id, t: tempo });
export const esquemaNovoCorte = z.object({
  fonteId: id,
  trechos: z.array(esquemaTrecho).max(40).optional(),
  gancho: texto(120).optional(),
});
export const esquemaPost = z.object({ legenda: texto(4000), hashtags: texto(600), ia: z.boolean() });
export const esquemaGravarCorte = z.object({ id, titulo: texto(160), edicao: esquemaEdicaoGuardada, post: esquemaPost });

export const esquemaRevisarLegenda = z.object({ corteId: id, texto: z.string().min(1).max(200_000), traduzir: z.boolean() });

export const esquemaAnalisar = z.object({ fonteId: id, transcrever: z.boolean() });
const link = z.string().trim().max(600).regex(/^https?:\/\/\S+$/i, 'cole o endereço completo do vídeo (começando com https://)');
export const esquemaLink = z.object({ url: link });
export const esquemaBaixar = z
  .object({ url: link, inicio: tempo.nullable(), fim: tempo.nullable() })
  .refine((b) => (b.inicio === null) === (b.fim === null), { message: 'para baixar só um pedaço, informe o início e o fim' })
  .refine((b) => b.inicio === null || b.fim === null || b.fim > b.inicio + 1, { message: 'o fim precisa vir depois do início' });
export const esquemaConta = z.object({ sobre: texto(600) });

const horario = z.string().regex(/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/, 'use o horário no formato AAAA-MM-DD HH:MM');
export const esquemaMarcarHorario = z.object({ corteId: id, quando: horario.nullable() });
export const esquemaPreferenciasDaFila = z.object({
  horarios: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'escreva os horários como 18:30')).min(1, 'informe pelo menos um horário').max(8),
  modo: z.enum(['revisao', 'auto']),
});
export const esquemaEnviar = z.object({ corteId: id, agora: z.boolean() });
export const esquemaSituacaoDoPost = z.object({ corteId: id, situacao: z.enum(['postado', 'rascunho']) });
export const esquemaLigada = z.object({ ligada: z.boolean() });

// ---------- Regras da conta ----------

export const AREAS_DE_REGRA = ['tela', 'gancho', 'legenda', 'post', 'corte', 'geral'] as const;
const textoDaRegra = texto(400).min(4, 'escreva a regra');
export const esquemaRegra = z.object({
  id: id.optional(),
  texto: textoDaRegra,
  area: z.enum(AREAS_DE_REGRA),
  rigor: z.enum(['trava', 'aviso']),
  ativa: z.boolean(),
  como: texto(400),
});
export const esquemaTextoDaRegra = z.object({ texto: textoDaRegra });
export const esquemaConferirRegras = z.object({ corteId: id, forcar: z.boolean() });
export const esquemaDispensarRegra = z.object({ corteId: id, regraId: id, dispensada: z.boolean() });
const idDoTikTok = z.string().regex(/^\d{15,25}$/, 'identificador de post do TikTok inválido');
export const quemVe = z.enum(['todos', 'amigos', 'somente-eu']);
export const esquemaPostDaConta = z.object({ id: idDoTikTok });
export const esquemaMudancaNoPost = z
  .object({
    id: idDoTikTok,
    legenda: z.string().trim().min(1, 'a legenda não pode ficar vazia').max(4000, 'a legenda passa de 4.000 caracteres').optional(),
    quemVe: quemVe.optional(),
    comentarios: z.boolean().optional(),
    reutilizacao: z.boolean().optional(),
  })
  .refine((m) => m.legenda !== undefined || m.quemVe !== undefined || m.comentarios !== undefined || m.reutilizacao !== undefined, { message: 'nada para mudar no post' });
export const esquemaFixarPost = z.object({ id: idDoTikTok, fixar: z.boolean() });
export const esquemaEnviarAoAssistente = z.object({ conversaId: id, texto: z.string().trim().min(1, 'escreva o pedido').max(8000) });
export const esquemaAjustesDoAssistente = z.object({ publicarSozinho: z.boolean() });
export const esquemaResposta = z.object({ pedidoId: z.string().regex(/^[\w-]{1,80}$/), aprovado: z.boolean() });

const dias = z.number().int().min(1, 'pelo menos 1 dia').max(30, 'no máximo 30 dias');
const itens = (max: number) => z.array(texto(200).min(1)).max(max);
const perfil = z.string().trim().regex(/^@?[\w.]{2,30}$/, 'escreva o perfil do TikTok como @fulano');
export const esquemaBuscarRadar = z.object({ dias, vertical: z.boolean() });
export const esquemaRaioX = z.object({ url: link });
export const esquemaChaveDoRaioX = z.string().regex(/^[\w.-]{3,120}$/, 'chave inválida');
export const esquemaFontesDoRadar = z.object({
  dias,
  consultas: itens(20),
  hashtags: itens(20),
  canais: itens(30),
  perfis: z.array(perfil).max(40),
  filtro: texto(300),
});
export const esquemaPerfis = z.object({ perfis: z.array(perfil).min(1, 'informe pelo menos um perfil').max(10, 'no máximo 10 perfis por vez') });
export const esquemaMarcarPauta = z.object({ id, situacao: z.enum(['nova', 'usada', 'descartada']) });
/** Links que o app abre no navegador: só YouTube e TikTok, por https. */
export const esquemaLinkExterno = z.object({
  url: z
    .string()
    .trim()
    .max(600)
    .refine((u) => {
      try {
        const e = new URL(u);
        return e.protocol === 'https:' && /(^|\.)(youtube\.com|youtu\.be|tiktok\.com)$/.test(e.hostname);
      } catch {
        return false;
      }
    }, 'só endereços do YouTube ou do TikTok'),
});

export const esquemaAjustesDaLimpeza = z.object({ automatica: z.boolean(), dias: z.number().int().min(7).max(365), fontes: z.boolean() });
export const esquemaManter = z.object({ corteId: id, manter: z.boolean() });
export const esquemaLimpar = z.object({ cortes: z.array(id).max(5000), fontes: z.array(id).max(5000) });

export type EntradaCriador = z.infer<typeof esquemaCriador>;
export type EntradaCamera = z.infer<typeof esquemaCamera>;
export type EntradaNovoCorte = z.infer<typeof esquemaNovoCorte>;
export type EntradaGravarCorte = z.infer<typeof esquemaGravarCorte>;
export type EntradaRegra = z.infer<typeof esquemaRegra>;

/** Primeira falha de validação, numa frase pronta para mostrar. */
export function mensagemDeValidacao(erro: z.ZodError): string {
  const falha = erro.issues[0];
  if (!falha) return 'Dados inválidos.';
  const campo = falha.path.length ? `${falha.path.join('.')}: ` : '';
  return campo + falha.message;
}
