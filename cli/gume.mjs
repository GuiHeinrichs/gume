#!/usr/bin/env node
import { main } from './comandos.mjs';

process.exitCode = await main(process.argv.slice(2));
