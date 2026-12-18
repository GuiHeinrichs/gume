// Regras da conta: a lista que a pessoa escreve, o bloco que entra nos pedidos à IA, a conferência do
// Revisor (com um cliente de mentira) e a trava na publicação.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Banco } from '../../app/main/banco/banco';
import { gravarCamera, gravarCriador } from '../../app/main/banco/criadores';
import { abrirCorte, chaveDaEdicao, criarCorte, gravarCorte, mapaDoCorte, pedidoDeRender, registrarPrevia, type ResultadoDoRender } from '../../app/main/banco/editor';
import { pedidoDePublicacao } from '../../app/main/banco/fila';
import { gravarFonte } from '../../app/main/banco/fontes';
import {
  chaveDaConferencia,
  conferenciaDoCorte,
  dispensarRegra,
  gravarRegra,
  guardarConferencia,
  listarRegras,
  montarVereditos,
  regrasAtivas,
  removerRegra,
  textoDasRegras,
  travasDoCorte,
} from '../../app/main/banco/regras';
import type { ClienteIa } from '../../app/main/ia/pedir';
import { conferirCorte, descreverMapa, entenderRegra, type CorteParaConferir } from '../../app/main/ia/regras';
import { sugerirGanchos } from '../../app/main/ia/sugestoes';
import { esquemaCriador, esquemaEdicao, esquemaGravarCorte, esquemaRegra } from '../../shared/esquemas';
import type { EdicaoCorte, MapaDoQuadro } from '../../shared/tipos';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-regras-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const regra = (texto: string, resto: Partial<{ area: string; rigor: string; ativa: boolean; id: number }> = {}) =>
  esquemaRegra.parse({ texto, area: 'geral', rigor: 'aviso', ativa: true, como: '', ...resto });

const SEM_TEXTO_NA_CAMERA = 'Nunca colocar texto em cima da câmera do streamer';

/** Um banco com um criador com webcam, um vídeo dele e um corte "Webcam + jogo" com gancho. */
function comUmCorte() {
  const banco = new Banco(':memory:');
  const cellbit = gravarCriador(
    banco,
    esquemaCriador.parse({ nome: 'Cellbit', status: 'liberado', credito: '@cellbitlives', idioma: 'pt-BR', apelidos: [], canais: [], permissao: '', permissaoEm: null, comprovante: '', notas: '' }),
  );
  gravarCamera(banco, { criadorId: cellbit.id, nome: 'principal', x: 0, y: 460, w: 384, h: 242, larguraRef: 1920, alturaRef: 1080, principal: true });
  const arquivo = path.join(tmp, `live-${Math.random().toString(36).slice(2)}.mp4`);
  fs.writeFileSync(arquivo, 'x');
  const fonte = gravarFonte(banco, { caminho: arquivo, titulo: 'live', duracao: 600, largura: 1920, altura: 1080, fps: 30, temAudio: true }, cellbit.id);
  const pasta = fs.mkdtempSync(path.join(tmp, 'cortes-'));
  const previas = fs.mkdtempSync(path.join(tmp, 'previas-'));
  const id = criarCorte(banco, pasta, { fonteId: fonte.id, trechos: [{ inicio: 30, fim: 62 }], gancho: 'ELE SÓ PEDIU UMA BIKE' }, false);
  const abrir = () => abrirCorte(banco, id, previas);
  const gravar = (edicao: Partial<EdicaoCorte>, post: Partial<{ legenda: string; hashtags: string }> = {}): void => {
    const c = abrir();
    gravarCorte(banco, esquemaGravarCorte.parse({ id, titulo: c.titulo, edicao: { ...c.edicao, ...edicao }, post: { legenda: c.post.legenda, hashtags: c.post.hashtags, ia: false, ...post } }));
  };
  /** Guarda uma conferência do corte como ele está agora, com a situação dada para cada regra ligada. */
  const conferir = (situacao: 'cumpre' | 'quebra' | 'nao-avaliada', correcao = { campo: 'nenhum', valor: '' }): void => {
    const c = abrir();
    const regras = regrasAtivas(banco);
    guardarConferencia(banco, id, {
      chave: chaveDaConferencia(chaveDaEdicao(c.edicao as EdicaoCorte), c.post, regras),
      base: 'previa',
      resumo: 'resumo',
      vereditos: montarVereditos(regras, regras.map((r) => ({ regra: r.id, situacao, porque: 'O gancho entra 126 px na câmera.', comoCorrigir: 'Ponha o gancho abaixo da câmera.', correcao }))),
    });
  };
  return { banco, id, previas, abrir, gravar, conferir };
}

