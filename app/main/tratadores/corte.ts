// Tratadores do editor de corte: fontes, edição, prévia, render e a fila de tarefas.
import fs from 'node:fs';
import path from 'node:path';
import {
  esquemaCriadorDaFonte,
  esquemaEdicao,
  esquemaGravarCorte,
  esquemaId,
  esquemaNovaFonte,
  esquemaNovoCorte,
  esquemaQuadro,
  mensagemDeValidacao,
} from '../../../shared/esquemas';
import type { QuadroDaFonte } from '../../../shared/ipc';
import type { Tarefa } from '../../../shared/tipos';
import { gravarAjuste, lerAjuste } from '../banco/ajustes';
import { pastaDoCorte } from '../banco/cortes';
import { ErroDeUso } from '../banco/criadores';
import {
  abrirCorte,
  avisosDaDublagem,
  chaveDaEdicao,
  criarCorte,
  gravarCorte,
  listarCortes,
  pedidoDeRender,
  registrarPrevia,
  registrarDublagem,
  registrarRender,
  removerCorte,
  roteiroDaDublagem,
  type ResultadoDoRender,
} from '../banco/editor';
import { caminhoDaFonte, definirCriadorDaFonte, fontePorId, gravarFonte, listarFontes, removerFonte, type SondaDeFonte } from '../banco/fontes';
import { CHAVE_VALIDA } from '../banco/radar';
import { bancoAtual, estado, fila, naPasta, noMotor, tarefaNoMotor } from '../estado';
import type { Esquemas, Tratadores } from '../ipc';

type Canais =
  | 'fontes:listar'
  | 'fontes:adicionar'
  | 'fontes:definirCriador'
  | 'fontes:remover'
  | 'fontes:quadro'
  | 'cortes:listar'
  | 'cortes:criar'
  | 'cortes:abrir'
  | 'cortes:gravar'
  | 'cortes:remover'
  | 'cortes:previa'
  | 'cortes:renderizar'
  | 'cortes:dublar'
  | 'tarefas:listar'
  | 'tarefas:cancelar';

const pastaPrevias = (): string => naPasta('cache', 'previas');
const NOME_DE_QUADRO = /^\d+\.jpg$/;
const FOLHA_DE_CANDIDATO = /^candidato-\d+\.jpg$/;

/** A placa de vídeo codifica? Testa uma vez por pasta de trabalho e guarda a resposta. */
async function gpuDisponivel(): Promise<boolean> {
  const banco = bancoAtual();
  const guardado = lerAjuste<boolean | null>(banco, 'editor.gpu', null);
  if (guardado !== null) return guardado;
  const { disponivel } = await noMotor<{ disponivel: boolean }>('testarGpu', {}).catch(() => ({ disponivel: false }));
  gravarAjuste(banco, 'editor.gpu', disponivel);
  return disponivel;
}

/** Preenchido pelas regras da conta: o Revisor confere o corte assim que a prévia fica pronta. */
export const depoisDaPrevia: { conferir: (corteId: number) => void } = { conferir: () => {} };

function enfileirarRender(id: number, rascunho: boolean): Tarefa {
  const banco = bancoAtual();
  const corte = abrirCorte(banco, id, pastaPrevias());
  if (!corte.edicao) throw new ErroDeUso('Esse corte veio da mesa antiga e não tem edição para renderizar.');
  const valida = esquemaEdicao.safeParse(corte.edicao);
  if (!valida.success) throw new ErroDeUso(`Antes de renderizar: ${mensagemDeValidacao(valida.error)}.`);

  const tipo = rascunho ? 'previa' : 'render';
  const alvo = { tipo: 'corte', id } as const;
  const emAndamento = fila.ativa(tipo, alvo);
  if (emAndamento) return emAndamento;

  const chave = chaveDaEdicao(corte.edicao);
  const params = pedidoDeRender(corte, {
    rascunho,
    pasta: rascunho ? path.join(pastaPrevias(), String(id)) : corte.pasta,
    cacheWhisper: naPasta('cache', 'whisper'),
  });
  const { tarefa } = fila.enfileirar({
    tipo,
    titulo: `${rascunho ? 'Prévia' : 'Render'}: ${corte.titulo || corte.nome}`,
    alvo,
    rodar: async (controle) => {
      const r = await tarefaNoMotor<ResultadoDoRender>(controle, 'renderizarCorte', params);
      if (rascunho) {
        registrarPrevia(banco, id, chave, r);
        depoisDaPrevia.conferir(id);
      } else {
        registrarRender(banco, id, chave, r);
        // com a dublagem ligada, a versão em português sai logo depois do render
        if (corte.edicao?.dublagem) {
          try {
            enfileirarDublagem(id);
          } catch (e) {
            // o render deu certo; o cartão da dublagem mostra o que falta (legenda, por exemplo)
            console.warn('[gume] dublagem não enfileirada:', e instanceof Error ? e.message : e);
          }
        }
      }
      return r;
    },
  });
  return tarefa;
}

