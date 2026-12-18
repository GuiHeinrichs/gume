// Entradas da tela Momentos do app: analisar um vídeo longo (sinais → candidatos), ler os dados de um
// link e baixar o vídeo de um criador liberado. Os critérios são os mesmos do comando momentos.
import fs from 'node:fs';
import path from 'node:path';
import {
  entrada, falhar, run, findBin, probe, audioLevels, ensureDir, parseSubs, ytdlp, platformOf, fmtTime,
} from '../nucleo/index.mjs';
import { transcribe, whisperAvailable } from '../nucleo/whisper.mjs';
import { acharCandidatos, momentos } from '../momentos/index.mjs';

/** Reduz um sinal por segundo a no máximo `max` pontos, guardando o pico de cada faixa. */
export function reduzir(sinal, max = 600) {
  const n = sinal.length;
  if (n <= max) return Array.from(sinal, (v) => +Number(v).toFixed(3));
  const passo = n / max;
  const pontos = [];
  for (let i = 0; i < max; i++) {
    let pico = 0;
    for (let j = Math.floor(i * passo); j < Math.min(n, Math.floor((i + 1) * passo)); j++) if (sinal[j] > pico) pico = sinal[j];
    pontos.push(+pico.toFixed(3));
  }
  return pontos;
}

const NOMES = { repetidos: 'Mais repetidos', volume: 'Volume', chat: 'Chat', reacao: 'Reação na fala' };

