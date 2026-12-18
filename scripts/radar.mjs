#!/usr/bin/env node
// Radar de virais: busca Shorts/vídeos curtos no YouTube e vídeos de perfis do TikTok,
// mede velocidade (views/hora), "outlier" (views vs. base do canal) e engajamento, e ranqueia.
//
// Uso: node scripts/radar.mjs [--days 7] [--top 30] [--query "gta 6,gta vi"] [--tiktok-users a,b]
//                             [--youtube | --tiktok] [--vertical] [--max-dur 240] [--show 25]
// A lógica fica em engine/radar/index.mjs; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { radar } from '../engine/radar/index.mjs';

await executar(radar);
