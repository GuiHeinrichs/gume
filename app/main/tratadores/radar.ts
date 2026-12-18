// Tratadores do Radar: buscar virais, raio-X, leitura da IA, pautas e as fontes da busca.
import { shell } from 'electron';
import fs from 'node:fs';
import { esquemaBuscarRadar, esquemaChaveDoRaioX, esquemaFontesDoRadar, esquemaLinkExterno, esquemaMarcarPauta, esquemaPerfis, esquemaRaioX } from '../../../shared/esquemas';
import { idDoEndereco } from '../../../shared/radar';
import type { PerfilConferido, Radar, Tarefa } from '../../../shared/tipos';
import { lerAjuste } from '../banco/ajustes';
import type { Banco } from '../banco/banco';
import { ErroDeUso, listarCriadores } from '../banco/criadores';
import {
  abrirRadar,
  CHAVE_VALIDA,
  gravarFontesDoRadar,
  guardarBusca,
  guardarLeitura,
  guardarPautas,
  guardarRaioX,
  hashtagsDoRadar,
  listarRaiosX,
  marcarPauta,
  raioXDoMotor,
  removerRaioX,
  type BuscaDoMotor,
  type RaioXDoMotor,
} from '../banco/radar';
import { bancoAtual, fila, naPasta, noMotor, tarefaNoMotor } from '../estado';
import { lerViral, sugerirPautas, validarPautas } from '../ia/radar';
import type { Esquemas, Tratadores } from '../ipc';
import { clienteDaIa, comoSugestao, fontesDeContexto, registrarUso, regrasPara, semChave } from './ia';

type Canais =
  | 'radar:abrir'
  | 'radar:buscar'
  | 'radar:raioX'
  | 'radar:removerRaioX'
  | 'radar:fontes'
  | 'radar:conferirPerfis'
  | 'ia:lerViral'
  | 'ia:sugerirPautas'
  | 'pautas:marcar'
  | 'sistema:abrirLink';

const RADAR = { tipo: 'radar', id: 0 } as const;
const nf = new Intl.NumberFormat('pt-BR');



function enfileirarRaioX(url: string): Tarefa {
  const banco = bancoAtual();
  const alvo = { tipo: 'radar', id: idDoEndereco(url) } as const;
  const emAndamento = fila.ativa('raio-x', alvo);
  if (emAndamento) return emAndamento;
  const { tarefa } = fila.enfileirar({
    tipo: 'raio-x',
    titulo: `Raio-X: ${url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}`,
    alvo,
    rodar: async (controle) => {
      const r = await tarefaNoMotor<RaioXDoMotor>(controle, 'raioXDoViral', { url });
      guardarRaioX(banco, r, r.meta.url || url);
      return r.chave;
    },
  });
  return tarefa;
}

function fontesPermitidas(banco: Banco): string[] {
  return listarCriadores(banco)
    .map((c) => (c.tipo === 'proprio' ? 'Gameplay própria (gravações da pessoa)' : `${c.nome} (fala em ${c.idioma}${c.credito ? `, crédito ${c.credito}` : ''})`));
}

const imagem = (arquivo: string | null, chave: string): string | null => {
  if (!arquivo) return null;
  try {
    return fs.readFileSync(naPasta('dados', 'analises', chave, arquivo)).toString('base64');
  } catch {
    return null;
  }
};

// as hashtags dos virais entram nas sugestões de post
fontesDeContexto.hashtagsDoRadar = (banco) => hashtagsDoRadar(banco);

