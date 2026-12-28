<p align="center">
  <a href="https://guiheinrichs.github.io/gume/">
    <img src="docs/img/demo.gif" alt="Gume demo (text in Portuguese): a three-hour stream becomes a vertical clip with a hook and captions, checked against the account rules and scheduled." width="800">
  </a>
</p>

# Gume

[Português](README.md) | **English**

**The open-source clipping desk: from what's trending to the scheduled post, on your own PC.**

A Windows app for people who run clip channels on TikTok. It finds what is taking off, points out the best moments in a long video, builds the 9:16 cut with an on-screen hook and captions, and schedules the post. There is no Gume account and no server in the middle.

> **The interface is in Brazilian Portuguese only for now.** If you would use Gume in English, [open an issue](https://github.com/GuiHeinrichs/gume/issues) and say so.

[Website (Portuguese)](https://guiheinrichs.github.io/gume/) | [Download for Windows](https://github.com/GuiHeinrichs/gume/releases) | [Report a problem](https://github.com/GuiHeinrichs/gume/issues)

## How a clip gets made

1. **Radar** shows what is rising on YouTube Shorts and on the TikTok profiles you follow, and breaks down why the best ones worked.
2. **Momentos** (moments) takes a stream link or a file and combines four signals to find what is worth cutting: YouTube's most-replayed data, volume peaks, chat activity and speech.
3. **Corte** (cut) builds the vertical video: webcam on top, gameplay below, a hook on screen and word-by-word captions. Foreign videos can get Portuguese captions or dubbing.
4. **Fila** (queue) gives each clip a time slot and schedules it on TikTok with caption, hashtags and creator credit.
5. **Desempenho** (performance) reads the account's numbers and feeds what it learned into the next suggestions.

Three more things tie it together:

- **Account rules.** Write what every clip must follow in plain language ("never put text over the streamer's camera"). The AI reads the rules before suggesting anything, and a reviewer checks the finished video. A broken blocking rule holds the post until you fix or override it.
- **Assistant.** One chat that runs the whole path. Publishing, scheduling and deleting wait for your click unless you turn on automatic mode.
- **Disk cleanup.** In Ajustes → Espaço em disco (Settings → Disk space), Gume deletes the video files of clips published longer ago than you choose, by hand or once a day. It is off by default, shows you the list first and never touches drafts or queued clips. Titles, captions, thumbnails and numbers stay; deleted videos skip the Recycle Bin.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/hoje-escuro.webp">
  <img src="docs/img/hoje-claro.webp" alt="Gume's Today screen: finished clips, queued posts, the suggested next step and upcoming time slots." width="100%">
</picture>

Screenshots use sample data.

## Install

1. Get the latest installer from the [releases page](https://github.com/GuiHeinrichs/gume/releases). It is not code-signed yet, so SmartScreen will warn you: choose "More info", then "Run anyway".
2. In **Ajustes → Ferramentas** (Settings → Tools), click **Instalar o que falta** (Install what's missing). Gume sets up ffmpeg, yt-dlp, Chrome and Whisper. You don't need Python.
3. Optional: add your Anthropic API key for suggestions, the reviewer and the assistant. Anthropic bills you for usage. Cutting and scheduling work without it.

You need 64-bit Windows 10 or 11, and winget. Transcription runs without a GPU, but is much faster on an NVIDIA card.

## Run from source

With [Node 24](https://nodejs.org/):

```powershell
git clone https://github.com/GuiHeinrichs/gume.git
cd gume
npm install
npm run dev
```

`npm run conferir` runs lint, type checks and tests. The engine in `engine/` is plain JavaScript and also runs from the command line through `scripts/`.

## Command line

`node cli/gume.mjs` finds moments, builds the cut and runs the radar without opening the window. Add `--json` for scripts and agents. Messages are in Portuguese for now; see the [guide](cli/README.md).

## Privacy and responsible use

- Videos, database and chats stay on your PC. What the AI needs to read (text and video frames) goes straight from your PC to the Anthropic API. The key is encrypted by Windows.
- Gume publishes by automating TikTok Studio in a separate Chrome profile, not through TikTok's official API. By default it fills in the post and waits for you to click Publish. Automating the site may conflict with the platform's rules: read TikTok's terms and use it at your own risk.
- You are responsible for what you post. Credit the creator, respect their rights, and transform the material instead of reposting it raw.

Gume is not affiliated with TikTok, YouTube or Anthropic.

## Contributing

Issues and pull requests in English are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). Emojis from [Twemoji](https://github.com/jdecked/twemoji) (CC-BY 4.0), [Inter](https://rsms.me/inter/) font (OFL) and [Lucide](https://lucide.dev/) icons (ISC).
