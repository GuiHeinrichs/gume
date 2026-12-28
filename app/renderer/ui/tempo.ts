// Tempos de vídeo como a pessoa lê e digita: "7:34:31", "2:05,5", "95".

/** "1:02:03.5" ou "2:03.5". `casas` = casas decimais dos segundos. */
export function fmtTempo(segundos: number, casas = 1): string {
  const total = Math.max(0, segundos);
  const fator = 10 ** casas;
  const arredondado = Math.round(total * fator) / fator;
  const h = Math.floor(arredondado / 3600);
  const m = Math.floor((arredondado % 3600) / 60);
  const s = arredondado - h * 3600 - m * 60;
  const seg = s.toFixed(casas).padStart(casas ? casas + 3 : 2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${seg}` : `${m}:${seg}`;
}

/** Lê "h:mm:ss", "m:ss", "ss" (vírgula ou ponto nos décimos). null se não for um tempo. */
export function lerTempo(texto: string): number | null {
  const limpo = texto.trim().replace(',', '.');
  if (!limpo || !/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(limpo)) return null;
  const partes = limpo.split(':').map(Number);
  if (partes.some((n) => Number.isNaN(n))) return null;
  return partes.reduce((soma, n) => soma * 60 + n, 0);
}

/** "37 s", "1 min 05 s", "7 h 52 min". */
export function fmtDuracao(segundos: number | null | undefined): string {
  if (segundos === null || segundos === undefined) return '';
  const t = Math.round(segundos);
  if (t < 60) return `${t} s`;
  if (t < 3600) return `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s`;
  return `${Math.floor(t / 3600)} h ${String(Math.floor((t % 3600) / 60)).padStart(2, '0')} min`;
}

/** "02/12 18:30" a partir de "2026-12-02 18:30" ou de uma data ISO. */
export function fmtQuando(texto: string | null | undefined): string {
  if (!texto) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(texto);
  if (!m) return texto;
  if (texto.endsWith('Z')) {
    const d = new Date(texto);
    const p = (n: number): string => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  return `${m[3]}/${m[2]} ${m[4]}:${m[5]}`;
}

/** "4,8 GB", "390 MB". */
export function fmtTamanho(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1).replace('.', ',')} GB`;
  return `${bytes > 0 ? Math.max(1, Math.round(bytes / 1e6)) : 0} MB`;
}
