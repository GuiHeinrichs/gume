#!/usr/bin/env node
// Publica cortes no TikTok pelo navegador (TikTok Studio), usando o Chrome do robô (perfil próprio no D:).
// Lê tudo do post.md do corte: legenda, hashtags, "Agendar:" e "Conteúdo gerado por IA:".
//
// Uso:
//   node scripts/publicar.mjs --login                          login no TikTok (uma vez; fica salvo no perfil)
//   node scripts/publicar.mjs output/<pasta> [opções]          prepara o post; você confere e clica em Publicar
//   node scripts/publicar.mjs output/<pasta> --auto            ele mesmo publica (ou agenda)
//   node scripts/publicar.mjs --fila [--auto]                  todos os cortes com "Agendar:" preenchido e ainda não postados
//   node scripts/publicar.mjs --status                         mostra a fila
//
// Opções: --agendar "2026-11-27 18:30" (sobrepõe o post.md) · --agora (ignora o Agendar do post.md)
//         --video <arquivo.mp4> (outro vídeo da pasta, ex.: versão dublada; liga o rótulo de IA)
//         --ia / --sem-ia · --espera 20 (minutos esperando você clicar, no modo revisão; 0 = não espera)
//         --sem-mencao (não transforma @criador em menção) · --sem-credito (permite post de terceiro sem @)
// A lógica fica em engine/publicar/; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { parseArgs } from '../engine/nucleo/index.mjs';
import { publicar } from '../engine/publicar/index.mjs';

// parseArgs trata "--auto output/x" como valor; aqui as flags booleanas devolvem o valor para os posicionais.
const BOOL = ['login', 'auto', 'agora', 'fila', 'status', 'ia', 'sem-ia', 'sem-mencao', 'sem-credito'];

await executar(publicar, (argv) => {
  const args = parseArgs(argv);
  for (const k of BOOL) if (typeof args[k] === 'string') { args._.push(args[k]); args[k] = true; }
  return args;
});
