// Ponte entre a linha de comando e o motor (engine/). Cada script em scripts/ só lê os argumentos
// e chama uma entrada do motor com o contexto deste repositório: config.json, data/ e output/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarContexto, ErroMotor, parseArgs } from '../../engine/nucleo/index.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// O config.json é de cada máquina (caminhos do Python, do Chrome, perfis do radar) e não vai para o git.
function lerConfig() {
  const arquivo = path.join(ROOT, 'config.json');
  if (!fs.existsSync(arquivo)) {
    console.error('Falta o config.json na raiz. Copie o config.example.json para config.json e ajuste os caminhos desta máquina.');
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
}

export function contextoDoRepositorio(argv = process.argv.slice(2)) {
  return criarContexto({
    raiz: ROOT,
    dados: path.join(ROOT, 'data'),
    saida: path.join(ROOT, 'output'),
    config: lerConfig(),
    base: process.cwd(),
    argv,
    log: (m) => console.log(m),
    aviso: (m) => process.stderr.write(m + '\n'),
    eco: (d) => process.stderr.write(d),
  });
}

// Roda uma entrada do motor. `preparar(argv)` devolve os parâmetros dela (padrão: parseArgs).
// Erro esperado do motor: mostra só a mensagem e sai com o código dele. Outros erros sobem com a pilha.
export async function executar(entradaDoMotor, preparar = parseArgs) {
  const argv = process.argv.slice(2);
  try {
    const r = await entradaDoMotor(preparar(argv), contextoDoRepositorio(argv));
    if (r?.codigoSaida) process.exit(r.codigoSaida);
  } catch (e) {
    if (!(e instanceof ErroMotor)) throw e;
    console.error(e.message);
    process.exit(e.codigo);
  }
}
