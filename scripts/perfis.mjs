#!/usr/bin/env node
// Verifica perfis do TikTok antes de monitorar: existe? posta o tema da conta? com que frequência e quantas views?
// Uso: node scripts/perfis.mjs user1 user2 ... [--n 20] [--json]
// A lógica fica em engine/radar/perfis.mjs; este arquivo só liga a linha de comando ao motor.
import { executar } from './lib/cli.mjs';
import { perfis } from '../engine/radar/perfis.mjs';

await executar(perfis);
