// Dublagem pt-BR de um corte já renderizado (vídeo gringo com legenda em PT).
//
//   1. Demucs separa a voz original do fundo (jogo + música)        → _trabalho/<nome>/fundo.wav
//   2. Whisper transcreve a voz original (tempo real de cada fala)    → _trabalho/<nome>/original.srt
//   3. O roteiro pt-BR (.srt, tempos do corte) vira voz com edge-tts, cada fala encaixada no seu tempo
//      (acelera só o necessário para caber antes da próxima fala)
//   4. Mistura voz nova + fundo no mesmo equilíbrio do original, normaliza em -14 LUFS e troca o áudio
//      do vídeo (a imagem é copiada, sem re-encode)
//   5. Whisper ouve o vídeo dublado e compara com o roteiro (conferência de pronúncia e de mixagem)
//
// args: _[0] video.mp4 · roteiro · voz · rate · max-rate · out · trabalho · fundo-db · sem-duck
//       sem-conferencia · so-transcrever · refazer · lang-original
// Sem out: <pasta do vídeo>/dublado/<nome>.mp4. Intermediários em <pasta>/dublado/_trabalho/<nome>/
// (separação e transcrição ficam em cache; apague a pasta ou use refazer para recalcular).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { entrada, falhar, run, findBin, probe, parseSubs, ensureDir, audioLevels } from '../nucleo/index.mjs';
import { transcribe } from '../nucleo/whisper.mjs';

const SEPARAR = fileURLToPath(new URL('../py/separar.py', import.meta.url));

