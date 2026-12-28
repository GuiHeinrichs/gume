import { app, BrowserWindow, dialog, nativeTheme, safeStorage, type IpcMainInvokeEvent, type OpenDialogOptions } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  esquemaCamera,
  esquemaChave,
  esquemaCriador,
  esquemaEscolha,
  esquemaFerramentas,
  esquemaId,
  esquemaModelo,
  esquemaTema,
  esquemaPasta,
} from '../../shared/esquemas';
import type { DiagnosticoMotor, InfoApp } from '../../shared/ipc';
import type { EstadoIa, EstadoInicial, ResumoImportacao, Tema } from '../../shared/tipos';
import { aplicarFerramentas, ferramentasDoMotor, gravarAjuste, gravarConfigMotor, lerAjuste, lerConfigMotor } from './banco/ajustes';
import { Banco } from './banco/banco';
import { resumoDeHoje } from './banco/cortes';
import { ErroDeUso, gravarCamera, gravarCriador, listarCriadores, removerCamera, removerCriador } from './banco/criadores';
import { importarMesa, type DadosDaMesa } from './banco/importar';
import { Cofre } from './cofre';
import { raizDoMotor } from './motor';
import { MODELO_PADRAO, MODELOS, testarChave } from './ia/chave';
import { registrarIpc } from './ipc';
import { declararMidia, servirMidia } from './midia';
import { abrirPastaDeTrabalho, bancoAtual, estado, fila, noMotor } from './estado';
import { guardarBusca, guardarRaioX, type BuscaDoMotor, type RaioXDoMotor } from './banco/radar';
import { esquemasDoRadar, tratadoresDoRadar } from './tratadores/radar';
import { esquemasDoAssistente, pararAssistente, tratadoresDoAssistente, usarRoteiroDoAssistente } from './tratadores/assistente';
import { esquemasDaFila, iniciarColetaDiaria, tratadoresDaFila, usarPublicadorDeTeste } from './tratadores/fila';
import { arquivoDeMidia, esquemasDeCorte, tratadoresDeCorte } from './tratadores/corte';
import { esquemasDeIa, tratadoresDeIa, usarClienteDeTeste } from './tratadores/ia';
import { esquemasDeMomentos, tratadoresDeMomentos } from './tratadores/momentos';
import { instalarFerramentas } from './tratadores/ferramentas';
import { esquemasDaLimpeza, iniciarLimpezaDiaria, tratadoresDaLimpeza } from './tratadores/limpeza';
import { esquemasDeRegras, tratadoresDeRegras } from './tratadores/regras';

app.setName('Gume');
// A interface é em pt-BR: datas e números dos campos nativos seguem o mesmo idioma.
app.commandLine.appendSwitch('lang', 'pt-BR');

// Perfil do app (cache da interface, preferências locais, chave cifrada). Em desenvolvimento fica
// dentro do repositório, fora do C:. Instalado numa pasta "app" (o padrão do instalador é D:\Gume\app),
// fica ao lado dela, em "perfil": fora do C: e fora do que a desinstalação apaga.
// GUME_PERFIL troca o lugar (os testes usam uma pasta temporária).
const pastaDoInstalado = app.isPackaged && path.basename(path.dirname(process.execPath)).toLowerCase() === 'app' ? path.dirname(path.dirname(process.execPath)) : null;
if (process.env.GUME_PERFIL) app.setPath('userData', path.resolve(process.env.GUME_PERFIL));
else if (!app.isPackaged) app.setPath('userData', path.join(app.getAppPath(), '.gume', 'perfil'));
else if (pastaDoInstalado) app.setPath('userData', path.join(pastaDoInstalado, 'perfil'));

declararMidia();