function enfileirarDublagem(id: number): Tarefa {
  const banco = bancoAtual();
  const corte = abrirCorte(banco, id, pastaPrevias());
  if (!corte.video) throw new ErroDeUso('Renderize o corte antes de dublar.');
  const roteiro = roteiroDaDublagem(banco, id);
  if (!roteiro?.roteiro.trim()) {
    throw new ErroDeUso('Para dublar, o corte precisa de legenda em português: ela é o roteiro da voz. Traduza a legenda e renderize de novo.');
  }
  const alvo = { tipo: 'corte', id } as const;
  const emAndamento = fila.ativa('dublagem', alvo);
  if (emAndamento) return emAndamento;
  const { tarefa } = fila.enfileirar({
    tipo: 'dublagem',
    titulo: `Dublagem: ${corte.titulo || corte.nome}`,
    alvo,
    rodar: async (controle) => {
      const r = await tarefaNoMotor<{ arquivo: string; falas: { n: number; texto: string; rate: number; nota: number | null }[] }>(controle, 'dublarCorte', {
        video: path.join(corte.pasta, 'corte.mp4'),
        roteiro: roteiro.roteiro,
      });
      registrarDublagem(banco, id, roteiro.chave, avisosDaDublagem(r.falas));
      return r.arquivo;
    },
  });
  return tarefa;
}

/** Um quadro da fonte no tempo pedido, guardado no cache e servido pelo protocolo do app. */
export async function quadroDaFonte(fonteId: number, t: number): Promise<QuadroDaFonte> {
  const fonte = fontePorId(bancoAtual(), fonteId);
  if (!fonte.caminho || !fonte.existe) throw new ErroDeUso('O vídeo da fonte saiu do lugar.');
  const nome = `${Math.round(t * 10)}.jpg`;
  const destino = naPasta('cache', 'quadros', String(fonteId), nome);
  if (!fs.existsSync(destino)) await noMotor('tirarQuadro', { caminho: fonte.caminho, t, destino });
  // o quadro sai sempre com 1920 de largura (1080 se a fonte for vertical): é a régua da câmera
  const deitado = (fonte.largura ?? 16) >= (fonte.altura ?? 9);
  const largura = deitado ? 1920 : 1080;
  const altura = Math.round((largura * (fonte.altura ?? 9)) / (fonte.largura ?? 16) / 2) * 2;
  return { endereco: `gume-media://quadro/${fonteId}/${nome}`, largura, altura };
}

