// Tarefas que o app pode pedir ao processo do motor (engine/processo.mjs), pelo nome.
import { diagnostico, testarGpu } from '../nucleo/diagnostico.mjs';
import { instalarFerramentas } from '../nucleo/instalar.mjs';
import { lerMesa } from '../importacao/mesa.mjs';
import { falaDosTrechos, folhaDeQuadros, renderizarCorte, sondarFonte, tirarQuadro } from './corte.mjs';
import { analisarFonte, analisarLink, baixarFonte, infoDoLink } from './momentos.mjs';
import { buscarVirais, conferirPerfis, dublarCorte, raioXDoViral, videosDoCanal } from './radar.mjs';
import { conferirPost, contaTikTok, editarPost, entrarNoTikTok, excluirPost, fixarPost, lerDesempenho, listarPosts, privacidadeDoPost, publicarCorte } from './publicar.mjs';

export const TAREFAS = {
  diagnostico,
  testarGpu,
  instalarFerramentas,
  lerMesa,
  renderizarCorte,
  falaDosTrechos,
  sondarFonte,
  tirarQuadro,
  folhaDeQuadros,
  analisarFonte,
  infoDoLink,
  baixarFonte,
  analisarLink,
  conferirPost,
  publicarCorte,
  contaTikTok,
  entrarNoTikTok,
  lerDesempenho,
  listarPosts,
  editarPost,
  privacidadeDoPost,
  fixarPost,
  excluirPost,
  buscarVirais,
  raioXDoViral,
  conferirPerfis,
  dublarCorte,
  videosDoCanal,
};
