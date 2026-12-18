// Entradas do editor de corte do app. O app manda dados estruturados (trechos em segundos, câmera,
// legenda escolhida) e daqui eles viram os argumentos do cortador, o mesmo da linha de comando.
import fs from 'node:fs';
import path from 'node:path';
import { entrada, falhar, run, findBin, probe, ensureDir } from '../nucleo/index.mjs';
import { cortar, transcreverTrecho } from '../corte/index.mjs';
import { clipSrt } from '../corte/legendas.mjs';
import { whisperAvailable } from '../nucleo/whisper.mjs';
import { montarPostMd } from '../publicar/post.mjs';

// params: { caminho } → dados do vídeo, ou erro se o arquivo não for um vídeo legível
export const sondarFonte = entrada(async function sondarFonte(params) {
  const caminho = path.resolve(String(params?.caminho || ''));
  if (!params?.caminho || !fs.existsSync(caminho) || !fs.statSync(caminho).isFile()) falhar('Arquivo não encontrado.');
  let pr;
  try {
    pr = await probe(caminho);
  } catch {
    pr = null;
  }
  if (!pr?.width || !pr.duration) falhar('Não consegui ler esse arquivo como vídeo.');
  return {
    caminho,
    titulo: path.parse(caminho).name,
    duracao: pr.duration,
    largura: pr.width,
    altura: pr.height,
    fps: pr.fps,
    temAudio: pr.hasAudio,
    tamanho: fs.statSync(caminho).size,
  };
});

// params: { caminho, t, destino, grade } → um quadro do vídeo, sempre com 1920 de largura (ou 1080 se for
// vertical): é o sistema de coordenadas da câmera. grade: desenha linhas a cada 10% (para a IA localizar a webcam).
export const tirarQuadro = entrada(async function tirarQuadro(params) {
  const caminho = path.resolve(String(params?.caminho || ''));
  const destino = path.resolve(String(params?.destino || ''));
  const t = Math.max(0, Number(params?.t) || 0);
  if (!fs.existsSync(caminho)) falhar('Arquivo não encontrado.');
  ensureDir(path.dirname(destino));
  const filtro = "scale='if(gte(iw,ih),1920,1080)':-2" + (params?.grade ? ',drawgrid=w=iw/10:h=ih/10:t=2:c=yellow@0.7' : '');
  const r = await run(findBin('ffmpeg'), ['-y', '-v', 'error', '-ss', String(t), '-i', caminho, '-frames:v', '1', '-vf', filtro, '-q:v', '3', destino]);
  if (r.code !== 0 || !fs.existsSync(destino)) falhar('Não consegui tirar o quadro:\n' + r.stderr.split('\n').slice(-4).join('\n'));
  const { width, height } = await probe(destino);
  return { arquivo: destino, largura: width, altura: height };
});

// Converte a edição do app nos argumentos do cortador.
export function argumentosDoCorte(p) {
  const trechos = (p.trechos || []).map(([a, b]) => `${Number(a)}-${Number(b)}`).join(',');
  const args = { _: [p.fonte], trechos, pasta: p.pasta, name: p.nome, 'sem-registro': true };
  if (p.rascunho) args.rascunho = true;
  if (p.gpu) args.gpu = true;
  if (p.layout && p.layout !== 'auto') args.layout = p.layout;
  if (p.cam) args.cam = p.cam;
  if (p.x != null) {
    args.x = p.x;
    args['game-x'] = p.x;
  }
  if (p.zoom) args.zoom = p.zoom;
  if (p.gancho) args.hook = p.gancho;
  if (p.ganchoSegundos) args['hook-secs'] = p.ganchoSegundos;
  if (p.ganchoPosicao === 'jogo') args['hook-pos'] = 'jogo';

  const legenda = p.legenda || { modo: 'nenhuma' };
  if (legenda.modo === 'transcrever') {
    args.whisper = true;
    if (p.cacheWhisper) args['cache-whisper'] = p.cacheWhisper;
  } else if (legenda.modo === 'arquivo' && legenda.arquivo) args.subs = legenda.arquivo;
  else if (legenda.modo === 'texto' && legenda.texto) args['subs-corte'] = path.join(p.pasta, 'legenda-editada.srt');
  else args.subs = 'none';

  const enfase = p.enfase || { modo: 'auto' };
  if (enfase.modo === 'nenhuma') {
    args.punch = 'none';
  } else if (enfase.modo === 'manual') {
    const pontos = [...(enfase.pontos || [])].sort((a, b) => a.t - b.t);
    args.punch = pontos.length ? pontos.map((x) => Number(x.t).toFixed(2)).join(',') : 'none';
    if (pontos.length) args.emojis = pontos.map((x) => x.emoji || 'none').join(',');
  }
  return args;
}