describe('regras da conta', () => {
  it('guarda, edita, desliga e apaga; texto repetido não entra duas vezes', () => {
    const banco = new Banco(':memory:');
    const a = gravarRegra(banco, regra(`  ${SEM_TEXTO_NA_CAMERA}  `, { area: 'tela', rigor: 'trava' }));
    const b = gravarRegra(banco, regra('O gancho tem no máximo 7 palavras', { area: 'gancho' }));
    expect(listarRegras(banco)).toMatchObject([
      { id: a, texto: SEM_TEXTO_NA_CAMERA, area: 'tela', rigor: 'trava', ativa: true, placar: [] },
      { id: b, area: 'gancho', rigor: 'aviso' },
    ]);
    expect(() => gravarRegra(banco, regra(SEM_TEXTO_NA_CAMERA.toUpperCase()))).toThrow(/já está na lista/);
    // editar a própria regra com o mesmo texto não é repetição
    gravarRegra(banco, regra(SEM_TEXTO_NA_CAMERA, { id: a, area: 'tela', rigor: 'aviso', ativa: false }));
    expect(listarRegras(banco)[0]).toMatchObject({ rigor: 'aviso', ativa: false });
    expect(regrasAtivas(banco).map((r) => r.id)).toEqual([b]);
    removerRegra(banco, b);
    expect(listarRegras(banco).map((r) => r.id)).toEqual([a]);
    expect(() => gravarRegra(banco, regra('Outra regra', { id: 999 }))).toThrow(/não existe mais/);
    // o esquema do canal recusa regra vazia e assunto inventado
    expect(esquemaRegra.safeParse({ texto: 'oi', area: 'tela', rigor: 'trava', ativa: true, como: '' }).success).toBe(false);
    expect(esquemaRegra.safeParse({ texto: 'Uma regra', area: 'audio', rigor: 'trava', ativa: true, como: '' }).success).toBe(false);
  });

  it('tem um teto, porque todas as regras vão em cada pedido à IA', () => {
    const banco = new Banco(':memory:');
    for (let i = 0; i < 40; i++) gravarRegra(banco, regra(`Regra número ${i}`));
    expect(() => gravarRegra(banco, regra('A quadragésima primeira'))).toThrow(/40 regras no máximo/);
  });

  it('cada pedido à IA leva só as regras do assunto dele, mais as gerais', async () => {
    const banco = new Banco(':memory:');
    gravarRegra(banco, regra(SEM_TEXTO_NA_CAMERA, { area: 'tela', rigor: 'trava' }));
    gravarRegra(banco, regra('O gancho tem no máximo 5 palavras', { area: 'gancho' }));
    gravarRegra(banco, regra('No máximo 5 hashtags', { area: 'post' }));
    gravarRegra(banco, regra('Nada de palavrão', { area: 'geral' }));
    gravarRegra(banco, regra('Desligada', { area: 'gancho', ativa: false }));

    expect(regrasAtivas(banco, ['post']).map((r) => r.texto)).toEqual(['No máximo 5 hashtags', 'Nada de palavrão']);
    const doGancho = textoDasRegras(regrasAtivas(banco, ['gancho', 'tela']));
    expect(doGancho).toContain(`- [Na tela] ${SEM_TEXTO_NA_CAMERA}`);
    expect(doGancho).toContain('- [Gancho] O gancho tem no máximo 5 palavras');
    expect(doGancho).toContain('- [Geral] Nada de palavrão');
    expect(doGancho).not.toContain('hashtags');
    expect(doGancho).not.toContain('Desligada');
    expect(textoDasRegras([])).toBe('');

    // no pedido de gancho, as regras entram no fim das instruções, depois dos critérios gerais
    const pedidos: { system: string }[] = [];
    const cliente: ClienteIa = {
      messages: {
        parse: async (params) => {
          pedidos.push(params as { system: string });
          return { parsed_output: { ganchos: [] }, stop_reason: 'end_turn', usage: null };
        },
      },
    };
    const contexto = { conta: '', criador: 'Cellbit', proprio: false, credito: '@cellbitlives', idiomaDaFala: 'pt-BR', tituloDaFonte: 'live', duracao: 30, gancho: '', fala: '', aprendizado: '', hashtagsDoRadar: [] };
    await sugerirGanchos(cliente, 'm', { ...contexto, regras: doGancho });
    await sugerirGanchos(cliente, 'm', contexto);
    expect(pedidos[0]?.system.endsWith(doGancho)).toBe(true);
    expect(pedidos[0]?.system.indexOf('Até 7 palavras')).toBeLessThan(pedidos[0]?.system.indexOf('Regras da conta') ?? -1);
    expect(pedidos[1]?.system).not.toContain('Regras da conta');
  });
});

