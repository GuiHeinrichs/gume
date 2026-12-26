// Monta, numa pasta temporária, uma mesa de cortes pequena no formato antigo (output/, data/, config.json).
import fs from 'node:fs';
import path from 'node:path';

// imagem válida de 1x1 pixel, para a miniatura carregar de verdade
const IMAGEM = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const post = ({ titulo, fonte, legenda, status = '', agendar = '' }) => `# ${titulo}

- Arquivo: output\\x\\corte.mp4
- Fonte: ${fonte}
- Duração: 30s · layout split · sem legenda

## Legenda do post (TikTok)

${legenda}

## Hashtags

#gta6 #gtavi

## Publicação

- Status: ${status}
- Agendar: ${agendar}
- Conteúdo gerado por IA: não

## Checklist antes de postar

- [x] Tenho direito de usar essa fonte (gameplay própria ou criador que libera cortes, com crédito)
`;

// agendadoPara: o horário do corte que está na fila (quem usa o relógio de verdade passa uma data à frente).
export function montarMesa(raiz, { agendadoPara = '2026-12-09 9:00' } = {}) {
  const escrever = (rel, conteudo) => {
    const arquivo = path.join(raiz, rel);
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, typeof conteudo === 'string' || Buffer.isBuffer(conteudo) ? conteudo : JSON.stringify(conteudo, null, 1));
  };

  escrever('config.json', {
    youtube_cookies: 'D:\\cookies.txt',
    radar: { buscas: ['gta 6'] },
    whisper: { python: 'D:\\whisper\\python.exe', models_dir: 'D:\\whisper\\models', home: 'D:\\whisper', model: 'large-v3-turbo' },
    publicar: { chrome: 'C:\\chrome.exe', perfil: 'D:\\perfil', porta: 9333 },
  });

  escrever('data/criadores.json', {
    criadores: [
      {
        nome: 'Cellbit',
        apelidos: ['cellbit'],
        status: 'liberado',
        credito: '@cellbitlives',
        idioma: 'pt-BR',
        permissao: 'Confirmada em 26/11/2026.',
        permissao_em: '2026-11-26',
        canais: [{ plataforma: 'YouTube', nome: 'Lives do Cellbit', endereco: 'https://www.youtube.com/@CellbitLives', id_canal: 'UC2' }],
        cameras: [
          { nome: 'principal', x: 4, y: 122, w: 447, h: 245, principal: true },
          { nome: 'com o navegador aberto', x: 1392, y: 172, w: 528, h: 296 },
        ],
      },
      { nome: 'alanzoka', apelidos: ['alanzoka'], status: 'pendente', credito: '', permissao: '' },
      // "liberado" sem dizer como a permissão foi dada não passa: entra como pendente
      { nome: 'Sem prova', apelidos: ['semprova'], status: 'liberado', permissao: '' },
    ],
  });

  // 1: publicado, do Cellbit (casa pelo crédito na legenda)
  escrever('output/2026-12-01_cellbit-uber/post.md', post({
    titulo: 'ELE SÓ QUERIA O CARRO DO UBER',
    fonte: 'Live do Cellbit (https://www.youtube.com/watch?v=abc) [2 trechos]',
    legenda: 'Roubou o carro do Uber, o motorista correu e pediu nota 💀\n\n🎮 @cellbitlives',
    status: 'postado em 2026-12-01 18:30',
  }));
  escrever('output/2026-12-01_cellbit-uber/corte.json', { dur: 29.2, layout: 'split', legenda: 'nenhuma', start: 10.6 });
  escrever('output/2026-12-01_cellbit-uber/corte.mp4', 'video');
  escrever('output/2026-12-01_cellbit-uber/previa.jpg', IMAGEM);

  // 2: enviado ao TikTok com horário lá na frente
  escrever('output/2026-12-02_cellbit-bike/post.md', post({
    titulo: 'PEDIU UMA BIKE PRA LUCIA',
    fonte: 'Live do Cellbit (https://www.youtube.com/watch?v=def)',
    legenda: '"Lucia, resolve aí pra mim" 🚲 Ela resolveu...\n\n🎮 @cellbitlives',
    status: `agendado para ${agendadoPara} (enviado em 2026-12-02 12:21)`,
  }));
  escrever('output/2026-12-02_cellbit-bike/corte.mp4', 'video');

  // 3: pronto, sem horário, sem crédito na legenda (casa pelo prefixo do nome)
  escrever('output/2026-12-02_cellbit-baleia/post.md', post({
    titulo: 'ACHOU UMA BALEIA',
    fonte: 'Live do Cellbit (https://www.youtube.com/watch?v=ghi)',
    legenda: 'Achou uma baleia encalhada na praia e foi conferir',
  }));
  escrever('output/2026-12-02_cellbit-baleia/corte.mp4', 'video');

  // 4: de criador pendente
  escrever('output/2026-11-25_alanzoka-pesca/post.md', post({
    titulo: 'A PESCA DEU ERRADO',
    fonte: 'alanzoka (https://www.youtube.com/watch?v=jkl)',
    legenda: 'Foi pescar e voltou sem o barco',
  }));
  escrever('output/2026-11-25_alanzoka-pesca/corte.mp4', 'video');

  // 5: de ninguém conhecido, só com o vídeo (sem post.md), fonte vinda do log antigo
  escrever('output/2026-11-25_gringo-dinheiro/corte.mp4', 'video');
  escrever('data/cortes.csv', [
    'data,nome,fonte,inicio,fim,duracao,layout,arquivo,status,tiktok_url',
    '"2026-11-25","gringo-dinheiro","https://www.youtube.com/watch?v=velho","1:00","1:30","30","blur","output\\2026-11-25_gringo-dinheiro\\corte.mp4","pronto",""',
    '"2026-11-25","gringo-dinheiro","https://www.youtube.com/watch?v=novo","2:00","2:41","41","split","output\\2026-11-25_gringo-dinheiro\\corte.mp4","pronto",""',
  ].join('\n'));

  // pasta que não é um corte
  fs.mkdirSync(path.join(raiz, 'output', 'rascunhos'), { recursive: true });

  escrever('data/desempenho/2026-12-02_itens.json', [
    { item_id: '7000000000000000001', desc: 'Roubou o carro do Uber, o motorista correu e pediu nota 💀 🎮 @cellbitlives  #gta6 #gtavi', play_count: '1473', like_count: '142', comment_count: '0', share_count: '2', favorite_count: '3', post_time: '1796169600' },
    { item_id: '7000000000000000002', desc: 'Um vídeo da conta que não veio de nenhum corte', play_count: '10', like_count: '1' },
  ]);
  escrever('data/desempenho/2026-12-03_itens.json', [
    { item_id: '7000000000000000001', desc: 'legenda editada depois, já não casa pelo texto', play_count: 1600, like_count: 150 },
  ]);
  escrever('data/desempenho/2026-12-02_pagina.txt', 'ignorado');

  return raiz;
}
