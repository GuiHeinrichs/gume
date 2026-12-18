// Cortador 9:16 para TikTok: recorta o trecho, monta o layout vertical, queima gancho + legendas
// palavra-a-palavra, normaliza o áudio (-14 LUFS) e gera prévia + post.md.
//
// args (mesmos nomes das opções da linha de comando):
//   _[0] url|arquivo · start, end  ou  trechos "a-b,c-d" (cortes com pulo)
//   layout auto|blur|crop|fit|split · zoom · x · cam "x,y,w,h" · game-x
//   hook · hook-secs · hook-pos jogo (no split: gancho todo abaixo da webcam, em vez de sobre a emenda)
//   whisper · subs auto|none|arquivo.srt · subs-corte arquivo.srt
//   lang · name · gpu · punch · emojis · sem-humor · max-res
// Só o app usa:
//   pasta           pasta de saída (em vez de <saida>/<data>_<nome>)
//   rascunho        prévia de verdade: mesma montagem, saída em 540×960 com encode rápido; não escreve post.md nem log
//   sem-registro    não escreve post.md nem cortes.csv (o app guarda isso no banco)
//   cache-whisper   pasta onde a transcrição de cada trecho fica guardada, para a prévia não transcrever de novo
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  entrada, contexto, falhar, isUrl, ytInfo, ytdlp, run, findBin, probe, ensureDir, downloadSubs, parseSubs,
  parseTime, fmtTime, slugify, today, platformOf,
} from '../nucleo/index.mjs';
import { transcribe } from '../nucleo/whisper.mjs';
import { writeClipSrt, shiftWords, chunkWords, buildAss, linhasDoTexto } from './legendas.mjs';
import { parseCsvLinha } from '../publicar/post.mjs';

