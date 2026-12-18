// Contas dos sinais de momento: normalização robusta, janelas móveis e leitura do replay do chat.
import fs from 'node:fs';
import { median, warn } from '../nucleo/index.mjs';

// Quanto cada valor passa da mediana, em desvios robustos (MAD), limitado a `cap` e levado para 0..1.
export function robustZ(arr, cap) {
  const vals = [...arr];
  const med = median(vals);
  const mad = median(vals.map((v) => Math.abs(v - med))) || 1;
  return Float32Array.from(arr, (v) => Math.min(cap, Math.max(0, (v - med) / (1.4826 * mad))) / cap);
}

export function movingSum(arr, w) {
  const out = new Float32Array(arr.length);
  let acc = 0;
  for (let i = 0; i < arr.length; i++) {
    acc += arr[i];
    if (i >= w) acc -= arr[i - w];
    out[i] = acc;
  }
  return out;
}

export function movingAvg(arr, w) {
  const out = new Float32Array(arr.length);
  const h = Math.floor(w / 2);
  for (let i = 0; i < arr.length; i++) {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, i - h); j <= Math.min(arr.length - 1, i + h); j++) {
      s += arr[j];
      n++;
    }
    out[i] = s / n;
  }
  return out;
}

export function avg(arr, a, b) {
  let s = 0;
  let n = 0;
  for (let i = Math.floor(a); i < Math.min(arr.length, Math.ceil(b)); i++) {
    s += arr[i];
    n++;
  }
  return n ? s / n : 0;
}

export function nearest(list, t, tol) {
  let best = null;
  for (const x of list) if (Math.abs(x - t) <= tol && (best == null || Math.abs(x - t) < Math.abs(best - t))) best = x;
  return best;
}

// Tempos (em segundos do vídeo) de cada mensagem do replay do chat do YouTube.
export function parseChat(file) {
  const times = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      const ms = Number(o.replayChatItemAction?.videoOffsetTimeMsec);
      if (!Number.isNaN(ms)) times.push(ms / 1000);
    } catch {}
  }
  if (!times.length) warn('replay do chat sem mensagens legíveis');
  return times;
}