export const tratadoresDoRadar: Pick<Tratadores, Canais> = {
  'radar:abrir': () => abrirRadar(bancoAtual()),

  'radar:buscar': ({ dias, vertical }) => {
    const banco = bancoAtual();
    const emAndamento = fila.ativa('radar', RADAR);
    if (emAndamento) return emAndamento;
    const { tarefa } = fila.enfileirar({
      tipo: 'radar',
      titulo: `Radar: virais dos últimos ${dias} ${dias === 1 ? 'dia' : 'dias'}`,
      alvo: RADAR,
      rodar: async (controle) => {
        const busca = await tarefaNoMotor<BuscaDoMotor>(controle, 'buscarVirais', { dias, vertical });
        guardarBusca(banco, busca);
        return busca.videos.length;
      },
    });
    return tarefa;
  },

  'radar:raioX': ({ url }) => enfileirarRaioX(url),
  'radar:removerRaioX': (chave) => {
    const banco = bancoAtual();
    removerRaioX(banco, chave);
    return abrirRadar(banco);
  },

  'radar:fontes': (fontes) => {
    const banco = bancoAtual();
    try {
      new RegExp(fontes.filtro || 'gta', 'i');
    } catch {
      throw new ErroDeUso('O filtro de tema não é uma expressão válida.');
    }
    gravarFontesDoRadar(banco, fontes);
    return abrirRadar(banco);
  },

  'radar:conferirPerfis': async ({ perfis }) => {
    bancoAtual();
    const r = await noMotor<{ perfis: Record<string, unknown>[] }>('conferirPerfis', { perfis });
    return r.perfis.map(
      (p): PerfilConferido => ({
        perfil: String(p.u),
        existe: p.ok === true,
        nome: p.nome ? String(p.nome) : null,
        posts: Number(p.posts ?? 0),
        temaPct: p.gtaPct == null ? null : Math.round(Number(p.gtaPct) * 100),
        recentes: Number(p.gtaRecentes ?? 0),
        mediana: p.medViews == null ? null : Number(p.medViews),
        medianaDoTema: p.medViewsGta == null ? null : Number(p.medViewsGta),
        porSemana: p.porSemana == null ? null : Math.round(Number(p.porSemana) * 10) / 10,
        ultimoPostHoras: p.ultimoPost == null ? null : Math.round(Number(p.ultimoPost)),
      }),
    );
  },

  'ia:lerViral': async (chave) => {
    const banco = bancoAtual();
    const ia = clienteDaIa(banco);
    if (!ia) return semChave();
    const r = raioXDoMotor(banco, chave);
    if (!r) throw new ErroDeUso('Esse raio-X não existe mais.');
    const m = r.meta;
    const metricas = [
      m.views != null ? `${nf.format(m.views)} views` : null,
      m.views_por_hora != null ? `${nf.format(m.views_por_hora)} views/h` : null,
      m.engajamento != null ? `engajamento ${(m.engajamento * 100).toFixed(1)}%` : null,
      m.duracao != null ? `${Math.round(m.duracao)} s` : null,
      m.formato,
      m.som ? `som: ${m.som}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    const resposta = await lerViral(ia.cliente, ia.modelo, lerAjuste(banco, 'conta.sobre', ''), {
      titulo: String(m.titulo ?? ''),
      canal: String(m.canal ?? ''),
      plataforma: String(m.plataforma ?? ''),
      metricas,
      transcricao: r.transcricao,
      comentarios: r.comentarios,
      gancho: imagem(r.gancho, chave),
      visaoGeral: imagem(r.visaoGeral, chave),
    });
    registrarUso(banco, 'raio-x', ia.modelo, null, resposta);
    return comoSugestao(resposta, (d) => {
      const leitura = {
        gancho: d.gancho.trim(),
        formato: d.formato.trim(),
        estrutura: d.estrutura.trim(),
        edicao: d.edicao.trim(),
        porque: d.porque.trim(),
        serveDeReferencia: d.serveDeReferencia,
        observacao: d.observacao.trim(),
      };
      guardarLeitura(banco, chave, leitura);
      return listarRaiosX(banco).find((x) => x.chave === chave) ?? null;
    });
  },

  'ia:sugerirPautas': async () => {
    const banco = bancoAtual();
    const ia = clienteDaIa(banco);
    if (!ia) return semChave();
    const raios = listarRaiosX(banco).filter((r) => r.leitura?.serveDeReferencia !== false);
    const radar = abrirRadar(banco);
    const referencias = raios.length
      ? raios.slice(0, 8).map((r) => ({
          url: r.url,
          titulo: r.titulo,
          canal: r.canal,
          numeros: [r.views != null ? `${nf.format(r.views)} views` : null, r.vph != null ? `${nf.format(r.vph)} views/h` : null].filter(Boolean).join(' · '),
          leitura: r.leitura
            ? `Gancho: ${r.leitura.gancho}\nFormato: ${r.leitura.formato}\nEstrutura: ${r.leitura.estrutura}\nEdição: ${r.leitura.edicao}\nPor que viralizou: ${r.leitura.porque}\n${r.leitura.observacao}`
            : '',
        }))
      : (radar.busca?.videos ?? []).slice(0, 12).map((v) => ({
          url: v.url,
          titulo: v.titulo,
          canal: v.canal,
          numeros: `${nf.format(v.views)} views · ${nf.format(v.vph)} views/h${v.outlier ? ` · ${v.outlier}x a base do canal` : ''}`,
          leitura: '',
        }));
    if (!referencias.length) return { tipo: 'sem-sugestao', motivo: 'Busque os virais (ou tire o raio-X de algum) antes de pedir pautas.' };
    const resposta = await sugerirPautas(ia.cliente, ia.modelo, {
      conta: lerAjuste(banco, 'conta.sobre', ''),
      aprendizado: fontesDeContexto.aprendizado(banco),
      regras: regrasPara(banco, 'corte', 'gancho'),
      fontesPermitidas: fontesPermitidas(banco),
      hashtags: hashtagsDoRadar(banco),
      referencias,
    });
    registrarUso(banco, 'pautas', ia.modelo, null, resposta);
    return comoSugestao(resposta, (d) => {
      const pautas = validarPautas(d, referencias.map((r) => r.url));
      if (!pautas.length) return null;
      guardarPautas(banco, pautas);
      return abrirRadar(banco).pautas;
    });
  },

  'pautas:marcar': ({ id, situacao }): Radar => {
    const banco = bancoAtual();
    marcarPauta(banco, id, situacao);
    return abrirRadar(banco);
  },

  'sistema:abrirLink': async ({ url }) => {
    await shell.openExternal(url);
    return null;
  },
};

export const esquemasDoRadar: Pick<Esquemas, Exclude<Canais, 'radar:abrir' | 'ia:sugerirPautas'>> = {
  'radar:buscar': esquemaBuscarRadar,
  'radar:raioX': esquemaRaioX,
  'radar:removerRaioX': esquemaChaveDoRaioX,
  'radar:fontes': esquemaFontesDoRadar,
  'radar:conferirPerfis': esquemaPerfis,
  'ia:lerViral': esquemaChaveDoRaioX,
  'pautas:marcar': esquemaMarcarPauta,
  'sistema:abrirLink': esquemaLinkExterno,
};

export { CHAVE_VALIDA };