describe('posição do gancho', () => {
  it('cortes antigos abrem com a posição padrão e a chave da edição não muda por causa disso', () => {
    const { banco, id, abrir, gravar } = comUmCorte();
    const antes = abrir();
    expect(antes.edicao?.ganchoPosicao).toBe('padrao');
    const chavePadrao = chaveDaEdicao(antes.edicao as EdicaoCorte);

    // um corte guardado antes de a opção existir não tem o campo
    const { ganchoPosicao: _fora, ...antiga } = antes.edicao as EdicaoCorte;
    banco.rodar('update cortes set edicao = :e where id = :id', { id, e: JSON.stringify(antiga) });
    expect(abrir().edicao?.ganchoPosicao).toBe('padrao');
    expect(chaveDaEdicao(antiga as EdicaoCorte)).toBe(chavePadrao);
    expect(esquemaEdicao.parse(antiga).ganchoPosicao).toBe('padrao');

    gravar({ ganchoPosicao: 'jogo' });
    const depois = abrir();
    expect(depois.edicao?.ganchoPosicao).toBe('jogo');
    expect(chaveDaEdicao(depois.edicao as EdicaoCorte)).not.toBe(chavePadrao);
    expect(pedidoDeRender(depois, { rascunho: true, pasta: tmp, cacheWhisper: tmp })).toMatchObject({ ganchoPosicao: 'jogo', layout: 'split' });
  });

  it('a prévia guarda o mapa do quadro que o motor devolveu', () => {
    const { banco, id, previas, abrir } = comUmCorte();
    const mapa: MapaDoQuadro = { camera: { topo: 0, base: 608 }, gancho: { topo: 482, base: 688 }, legenda: null, emoji: null };
    const r: ResultadoDoRender = { pasta: tmp, arquivo: 'corte.mp4', previa: '', layout: 'split', duracao: 32, legenda: 'sem legenda', blocos: 0, enfase: [], srtTexto: '', mapa };
    fs.mkdirSync(path.join(previas, String(id)), { recursive: true });
    fs.writeFileSync(path.join(previas, String(id), 'corte.mp4'), 'x');
    registrarPrevia(banco, id, chaveDaEdicao(abrir().edicao as EdicaoCorte), r);
    expect(abrir().previa).toMatchObject({ desatualizada: false, mapa });
    expect(mapaDoCorte(banco, id, 'previa')).toEqual(mapa);
    expect(mapaDoCorte(banco, id, 'final')).toBeNull();
  });
});

