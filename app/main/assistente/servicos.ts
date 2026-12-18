// Liga as ferramentas do Assistente ao app: cada serviço chama o mesmo tratador que a tela chamaria, então
// o crédito e as validações são os mesmos.
import fs from 'node:fs';
import { esquemaCriador } from '../../../shared/esquemas';
import { criadorPorId, ErroDeUso, gravarCriador, listarCriadores } from '../banco/criadores';
import { abrirDesempenho } from '../banco/desempenho';
import { abrirCorte, legendaComCredito, listarCortes } from '../banco/editor';
import { postDaConta } from '../banco/conta';
import { pedidoDePublicacao, planoDoPost } from '../banco/fila';
import { importarMesa, type DadosDaMesa } from '../banco/importar';
import { picosDoMapaDeCalor, type Fala } from '../banco/momentos';
import { abrirRadar, guardarLeitura, guardarPautas, listarRaiosX } from '../banco/radar';
import { gravarRegra, regrasAtivas } from '../banco/regras';
import { bancoAtual, fila, naPasta, noMotor, tarefaNoMotor } from '../estado';
import { ErroDeCancelamento } from '../tarefas';
import { quadroDaFonte, tratadoresDeCorte } from '../tratadores/corte';
import { enfileirarEnvio, tratadoresDaFila } from '../tratadores/fila';
import { falaDoCorte } from '../tratadores/ia';
import { lerLink, tratadoresDeMomentos } from '../tratadores/momentos';
import { tratadoresDoRadar } from '../tratadores/radar';
import { conferirRegras } from '../tratadores/regras';
import type { AnaliseDoLink, Servicos, VideoDoCanal } from './ferramentas';

const previas = (): string => naPasta('cache', 'previas');
const base64 = (arquivo: string): string | null => (fs.existsSync(arquivo) ? fs.readFileSync(arquivo).toString('base64') : null);

