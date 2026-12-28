// Utilitários compartilhados: binários (yt-dlp/ffmpeg), execução, tempo, legendas.
// Pastas e ajustes vêm do contexto da chamada (ver contexto.mjs), não do repositório.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { contexto } from './contexto.mjs';

export { ErroMotor, falhar, criarContexto, contexto, entrada } from './contexto.mjs';

// Caminho como mostrado à pessoa: relativo à pasta base do contexto.
export function rel(p) {
  return path.relative(contexto().base, p);
}

export function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

export function today() {
  return stamp().slice(0, 10);
}

// ---------- binários ----------
const EXE = process.platform === 'win32' ? '.exe' : '';
const binCache = {};

// Procura yt-dlp / ffmpeg / ffprobe: variável de ambiente, <raiz>/bin, PATH, pacotes do WinGet.
export function findBin(name) {
  if (binCache[name]) return binCache[name];
  const envKey = name.toUpperCase().replace(/-/g, '') + '_PATH'; // YTDLP_PATH, FFMPEG_PATH, FFPROBE_PATH
  const candidates = [];
  if (process.env[envKey]) candidates.push(process.env[envKey]);
  const ctx = contexto({ opcional: true });
  // caminho escolhido nos ajustes do app (config.ferramentas), antes da busca automática
  const escolhido = ctx?.config?.ferramentas?.[name];
  if (escolhido) candidates.unshift(escolhido);
  const raiz = ctx?.raiz;
  if (raiz) candidates.push(path.join(raiz, 'bin', name + EXE));
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (dir) candidates.push(path.join(dir, name + EXE));
  }
  const pk = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
  if (pk && fs.existsSync(pk)) {
    for (const d of fs.readdirSync(pk)) {
      const base = path.join(pk, d);
      candidates.push(path.join(base, name + EXE));
      try {
        for (const sub of fs.readdirSync(base)) candidates.push(path.join(base, sub, 'bin', name + EXE));
      } catch {}
    }
  }
  // os atalhos do WinGet: o PATH deste processo pode ser de antes da instalação
  if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', name + EXE));
  for (const c of candidates) if (c && fs.existsSync(c)) return (binCache[name] = c);
  const pkg = { 'yt-dlp': 'yt-dlp.yt-dlp', uv: 'astral-sh.uv' }[name] || 'Gyan.FFmpeg';
  throw new Error(`Não encontrei "${name}". Instale ${ctx?.comoInstalar || 'em Ajustes → Ferramentas'}${process.platform === 'win32' ? ` ou com: winget install --id ${pkg} -e` : ''}.`);
}

// Encerra o processo e os filhos dele. No Windows, kill() só fecha o processo direto: o python.exe de um
// venv, por exemplo, é um lançador que abre o Python de verdade, e esse continuaria rodando.
function encerrar(p) {
  if (process.platform === 'win32' && p.pid) {
    try {
      spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => p.kill());
      return;
    } catch {}
  }
  p.kill();
}

