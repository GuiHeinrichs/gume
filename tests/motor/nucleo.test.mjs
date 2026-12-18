import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  ErroCancelado, ErroMotor, contexto, criarContexto, entrada, falhar, fmtNum, fmtTime, median, parseArgs,
  parseSubs, parseTime, rel, run, slugify,
} from '../../engine/nucleo/index.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-nucleo-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('tempo e formatação', () => {
  it('lê tempo em h:mm:ss, mm:ss e número', () => {
    expect(parseTime('1:02:03')).toBe(3723);
    expect(parseTime('2:05')).toBe(125);
    expect(parseTime(90)).toBe(90);
    expect(parseTime(true)).toBeNaN();
    expect(parseTime(undefined)).toBeNaN();
  });

  it('formata tempo sem a hora quando ela é zero', () => {
    expect(fmtTime(3723)).toBe('1:02:03');
    expect(fmtTime(65)).toBe('1:05');
    expect(fmtTime(-3)).toBe('0:00');
  });

  it('abrevia números grandes', () => {
    expect(fmtNum(1500)).toBe('1.5k');
    expect(fmtNum(2_500_000)).toBe('2.5M');
    expect(fmtNum(42)).toBe('42');
    expect(fmtNum(null)).toBe('-');
  });

  it('gera nome de pasta sem acento nem símbolo', () => {
    expect(slugify('Ação Rápida! GTA 6')).toBe('acao-rapida-gta-6');
    expect(slugify('')).toBe('corte');
    expect(slugify('x'.repeat(80))).toHaveLength(48);
  });

  it('calcula mediana ignorando vazios', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([5, null, NaN])).toBe(5);
    expect(median([])).toBeNull();
  });
});

describe('parseArgs', () => {
  it('separa posicionais, opções com valor e opções sem valor', () => {
    expect(parseArgs(['a', '--x', '1', '--flag', '--y', 'b', 'c'])).toEqual({ _: ['a', 'c'], x: '1', flag: true, y: 'b' });
  });
});

describe('parseSubs', () => {
  it('lê .srt e distribui as palavras no tempo da fala', () => {
    const f = path.join(tmp, 'a.srt');
    fs.writeFileSync(f, '1\n00:00:01,000 --> 00:00:03,000\nOlá mundo\n\n2\n00:01:00,500 --> 00:01:02,500\n<i>Tchau</i>\n');
    const { lines, words } = parseSubs(f);
    expect(lines).toEqual([
      { start: 1, end: 3, text: 'Olá mundo' },
      { start: 60.5, end: 62.5, text: 'Tchau' },
    ]);
    expect(words.map((w) => [w.w, w.t, w.e])).toEqual([['Olá', 1, 3], ['mundo', 2, 3], ['Tchau', 60.5, 62.5]]);
    expect(words.every((w) => w.even)).toBe(true);
  });

  it('lê .json3 com tempo por palavra e junta pedaços da mesma palavra', () => {
    const f = path.join(tmp, 'b.json3');
    fs.writeFileSync(f, JSON.stringify({
      events: [
        { tStartMs: 2000, dDurationMs: 1500, segs: [{ utf8: 'pa', tOffsetMs: 0 }, { utf8: 'trulha', tOffsetMs: 200 }, { utf8: ' chegou', tOffsetMs: 700 }] },
      ],
    }));
    const { lines, words } = parseSubs(f);
    expect(lines).toEqual([{ start: 2, end: 3.5, text: 'patrulha chegou' }]);
    expect(words).toEqual([{ t: 2, w: 'patrulha', c: 0 }, { t: 2.7, w: 'chegou', c: 0 }]);
  });

  it('devolve vazio quando o arquivo não existe', () => {
    expect(parseSubs(path.join(tmp, 'nao-existe.srt'))).toEqual({ lines: [], words: [] });
  });
});

describe('contexto', () => {
  const ctx = criarContexto({ raiz: tmp, base: tmp });

  it('preenche dados e saída a partir da raiz', () => {
    expect(ctx.dados).toBe(path.join(tmp, 'data'));
    expect(ctx.saida).toBe(path.join(tmp, 'output'));
  });

  it('fica visível para o núcleo dentro de uma entrada, e só dentro dela', async () => {
    const e = entrada(async function ler() {
      await new Promise((r) => setTimeout(r, 5));
      return { raiz: contexto().raiz, relativo: rel(path.join(tmp, 'x', 'y.txt')) };
    });
    expect(await e({}, ctx)).toEqual({ raiz: tmp, relativo: path.join('x', 'y.txt') });
    expect(() => contexto()).toThrow(/fora de um contexto/);
    expect(contexto({ opcional: true })).toBeNull();
  });

  it('não mistura contextos de chamadas simultâneas', async () => {
    const e = entrada(async function quem(espera) {
      await new Promise((r) => setTimeout(r, espera));
      return contexto().raiz;
    });
    const [a, b] = await Promise.all([e(20, criarContexto({ raiz: 'A' })), e(5, criarContexto({ raiz: 'B' }))]);
    expect([a, b]).toEqual(['A', 'B']);
  });

  it('falhar lança ErroMotor com código de saída', () => {
    expect(() => falhar('deu ruim', 3)).toThrow(ErroMotor);
    try {
      falhar('deu ruim', 3);
    } catch (e) {
      expect(e.message).toBe('deu ruim');
      expect(e.codigo).toBe(3);
    }
  });

  it('cancela a ferramenta em execução quando o sinal dispara', async () => {
    const ac = new AbortController();
    const e = entrada(async function demorado() {
      return run(process.execPath, ['-e', 'setTimeout(() => {}, 20000)']);
    });
    const t0 = Date.now();
    setTimeout(() => ac.abort(), 150);
    await expect(e({}, criarContexto({ raiz: tmp, sinal: ac.signal }))).rejects.toThrow(ErroCancelado);
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it('repassa a saída ao vivo da ferramenta para o eco do contexto', async () => {
    const eco = [];
    const e = entrada(async function barulhento() {
      return run(process.execPath, ['-e', 'process.stderr.write("andamento"); process.stdout.write("fim")'], { live: true });
    });
    const r = await e({}, criarContexto({ raiz: tmp, eco: (d) => eco.push(String(d)) }));
    expect(r).toMatchObject({ code: 0, stdout: 'fim', stderr: 'andamento' });
    expect(eco.join('')).toBe('andamento');
  });
});

describe('diagnóstico', () => {
  it('aponta ambiente sem caminho e caminho que não existe, sem lançar erro', async () => {
    const { diagnostico } = await import('../../engine/nucleo/diagnostico.mjs');
    const config = { whisper: { python: path.join(tmp, 'nao-existe.exe') }, publicar: { chrome: process.execPath } };
    const { itens } = await diagnostico({}, criarContexto({ raiz: tmp, config }));
    const por = Object.fromEntries(itens.map((i) => [i.nome, i]));
    expect(itens.map((i) => i.nome)).toEqual(['ffmpeg', 'ffprobe', 'yt-dlp', 'Whisper', 'Dublagem', 'Chrome']);
    expect(por.Whisper.problema).toMatch(/não existe/);
    expect(por.Dublagem).toMatchObject({ caminho: null, problema: 'Sem caminho nos ajustes.' });
    expect(por.Chrome).toMatchObject({ caminho: process.execPath, problema: null });
  });
});
