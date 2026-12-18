import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

const raiz = path.dirname(fileURLToPath(import.meta.url));
const em = (...partes) => path.join(raiz, ...partes);

// A política de conteúdo entra só no app montado. Em desenvolvimento o Vite injeta scripts
// em linha para a recarga automática, que ela bloquearia.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  // capas dos posts da conta (tela Conta)
  "img-src 'self' data: gume-media: https://*.tiktokcdn.com https://*.tiktokcdn-us.com https://*.tiktok.com",
  "media-src 'self' gume-media:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const politicaDeConteudo = {
  name: 'gume:csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace('<!-- csp -->', `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
};

export default defineConfig({
  main: {
    build: { lib: { entry: em('app/main/index.ts') } },
  },
  preload: {
    build: { lib: { entry: em('app/preload/index.ts') } },
  },
  renderer: {
    root: em('app/renderer'),
    build: { rolldownOptions: { input: em('app/renderer/index.html') } },
    plugins: [react(), politicaDeConteudo],
  },
});
