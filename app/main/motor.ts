import { app, utilityProcess } from 'electron';
import path from 'node:path';

/** O que o motor precisa saber para rodar: mesmas chaves de `criarContexto` em engine/nucleo. */
export interface ContextoMotor {
  raiz: string;
  dados?: string;
  saida?: string;
  config: Record<string, unknown>;
}

export type MensagemMotor =
  | { id: number; tipo: 'log' | 'aviso' | 'eco'; texto: string }
  | { id: number; tipo: 'progresso'; fracao: number | null; etapa: string }
  | { id: number; tipo: 'fim'; resultado: unknown }
  | { id: number; tipo: 'erro'; mensagem: string; esperado: boolean; cancelado?: boolean };

export class FalhaDoMotor extends Error {
  constructor(
    mensagem: string,
    readonly esperado: boolean,
    readonly cancelado: boolean = false,
  ) {
    super(mensagem);
    this.name = 'FalhaDoMotor';
  }
}

/**
 * Onde ficam o motor (engine/) e os recursos dele (assets/). No app instalado eles ficam fora do
 * pacote .asar, porque o motor é aberto como processo à parte e chama Python e ffmpeg pelo caminho.
 */
export function raizDoMotor(): string {
  return app.isPackaged ? process.resourcesPath : app.getAppPath();
}

/**
 * Contexto do motor dentro do app: os recursos (emojis, auxiliares) vêm da pasta do app, os dados e
 * os cortes ficam na pasta de trabalho, e os ajustes vêm do banco, no formato do config.json.
 * Sem pasta de trabalho, só tarefas que não gravam nada (como o diagnóstico) fazem sentido.
 */
export function contextoDoMotor(pastaTrabalho: string | null, config: Record<string, unknown>): ContextoMotor {
  const raiz = raizDoMotor();
  if (!pastaTrabalho) return { raiz, config };
  return { raiz, dados: path.join(pastaTrabalho, 'dados'), saida: path.join(pastaTrabalho, 'cortes'), config };
}

export interface OpcoesDoMotor {
  /** Recebe log, aviso, eco e progresso enquanto a tarefa roda. */
  aoReceber?: (mensagem: MensagemMotor) => void;
  /** Cancela a tarefa: o motor encerra as ferramentas que abriu (ffmpeg, Python) e para. */
  sinal?: AbortSignal;
}

let proximoId = 1;
/** Depois de pedir o cancelamento, quanto esperar o motor parar por conta própria antes de fechá-lo à força. */
const PRAZO_PARA_PARAR = 5000;

/** Roda uma tarefa do motor num processo separado (um por chamada) e devolve o resultado. */
export function rodarNoMotor<R>(tarefa: string, params: unknown, contexto: ContextoMotor, opcoes: OpcoesDoMotor = {}): Promise<R> {
  const { aoReceber, sinal } = opcoes;
  if (sinal?.aborted) return Promise.reject(new FalhaDoMotor('Tarefa cancelada.', true, true));

  const id = proximoId++;
  const entrada = path.join(raizDoMotor(), 'engine', 'processo.mjs');
  const filho = utilityProcess.fork(entrada, [], { serviceName: 'Gume: motor' });

  return new Promise<R>((resolve, reject) => {
    let terminou = false;
    let prazo: NodeJS.Timeout | null = null;
    const encerrar = (fn: () => void): void => {
      if (terminou) return;
      terminou = true;
      if (prazo) clearTimeout(prazo);
      sinal?.removeEventListener('abort', aoCancelar);
      fn();
      filho.kill();
    };
    const aoCancelar = (): void => {
      filho.postMessage({ id, tipo: 'cancelar' });
      prazo = setTimeout(() => encerrar(() => reject(new FalhaDoMotor('Tarefa cancelada.', true, true))), PRAZO_PARA_PARAR);
    };
    sinal?.addEventListener('abort', aoCancelar, { once: true });

    filho.on('message', (mensagem: MensagemMotor) => {
      if (mensagem?.id !== id) return;
      if (mensagem.tipo === 'fim') encerrar(() => resolve(mensagem.resultado as R));
      else if (mensagem.tipo === 'erro') {
        const foiCancelada = !!mensagem.cancelado || !!sinal?.aborted;
        encerrar(() => reject(new FalhaDoMotor(foiCancelada ? 'Tarefa cancelada.' : mensagem.mensagem, foiCancelada || mensagem.esperado, foiCancelada)));
      } else aoReceber?.(mensagem);
    });
    filho.on('exit', (codigo) => {
      encerrar(() => reject(new FalhaDoMotor(`O motor parou antes de terminar "${tarefa}" (código ${codigo}).`, false)));
    });

    filho.postMessage({ id, tarefa, params, contexto });
  });
}
