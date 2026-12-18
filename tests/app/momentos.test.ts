// Fase 3: análise guardada, ordem dos candidatos, conferência do que a IA propõe e a trava de direitos dos links.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { Banco } from '../../app/main/banco/banco';
import { gravarCriador, listarCriadores } from '../../app/main/banco/criadores';
import { criarCorte } from '../../app/main/banco/editor';
import { dadosDaFonte, gravarFonte, listarFontes } from '../../app/main/banco/fontes';
import {
  abrirAnalise,
  analiseDoMotor,
  criadorDoCanal,
  criadorDoLink,
  falasPerto,
  guardarAnalise,
  guardarSugestoes,
  validarSugestao,
  type AnaliseDoMotor,
  type CandidatoDoMotor,
} from '../../app/main/banco/momentos';
import { sugerirMomentos } from '../../app/main/ia/momentos';
import type { ClienteIa } from '../../app/main/ia/pedir';
import { esquemaBaixar, esquemaCriador, esquemaLink, esquemaNovoCorte } from '../../shared/esquemas';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gume-momentos-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const criador = (nome: string, status: 'liberado' | 'pendente', canais: { plataforma: string; nome: string; endereco: string; idCanal: string }[]) =>
  esquemaCriador.parse({ nome, status, credito: `@${nome.toLowerCase()}`, idioma: 'pt-BR', apelidos: [], canais, permissao: status === 'liberado' ? 'Libera cortes com crédito.' : '', permissaoEm: null, comprovante: '', notas: '' });

const candidato = (n: number, inicio: number, score: number, extra: Partial<CandidatoDoMotor> = {}): CandidatoDoMotor => ({
  n,
  pico: inicio + 15,
  inicio,
  fim: inicio + 40,
  score,
  sinais: ['volume 60%'],
  capitulo: null,
  trecho: 'mano olha isso',
  quadros: `candidato-0${n}.jpg`,
  ...extra,
});

const analise = (candidatos: CandidatoDoMotor[], falas = 12): AnaliseDoMotor => ({
  duracao: 600,
  sinais: [{ id: 'volume', nome: 'Volume', pontos: [0, 0.5, 1] }],
  combinado: [0, 0.4, 0.8],
  candidatos,
  notas: ['Sem "mais repetidos": o vídeo veio do computador.'],
  falas,
});

function cenario() {
  const banco = new Banco(':memory:');
  const cellbit = gravarCriador(
    banco,
    criador('Cellbit', 'liberado', [{ plataforma: 'youtube', nome: 'Cellbit Lives', endereco: 'https://www.youtube.com/@CellbitLives', idCanal: 'UC_cellbit' }]),
  );
  const arquivo = path.join(tmp, `live-${Math.random().toString(36).slice(2)}.mp4`);
  fs.writeFileSync(arquivo, 'x');
  const fonte = gravarFonte(banco, { caminho: arquivo, titulo: 'live', duracao: 600, largura: 1920, altura: 1080, fps: 60, temAudio: true }, cellbit.id, {
    dados: { heatmap: [{ start_time: 0, end_time: 6, value: 0.4 }], deslocamento: 120 },
  });
  return { banco, cellbit, fonte };
}

