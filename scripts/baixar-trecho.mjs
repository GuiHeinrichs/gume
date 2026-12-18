#!/usr/bin/env node
// Baixa só um trecho de um vídeo longo para data/fontes/<nome>.mp4 (sem recomprimir, até 4K).
// Depois: node scripts/transcrever.mjs data/fontes/<nome>.mp4 e cortar com --trechos (tempos do arquivo).
// Uso: node scripts/baixar-trecho.mjs "<url>" <início> <fim> <nome> [--max-res 2160]
// A lógica fica em engine/fontes/baixar-trecho.mjs; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { baixarTrecho } from '../engine/fontes/baixar-trecho.mjs';

await executar(baixarTrecho);