// params: { caminho, pasta, transcrever, cacheWhisper?, heatmap?, capitulos?, deslocamento?, max? }
// → { duracao, sinais [{ id, nome, pontos }], combinado, candidatos, notas, falas (quantas linhas de fala) }
// Em `pasta` ficam a transcrição (falas.json), a folha de quadros de cada candidato e o resultado (analise.json).
export const analisarFonte = entrada(async function analisarFonte(params, ctx) {
  const arquivo = path.resolve(String(params?.caminho || ''));
  if (!params?.caminho || !fs.existsSync(arquivo)) falhar('O vídeo saiu do lugar.');
  if (!params.pasta) falhar('Falta a pasta da análise.');
  const pasta = ensureDir(path.resolve(String(params.pasta)));
  const cfg = ctx.config.momentos;
  const notas = [];

  const pr = await probe(arquivo);
  if (!pr.duration) falhar('Não consegui descobrir a duração do vídeo.');
  const duracao = pr.duration;

  // ----- volume -----
  let levels = null;
  if (pr.hasAudio) {
    ctx.progresso(0, 'Medindo o volume do áudio');
    levels = await audioLevels(arquivo, { aoTempo: (t) => ctx.progresso(Math.min(0.5, (t / duracao) * 0.5), 'Medindo o volume do áudio') });
  } else notas.push('O vídeo não tem áudio: sem sinal de volume nem transcrição.');

  // ----- fala: legenda ao lado do vídeo, transcrição já feita, ou Whisper agora -----
  const p = path.parse(arquivo);
  const guardada = path.join(pasta, 'transcricao.json3');
  const aoLado = ['.json3', '.srt', '.vtt'].map((e) => path.join(p.dir, p.name + e)).find((f) => fs.existsSync(f));
  let subs = { lines: [], words: [] };
  if (aoLado) subs = parseSubs(aoLado);
  else if (fs.existsSync(guardada)) subs = parseSubs(guardada);
  else if (params.transcrever && pr.hasAudio) {
    if (!whisperAvailable()) notas.push('A transcrição foi pedida, mas o Whisper não está configurado em Ajustes.');
    else {
      ctx.progresso(null, 'Transcrevendo a fala (em vídeo longo, demora)');
      const r = await transcribe(arquivo, guardada.replace(/\.json3$/, ''), { vad: duracao > 600 ? 'low' : 'off' });
      subs = parseSubs(r.json3);
      notas.push(`Transcrição feita agora (${r.lang}, ${Math.round(r.seconds)} s de trabalho).`);
    }
  }
  if (!subs.lines.length && pr.hasAudio && !notas.some((n) => n.includes('Whisper'))) {
    notas.push('Sem transcrição: os candidatos vêm só do volume. Marque "Transcrever a fala" para achar reações e alinhar os cortes às frases.');
  }

  // ----- "mais repetidos" e capítulos (quando a fonte veio de um link); deslocamento = onde o arquivo começa no vídeo original -----
  const desloc = Number(params.deslocamento) || 0;
  const heatmap = Array.isArray(params.heatmap) && params.heatmap.length
    ? params.heatmap.map((h) => ({ start_time: h.start_time - desloc, end_time: h.end_time - desloc, value: h.value })).filter((h) => h.end_time > 0 && h.start_time < duracao)
    : null;
  const chapters = Array.isArray(params.capitulos) && params.capitulos.length
    ? params.capitulos.map((c) => ({ ...c, start_time: c.start_time - desloc, end_time: c.end_time - desloc }))
    : null;

  ctx.progresso(0.9, 'Cruzando os sinais');
  const { signals, names, smooth, cands } = acharCandidatos({
    duration: duracao,
    heatmap,
    levels,
    chatTimes: null,
    subs,
    chapters,
    cfg,
    maxC: Number(params.max ?? cfg.max_candidates),
    pre: Number(cfg.pre),
    post: Number(cfg.post),
  });
  if (!names.length) notas.push('Nenhum sinal automático disponível: escolha os trechos assistindo ao vídeo.');

  // ----- folha de quadros de cada candidato, para avaliar sem assistir -----
  for (const antigo of fs.readdirSync(pasta).filter((n) => /^candidato-\d+\.jpg$/.test(n))) fs.rmSync(path.join(pasta, antigo), { force: true });
  const candidatos = [];
  for (const [i, c] of cands.entries()) {
    ctx.progresso(0.9 + (0.1 * i) / Math.max(1, cands.length), 'Tirando quadros dos candidatos');
    const nome = `candidato-${String(i + 1).padStart(2, '0')}.jpg`;
    const d = Math.max(1, c.end - c.start);
    const r = await run(findBin('ffmpeg'), [
      '-y', '-v', 'error', '-ss', String(c.start), '-t', String(d), '-i', arquivo,
      '-vf', `fps=6/${d},scale=480:-2,tile=3x2:padding=6:color=white`, '-frames:v', '1', '-q:v', '4', path.join(pasta, nome),
    ]);
    candidatos.push({
      n: i + 1,
      pico: c.pico,
      inicio: +c.start.toFixed(2),
      fim: +c.end.toFixed(2),
      score: c.score,
      sinais: c.sinais.map((s) => s.replace(/^[a-z]+/, (id) => NOMES[id] || id)),
      capitulo: c.capitulo,
      trecho: c.trecho,
      quadros: r.code === 0 && fs.existsSync(path.join(pasta, nome)) ? nome : null,
    });
  }

  fs.writeFileSync(path.join(pasta, 'falas.json'), JSON.stringify(subs.lines.map((l) => ({ start: +l.start.toFixed(2), end: +l.end.toFixed(2), text: l.text }))), 'utf8');
  const analise = {
    duracao,
    sinais: names.map((id) => ({ id, nome: NOMES[id] || id, pontos: reduzir(signals[id]) })),
    combinado: reduzir(smooth),
    candidatos,
    notas,
    falas: subs.lines.length,
  };
  fs.writeFileSync(path.join(pasta, 'analise.json'), JSON.stringify(analise), 'utf8');
  return analise;
});