describe('conferência do corte', () => {
  it('fica para trás quando a edição, o post ou as regras mudam', () => {
    const { banco, abrir, gravar, conferir } = comUmCorte();
    const a = gravarRegra(banco, regra(SEM_TEXTO_NA_CAMERA, { area: 'tela', rigor: 'trava' }));
    expect(abrir().regras).toBeNull();

    conferir('cumpre');
    expect(abrir().regras).toMatchObject({ desatualizada: false, base: 'previa', travas: 0, vereditos: [{ regraId: a, situacao: 'cumpre', comoCorrigir: '', correcao: null }] });

    gravar({ gancho: 'OUTRO GANCHO' });
    expect(abrir().regras?.desatualizada).toBe(true);
    conferir('cumpre');
    gravar({}, { hashtags: '#gta6 #cellbit' });
    expect(abrir().regras?.desatualizada).toBe(true);
    conferir('cumpre');
    // mexer na placa de vídeo não muda o vídeo nem a conferência
    gravar({ gpu: true });
    expect(abrir().regras?.desatualizada).toBe(false);

    // regra nova, regra editada e regra desligada mudam o que foi conferido
    const b = gravarRegra(banco, regra('O gancho tem no máximo 7 palavras', { area: 'gancho' }));
    expect(abrir().regras?.desatualizada).toBe(true);
    conferir('cumpre');
    gravarRegra(banco, regra('O gancho tem no máximo 5 palavras', { id: b, area: 'gancho' }));
    expect(abrir().regras?.desatualizada).toBe(true);
    conferir('cumpre');
    gravarRegra(banco, regra('O gancho tem no máximo 5 palavras', { id: b, area: 'gancho', ativa: false }));
    expect(abrir().regras?.desatualizada).toBe(true);
  });

  it('monta um veredito por regra: sem resposta vira "não avaliada" e correção inválida é descartada', () => {
    const regras = [
      { id: 1, texto: 'A', area: 'tela' as const, rigor: 'trava' as const, como: '' },
      { id: 2, texto: 'B', area: 'gancho' as const, rigor: 'aviso' as const, como: '' },
      { id: 3, texto: 'C', area: 'post' as const, rigor: 'aviso' as const, como: '' },
      { id: 4, texto: 'D', area: 'post' as const, rigor: 'aviso' as const, como: '' },
    ];
    const vereditos = montarVereditos(regras, [
      { regra: 1, situacao: 'quebra', porque: ' cobre a câmera ', comoCorrigir: ' desça o gancho ', correcao: { campo: 'ganchoPosicao', valor: 'jogo' } },
      { regra: 2, situacao: 'quebra', porque: 'longo', comoCorrigir: '', correcao: { campo: 'ganchoPosicao', valor: 'no meio' } },
      // uma regra que cumpre não carrega correção, mesmo que a IA mande uma
      { regra: 3, situacao: 'cumpre', porque: 'ok', comoCorrigir: 'nada', correcao: { campo: 'hashtags', valor: '#gta6' } },
      // veredito de uma regra que não foi pedida é ignorado
      { regra: 99, situacao: 'quebra', porque: '', comoCorrigir: '', correcao: { campo: 'nenhum', valor: '' } },
    ]);
    expect(vereditos.map((v) => [v.regraId, v.situacao, v.correcao])).toEqual([
      [1, 'quebra', { campo: 'ganchoPosicao', valor: 'jogo' }],
      [2, 'quebra', null],
      [3, 'cumpre', null],
      [4, 'nao-avaliada', null],
    ]);
    expect(vereditos[0]).toMatchObject({ porque: 'cobre a câmera', comoCorrigir: 'desça o gancho', texto: 'A', rigor: 'trava', dispensada: false });
    expect(vereditos[2]?.comoCorrigir).toBe('');

    // a dispensa da pessoa continua valendo enquanto a mesma regra continua quebrada
    const dispensados = vereditos.map((v) => ({ ...v, dispensada: true }));
    const denovo = montarVereditos(regras, [
      { regra: 1, situacao: 'quebra', porque: '', comoCorrigir: '', correcao: { campo: 'nenhum', valor: '' } },
      { regra: 2, situacao: 'cumpre', porque: '', comoCorrigir: '', correcao: { campo: 'nenhum', valor: '' } },
    ], dispensados);
    expect(denovo.map((v) => v.dispensada)).toEqual([true, false, false, false]);
    const regraMudou = montarVereditos([{ ...regras[0]!, texto: 'A, mais rígida' }], [{ regra: 1, situacao: 'quebra', porque: '', comoCorrigir: '', correcao: { campo: 'nenhum', valor: '' } }], dispensados);
    expect(regraMudou[0]?.dispensada).toBe(false);
  });

  it('regra de trava quebrada segura a publicação até corrigir ou a pessoa dispensar', () => {
    const { banco, id, previas, abrir, gravar, conferir } = comUmCorte();
    const trava = gravarRegra(banco, regra(SEM_TEXTO_NA_CAMERA, { area: 'tela', rigor: 'trava' }));
    gravarRegra(banco, regra('A legenda do post termina com uma pergunta', { area: 'post' }));
    const publicar = (): unknown => pedidoDePublicacao(banco, id, previas, null);
    const SEM_VIDEO = /O vídeo do corte não está na pasta/;

    // sem conferência, as regras não seguram nada (o que falta aqui é só o vídeo)
    expect(publicar).toThrow(SEM_VIDEO);

    conferir('quebra', { campo: 'ganchoPosicao', valor: 'jogo' });
    const quebrado = abrir();
    expect(quebrado.regras).toMatchObject({ travas: 1 });
    // só a regra de trava segura; a de aviso quebrada não
    expect(travasDoCorte(quebrado.regras)).toEqual([`Regra quebrada: "${SEM_TEXTO_NA_CAMERA}". O gancho entra 126 px na câmera.`]);
    expect(publicar).toThrow(/As regras da conta seguram este corte.*em cima da câmera.*Seguir mesmo assim/s);

    // "Seguir mesmo assim": a pessoa decide, o corte volta a poder ir
    dispensarRegra(banco, id, trava, true);
    expect(abrir().regras).toMatchObject({ travas: 0, vereditos: [{ dispensada: true }, { dispensada: false }] });
    expect(publicar).toThrow(SEM_VIDEO);
    dispensarRegra(banco, id, trava, false);
    expect(publicar).toThrow(/seguram este corte/);
    expect(() => dispensarRegra(banco, id, 999, true)).toThrow(/não foi conferido com essa regra/);

    // corrigir muda o corte: a conferência velha deixa de segurar (ninguém viu o corte novo)
    gravar({ ganchoPosicao: 'jogo' });
    expect(abrir().regras).toMatchObject({ desatualizada: true });
    expect(travasDoCorte(abrir().regras)).toEqual([]);
    expect(publicar).toThrow(SEM_VIDEO);
    conferir('cumpre');
    expect(publicar).toThrow(SEM_VIDEO);
    expect(conferenciaDoCorte(null, 'x')).toBeNull();
  });

  it('o placar de cada regra mostra como ela se saiu nos cortes conferidos', () => {
    const { banco, id, conferir } = comUmCorte();
    const a = gravarRegra(banco, regra(SEM_TEXTO_NA_CAMERA, { area: 'tela', rigor: 'trava' }));
    conferir('quebra');
    expect(listarRegras(banco)[0]).toMatchObject({ id: a, placar: [{ corteId: id, titulo: 'ELE SÓ PEDIU UMA BIKE', situacao: 'quebra' }] });
    conferir('cumpre');
    expect(listarRegras(banco)[0]?.placar).toMatchObject([{ situacao: 'cumpre' }]);
  });
});

