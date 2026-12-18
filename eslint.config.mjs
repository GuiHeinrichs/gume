// Lint do motor, dos CLIs e dos testes (JavaScript). O app (TypeScript) é conferido pelo `tsc`.
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', 'out/', 'dist/', 'release/', 'data/', 'output/', 'app/', '.gume/'] },
  js.configs.recommended,
  {
    files: ['**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node },
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      // Estilo do código que veio dos scripts originais; não muda comportamento.
      'no-useless-assignment': 'off',
      'no-useless-escape': 'off',
      'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_' }],
    },
  },
  {
    // Trechos que rodam dentro de uma página (page.evaluate) usam os globais do navegador.
    files: ['engine/publicar/**/*.mjs', 'engine/desempenho/**/*.mjs', 'engine/conta/**/*.mjs', 'scripts/marca.mjs', 'engine/nucleo/navegador.mjs', 'tests/e2e/**/*.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // A página do projeto (GitHub Pages): script comum de navegador, sem módulos.
    files: ['docs/**/*.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'script', globals: globals.browser },
  },
];