export const cortar = entrada(async function cortar(args, ctx) {
  const cfg = ctx.config.corte;
  const { raiz: ROOT, dados: DATA, saida: OUTPUT } = ctx;
  const src = args._[0];
  // Trechos (tempos do vídeo original). Vários trechos = cortes com pulo, para tirar tempo morto.
  const segsAbs = (args.trechos && args.trechos !== true
    ? String(args.trechos).split(',').map((s) => s.split('-').map((x) => parseTime(x.trim())))
    : [[parseTime(args.start), parseTime(args.end)]]
  ).sort((x, y) => x[0] - y[0]);
  const badSeg = segsAbs.some(([a, b], i) => Number.isNaN(a) || Number.isNaN(b) || b <= a || (i && a < segsAbs[i - 1][1]));
  if (!src || badSeg) {
    falhar('Uso: node scripts/cortar.mjs <url|arquivo> --start mm:ss --end mm:ss  (ou --trechos "a-b,c-d")  [--hook "texto"] [--layout ...]');
  }
  const start = segsAbs[0][0];
  const end = segsAbs[segsAbs.length - 1][1];
  const span = end - start; // trecho do original que precisa ser lido
  const segs = segsAbs.map(([a, b]) => [a - start, b - start]); // relativos ao início
  const dur = segs.reduce((s, [a, b]) => s + b - a, 0); // duração final do corte
  const W = 1080;
  const H = 1920;
  const rel = (p) => path.relative(ctx.base, p);
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);

  // ---------- 1. fonte ----------
  let info = null;
  let input;
  let seek = 0; // onde começar a ler o arquivo de entrada
  let words = [];
  const hook = args.hook && args.hook !== true ? String(args.hook) : '';
  const name = slugify(args.name && args.name !== true ? args.name : hook || path.parse(String(src)).name);
  const rascunho = !!args.rascunho;
  const semRegistro = rascunho || !!args['sem-registro'];
  const outDir = ensureDir(args.pasta && args.pasta !== true ? path.resolve(String(args.pasta)) : path.join(OUTPUT, `${today()}_${name}`));

  if (isUrl(src)) {
    [info] = await ytInfo([src]);
    if (!info) falhar('Não consegui ler os dados da fonte.');
    for (const f of fs.readdirSync(outDir)) if (f.startsWith('fonte.')) fs.rmSync(path.join(outDir, f));
    // Resolução da fonte: no split a webcam é recortada e ampliada, então vale pegar até 4K.
    const maxRes = Number(args['max-res'] ?? (args.layout === 'split' ? 2160 : cfg.max_res || 1440));
    const dl = ['-f', 'bv*+ba/b', '-S', `res:${maxRes},fps`, '--merge-output-format', 'mp4', '-o', path.join(outDir, 'fonte.%(ext)s')];
    if ((info.duration || 0) > 600) {
      // vídeo longo: baixa só o trecho, com folga e SEM recomprimir (o corte exato é feito no render)
      const padStart = Math.max(0, start - 2);
      dl.push('--download-sections', `*${padStart}-${end + 2}`);
      seek = start - padStart;
    } else seek = start;
    ctx.aviso('Baixando trecho...');
    ctx.progresso(null, 'Baixando o trecho');
    const r = await ytdlp([...dl, src]);
    const f = fs.readdirSync(outDir).find((n) => n.startsWith('fonte.') && !n.endsWith('.part'));
    if (!f) {
      falhar('Falha ao baixar:\n' + r.stderr.split('\n').slice(-5).join('\n'));
    }
    input = path.join(outDir, f);
  } else {
    input = path.resolve(src);
    if (!fs.existsSync(input)) {
      falhar(`Arquivo não encontrado: ${input}`);
    }
    seek = start;
  }

  // ---------- legendas: de onde vêm as palavras ----------
  // --subs-corte arq.srt  → tempos do corte (começa em 0), ex.: tradução do legenda-corte.srt
  // --subs arq.srt        → tempos do vídeo original
  // --whisper             → transcreve só o trecho do corte na GPU
  // (padrão)              → legenda da plataforma, transcrição salva em data/transcricoes, ou .json3/.srt ao lado do arquivo
  let subsSource = 'nenhuma';
  const subsArg = args.subs && args.subs !== true ? String(args.subs) : 'auto';
  if (args['subs-corte'] && args['subs-corte'] !== true) {
    words = parseSubs(path.resolve(String(args['subs-corte']))).words;
    subsSource = path.basename(String(args['subs-corte']));
  } else if (subsArg === 'none') {
    words = [];
  } else if (subsArg !== 'auto') {
    words = shiftWords(parseSubs(path.resolve(subsArg)).words, start);
    subsSource = path.basename(subsArg);
  } else if (args.whisper) {
    const cache = args['cache-whisper'] && args['cache-whisper'] !== true ? String(args['cache-whisper']) : null;
    const r = await transcreverTrecho({ input, seek, span, outDir, cache });
    words = r.words; // relativo ao início do trecho
    subsSource = r.lang ? `whisper (${r.lang})` : 'whisper';
  } else {
    let sf = null;
    if (isUrl(src)) {
      sf = await downloadSubs(src, info, ensureDir(path.join(DATA, 'momentos', `subs_${info.id}`)), args.lang);
      const saved = path.join(DATA, 'transcricoes', `${platformOf(info)}_${info.id}.json3`);
      if (!sf && fs.existsSync(saved)) sf = saved;
    } else {
      const p = path.parse(input);
      sf = ['.json3', '.srt', '.vtt'].map((e) => path.join(p.dir, p.name + e)).find((f) => fs.existsSync(f)) || null;
    }
    if (sf) {
      words = shiftWords(parseSubs(sf).words, start);
      subsSource = path.basename(sf);
    }
  }

  // Leva as palavras para a linha do tempo do corte (descontando os pulos). --subs-corte já vem nela.
  if (!args['subs-corte'] || args['subs-corte'] === true) {
    const mapped = [];
    for (const w of words) {
      let cum = 0;
      for (const [a, b] of segs) {
        if (w.t >= a && w.t < b) {
          mapped.push({ ...w, t: cum + w.t - a, e: w.e != null ? cum + Math.min(w.e, b) - a : undefined });
          break;
        }
        cum += b - a;
      }
    }
    words = mapped;
  }

  const pr = await probe(input);
  if (!pr.width) {
    falhar('Não consegui ler o vídeo de entrada.');
  }

  // ---------- 2. layout ----------
  let layout = args.layout && args.layout !== true ? args.layout : cfg.layout;
  if (layout === 'auto') layout = pr.height > pr.width ? 'crop' : 'blur';
  const zoom = Number(args.zoom ?? cfg.zoom);
  let filter;
  let fgTop = 0;
  let fgBottom = H;

  if (layout === 'blur') {
    const fw = even(W * zoom);
    const fh = even((fw * pr.height) / pr.width);
    const cw = Math.min(fw, W);
    const chh = Math.min(fh, H);
    fgTop = Math.round((H - chh) / 2);
    fgBottom = fgTop + chh;
    filter =
      `[0:v]split=2[a][b];` +
      `[a]scale=${W / 4}:${H / 4}:force_original_aspect_ratio=increase,crop=${W / 4}:${H / 4},gblur=sigma=10,eq=brightness=-0.12,scale=${W}:${H}[bg];` +
      `[b]scale=${fw}:${fh}:flags=lanczos,crop=${cw}:${chh}[fg];` +
      `[bg][fg]overlay=(W-w)/2:(H-h)/2[v0]`;
  } else if (layout === 'crop') {
    const x = Math.min(1, Math.max(0, Number(args.x ?? 0.5)));
    const sw = pr.width / pr.height > W / H ? even((pr.width * H) / pr.height) : W;
    const sh = pr.width / pr.height > W / H ? H : even((pr.height * W) / pr.width);
    filter = `[0:v]scale=${sw}:${sh}:flags=lanczos,crop=${W}:${H}:${Math.round((sw - W) * x)}:${Math.round((sh - H) / 2)}[v0]`;
    fgTop = 0;
    fgBottom = H;
  } else if (layout === 'fit') {
    const fh = Math.min(H, even((W * pr.height) / pr.width));
    fgTop = Math.round((H - fh) / 2);
    fgBottom = fgTop + fh;
    filter = `[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black[v0]`;
  } else if (layout === 'split') {
    if (!args.cam || args.cam === true) {
      falhar('Layout split precisa de --cam x,y,largura,altura (posição da webcam no vídeo original, em pixels).');
    }
    // --cam vem em coordenadas de 1920x1080 (as do quadro.mjs); converte para a resolução real da fonte.
    const k = pr.width / (pr.width >= pr.height ? 1920 : 1080);
    const [cx, cy, cw, ch] = String(args.cam).split(',').map((v) => even(Number(v) * k));
    const camH = Math.min(even((W * ch) / cw), even(H * 0.42));
    const gameH = H - camH;
    const gx = Math.min(1, Math.max(0, Number(args['game-x'] ?? 0.5)));
    const gsw = Math.max(W, even((pr.width * gameH) / pr.height));
    const gsh = Math.max(gameH, even((pr.height * gsw) / pr.width));
    const camUp = W / cw; // quanto a webcam é ampliada; acima de 1.3x, um leve sharpen
    filter =
      `[0:v]split=2[c][g];` +
      `[c]crop=${cw}:${ch}:${cx}:${cy},scale=${W}:${camH}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${camH}${camUp > 1.3 ? ',unsharp=5:5:0.6:5:5:0' : ''}[cam];` +
      `[g]scale=${gsw}:${gsh}:flags=lanczos,crop=${W}:${gameH}:${Math.round((gsw - W) * gx)}:${Math.round((gsh - gameH) / 2)}[game];` +
      `[cam][game]vstack[v0]`;
    fgTop = camH; // legenda vai na área do jogo
    fgBottom = H;
  } else {
    falhar(`Layout desconhecido: ${layout}`);
  }

  // ---------- 3. legendas (ASS) ----------
  const hookSecs = Number(args['hook-secs'] ?? 0) || dur;
  const fullScreen = fgBottom - fgTop >= H * 0.7;
  // Gancho: acima do vídeo (blur/fit) ou no topo, fora da área de UI do TikTok.
  // No split, o gancho fica sobre a emenda webcam/jogo para não cobrir o rosto.
  const hookBottomY = layout === 'split' ? fgTop + 80 : fullScreen ? 420 : Math.max(260, fgTop - 40);
  // --hook-pos jogo: no split, o gancho inteiro fica abaixo da webcam, sobre o jogo (nenhum texto em cima da câmera).
  const hookTopY = layout === 'split' && args['hook-pos'] === 'jogo' ? fgTop + 36 : null;
  // Legenda: abaixo do vídeo (blur/fit) ou no terço inferior, acima da descrição do TikTok.
  const capTopY = layout === 'split' ? Math.round(fgTop + (H - fgTop) * 0.55) : fullScreen ? 1240 : Math.min(1380, fgBottom + 50);
  // limpa marcações da legenda automática: ">>" (troca de falante), "[ __ ]" (palavrão censurado), "[Music]" etc.
  // palavrão escrito pode reduzir alcance: censura na legenda (o áudio fica como está)
  const censura = Object.entries(cfg.censura || {});
  const censor = (w) => {
    for (const [bad, good] of censura) {
      const re = new RegExp(`^(\\W*)${bad}(\\W*)$`, 'i');
      const m = w.match(re);
      if (m) return m[1] + (w[m[1].length] === w[m[1].length].toUpperCase() ? good[0].toUpperCase() + good.slice(1) : good) + m[2];
    }
    return w;
  };
  const cleanWords = words
    .map((w) => ({ ...w, w: censor(w.w.replace(/>>/g, '').replace(/\[[^\]]*\]/g, '').trim()) }))
    .filter((w) => w.t >= 0 && w.t < dur && w.w && !/^[\[\]_\-–\s]+$/.test(w.w));
  const chunks = chunkWords(cleanWords);
  // Legenda do corte em frases, com tempos do corte: base para revisar/traduzir e voltar com --subs-corte.
  const srtDoCorte = path.join(outDir, 'legenda-corte.srt');
  if (cleanWords.length) writeClipSrt(cleanWords, srtDoCorte);
  else if (args.pasta) fs.rmSync(srtDoCorte, { force: true }); // não deixa na pasta a legenda de um render anterior

  // ---------- 3b. humor: palavras de ênfase, zoom seco nas reações, emoji ----------
  const fun = cfg.humor || {};
  const normW = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9*]/g, '');
  const enfase = new Set((fun.enfase || []).map(normW));
  const isEmph = (w) => enfase.has(normW(w)) || /!$/.test(w) || (w.length >= 3 && /[A-ZÀ-Ú]/.test(w) && w === w.toUpperCase());
  for (const c of chunks) c.emph = c.words.filter(isEmph).length;

  let punches = [];
  if (args.punch && args.punch !== true) {
    punches = args.punch === 'none' ? [] : String(args.punch).split(',').map(Number).filter((n) => !Number.isNaN(n));
  } else if (fun.punch !== false && !args['sem-humor']) {
    // reações mais fortes primeiro, com espaço mínimo entre zooms
    const maxP = Math.max(1, Math.round(dur / (fun.punch_cada || 12)));
    const cand = chunks.filter((c) => c.emph && c.start > 1).sort((a, b) => b.emph - a.emph || a.start - b.start);
    for (const c of cand) {
      if (punches.length >= maxP) break;
      if (punches.some((p) => Math.abs(p - c.start) < (fun.punch_gap || 6))) continue;
      punches.push(c.start);
    }
    punches.sort((a, b) => a - b);
  }
  const punchSecs = fun.punch_secs || 1.3;
  const emojis = [];
  // --emojis "🤑,none,👀": um emoji por zoom, na ordem (none = zoom sem emoji)
  const manualEmojis = args.emojis && args.emojis !== true ? String(args.emojis).split(',').map((s) => s.trim()) : null;
  if (manualEmojis) {
    punches.forEach((p, i) => {
      if (manualEmojis[i] && manualEmojis[i] !== 'none') emojis.push({ char: manualEmojis[i], t: p, side: i % 2 ? 1 : -1 });
    });
  } else if (fun.emoji !== false && !args['sem-humor']) {
    punches.forEach((p, i) => {
      const near = chunks.filter((c) => c.start >= p - 0.2 && c.start < p + punchSecs).map((c) => normW(c.text)).join(' ');
      const chosen = Object.entries(fun.emoji_map || {}).find(([, ws]) => ws.some((w) => near.includes(normW(w))))?.[0] || fun.emoji_padrao || '😂';
      emojis.push({ char: chosen, t: p, side: i % 2 ? 1 : -1 });
    });
  }

  const ass = buildAss({ W, H, isEmph, hook, hookSecs, hookBottomY, hookTopY, capTopY, chunks, font: cfg.font, hookSize: cfg.hook_size, capSize: cfg.caption_size });
  fs.writeFileSync(path.join(outDir, 'legendas.ass'), ass, 'utf8');

  // Mapa do quadro: as faixas verticais (px, de cima para baixo) do que este render desenha. O app usa
  // para conferir regras de tela ("nenhum texto em cima da câmera"). A altura do gancho e a da legenda
  // são estimadas pelo número de linhas; a câmera e as âncoras são exatas.
  const faixa = (topo, base) => ({ topo: Math.max(0, Math.round(topo)), base: Math.min(H, Math.round(base)) });
  const hookH = linhasDoTexto(hook.toUpperCase(), W - 160, cfg.hook_size) * cfg.hook_size * 1.2 + 14;
  const emojiSize = fun.emoji_tamanho || 190;
  const emojiY = Math.max(200, capTopY - emojiSize - 40);
  const mapa = {
    camera: layout === 'split' ? faixa(0, fgTop) : null,
    gancho: hook ? (hookTopY != null ? faixa(hookTopY, hookTopY + hookH) : faixa(hookBottomY - hookH, hookBottomY)) : null,
    legenda: chunks.length ? faixa(capTopY, capTopY + 2 * cfg.caption_size * 1.2 + 16) : null,
    emoji: emojis.length ? faixa(emojiY, emojiY + emojiSize) : null,
  };

  // ---------- 4. render ----------
  // Recorta cada trecho e emenda ([vin]/[ain]); o layout trabalha sobre o vídeo já emendado.
  const A = pr.hasAudio;
  const pre =
    segs.map(([a, b], i) => `[0:v]trim=start=${a}:end=${b},setpts=PTS-STARTPTS[s${i}v];` + (A ? `[0:a]atrim=start=${a}:end=${b},asetpts=PTS-STARTPTS[s${i}a];` : '')).join('') +
    segs.map((_, i) => `[s${i}v]` + (A ? `[s${i}a]` : '')).join('') +
    `concat=n=${segs.length}:v=1:a=${A ? 1 : 0}[vin]${A ? '[ain]' : ''};`;
  const inputArgs = [...(seek ? ['-ss', String(seek)] : []), '-t', String(span), '-i', input];

  // Áudio: corta graves inúteis e normaliza em DUAS passadas (mede, depois aplica linear) para -14 LUFS, padrão do TikTok.
  let audioChain = '';
  if (A) {
    let norm = 'anull';
    if (cfg.loudnorm && rascunho) {
      norm = 'highpass=f=50,loudnorm=I=-14:TP=-1.5:LRA=11'; // uma passada só: a prévia é para conferir, não para postar
    } else if (cfg.loudnorm) {
      ctx.progresso(null, 'Medindo o áudio');
      const target = 'I=-14:TP=-1.5:LRA=11';
      const g =
        segs.map(([a, b], i) => `[0:a]atrim=start=${a}:end=${b},asetpts=PTS-STARTPTS[m${i}];`).join('') +
        segs.map((_, i) => `[m${i}]`).join('') +
        `concat=n=${segs.length}:v=0:a=1,highpass=f=50,loudnorm=${target}:print_format=json[mo]`;
      const mr = await run(findBin('ffmpeg'), ['-hide_banner', '-nostats', ...inputArgs, '-filter_complex', g, '-map', '[mo]', '-f', 'null', '-']);
      const mj = mr.stderr.match(/\{[^{}]*"input_i"[^{}]*\}/);
      const m = mj ? JSON.parse(mj[0]) : null;
      norm = m && Number.isFinite(Number(m.input_i))
        ? `highpass=f=50,loudnorm=${target}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`
        : `highpass=f=50,loudnorm=${target}`;
    }
    audioChain = `;[ain]${norm},aresample=48000[aout]`;
  }

  // Vídeo: layout -> zoom seco nas reações -> emoji -> legendas
  let vlabel = '[v0]';
  let extra = '';
  if (punches.length) {
    const Z = fun.punch_zoom || 1.22;
    const zw = even(W * Z);
    const zh = even(H * Z);
    const ay = layout === 'split' ? 0 : 0.5; // no split o zoom puxa para a webcam (topo)
    const en = punches.map((p) => `between(t,${p.toFixed(2)},${(p + punchSecs).toFixed(2)})`).join('+');
    extra += `;${vlabel}split=2[za][zb];[zb]scale=${zw}:${zh}:flags=lanczos,crop=${W}:${H}:${Math.round((zw - W) / 2)}:${Math.round((zh - H) * ay)}[zc];[za][zc]overlay=0:0:enable='${en}'[vz]`;
    vlabel = '[vz]';
  }
  const emojiInputs = [];
  for (const [i, e] of emojis.entries()) {
    const png = await ensureEmoji(e.char, ROOT, ctx.aviso);
    if (!png) continue;
    emojiInputs.push('-i', png);
    const idx = emojiInputs.length / 2; // inputs: 0 = vídeo, 1.. = emojis
    const size = fun.emoji_tamanho || 190;
    const ex = Math.round(W / 2 - size / 2 + e.side * 230);
    const ey = Math.max(200, capTopY - size - 40);
    extra += `;[${idx}:v]scale=${size}:${size}[em${i}];${vlabel}[em${i}]overlay=${ex}:${ey}:enable='between(t,${e.t.toFixed(2)},${(e.t + punchSecs).toFixed(2)})'[ve${i}]`;
    vlabel = `[ve${i}]`;
  }
  filter = pre + filter.replace(/\[0:v\]/g, '[vin]') + extra;

  const outFile = path.join(outDir, 'corte.mp4');
  // Encode com folga de qualidade: o TikTok recomprime, então quanto melhor o arquivo enviado, melhor o resultado.
  const vcodec = rascunho
    ? args.gpu
      ? ['-c:v', 'h264_nvenc', '-preset', 'p1', '-rc', 'vbr', '-cq', '27', '-b:v', '2M', '-maxrate', '4M', '-bufsize', '8M']
      : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26']
    : args.gpu
    ? ['-c:v', 'h264_nvenc', '-preset', 'p7', '-tune', 'hq', '-rc', 'vbr', '-cq', '19', '-b:v', '12M', '-maxrate', '18M', '-bufsize', '36M',
       '-spatial-aq', '1', '-temporal-aq', '1', '-rc-lookahead', '32', '-profile:v', 'high']
    : ['-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-profile:v', 'high'];
  const ff = [
    '-y', '-v', 'error', '-stats',
    ...inputArgs,
    ...emojiInputs,
    '-filter_complex', `${filter};${vlabel}subtitles=legendas.ass${rascunho ? `,scale=${W / 2}:${H / 2}` : ''},format=yuv420p[v]${audioChain}`,
    '-map', '[v]', ...(A ? ['-map', '[aout]'] : []),
    ...vcodec,
    '-g', '120', '-fpsmax', '60',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'aac', '-b:a', rascunho ? '128k' : '256k', '-ar', '48000',
    '-movflags', '+faststart',
    outFile,
  ];
  ctx.aviso(`Renderizando ${Math.round(dur)}s em ${layout}...`);
  const etapa = rascunho ? 'Renderizando a prévia' : 'Renderizando';
  ctx.progresso(0, etapa);
  // o ffmpeg conta o andamento em "time=hh:mm:ss.cc" no stderr (-stats)
  const aoErr = (texto) => {
    const m = [...texto.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)].pop();
    if (m) ctx.progresso(Math.min(1, (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) / Math.max(dur, 0.1)), etapa);
  };
  const r = await run(findBin('ffmpeg'), ff, { cwd: outDir, aoErr }); // cwd = pasta do corte (evita escapar caminho no filtro de legenda)
  if (r.code !== 0 || !fs.existsSync(outFile)) {
    falhar('ffmpeg falhou:\n' + r.stderr.split('\n').slice(-12).join('\n'));
  }

  // Prévia: 4 quadros lado a lado para conferir enquadramento e legenda
  const preview = path.join(outDir, 'previa.jpg');
  await run(findBin('ffmpeg'), ['-y', '-v', 'error', '-i', outFile, '-vf', `fps=4/${Math.max(dur, 1)},scale=360:-2,tile=4x1:padding=8:color=white`, '-frames:v', '1', preview]);
  for (const f of fs.readdirSync(outDir)) if (f.startsWith('fonte.') && isUrl(src)) fs.rmSync(path.join(outDir, f));

  // ---------- 5. post.md + log ----------
  const trechosTxt = segsAbs.map(([a, b]) => `${fmtTime(a)}–${fmtTime(b)}`).join(', ');
  const fonteTxt = info
    ? `${info.title} — ${info.channel || info.uploader} (${info.webpage_url || src}) [${trechosTxt}]`
    : `${path.basename(input)} [${trechosTxt}]`;
  const postFile = path.join(outDir, 'post.md');
  if (!semRegistro && !fs.existsSync(postFile)) {
    fs.writeFileSync(
      postFile,
      `# ${hook || name}\n\n` +
        `- Arquivo: ${rel(outFile)}\n- Fonte: ${fonteTxt}\n- Duração: ${Math.round(dur)}s · layout ${layout}${words.length ? ' · com legenda' : ' · sem legenda'}\n\n` +
        `## Legenda do post (TikTok)\n\n_(a preencher)_\n\n## Hashtags\n\n_(a preencher)_\n\n` +
        `## Publicação\n\n- Agendar: \n- Conteúdo gerado por IA: não\n\n` +
        `## Checklist antes de postar\n\n` +
        `- [ ] Tenho direito de usar essa fonte (com crédito ao criador)\n` +
        `- [ ] Gancho prende nos 2 primeiros segundos\n- [ ] Legendas conferidas (nomes, palavrões, erros do auto-legenda)\n` +
        `- [ ] Nada importante escondido pela interface do TikTok (lateral direita e rodapé)\n- [ ] Crédito ao criador original na legenda (se não for gameplay própria)\n`
    );
  }
  const resultado = {
    pasta: outDir, arquivo: outFile, previa: preview, post: postFile, layout, dur, legenda: subsSource, blocos: chunks.length, punches, emojis,
    fonte: fonteTxt, srt: cleanWords.length ? srtDoCorte : null, mapa,
  };
  if (rascunho) return resultado;

  // Guarda como o corte foi feito (para revisar-legenda.mjs refazer com a legenda corrigida)
  fs.writeFileSync(
    path.join(outDir, 'corte.json'),
    JSON.stringify({ argv: ctx.argv, start, trechos: segsAbs, dur, layout, legenda: subsSource }, null, 2)
  );
  if (!semRegistro) {
    registrarNoLog(path.join(DATA, 'cortes.csv'), [today(), name, info?.webpage_url || input, fmtTime(start), fmtTime(end), Math.round(dur), layout, rel(outFile)]);
  }

  ctx.log(`Corte pronto: ${rel(outFile)}`);
  ctx.log(`Prévia: ${rel(preview)}`);
  ctx.log(`Post: ${rel(postFile)}`);
  ctx.log(`Layout ${layout} · ${Math.round(dur)}s · legenda: ${subsSource} (${chunks.length} blocos)${hook ? ' · gancho: "' + hook + '"' : ''}`);
  if (chunks.length) ctx.log(`Legenda do corte (para revisar/traduzir e usar com --subs-corte): ${rel(path.join(outDir, 'legenda-corte.srt'))}`);
  if (punches.length) ctx.log(`Zoom nas reações em: ${punches.map((p) => p.toFixed(1) + 's').join(', ')}${emojis.length ? ' · emojis: ' + emojis.map((e) => e.char).join(' ') : ''} (ajuste com --punch "t1,t2" ou --punch none)`);
  return resultado;
});

