#!/usr/bin/env node
// Cortador 9:16 para TikTok: recorta o trecho, monta o layout vertical, queima gancho + legendas
// palavra-a-palavra, normaliza o áudio (-14 LUFS) e gera prévia + post.md.
//
// Uso: node scripts/cortar.mjs <url|arquivo> --start 1:54 --end 2:26
//      node scripts/cortar.mjs <url|arquivo> --trechos "1:00:12-1:00:23,1:00:36-1:00:46,1:00:58-1:01:20"  (cortes com pulo)
//        [--layout auto|blur|crop|fit|split] [--zoom 1.2] [--x 0.5] [--cam x,y,w,h] [--game-x 0.5]
//        [--hook "TEXTO DO GANCHO"] [--hook-secs 0] [--whisper] [--subs auto|none|arquivo.srt] [--subs-corte arquivo.srt]
//        [--lang pt] [--name nome-do-corte] [--gpu]
// A lógica fica em engine/corte/index.mjs; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { cortar } from '../engine/corte/index.mjs';

await executar(cortar);
