// post.md de um corte: leitura, validação antes de publicar, horário de agendamento e registro do status.
// Não depende do navegador. `raiz` é a pasta contra a qual os caminhos relativos do post.md são resolvidos.
import fs from 'node:fs';
import path from 'node:path';
import { falhar } from '../nucleo/contexto.mjs';

// alvo: pasta do corte, ou um arquivo dentro dela (um .mp4 vira o vídeo a publicar).
// video: outro vídeo a usar no lugar do corte.mp4 (ex.: versão dublada).
export function lerPost(alvo, { raiz, video: videoPedido } = {}) {
  const rel = (p) => path.relative(raiz, p);
  let pasta, postFile;
  const abs = path.resolve(raiz, alvo);
  if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) pasta = abs;
  else pasta = path.dirname(abs);
  postFile = path.join(pasta, 'post.md');
  if (!fs.existsSync(postFile)) falhar(`Não achei post.md em ${rel(pasta)}`);
  const md = fs.readFileSync(postFile, 'utf8');
  return { ...interpretarPost(md, { pasta, raiz, videoPedido, alvoAbs: abs }), pasta, postFile, md };
}

// Lê os campos de um post.md já carregado. Separado de lerPost para poder ser testado sem disco.
export function interpretarPost(md, { pasta = '', raiz = '', videoPedido = null, alvoAbs = '' } = {}) {
  const secao = (titulo) => {
    const m = md.match(new RegExp(`^## ${titulo}[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
    return m ? m[1].trim() : '';
  };
  const campo = (nome) => {
    const m = md.match(new RegExp(`^- ${nome}:[ \\t]*(.*)$`, 'mi'));
    return m ? m[1].trim() : '';
  };
  const legenda = secao('Legenda do post');
  const hashtags = secao('Hashtags').split('\n').find((l) => l.trim()) || '';
  let video = videoPedido ? path.resolve(raiz, videoPedido) : null;
  if (!video && /\.mp4$/i.test(alvoAbs) && fs.existsSync(alvoAbs)) video = alvoAbs;
  if (!video) {
    const arq = campo('Arquivo');
    video = arq ? path.resolve(raiz, arq) : path.join(pasta, 'corte.mp4');
  }
  return {
    titulo: (md.match(/^# (.*)$/m) || [])[1] || path.basename(pasta),
    fonte: campo('Fonte'),
    legenda: /a preencher/.test(legenda) ? '' : legenda,
    hashtags: /a preencher/.test(hashtags) ? '' : hashtags.trim(),
    agendar: campo('Agendar').replace(/^_.*_$/, ''),
    ia: /^(sim|yes|s)$/i.test(campo('Conteúdo gerado por IA')),
    status: campo('Status'),
    direitos: /- \[x\] Tenho direito/i.test(md),
    video,
  };
}

// Monta o post.md de um corte a partir de dados (é o que o app grava; a publicação lê com lerPost).
// legenda já vem com a linha de crédito, quando há. status: "agendado para ..." / "postado em ...".
export function montarPostMd({ titulo, arquivo, fonte = '', duracao = null, layout = '', comLegenda = false, legenda = '', hashtags = '', agendar = '', ia = false, status = '', direitos = false }) {
  const resumo = [duracao != null ? `${Math.round(duracao)}s` : '', layout ? `layout ${layout}` : '', comLegenda ? 'com legenda' : 'sem legenda'].filter(Boolean).join(' · ');
  const x = (ok) => (ok ? 'x' : ' ');
  return (
    `# ${titulo}\n\n` +
    `- Arquivo: ${arquivo}\n- Fonte: ${fonte}\n- Duração: ${resumo}\n\n` +
    `## Legenda do post (TikTok)\n\n${String(legenda).trim() || '_(a preencher)_'}\n\n## Hashtags\n\n${String(hashtags).trim() || '_(a preencher)_'}\n\n` +
    `## Publicação\n\n${status ? `- Status: ${status}\n` : ''}- Agendar: ${agendar || ''}\n- Conteúdo gerado por IA: ${ia ? 'sim' : 'não'}\n\n` +
    `## Checklist antes de postar\n\n` +
    `- [${x(direitos)}] Tenho direito de usar essa fonte (com crédito ao criador)\n` +
    `- [ ] Gancho prende nos 2 primeiros segundos\n- [ ] Legendas conferidas (nomes, palavrões, erros do auto-legenda)\n` +
    `- [ ] Nada importante escondido pela interface do TikTok (lateral direita e rodapé)\n- [ ] Crédito ao criador original na legenda (se não for gameplay própria)\n`
  );
}

export const montarTexto = (p) => [p.legenda, p.hashtags].filter(Boolean).join('\n\n').replace(/\r/g, '');

// O que impede a publicação. semCredito: aceita fonte de terceiro sem "@criador" (gameplay própria).
export function validar(p, { raiz, semCredito = false } = {}) {
  const erros = [];
  if (!fs.existsSync(p.video)) erros.push(`vídeo não encontrado: ${path.relative(raiz, p.video)}`);
  if (!p.legenda) erros.push('a legenda do post está vazia (seção "## Legenda do post")');
  if (/https?:\/\//.test(p.fonte) && !/@[\w.]+/.test(p.legenda) && !semCredito)
    erros.push('fonte de terceiro sem crédito "🎮 @criador" na legenda (ou use --sem-credito se a gameplay for nossa)');
  const texto = montarTexto(p);
  if (texto.length > 4000) erros.push(`legenda + hashtags com ${texto.length} caracteres (máximo 4000)`);
  return erros;
}

// "2026-11-27 18:30" (hora local) → Date. Minutos arredondados para cima, de 5 em 5 (como o TikTok aceita).
export function lerAgenda(txt) {
  const m = String(txt).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/) ||
    String(txt).match(/(\d{2})\/(\d{2})\/(\d{4})[ T](\d{1,2}):(\d{2})/);
  if (!m) falhar(`Data de agendamento inválida: "${txt}" (use 2026-11-27 18:30)`);
  const [y, mo, d] = m[1].length === 4 ? [+m[1], +m[2], +m[3]] : [+m[3], +m[2], +m[1]];
  const dt = new Date(y, mo - 1, d, +m[4], +m[5]);
  const resto = dt.getMinutes() % 5;
  if (resto) dt.setMinutes(dt.getMinutes() + 5 - resto);
  return dt;
}

export const fmtData = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;

// Grava o status no post.md ("- Status: ...") e na linha do corte em <dados>/cortes.csv.
export function registrar(p, status, { raiz, dados }) {
  const linha = `- Status: ${status}`;
  let md = fs.readFileSync(p.postFile, 'utf8');
  if (/^- Status:.*$/m.test(md)) md = md.replace(/^- Status:.*$/m, linha);
  else if (/^## Publicação\s*$/m.test(md)) md = md.replace(/^(## Publicação\s*\n\n?)/m, `$1${linha}\n`);
  else md = md.replace(/^(## Checklist)/m, `## Publicação\n\n${linha}\n\n$1`);
  fs.writeFileSync(p.postFile, md);

  const csvFile = path.join(dados, 'cortes.csv');
  if (!fs.existsSync(csvFile)) return;
  const linhas = fs.readFileSync(csvFile, 'utf8').split(/\r?\n/);
  const alvo = path.relative(raiz, p.video).toLowerCase();
  const curto = /^(agendado|postado)/.test(status) ? status.split(' (')[0] : status;
  let achou = false;
  for (let i = 1; i < linhas.length; i++) {
    const cols = parseCsvLinha(linhas[i]);
    if (cols.length < 10 || cols[7].toLowerCase() !== alvo) continue;
    cols[8] = curto;
    linhas[i] = cols.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',');
    achou = true;
  }
  if (achou) fs.writeFileSync(csvFile, linhas.join('\n'));
}

export function parseCsvLinha(l) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) {
      if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

// Cortes com "Agendar:" preenchido e ainda não agendados nem postados, em ordem de horário.
// Cada item traz `dt` (Date ou null) e `erros` (o que impede de publicar).
export function listarFila({ saida, raiz, agendarMinMinutos = 20, video = null, semCredito = false, agora = Date.now() }) {
  const itens = [];
  for (const d of fs.readdirSync(saida)) {
    const postFile = path.join(saida, d, 'post.md');
    if (!fs.existsSync(postFile)) continue;
    let p;
    try {
      p = lerPost(path.join(saida, d), { raiz, video });
    } catch {
      continue;
    }
    if (!p.agendar || /^(agendado|postado)/i.test(p.status)) continue;
    let dt = null;
    const erros = validar(p, { raiz, semCredito });
    try {
      dt = lerAgenda(p.agendar);
      if (dt.getTime() < agora + agendarMinMinutos * 60000) erros.push('horário no passado (ou perto demais)');
      else if (dt.getTime() > agora + 10 * 86400000) erros.push('mais de 10 dias à frente (o TikTok não aceita ainda)');
    } catch (e) {
      erros.push(e.message);
    }
    itens.push({ ...p, dt, erros });
  }
  return itens.sort((a, b) => (a.dt?.getTime() || 0) - (b.dt?.getTime() || 0));
}
