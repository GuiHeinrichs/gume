import type { EntradaCamera, EntradaCriador } from '../../../shared/esquemas';
import type { CanalCriador, Criador, PerfilCamera } from '../../../shared/tipos';
import { lerJson, type Banco, type Linha } from './banco';

/** Erro previsto: a mensagem vai direto para a pessoa. */
export class ErroDeUso extends Error {
  readonly esperado = true;
}

function camera(l: Linha): PerfilCamera {
  return {
    id: Number(l.id),
    criadorId: Number(l.criador_id),
    nome: String(l.nome),
    x: Number(l.x),
    y: Number(l.y),
    w: Number(l.w),
    h: Number(l.h),
    larguraRef: Number(l.largura_ref),
    alturaRef: Number(l.altura_ref),
    principal: Number(l.principal) === 1,
  };
}

const SELECAO = `
  select c.*,
    (select count(*) from cortes k where k.criador_id = c.id) as cortes,
    0 as fora_da_fila
  from criadores c`;

function montar(banco: Banco, linhas: Linha[]): Criador[] {
  const cameras = banco.todas('select * from perfis_camera order by principal desc, id').map(camera);
  return linhas.map((l) => ({
    id: Number(l.id),
    nome: String(l.nome),
    tipo: l.tipo === 'proprio' ? 'proprio' : 'terceiro',
    status: l.status === 'liberado' ? 'liberado' : 'pendente',
    credito: String(l.credito),
    idioma: String(l.idioma),
    apelidos: lerJson<string[]>(l.apelidos, []),
    canais: lerJson<CanalCriador[]>(l.canais, []),
    permissao: String(l.permissao),
    permissaoEm: l.permissao_em ? String(l.permissao_em) : null,
    comprovante: String(l.comprovante),
    notas: String(l.notas),
    cameras: cameras.filter((c) => c.criadorId === Number(l.id)),
    cortes: Number(l.cortes),
    cortesForaDaFila: Number(l.fora_da_fila),
  }));
}

/** Gameplay própria primeiro, depois os outros em ordem alfabética. */
export function listarCriadores(banco: Banco): Criador[] {
  return montar(banco, banco.todas(`${SELECAO} order by c.tipo = 'proprio' desc, c.nome collate nocase`));
}

export function criadorPorId(banco: Banco, id: number): Criador {
  const criador = montar(banco, banco.todas(`${SELECAO} where c.id = :id`, { id }))[0];
  if (!criador) throw new ErroDeUso('Esse criador não existe mais.');
  return criador;
}

export function gravarCriador(banco: Banco, e: EntradaCriador): Criador {
  const agora = new Date().toISOString();
  const repetido = banco.uma<{ id: number }>('select id from criadores where nome = :nome collate nocase', { nome: e.nome });
  if (repetido && Number(repetido.id) !== e.id) throw new ErroDeUso(`Já existe um criador chamado "${e.nome}".`);

  const campos = {
    nome: e.nome,
    // sem trava de permissão: o cadastro serve para o crédito, o idioma e a câmera
    status: 'liberado',
    credito: e.credito,
    idioma: e.idioma,
    apelidos: JSON.stringify(e.apelidos),
    canais: JSON.stringify(e.canais),
    permissao: e.permissao,
    permissao_em: e.permissaoEm,
    comprovante: e.comprovante,
    notas: e.notas,
    agora,
  };

  if (e.id === undefined) {
    const { id } = banco.rodar(
      `insert into criadores (nome, status, credito, idioma, apelidos, canais, permissao, permissao_em, comprovante, notas, criado_em, atualizado_em)
       values (:nome, :status, :credito, :idioma, :apelidos, :canais, :permissao, :permissao_em, :comprovante, :notas, :agora, :agora)`,
      campos,
    );
    return criadorPorId(banco, id);
  }

  const atual = criadorPorId(banco, e.id);
  if (atual.tipo === 'proprio') {
    // A gameplay própria é sempre liberada e não leva crédito: só as anotações mudam.
    banco.rodar('update criadores set notas = :notas, atualizado_em = :agora where id = :id', { notas: e.notas, agora, id: e.id });
  } else {
    banco.rodar(
      `update criadores set nome = :nome, status = :status, credito = :credito, idioma = :idioma, apelidos = :apelidos,
         canais = :canais, permissao = :permissao, permissao_em = :permissao_em, comprovante = :comprovante,
         notas = :notas, atualizado_em = :agora
       where id = :id`,
      { ...campos, id: e.id },
    );
  }
  return criadorPorId(banco, e.id);
}

/** Os cortes do criador removido ficam sem criador (e, por isso, fora da fila). */
export function removerCriador(banco: Banco, id: number): void {
  if (criadorPorId(banco, id).tipo === 'proprio') throw new ErroDeUso('A gameplay própria não pode ser removida.');
  banco.rodar('delete from criadores where id = :id', { id });
}

export function gravarCamera(banco: Banco, e: EntradaCamera): Criador {
  criadorPorId(banco, e.criadorId);
  const campos = {
    criador_id: e.criadorId,
    nome: e.nome,
    x: e.x,
    y: e.y,
    w: e.w,
    h: e.h,
    largura_ref: e.larguraRef,
    altura_ref: e.alturaRef,
    principal: e.principal ? 1 : 0,
  };
  return banco.transacao(() => {
    if (e.principal) banco.rodar('update perfis_camera set principal = 0 where criador_id = :id', { id: e.criadorId });
    if (e.id === undefined) {
      banco.rodar(
        `insert into perfis_camera (criador_id, nome, x, y, w, h, largura_ref, altura_ref, principal)
         values (:criador_id, :nome, :x, :y, :w, :h, :largura_ref, :altura_ref, :principal)`,
        campos,
      );
    } else {
      const { mudancas } = banco.rodar(
        `update perfis_camera set nome = :nome, x = :x, y = :y, w = :w, h = :h, largura_ref = :largura_ref,
           altura_ref = :altura_ref, principal = :principal
         where id = :id and criador_id = :criador_id`,
        { ...campos, id: e.id },
      );
      if (!mudancas) throw new ErroDeUso('Essa posição de câmera não existe mais.');
    }
    // sempre há uma principal quando existe alguma posição
    const temPrincipal = banco.uma('select 1 from perfis_camera where criador_id = :id and principal = 1', { id: e.criadorId });
    if (!temPrincipal) {
      banco.rodar(
        'update perfis_camera set principal = 1 where id = (select min(id) from perfis_camera where criador_id = :id)',
        { id: e.criadorId },
      );
    }
    return criadorPorId(banco, e.criadorId);
  });
}

export function removerCamera(banco: Banco, id: number): void {
  banco.transacao(() => {
    const linha = banco.uma<{ criador_id: number }>('select criador_id from perfis_camera where id = :id', { id });
    if (!linha) return;
    banco.rodar('delete from perfis_camera where id = :id', { id });
    const criador = Number(linha.criador_id);
    if (!banco.uma('select 1 from perfis_camera where criador_id = :criador and principal = 1', { criador })) {
      banco.rodar(
        'update perfis_camera set principal = 1 where id = (select min(id) from perfis_camera where criador_id = :criador)',
        { criador },
      );
    }
  });
}
