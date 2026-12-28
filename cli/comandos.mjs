// A linha de comando do Gume: lê os argumentos, monta o contexto e chama o motor (engine/).
// Resultado em stdout, andamento e avisos em stderr. Com --json, stdout traz só o JSON.
// Não publica nada: isso continua no app.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { cortar } from '../engine/corte/index.mjs';
import { momentos } from '../engine/momentos/index.mjs';
import { criarContexto, ErroCancelado, ErroMotor, falhar, fmtNum, fmtTime, isUrl, parseTime } from '../engine/nucleo/index.mjs';
import { comPadroes } from '../engine/nucleo/config-padrao.mjs';
import { diagnostico } from '../engine/nucleo/diagnostico.mjs';
import { instalarFerramentas } from '../engine/nucleo/instalar.mjs';
import { radar } from '../engine/radar/index.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FERRAMENTAS = ['ffmpeg', 'ffprobe', 'yt-dlp', 'Whisper'];

const texto = { type: 'string' };
const liga = { type: 'boolean' };
const COMUNS = { json: liga, help: { type: 'boolean', short: 'h' } };

// ---------- pasta e ajustes da CLI ----------
export function pastaDaCli(env = process.env) {
  if (env.GUME_CLI_HOME) return path.resolve(env.GUME_CLI_HOME);
  if (env.LOCALAPPDATA) return path.join(env.LOCALAPPDATA, 'Gume', 'cli');
  return path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'gume');
}

const arquivoDeConfig = () => path.join(pastaDaCli(), 'config.json');

function lerConfig() {
  const arquivo = arquivoDeConfig();
  if (!fs.existsSync(arquivo)) return {};
  try {
    return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  } catch (e) {
    return falhar(`Não consegui ler ${arquivo}: ${e.message}`);
  }
}

function gravarConfig(config) {
  fs.mkdirSync(pastaDaCli(), { recursive: true });
  fs.writeFileSync(arquivoDeConfig(), JSON.stringify(config, null, 2) + '\n');
}

// ---------- comandos ----------
export function lerNumero(valores, nome) {
  if (valores[nome] === undefined) return;
  if (!/^\d+(\.\d+)?$/.test(valores[nome])) falhar(`--${nome} precisa ser um número (recebi "${valores[nome]}").`);
}

const umaFonte = (posicionais) => {
  if (posicionais.length !== 1) falhar('Passe um link ou um arquivo de vídeo. Se o caminho tem espaço, use aspas.');
  return posicionais[0];
};

export const lista = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);

// Dois cortes do mesmo vídeo não podem cair na mesma pasta: sem nome nem gancho, o tempo entra no nome.
export function nomePadrao(fonte, inicio) {
  let base = path.parse(fonte).name;
  if (isUrl(fonte)) {
    const u = new URL(fonte);
    base = u.searchParams.get('v') || u.pathname.split('/').filter(Boolean).pop() || u.hostname;
  }
  return `${base.slice(0, 36)}-${inicio.replace(/[:.]/g, '-')}`;
}

// Só para mostrar o comando pronto. Aspas duplas funcionam no PowerShell, no cmd e no bash.
const aspas = (s) => (/^[\w:./\\-]+$/.test(s) ? s : `"${s}"`);

