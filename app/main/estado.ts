// O que o processo principal tem aberto agora: a janela, a pasta de trabalho, o banco dela e a fila
// de tarefas. Os tratadores de cada área (corte, momentos, fila...) leem tudo daqui.
import type { BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { CANAL_DE_EVENTOS, type Evento, type Eventos } from '../../shared/ipc';
import type { Tarefa } from '../../shared/tipos';
import { lerConfigMotor } from './banco/ajustes';
import { Banco } from './banco/banco';
import { ErroDeUso } from './banco/criadores';
import type { Cofre } from './cofre';
import { contextoDoMotor, rodarNoMotor, type MensagemMotor } from './motor';
import { FilaDeTarefas, type Controle } from './tarefas';

export const SUBPASTAS = ['cortes', 'fontes', 'dados', 'cache'];

interface Estado {
  janela: BrowserWindow | null;
  banco: Banco | null;
  pastaTrabalho: string | null;
  /** Preferências locais e a chave da IA, cifrada. */
  cofre: Cofre | null;
}

export const estado: Estado = { janela: null, banco: null, pastaTrabalho: null, cofre: null };

/** Avisa a interface de algo que ela não pediu (andamento de tarefa, por exemplo). */
export function emitir<E extends Evento>(evento: E, dados: Eventos[E]): void {
  const janela = estado.janela;
  if (janela && !janela.isDestroyed()) janela.webContents.send(CANAL_DE_EVENTOS, evento, dados);
}

function registrarTarefa(t: Tarefa): void {
  if (!t.terminadaEm || !estado.banco) return;
  try {
    estado.banco.rodar(
      `insert into tarefas (tipo, titulo, estado, alvo_tipo, alvo_id, erro, criada_em, terminada_em)
       values (:tipo, :titulo, :estado, :alvoTipo, :alvoId, :erro, :criadaEm, :terminadaEm)`,
      {
        tipo: t.tipo,
        titulo: t.titulo,
        estado: t.estado,
        alvoTipo: t.alvo?.tipo ?? null,
        alvoId: t.alvo?.id ?? null,
        erro: t.erro,
        criadaEm: t.criadaEm,
        terminadaEm: t.terminadaEm,
      },
    );
  } catch (e) {
    console.error('[gume] não consegui registrar a tarefa:', e);
  }
}

export const fila = new FilaDeTarefas((tarefa) => {
  registrarTarefa(tarefa);
  emitir('tarefas:mudou', tarefa);
});

export function abrirPastaDeTrabalho(pasta: string): void {
  const destino = path.resolve(pasta);
  fs.mkdirSync(destino, { recursive: true });
  for (const sub of SUBPASTAS) fs.mkdirSync(path.join(destino, sub), { recursive: true });
  const novo = new Banco(path.join(destino, 'gume.db'));
  // as tarefas em andamento são da pasta antiga
  fila.cancelarTudo();
  estado.banco?.fechar();
  estado.banco = novo;
  estado.pastaTrabalho = destino;
}

export function bancoAtual(): Banco {
  if (!estado.banco) throw new ErroDeUso('Escolha a pasta de trabalho antes de continuar.');
  return estado.banco;
}

/** Caminho dentro da pasta de trabalho. */
export function naPasta(...partes: string[]): string {
  if (!estado.pastaTrabalho) throw new ErroDeUso('Escolha a pasta de trabalho antes de continuar.');
  return path.join(estado.pastaTrabalho, ...partes);
}

/** Roda uma tarefa curta do motor (sondar um arquivo, tirar um quadro) com os ajustes atuais. */
export function noMotor<R>(tarefa: string, params: unknown, aoReceber?: (m: MensagemMotor) => void): Promise<R> {
  const config = estado.banco ? lerConfigMotor(estado.banco) : {};
  return rodarNoMotor<R>(tarefa, params, contextoDoMotor(estado.pastaTrabalho, config), { aoReceber });
}

/** Roda uma tarefa do motor de dentro da fila: o andamento e o cancelamento passam pelo controle dela. */
export function tarefaNoMotor<R>(controle: Controle, tarefa: string, params: unknown, aoReceber?: (m: MensagemMotor) => void): Promise<R> {
  const config = lerConfigMotor(bancoAtual());
  return rodarNoMotor<R>(tarefa, params, contextoDoMotor(estado.pastaTrabalho, config), {
    sinal: controle.sinal,
    aoReceber: (m) => {
      if (m.tipo === 'progresso') controle.progresso(m.fracao, m.etapa || undefined);
      else if (m.tipo === 'aviso' && !m.texto.startsWith('[')) controle.progresso(null, m.texto.replace(/\.+$/, ''));
      aoReceber?.(m);
    },
  });
}
