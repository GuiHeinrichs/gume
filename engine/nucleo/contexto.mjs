// Contexto de execução do motor: de onde ler e onde gravar, ajustes, e para onde vai a saída.
// Quem chama (CLI em scripts/, ou o app) monta o contexto; o motor nunca lê process.argv,
// não encerra o processo e não escreve direto no terminal.
import { AsyncLocalStorage } from 'node:async_hooks';
import path from 'node:path';

const als = new AsyncLocalStorage();

// Erro esperado (uso incorreto, arquivo que falta, falha de ferramenta): tem mensagem pronta para a pessoa.
export class ErroMotor extends Error {
  constructor(mensagem, { codigo = 1 } = {}) {
    super(mensagem);
    this.name = 'ErroMotor';
    this.codigo = codigo;
  }
}

export function falhar(mensagem, codigo = 1) {
  throw new ErroMotor(mensagem, { codigo });
}

// raiz:   onde ficam assets/ e bin/ (repositório, ou a pasta de recursos do app)
// dados:  radar, momentos, transcrições, cortes.csv...
// saida:  uma pasta por corte renderizado
// config: o conteúdo do config.json (ou os ajustes do app, no mesmo formato)
// base:   caminhos mostrados à pessoa são relativos a esta pasta
// log:    resultado (uma linha por chamada) · aviso: andamento e alertas · eco: saída crua de ferramentas
// progresso(fracao, etapa): andamento da tarefa (fracao de 0 a 1, ou null quando não dá para medir)
// sinal:  AbortSignal para cancelar · argv: argumentos originais da linha de comando, quando houver
// comoInstalar: onde a pessoa instala o que falta, para completar "Instale ..." nas mensagens
export function criarContexto({ raiz, dados, saida, config, base, log, aviso, eco, progresso, sinal, argv, comoInstalar } = {}) {
  if (!raiz) throw new Error('criarContexto: falta "raiz"');
  return {
    raiz,
    dados: dados || path.join(raiz, 'data'),
    saida: saida || path.join(raiz, 'output'),
    config: config || {},
    base: base || raiz,
    log: log || (() => {}),
    aviso: aviso || (() => {}),
    eco: eco || (() => {}),
    progresso: progresso || (() => {}),
    sinal: sinal || null,
    argv: argv || null,
    comoInstalar: comoInstalar || 'em Ajustes → Ferramentas',
  };
}

// Contexto da chamada em andamento. Com { opcional: true } devolve null fora de uma chamada do motor.
export function contexto({ opcional = false } = {}) {
  const c = als.getStore();
  if (!c && !opcional) throw new Error('Função do motor chamada fora de um contexto (use uma entrada do motor).');
  return c || null;
}

// Transforma `async (params, ctx) => ...` numa entrada do motor: as funções do núcleo chamadas
// lá dentro (ytdlp, transcribe, findBin...) enxergam o mesmo contexto sem recebê-lo por parâmetro.
export function entrada(fn) {
  const f = (params, ctx) => {
    if (!ctx) throw new Error(`${fn.name || 'entrada'}: falta o contexto`);
    return als.run(ctx, () => fn(params, ctx));
  };
  Object.defineProperty(f, 'name', { value: fn.name });
  return f;
}
