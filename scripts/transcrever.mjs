#!/usr/bin/env node
// Transcreve qualquer fonte com Whisper (GPU), com tempo por palavra.
// - Arquivo local: grava <nome>.json3 e <nome>.srt AO LADO do vídeo (momentos/cortar acham sozinhos).
// - URL (TikTok, Twitch, YouTube sem legenda...): grava em data/transcricoes/<plataforma>_<id>.json3/.srt.
//
// Uso: node scripts/transcrever.mjs <arquivo|url> [--lang pt] [--model large-v3-turbo] [--vad off|low] [--cpu]
// A lógica fica em engine/momentos/transcrever.mjs; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { transcrever } from '../engine/momentos/transcrever.mjs';

await executar(transcrever);
