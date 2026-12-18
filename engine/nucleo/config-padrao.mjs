// Ajustes padrão do motor dentro do app. A linha de comando usa o config.json do repositório, inteiro;
// o app guarda no banco só o que a pessoa mudou (ou importou), e o resto vem daqui.
import fs from 'node:fs';

export const CONFIG_PADRAO = JSON.parse(fs.readFileSync(new URL('./config-padrao.json', import.meta.url), 'utf8'));

const objeto = (v) => v && typeof v === 'object' && !Array.isArray(v);

// Junta em profundidade: o que está em `config` vale; o que falta vem de `padrao`. Listas não se misturam.
export function mesclar(padrao, config) {
  if (!objeto(padrao) || !objeto(config)) return config === undefined ? padrao : config;
  const junto = { ...padrao };
  for (const [chave, valor] of Object.entries(config)) junto[chave] = mesclar(padrao[chave], valor);
  return junto;
}

export const comPadroes = (config) => mesclar(CONFIG_PADRAO, config || {});
