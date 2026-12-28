// Instala as ferramentas externas que faltam: ffmpeg, yt-dlp e Chrome pelo winget, e o Whisper num
// ambiente Python só dele, criado pelo uv (a pessoa não precisa ter Python nem mexer no do sistema).
import fs from 'node:fs';
import path from 'node:path';
import { entrada, falhar } from './contexto.mjs';
import { diagnostico } from './diagnostico.mjs';
import { ensureDir, ErroCancelado, findBin, run } from './index.mjs';
import { acharChrome } from './navegador.mjs';

const PYTHON = '3.12';
const PACOTES = {
  ffmpeg: { id: 'Gyan.FFmpeg', achar: () => findBin('ffmpeg') && findBin('ffprobe') },
  'yt-dlp': { id: 'yt-dlp.yt-dlp', achar: () => findBin('yt-dlp') },
  Chrome: { id: 'Google.Chrome', achar: () => acharChrome() },
  uv: { id: 'astral-sh.uv', achar: () => findBin('uv') },
};

const fimDe = (r) => `${r.stdout}\n${r.stderr}`.trim().split(/\r?\n/).filter((l) => l.trim()).slice(-3).join('\n');

function achado(nome) {
  try {
    return PACOTES[nome].achar() || null;
  } catch {
    return null;
  }
}

async function winget(id) {
  const args = [
    'install', '--id', id, '--exact', '--source', 'winget', '--silent',
    '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity',
  ];
  try {
    return await run('winget', args);
  } catch (e) {
    if (e?.code === 'ENOENT') falhar('O winget não está neste Windows. Instale o "Instalador de Aplicativo" pela Microsoft Store e tente de novo.');
    throw e;
  }
}

// O winget também sai com erro quando o pacote já estava instalado: o que vale é achar o programa depois.
async function instalarPacote(nome) {
  if (achado(nome)) return;
  const r = await winget(PACOTES[nome].id);
  if (!achado(nome)) falhar(`O winget não conseguiu instalar ${PACOTES[nome].id}.\n${fimDe(r)}`);
}

async function temNvidia() {
  try {
    return (await run('nvidia-smi', ['-L'])).code === 0;
  } catch (e) {
    if (e instanceof ErroCancelado) throw e;
    return false;
  }
}

const GB = 1024 ** 3;

// Ambiente + modelo, com folga: com as bibliotecas da NVIDIA o ambiente passa de 2 GB, e o modelo tem 1,6 GB.
export function conferirEspaco(pasta, gpu, livre = fs.statfsSync(pasta).bavail * fs.statfsSync(pasta).bsize) {
  const precisa = gpu ? 5 : 3;
  if (livre >= precisa * GB) return;
  falhar(`Pouco espaço em ${path.parse(path.resolve(pasta)).root}: o Whisper precisa de uns ${precisa} GB e há ${(livre / GB).toFixed(1).replace('.', ',')} GB livres. Libere espaço ou use uma pasta em outro disco.`);
}

// → { python, home }: o que vai para os ajustes do Whisper. O modelo é baixado na primeira transcrição.
async function instalarWhisper(home, ctx) {
  const python = path.join(home, 'venv', 'Scripts', 'python.exe');
  const importar = () => run(python, ['-c', 'import faster_whisper']);
  for (const sub of ['models', 'hf', 'tmp']) ensureDir(path.join(home, sub));
  if (fs.existsSync(python) && (await importar()).code === 0) return { python, home };

  const gpu = await temNvidia();
  conferirEspaco(home, gpu);
  ctx.progresso(null, 'Preparando o instalador do Python (uv)');
  await instalarPacote('uv');
  const uv = findBin('uv');
  const cache = path.join(home, 'uv-cache');
  // tudo dentro da pasta do Whisper: nada no PATH, no registro nem no disco do sistema
  const env = {
    ...process.env,
    UV_CACHE_DIR: cache,
    UV_PYTHON_INSTALL_DIR: path.join(home, 'python'),
    UV_PYTHON_INSTALL_BIN: '0',
    UV_PYTHON_INSTALL_REGISTRY: '0',
    UV_NO_CONFIG: '1',
  };
  ctx.progresso(null, `Baixando o Python ${PYTHON}`);
  let r = await run(uv, ['venv', '--clear', '--managed-python', '--python', PYTHON, path.join(home, 'venv')], { env });
  if (r.code !== 0) falhar(`Não consegui criar o ambiente Python.\n${fimDe(r)}`);

  ctx.progresso(null, gpu ? 'Baixando o Whisper e as bibliotecas da placa NVIDIA (mais de 1 GB)' : 'Baixando o Whisper');
  const pacotes = ['faster-whisper', ...(gpu ? ['nvidia-cublas-cu12', 'nvidia-cudnn-cu12>=9,<10'] : [])];
  r = await run(uv, ['pip', 'install', '--python', python, ...pacotes], { env });
  if (r.code !== 0) falhar(`Não consegui instalar o Whisper.\n${fimDe(r)}`);

  ctx.progresso(null, 'Conferindo o Whisper');
  r = await importar();
  if (r.code !== 0 && /DLL/i.test(r.stderr)) {
    // Windows recém-instalado pode não ter o Visual C++, que o Whisper usa
    await winget('Microsoft.VCRedist.2015+.x64');
    r = await importar();
  }
  if (r.code !== 0) falhar(`O Whisper foi instalado, mas não abriu.\n${fimDe(r)}`);
  fs.rmSync(cache, { recursive: true, force: true });
  return { python, home };
}

// params: { pasta, so } (pasta: onde fica o ambiente do Whisper; so: nomes a considerar, padrão todos)
// → { instaladas: [nome], falhas: [{ nome, mensagem }], whisper: { python, home } | null }
// Uma ferramenta que falha não impede as outras.
export const instalarFerramentas = entrada(async function instalarFerramentas(params, ctx) {
  if (process.platform !== 'win32') falhar('A instalação automática só funciona no Windows.');
  if (!params?.pasta) falhar('Falta a pasta das ferramentas.');
  const { itens } = await diagnostico({}, ctx);
  const faltam = [...new Set(itens.filter((i) => i.problema && i.instalavel).map((i) => (i.nome === 'ffprobe' ? 'ffmpeg' : i.nome)))]
    .filter((nome) => !params.so || params.so.includes(nome));

  const instaladas = [];
  const falhas = [];
  let whisper = null;
  for (const [n, nome] of faltam.entries()) {
    ctx.progresso(null, `Instalando ${nome} (${n + 1} de ${faltam.length})`);
    try {
      if (nome === 'Whisper') whisper = await instalarWhisper(path.join(path.resolve(params.pasta), 'whisper'), ctx);
      else await instalarPacote(nome);
      instaladas.push(nome);
    } catch (e) {
      if (e instanceof ErroCancelado || ctx.sinal?.aborted) throw e;
      falhas.push({ nome, mensagem: e.message });
    }
  }
  return { instaladas, falhas, whisper };
});