describe('análise de uma fonte', () => {
  it('guarda, marca a fonte como analisada e devolve os candidatos pela força dos sinais', () => {
    const { banco, fonte } = cenario();
    expect(abrirAnalise(banco, fonte.id)).toBeNull();
    expect(listarFontes(banco)[0]?.analisada).toBe(false);
    expect(dadosDaFonte(banco, fonte.id)).toMatchObject({ deslocamento: 120 });

    guardarAnalise(banco, fonte.id, analise([candidato(1, 100, 0.4), candidato(2, 300, 0.9), candidato(3, 480, 0.6, { quadros: null })]));
    expect(listarFontes(banco)[0]?.analisada).toBe(true);
    const a = abrirAnalise(banco, fonte.id);
    expect(a?.candidatos.map((c) => c.n)).toEqual([2, 3, 1]);
    expect(a?.temFala).toBe(true);
    expect(a?.sugeridaEm).toBeNull();
    expect(a?.candidatos[0]?.quadros).toMatch(new RegExp(`^gume-media://momento/${fonte.id}/candidato-02\\.jpg\\?v=\\d+$`));
    expect(a?.candidatos[1]?.quadros).toBeNull();
    expect(analiseDoMotor(banco, fonte.id)?.candidatos).toHaveLength(3);
  });

  it('quem a IA indicou vem primeiro; analisar de novo descarta as sugestões antigas', () => {
    const { banco, fonte } = cenario();
    guardarAnalise(banco, fonte.id, analise([candidato(1, 100, 0.4), candidato(2, 300, 0.9)]));
    guardarSugestoes(banco, fonte.id, { '1': { trechos: [{ inicio: 104, fim: 130 }], gancho: 'ELE CAIU DE NOVO', porque: 'queda no fim', duracao: 26 } });
    const a = abrirAnalise(banco, fonte.id);
    expect(a?.candidatos.map((c) => c.n)).toEqual([1, 2]);
    expect(a?.candidatos[0]?.sugestao?.gancho).toBe('ELE CAIU DE NOVO');
    expect(a?.sugeridaEm).toBeTruthy();

    guardarAnalise(banco, fonte.id, analise([candidato(1, 100, 0.4), candidato(2, 300, 0.9)]));
    const nova = abrirAnalise(banco, fonte.id);
    expect(nova?.candidatos.map((c) => c.n)).toEqual([2, 1]);
    expect(nova?.candidatos.every((c) => c.sugestao === null)).toBe(true);
    expect(nova?.sugeridaEm).toBeNull();
  });

  it('o que a conta ensinou reordena sem passar na frente da IA, e leva o aviso junto', () => {
    const { banco, fonte } = cenario();
    guardarAnalise(banco, fonte.id, analise([candidato(1, 100, 0.9), candidato(2, 300, 0.5), candidato(3, 480, 0.2)]));
    const aprendizado = { avaliar: (c: CandidatoDoMotor) => ({ nota: c.n === 2 ? 1 : 0, motivo: c.n === 2 ? 'duração na faixa que mais rende (20 a 40 s)' : null }), aviso: 'Amostra pequena: 6 cortes.' };
    const pelaConta = abrirAnalise(banco, fonte.id, aprendizado);
    expect(pelaConta?.candidatos.map((c) => c.n)).toEqual([2, 1, 3]);
    expect(pelaConta?.candidatos[0]?.porqueCombina).toBe('duração na faixa que mais rende (20 a 40 s)');
    expect(pelaConta?.candidatos[1]?.porqueCombina).toBeNull();
    guardarSugestoes(banco, fonte.id, { '3': { trechos: [{ inicio: 480, fim: 500 }], gancho: '', porque: 'x', duracao: 20 } });
    const a = abrirAnalise(banco, fonte.id, aprendizado);
    expect(a?.candidatos.map((c) => c.n)).toEqual([3, 2, 1]);
    expect(a?.avisoDoAprendizado).toBe('Amostra pequena: 6 cortes.');
  });

  it('mostra os cortes que já saíram de cada candidato', () => {
    const { banco, fonte } = cenario();
    guardarAnalise(banco, fonte.id, analise([candidato(1, 100, 0.9), candidato(2, 300, 0.5)]));
    const id = criarCorte(banco, path.join(tmp, 'cortes'), esquemaNovoCorte.parse({ fonteId: fonte.id, trechos: [{ inicio: 310, fim: 332 }], gancho: 'OLHA O QUE ELE FEZ' }), false);
    const a = abrirAnalise(banco, fonte.id);
    expect(a?.candidatos.find((c) => c.n === 2)?.cortes).toEqual([{ id, titulo: expect.any(String) }]);
    expect(a?.candidatos.find((c) => c.n === 1)?.cortes).toEqual([]);
  });

  it('apagar a fonte leva a análise junto', () => {
    const { banco, fonte } = cenario();
    guardarAnalise(banco, fonte.id, analise([candidato(1, 100, 0.9)]));
    banco.rodar('delete from fontes where id = :id', { id: fonte.id });
    expect(abrirAnalise(banco, fonte.id)).toBeNull();
  });
});