// Roda uma ferramenta e devolve { code, stdout, stderr }. live: repassa o stderr dela em tempo real.
// aoErr(texto) / aoOut(texto): recebem cada pedaço do stderr / stdout (para ler o andamento do ffmpeg ou do yt-dlp).
// Se o contexto tiver um sinal de cancelamento, a ferramenta é encerrada quando ele dispara.
export function run(bin, args, { cwd, live = false, env, aoErr, aoOut } = {}) {
  const ctx = contexto({ opcional: true });
  const sinal = ctx?.sinal;
  return new Promise((resolve, reject) => {
    if (sinal?.aborted) return reject(new ErroCancelado());
    const p = spawn(bin, args, { cwd, env, windowsHide: true });
    const out = [];
    const err = [];
    const aoCancelar = () => encerrar(p);
    sinal?.addEventListener('abort', aoCancelar, { once: true });
    p.stdout.on('data', (d) => {
      out.push(d);
      if (aoOut) aoOut(String(d));
    });
    p.stderr.on('data', (d) => {
      err.push(d);
      if (live) ctx?.eco(d);
      if (aoErr) aoErr(String(d));
    });
    p.on('error', (e) => {
      sinal?.removeEventListener('abort', aoCancelar);
      reject(e);
    });
    p.on('close', (code) => {
      sinal?.removeEventListener('abort', aoCancelar);
      if (sinal?.aborted) return reject(new ErroCancelado());
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
  });
}

export class ErroCancelado extends Error {
  constructor() {
    super('Tarefa cancelada.');
    this.name = 'ErroCancelado';
  }
}

// Cookies do YouTube (arquivo cookies.txt exportado do navegador), usados só em URLs do YouTube.
// Ficam FORA do repositório (ajuste youtube_cookies).
function youtubeCookies() {
  const p = contexto().config.youtube_cookies;
  return p && fs.existsSync(p) ? p : null;
}

export function ytdlp(args, opts) {
  const base = [
    '--js-runtimes', `node:${process.execPath}`,
    '--ffmpeg-location', path.dirname(findBin('ffmpeg')),
    '--no-progress',
  ];
  const cookies = youtubeCookies();
  if (cookies && args.some((a) => /youtube\.com|youtu\.be/.test(String(a)))) base.push('--cookies', cookies);
  return run(findBin('yt-dlp'), [...base, ...args], opts);
}

// Lista "rasa" de uma página (busca, canal, perfil). Rápido, sem data de upload no YouTube.
export async function ytFlat(url, limit = 30) {
  const r = await ytdlp(['--flat-playlist', '-J', '--playlist-end', String(limit), url]);
  const i = r.stdout.indexOf('{');
  if (i < 0) {
    warn(`falhou: ${url}\n${lastLines(r.stderr)}`);
    return [];
  }
  try {
    return JSON.parse(r.stdout.slice(i)).entries || [];
  } catch {
    warn(`JSON inválido: ${url}`);
    return [];
  }
}

// Metadados completos de 1+ vídeos (uma linha JSON por vídeo).
export async function ytInfo(urls, extra = []) {
  const r = await ytdlp(['-j', '--skip-download', '--ignore-errors', ...extra, ...urls]);
  const items = [];
  for (const line of r.stdout.split('\n')) {
    if (!line.startsWith('{')) continue;
    try {
      items.push(JSON.parse(line));
    } catch {}
  }
  if (!items.length) warn(`sem metadados para ${urls.join(' ')}\n${lastLines(r.stderr)}`);
  return items;
}

export async function probe(file) {
  const r = await run(findBin('ffprobe'), [
    '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate', '-of', 'json', file,
  ]);
  const j = JSON.parse(r.stdout || '{}');
  const v = (j.streams || []).find((s) => s.codec_type === 'video') || {};
  const [a, b] = String(v.r_frame_rate || '30/1').split('/').map(Number);
  return {
    duration: Number(j.format?.duration || 0),
    width: v.width || 0,
    height: v.height || 0,
    fps: b ? a / b : 30,
    hasAudio: (j.streams || []).some((s) => s.codec_type === 'audio'),
  };
}

// Volume (dB RMS) em janelas de `win` segundos, lendo o áudio via ffmpeg em streaming.
// aoTempo(segundos): andamento, a cada ~10 s de áudio lido. Respeita o cancelamento do contexto.
export function audioLevels(file, { win = 0.5, rate = 8000, aoTempo } = {}) {
  const sinal = contexto({ opcional: true })?.sinal;
  return new Promise((resolve, reject) => {
    if (sinal?.aborted) return reject(new ErroCancelado());
    const p = spawn(findBin('ffmpeg'), ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'], {
      windowsHide: true,
    });
    const aoCancelar = () => encerrar(p);
    sinal?.addEventListener('abort', aoCancelar, { once: true });
    const n = Math.round(rate * win);
    const cadaAviso = Math.round(10 / win);
    const db = [];
    let acc = 0;
    let cnt = 0;
    let rest = null;
    p.stdout.on('data', (buf) => {
      if (rest) {
        buf = Buffer.concat([rest, buf]);
        rest = null;
      }
      const len = buf.length - (buf.length % 2);
      if (len < buf.length) rest = buf.subarray(len);
      for (let i = 0; i < len; i += 2) {
        const v = buf.readInt16LE(i) / 32768;
        acc += v * v;
        if (++cnt === n) {
          db.push(10 * Math.log10(acc / n + 1e-10));
          if (aoTempo && db.length % cadaAviso === 0) aoTempo(db.length * win);
          acc = 0;
          cnt = 0;
        }
      }
    });
    p.stderr.on('data', () => {});
    p.on('error', (e) => {
      sinal?.removeEventListener('abort', aoCancelar);
      reject(e);
    });
    p.on('close', (code) => {
      sinal?.removeEventListener('abort', aoCancelar);
      if (sinal?.aborted) return reject(new ErroCancelado());
      if (code === 0) resolve({ win, db });
      else reject(new Error('ffmpeg não conseguiu ler o áudio'));
    });
  });
}

// ---------- legendas ----------
// Escolhe a melhor faixa de legenda: manual > automática no idioma original > `prefer`.
export function pickSubLang(info, prefer) {
  const manual = Object.keys(info.subtitles || {}).filter((k) => k !== 'live_chat');
  const auto = Object.keys(info.automatic_captions || {});
  const has = (k) => manual.includes(k) || auto.includes(k);
  const tries = [];
  const want = (prefer || info.language || '').split('-')[0];
  if (want) {
    tries.push(...manual.filter((k) => k.split('-')[0] === want));
    tries.push(`${want}-orig`, want);
  }
  tries.push(...auto.filter((k) => k.endsWith('-orig')), ...manual);
  return tries.find(has) || null;
}

export async function downloadSubs(url, info, dir, prefer) {
  const key = pickSubLang(info, prefer);
  if (!key) return null;
  const base = path.join(dir, 'legenda');
  await ytdlp([
    '--skip-download', '--write-subs', '--write-auto-subs', '--sub-langs', key,
    '--sub-format', 'json3/vtt/srt/best', '-o', base, url,
  ]);
  const f = fs.readdirSync(dir).find((n) => n.startsWith('legenda.') && /\.(json3|vtt|srt)$/.test(n));
  return f ? path.join(dir, f) : null;
}

// Lê json3 (YouTube, com tempo por palavra), vtt ou srt. Retorna linhas e palavras com tempo.
export function parseSubs(file) {
  if (!file || !fs.existsSync(file)) return { lines: [], words: [] };
  const raw = fs.readFileSync(file, 'utf8');
  return file.endsWith('.json3') ? parseJson3(raw) : parseCues(raw);
}

function parseJson3(raw) {
  const j = JSON.parse(raw);
  const lines = [];
  const words = [];
  for (const [c, ev] of (j.events || []).entries()) {
    if (!ev.segs) continue;
    const t0 = (ev.tStartMs || 0) / 1000;
    const text = ev.segs.map((s) => s.utf8 || '').join('').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    lines.push({ start: t0, end: t0 + (ev.dDurationMs || 0) / 1000, text });
    if (ev.segs.length > 1 || ev.segs.some((s) => s.tOffsetMs != null)) {
      ev.segs.forEach((s, k) => {
        const raw = s.utf8 || '';
        const w = raw.replace(/\s+/g, ' ').trim();
        if (!w) return;
        // pedaço sem espaço antes é continuação da palavra anterior (ex.: "3" + ".000", "pa" + "trulha")
        const prev = words[words.length - 1];
        if (k > 0 && !/^\s/.test(raw) && prev && prev.c === c) prev.w += w;
        else words.push({ t: t0 + (s.tOffsetMs || 0) / 1000, w, c });
      });
    } else {
      spread(words, text, t0, (ev.dDurationMs || 1500) / 1000, c);
    }
  }
  words.sort((a, b) => a.t - b.t);
  return { lines: fixLineEnds(lines), words };
}

function parseCues(raw) {
  const lines = [];
  const words = [];
  const re = /(\d{1,2}:)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(\d{1,2}:)?(\d{2}):(\d{2})[.,](\d{3})[^\n]*\n([\s\S]*?)(?:\n\s*\n|$)/g;
  const t = (h, m, s, ms) => (h ? parseInt(h) : 0) * 3600 + parseInt(m) * 60 + parseInt(s) + parseInt(ms) / 1000;
  let m;
  let prev = '';
  while ((m = re.exec(raw))) {
    const start = t(m[1], m[2], m[3], m[4]);
    const end = t(m[5], m[6], m[7], m[8]);
    const text = m[9].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!text || text === prev) continue;
    prev = text;
    lines.push({ start, end, text });
    spread(words, text, start, end - start, lines.length);
  }
  return { lines, words };
}