// Só nos testes de ponta a ponta (app não empacotado): deixa trocar a IA por um cliente de mentira.
if (!app.isPackaged && process.env.GUME_E2E) {
  const teste: Record<string, unknown> = { usarClienteDeTeste, usarPublicadorDeTeste, usarRoteiroDoAssistente };
  // Segura a fila de tarefas com uma tarefa que só termina quando o teste mandar (gumeTeste.soltarFila()).
  teste.segurarFila = (): void => {
    const solta = new Promise<void>((ok) => {
      teste.soltarFila = ok;
    });
    fila.enfileirar({ tipo: 'render', titulo: 'Segurando a fila (teste)', rodar: () => solta });
  };
  // A busca e o raio-X de verdade dependem da internet: o teste grava resultados prontos.
  teste.guardarNoRadar = (d: { busca?: BuscaDoMotor; raioX?: RaioXDoMotor; url?: string }): void => {
    if (d.busca) guardarBusca(bancoAtual(), d.busca);
    if (d.raioX) guardarRaioX(bancoAtual(), d.raioX, d.url ?? '');
  };
  // A limpeza só olha para o que foi publicado há tempo: o teste envelhece um corte.
  teste.fingirPublicado = (d: { id: number; quando: string }): void => {
    bancoAtual().rodar("update cortes set render = json_set(render, '$.feitoEm', :quando), dublagem = null where id = :id", d);
    bancoAtual().rodar("update posts set status = 'postado', publicado_em = :quando where corte_id = :id", d);
  };
  (globalThis as { gumeTeste?: unknown }).gumeTeste = teste;
}

const urlDev = process.env.ELECTRON_RENDERER_URL;
const arquivoInterface = path.join(__dirname, '../renderer/index.html');
const origemInterface = urlDev ?? pathToFileURL(arquivoInterface).href;

let cofre: Cofre;

// ---------- Pasta de trabalho ----------

function estadoInicial(): EstadoInicial {
  const raizDoApp = app.getAppPath();
  const rodaDaMesa = !app.isPackaged && fs.existsSync(path.join(raizDoApp, 'output'));
  return {
    pastaTrabalho: estado.pastaTrabalho,
    sugestaoPasta: pastaDoInstalado ? path.join(pastaDoInstalado, 'trabalho') : path.join(app.getPath('documents'), 'Gume'),
    sugestaoImportacao: rodaDaMesa ? raizDoApp : null,
  };
}

// ---------- Janela ----------

/** Fundo da janela e cor dos botões da barra de título, no tema que está valendo. */
function coresDaJanela(): { fundo: string; simbolos: string } {
  return nativeTheme.shouldUseDarkColors ? { fundo: '#0F0F11', simbolos: '#F2F2F7' } : { fundo: '#F2F2F7', simbolos: '#1C1C1E' };
}

const FONTE_DO_TEMA: Record<Tema, 'system' | 'light' | 'dark'> = { sistema: 'system', claro: 'light', escuro: 'dark' };

/** Liga o tema escolhido (o Chromium passa a responder prefers-color-scheme) e repinta a barra de título. */
function aplicarTema(tema: Tema): Tema {
  nativeTheme.themeSource = FONTE_DO_TEMA[tema];
  return tema;
}

nativeTheme.on('updated', () => {
  const janela = estado.janela;
  if (!janela || janela.isDestroyed()) return;
  const cores = coresDaJanela();
  janela.setBackgroundColor(cores.fundo);
  janela.setTitleBarOverlay({ color: cores.fundo, symbolColor: cores.simbolos, height: 36 });
});

function criarJanela(): void {
  const cores = coresDaJanela();
  const janela = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    show: false,
    title: 'Gume',
    icon: path.join(raizDoMotor(), 'assets', 'marca', 'icone-256.png'),
    backgroundColor: cores.fundo,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: cores.fundo, symbolColor: cores.simbolos, height: 36 },
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  estado.janela = janela;
  janela.once('ready-to-show', () => janela.show());
  janela.on('closed', () => {
    if (estado.janela === janela) estado.janela = null;
  });

  // A interface nunca sai da própria página nem abre janelas.
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janela.webContents.on('will-navigate', (evento, url) => {
    if (!url.startsWith(origemInterface)) evento.preventDefault();
  });

  if (urlDev) void janela.loadURL(urlDev);
  else void janela.loadFile(arquivoInterface);
}

