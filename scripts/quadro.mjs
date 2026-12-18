#!/usr/bin/env node
// Extrai um quadro (sem redimensionar) com grade a cada 10%, para localizar webcam/HUD e definir --cam no cortar.
// Uso: node scripts/quadro.mjs <url|arquivo> <tempo>
// A lógica fica em engine/corte/quadro.mjs; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { quadro } from '../engine/corte/quadro.mjs';

await executar(quadro);
