#!/usr/bin/env node
// Caçador de momentos: dado um vídeo longo (URL ou arquivo local), cruza sinais e sugere trechos para cortar.
// Sinais: "mais repetidos" do YouTube (heatmap), picos de volume (gritos/explosões), pico de chat (lives do YouTube)
// e palavras de reação na transcrição. Gera transcrição com tempo para o Claude escolher os cortes finais.
//
// Uso: node scripts/momentos.mjs <url|arquivo> [--audio] [--chat] [--subs arquivo.srt] [--lang pt]
//                                [--max 12] [--pre 20] [--post 15]
// A lógica fica em engine/momentos/index.mjs; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { momentos } from '../engine/momentos/index.mjs';

await executar(momentos);