/** Só a nossa interface, no quadro principal da nossa janela, pode chamar o processo principal. */
function confiavel(evento: IpcMainInvokeEvent): boolean {
  const quadro = evento.senderFrame;
  const janela = estado.janela;
  return !!janela && !!quadro && quadro === janela.webContents.mainFrame && quadro.url.startsWith(origemInterface);
}

// ---------- Tratadores ----------

function versaoDoSqlite(): string | null {
  try {
    const memoria = new Banco(':memory:');
    const linha = memoria.uma<{ versao: string }>('select sqlite_version() as versao');
    memoria.fechar();
    return linha?.versao ?? null;
  } catch {
    return null;
  }
}

function infoDoApp(): InfoApp {
  return {
    nome: app.getName(),
    versao: app.getVersion(),
    electron: process.versions.electron ?? '',
    chrome: process.versions.chrome ?? '',
    node: process.versions.node,
    empacotado: app.isPackaged,
    sqlite: versaoDoSqlite(),
    pastaPerfil: app.getPath('userData'),
  };
}

async function escolherNoSistema(pedido: { tipo: 'pasta' | 'executavel' | 'arquivo'; titulo?: string }): Promise<string | null> {
  const opcoes: OpenDialogOptions = {
    title: pedido.titulo,
    properties: pedido.tipo === 'pasta' ? ['openDirectory', 'createDirectory'] : ['openFile'],
    filters: pedido.tipo === 'executavel' && process.platform === 'win32' ? [{ name: 'Programas', extensions: ['exe'] }] : undefined,
  };
  const janela = estado.janela;
  const r = janela ? await dialog.showOpenDialog(janela, opcoes) : await dialog.showOpenDialog(opcoes);
  return r.canceled ? null : (r.filePaths[0] ?? null);
}

async function diagnosticoDoMotor(): Promise<DiagnosticoMotor> {
  return noMotor<DiagnosticoMotor>('diagnostico', {});
}

function estadoDaIa(): EstadoIa {
  const temChave = cofre.temChave();
  return {
    cifraDisponivel: cofre.cifraDisponivel(),
    temChave,
    final: temChave ? cofre.preferencias().finalDaChave : null,
    modelo: lerAjuste(bancoAtual(), 'ia.modelo', MODELO_PADRAO),
    modelos: MODELOS,
  };
}

async function importarDaMesa({ pasta }: { pasta: string }): Promise<ResumoImportacao> {
  const destino = bancoAtual();
  const dados = await noMotor<DadosDaMesa>('lerMesa', { pasta });
  return importarMesa(destino, dados);
}

