# Gume no terminal

Acha os melhores momentos de um vídeo longo e monta o corte vertical 9:16 com legenda. Roda no seu PC, sem conta e sem chave de IA.

É a linha de comando do [Gume](https://github.com/GuiHeinrichs/gume), o app de Windows que também cuida da fila, das regras da conta e da publicação.

## Começar

Precisa do [Node 24](https://nodejs.org/). Pelo código:

```powershell
git clone https://github.com/GuiHeinrichs/gume.git
cd gume
node cli/gume.mjs instalar
```

Nos exemplos abaixo, `gume` é o mesmo que `node cli/gume.mjs`.

```powershell
gume momentos "https://www.youtube.com/watch?v=ID" --audio
gume cortar "https://www.youtube.com/watch?v=ID" --start 1:54 --end 2:26 --hook "DEU RUIM"
```

O corte sai em `gume-cortes/`, com uma prévia em imagem e a legenda em `.srt`.

## Comandos

| Comando | O que faz |
| --- | --- |
| `gume instalar` | Instala ffmpeg, yt-dlp e Whisper. Com `--conferir`, só mostra o que falta; com `--pasta`, põe o Whisper (até 4 GB com o modelo) em outro disco |
| `gume momentos <link ou arquivo>` | Lista os melhores trechos por mais repetidos, volume, chat e fala |
| `gume cortar <link ou arquivo>` | Gera o vertical com gancho e legenda |
| `gume radar --query "tema"` | Mostra o que está subindo no YouTube Shorts e no TikTok |

`gume <comando> --help` mostra todas as opções.

## Em scripts e com agentes

Com `--json`, o stdout traz só o resultado, e o andamento vai para o stderr. O código de saída é 0 quando deu certo.

```powershell
gume momentos live.mp4 --json > momentos.json
```

## Bom saber

- Testado no Windows. No Mac e no Linux, instale ffmpeg e yt-dlp por conta própria; ainda não testamos lá.
- A CLI não publica nada e não lê os dados do app. Os ajustes e o cache ficam em `%LOCALAPPDATA%\Gume\cli`.
- Você responde pelo que publica: dê o crédito ao criador e respeite os direitos dele.
