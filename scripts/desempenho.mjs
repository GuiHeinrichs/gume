#!/usr/bin/env node
// Lê os números dos posts da conta no TikTok Studio (views, curtidas, comentários...), pelo Chrome do robô.
// Uso: node scripts/desempenho.mjs            → data/desempenho/<data>.json + tabela no terminal
//      node scripts/desempenho.mjs --bruto    → também salva as respostas cruas da API (para remapear)
// A lógica fica em engine/desempenho/index.mjs; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { desempenho } from '../engine/desempenho/index.mjs';

await executar(desempenho);
