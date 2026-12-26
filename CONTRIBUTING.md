# Contribuir com o Gume

Relatos de problema, ideias e pull requests são bem-vindos. *English is welcome in issues and pull requests; the code and the interface are in Brazilian Portuguese.*

## Sem escrever código

- [Relate um problema](https://github.com/GuiHeinrichs/gume/issues/new/choose) com a versão do Gume e a mensagem de erro. Tire chaves, cookies e dados da conta antes de colar.
- Conte como você usa: que tipo de canal, onde travou, o que ainda faz fora do app.

## Preparar o ambiente

Precisa de Windows e [Node 24](https://nodejs.org/).

```powershell
git clone https://github.com/GuiHeinrichs/gume.git
cd gume
npm install
npm run dev
```

Em desenvolvimento, o perfil do app fica em `.gume/`, separado do app instalado. As ferramentas (ffmpeg, yt-dlp, Whisper) podem ser instaladas em **Ajustes → Ferramentas**.

## Antes do pull request

1. Para uma mudança grande, abra uma issue antes para combinarmos o caminho.
2. Rode `npm run conferir` (lint, tipos e testes).
3. Mudou uma tela? `npm run test:e2e` percorre o app e grava capturas em `out/e2e/`. Precisa do ffmpeg.
4. Um assunto por pull request. Mudança de comportamento vem com teste.

## Onde fica cada coisa

- `app/`: janela, banco e telas (Electron, React, TypeScript).
- `engine/`: o motor, em JavaScript puro. Não importa nada de `app/` e recebe pastas e ajustes pelo contexto (`engine/nucleo/contexto.mjs`).
- `shared/`: o contrato entre a janela e o processo principal. Todo canal novo começa em `shared/ipc.ts`.
- `scripts/`: os mesmos passos pela linha de comando.

## O que não entra

- Publicar, apagar ou editar posts sem a pessoa ter pedido ou ligado o automático.
- Mandar vídeos, banco ou chaves para um servidor do projeto: ele não existe, de propósito.
- Tema fixo no código: o Gume serve a qualquer canal de cortes.
