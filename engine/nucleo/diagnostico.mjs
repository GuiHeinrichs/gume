// Confere se as ferramentas externas de que o motor depende estão ao alcance.
import fs from 'node:fs';
import { entrada } from './contexto.mjs';
import { findBin, run } from './index.mjs';
import { acharChrome } from './navegador.mjs';

const BINARIOS = [
  ['ffmpeg', 'Renderiza os cortes'],
  ['ffprobe', 'Lê duração e resolução dos vídeos'],
  ['yt-dlp', 'Baixa vídeos e dados do radar'],
];

export const diagnostico = entrada(async function diagnostico(_params, ctx) {
  const itens = [];
  for (const [nome, uso] of BINARIOS) {
    try {
      itens.push({ nome, uso, caminho: findBin(nome), problema: null, opcional: false, instalavel: true });
    } catch (e) {
      itens.push({ nome, uso, caminho: null, problema: e.message, opcional: false, instalavel: true });
    }
  }

  const ambientes = [
    ['Whisper', 'Transcreve o áudio', ctx.config.whisper?.python, false],
    ['Dublagem', 'Separa voz e fundo e gera a voz pt-BR', ctx.config.dublagem?.python, true],
    ['Chrome', 'Publica no TikTok', acharChrome() || ctx.config.publicar?.chrome, false],
  ];
  for (const [nome, uso, caminho, opcional] of ambientes) {
    const extra = { opcional, instalavel: !opcional };
    if (!caminho) itens.push({ nome, uso, caminho: null, problema: 'Sem caminho nos ajustes.', ...extra });
    else if (!fs.existsSync(caminho)) itens.push({ nome, uso, caminho, problema: 'O caminho dos ajustes não existe.', ...extra });
    else itens.push({ nome, uso, caminho, problema: null, ...extra });
  }
  return { itens };
});

// A placa de vídeo consegue codificar (NVENC)? Codifica meio segundo de cor lisa para saber.
// Ter o codificador no ffmpeg não basta: sem placa NVIDIA ele existe e falha ao abrir.
export const testarGpu = entrada(async function testarGpu() {
  try {
    const r = await run(findBin('ffmpeg'), ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=640x360:d=0.5', '-c:v', 'h264_nvenc', '-f', 'null', '-']);
    return { disponivel: r.code === 0 };
  } catch {
    return { disponivel: false };
  }
});
