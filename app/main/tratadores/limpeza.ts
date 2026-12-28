// Limpeza de espaço (Ajustes → Espaço em disco): os ajustes, a lista e a tarefa que apaga, pela fila de
// tarefas. Na fila, ela nunca roda ao mesmo tempo que um render ou um envio.
import { esquemaAjustesDaLimpeza, esquemaLimpar, esquemaManter } from '../../../shared/esquemas';
import type { Tarefa } from '../../../shared/tipos';
import { gravarAjuste, lerAjuste } from '../banco/ajustes';
import { ErroDeUso } from '../banco/criadores';
import { abrirLimpeza, conferirLimpeza, gravarAjustesDaLimpeza, lerAjustesDaLimpeza, limpar, listarLimpeza, manterCorte, type LugarDaLimpeza } from '../banco/limpeza';
import { bancoAtual, estado, fila, naPasta } from '../estado';
import type { Esquemas, Tratadores } from '../ipc';

type Canais = 'limpeza:abrir' | 'limpeza:gravar' | 'limpeza:conferir' | 'limpeza:manter' | 'limpeza:limpar';

const ALVO = { tipo: 'limpeza', id: 0 } as const;

const lugar = (): LugarDaLimpeza => ({
  pastaTrabalho: naPasta(),
  ocupado: (tipo, id) => fila.listar().some((t) => !t.terminadaEm && t.alvo?.tipo === tipo && t.alvo.id === id),
});

function enfileirarLimpeza(escolhidos: { cortes: number[]; fontes: number[] } | null): Tarefa {
  const banco = bancoAtual();
  const emAndamento = fila.ativa('limpeza', ALVO);
  if (emAndamento) return emAndamento;
  // a pasta é a de agora: trocar de pasta cancela a fila, mas uma tarefa nunca deve olhar para a pasta nova
  const onde = lugar();
  return fila.enfileirar({
    tipo: 'limpeza',
    titulo: 'Liberar espaço em disco',
    alvo: ALVO,
    rodar: async (controle) => {
      // desligada enquanto esperava a vez
      if (!escolhidos && !lerAjustesDaLimpeza(banco).automatica) return null;
      const r = await limpar(banco, onde, escolhidos, controle);
      if (r.falhas.length) throw new ErroDeUso(`Não consegui apagar: ${r.falhas.join(', ')}. O vídeo pode estar aberto em outro programa.`);
      return r;
    },
  }).tarefa;
}

/** Com o automático ligado, confere uma vez por dia enquanto o app está aberto. */
export function iniciarLimpezaDiaria(): void {
  const conferir = (): void => {
    const banco = estado.banco;
    if (!banco) return;
    try {
      const { ajustes, conferida } = abrirLimpeza(banco);
      if (!ajustes.automatica || !conferida) return;
      const ultima = Date.parse(lerAjuste(banco, 'limpeza.ultimaTentativa', ''));
      if (!Number.isNaN(ultima) && Date.now() - ultima < 20 * 3_600_000) return;
      gravarAjuste(banco, 'limpeza.ultimaTentativa', new Date().toISOString());
      const { cortes, fontes } = listarLimpeza(banco, lugar());
      if (cortes.length || fontes.length) enfileirarLimpeza(null);
    } catch (e) {
      console.error('[gume] limpeza diária:', e);
    }
  };
  setTimeout(conferir, 120_000).unref();
  setInterval(conferir, 30 * 60_000).unref();
}

export const tratadoresDaLimpeza: Pick<Tratadores, Canais> = {
  'limpeza:abrir': () => abrirLimpeza(bancoAtual()),
  'limpeza:gravar': (ajustes) => gravarAjustesDaLimpeza(bancoAtual(), ajustes),
  'limpeza:conferir': () => conferirLimpeza(bancoAtual(), lugar()),
  'limpeza:manter': ({ corteId, manter }) => {
    manterCorte(bancoAtual(), corteId, manter);
    return null;
  },
  'limpeza:limpar': (escolhidos) => enfileirarLimpeza(escolhidos),
};

export const esquemasDaLimpeza: Pick<Esquemas, 'limpeza:gravar' | 'limpeza:manter' | 'limpeza:limpar'> = {
  'limpeza:gravar': esquemaAjustesDaLimpeza,
  'limpeza:manter': esquemaManter,
  'limpeza:limpar': esquemaLimpar,
};