describe('o que a IA propõe para um candidato', () => {
  const c = { inicio: 100, fim: 140 };
  const proposta = (trechos: { inicio: number; fim: number }[], gancho = '  ELE   NÃO ESPERAVA ') => ({ trechos, gancho, porque: ' reação na hora ' });

  it('aceita trechos perto do candidato, em ordem, e arruma o texto', () => {
    expect(validarSugestao(c, proposta([{ inicio: 120.04, fim: 131.26 }, { inicio: 98, fim: 110 }]), 600)).toEqual({
      trechos: [
        { inicio: 98, fim: 110 },
        { inicio: 120, fim: 131.3 },
      ],
      gancho: 'ELE NÃO ESPERAVA',
      porque: 'reação na hora',
      duracao: 23.3,
    });
  });

  it('descarta o que foge do vídeo, do candidato ou da duração aceitável', () => {
    expect(validarSugestao(c, proposta([{ inicio: 10, fim: 40 }]), 600)).toBeNull(); // longe do candidato
    expect(validarSugestao(c, proposta([{ inicio: 100, fim: 104 }]), 600)).toBeNull(); // curto demais
    expect(validarSugestao(c, proposta([{ inicio: 60, fim: 180 }]), 600)).toBeNull(); // longo demais
    expect(validarSugestao(c, proposta([{ inicio: 100, fim: 120 }, { inicio: 115, fim: 130 }]), 600)).toBeNull(); // sobreposto
    expect(validarSugestao(c, proposta([]), 600)).toBeNull();
    // o fim é preso à duração da fonte
    expect(validarSugestao({ inicio: 560, fim: 600 }, proposta([{ inicio: 570, fim: 640 }]), 600)?.trechos).toEqual([{ inicio: 570, fim: 600 }]);
  });

  it('a fala em volta do candidato vai com os tempos do vídeo', () => {
    const falas = [
      { start: 10, end: 14, text: 'bem longe' },
      { start: 85, end: 89.5, text: 'calma calma' },
      { start: 120, end: 123, text: 'MEU DEUS' },
      { start: 170, end: 172, text: 'depois' },
    ];
    expect(falasPerto(falas, 100, 140)).toBe('[85.0 → 89.5] calma calma\n[120.0 → 123.0] MEU DEUS');
  });

  it('o pedido leva os candidatos com a fala e os critérios de corte', async () => {
    const pedidos: Record<string, unknown>[] = [];
    const cliente: ClienteIa = {
      messages: {
        parse: async (params) => {
          pedidos.push(params as Record<string, unknown>);
          return {
            parsed_output: { escolhidos: [{ candidato: 2, trechos: [{ inicio: 300, fim: 322 }], gancho: 'A FUGA DEU ERRADO', porque: 'batida no fim' }] },
            stop_reason: 'end_turn',
            usage: { input_tokens: 900, output_tokens: 80, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          } as never;
        },
      },
    };
    const r = await sugerirMomentos(cliente, 'claude-opus-5-5', {
      conta: 'cortes de GTA 6',
      criador: 'Cellbit',
      proprio: false,
      idiomaDaFala: 'pt-BR',
      tituloDaFonte: 'live de sábado',
      duracaoDaFonte: 600,
      aprendizado: 'Cortes de 30 a 35 s rendem mais.',
      candidatos: [
        { n: 1, inicio: 100, fim: 140, sinais: ['volume 60%'], capitulo: 'Assalto "ao banco"', fala: '[120.0 → 123.0] MEU DEUS' },
        { n: 2, inicio: 300, fim: 340, sinais: [], capitulo: null, fala: '' },
      ],
    });
    expect(r).toMatchObject({ tipo: 'ok', dados: { escolhidos: [{ candidato: 2, gancho: 'A FUGA DEU ERRADO' }] } });
    const enviado = JSON.stringify(pedidos[0]?.messages);
    expect(enviado).toContain('MEU DEUS');
    expect(enviado).toContain('Cortes de 30 a 35 s rendem mais.');
    expect(enviado).toContain('Fonte: vídeo de Cellbit.');
    expect(enviado).toContain("capitulo=\\\"Assalto 'ao banco'\\\"");
    expect(enviado).toContain('(sem transcrição neste pedaço)');
    expect(String(pedidos[0]?.system)).toContain('Começa no gancho');
    expect(pedidos[0]).not.toHaveProperty('thinking');
  });
});

describe('de quem é o canal de um link', () => {
  const banco = new Banco(':memory:');
  gravarCriador(banco, criador('Cellbit', 'liberado', [{ plataforma: 'youtube', nome: 'Cellbit Lives', endereco: 'https://www.youtube.com/@CellbitLives', idCanal: '' }]));
  gravarCriador(banco, criador('Tonyboy', 'liberado', [{ plataforma: 'twitch', nome: 'tonyboy', endereco: 'twitch.tv/tonyboyoficial', idCanal: '' }]));
  gravarCriador(banco, criador('Speed', 'pendente', [{ plataforma: 'youtube', nome: 'IShowSpeed', endereco: '', idCanal: 'UCspeed123' }]));
  // da mesa antiga, sem canal cadastrado
  gravarCriador(banco, { ...criador('alanzoka', 'liberado', []), credito: '' });
  const criadores = listarCriadores(banco);
  const canal = (parcial: Partial<{ nome: string; id: string; endereco: string; arroba: string }>) => ({ nome: '', id: '', endereco: '', arroba: '', ...parcial });

  it('reconhece o canal pelo @, pelo endereço ou pelo identificador', () => {
    expect(criadorDoCanal(criadores, 'youtube', canal({ arroba: '@cellbitlives' }))?.nome).toBe('Cellbit');
    expect(criadorDoCanal(criadores, 'youtube', canal({ endereco: 'http://youtube.com/@CellbitLives/' }))?.nome).toBe('Cellbit');
    expect(criadorDoCanal(criadores, 'youtube', canal({ id: 'UCspeed123' }))?.nome).toBe('Speed');
    expect(criadorDoCanal(criadores, 'twitch', canal({ id: 'tonyboyoficial', endereco: 'https://www.twitch.tv/tonyboyoficial' }))?.nome).toBe('Tonyboy');
  });

  it('sem canal que bata, acha pelo nome do criador; nome diferente não casa', () => {
    expect(criadorDoCanal(criadores, 'youtube', canal({ nome: 'alanzoka', arroba: '@alanzoka', id: 'UCalan' }))?.nome).toBe('alanzoka');
    expect(criadorDoCanal(criadores, 'youtube', canal({ nome: 'Speed' }))?.nome).toBe('Speed');
    expect(criadorDoCanal(criadores, 'youtube', canal({ nome: 'Cellbit Lives', arroba: '@cellbitlivescortes', id: 'UCoutro' }))).toBeNull();
    expect(criadorDoCanal(criadores, 'tiktok', canal({ arroba: '@cellbitlives' }))).toBeNull();
    expect(criadorDoCanal(criadores, 'youtube', canal({ nome: 'Gaules' }))).toBeNull();
  });

  it('baixar um link liga o canal ao criador achado pelo nome, ou cadastra um novo com o @ como crédito', () => {
    const alan = criadorDoLink(banco, { url: 'https://www.youtube.com/watch?v=a', plataforma: 'youtube', canal: canal({ nome: 'alanzoka', arroba: '@alanzoka', id: 'UCalan', endereco: 'https://www.youtube.com/@alanzoka' }) });
    // veio da mesa sem crédito: ganha o @ do canal, para o robô aceitar publicar
    expect(alan).toMatchObject({ nome: 'alanzoka', status: 'liberado', credito: '@alanzoka', canais: [{ plataforma: 'youtube', idCanal: 'UCalan' }] });
    // a segunda vez acha pelo canal, não duplica e não troca o crédito
    expect(criadorDoLink(banco, { url: 'https://www.youtube.com/watch?v=b', plataforma: 'youtube', canal: canal({ nome: 'outro nome', arroba: '@outro', id: 'UCalan' }) })).toMatchObject({ credito: '@alanzoka', canais: [{ idCanal: 'UCalan' }] });

    const novo = criadorDoLink(banco, { url: 'https://www.youtube.com/watch?v=c', plataforma: 'youtube', canal: canal({ nome: 'Gaules', arroba: '@Gaules', id: 'UCgau' }) });
    expect(novo).toMatchObject({ nome: 'Gaules', credito: '@Gaules', idioma: 'pt-BR', status: 'liberado' });
    expect(listarCriadores(banco).filter((c) => c.nome === 'Gaules')).toHaveLength(1);
  });

  it('o pedido de download precisa de um endereço inteiro e de um pedaço coerente', () => {
    expect(esquemaLink.safeParse({ url: 'youtube.com/watch?v=abc' }).success).toBe(false);
    expect(esquemaLink.safeParse({ url: ' https://www.youtube.com/watch?v=abc ' }).success).toBe(true);
    const url = 'https://www.youtube.com/watch?v=abc';
    expect(esquemaBaixar.safeParse({ url, inicio: null, fim: null }).success).toBe(true);
    expect(esquemaBaixar.safeParse({ url, inicio: 3600, fim: 4200 }).success).toBe(true);
    expect(esquemaBaixar.safeParse({ url, inicio: 3600, fim: null }).success).toBe(false);
    expect(esquemaBaixar.safeParse({ url, inicio: 3600, fim: 3600.5 }).success).toBe(false);
  });
});