// Sem tempo por palavra: distribui as palavras na duração da fala. c = id da fala, e = fim da fala.
function spread(words, text, t0, dur, c) {
  const ws = text.split(/\s+/).filter(Boolean);
  ws.forEach((w, i) => words.push({ t: t0 + (dur * i) / ws.length, w, c, e: t0 + dur, even: true }));
}

function fixLineEnds(lines) {
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].end <= lines[i].start) lines[i].end = lines[i + 1].start;
  }
  return lines;
}

export function writeTranscript(lines, file) {
  const txt = lines.map((l) => `[${fmtTime(l.start)}] ${l.text}`).join('\n');
  fs.writeFileSync(file, txt + '\n', 'utf8');
  return file;
}

// ---------- formatação / args ----------
export function parseTime(s) {
  if (typeof s === 'number') return s;
  if (s == null || s === true) return NaN;
  return String(s).trim().split(':').map(Number).reduce((a, b) => a * 60 + b, 0);
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const p = (n) => String(n).padStart(2, '0');
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
}

export function fmtNum(n) {
  if (n == null || Number.isNaN(n)) return '-';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return n < 10 && n % 1 ? n.toFixed(1) : String(Math.round(n));
}

export function fmtAge(hours) {
  if (hours == null) return '-';
  return hours < 48 ? `${Math.round(hours)}h` : `${Math.round(hours / 24)}d`;
}

export function slugify(s) {
  return (
    String(s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'corte'
  );
}

export function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const nx = argv[i + 1];
      if (nx === undefined || nx.startsWith('--')) args[k] = true;
      else {
        args[k] = nx;
        i++;
      }
    } else args._.push(a);
  }
  return args;
}

export function median(arr) {
  const a = arr.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}

export function warn(msg) {
  contexto().aviso(`[aviso] ${msg}`);
}

function lastLines(s, n = 3) {
  return String(s || '').trim().split('\n').slice(-n).join('\n');
}

export function isUrl(s) {
  return /^https?:\/\//i.test(String(s || ''));
}

export function platformOf(info) {
  const k = String(info.extractor_key || info.ie_key || info.extractor || '').toLowerCase();
  if (k.includes('tiktok')) return 'tiktok';
  if (k.includes('youtube')) return 'youtube';
  return k || 'web';
}
