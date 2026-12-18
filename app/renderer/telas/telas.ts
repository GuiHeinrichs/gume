import type { NomeIcone } from '../ui/icones';

export type IdTela = 'hoje' | 'assistente' | 'radar' | 'momentos' | 'corte' | 'fila' | 'conta' | 'desempenho' | 'criadores' | 'regras' | 'ajustes';

export type IdGrupo = 'inicio' | 'criar' | 'publicar' | 'biblioteca';

/** Os grupos da barra lateral, na ordem do caminho de um corte: achar e cortar, depois publicar e medir. */
export const GRUPOS: { id: IdGrupo; rotulo: string | null }[] = [
  { id: 'inicio', rotulo: null },
  { id: 'criar', rotulo: 'Criar' },
  { id: 'publicar', rotulo: 'Publicar' },
  { id: 'biblioteca', rotulo: 'Biblioteca' },
];

/** As abas da tela Ajustes (o guia de configuração manda a pessoa direto para uma delas). */
export type AbaAjustes = 'geral' | 'ia' | 'ferramentas' | 'avancado';

export interface DefTela {
  id: IdTela;
  rotulo: string;
  icone: NomeIcone;
  /** Uma linha sobre o que a tela faz, usada nos atalhos de Hoje. */
  resumo: string;
  grupo: IdGrupo;
}

export const TELAS: DefTela[] = [
  { id: 'hoje', rotulo: 'Hoje', icone: 'hoje', resumo: 'O que pede atenção agora', grupo: 'inicio' },
  { id: 'assistente', rotulo: 'Assistente', icone: 'assistente', resumo: 'Peça cortes numa conversa', grupo: 'inicio' },
  {
    id: 'radar',
    rotulo: 'Radar',
    icone: 'radar',
    resumo: 'Virais e pautas',
    grupo: 'criar',
  },
  {
    id: 'momentos',
    rotulo: 'Momentos',
    icone: 'momentos',
    resumo: 'Trechos de um vídeo longo',
    grupo: 'criar',
  },
  {
    id: 'corte',
    rotulo: 'Corte',
    icone: 'corte',
    resumo: 'Enquadrar, legendar e renderizar',
    grupo: 'criar',
  },
  {
    id: 'fila',
    rotulo: 'Fila',
    icone: 'fila',
    resumo: 'Horários e publicação',
    grupo: 'publicar',
  },
  {
    id: 'conta',
    rotulo: 'Conta',
    icone: 'conta',
    resumo: 'Editar e excluir posts do TikTok',
    grupo: 'publicar',
  },
  {
    id: 'desempenho',
    rotulo: 'Desempenho',
    icone: 'desempenho',
    resumo: 'O que a conta ensinou',
    grupo: 'publicar',
  },
  {
    id: 'criadores',
    rotulo: 'Criadores',
    icone: 'criadores',
    resumo: 'Crédito e câmera de cada streamer',
    grupo: 'biblioteca',
  },
  {
    id: 'regras',
    rotulo: 'Regras',
    icone: 'regras',
    resumo: 'O que a IA segue e o Revisor confere',
    grupo: 'biblioteca',
  },
  { id: 'ajustes', rotulo: 'Ajustes', icone: 'ajustes', resumo: 'Ferramentas e pasta de trabalho', grupo: 'biblioteca' },
];
