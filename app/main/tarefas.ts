// Fila de tarefas longas: uma por vez (uma placa de vídeo), com progresso e cancelamento.
// Não depende do Electron: quem cria a fila diz como avisar a interface.
import type { AlvoTarefa, Tarefa, TipoTarefa } from '../../shared/tipos';
import { horaLocal } from './banco/banco';

export interface Controle {
  /** Dispara quando a pessoa cancela. */
  sinal: AbortSignal;
  /** fracao de 0 a 1 (ou null quando não dá para medir) e o que está sendo feito. */
  progresso(fracao: number | null, etapa?: string): void;
}

export interface PedidoDeTarefa<R> {
  tipo: TipoTarefa;
  titulo: string;
  alvo?: AlvoTarefa | null;
  rodar(controle: Controle): Promise<R>;
}

interface Item {
  tarefa: Tarefa;
  controle: AbortController;
  rodar(controle: Controle): Promise<unknown>;
  resolver(valor: unknown): void;
  rejeitar(erro: unknown): void;
}

const cancelado = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { cancelado?: unknown }).cancelado === true;

export class FilaDeTarefas {
  private proximoId = 1;
  private readonly espera: Item[] = [];
  private atual: Item | null = null;
  private readonly terminadas: Tarefa[] = [];
  private ultimoAviso = 0;
  private readonly esperas = new Map<number, ((t: Tarefa) => void)[]>();

  constructor(
    private readonly avisar: (tarefa: Tarefa) => void,
    private readonly guardar: number = 30,
  ) {}

  /** Põe a tarefa na fila. `fim` resolve com o resultado (ou rejeita) quando ela termina. */
  enfileirar<R>(pedido: PedidoDeTarefa<R>): { tarefa: Tarefa; fim: Promise<R> } {
    const tarefa: Tarefa = {
      id: this.proximoId++,
      tipo: pedido.tipo,
      titulo: pedido.titulo,
      estado: 'fila',
      progresso: null,
      etapa: 'Na fila',
      alvo: pedido.alvo ?? null,
      erro: null,
      criadaEm: horaLocal(),
      terminadaEm: null,
    };
    let resolver!: (valor: unknown) => void;
    let rejeitar!: (erro: unknown) => void;
    const fim = new Promise<unknown>((ok, falha) => {
      resolver = ok;
      rejeitar = falha;
    });
    // Quem não espera pelo fim (a interface acompanha pelos eventos) não deixa uma rejeição solta.
    fim.catch(() => {});
    this.espera.push({ tarefa, controle: new AbortController(), rodar: pedido.rodar, resolver, rejeitar });
    this.avisar({ ...tarefa });
    queueMicrotask(() => this.avancar());
    return { tarefa: { ...tarefa }, fim: fim as Promise<R> };
  }

  /** Em andamento, na fila e as últimas terminadas, da mais nova para a mais antiga. */
  listar(): Tarefa[] {
    const ativas = [...(this.atual ? [this.atual.tarefa] : []), ...this.espera.map((i) => i.tarefa)];
    return [...ativas.reverse(), ...this.terminadas].map((t) => ({ ...t }));
  }

  /** Resolve quando a tarefa termina (concluída, com falha ou cancelada), com o estado final. */
  esperar(id: number): Promise<Tarefa> {
    const terminada = this.terminadas.find((t) => t.id === id);
    if (terminada) return Promise.resolve({ ...terminada });
    const conhecida = this.atual?.tarefa.id === id || this.espera.some((i) => i.tarefa.id === id);
    if (!conhecida) return Promise.reject(new Error(`Tarefa ${id} desconhecida.`));
    return new Promise((ok) => this.esperas.set(id, [...(this.esperas.get(id) ?? []), ok]));
  }

  /** Há tarefa deste tipo, para este alvo, rodando ou esperando? */
  ativa(tipo: TipoTarefa, alvo: AlvoTarefa): Tarefa | null {
    const todas = [...(this.atual ? [this.atual] : []), ...this.espera];
    const achada = todas.find((i) => i.tarefa.tipo === tipo && i.tarefa.alvo?.tipo === alvo.tipo && i.tarefa.alvo.id === alvo.id);
    return achada ? { ...achada.tarefa } : null;
  }

  cancelar(id: number): void {
    const naEspera = this.espera.findIndex((i) => i.tarefa.id === id);
    if (naEspera >= 0) {
      const [item] = this.espera.splice(naEspera, 1);
      if (item) this.terminar(item, 'cancelada', null, new ErroDeCancelamento());
      return;
    }
    if (this.atual?.tarefa.id === id) {
      this.atual.tarefa.etapa = 'Cancelando';
      this.avisar({ ...this.atual.tarefa });
      this.atual.controle.abort();
    }
  }

  /** Cancela tudo (o app está fechando). */
  cancelarTudo(): void {
    for (const item of [...this.espera]) this.cancelar(item.tarefa.id);
    if (this.atual) this.cancelar(this.atual.tarefa.id);
  }

  private avancar(): void {
    if (this.atual) return;
    const item = this.espera.shift();
    if (!item) return;
    this.atual = item;
    item.tarefa.estado = 'rodando';
    item.tarefa.etapa = 'Começando';
    this.avisar({ ...item.tarefa });

    const controle: Controle = {
      sinal: item.controle.signal,
      progresso: (fracao, etapa) => {
        if (item.tarefa.estado !== 'rodando' || item.controle.signal.aborted) return;
        const mudouEtapa = !!etapa && etapa !== item.tarefa.etapa;
        item.tarefa.progresso = fracao === null ? null : Math.max(0, Math.min(1, fracao));
        if (etapa) item.tarefa.etapa = etapa;
        // o ffmpeg avisa várias vezes por segundo: a interface não precisa de tudo
        const agora = Date.now();
        if (!mudouEtapa && agora - this.ultimoAviso < 200) return;
        this.ultimoAviso = agora;
        this.avisar({ ...item.tarefa });
      },
    };

    item.rodar(controle).then(
      (resultado) => {
        this.atual = null;
        this.terminar(item, 'concluida', resultado, null);
        this.avancar();
      },
      (erro: unknown) => {
        this.atual = null;
        this.terminar(item, item.controle.signal.aborted || cancelado(erro) ? 'cancelada' : 'falhou', null, erro);
        this.avancar();
      },
    );
  }

  private terminar(item: Item, estado: 'concluida' | 'falhou' | 'cancelada', resultado: unknown, erro: unknown): void {
    const t = item.tarefa;
    t.estado = estado;
    t.terminadaEm = horaLocal();
    if (estado === 'concluida') {
      t.progresso = 1;
      t.etapa = 'Concluída';
    } else if (estado === 'cancelada') {
      t.etapa = 'Cancelada';
    } else {
      t.etapa = 'Falhou';
      t.erro = erro instanceof Error ? erro.message : String(erro);
    }
    this.terminadas.unshift(t);
    this.terminadas.length = Math.min(this.terminadas.length, this.guardar);
    this.avisar({ ...t });
    for (const ok of this.esperas.get(t.id) ?? []) ok({ ...t });
    this.esperas.delete(t.id);
    if (estado === 'concluida') item.resolver(resultado);
    else item.rejeitar(erro);
  }
}

export class ErroDeCancelamento extends Error {
  readonly cancelado = true;
  readonly esperado = true;
  constructor() {
    super('Tarefa cancelada.');
    this.name = 'ErroDeCancelamento';
  }
}