// Transcreve com o Whisper o pedaço [seek, seek + span] de um arquivo. A transcrição de um trecho não muda
// entre uma prévia e outra: com `cache` (uma pasta) ela é guardada e reaproveitada.
// Precisa rodar dentro de uma entrada do motor. Devolve { words, lang } com tempos relativos ao início do pedaço.
export async function transcreverTrecho({ input, seek, span, outDir, cache }) {
  const ctx = contexto();
  const st = fs.statSync(input);
  const chave = crypto.createHash('sha1').update([input, st.size, st.mtimeMs, seek, span].join('|')).digest('hex').slice(0, 16);
  const guardada = cache ? path.join(ensureDir(path.resolve(cache)), `${chave}.json3`) : null;
  if (guardada && fs.existsSync(guardada)) return { words: parseSubs(guardada).words, lang: null };

  ctx.progresso(null, 'Transcrevendo a fala');
  const wav = path.join(ensureDir(outDir), 'audio-corte.wav');
  await run(findBin('ffmpeg'), ['-y', '-v', 'error', ...(seek ? ['-ss', String(seek)] : []), '-i', input, '-t', String(span), '-vn', '-ac', '1', '-ar', '16000', wav]);
  const r = await transcribe(wav, path.join(outDir, 'whisper'), { vad: 'off' });
  fs.rmSync(wav, { force: true });
  if (guardada) fs.copyFileSync(r.json3, guardada);
  return { words: parseSubs(r.json3).words, lang: r.lang };
}

