#!/usr/bin/env node
// Corrige a transcrição do Whisper de um corte e (opcional) renderiza de novo com os mesmos parâmetros.
// Trabalha sobre <pasta>/whisper.json3, gera <pasta>/legenda-revisada.json3 nos tempos do vídeo original.
//
// Uso: node scripts/revisar-legenda.mjs output/<pasta> --trocar "vaco=>vácuo" --trocar "3 .000=>3.000"
//                                       --remover "parque de despedir meu carro" [--render]
// (--trocar e --remover podem repetir; a busca ignora maiúsculas)
// A lógica fica em engine/corte/revisar-legenda.mjs; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { revisarLegenda } from '../engine/corte/revisar-legenda.mjs';

await executar(revisarLegenda, (argv) => {
  const trocas = [];
  const remover = [];
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === '--trocar') trocas.push(argv[++i].split('=>'));
    else if (argv[i] === '--remover') remover.push(argv[++i]);
  }
  return { pasta: argv[0], trocas, remover, render: argv.includes('--render') };
});