const COMANDOS = {
  instalar: {
    resumo: 'Instala o que falta: ffmpeg, yt-dlp e Whisper',
    uso: 'gume instalar [--conferir] [--sem-whisper] [--pasta D:\\Gume\\cli]',
    ajuda: `  --conferir      só mostra o que está instalado, sem mudar nada
  --sem-whisper   não instala o Whisper (com placa NVIDIA, ele baixa mais de 1 GB)
  --pasta PASTA   onde instalar o Whisper, que ocupa até 4 GB com o modelo

A instalação automática funciona no Windows, pelo winget.`,
    opcoes: { conferir: liga, 'sem-whisper': liga, pasta: texto },
    async rodar({ valores, posicionais, ctx, config }) {
      if (posicionais.length) falhar('O comando instalar não recebe argumentos.');
      const so = valores['sem-whisper'] ? FERRAMENTAS.filter((n) => n !== 'Whisper') : FERRAMENTAS;
      let feito = { instaladas: [], falhas: [], whisper: null };
      if (!valores.conferir) {
        feito = await instalarFerramentas({ pasta: path.resolve(valores.pasta || path.join(pastaDaCli(), 'ferramentas')), so }, ctx);
        if (feito.whisper) {
          config.whisper = { ...config.whisper, ...feito.whisper };
          gravarConfig(config);
          ctx.config = comPadroes(config);
        } else if (valores.pasta && config.whisper?.home && fs.existsSync(config.whisper.python || '')) {
          ctx.aviso(`O Whisper já está em ${config.whisper.home}. Para mudar de lugar, apague essa pasta e rode de novo.`);
        }
      }
      const itens = (await diagnostico({}, ctx)).itens
        .filter((i) => FERRAMENTAS.includes(i.nome))
        .map(({ nome, uso, caminho, problema }) => ({ nome, uso, caminho, ok: !problema }));
      for (const i of itens) ctx.log(`${i.ok ? 'ok    ' : 'falta '} ${i.nome.padEnd(8)} ${i.ok ? i.caminho : i.uso}`);
      for (const f of feito.falhas) ctx.aviso(`${f.nome}: ${f.mensagem}`);
      return { ferramentas: itens, instaladas: feito.instaladas, falhas: feito.falhas, codigoSaida: feito.falhas.length ? 1 : 0 };
    },
  },

  momentos: {
    resumo: 'Lista os melhores trechos de um vídeo longo',
    uso: 'gume momentos <link|arquivo> [opções]',
    ajuda: `  --audio         baixa o áudio do link e usa os picos de volume (em arquivo, já é o padrão)
  --chat          usa o replay do chat (lives do YouTube)
  --whisper       transcreve a fala quando não há legenda
  --subs ARQ      usa esta legenda (.srt, .vtt ou .json3; só com arquivo)
  --lang pt       idioma da legenda
  --max 12        quantos trechos mostrar
  --pre 20        segundos antes do pico
  --post 15       segundos depois do pico`,
    opcoes: { audio: liga, chat: liga, whisper: liga, subs: texto, lang: texto, max: texto, pre: texto, post: texto },
    async rodar({ valores, posicionais, ctx }) {
      const fonte = umaFonte(posicionais);
      for (const n of ['max', 'pre', 'post']) lerNumero(valores, n);
      if (valores.subs && !fs.existsSync(valores.subs)) falhar(`Legenda não encontrada: ${valores.subs}`);
      const r = await momentos({ ...valores, _: [fonte] }, { ...ctx, log: () => {} });
      ctx.log(`${r.titulo} (${fmtTime(r.duracao)})`);
      ctx.log(`Sinais: ${r.sinais.join(', ') || 'nenhum'}\n`);
      r.candidatos.forEach((c, i) => {
        ctx.log(`${String(i + 1).padStart(2)}. ${fmtTime(c.start)} a ${fmtTime(c.end)}  força ${c.score.toFixed(2)}  ${c.sinais.join(', ')}`);
        const fala = [c.capitulo && `[${c.capitulo}]`, c.trecho].filter(Boolean).join(' ').slice(0, 140);
        if (fala) ctx.log(`    ${fala}`);
      });
      if (!r.candidatos.length) ctx.log('Nenhum trecho se destacou.');
      for (const n of r.notas) ctx.aviso(`Nota: ${n}`);
      const [c] = r.candidatos;
      if (c) ctx.log(`\nPara cortar o primeiro:\n  gume cortar ${aspas(fonte)} --start ${fmtTime(c.start)} --end ${fmtTime(c.end)}`);
      return r;
    },
  },

  cortar: {
    resumo: 'Gera o vertical 9:16 com legenda',
    uso: 'gume cortar <link|arquivo> --start 1:54 --end 2:26 [opções]',
    ajuda: `  --start, --end  começo e fim do trecho (segundos, mm:ss ou h:mm:ss)
  --trechos LISTA vários trechos emendados: "1:00-1:10,1:25-1:40"
  --hook TEXTO    gancho escrito na tela
  --hook-secs N   segundos de gancho (padrão: o corte todo)
  --layout NOME   auto, blur, crop, fit ou split (webcam em cima, jogo embaixo)
  --cam x,y,l,a   posição da webcam, para o split (medida num quadro de 1920x1080)
  --x 0.5         no crop, qual parte da largura mostrar (0 a 1)
  --game-x 0.5    no split, qual parte do jogo mostrar (0 a 1)
  --zoom 1.2      no blur, amplia o vídeo do meio
  --whisper       transcreve o trecho com o Whisper
  --subs X        auto, none ou um arquivo de legenda do vídeo original
  --lang pt       idioma da legenda
  --sem-humor     sem zoom nas reações e sem emoji
  --gpu           renderiza na placa NVIDIA
  --name NOME     nome da pasta do corte
  --saida PASTA   onde salvar (padrão: gume-cortes, na pasta atual)`,
    opcoes: {
      start: texto, end: texto, trechos: texto, hook: texto, 'hook-secs': texto, layout: texto, cam: texto, x: texto, 'game-x': texto,
      zoom: texto, whisper: liga, subs: texto, lang: texto, 'sem-humor': liga, gpu: liga, name: texto, saida: texto,
    },
    async rodar({ valores, posicionais, ctx }) {
      const fonte = umaFonte(posicionais);
      const { saida, ...args } = valores;
      if (args.trechos ? args.start || args.end : !(args.start && args.end)) falhar('Diga o trecho com --start e --end, ou vários com --trechos "1:00-1:10,1:25-1:40".');
      const pares = args.trechos ? args.trechos.split(',').map((t) => t.split('-')) : [[args.start, args.end]];
      for (const [a, b, sobra] of pares) {
        if (sobra !== undefined || !(parseTime(a) >= 0) || !(parseTime(b) > parseTime(a))) falhar(`Trecho inválido: ${a} a ${b ?? '?'}. O fim vem depois do começo, como em --start 1:54 --end 2:26.`);
      }
      for (const n of ['hook-secs', 'x', 'game-x', 'zoom']) lerNumero(args, n);
      if (args.layout === 'split' && !/^\d+(,\d+){3}$/.test(args.cam || '')) falhar('O layout split precisa de --cam x,y,largura,altura (a webcam num quadro de 1920x1080).');
      if (args.subs && !['auto', 'none'].includes(args.subs) && !fs.existsSync(args.subs)) falhar(`Legenda não encontrada: ${args.subs}`);
      if (!args.name && !args.hook) args.name = nomePadrao(fonte, pares[0][0].trim());
      const r = await cortar({ ...args, _: [fonte] }, { ...ctx, saida: path.resolve(saida || 'gume-cortes'), log: () => {} });
      ctx.log(`Corte pronto: ${r.arquivo}`);
      ctx.log(`Prévia:       ${r.previa}`);
      ctx.log(`${Math.round(r.dur)} s, layout ${r.layout}, legenda: ${r.legenda}`);
      if (!r.blocos && args.subs !== 'none') ctx.aviso('O corte saiu sem legenda. Para transcrever a fala, use --whisper.');
      return r;
    },
  },

  radar: {
    resumo: 'Mostra o que está subindo no YouTube Shorts e no TikTok',
    uso: 'gume radar --query "minecraft" [opções]',
    ajuda: `  --query A,B         buscas no YouTube
  --hashtags A,B      hashtags do YouTube Shorts
  --yt-channels A,B   canais do YouTube
  --tiktok-users A,B  perfis do TikTok
  --days 7            idade máxima dos vídeos, em dias
  --show 15           quantos mostrar
  --vertical          só vídeos verticais

Passe pelo menos uma fonte.`,
    opcoes: { query: texto, hashtags: texto, 'yt-channels': texto, 'tiktok-users': texto, days: texto, show: texto, vertical: liga },
    async rodar({ valores, posicionais, ctx }) {
      if (posicionais.length) falhar('O radar não recebe argumentos soltos. Use --query "seu tema".');
      for (const n of ['days', 'show']) lerNumero(valores, n);
      const { query, hashtags, 'yt-channels': canais, 'tiktok-users': perfis, ...args } = valores;
      const fontes = {
        youtube_queries: lista(query || ''),
        youtube_hashtags: lista(hashtags || '').map((h) => h.replace(/^#/, '')),
        youtube_channels: lista(canais || ''),
        tiktok_users: lista(perfis || ''),
      };
      if (!Object.values(fontes).some((f) => f.length)) falhar('Diga o que procurar. Exemplo: gume radar --query "minecraft"');
      const config = { ...ctx.config, radar: { ...ctx.config.radar, ...fontes } };
      const r = await radar({ ...args, _: [] }, { ...ctx, config, log: () => {} });
      r.videos.slice(0, Number(args.show ?? 15)).forEach((v, i) => {
        ctx.log(`${String(i + 1).padStart(2)}. ${v.title.replace(/\s+/g, ' ').trim().slice(0, 80)}`);
        ctx.log(`    ${v.channel}  ${fmtNum(v.views)} views, ${fmtNum(v.vph)} por hora`);
        ctx.log(`    ${v.url}`);
      });
      if (!r.videos.length) ctx.log('Nenhum vídeo dentro do período. Tente outra busca ou um --days maior.');
      return r;
    },
  },
};

// ---------- ajuda ----------
const versao = () => JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8')).version;

function ajudaGeral() {
  const linhas = Object.entries(COMANDOS).map(([nome, c]) => `  ${nome.padEnd(10)} ${c.resumo}`);
  return `Gume ${versao()}: do vídeo longo ao corte vertical, no seu PC.

Uso: gume <comando> [opções]

${linhas.join('\n')}

Todo comando aceita --json (resultado para scripts e agentes) e --help.
Ajustes: ${arquivoDeConfig()}`;
}

const ajudaDe = (c) => `${c.resumo}.\n\nUso: ${c.uso}\n\n${c.ajuda}\n  --json          resultado em JSON\n`;

function lerArgumentos(comando, argv) {
  try {
    const r = parseArgs({ args: argv, options: { ...comando.opcoes, ...COMUNS }, allowPositionals: true });
    return { valores: { ...r.values }, posicionais: r.positionals };
  } catch (e) {
    if (!String(e.code).startsWith('ERR_PARSE_ARGS')) throw e;
    const opcao = /'(-[^' ]*)/.exec(e.message)?.[1];
    return falhar(e.code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION' ? `Opção desconhecida: ${opcao}.` : `Valor ausente ou inválido em ${opcao || 'uma opção'}.`);
  }
}

// Andamento em stderr: uma linha que se atualiza no terminal; fora dele, uma linha por etapa.
function criarAndamento(saida) {
  let aberta = false;
  let ultima = '';
  const limpar = () => {
    if (aberta) saida.write('\r\x1b[K');
    aberta = false;
  };
  return {
    limpar,
    progresso(fracao, etapa = '') {
      if (saida.isTTY) {
        saida.write(`\r\x1b[K${etapa}${fracao == null ? '...' : ` ${Math.round(fracao * 100)}%`}`);
        aberta = true;
      } else if (etapa !== ultima) saida.write(`${etapa}...\n`);
      ultima = etapa;
    },
  };
}

// Devolve o código de saída: 0 certo, 1 falhou, 2 comando desconhecido, 130 cancelado.
export async function main(argv, { out = process.stdout, err = process.stderr } = {}) {
  const [nome, ...resto] = argv;
  if (!nome || nome === '--help' || nome === '-h' || nome === 'ajuda') {
    out.write(ajudaGeral() + '\n');
    return 0;
  }
  if (nome === '--version' || nome === '-v') {
    out.write(versao() + '\n');
    return 0;
  }
  if (!Object.hasOwn(COMANDOS, nome)) {
    err.write(`Comando desconhecido: ${nome}. Veja a lista com: gume --help\n`);
    return 2;
  }

  const comando = COMANDOS[nome];
  const json = resto.includes('--json');
  const andamento = criarAndamento(err);
  const controle = new AbortController();
  const aoInterromper = () => controle.abort();
  process.once('SIGINT', aoInterromper);
  try {
    const { valores, posicionais } = lerArgumentos(comando, resto);
    if (valores.help) {
      out.write(ajudaDe(comando));
      return 0;
    }
    delete valores.json;
    const config = lerConfig();
    const ctx = criarContexto({
      raiz: RAIZ,
      dados: path.join(pastaDaCli(), 'dados'),
      config: comPadroes(config),
      base: process.cwd(),
      argv: resto,
      comoInstalar: 'com "gume instalar"',
      sinal: controle.signal,
      log: (m) => {
        andamento.limpar();
        if (!json) out.write(m + '\n');
      },
      aviso: (m) => {
        andamento.limpar();
        err.write(m + '\n');
      },
      progresso: andamento.progresso,
    });
    const { codigoSaida = 0, ...resultado } = await comando.rodar({ valores, posicionais, ctx, config });
    andamento.limpar();
    if (json) out.write(JSON.stringify(resultado, null, 2) + '\n');
    return codigoSaida;
  } catch (e) {
    andamento.limpar();
    if (e instanceof ErroCancelado || controle.signal.aborted) {
      err.write('Cancelado.\n');
      return 130;
    }
    if (json) out.write(JSON.stringify({ erro: e.message }) + '\n');
    err.write(`${process.env.GUME_DEBUG ? e.stack : e.message}\n`);
    return e instanceof ErroMotor ? e.codigo : 1;
  } finally {
    process.off('SIGINT', aoInterromper);
  }
}
