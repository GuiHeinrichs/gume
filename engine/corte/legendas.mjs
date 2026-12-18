// Legendas do corte: agrupamento das palavras em blocos, arquivo ASS (gancho + legenda animada) e SRT de revisão.
// Funções puras, exceto writeClipSrt (grava o arquivo).
import fs from 'node:fs';

// Legenda do corte em frases, com tempos do corte: base para revisar/traduzir e voltar como legenda pronta.
export function clipSrt(ws) {
  const groups = [];
  for (const w of ws) {
    const g = groups[groups.length - 1];
    if (g && g.c === w.c && w.t - g.last < 1.5) {
      g.text += ' ' + w.w;
      g.last = w.t;
      if (w.e != null) g.e = w.e;
    } else groups.push({ c: w.c, start: w.t, last: w.t, text: w.w, e: w.e });
  }
  const ts = (s) => {
    const ms = Math.max(0, Math.round(s * 1000));
    const p = (n, l = 2) => String(n).padStart(l, '0');
    return `${p(Math.floor(ms / 3600000))}:${p(Math.floor((ms % 3600000) / 60000))}:${p(Math.floor((ms % 60000) / 1000))},${p(ms % 1000, 3)}`;
  };
  const out = groups.map((g, i) => {
    const end = Math.min(groups[i + 1]?.start ?? Infinity, g.e ?? g.last + 1, g.last + 2);
    return `${i + 1}\n${ts(g.start)} --> ${ts(Math.max(end, g.start + 0.5))}\n${g.text}\n`;
  });
  return out.join('\n');
}

export function writeClipSrt(ws, file) {
  fs.writeFileSync(file, clipSrt(ws), 'utf8');
}

export function shiftWords(ws, offset) {
  return ws.map((w) => ({ ...w, t: w.t - offset, e: w.e != null ? w.e - offset : undefined }));
}

// Blocos de até 3 palavras; quebra também a cada nova fala e em pausas reais (só quando há tempo por palavra).
export function chunkWords(ws, maxWords = 3, maxChars = 18, maxGap = 0.7) {
  const out = [];
  let cur = null;
  for (const wd of ws) {
    const w = wd.w.replace(/[{}\\]/g, '');
    if (!w) continue;
    const newLine = cur && wd.c !== cur.c;
    const pause = cur && !wd.even && wd.t - cur.last > maxGap;
    if (!cur || newLine || pause || cur.n >= maxWords || (cur.text + ' ' + w).length > maxChars) {
      if (cur) out.push(cur);
      cur = { start: wd.t, last: wd.t, n: 1, text: w, words: [w], c: wd.c, e: wd.e };
    } else {
      cur.text += ' ' + w;
      cur.words.push(w);
      cur.n++;
      cur.last = wd.t;
    }
  }
  if (cur) out.push(cur);
  out.forEach((c, i) => {
    const next = out[i + 1]?.start ?? Infinity;
    const natural = c.e != null ? Math.min(c.e, c.last + 2.5) : c.last + 0.9;
    c.end = Math.min(next, natural);
    if (c.end - c.start < 0.35) c.end = c.start + 0.35;
  });
  return out;
}

export function assTime(s) {
  s = Math.max(0, s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = (s % 60).toFixed(2).padStart(5, '0');
  return `${h}:${String(m).padStart(2, '0')}:${sec}`;
}

// Em quantas linhas um texto em negrito e maiúsculas quebra numa largura (estimativa: a fonte do gancho é
// larga, cerca de 0,72 da altura por letra). Serve para saber que faixa do quadro o gancho ocupa.
export function linhasDoTexto(texto, largura, tamanho) {
  const palavras = String(texto || '').trim().split(/\s+/).filter(Boolean);
  if (!palavras.length) return 0;
  const porLinha = Math.max(1, Math.floor(largura / (tamanho * 0.72)));
  let linhas = 1;
  let usado = 0;
  for (const p of palavras) {
    const precisa = usado ? usado + 1 + p.length : p.length;
    if (usado && precisa > porLinha) {
      linhas++;
      usado = p.length;
    } else usado = precisa;
  }
  return linhas;
}

// W, H: tamanho do quadro · isEmph(palavra): se a palavra ganha destaque (amarelo).
// hookTopY (opcional): o gancho passa a ser alinhado pelo topo nessa altura, em vez de pela base em hookBottomY.
export function buildAss({ W, H, isEmph, hook, hookSecs, hookBottomY, hookTopY = null, capTopY, chunks, font, hookSize, capSize }) {
  const esc = (t) => t.replace(/[{}\\]/g, '');
  let s = `[Script Info]\nScriptType: v4.00+\nPlayResX: ${W}\nPlayResY: ${H}\nWrapStyle: 0\nScaledBorderAndShadow: yes\n\n`;
  s += `[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n`;
  // Gancho: alinhado pela base (2) a hookBottomY. Legenda: alinhada pelo topo (8) em capTopY.
  const ganchoPeloTopo = hookTopY != null;
  s += `Style: Gancho,${font},${hookSize},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,7,2,${ganchoPeloTopo ? 8 : 2},80,80,${ganchoPeloTopo ? hookTopY : H - hookBottomY},1\n`;
  s += `Style: Legenda,${font},${capSize},&H00FFFFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,8,3,8,90,90,${capTopY},1\n\n`;
  s += `[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  // gancho entra com um "pop" rápido
  if (hook) s += `Dialogue: 1,${assTime(0)},${assTime(hookSecs)},Gancho,,0,0,0,,{\\fscx60\\fscy60\\t(0,120,\\fscx108\\fscy108)\\t(120,220,\\fscx100\\fscy100)}${esc(hook.toUpperCase())}\n`;
  const yellow = '&H00F7FF&';
  chunks.forEach((c) => {
    // cada bloco "pula" na tela; palavras de ênfase em amarelo
    const pop = '{\\fscx72\\fscy72\\t(0,80,\\fscx112\\fscy112)\\t(80,160,\\fscx100\\fscy100)}';
    const txt = (c.words || [c.text])
      .map((w) => (isEmph(w) ? `{\\c${yellow}}${esc(w.toUpperCase())}{\\c&HFFFFFF&}` : esc(w.toUpperCase())))
      .join(' ');
    s += `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Legenda,,0,0,0,,${pop}${txt}\n`;
  });
  return s;
}