/** O protocolo de mídia pergunta aqui que arquivo um endereço representa. */
export function arquivoDeMidia(tipo: string, partes: string[]): string | null {
  const banco = estado.banco;
  if (!banco || !estado.pastaTrabalho) return null;
  const [primeiro, arquivo] = partes;
  if (tipo === 'raiox' && partes.length === 2 && primeiro && CHAVE_VALIDA.test(primeiro) && (arquivo === 'gancho.jpg' || arquivo === 'visao-geral.jpg')) {
    return naPasta('dados', 'analises', primeiro, arquivo);
  }
  if (!primeiro || !/^\d+$/.test(primeiro)) return null;
  const id = Number(primeiro);

  if (tipo === 'corte' && partes.length === 2 && (arquivo === 'previa.jpg' || arquivo === 'corte.mp4')) {
    const pasta = pastaDoCorte(banco, id);
    return pasta ? path.join(pasta, arquivo) : null;
  }
  if (tipo === 'corte' && partes.length === 2 && arquivo === 'dublado.mp4') {
    const pasta = pastaDoCorte(banco, id);
    return pasta ? path.join(pasta, 'dublado', 'corte.mp4') : null;
  }
  if (tipo === 'previa' && partes.length === 2 && arquivo === 'corte.mp4') {
    return pastaDoCorte(banco, id) ? path.join(pastaPrevias(), String(id), arquivo) : null;
  }
  if (tipo === 'fonte' && partes.length === 2 && arquivo === 'video') return caminhoDaFonte(banco, id);
  if (tipo === 'quadro' && partes.length === 2 && arquivo && NOME_DE_QUADRO.test(arquivo)) {
    return naPasta('cache', 'quadros', String(id), arquivo);
  }
  if (tipo === 'momento' && partes.length === 2 && arquivo && FOLHA_DE_CANDIDATO.test(arquivo)) {
    return naPasta('dados', 'momentos', String(id), arquivo);
  }
  return null;
}

export const tratadoresDeCorte: Pick<Tratadores, Canais> = {
  'fontes:listar': () => listarFontes(bancoAtual()),
  'fontes:adicionar': async ({ caminho, criadorId }) => {
    const banco = bancoAtual();
    const sonda = await noMotor<SondaDeFonte>('sondarFonte', { caminho });
    return gravarFonte(banco, sonda, criadorId);
  },
  'fontes:definirCriador': ({ id, criadorId }) => definirCriadorDaFonte(bancoAtual(), id, criadorId),
  'fontes:remover': (id) => {
    for (const t of fila.listar()) if (t.alvo?.tipo === 'fonte' && t.alvo.id === id && !t.terminadaEm) fila.cancelar(t.id);
    removerFonte(bancoAtual(), id);
    fs.rmSync(naPasta('dados', 'momentos', String(id)), { recursive: true, force: true });
    return null;
  },
  'fontes:quadro': ({ fonteId, t }) => quadroDaFonte(fonteId, t),

  'cortes:listar': () => listarCortes(bancoAtual()),
  'cortes:criar': async (entrada) => {
    const gpu = await gpuDisponivel();
    const banco = bancoAtual();
    const id = criarCorte(banco, naPasta('cortes'), entrada, gpu);
    return abrirCorte(banco, id, pastaPrevias());
  },
  'cortes:abrir': (id) => abrirCorte(bancoAtual(), id, pastaPrevias()),
  'cortes:gravar': (entrada) => {
    const banco = bancoAtual();
    gravarCorte(banco, entrada);
    return abrirCorte(banco, entrada.id, pastaPrevias());
  },
  'cortes:remover': (id) => {
    for (const t of fila.listar()) if (t.alvo?.tipo === 'corte' && t.alvo.id === id && !t.terminadaEm) fila.cancelar(t.id);
    removerCorte(bancoAtual(), id);
    fs.rmSync(path.join(pastaPrevias(), String(id)), { recursive: true, force: true });
    return null;
  },
  'cortes:previa': (id) => enfileirarRender(id, true),
  'cortes:renderizar': (id) => enfileirarRender(id, false),
  'cortes:dublar': (id) => enfileirarDublagem(id),

  'tarefas:listar': () => fila.listar(),
  'tarefas:cancelar': (id) => {
    fila.cancelar(id);
    return null;
  },
};

export const esquemasDeCorte: Pick<Esquemas, Exclude<Canais, 'fontes:listar' | 'cortes:listar' | 'tarefas:listar'>> = {
  'fontes:adicionar': esquemaNovaFonte,
  'fontes:definirCriador': esquemaCriadorDaFonte,
  'fontes:remover': esquemaId,
  'fontes:quadro': esquemaQuadro,
  'cortes:criar': esquemaNovoCorte,
  'cortes:abrir': esquemaId,
  'cortes:gravar': esquemaGravarCorte,
  'cortes:remover': esquemaId,
  'cortes:previa': esquemaId,
  'cortes:renderizar': esquemaId,
  'cortes:dublar': esquemaId,
  'tarefas:cancelar': esquemaId,
};
