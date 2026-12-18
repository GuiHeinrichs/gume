// Entradas da Fila e do Desempenho do app: conferir um post, publicar ou agendar no TikTok pelo Chrome do robô,
// ver se a conta está conectada e ler os números dos posts. Tudo passa pelas mesmas funções dos comandos
// publicar e desempenho.
import fs from 'node:fs';
import path from 'node:path';
import { entrada, falhar } from '../nucleo/index.mjs';
import { abrirNavegador, logadoTikTok, cfgPublicar } from '../nucleo/navegador.mjs';
import { publicar } from '../publicar/index.mjs';
import { lerPost, montarPostMd, validar } from '../publicar/post.mjs';
import { desempenho } from '../desempenho/index.mjs';
import { normalizarItens, normalizarPosts } from '../desempenho/itens.mjs';
export { editarPost, excluirPost, fixarPost, privacidadeDoPost } from '../conta/index.mjs';

// O app guarda legenda, hashtags e horário no banco: antes de conferir ou publicar, o post.md do corte
// (o que a publicação lê) é reescrito com o que está valendo. Corte que veio da mesa antiga mantém o seu.
function prepararPost(params) {
  const pasta = path.resolve(String(params?.pasta || ''));
  if (!params?.pasta || !fs.existsSync(pasta)) falhar('A pasta do corte saiu do lugar.');
  const video = params.video ? path.resolve(String(params.video)) : path.join(pasta, 'corte.mp4');
  if (params.post) fs.writeFileSync(path.join(pasta, 'post.md'), montarPostMd({ ...params.post, arquivo: video }), 'utf8');
  return { pasta, video };
}

// params: { pasta, video?, post?, semCredito? } → { erros } (o que impede a publicação; vazio = pode ir)
export const conferirPost = entrada(async function conferirPost(params) {
  const { pasta, video } = prepararPost(params);
  if (!fs.existsSync(path.join(pasta, 'post.md'))) return { erros: ['o corte não tem post.md: renderize o corte de novo'] };
  const p = lerPost(pasta, { raiz: pasta, video });
  return { erros: validar(p, { raiz: pasta, semCredito: !!params.semCredito }) };
});

// params: { pasta, video?, post?, semCredito?, quando ("AAAA-MM-DD HH:MM") | null, auto, espera (min) }
// → { situacao: 'agendado' | 'postado' | 'preenchido' | 'nao-publicado', detalhe }
export const publicarCorte = entrada(async function publicarCorte(params, ctx) {
  const { pasta, video } = prepararPost(params);
  const args = {
    _: [pasta],
    video,
    auto: !!params.auto,
    espera: params.espera ?? 20,
    'sem-credito': !!params.semCredito,
    ...(params.quando ? { agendar: String(params.quando) } : { agora: true }),
  };
  const r = await publicar(args, ctx);
  const feito = r?.resultados?.[0];
  if (!feito) falhar('A publicação terminou sem resultado.');
  if (feito.status === 'erro') falhar(String(feito.erro || 'A publicação falhou.').replace(/^[^:]+: /, ''));
  const situacao = /^agendado/.test(feito.status) ? 'agendado' : /^postado/.test(feito.status) ? 'postado' : /^preenchido/.test(feito.status) ? 'preenchido' : 'nao-publicado';
  return { situacao, detalhe: feito.status };
});

// → { configurada, logado (null quando não deu para conferir), recado }
export const contaTikTok = entrada(async function contaTikTok() {
  const cfg = cfgPublicar();
  if (!cfg.perfil) return { configurada: false, logado: null, recado: 'Falta dizer, em Ajustes, a pasta do perfil do Chrome usado para publicar.' };
  if (!fs.existsSync(cfg.chrome)) return { configurada: false, logado: null, recado: `Chrome não encontrado em ${cfg.chrome}. Ajuste o caminho em Ajustes.` };
  const { browser, context } = await abrirNavegador();
  try {
    const logado = await logadoTikTok(context);
    return { configurada: true, logado, recado: logado ? 'Conta do TikTok conectada.' : 'O Chrome de publicação não está logado no TikTok.' };
  } finally {
    await browser.close().catch(() => {});
  }
});

// Abre a tela de login no Chrome do robô e espera a pessoa entrar. params: { timeout (s) }
export const entrarNoTikTok = entrada(async function entrarNoTikTok(params, ctx) {
  ctx.progresso(null, 'Esperando o login na janela do Chrome');
  await publicar({ _: [], login: true, timeout: params?.timeout ?? 600 }, ctx);
  return { configurada: true, logado: true, recado: 'Conta do TikTok conectada.' };
});

// Lê os números de todos os posts da conta. → { itens, posts } (ver engine/desempenho/itens.mjs)
export const lerDesempenho = entrada(async function lerDesempenho(_params, ctx) {
  ctx.progresso(null, 'Lendo os números no TikTok Studio');
  const r = await desempenho({ _: [] }, ctx);
  return { itens: normalizarItens(r.itens), posts: normalizarPosts(r.itens) };
});

// Lê a lista de posts da conta (a mesma leitura do desempenho). → { posts }
export const listarPosts = entrada(async function listarPosts(_params, ctx) {
  ctx.progresso(null, 'Lendo os posts no TikTok Studio');
  const r = await desempenho({ _: [] }, ctx);
  return { posts: normalizarPosts(r.itens) };
});
