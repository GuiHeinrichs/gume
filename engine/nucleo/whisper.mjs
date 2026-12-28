// Ponte Node -> faster-whisper (Python em ambiente próprio). Transcreve com tempo por palavra e
// grava <out>.json3 + <out>.srt, que o resto do motor já sabe ler.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contexto, ensureDir, falhar, run, findBin } from './index.mjs';

const SCRIPT = fileURLToPath(new URL('../py/transcrever.py', import.meta.url));

// Ajustes em config.whisper: python (do venv), models_dir, home (caches e temporários) e model.
export function whisperConfig() {
  const w = contexto().config.whisper || {};
  return {
    python: w.python || '',
    modelsDir: w.models_dir || (w.home ? path.join(w.home, 'models') : ''),
    model: w.model || 'large-v3-turbo',
    home: w.home || (w.python ? path.resolve(path.dirname(w.python), '..', '..') : ''),
  };
}

export function whisperAvailable() {
  const { python } = whisperConfig();
  return !!python && fs.existsSync(python);
}

// input: arquivo de áudio/vídeo local. outBase: caminho sem extensão.
// vad: 'off' (cortes curtos, pega grito/fala sobre barulho) ou 'low' (vídeos longos).
export async function transcribe(input, outBase, { lang, model, cpu, vad = 'off' } = {}) {
  const w = whisperConfig();
  if (!w.python) falhar(`Whisper não configurado. Instale ${contexto().comoInstalar} (ou ajuste whisper.python: o python.exe do ambiente do Whisper).`);
  if (!fs.existsSync(w.python)) falhar(`Whisper não instalado (não achei ${w.python}). Veja o ajuste whisper.python.`);
  const args = [
    SCRIPT, input, '--out', outBase,
    '--model', model || w.model, '--models-dir', w.modelsDir, '--ffmpeg', findBin('ffmpeg'), '--vad', vad,
  ];
  if (lang && lang !== true) args.push('--lang', String(lang));
  if (cpu) args.push('--cpu');
  ensureDir(path.join(w.home, 'tmp'));
  if (w.modelsDir && !fs.readdirSync(ensureDir(w.modelsDir)).length) contexto().aviso('Primeira transcrição: baixando o modelo do Whisper (até 1,6 GB)...');
  // Cache do HuggingFace e temporários ficam na pasta do Whisper, não no disco do sistema.
  const env = {
    ...process.env,
    HF_HOME: path.join(w.home, 'hf'),
    HF_HUB_DISABLE_SYMLINKS_WARNING: '1',
    TMP: path.join(w.home, 'tmp'),
    TEMP: path.join(w.home, 'tmp'),
    PYTHONIOENCODING: 'utf-8',
  };
  const r = await run(w.python, args, { live: true, env });
  const line = r.stdout.trim().split('\n').pop();
  try {
    return JSON.parse(line);
  } catch {
    falhar('Whisper falhou:\n' + r.stderr.split('\n').slice(-8).join('\n'));
  }
}
