// Entradas do Radar e da dublagem no app: buscar virais, tirar o raio-X de um viral, conferir perfis do
// TikTok antes de monitorar e dublar um corte já renderizado. Passam pelas mesmas funções dos comandos.
import fs from 'node:fs';
import path from 'node:path';
import { entrada, falhar, ensureDir, ytFlat } from '../nucleo/index.mjs';
import { radar } from '../radar/index.mjs';
import { analisar } from '../radar/analisar.mjs';
import { perfis } from '../radar/perfis.mjs';
import { dublar } from '../dublagem/index.mjs';

/** O que o app guarda de cada vídeo do radar. */
export function videoDoRadar(r) {
  return {
    plataforma: r.platform === 'tiktok' ? 'tiktok' : 'youtube',
    id: String(r.id),
    url: r.url,
    titulo: String(r.title || '').replace(/\s+/g, ' ').trim(),
    canal: String(r.channel || ''),
    views: r.views ?? 0,
    curtidas: r.likes ?? null,
    comentarios: r.comments ?? null,
    duracao: r.duration ?? null,
    publicadoEm: r.timestamp ? new Date(r.timestamp * 1000).toISOString() : null,
    vph: Math.round(r.vph ?? 0),
    outlier: r.outlier == null ? null : +Number(r.outlier).toFixed(1),
    eng: +Number(r.eng ?? 0).toFixed(4),
    score: r.score ?? 0,
    vertical: !!r.vertical,
    som: r.track && !/original sound|som original/i.test(r.track) ? r.track : null,
  };
}

// params: { dias?, vertical?, so?: 'youtube' | 'tiktok' } → { dias, videos, hashtags [{ tag, n }], sons [{ som, n }] }
export const buscarVirais = entrada(async function buscarVirais(params, ctx) {
  ctx.progresso(null, 'Buscando vídeos no YouTube e no TikTok');
  const args = { _: [] };
  if (params?.dias) args.days = Number(params.dias);
  if (params?.vertical) args.vertical = true;
  if (params?.so === 'youtube') args.youtube = true;
  if (params?.so === 'tiktok') args.tiktok = true;
  const r = await radar(args, ctx);
  return {
    dias: r.dias,
    videos: r.videos.map(videoDoRadar),
    hashtags: (r.hashtags || []).map(([tag, n]) => ({ tag, n })),
    sons: (r.sons || []).map(([som, n]) => ({ som, n })),
  };
});

const lerTexto = (arquivo, max) => (arquivo && fs.existsSync(arquivo) ? fs.readFileSync(arquivo, 'utf8').slice(0, max) : '');

// params: { url } → { chave, pasta, meta, gancho, visaoGeral (nomes de arquivo na pasta, ou null), transcricao, comentarios }
export const raioXDoViral = entrada(async function raioXDoViral(params, ctx) {
  if (!params?.url) falhar('Falta o endereço do vídeo.');
  ctx.progresso(null, 'Baixando o vídeo e lendo comentários e legenda');
  const r = await analisar({ _: [String(params.url)] }, ctx);
  return {
    chave: path.basename(r.pasta),
    pasta: r.pasta,
    meta: r.meta,
    gancho: r.gancho && fs.existsSync(r.gancho) ? path.basename(r.gancho) : null,
    visaoGeral: r.visaoGeral && fs.existsSync(r.visaoGeral) ? path.basename(r.visaoGeral) : null,
    transcricao: lerTexto(r.transcricao, 8000),
    comentarios: lerTexto(r.comentarios, 5000),
  };
});

// params: { perfis: ['@fulano', ...] } → { perfis: [...] } (ver engine/radar/perfis.mjs)
export const conferirPerfis = entrada(async function conferirPerfis(params, ctx) {
  const lista = (params?.perfis || []).map(String).filter(Boolean);
  if (!lista.length) falhar('Informe pelo menos um perfil.');
  ctx.progresso(null, 'Conferindo os perfis no TikTok');
  return perfis({ _: lista, n: 20, json: true }, { ...ctx, log: () => {} });
});

// params: { video, roteiro (texto .srt em pt-BR, tempos do corte), voz? } → { arquivo, falas: [{ n, texto, inicio, fim, nota? }] }
// O vídeo dublado fica em <pasta do vídeo>/dublado/<nome>.mp4.
export const dublarCorte = entrada(async function dublarCorte(params, ctx) {
  const video = path.resolve(String(params?.video || ''));
  if (!params?.video || !fs.existsSync(video)) falhar('O vídeo do corte não está na pasta. Renderize de novo.');
  if (!String(params.roteiro || '').trim()) falhar('Para dublar, o corte precisa de legenda em português (é o roteiro da voz).');
  const pastaDublado = ensureDir(path.join(path.dirname(video), 'dublado'));
  const roteiro = path.join(pastaDublado, 'roteiro.srt');
  fs.writeFileSync(roteiro, String(params.roteiro), 'utf8');
  const args = { _: [video], roteiro };
  if (params.voz) args.voz = String(params.voz);
  const r = await dublar(args, ctx);
  if (r?.faltaRoteiro) falhar('O roteiro da dublagem ficou vazio.');
  return {
    arquivo: r.arquivo,
    falas: (r.relatorio?.falas || []).map((f) => ({ n: f.n, texto: f.texto, inicio: f.inicio, fim: f.fim, rate: f.rate ?? 0, nota: f.nota ?? null })),
  };
});

// params: { canal (endereço, @do YouTube ou perfil do TikTok), tipo: 'lives' | 'videos' | 'shorts', max? }
// → { canal, videos: [{ id, url, titulo, duracao, views, publicadoEm, aoVivo }] } (sem baixar nada)
export const videosDoCanal = entrada(async function videosDoCanal(params, ctx) {
  const bruto = String(params?.canal || '').trim();
  if (!bruto) falhar('Informe o canal.');
  const tipo = ['lives', 'videos', 'shorts'].includes(params?.tipo) ? params.tipo : 'videos';
  const tiktok = /tiktok\.com/i.test(bruto);
  let base = /^https?:\/\//i.test(bruto) ? bruto.replace(/\/+$/, '') : `https://www.youtube.com/${bruto.startsWith('@') ? bruto : `@${bruto}`}`;
  if (!tiktok) base = base.replace(/\/(videos|streams|shorts|featured)$/i, '') + (tipo === 'lives' ? '/streams' : tipo === 'shorts' ? '/shorts' : '/videos');
  ctx.progresso(null, 'Listando os vídeos do canal');
  const lista = await ytFlat(base, Math.min(50, Math.max(1, Number(params?.max) || 15)));
  return {
    canal: base,
    videos: lista.map((e) => ({
      id: String(e.id),
      url: e.url && /^https?:/.test(e.url) ? e.url : tiktok ? e.webpage_url || e.url : `https://www.youtube.com/watch?v=${e.id}`,
      titulo: String(e.title || e.description || '').replace(/\s+/g, ' ').trim(),
      duracao: e.duration ?? null,
      views: e.view_count ?? null,
      publicadoEm: e.timestamp ? new Date(e.timestamp * 1000).toISOString() : e.upload_date || null,
      aoVivo: e.live_status === 'is_live',
    })),
  };
});