export const dublar = entrada(async function dublar(args, ctx) {
  const ROOT = ctx.raiz;
  const video = args._[0] && path.resolve(args._[0]);
  if (!video || !fs.existsSync(video)) {
    falhar('Uso: node scripts/dublar.mjs <video.mp4> --roteiro roteiro.srt [--voz pt-BR-AntonioNeural] [--rate +10%]');
  }

  // Ajustes em config.dublagem: python (do venv com Demucs e edge-tts) e home (caches e temporários) são da máquina.
  const cfg = {
    voz: 'pt-BR-AntonioNeural',
    rate: '+10%',
    max_rate: 45,
    fundo_db: 0,
    duck: true,
    ...(ctx.config.dublagem || {}),
  };
  if (!cfg.python || !fs.existsSync(cfg.python)) falhar(`Dublagem não configurada (ajuste dublagem.python: ${cfg.python || 'vazio'}).`);
  cfg.home ||= path.resolve(path.dirname(cfg.python), '..', '..');
  const nome = path.basename(video, path.extname(video));
  const outFile = path.resolve(args.out || path.join(path.dirname(video), 'dublado', nome + '.mp4'));
  const work = ensureDir(path.resolve(args.trabalho || path.join(path.dirname(outFile), '_trabalho', nome)));
  const ffmpeg = findBin('ffmpeg');
  const voz = args.voz || cfg.voz;
  const baseRate = parseInt(String(args.rate || cfg.rate), 10) || 0;
  const maxRate = Number(args['max-rate'] || cfg.max_rate);

  // Tudo que é cache/temporário fica na pasta da dublagem, não no disco do sistema.
  const pyEnv = {
    ...process.env,
    HF_HOME: path.join(cfg.home, 'hf'),
    TORCH_HOME: path.join(cfg.home, 'hf', 'torch'),
    HF_HUB_DISABLE_SYMLINKS_WARNING: '1',
    TMP: path.join(cfg.home, 'tmp'),
    TEMP: path.join(cfg.home, 'tmp'),
    PYTHONIOENCODING: 'utf-8',
  };
  ensureDir(pyEnv.TMP);

  const log = (s) => ctx.aviso(s);
  const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
  const SR = 48000;

  const info = await probe(video);
  const dur = info.duration;
  log(`🎬 ${nome} (${dur.toFixed(1)}s) → ${path.relative(ROOT, outFile)}`);

  // ---------- 1. separar voz / fundo ----------
  const fundoWav = path.join(work, 'fundo.wav');
  const vozOrig = path.join(work, 'voz-original.wav');
  if (args.refazer || !fs.existsSync(fundoWav) || !fs.existsSync(vozOrig)) {
    log('1/5 separando voz e fundo (Demucs, CPU)...');
    const r = await run(cfg.python, [
      SEPARAR, video, '--fundo', fundoWav, '--voz', vozOrig, '--ffmpeg', ffmpeg,
    ], { env: pyEnv });
    if (r.code !== 0) falhar('Demucs falhou:\n' + r.stderr.split('\n').slice(-8).join('\n'));
  } else log('1/5 voz e fundo já separados (cache)');

  // ---------- 2. Whisper na voz original ----------
  const origBase = path.join(work, 'original');
  if (args.refazer || !fs.existsSync(origBase + '.json3')) {
    log('2/5 Whisper transcrevendo a voz original...');
    await transcribe(vozOrig, origBase, { lang: args['lang-original'] || 'en' });
  } else log('2/5 transcrição original já existe (cache)');
  const orig = parseSubs(origBase + '.json3');

  // Trechos em que a voz original realmente fala (energia da voz separada) + o que o Whisper ouviu em cada um.
  // Os silêncios entre eles (toque de celular, som de criatura, revelação) não podem ser cobertos pela dublagem.
  async function regioesDeFala() {
    const { win, db } = await audioLevels(vozOrig, { win: 0.05 });
    const thr = [...db].sort((a, b) => a - b)[Math.floor(db.length * 0.95)] - 24;
    const regs = [];
    let cur = null;
    db.forEach((v, i) => {
      if (v <= thr) return;
      const t = i * win;
      if (cur && t - cur.e <= 0.3) cur.e = t + win;
      else regs.push((cur = { s: t, e: t + win }));
    });
    return regs
      .filter((r) => r.e - r.s >= 0.15)
      .map((r) => ({ ...r, texto: orig.words.filter((w) => w.t >= r.s - 0.15 && w.t < r.e).map((w) => w.w).join(' ') }));
  }

  const roteiroPath = args.roteiro ? path.resolve(args.roteiro) : path.join(work, 'roteiro.srt');
  if (args['so-transcrever'] || !fs.existsSync(roteiroPath)) {
    const regs = await regioesDeFala();
    fs.writeFileSync(path.join(work, 'fala-original.json'), JSON.stringify(regs, null, 2));
    ctx.log(`\nFala original (tempos do corte; entre um trecho e outro a voz está em silêncio):`);
    for (const r of regs) ctx.log(`  [${r.s.toFixed(2)}–${r.e.toFixed(2)}] ${r.texto}`);
    if (!args['so-transcrever']) {
      ctx.log(`\nFalta o roteiro pt-BR. Escreva um .srt com os tempos acima e passe --roteiro (ou salve em ${roteiroPath}).`);
      return { faltaRoteiro: true, roteiro: roteiroPath, falaOriginal: regs, trabalho: work, codigoSaida: 3 };
    }
    return { falaOriginal: regs, trabalho: work };
  }
  const roteiro = parseSubs(roteiroPath).lines;
  if (!roteiro.length) falhar(`Roteiro vazio ou ilegível: ${roteiroPath}`);

  // ---------- 3. TTS encaixado no tempo ----------
  log(`3/5 gerando a voz (${voz}, base ${baseRate >= 0 ? '+' : ''}${baseRate}%)...`);
  const clipsDir = ensureDir(path.join(work, 'falas'));
  // Siglas que a voz deve soletrar em vez de ler como palavra (ajuste dublagem.acronimos).
  const ACRONIMOS = new Set(cfg.acronimos || ['GTA', 'GPS', 'NPC', 'PC', 'PS5', 'DLC', 'XP', 'EUA', 'TV', 'VI']);
  function paraFala(text) {
    return text
      .replace(/[()"“”«»]/g, ' ')
      .replace(/(?<![\p{L}\p{N}])\p{Lu}{2,}(?![\p{L}\p{N}])/gu, (w) => (ACRONIMOS.has(w) ? w : w.toLowerCase()))
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function tts(text, rate, file) {
    const txt = file.replace(/\.wav$/, '.txt');
    const mp3 = file.replace(/\.wav$/, '.mp3');
    fs.writeFileSync(txt, text, 'utf8');
    const edge = path.join(path.dirname(cfg.python), 'edge-tts.exe');
    for (let tent = 1; ; tent++) {
      const r = await run(edge, ['--voice', voz, `--rate=${rate >= 0 ? '+' : ''}${rate}%`, '--file', txt, '--write-media', mp3], { env: pyEnv });
      if (r.code === 0 && fs.existsSync(mp3) && fs.statSync(mp3).size > 1000) break;
      if (tent >= 3) falhar('edge-tts falhou (precisa de internet):\n' + r.stderr.split('\n').slice(-5).join('\n'));
    }
    // corta o silêncio do começo e do fim, para encaixar com precisão
    const trim = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02,areverse,' +
      'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse';
    await run(ffmpeg, ['-v', 'error', '-y', '-i', mp3, '-af', trim, '-ac', '1', '-ar', String(SR), '-c:a', 'pcm_f32le', file]);
    return (await probe(file)).duration;
  }

  async function atempo(src, factor, dst) {
    await run(ffmpeg, ['-v', 'error', '-y', '-i', src, '-af', `atempo=${factor.toFixed(4)}`, '-c:a', 'pcm_f32le', dst]);
    return (await probe(dst)).duration;
  }

  const GAP = 0.08; // respiro mínimo entre falas
  const falas = [];
  let prevEnd = 0;
  for (const [i, b] of roteiro.entries()) {
    const texto = paraFala(b.text);
    const inicio = Math.max(b.start, prevEnd + GAP);
    // até a próxima fala; se o roteiro deixou um buraco de propósito (toque, revelação), respeita o fim do bloco
    const limite = Math.min((i + 1 < roteiro.length ? roteiro[i + 1].start : dur) - GAP, b.end + 0.3);
    const vaga = Math.max(0.3, limite - inicio);
    const file = path.join(clipsDir, `${String(i + 1).padStart(2, '0')}.wav`);
    let rate = baseRate;
    let d = await tts(texto, rate, file);
    // duração em velocidade normal ≈ d·(1+rate); acha o rate que cabe na vaga
    if (d > vaga) {
      const d0 = d * (1 + rate / 100);
      rate = Math.min(maxRate, Math.ceil((d0 / vaga - 1) * 100) + 3);
      d = await tts(texto, rate, file);
    }
    let tempo = 1;
    if (d > vaga) {
      tempo = Math.min(1.15, d / vaga);
      const f2 = file.replace(/\.wav$/, '-t.wav');
      d = await atempo(file, tempo, f2);
      fs.renameSync(f2, file);
    }
    const fim = inicio + d;
    const estouro = fim - (limite + GAP);
    falas.push({ n: i + 1, texto, inicio, fim, vaga: +vaga.toFixed(2), dur: +d.toFixed(2), rate, tempo: +tempo.toFixed(3), file });
    log(`  ${String(i + 1).padStart(2)} [${fmt(inicio)}–${fmt(fim)}] ${rate >= 0 ? '+' : ''}${rate}%${tempo > 1 ? ` ×${tempo.toFixed(2)}` : ''}` +
      `${estouro > 0.05 ? `  ⚠ passa ${estouro.toFixed(1)}s da vaga: encurte o texto` : ''}  ${texto}`);
    prevEnd = fim;
  }

  // monta a trilha de voz (cada fala no seu tempo) em PCM e grava voz-pt.wav
  function readPcm(file) {
    return new Promise((resolve, reject) => {
      const p = spawn(ffmpeg, ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { windowsHide: true });
      const chunks = [];
      p.stdout.on('data', (c) => chunks.push(c));
      p.on('error', reject);
      p.on('close', () => {
        const buf = Buffer.concat(chunks);
        resolve(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4)));
      });
    });
  }
  function writePcm(file, samples) {
    return new Promise((resolve, reject) => {
      const p = spawn(ffmpeg, ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-', '-c:a', 'pcm_f32le', file], { windowsHide: true });
      p.on('error', reject);
      p.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg falhou ao gravar ' + file))));
      p.stdin.end(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
    });
  }
  const trilha = new Float32Array(Math.ceil(dur * SR));
  for (const f of falas) {
    const s = await readPcm(f.file);
    const off = Math.round(f.inicio * SR);
    // fade curto nas pontas evita estalo
    const fade = Math.min(240, Math.floor(s.length / 4));
    for (let k = 0; k < s.length && off + k < trilha.length; k++) {
      const g = k < fade ? k / fade : k > s.length - fade ? (s.length - k) / fade : 1;
      trilha[off + k] += s[k] * g;
    }
  }
  const vozPt = path.join(work, 'voz-pt.wav');
  await writePcm(vozPt, trilha);

  // ---------- 4. mixagem ----------
  log('4/5 mixando com o fundo e normalizando...');
  async function loudness(file) {
    const r = await run(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-af', 'loudnorm=print_format=json', '-f', 'null', '-']);
    const m = r.stderr.match(/\{[\s\S]*?\}/g);
    return m ? JSON.parse(m[m.length - 1]) : null;
  }
  // voz nova no mesmo volume da voz original: mantém o equilíbrio voz × jogo que o criador fez
  const [lOrig, lPt] = await Promise.all([loudness(vozOrig), loudness(vozPt)]);
  const alvoVoz = Number(lOrig?.input_i);
  const ganhoVoz = Number.isFinite(alvoVoz) && alvoVoz > -60 ? alvoVoz - Number(lPt.input_i) : 0;
  const fundoDb = Number(args['fundo-db'] ?? cfg.fundo_db);
  const duck = cfg.duck && !args['sem-duck'];
  const chain =
    `[1:a]aresample=${SR},aformat=channel_layouts=stereo,volume=${fundoDb}dB[f];` +
    `[2:a]aresample=${SR},volume=${ganhoVoz.toFixed(2)}dB,highpass=f=70,pan=stereo|c0=c0|c1=c0` +
    (duck
      ? `,asplit[v1][v2];[f][v1]sidechaincompress=threshold=0.04:ratio=3:attack=15:release=350[fd];[fd][v2]`
      : `[v2];[f][v2]`) +
    `amix=inputs=2:normalize=0:duration=first,highpass=f=50`;
  const target = 'I=-14:TP=-1.5:LRA=11';
  const mixArgs = ['-hide_banner', '-nostats', '-i', video, '-i', fundoWav, '-i', vozPt];
  const r1 = await run(ffmpeg, [...mixArgs, '-filter_complex', `${chain},loudnorm=${target}:print_format=json[a]`, '-map', '[a]', '-f', 'null', '-']);
  const mj = r1.stderr.match(/\{[\s\S]*?\}/g);
  const m = mj && JSON.parse(mj[mj.length - 1]);
  const ln = m
    ? `loudnorm=${target}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`
    : `loudnorm=${target}`;
  ensureDir(path.dirname(outFile));
  const r2 = await run(ffmpeg, [
    '-hide_banner', '-y', ...mixArgs.slice(2), '-filter_complex', `${chain},${ln},aresample=${SR}[a]`,
    '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-ar', String(SR),
    '-t', dur.toFixed(3), '-movflags', '+faststart', outFile,
  ]);
  if (r2.code !== 0) falhar('ffmpeg falhou na mixagem:\n' + r2.stderr.split('\n').slice(-8).join('\n'));
  log(`  voz original ${lOrig?.input_i} LUFS · voz nova ajustada ${ganhoVoz >= 0 ? '+' : ''}${ganhoVoz.toFixed(1)} dB · ducking ${duck ? 'sim' : 'não'}`);

  // ---------- 5. conferência com Whisper ----------
  const relatorio = { video: path.relative(ROOT, video), saida: path.relative(ROOT, outFile), voz, falas: falas.map(({ file, ...f }) => f) };
  if (!args['sem-conferencia']) {
    log('5/5 Whisper ouvindo a dublagem...');
    const confBase = path.join(work, 'conferencia');
    await transcribe(outFile, confBase, { lang: 'pt' });
    const ouvido = parseSubs(confBase + '.json3').words;
    const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
      .map((w) => ({ v: '5', vi: '6', iv: '4' })[w] || w);
    ctx.log('\nConferência (roteiro × o que o Whisper ouviu no vídeo dublado):');
    for (const f of falas) {
      const ws = ouvido.filter((w) => w.t >= f.inicio - 0.3 && w.t < f.fim + 0.2).map((w) => w.w).join(' ');
      const esperado = norm(f.texto);
      const pool = norm(ws);
      const acertos = esperado.filter((w) => {
        const k = pool.indexOf(w);
        if (k < 0) return false;
        pool.splice(k, 1);
        return true;
      }).length;
      const nota = esperado.length ? acertos / esperado.length : 1;
      f.ouvido = ws;
      f.nota = +nota.toFixed(2);
      const flag = nota < 0.75 ? '⚠' : '✓';
      ctx.log(`  ${flag} ${String(f.n).padStart(2)} ${(nota * 100).toFixed(0).padStart(3)}%  ${f.texto}`);
      if (nota < 0.75) ctx.log(`          ouviu: ${ws || '(nada)'}`);
    }
    relatorio.falas = falas.map(({ file, ...f }) => f);
  }
  fs.writeFileSync(path.join(work, 'dublagem.json'), JSON.stringify(relatorio, null, 2));
  ctx.log(`\n✅ ${path.relative(ROOT, outFile)}`);
  return { arquivo: outFile, trabalho: work, relatorio };
});
