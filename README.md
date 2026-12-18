<p align="center">
  <a href="https://guiheinrichs.github.io/gume/">
    <img src="docs/og.png" alt="Gume: da live de três horas ao corte de trinta segundos" width="820">
  </a>
</p>

# Gume

App de desktop, de código aberto, para quem toca um canal de cortes no TikTok. Ele acha o que está viralizando, aponta os melhores momentos de um vídeo longo, monta o vertical 9:16 com gancho e legenda e agenda o post.

Roda no seu PC, com as suas contas: não existe conta Gume nem servidor no meio do caminho.

[Site](https://guiheinrichs.github.io/gume/) | [Baixar para Windows](https://github.com/GuiHeinrichs/gume/releases) | [Relatar um problema](https://github.com/GuiHeinrichs/gume/issues)

## O caminho de um corte

1. **Radar** mostra o que está subindo agora no YouTube Shorts e nos perfis do TikTok que você acompanha, e tira o raio-X dos melhores para virar pauta.
2. **Momentos** recebe o link de uma live (ou um arquivo) e cruza os trechos mais repetidos, os picos de volume, o chat e a fala para apontar o que vale cortar.
3. **Corte** monta o vertical 9:16: webcam em cima, jogo embaixo, gancho na tela e legenda palavra por palavra. Vídeo gringo ganha legenda ou dublagem em português.
4. **Fila** dá um horário a cada corte e agenda no TikTok, com legenda, hashtags e o crédito do criador que aparece no vídeo.
5. **Desempenho** lê os números da conta e devolve o que aprendeu para as próximas sugestões.

Além das telas:

- **Assistente**: uma conversa que faz o caminho inteiro ("corta o melhor momento da live de ontem e agenda pra amanhã ao meio-dia"). Publicar, agendar e apagar um post só acontecem com o seu clique, a não ser que você ligue o modo automático.
- **Regras da conta**: você escreve em português o que todo corte deve seguir ("nunca colocar texto em cima da câmera do streamer"). A IA lê as regras antes de sugerir, e o Revisor confere o vídeo pronto. Regra de trava quebrada segura a publicação até você corrigir ou decidir seguir mesmo assim.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/hoje-escuro.webp">
  <img src="docs/img/hoje-claro.webp" alt="Tela Hoje do Gume: cortes prontos, posts na fila, o próximo passo sugerido e os próximos horários." width="100%">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/fila-escuro.webp">
  <img src="docs/img/fila-claro.webp" alt="Tela Fila do Gume: a semana com os posts agendados e a lista de cortes prontos sem horário." width="100%">
</picture>

As capturas usam dados de exemplo.

## Instalar

Baixe o instalador mais recente na [página de versões](https://github.com/GuiHeinrichs/gume/releases) e siga o assistente. No primeiro acesso, o guia do app mostra o que falta configurar.

O instalador ainda não é assinado. O Windows mostra o aviso do SmartScreen na primeira vez: escolha "Mais informações" e depois "Executar assim mesmo".

### O que precisa estar na máquina

O Gume não embute as ferramentas pesadas; ele usa as que já estão instaladas e mostra em Ajustes → Ferramentas o que falta.

| O quê | Para quê | Como conseguir |
| --- | --- | --- |
| Windows 10 ou 11 | O app só é montado para Windows por enquanto | |
| ffmpeg | Cortar, enquadrar e renderizar | `winget install Gyan.FFmpeg` |
| yt-dlp | Baixar vídeos e ler os dados de YouTube e TikTok | `winget install yt-dlp.yt-dlp` |
| Python 3.12 com `faster-whisper` | Transcrever as falas (legenda e análise dos momentos). Fica bem mais rápido com placa NVIDIA | [python.org](https://www.python.org/downloads/) e `pip install faster-whisper` |
| Google Chrome | Publicar pelo TikTok Studio, num perfil separado | |
| Chave da API da Anthropic | Sugestões, Revisor e Assistente (Claude) | [console.anthropic.com](https://console.anthropic.com/) |
| Demucs e `edge-tts` (opcional) | Dublagem em português de vídeos em inglês | `pip install demucs edge-tts` |

Sem a chave da IA o app continua cortando e agendando; só as sugestões, o Revisor e o Assistente ficam desligados.

Se o YouTube ou o TikTok começarem a falhar, a primeira coisa é atualizar o yt-dlp: `winget upgrade yt-dlp.yt-dlp`.

## Rodar pelo código

Com o [Node 24](https://nodejs.org/) instalado:

```powershell
git clone https://github.com/GuiHeinrichs/gume.git
cd gume
npm install
npm run dev
```

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Abre o app em modo de desenvolvimento |
| `npm run conferir` | Lint, tipos e testes |
| `npm run test:e2e` | Monta o app e percorre as telas com o Playwright (capturas em `out/e2e/`) |
| `npm run empacotar` | Gera o app em `dist/win-unpacked` |
| `npm run instalador` | Gera `dist/Gume-<versão>-instalador.exe` |
| `node scripts/site.mjs` | Serve a página do projeto (`docs/`) em http://127.0.0.1:4173 |

## Como é por dentro

| Pasta | O que tem |
| --- | --- |
| `app/` | O app de desktop (Electron, React, TypeScript): `main/` (janela, banco, IPC, fila de tarefas, IA), `preload/` (ponte) e `renderer/` (telas) |
| `engine/` | O motor, em JavaScript puro (Node 24): radar, momentos, corte, dublagem, publicação e desempenho. Roda num processo à parte, fora da janela |
| `scripts/` | Os mesmos passos pela linha de comando (`radar.mjs`, `momentos.mjs`, `cortar.mjs`, `dublar.mjs`, `publicar.mjs`). Leem o `config.json` da raiz: copie o `config.example.json` e ajuste os caminhos da sua máquina |
| `shared/` | O contrato entre a janela e o processo principal (canais, esquemas, tipos) |
| `tests/` | Testes do app e do motor (Vitest) e o ponta a ponta (Playwright) |
| `docs/` | A página do projeto, publicada pelo GitHub Pages |

Os dados do app ficam numa pasta de trabalho que você escolhe no primeiro uso: um banco SQLite (`gume.db`), os cortes renderizados e os caches de prévia e transcrição.

## Privacidade

- Vídeos, banco de dados e conversas ficam no seu PC.
- A chave da Anthropic é guardada cifrada pelo Windows e nunca vai para a interface nem para o banco. O que a IA precisa ler (textos, quadros do vídeo) vai direto do seu PC para a API da Anthropic.
- A publicação passa pelo TikTok Studio, num Chrome com perfil próprio e a sua sessão. O Gume não usa a API oficial do TikTok. Por padrão ele preenche o post e espera você clicar em Publicar.

## Uso responsável

Você responde pelo que publica. Dê o crédito ao criador que aparece no vídeo, respeite os direitos de quem você corta e as regras do TikTok e do YouTube, e transforme o material (gancho próprio, legenda, edição) em vez de repostar cru.

O Gume não tem vínculo com o TikTok, o YouTube ou a Anthropic.

## Contribuir

O Gume nasceu numa conta de cortes de GTA 6 e cresceu até virar app. Relatos de problema, sugestões de tela e pull requests são bem-vindos.

- Antes de abrir um pull request, rode `npm run conferir`.
- Mudou alguma tela? `npm run test:e2e` gera as capturas novas para comparar.
- Para uma mudança grande, abra uma issue antes para combinarmos o caminho.

## Licença e créditos

O código do Gume está sob a licença [MIT](LICENSE).

Os emojis dos cortes são do [Twemoji](https://github.com/jdecked/twemoji) (CC-BY 4.0), a fonte é a [Inter](https://rsms.me/inter/) (SIL Open Font License) e os ícones são da [Lucide](https://lucide.dev/) (ISC).

## In English

Gume is an open-source Windows desktop app for people who run clip channels on TikTok. It finds what is going viral, points out the best moments in a long video, builds the 9:16 vertical cut with an on-screen hook and word-by-word captions, and schedules the post. It runs on your own machine with your own Anthropic API key. The interface is in Brazilian Portuguese.
