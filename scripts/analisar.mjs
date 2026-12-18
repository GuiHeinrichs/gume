#!/usr/bin/env node
// Raio-X de um vídeo viral (YouTube/TikTok): métricas, transcrição, comentários top
// e folhas de quadros (gancho dos 3 primeiros segundos + visão geral) para análise visual.
//
// Uso: node scripts/analisar.mjs <url> [--lang pt] [--no-comments] [--no-video]
// A lógica fica em engine/radar/analisar.mjs; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { analisar } from '../engine/radar/analisar.mjs';

await executar(analisar);