function registrarTratadores(): void {
  registrarIpc(
    {
      'app:info': infoDoApp,
      'tema:ler': () => cofre.preferencias().tema,
      'tema:gravar': ({ tema }) => {
        cofre.definirTema(tema);
        return aplicarTema(tema);
      },
      'inicio:estado': estadoInicial,
      'sistema:escolher': escolherNoSistema,
      'pasta:definir': ({ pasta }) => {
        abrirPastaDeTrabalho(pasta);
        cofre.definirPastaDeTrabalho(estado.pastaTrabalho ?? pasta);
        return estadoInicial();
      },

      'motor:diagnostico': diagnosticoDoMotor,
      'motor:instalar': instalarFerramentas,
      'ajustes:ferramentas': () => ferramentasDoMotor(lerConfigMotor(bancoAtual())),
      'ajustes:gravarFerramentas': (ferramentas) => {
        const b = bancoAtual();
        gravarConfigMotor(b, aplicarFerramentas(lerConfigMotor(b), ferramentas));
        return ferramentasDoMotor(lerConfigMotor(b));
      },

      'ia:estado': estadoDaIa,
      'ia:definirChave': ({ chave }) => {
        cofre.guardarChave(chave);
        return estadoDaIa();
      },
      'ia:removerChave': () => {
        cofre.removerChave();
        return estadoDaIa();
      },
      'ia:definirModelo': ({ modelo }) => {
        if (!MODELOS.some((m) => m.id === modelo)) throw new ErroDeUso('Esse modelo não está na lista.');
        gravarAjuste(bancoAtual(), 'ia.modelo', modelo);
        return estadoDaIa();
      },
      'ia:testar': async () => {
        const chave = cofre.lerChave();
        if (!chave) return { ok: false, mensagem: 'Não há chave guardada para testar.' };
        return testarChave(chave, lerAjuste(bancoAtual(), 'ia.modelo', MODELO_PADRAO));
      },

      'criadores:listar': () => listarCriadores(bancoAtual()),
      'criadores:gravar': (criador) => gravarCriador(bancoAtual(), criador),
      'criadores:remover': (id) => {
        removerCriador(bancoAtual(), id);
        return null;
      },
      'cameras:gravar': (camera) => gravarCamera(bancoAtual(), camera),
      'cameras:remover': (id) => {
        removerCamera(bancoAtual(), id);
        return null;
      },

      'importar:mesa': importarDaMesa,
      'hoje:resumo': () => resumoDeHoje(bancoAtual()),

      ...tratadoresDeCorte,
      ...tratadoresDeIa,
      ...tratadoresDeMomentos,
      ...tratadoresDaFila,
      ...tratadoresDoRadar,
      ...tratadoresDoAssistente,
      ...tratadoresDeRegras,
      ...tratadoresDaLimpeza,
    },
    {
      'sistema:escolher': esquemaEscolha,
      'pasta:definir': esquemaPasta,
      'ajustes:gravarFerramentas': esquemaFerramentas,
      'ia:definirChave': esquemaChave,
      'ia:definirModelo': esquemaModelo,
      'tema:gravar': esquemaTema,
      'criadores:gravar': esquemaCriador,
      'criadores:remover': esquemaId,
      'cameras:gravar': esquemaCamera,
      'cameras:remover': esquemaId,
      'importar:mesa': esquemaPasta,
      ...esquemasDeCorte,
      ...esquemasDeIa,
      ...esquemasDeMomentos,
      ...esquemasDaFila,
      ...esquemasDoRadar,
      ...esquemasDoAssistente,
      ...esquemasDeRegras,
      ...esquemasDaLimpeza,
    },
    confiavel,
  );
}

// ---------- Ciclo de vida ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const janela = estado.janela;
    if (!janela) return;
    if (janela.isMinimized()) janela.restore();
    janela.focus();
  });

  void app.whenReady().then(() => {
    cofre = new Cofre(app.getPath('userData'), {
      disponivel: () => safeStorage.isEncryptionAvailable(),
      cifrar: (texto) => safeStorage.encryptString(texto),
      decifrar: (dados) => safeStorage.decryptString(dados),
    });
    estado.cofre = cofre;
    aplicarTema(cofre.preferencias().tema);

    // Reabre a pasta de trabalho da última vez. Se ela sumiu ou não abre, o app volta às boas-vindas.
    const ultima = cofre.preferencias().pastaTrabalho;
    if (ultima && fs.existsSync(ultima)) {
      try {
        abrirPastaDeTrabalho(ultima);
      } catch (e) {
        console.error('[gume] não consegui abrir a pasta de trabalho:', e);
      }
    }

    servirMidia(arquivoDeMidia);
    registrarTratadores();
    iniciarColetaDiaria();
    iniciarLimpezaDiaria();
    criarJanela();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) criarJanela();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('will-quit', () => {
    pararAssistente();
    fila.cancelarTudo();
    estado.banco?.fechar();
  });
}
