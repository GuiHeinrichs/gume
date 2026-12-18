// Ponte entre a interface (sem acesso a Node) e o processo principal.
// Expõe duas funções, restritas aos canais e eventos do contrato em shared/ipc.ts.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { CANAIS, CANAL_DE_EVENTOS, EVENTOS, type Canal, type Envelope, type PonteGume } from '../../shared/ipc';

const permitidos = new Set<string>(CANAIS);
const eventos = new Set<string>(EVENTOS);

const ponte: PonteGume = {
  async chamar(canal: Canal, ...pedido: unknown[]) {
    if (!permitidos.has(canal)) throw new Error(`Canal fora do contrato: ${String(canal)}`);
    const resposta = (await ipcRenderer.invoke(canal, pedido[0])) as Envelope<never>;
    if (!resposta.ok) throw new Error(resposta.falha.mensagem);
    return resposta.valor;
  },
  aoEvento(evento, tratador) {
    if (!eventos.has(evento)) throw new Error(`Evento fora do contrato: ${String(evento)}`);
    const ouvir = (_: IpcRendererEvent, nome: string, dados: unknown): void => {
      if (nome === evento) tratador(dados as never);
    };
    ipcRenderer.on(CANAL_DE_EVENTOS, ouvir);
    return () => {
      ipcRenderer.removeListener(CANAL_DE_EVENTOS, ouvir);
    };
  },
};

contextBridge.exposeInMainWorld('gume', ponte);