describe('o Revisor', () => {
  const uso = { input_tokens: 900, output_tokens: 120, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  function clienteFalso(resposta: unknown): { cliente: ClienteIa; pedidos: { system: string; messages: { content: { type: string; text?: string }[] }[] }[] } {
    const pedidos: { system: string; messages: { content: { type: string; text?: string }[] }[] }[] = [];
    return {
      pedidos,
      cliente: {
        messages: {
          parse: async (params) => {
            pedidos.push(params as (typeof pedidos)[number]);
            return { parsed_output: resposta, stop_reason: 'end_turn', usage: uso };
          },
        },
      },
    };
  }
  const regras = [
    { id: 7, texto: SEM_TEXTO_NA_CAMERA, area: 'tela' as const, rigor: 'trava' as const, como: '' },
    { id: 9, texto: 'No máximo 5 hashtags', area: 'post' as const, rigor: 'aviso' as const, como: '' },
  ];
  const mapa: MapaDoQuadro = { camera: { topo: 0, base: 608 }, gancho: { topo: 482, base: 688 }, legenda: { topo: 1330, base: 1548 }, emoji: null };
  const corte: CorteParaConferir = {
    conta: 'Cortes de GTA 6',
    criador: 'Cellbit',
    credito: '@cellbitlives',
    idiomaDaFala: 'pt-BR',
    tituloDaFonte: 'live de sexta',
    duracao: 32,
    trechos: 1,
    enquadramento: 'split',
    temCamera: true,
    gancho: 'ele só pediu uma bike',
    ganchoSegundos: 0,
    ganchoPosicao: 'padrao',
    legendaModo: 'transcrever',
    legendaSrt: '1\n00:00:00,000 --> 00:00:02,000\nme empresta a bike\n',
    enfase: [{ t: 12.5, emoji: '💀' }],
    dublagem: false,
    postLegenda: 'Ele só queria uma bike 💀\n\n🎮 @cellbitlives',
    hashtags: '#gta6 #cellbit',
    mapa,
    quadros: { jpegBase64: 'QUJD', tempos: [0.5, 5.8, 11, 16.3, 21.5, 26.8], colunas: 3, de: 'previa' },
  };

  it('o mapa do quadro vai em frases, com a conta de pixels já feita', () => {
    const texto = descreverMapa(mapa);
    expect(texto).toContain('Câmera do streamer: de 0 a 608 px');
    expect(texto).toContain('O gancho entra 126 px na faixa da câmera.');
    expect(texto).toContain('A legenda fica fora da faixa da câmera.');
    expect(descreverMapa({ ...mapa, gancho: { topo: 644, base: 850 } })).toContain('O gancho fica fora da faixa da câmera.');
    expect(descreverMapa({ ...mapa, camera: null })).toContain('não tem câmera separada');
    expect(descreverMapa(null)).toContain('não disponível');
  });

  it('recebe os quadros, as regras com o id de cada uma e o corte como vai ao ar', async () => {
    const resposta = {
      vereditos: [
        { regra: 7, situacao: 'quebra', porque: 'A linha de cima do gancho fica sobre a câmera.', comoCorrigir: 'Ponha o gancho abaixo da câmera.', correcao: { campo: 'ganchoPosicao', valor: 'jogo' } },
        { regra: 9, situacao: 'cumpre', porque: 'São 2 hashtags.', comoCorrigir: '', correcao: { campo: 'nenhum', valor: '' } },
      ],
      resumo: '1 regra quebrada: o gancho cobre a câmera',
    };
    const { cliente, pedidos } = clienteFalso(resposta);
    const r = await conferirCorte(cliente, 'claude-opus-5-5', regras, corte);
    expect(r).toMatchObject({ tipo: 'ok', dados: resposta, uso: { entrada: 900, saida: 120 } });

    const conteudo = pedidos[0]?.messages[0]?.content ?? [];
    expect(conteudo.map((b) => b.type)).toEqual(['image', 'text']);
    const texto = conteudo[1]?.text ?? '';
    expect(texto).toContain('6 quadros da prévia, em 3 colunas');
    expect(texto).toContain(`<regra id="7" assunto="Na tela" rigor="trava a publicação">${SEM_TEXTO_NA_CAMERA}</regra>`);
    expect(texto).toContain('<regra id="9" assunto="Post" rigor="aviso">No máximo 5 hashtags</regra>');
    expect(texto).toContain('Gancho na tela: "ELE SÓ PEDIU UMA BIKE" (5 palavras), o corte inteiro, posição "Padrão (sobre a emenda entre a câmera e o jogo)"');
    expect(texto).toContain('O gancho entra 126 px na faixa da câmera.');
    expect(texto).toContain('🎮 @cellbitlives');
    expect(texto).toContain('Hashtags: #gta6 #cellbit');
    expect(texto).toContain('Zooms com emoji: 12.5 s 💀');
    expect(pedidos[0]?.system).toContain('Devolva exatamente um veredito para cada regra recebida');

    // sem render em dia: nenhum quadro vai, e o pedido avisa que a tela não foi vista
    const sem = clienteFalso(resposta);
    await conferirCorte(sem.cliente, 'm', regras, { ...corte, quadros: null, mapa: null });
    const semQuadros = sem.pedidos[0]?.messages[0]?.content ?? [];
    expect(semQuadros.map((b) => b.type)).toEqual(['text']);
    expect(semQuadros[0]?.text).toContain('Não há quadros');
    expect(semQuadros[0]?.text).toContain('Mapa do quadro: não disponível');
  });

  it('entende uma regra escrita à mão livre, sabendo das que já existem', async () => {
    const entendida = { texto: 'Nunca colocar texto (gancho, legenda ou emoji) sobre a câmera do streamer.', area: 'tela', rigor: 'trava', como: 'Olha os quadros e o mapa do quadro.', duvida: '' };
    const { cliente, pedidos } = clienteFalso(entendida);
    const r = await entenderRegra(cliente, 'm', { conta: 'Cortes de GTA 6', rascunho: ' nunca colocar texto em cima da cam do streamer, quando tiver cam ', existentes: [regras[1]!] });
    expect(r).toMatchObject({ tipo: 'ok', dados: entendida });
    const texto = pedidos[0]?.messages[0]?.content[0]?.text ?? '';
    expect(texto).toContain('<regra>\nnunca colocar texto em cima da cam do streamer, quando tiver cam\n</regra>');
    expect(texto).toContain('- No máximo 5 hashtags');
    expect(pedidos[0]?.system).toContain('Ele não ouve o áudio');
  });
});
