// Processo de tarefas do app. O Electron abre este arquivo com utilityProcess.fork e conversa por
// mensagens; o motor roda aqui, fora do processo da janela, sem passar pelo empacotador.
//
// Recebe:  { id, tarefa, params, contexto: { raiz, dados, saida, config } }
//          { id, tipo: 'cancelar' }
// Devolve: { id, tipo: 'log' | 'aviso' | 'eco', texto }
//          { id, tipo: 'progresso', fracao, etapa }
//          { id, tipo: 'fim', resultado }
//          { id, tipo: 'erro', mensagem, esperado, cancelado }
import { criarContexto, ErroCancelado, ErroMotor } from './nucleo/index.mjs';
import { comPadroes } from './nucleo/config-padrao.mjs';
import { TAREFAS } from './tarefas/index.mjs';

const porta = process.parentPort;
if (!porta) {
  console.error('engine/processo.mjs só roda como processo de tarefas do app (utilityProcess).');
  process.exit(1);
}

const emCurso = new Map(); // id → AbortController

porta.on('message', async ({ data }) => {
  const { id, tipo, tarefa, params, contexto } = data || {};
  if (tipo === 'cancelar') {
    emCurso.get(id)?.abort();
    return;
  }
  const enviar = (qual, extra) => porta.postMessage({ id, tipo: qual, ...extra });
  const fn = Object.hasOwn(TAREFAS, tarefa) ? TAREFAS[tarefa] : null;
  if (!fn) return enviar('erro', { mensagem: `Tarefa desconhecida: ${tarefa}`, esperado: false, cancelado: false });

  const controle = new AbortController();
  emCurso.set(id, controle);
  try {
    const ctx = criarContexto({
      ...contexto,
      config: comPadroes(contexto?.config),
      sinal: controle.signal,
      log: (m) => enviar('log', { texto: String(m) }),
      aviso: (m) => enviar('aviso', { texto: String(m) }),
      eco: (d) => enviar('eco', { texto: String(d) }),
      progresso: (fracao, etapa) => enviar('progresso', { fracao: fracao ?? null, etapa: etapa ? String(etapa) : '' }),
    });
    enviar('fim', { resultado: await fn(params ?? {}, ctx) });
  } catch (e) {
    const cancelado = e instanceof ErroCancelado || controle.signal.aborted;
    enviar('erro', { mensagem: e?.message || String(e), esperado: e instanceof ErroMotor, cancelado });
  } finally {
    emCurso.delete(id);
  }
});
