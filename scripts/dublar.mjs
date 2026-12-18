#!/usr/bin/env node
// Dublagem pt-BR de um corte já renderizado (vídeo gringo com legenda em PT).
//
//   1. Demucs separa a voz original do fundo (jogo + música)        → _trabalho/<nome>/fundo.wav
//   2. Whisper transcreve a voz original (tempo real de cada fala)    → _trabalho/<nome>/original.srt
//   3. O roteiro pt-BR (.srt, tempos do corte) vira voz com edge-tts, cada fala encaixada no seu tempo
//      (acelera só o necessário para caber antes da próxima fala)
//   4. Mistura voz nova + fundo no mesmo equilíbrio do original, normaliza em -14 LUFS e troca o áudio
//      do vídeo (a imagem é copiada, sem re-encode)
//   5. Whisper ouve o vídeo dublado e compara com o roteiro (conferência de pronúncia e de mixagem)
//
// Uso:
//   node scripts/dublar.mjs <video.mp4> --roteiro roteiro.srt [--voz pt-BR-AntonioNeural] [--rate +10%]
//        [--out dublado.mp4] [--fundo-db 0] [--sem-duck] [--sem-conferencia]
//   node scripts/dublar.mjs <video.mp4> --so-transcrever     (só passos 1–2: base para escrever o roteiro)
//
// Sem --out: <pasta do vídeo>/dublado/<nome>.mp4. Intermediários em <pasta>/dublado/_trabalho/<nome>/
// (separação e transcrição ficam em cache; apague a pasta ou use --refazer para recalcular).
// A lógica fica em engine/dublagem/index.mjs; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { dublar } from '../engine/dublagem/index.mjs';

await executar(dublar);