// Uma linha por corte em cortes.csv. Renderizar de novo atualiza a linha do mesmo arquivo (mantendo o
// status e o endereço do TikTok) em vez de acrescentar outra.
export function registrarNoLog(logFile, campos) {
  const csv = (v) => `"${String(v).replace(/"/g, '""')}"`;
  ensureDir(path.dirname(logFile));
  if (!fs.existsSync(logFile)) fs.writeFileSync(logFile, 'data,nome,fonte,inicio,fim,duracao,layout,arquivo,status,tiktok_url\n');
  const linhas = fs.readFileSync(logFile, 'utf8').split(/\r?\n/);
  const normal = (v) => String(v).replace(/\\/g, '/').toLowerCase();
  let ultima = -1;
  for (let i = 1; i < linhas.length; i++) {
    const cols = parseCsvLinha(linhas[i]);
    if (cols.length >= 9 && normal(cols[7]) === normal(campos[7])) ultima = i;
  }
  if (ultima < 0) {
    fs.appendFileSync(logFile, [...campos, 'pronto', ''].map(csv).join(',') + '\n');
    return;
  }
  const antiga = parseCsvLinha(linhas[ultima]);
  linhas[ultima] = [...campos, antiga[8] || 'pronto', antiga[9] || ''].map(csv).join(',');
  fs.writeFileSync(logFile, linhas.join('\n'));
}

