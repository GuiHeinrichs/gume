import { useState } from 'react';
import type { EstadoInicial } from '../../../shared/tipos';
import { Icone } from '../ui/icones';
import { Marca } from '../ui/Marca';
import { Aviso, type Retorno } from '../ui/Tela';
import { chamar, mensagemDe } from '../ui/useChamada';

/** Primeiro uso: escolher onde o app guarda o banco e os cortes. */
export function BoasVindas({ estado, aoDefinir }: { estado: EstadoInicial; aoDefinir: (novo: EstadoInicial) => void }) {
  const [pasta, setPasta] = useState(estado.sugestaoPasta);
  const [ocupado, setOcupado] = useState(false);
  const [retorno, setRetorno] = useState<Retorno>(null);

  async function procurar(): Promise<void> {
    try {
      const escolhida = await chamar('sistema:escolher', { tipo: 'pasta', titulo: 'Pasta de trabalho do Gume' });
      if (escolhida) setPasta(escolhida);
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
    }
  }

  async function confirmar(): Promise<void> {
    setOcupado(true);
    setRetorno(null);
    try {
      aoDefinir(await chamar('pasta:definir', { pasta }));
    } catch (e) {
      setRetorno({ tipo: 'erro', texto: mensagemDe(e) });
      setOcupado(false);
    }
  }

  return (
    <div className="entrada">
      <div className="arrasto" aria-hidden="true" />
      <main className="cd entrada-cartao">
        <div className="entrada-marca">
          <Marca tamanho={44} />
        </div>
        <h1>Onde o Gume guarda seu trabalho?</h1>
        <p className="sub">
          Nesta pasta ficam o banco de dados, as fontes baixadas e os cortes renderizados. Vídeo ocupa espaço: escolha
          um disco com folga.
        </p>
        <div className="cp-linha">
          <input
            className="cp mono"
            aria-label="Pasta de trabalho"
            value={pasta}
            onChange={(e) => setPasta(e.target.value)}
            spellCheck={false}
          />
          <button type="button" className="bt" onClick={() => void procurar()}>
            Procurar…
          </button>
        </div>
        <Aviso retorno={retorno} />
        <button type="button" className="bt pr" disabled={ocupado || !pasta.trim()} onClick={() => void confirmar()}>
          Usar esta pasta
        </button>
        <p className="lb">Dá para trocar depois em Ajustes. Uma pasta que já tem dados do Gume é reaberta como está.</p>
      </main>
    </div>
  );
}
