// Protocolo gume-media: é por ele que a interface mostra arquivos do disco (miniaturas, vídeo da
// fonte, prévia, corte pronto). Nunca serve um caminho qualquer: quem registra o protocolo diz, para
// cada endereço, qual arquivo conhecido ele representa.
//   gume-media://corte/<id>/previa.jpg     gume-media://corte/<id>/corte.mp4
//   gume-media://previa/<id>/corte.mp4     gume-media://fonte/<id>/video
//   gume-media://quadro/<fonte>/<nome>.jpg
import { protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';

const ESQUEMA = 'gume-media';

const TIPOS: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

/** Precisa rodar antes de o app ficar pronto. */
export function declararMidia(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: ESQUEMA, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
  ]);
}

/** Lê o cabeçalho Range ("bytes=a-b", "bytes=a-", "bytes=-n"). null = pedido sem faixa; false = faixa impossível. */
export function lerFaixa(cabecalho: string | null, tamanho: number): { inicio: number; fim: number } | null | false {
  if (!cabecalho) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(cabecalho.trim());
  if (!m || (!m[1] && !m[2])) return null;
  let inicio: number;
  let fim = tamanho - 1;
  if (m[1]) {
    inicio = Number(m[1]);
    if (m[2]) fim = Math.min(Number(m[2]), fim);
  } else {
    inicio = Math.max(0, tamanho - Number(m[2]));
  }
  if (inicio > fim || inicio >= tamanho) return false;
  return { inicio, fim };
}

/** Responde com o arquivo, inteiro ou só a faixa pedida: é o que deixa o vídeo pular no tempo. */
async function responder(arquivo: string, pedido: Request): Promise<Response> {
  const dados = await fs.promises.stat(arquivo).catch(() => null);
  if (!dados?.isFile()) return new Response(null, { status: 404 });
  const cabecalhos = new Headers({
    'Content-Type': TIPOS[path.extname(arquivo).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  const faixa = lerFaixa(pedido.headers.get('range'), dados.size);
  if (faixa === false) {
    cabecalhos.set('Content-Range', `bytes */${dados.size}`);
    return new Response(null, { status: 416, headers: cabecalhos });
  }
  const inicio = faixa?.inicio ?? 0;
  const fim = faixa?.fim ?? dados.size - 1;
  cabecalhos.set('Content-Length', String(Math.max(0, fim - inicio + 1)));
  if (faixa) cabecalhos.set('Content-Range', `bytes ${inicio}-${fim}/${dados.size}`);
  if (pedido.method === 'HEAD' || dados.size === 0) return new Response(null, { status: faixa ? 206 : 200, headers: cabecalhos });
  const corpo = Readable.toWeb(fs.createReadStream(arquivo, { start: inicio, end: fim })) as ReadableStream<Uint8Array>;
  return new Response(corpo, { status: faixa ? 206 : 200, headers: cabecalhos });
}

/**
 * `resolver(tipo, partes)` devolve o arquivo em disco de um endereço (tipo = "corte", "fonte"...;
 * partes = o resto do caminho), ou null se o endereço não corresponde a nada conhecido.
 */
export function servirMidia(resolver: (tipo: string, partes: string[]) => string | null): void {
  protocol.handle(ESQUEMA, async (pedido) => {
    try {
      const url = new URL(pedido.url);
      const partes = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      if (partes.some((p) => /[/\\]/.test(p) || p === '..' || p === '.')) return new Response(null, { status: 404 });
      const arquivo = resolver(url.hostname, partes);
      if (!arquivo) return new Response(null, { status: 404 });
      return await responder(arquivo, pedido);
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}
