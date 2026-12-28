import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { criarContexto, entrada } from '../../engine/nucleo/index.mjs';
import { diagnostico } from '../../engine/nucleo/diagnostico.mjs';
import { conferirEspaco, instalarFerramentas } from '../../engine/nucleo/instalar.mjs';
import { acharChrome, cfgPublicar } from '../../engine/nucleo/navegador.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-ferramentas-'));
afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const noContexto = (config, fn) => entrada(async function testar() {
  return fn();
})({}, criarContexto({ raiz: tmp, config }));

describe('Chrome de publicação', () => {
  it('sem ajuste, acha o Chrome instalado e guarda a sessão fora da pasta de trabalho', async () => {
    const exe = path.join(tmp, 'Google', 'Chrome', 'Application', 'chrome.exe');
    fs.mkdirSync(path.dirname(exe), { recursive: true });
    fs.writeFileSync(exe, '');
    vi.stubEnv('ProgramFiles', path.join(tmp, 'vazio'));
    vi.stubEnv('ProgramFiles(x86)', path.join(tmp, 'vazio'));
    vi.stubEnv('LOCALAPPDATA', tmp);
    expect(await noContexto({}, acharChrome)).toBe(exe);
    expect(await noContexto({}, cfgPublicar)).toMatchObject({ chrome: exe, perfil: path.join(tmp, 'Gume', 'chrome-tiktok') });
    // o que a pessoa escolheu vale; um caminho que não existe mais cai no Chrome instalado
    expect(await noContexto({ publicar: { chrome: process.execPath, perfil: 'D:\\perfil' } }, cfgPublicar)).toMatchObject({ chrome: process.execPath, perfil: 'D:\\perfil' });
    expect(await noContexto({ publicar: { chrome: 'X:\\nada.exe' } }, acharChrome)).toBe(exe);
    // sem Chrome nenhum, a mensagem de erro ainda diz qual caminho estava nos ajustes
    vi.stubEnv('LOCALAPPDATA', path.join(tmp, 'vazio'));
    expect(await noContexto({ publicar: { chrome: 'X:\\nada.exe' } }, cfgPublicar)).toMatchObject({ chrome: 'X:\\nada.exe' });
    vi.unstubAllEnvs();
  });
});

describe('diagnóstico e instalação', () => {
  it('a dublagem é opcional e não entra no "instalar o que falta"', async () => {
    const { itens } = await diagnostico({}, criarContexto({ raiz: tmp }));
    expect(itens.filter((i) => i.opcional).map((i) => i.nome)).toEqual(['Dublagem']);
    expect(itens.filter((i) => !i.instalavel).map((i) => i.nome)).toEqual(['Dublagem']);
  });

  it('não começa a instalar o Whisper sem espaço no disco', () => {
    const GB = 1024 ** 3;
    expect(() => conferirEspaco(tmp, true, 3.2 * GB)).toThrow('3,2 GB livres');
    expect(() => conferirEspaco(tmp, true, 6 * GB)).not.toThrow();
    expect(() => conferirEspaco(tmp, false, 3.2 * GB)).not.toThrow();
  });

  it.runIf(process.platform === 'win32')('com tudo no lugar, não instala nada', async () => {
    const node = process.execPath;
    const config = { ferramentas: { ffmpeg: node, ffprobe: node, 'yt-dlp': node }, whisper: { python: node }, publicar: { chrome: node } };
    const r = await instalarFerramentas({ pasta: path.join(tmp, 'ferramentas') }, criarContexto({ raiz: tmp, config }));
    expect(r).toEqual({ instaladas: [], falhas: [], whisper: null });
    expect(fs.existsSync(path.join(tmp, 'ferramentas'))).toBe(false);
  });
});