// params: { url } → o que se sabe do vídeo sem baixar: de quem é o canal (para a trava de direitos), título e duração.
export const infoDoLink = entrada(async function infoDoLink(params) {
  const url = String(params?.url || '').trim();
  if (!/^https?:\/\//i.test(url)) falhar('Cole o endereço completo do vídeo (começando com https://).');
  const r = await ytdlp(['-j', '--skip-download', '--no-playlist', url]);
  const linha = r.stdout.split('\n').find((l) => l.startsWith('{'));
  let info = null;
  try {
    info = linha ? JSON.parse(linha) : null;
  } catch {
    info = null;
  }
  if (!info) {
    // o motivo vem no erro do yt-dlp: diga qual é, para a pessoa (ou o assistente) saber o que fazer
    const erro = r.stderr || '';
    if (/confirm your age|age-restricted|inappropriate for some users/i.test(erro)) {
      falhar('O YouTube pede login para este vídeo (restrição de idade). Para ler e baixar, configure o arquivo de cookies do YouTube em Ajustes, ou escolha outro vídeo.');
    }
    if (/members-only|join this channel/i.test(erro)) falhar('Este vídeo é só para membros do canal.');
    if (/private video/i.test(erro)) falhar('Este vídeo é privado.');
    if (/not available|unavailable|has been removed/i.test(erro)) falhar('Este vídeo não está disponível.');
    falhar('Não consegui ler esse link. Confira o endereço; se o YouTube ou o TikTok mudaram algo, atualize o yt-dlp.');
  }
  return {
    url: info.webpage_url || url,
    plataforma: platformOf(info),
    id: String(info.id),
    titulo: info.title || '',
    duracao: info.duration || 0,
    aoVivo: info.is_live === true,
    canal: {
      nome: info.channel || info.uploader || '',
      id: info.channel_id || info.uploader_id || '',
      endereco: info.channel_url || info.uploader_url || '',
      arroba: String(info.uploader_id || '').startsWith('@') ? info.uploader_id : '',
    },
    heatmap: info.heatmap || null,
    capitulos: info.chapters || null,
  };
});

// params: { url, pasta, nome, inicio?, fim?, maxRes? } → { arquivo, existia }
// Quem chama já conferiu que o canal é de um criador liberado: aqui só se baixa.
export const baixarFonte = entrada(async function baixarFonte(params, ctx) {
  const url = String(params?.url || '');
  if (!url || !params.pasta || !params.nome) falhar('Faltam o link, a pasta ou o nome do arquivo.');
  const pasta = ensureDir(path.resolve(String(params.pasta)));
  const arquivo = path.join(pasta, `${params.nome}.mp4`);
  if (fs.existsSync(arquivo)) return { arquivo, existia: true };

  const args = ['-f', 'bv*+ba/b', '-S', `res:${Number(params.maxRes ?? 1080)},fps`, '--merge-output-format', 'mp4', '--no-playlist', '--newline', '--progress'];
  const temTrecho = params.inicio != null && params.fim != null;
  if (temTrecho) args.push('--download-sections', `*${Number(params.inicio)}-${Number(params.fim)}`);
  args.push('-o', path.join(pasta, `${params.nome}.%(ext)s`), url);

  const etapa = temTrecho ? `Baixando ${fmtTime(Number(params.inicio))} a ${fmtTime(Number(params.fim))}` : 'Baixando o vídeo';
  ctx.progresso(null, etapa);
  // vídeo e áudio vêm em dois arquivos: cada um conta metade
  let parte = 0;
  let ultimo = 0;
  const lerAndamento = (texto) => {
    for (const m of texto.matchAll(/\[download\]\s+(\d+(?:\.\d+)?)%/g)) {
      const pct = Number(m[1]);
      if (pct + 5 < ultimo) parte = Math.min(1, parte + 1);
      ultimo = pct;
      ctx.progresso(Math.min(0.99, (parte + pct / 100) / 2), etapa);
    }
  };
  const r = await ytdlp(args, { aoOut: lerAndamento, aoErr: lerAndamento });
  if (!fs.existsSync(arquivo)) {
    falhar('Não consegui baixar o vídeo:\n' + (r.stderr || '').split('\n').filter(Boolean).slice(-4).join('\n'));
  }
  return { arquivo, existia: false };
});

// params: { url, chat?, audio?, max? } → candidatos a corte num vídeo do YouTube SEM baixar o vídeo: lê a legenda
// automática, o replay do chat e os "mais repetidos" (com audio, baixa só o áudio para medir o volume).
// É o mesmo cálculo do comando momentos. Os tempos são do vídeo original.
export const analisarLink = entrada(async function analisarLink(params, ctx) {
  const url = String(params?.url || '').trim();
  if (!/^https?:\/\//i.test(url)) falhar('Cole o endereço completo do vídeo.');
  ctx.progresso(null, params.audio ? 'Lendo a legenda, o chat e o áudio do vídeo' : 'Lendo a legenda e o chat do vídeo');
  const r = await momentos({ _: [url], chat: params.chat !== false, audio: !!params.audio, max: Number(params.max) || 10 }, { ...ctx, log: () => {} });
  return {
    titulo: r.titulo,
    duracao: r.duracao,
    sinais: r.sinais,
    notas: r.notas,
    candidatos: r.candidatos.map((c) => ({ inicio: +c.start.toFixed(1), fim: +c.end.toFixed(1), forca: c.score, sinais: c.sinais, capitulo: c.capitulo, fala: c.trecho })),
  };
});
