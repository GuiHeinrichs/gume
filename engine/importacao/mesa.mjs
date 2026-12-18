// Lê o que a mesa de cortes antiga (este repositório, antes do app) deixou em disco e devolve tudo
// como dados simples: ajustes, criadores, cortes com o post de cada um e leituras de desempenho.
// Só lê: quem grava no banco é o app. Os cortes continuam nas pastas onde estão.
import fs from 'node:fs';
import path from 'node:path';
import { normalizarItens } from '../desempenho/itens.mjs';
import { entrada, falhar } from '../nucleo/contexto.mjs';
import { interpretarPost, parseCsvLinha } from '../publicar/post.mjs';

const lerJson = (arquivo) => {
  try {
    return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  } catch {
    return null;
  }
};

// "postado em 2026-12-02 18:30" · "agendado para 2026-11-27 18:00 (enviado em 2026-11-27 12:21)" · vazio
export function lerStatus(texto, agendar = '') {
  const hora = '(\\d{4}-\\d{2}-\\d{2} \\d{1,2}:\\d{2})';
  let m = String(texto).match(new RegExp(`^postado em ${hora}`, 'i'));
  if (m) return { status: 'postado', publicarEm: m[1], enviadoEm: m[1] };
  m = String(texto).match(new RegExp(`^agendado para ${hora}(?: \\(enviado em ${hora}\\))?`, 'i'));
  if (m) return { status: 'agendado', publicarEm: m[1], enviadoEm: m[2] || null };
  const planejado = String(agendar).match(new RegExp(hora));
  return { status: 'rascunho', publicarEm: planejado ? planejado[1] : null, enviadoEm: null };
}

// "Título do vídeo (https://...) [2 trechos entre ...]" → título e endereço
export function lerFonte(texto) {
  const url = (String(texto).match(/https?:\/\/[^\s)]+/) || [])[0] || null;
  const titulo = String(texto).split(/\s*\(https?:\/\//)[0].trim();
  return { titulo: url ? titulo : '', url, local: url ? null : titulo || null };
}

// Crédito que está na legenda: a linha "🎮 @criador" ou, na falta dela, a primeira menção.
export function lerCredito(legenda) {
  const linha = String(legenda).match(/🎮\s*(@[\w.]+)/);
  if (linha) return linha[1];
  return (String(legenda).match(/(^|\s)(@[\w.]+)/) || [])[2] || null;
}

function lerCsv(arquivo) {
  const porArquivo = new Map();
  if (!fs.existsSync(arquivo)) return porArquivo;
  const linhas = fs.readFileSync(arquivo, 'utf8').split(/\r?\n/).slice(1);
  for (const l of linhas) {
    const c = parseCsvLinha(l);
    if (c.length < 9) continue;
    // a última linha de cada arquivo vale (o log antigo repetia a linha a cada novo render)
    porArquivo.set(c[7].replace(/\\/g, '/').toLowerCase(), { fonte: c[2], inicio: c[3], fim: c[4], duracao: Number(c[5]) || null, layout: c[6] });
  }
  return porArquivo;
}

function lerCorte(pastaMesa, nomePasta, csv) {
  const pasta = path.join(pastaMesa, 'output', nomePasta);
  if (!fs.statSync(pasta).isDirectory()) return null;
  const temVideo = fs.existsSync(path.join(pasta, 'corte.mp4'));
  const postFile = path.join(pasta, 'post.md');
  const temPost = fs.existsSync(postFile);
  if (!temVideo && !temPost) return null;

  const m = nomePasta.match(/^(\d{4}-\d{2}-\d{2})_(.+)$/);
  const parametros = lerJson(path.join(pasta, 'corte.json'));
  const noLog = csv.get(`output/${nomePasta}/corte.mp4`.toLowerCase());
  const md = temPost ? fs.readFileSync(postFile, 'utf8') : '';
  const post = temPost ? interpretarPost(md, { pasta, raiz: pastaMesa }) : null;
  const campo = (nome) => (md.match(new RegExp(`^- ${nome}:[ \\t]*(.*)$`, 'mi')) || [])[1]?.trim() || '';
  const fonte = lerFonte(post?.fonte || noLog?.fonte || '');
  const fonteLocal = campo('Fonte local').split(/\s+\(/)[0] || fonte.local;

  return {
    pasta,
    nomePasta,
    data: m ? m[1] : fs.statSync(pasta).mtime.toISOString().slice(0, 10),
    nome: m ? m[2] : nomePasta,
    titulo: post?.titulo || (m ? m[2] : nomePasta),
    fonteTitulo: fonte.titulo,
    fonteUrl: fonte.url,
    fonteLocal: fonteLocal || null,
    duracao: parametros?.dur ?? noLog?.duracao ?? null,
    layout: parametros?.layout || noLog?.layout || null,
    legenda: parametros?.legenda || null,
    parametros,
    temVideo,
    temPrevia: fs.existsSync(path.join(pasta, 'previa.jpg')),
    credito: post ? lerCredito(post.legenda) : null,
    post: post && {
      legenda: post.legenda,
      hashtags: post.hashtags,
      ia: post.ia,
      direitos: post.direitos,
      ...lerStatus(post.status, post.agendar),
    },
  };
}

function lerLeituras(pastaMesa) {
  const pasta = path.join(pastaMesa, 'data', 'desempenho');
  if (!fs.existsSync(pasta)) return [];
  const leituras = [];
  for (const arquivo of fs.readdirSync(pasta).sort()) {
    const m = arquivo.match(/^(\d{4}-\d{2}-\d{2})_itens\.json$/);
    const itens = m && lerJson(path.join(pasta, arquivo));
    if (!Array.isArray(itens)) continue;
    leituras.push({
      coletadoEm: m[1],
      itens: normalizarItens(itens),
    });
  }
  return leituras;
}

// params: { pasta } — a pasta do repositório da mesa de cortes
export const lerMesa = entrada(async function lerMesa(params, ctx) {
  const pastaMesa = path.resolve(String(params?.pasta || ''));
  const saida = path.join(pastaMesa, 'output');
  if (!params?.pasta || !fs.existsSync(pastaMesa)) falhar('A pasta escolhida não existe.');
  if (!fs.existsSync(saida) && !fs.existsSync(path.join(pastaMesa, 'config.json')))
    falhar('Não achei a mesa de cortes nessa pasta: falta a pasta "output" e o "config.json".');

  const csv = lerCsv(path.join(pastaMesa, 'data', 'cortes.csv'));
  const cortes = [];
  if (fs.existsSync(saida)) {
    for (const nomePasta of fs.readdirSync(saida).sort()) {
      try {
        const corte = lerCorte(pastaMesa, nomePasta, csv);
        if (corte) cortes.push(corte);
      } catch (e) {
        ctx.aviso(`[aviso] não consegui ler ${nomePasta}: ${e.message}`);
      }
    }
  }

  return {
    pasta: pastaMesa,
    config: lerJson(path.join(pastaMesa, 'config.json')),
    criadores: lerJson(path.join(pastaMesa, 'data', 'criadores.json'))?.criadores || [],
    cortes,
    leituras: lerLeituras(pastaMesa),
  };
});