export function criarServicos(): Servicos {
  const banco = bancoAtual();
  return {
    banco,
    listarCriadores: () => listarCriadores(banco),
    listarFontes: () => tratadoresDeCorte['fontes:listar'](),
    listarCortes: () => listarCortes(banco),
    adicionarFonte: async (caminho, criadorId) => tratadoresDeCorte['fontes:adicionar']({ caminho, criadorId }),
    definirCriadorDaFonte: (id, criadorId) => tratadoresDeCorte['fontes:definirCriador']({ id, criadorId }),
    baixar: async (url, inicio, fim) => tratadoresDeMomentos['fontes:baixar']({ url, inicio, fim }),
    analisar: (fonteId, transcrever) => tratadoresDeMomentos['momentos:analisar']({ fonteId, transcrever }),
    abrirAnalise: (fonteId) => tratadoresDeMomentos['momentos:abrir'](fonteId),
    falas: (fonteId): Fala[] => {
      try {
        const lido: unknown = JSON.parse(fs.readFileSync(naPasta('dados', 'momentos', String(fonteId), 'falas.json'), 'utf8'));
        return Array.isArray(lido) ? (lido as Fala[]) : [];
      } catch {
        return [];
      }
    },
    quadro: async (fonteId, t) => {
      const q = await quadroDaFonte(fonteId, t);
      const arquivo = naPasta('cache', 'quadros', String(fonteId), `${Math.round(t * 10)}.jpg`);
      return { ...q, jpegBase64: fs.readFileSync(arquivo).toString('base64') };
    },
    criarCorte: (entrada) => tratadoresDeCorte['cortes:criar'](entrada),
    abrirCorte: (id) => tratadoresDeCorte['cortes:abrir'](id),
    gravarCorte: (entrada) => tratadoresDeCorte['cortes:gravar'](entrada),
    renderizar: (id, rascunho) => tratadoresDeCorte[rascunho ? 'cortes:previa' : 'cortes:renderizar'](id),
    esperar: (tarefa, sinal) =>
      new Promise((ok, falha) => {
        if (sinal?.aborted) {
          fila.cancelar(tarefa.id);
          falha(new ErroDeCancelamento());
          return;
        }
        // parar o assistente cancela a tarefa que ele pôs na fila
        const aoParar = (): void => fila.cancelar(tarefa.id);
        sinal?.addEventListener('abort', aoParar, { once: true });
        fila.esperar(tarefa.id).then(
          (fim) => {
            sinal?.removeEventListener('abort', aoParar);
            ok(fim);
          },
          (e: unknown) => {
            sinal?.removeEventListener('abort', aoParar);
            falha(e);
          },
        );
      }),
    abrirFila: () => tratadoresDaFila['fila:abrir'](),
    marcarHorario: (corteId, quando) => tratadoresDaFila['fila:marcar']({ corteId, quando }),
    resumoDoPost: (corteId, agora) => {
      const plano = planoDoPost(banco, corteId);
      if (plano.enviado) throw new ErroDeUso('Esse corte já foi enviado ao TikTok.');
      if (!agora && !plano.quando) throw new ErroDeUso('Marque um horário para o corte (marcar_horario) antes de agendar, ou publique agora.');
      // monta o post como ele vai sair
      const p = pedidoDePublicacao(banco, corteId, previas(), agora ? null : plano.quando);
      const corte = abrirCorte(banco, corteId, previas());
      const quando = agora ? null : plano.quando;
      return {
        tipo: 'publicar',
        pergunta: quando ? `Agendar no TikTok para ${quando.slice(8, 10)}/${quando.slice(5, 7)} ${quando.slice(11)}` : 'Publicar agora no TikTok',
        titulo: p.titulo,
        detalhes: [],
        botao: quando ? 'Agendar' : 'Publicar',
        corteId,
        legenda: typeof p.post?.legenda === 'string' ? p.post.legenda : legendaComCredito(corte.post.legenda, corte.credito),
        hashtags: typeof p.post?.hashtags === 'string' ? p.post.hashtags : corte.post.hashtags,
        quando,
        previa: corte.dublagem?.video ?? corte.video ?? corte.previa?.video ?? null,
      };
    },
    publicar: (corteId, agora, modo) => (modo ? enfileirarEnvio(corteId, agora, modo) : tratadoresDaFila['fila:enviar']({ corteId, agora })),
    desempenho: () => abrirDesempenho(banco),
    radar: () => abrirRadar(banco),

    lerLinkComPicos: async (url) => {
      const { info, lido } = await lerLink(banco, url);
      const capitulos = Array.isArray(info.capitulos)
        ? (info.capitulos as { title?: unknown; start_time?: unknown }[]).map((c) => ({ titulo: String(c.title ?? ''), inicio: Math.round(Number(c.start_time) || 0) }))
        : [];
      return { ...lido, picos: picosDoMapaDeCalor(info.heatmap), capitulos };
    },
    videosDoCanal: (canal, tipo, max) => noMotor<{ canal: string; videos: VideoDoCanal[] }>('videosDoCanal', { canal, tipo, max }),
    importarMesa: async (pasta) => importarMesa(banco, await noMotor<DadosDaMesa>('lerMesa', { pasta })),
    criadorPorId: (id) => criadorPorId(banco, id),
    cadastrarCriador: (e) =>
      gravarCriador(
        banco,
        esquemaCriador.parse({ nome: e.nome, status: 'liberado', credito: e.credito, idioma: e.idioma, apelidos: [], canais: e.canais, permissao: '', permissaoEm: null, comprovante: '', notas: e.notas }),
      ),
    lerConta: () => tratadoresDaFila['desempenho:coletar'](),
    postsDaConta: () => tratadoresDaFila['posts:abrir'](),
    lerPostsDaConta: () => tratadoresDaFila['posts:atualizar'](),
    postDaConta: (id) => postDaConta(banco, id),
    mudarPost: (m) => tratadoresDaFila['posts:editar'](m),
    fixarPost: (id, fixar) => tratadoresDaFila['posts:fixar']({ id, fixar }),
    excluirPost: (id) => tratadoresDaFila['posts:excluir']({ id }),
    buscarVirais: (dias, vertical) => tratadoresDoRadar['radar:buscar']({ dias, vertical }),
    gravarFontesDoRadar: (f) => tratadoresDoRadar['radar:fontes'](f),
    conferirPerfis: async (perfis) => tratadoresDoRadar['radar:conferirPerfis']({ perfis }),
    raioX: (url) => tratadoresDoRadar['radar:raioX']({ url }),
    abrirRaioX: (url) => {
      const lista = listarRaiosX(banco);
      const id = /(?:v=|video\/|shorts\/|youtu\.be\/)([\w-]+)/.exec(url)?.[1];
      const raio = lista.find((r) => r.url === url) ?? (id ? lista.find((r) => r.chave.endsWith(`_${id}`)) : undefined) ?? lista[0];
      if (!raio) return null;
      const pasta = naPasta('dados', 'analises', raio.chave);
      return { raio, gancho: raio.gancho ? base64(`${pasta}/gancho.jpg`) : null, visaoGeral: raio.visaoGeral ? base64(`${pasta}/visao-geral.jpg`) : null };
    },
    salvarLeitura: (chave, leitura) => guardarLeitura(banco, chave, leitura),
    salvarPautas: (pautas) => guardarPautas(banco, pautas),
    falaDoCorte: async (corteId) => falaDoCorte(abrirCorte(banco, corteId, previas())),
    conferirRegras: (corteId) => conferirRegras(corteId, false),
    salvarRegra: (e) => {
      const id = gravarRegra(banco, { ...e, ativa: true, como: '' });
      return { id, ligadas: regrasAtivas(banco).length };
    },
    analisarLink: async (url, opcoes, aoComecar, sinal) => {
      const { lido } = await lerLink(banco, url);
      if (!lido.liberado) throw new ErroDeUso(lido.recado);
      const { tarefa, fim } = fila.enfileirar({
        tipo: 'momentos',
        titulo: `Momentos pelo link: ${lido.titulo}`,
        rodar: (controle) => tarefaNoMotor<AnaliseDoLink>(controle, 'analisarLink', { url, chat: opcoes.chat, audio: opcoes.audio, max: 10 }),
      });
      aoComecar(tarefa);
      const aoParar = (): void => fila.cancelar(tarefa.id);
      sinal?.addEventListener('abort', aoParar, { once: true });
      try {
        return await fim;
      } finally {
        sinal?.removeEventListener('abort', aoParar);
      }
    },
  };
}
