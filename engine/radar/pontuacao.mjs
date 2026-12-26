// Métricas e pontuação do radar. Funções puras: recebem as linhas e o instante atual (segundos).

// Expressão do tema da conta. Vazia = null: sem filtro, tudo o que as fontes trouxerem entra.
export function filtroDeTema(expressao) {
  const e = String(expressao || '').trim();
  return e ? new RegExp(e, 'i') : null;
}

// Acrescenta a cada vídeo: idade em horas, views por hora, engajamento e outlier
// (views ÷ mediana do perfil monitorado, ou ÷ inscritos quando o canal tem 1.000+).
export function medir(rows, now) {
  for (const r of rows) {
    r.ageH = Math.max((now - r.timestamp) / 3600, 1);
    r.vph = r.views / r.ageH;
    r.eng = ((r.likes || 0) + (r.comments || 0) + (r.shares || 0)) / r.views;
    r.outlier = r.baseline ? r.views / r.baseline : r.followers >= 1000 ? r.views / r.followers : null;
  }
  return rows;
}

// Score 0-100: percentil de velocidade (50%), outlier (30%), engajamento (20%).
// Ordena do maior para o menor (desempate por views/hora). Altera e devolve `rows`.
export function pontuar(rows) {
  const pct = (key) => {
    const vals = rows.map((r) => r[key]).filter((v) => v != null).sort((a, b) => a - b);
    return (v) => (v == null || !vals.length ? 0.5 : vals.filter((x) => x <= v).length / vals.length);
  };
  const pv = pct('vph');
  const po = pct('outlier');
  const pe = pct('eng');
  for (const r of rows) r.score = Math.round(100 * (0.5 * pv(r.vph) + 0.3 * po(r.outlier) + 0.2 * pe(r.eng)));
  rows.sort((a, b) => b.score - a.score || b.vph - a.vph);
  return rows;
}
