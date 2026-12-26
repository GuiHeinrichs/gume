import type { AjustesFerramentas } from '../../../shared/tipos';
import { lerJson, type Banco } from './banco';

export function lerAjuste<T>(banco: Banco, chave: string, padrao: T): T {
  const linha = banco.uma<{ valor: string }>('select valor from ajustes where chave = :chave', { chave });
  return linha ? lerJson(linha.valor, padrao) : padrao;
}

export function gravarAjuste(banco: Banco, chave: string, valor: unknown): void {
  banco.rodar(
    'insert into ajustes (chave, valor) values (:chave, :valor) on conflict (chave) do update set valor = excluded.valor',
    { chave, valor: JSON.stringify(valor) },
  );
}

/** Ajustes do motor, no mesmo formato do config.json que os comandos de terminal usam. */
export type ConfigMotor = Record<string, unknown>;

export const lerConfigMotor = (banco: Banco): ConfigMotor => lerAjuste<ConfigMotor>(banco, 'motor', {});
export const gravarConfigMotor = (banco: Banco, config: ConfigMotor): void => gravarAjuste(banco, 'motor', config);

const PORTA_PADRAO = 9333;
const secao = (config: ConfigMotor, nome: string): Record<string, unknown> => {
  const s = config[nome];
  return s && typeof s === 'object' && !Array.isArray(s) ? (s as Record<string, unknown>) : {};
};
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A parte dos ajustes do motor que a tela Ajustes edita. */
export function ferramentasDoMotor(config: ConfigMotor): AjustesFerramentas {
  const ferramentas = secao(config, 'ferramentas');
  const whisper = secao(config, 'whisper');
  const dublagem = secao(config, 'dublagem');
  const publicar = secao(config, 'publicar');
  return {
    ffmpeg: texto(ferramentas.ffmpeg),
    ffprobe: texto(ferramentas.ffprobe),
    ytdlp: texto(ferramentas['yt-dlp']),
    whisperPython: texto(whisper.python),
    whisperModelos: texto(whisper.models_dir),
    whisperPasta: texto(whisper.home),
    whisperModelo: texto(whisper.model),
    dublagemPython: texto(dublagem.python),
    dublagemPasta: texto(dublagem.home),
    chrome: texto(publicar.chrome),
    chromePerfil: texto(publicar.perfil),
    chromePorta: typeof publicar.porta === 'number' ? publicar.porta : PORTA_PADRAO,
    youtubeCookies: texto(config.youtube_cookies),
  };
}

/** Aponta o Whisper para o ambiente que o app instalou, mantendo o modelo e a pasta de modelos escolhidos. */
export function aplicarWhisperInstalado(config: ConfigMotor, w: { python: string; home: string }): ConfigMotor {
  return { ...config, whisper: { ...secao(config, 'whisper'), python: w.python, home: w.home } };
}

/** Devolve o config com as ferramentas trocadas, sem tocar no resto (buscas, estilo do corte...). */
export function aplicarFerramentas(config: ConfigMotor, f: AjustesFerramentas): ConfigMotor {
  return {
    ...config,
    youtube_cookies: f.youtubeCookies,
    ferramentas: { ...secao(config, 'ferramentas'), ffmpeg: f.ffmpeg, ffprobe: f.ffprobe, 'yt-dlp': f.ytdlp },
    whisper: {
      ...secao(config, 'whisper'),
      python: f.whisperPython,
      models_dir: f.whisperModelos,
      home: f.whisperPasta,
      model: f.whisperModelo,
    },
    dublagem: { ...secao(config, 'dublagem'), python: f.dublagemPython, home: f.dublagemPasta },
    publicar: { ...secao(config, 'publicar'), chrome: f.chrome, perfil: f.chromePerfil, porta: f.chromePorta },
  };
}