// params: fonte, pasta, nome, rascunho, trechos [[a, b]...], layout, cam "x,y,w,h", x, zoom, gancho,
// ganchoSegundos, legenda { modo, arquivo, texto }, enfase { modo, pontos }, gpu, cacheWhisper,
// post (só no render final): o que vai para o post.md, a ponte com a publicação.
export const renderizarCorte = entrada(async function renderizarCorte(params, ctx) {
  if (!params?.fonte || !params.pasta || !params.trechos?.length) falhar('Faltam a fonte, a pasta ou os trechos do corte.');
  ensureDir(params.pasta);
  const args = argumentosDoCorte(params);
  if (args['subs-corte']) fs.writeFileSync(args['subs-corte'], String(params.legenda.texto), 'utf8');

  const r = await cortar(args, ctx);
  const srtTexto = r.srt && fs.existsSync(r.srt) ? fs.readFileSync(r.srt, 'utf8') : '';
  if (!params.rascunho && params.post) {
    fs.writeFileSync(
      r.post,
      montarPostMd({ ...params.post, arquivo: r.arquivo, fonte: params.post.fonte || r.fonte, duracao: r.dur, layout: r.layout, comLegenda: r.blocos > 0 }),
      'utf8',
    );
  }
  return {
    pasta: r.pasta,
    arquivo: r.arquivo,
    previa: r.previa,
    layout: r.layout,
    duracao: r.dur,
    legenda: r.legenda,
    blocos: r.blocos,
    enfase: r.punches.map((t) => ({ t, emoji: r.emojis.find((e) => e.t === t)?.char || null })),
    srtTexto,
    mapa: r.mapa || null,
  };
});

// params: { video, destino, quadros } → uma folha com `quadros` quadros do vídeo pronto (prévia ou corte),
// lado a lado em duas fileiras, e o tempo de cada um. É o que o Revisor das regras olha. O primeiro quadro
// sai um pouco depois do começo, com o gancho já assentado na tela.
export const folhaDeQuadros = entrada(async function folhaDeQuadros(params) {
  const video = path.resolve(String(params?.video || ''));
  const destino = path.resolve(String(params?.destino || ''));
  if (!params?.video || !fs.existsSync(video)) falhar('Vídeo não encontrado.');
  const pr = await probe(video);
  if (!pr?.duration) falhar('Não consegui ler o vídeo.');
  const n = Math.min(8, Math.max(2, Math.round(Number(params?.quadros) || 6)));
  const inicio = Math.min(0.5, pr.duration / 4);
  const passo = (pr.duration - inicio) / n;
  const colunas = Math.ceil(n / 2);
  ensureDir(path.dirname(destino));
  const r = await run(findBin('ffmpeg'), [
    '-y', '-v', 'error', '-ss', String(inicio), '-i', video,
    '-vf', `fps=1/${passo.toFixed(4)},scale=360:-2,tile=${colunas}x2:padding=8:color=white`, '-frames:v', '1', '-q:v', '3', destino,
  ]);
  if (r.code !== 0 || !fs.existsSync(destino)) falhar('Não consegui tirar os quadros:\n' + r.stderr.split('\n').slice(-4).join('\n'));
  return { arquivo: destino, tempos: Array.from({ length: n }, (_, i) => Math.round((inicio + i * passo) * 10) / 10), colunas };
});

// params: { fonte, trechos [[a, b]...], pasta, cacheWhisper } → o que é dito nos trechos, em SRT com os
// tempos do corte. É a mesma transcrição que a prévia usa (e guarda), então uma aproveita a da outra.
export const falaDosTrechos = entrada(async function falaDosTrechos(params) {
  if (!whisperAvailable()) return { disponivel: false, srt: '' };
  const trechos = [...(params?.trechos || [])].sort((x, y) => x[0] - y[0]);
  if (!params?.fonte || !trechos.length) falhar('Faltam a fonte ou os trechos.');
  const inicio = trechos[0][0];
  const fim = trechos[trechos.length - 1][1];
  const { words } = await transcreverTrecho({
    input: path.resolve(String(params.fonte)),
    seek: inicio,
    span: fim - inicio,
    outDir: params.pasta,
    cache: params.cacheWhisper,
  });
  // leva as palavras para a linha do tempo do corte, descontando os pulos
  const noCorte = [];
  for (const w of words) {
    let acumulado = 0;
    for (const [a, b] of trechos) {
      const ini = a - inicio;
      const ate = b - inicio;
      if (w.t >= ini && w.t < ate) {
        noCorte.push({ ...w, t: acumulado + w.t - ini, e: w.e != null ? acumulado + Math.min(w.e, ate) - ini : undefined });
        break;
      }
      acumulado += b - a;
    }
  }
  return { disponivel: true, srt: clipSrt(noCorte.filter((w) => w.w && w.w.trim())) };
});