// Emoji colorido (Twemoji, CC-BY 4.0) renderizado em PNG e guardado em <raiz>/assets/emoji. O libass só desenha emoji em P&B.
async function ensureEmoji(char, raiz, aviso) {
  const cp = [...char].map((c) => c.codePointAt(0).toString(16)).filter((x) => x !== 'fe0f').join('-');
  const dir = ensureDir(path.join(raiz, 'assets', 'emoji'));
  const png = path.join(dir, `${cp}.png`);
  if (fs.existsSync(png)) return png;
  const base = 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets';
  try {
    const svg = path.join(dir, `${cp}.svg`);
    const res = await fetch(`${base}/svg/${cp}.svg`);
    if (res.ok) {
      fs.writeFileSync(svg, Buffer.from(await res.arrayBuffer()));
      const r = await run(findBin('ffmpeg'), ['-y', '-v', 'error', '-width', '256', '-height', '256', '-i', svg, png]);
      if (r.code === 0 && fs.existsSync(png)) return png;
    }
    const r2 = await fetch(`${base}/72x72/${cp}.png`);
    if (r2.ok) {
      fs.writeFileSync(png, Buffer.from(await r2.arrayBuffer()));
      return png;
    }
  } catch {}
  aviso(`[aviso] não consegui o emoji ${char}`);
  return null;
}
