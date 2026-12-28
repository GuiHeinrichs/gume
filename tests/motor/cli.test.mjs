// A linha de comando: argumentos, mensagens e o que vai para stdout e stderr. Sem rede.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { main, nomePadrao } from '../../cli/comandos.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-cli-'));
beforeAll(() => vi.stubEnv('GUME_CLI_HOME', tmp));
afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function rodar(...argv) {
  let out = '';
  let err = '';
  const codigo = await main(argv, { out: { write: (s) => (out += s) }, err: { write: (s) => (err += s) } });
  return { codigo, out, err };
}

describe('linha de comando', () => {
  it('sem comando mostra a ajuda; cada comando tem a sua', async () => {
    const geral = await rodar();
    expect(geral.codigo).toBe(0);
    for (const c of ['instalar', 'momentos', 'cortar', 'radar']) {
      expect(geral.out).toContain(c);
      expect(await rodar(c, '--help')).toMatchObject({ codigo: 0, err: '' });
    }
  });

  it('recusa comando, opção e trecho errados', async () => {
    expect((await rodar('publicar')).codigo).toBe(2);
    expect((await rodar('toString')).codigo).toBe(2);
    expect(await rodar('cortar', 'a.mp4', '--strat', '1')).toMatchObject({ codigo: 1, err: 'Opção desconhecida: --strat.\n' });
    for (const t of [['--start', '5'], ['--start', '5', '--end', '2'], ['--start', 'x', '--end', '9'], ['--trechos', '1-2-3'], ['--trechos', '7']]) {
      expect((await rodar('cortar', 'a.mp4', ...t)).codigo, t.join(' ')).toBe(1);
    }
    expect((await rodar('momentos', 'a.mp4', '--max', 'dez')).err).toContain('--max');
    expect((await rodar('radar')).err).toContain('--query');
  });

  it('com --json, o erro também sai em JSON no stdout', async () => {
    const r = await rodar('momentos', path.join(tmp, 'nada.mp4'), '--json');
    expect(r.codigo).toBe(1);
    expect(JSON.parse(r.out).erro).toContain('não encontrado');
  });

  it('dois trechos do mesmo vídeo não caem na mesma pasta', () => {
    const url = 'https://www.youtube.com/watch?v=abc123';
    expect(nomePadrao(url, '1:54')).toBe('abc123-1-54');
    expect(nomePadrao(url, '2:10')).not.toBe(nomePadrao(url, '1:54'));
    expect(nomePadrao('C:/videos/live.mp4', '90')).toBe('live-90');
  });

  it('abre só com o Node, sem as dependências do app', () => {
    const pasta = path.join(tmp, 'pacote');
    const raiz = path.resolve(import.meta.dirname, '..', '..');
    for (const p of ['cli', 'engine', 'package.json']) fs.cpSync(path.join(raiz, p), path.join(pasta, p), { recursive: true });
    expect(execFileSync(process.execPath, [path.join(pasta, 'cli', 'gume.mjs'), '--version'], { encoding: 'utf8' }).trim()).toMatch(/^\d+\.\d+\.\d+$/);
    const r = spawnSync(process.execPath, [path.join(pasta, 'cli', 'gume.mjs'), 'radar'], { encoding: 'utf8' });
    expect([r.status, r.stdout]).toEqual([1, '']);
  });
});
