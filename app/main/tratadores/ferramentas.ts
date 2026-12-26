// Instalação das ferramentas que faltam (ffmpeg, yt-dlp, Whisper, Chrome), pela fila de tarefas.
import type { Tarefa } from '../../../shared/tipos';
import { aplicarWhisperInstalado, gravarConfigMotor, lerConfigMotor } from '../banco/ajustes';
import { ErroDeUso } from '../banco/criadores';
import { bancoAtual, fila, naPasta, tarefaNoMotor } from '../estado';

interface Instalacao {
  instaladas: string[];
  falhas: { nome: string; mensagem: string }[];
  whisper: { python: string; home: string } | null;
}

const ALVO = { tipo: 'ferramentas', id: 0 } as const;

export function instalarFerramentas(): Tarefa {
  const banco = bancoAtual();
  const pasta = naPasta('ferramentas');
  const emAndamento = fila.ativa('instalacao', ALVO);
  if (emAndamento) return emAndamento;
  const { tarefa } = fila.enfileirar({
    tipo: 'instalacao',
    titulo: 'Instalar as ferramentas que faltam',
    alvo: ALVO,
    rodar: async (controle) => {
      const r = await tarefaNoMotor<Instalacao>(controle, 'instalarFerramentas', { pasta });
      if (r.whisper) gravarConfigMotor(banco, aplicarWhisperInstalado(lerConfigMotor(banco), r.whisper));
      // o que deu certo já está guardado: tentar de novo só refaz o que falhou
      if (r.falhas.length) throw new ErroDeUso(r.falhas.map((f) => `${f.nome}: ${f.mensagem}`).join('\n'));
      return r.instaladas;
    },
  });
  return tarefa;
}
