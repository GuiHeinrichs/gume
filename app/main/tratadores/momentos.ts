// Tratadores da tela Momentos: analisar uma fonte, pedir a opinião da IA e trazer um vídeo de um link
// (o canal vira criador cadastrado, para o crédito).
import fs from 'node:fs';
import { esquemaAnalisar, esquemaBaixar, esquemaId, esquemaLink } from '../../../shared/esquemas';
import type { AnaliseDaFonte, LinkLido, SugestaoDeMomento, Tarefa } from '../../../shared/tipos';
import { lerAjuste } from '../banco/ajustes';
import type { Banco } from '../banco/banco';
import { criadorPorId, ErroDeUso, listarCriadores } from '../banco/criadores';
import { dadosDaFonte, fontePorId, gravarFonte, type SondaDeFonte } from '../banco/fontes';
import {
  abrirAnalise,
  analiseDoMotor,
  arrobaDoCanal,
  criadorDoCanal,
  criadorDoLink,
  falasPerto,
  guardarAnalise,
  guardarSugestoes,
  validarSugestao,
  type AnaliseDoMotor,
  type CanalDoLink,
  type Fala,
} from '../banco/momentos';
import { bancoAtual, fila, naPasta, noMotor, tarefaNoMotor } from '../estado';
import { sugerirMomentos } from '../ia/momentos';
import type { Esquemas, Tratadores } from '../ipc';
import { clienteDaIa, fontesDeContexto, registrarUso, regrasPara, semChave } from './ia';

type Canais = 'fontes:lerLink' | 'fontes:baixar' | 'momentos:abrir' | 'momentos:analisar' | 'ia:sugerirMomentos';

/** O que o motor lê de um link (engine/tarefas/momentos.mjs → infoDoLink). */
interface InfoDoLink {
  url: string;
  plataforma: string;
  id: string;
  titulo: string;
  duracao: number;
  aoVivo: boolean;
  canal: CanalDoLink;
  heatmap: unknown;
  capitulos: unknown;
}

const pastaDaAnalise = (fonteId: number): string => naPasta('dados', 'momentos', String(fonteId));
const abrir = (banco: Banco, fonteId: number): AnaliseDaFonte | null => abrirAnalise(banco, fonteId, fontesDeContexto.afinidade(banco));

