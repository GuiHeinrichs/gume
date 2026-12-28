#!/usr/bin/env node
// Monta o pacote npm da linha de comando em dist/cli: só cli/, engine/ e os emojis, sem dependências.
// Não publica. Uso: npm run cli:pacote   (gera dist/cli/gume-<versão>.tgz)
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESTINO = path.join(RAIZ, 'dist', 'cli');
const app = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));

fs.rmSync(DESTINO, { recursive: true, force: true });
fs.mkdirSync(DESTINO, { recursive: true });
const filter = (origem) => !/__pycache__|\.pyc$/.test(origem);
for (const p of ['cli', 'engine', 'assets/emoji']) fs.cpSync(path.join(RAIZ, p), path.join(DESTINO, p), { recursive: true, filter });
fs.renameSync(path.join(DESTINO, 'cli', 'README.md'), path.join(DESTINO, 'README.md'));
fs.copyFileSync(path.join(RAIZ, 'LICENSE'), path.join(DESTINO, 'LICENSE'));

const pacote = {
  name: 'gume',
  version: app.version,
  description: 'Acha os melhores momentos de um vídeo longo e monta o corte vertical 9:16 com legenda, pelo terminal.',
  keywords: ['tiktok', 'shorts', 'clips', 'cortes', 'ffmpeg', 'yt-dlp', 'whisper', 'cli'],
  license: app.license,
  homepage: app.homepage,
  repository: app.repository,
  bugs: app.bugs,
  type: 'module',
  bin: { gume: 'cli/gume.mjs' },
  engines: { node: '>=24' },
};
fs.writeFileSync(path.join(DESTINO, 'package.json'), JSON.stringify(pacote, null, 2) + '\n');
execSync('npm pack', { cwd: DESTINO, stdio: 'inherit' });