const hms = (s: number): string => {
  const t = Math.floor(s);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${Math.floor(t / 3600)}:${p(Math.floor((t % 3600) / 60))}:${p(t % 60)}`;
};

function enfileirarAnalise(fonteId: number, transcrever: boolean): Tarefa {
  const banco = bancoAtual();
  const fonte = fontePorId(banco, fonteId);
  if (!fonte.caminho || !fonte.existe) throw new ErroDeUso('O vídeo da fonte saiu do lugar.');
  const alvo = { tipo: 'fonte', id: fonteId } as const;
  const emAndamento = fila.ativa('momentos', alvo);
  if (emAndamento) return emAndamento;

  const dados = dadosDaFonte(banco, fonteId);
  const params = {
    caminho: fonte.caminho,
    pasta: pastaDaAnalise(fonteId),
    transcrever,
    heatmap: dados.heatmap ?? null,
    capitulos: dados.capitulos ?? null,
    deslocamento: Number(dados.deslocamento) || 0,
  };
  const { tarefa } = fila.enfileirar({
    tipo: 'momentos',
    titulo: `Momentos: ${fonte.titulo}`,
    alvo,
    rodar: async (controle) => {
      const analise = await tarefaNoMotor<AnaliseDoMotor>(controle, 'analisarFonte', params);
      guardarAnalise(banco, fonteId, analise);
      return analise;
    },
  });
  return tarefa;
}

function lerFalas(fonteId: number): Fala[] {
  try {
    const lido: unknown = JSON.parse(fs.readFileSync(naPasta('dados', 'momentos', String(fonteId), 'falas.json'), 'utf8'));
    return Array.isArray(lido) ? (lido as Fala[]) : [];
  } catch {
    return [];
  }
}

/** Lê o link e diz de qual criador cadastrado é o canal (ou que ele vai ser cadastrado ao baixar). */
export async function lerLink(banco: Banco, url: string): Promise<{ info: InfoDoLink; lido: LinkLido }> {
  const info = await noMotor<InfoDoLink>('infoDoLink', { url });
  const criador = criadorDoCanal(listarCriadores(banco), info.plataforma, info.canal);
  const canal = info.canal.nome || info.canal.arroba || 'canal sem nome';
  const arroba = arrobaDoCanal(info.canal);
  const recado = info.aoVivo
    ? 'Essa live ainda está no ar. Espere ela terminar para baixar.'
    : criador
      ? `Canal de ${criador.nome}${criador.credito ? `. O crédito ${criador.credito} entra sozinho na legenda` : ''}.`
      : `O canal "${canal}" ainda não está entre os seus criadores: ao baixar, ele é cadastrado${arroba ? `, com o crédito @${arroba}` : ''}.`;
  return {
    info,
    lido: {
      url: info.url,
      titulo: info.titulo,
      duracao: info.duracao,
      canal,
      criadorId: criador?.id ?? null,
      criador: criador?.nome ?? null,
      liberado: !info.aoVivo,
      recado,
      aoVivo: info.aoVivo,
    },
  };
}

export const tratadoresDeMomentos: Pick<Tratadores, Canais> = {
  'fontes:lerLink': async ({ url }) => (await lerLink(bancoAtual(), url)).lido,

  'fontes:baixar': async ({ url, inicio, fim }) => {
    const banco = bancoAtual();
    const { info, lido } = await lerLink(banco, url);
    if (!lido.liberado) throw new ErroDeUso(lido.recado);
    const criadorId = criadorDoLink(banco, info).id;
    const pedaco = inicio !== null && fim !== null;
    if (pedaco && info.duracao && inicio >= info.duracao) throw new ErroDeUso('O início pedido passa do fim do vídeo.');
    const ate = pedaco ? Math.min(fim, info.duracao || fim) : null;
    const base = `${info.plataforma}_${info.id}`.replace(/[^\w.-]+/g, '_');
    const nome = pedaco ? `${base}_${Math.floor(inicio)}-${Math.floor(ate ?? fim)}` : base;
    const titulo = pedaco ? `${info.titulo} [${hms(inicio)} a ${hms(ate ?? fim)}]` : info.titulo;

    const { tarefa } = fila.enfileirar({
      tipo: 'download',
      titulo: `Baixando: ${titulo}`,
      alvo: { tipo: 'fonte', id: 0 },
      rodar: async (controle) => {
        const r = await tarefaNoMotor<{ arquivo: string }>(controle, 'baixarFonte', {
          url: info.url,
          pasta: naPasta('fontes'),
          nome,
          inicio: pedaco ? inicio : null,
          fim: ate,
        });
        const sonda = await noMotor<SondaDeFonte>('sondarFonte', { caminho: r.arquivo });
        return gravarFonte(banco, sonda, criadorId, {
          url: info.url,
          idExterno: info.id,
          titulo,
          dados: { heatmap: info.heatmap, capitulos: info.capitulos, deslocamento: pedaco ? inicio : 0, canal: info.canal.nome },
        });
      },
    });
    return tarefa;
  },

  'momentos:abrir': (fonteId) => abrir(bancoAtual(), fonteId),
  'momentos:analisar': ({ fonteId, transcrever }) => enfileirarAnalise(fonteId, transcrever),

  'ia:sugerirMomentos': async (fonteId) => {
    const banco = bancoAtual();
    const ia = clienteDaIa(banco);
    if (!ia) return semChave();
    const fonte = fontePorId(banco, fonteId);
    const analise = analiseDoMotor(banco, fonteId);
    if (!analise) throw new ErroDeUso('Analise o vídeo antes de pedir a opinião da IA.');
    if (!analise.candidatos.length) return { tipo: 'sem-sugestao', motivo: 'A análise não achou candidatos para a IA avaliar.' };
    const falas = lerFalas(fonteId);
    if (!falas.length) {
      return { tipo: 'sem-sugestao', motivo: 'Sem transcrição, a IA não tem o que ler. Analise de novo com "Transcrever a fala" marcado.' };
    }
    const criador = fonte.criadorId ? criadorPorId(banco, fonte.criadorId) : null;

    const r = await sugerirMomentos(ia.cliente, ia.modelo, {
      conta: lerAjuste(banco, 'conta.sobre', ''),
      criador: criador?.nome ?? null,
      proprio: criador?.tipo === 'proprio',
      idiomaDaFala: criador?.idioma ?? 'pt-BR',
      tituloDaFonte: fonte.titulo,
      duracaoDaFonte: analise.duracao,
      aprendizado: fontesDeContexto.aprendizado(banco),
      regras: regrasPara(banco, 'corte', 'gancho'),
      candidatos: analise.candidatos.map((c) => ({ n: c.n, inicio: c.inicio, fim: c.fim, sinais: c.sinais, capitulo: c.capitulo, fala: falasPerto(falas, c.inicio, c.fim) })),
    });
    registrarUso(banco, 'momentos', ia.modelo, null, r);
    if (r.tipo === 'recusa') return { tipo: 'sem-sugestao', motivo: 'A IA preferiu não opinar sobre este vídeo. Dá para escolher os trechos à mão.' };
    if (r.tipo === 'falha') return { tipo: 'sem-sugestao', motivo: r.mensagem };

    const porCandidato: Record<string, SugestaoDeMomento> = {};
    let descartadas = 0;
    for (const e of r.dados.escolhidos) {
      const candidato = analise.candidatos.find((c) => c.n === e.candidato);
      const valida = candidato && !porCandidato[String(candidato.n)] ? validarSugestao(candidato, e, analise.duracao) : null;
      if (candidato && valida) porCandidato[String(candidato.n)] = valida;
      else descartadas++;
    }
    guardarSugestoes(banco, fonteId, porCandidato);
    const dados = abrir(banco, fonteId);
    if (!dados) throw new ErroDeUso('A análise sumiu enquanto a IA respondia. Analise de novo.');
    const indicados = Object.keys(porCandidato).length;
    const aviso = !indicados
      ? descartadas
        ? 'A IA respondeu, mas os cortes propostos não passaram na conferência (tempos fora do vídeo ou duração fora do aceitável).'
        : 'A IA leu os candidatos e não indicou nenhum: nada aqui rende um corte que se explique sozinho.'
      : descartadas
        ? `${descartadas} ${descartadas === 1 ? 'proposta foi descartada' : 'propostas foram descartadas'} na conferência dos tempos.`
        : null;
    return { tipo: 'ok', dados, aviso };
  },
};

export const esquemasDeMomentos: Pick<Esquemas, Canais> = {
  'fontes:lerLink': esquemaLink,
  'fontes:baixar': esquemaBaixar,
  'momentos:abrir': esquemaId,
  'momentos:analisar': esquemaAnalisar,
  'ia:sugerirMomentos': esquemaId,
};
