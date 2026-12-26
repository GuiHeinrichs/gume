"""Transcreve áudio/vídeo com faster-whisper (GPU NVIDIA quando há; senão, CPU) e grava .json3 (tempo por palavra, mesmo formato
da legenda automática do YouTube, lido por scripts/lib/core.mjs) e .srt.

Uso: python transcrever.py <entrada> --out <caminho_sem_extensao> [--model large-v3-turbo] [--lang pt]
                           [--models-dir C:/ferramentas/whisper/models] [--cpu]
"""
import argparse
import glob
import json
import os
import re
import site
import subprocess
import sys
import time

import numpy as np


def add_nvidia_dlls():
    # As DLLs de CUDA (cuBLAS/cuDNN) vêm dos pacotes nvidia-* do pip; o Windows precisa achá-las.
    for sp in site.getsitepackages():
        for d in glob.glob(os.path.join(sp, "nvidia", "*", "bin")):
            os.add_dll_directory(d)
            os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")


def cuda_pronta():
    # Ter a placa não basta: sem a cuBLAS o modelo carrega e só falha no meio da transcrição.
    import ctranslate2

    if ctranslate2.get_cuda_device_count() < 1:
        return False
    if sys.platform != "win32":
        return True
    return any(os.path.isfile(os.path.join(d, "cublas64_12.dll")) for d in os.environ["PATH"].split(os.pathsep) if d)


def carregar_modelo(classe, nome, pasta, cpu):
    if not cpu and cuda_pronta():
        try:
            return classe(nome, device="cuda", compute_type="float16", download_root=pasta), "cuda"
        except (RuntimeError, ValueError) as e:  # placa antiga ou sem memória livre
            sys.stderr.write(f"  sem GPU ({e}); usando o processador\n")
    return classe(nome, device="cpu", compute_type="int8", download_root=pasta), "cpu"


def load_audio(path, ffmpeg):
    # Decodifica com o ffmpeg do projeto (16 kHz mono float32), sem depender do PyAV.
    cmd = [ffmpeg, "-nostdin", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"]
    out = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(out, np.float32)


# Frases que o Whisper "ouve" em silêncio ou música, aprendidas das legendas do YouTube no treino.
# Um segmento que é só isso não é fala de ninguém.
ALUCINACOES = re.compile(
    r"^\W*("
    r"(se )?inscrev[ae](-se)?( no canal)?( e ative o sininho)?"
    r"|legendas? (pela|por) comunidade amara\.org"
    r"|obrigad[oa] por assistir(em)?( (o|ao) v[ií]deo)?"
    r"|at[eé] (a )?pr[oó]xima"
    r"|thanks? (you )?for watching"
    r"|please subscribe|subscribe( to (my|the) channel)?"
    r"|subtitles by the amara\.org community"
    r")\W*$",
    re.IGNORECASE,
)


def alucinacao(texto):
    return bool(ALUCINACOES.match(texto.strip()))


def srt_time(t):
    ms = int(round(t * 1000))
    h, ms = divmod(ms, 3600000)
    m, ms = divmod(ms, 60000)
    s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("input")
    ap.add_argument("--out", required=True)
    ap.add_argument("--model", default="large-v3-turbo")
    ap.add_argument("--lang", default=None)
    ap.add_argument("--models-dir", default=None)
    ap.add_argument("--cpu", action="store_true")
    ap.add_argument("--ffmpeg", default="ffmpeg")
    # off = pega tudo (melhor para cortes curtos com grito/barulho de jogo);
    # low = filtro de voz leve (lives longas: mais rápido e evita frase inventada em trecho só de música)
    ap.add_argument("--vad", choices=["off", "low"], default="off")
    a = ap.parse_args()

    if not a.cpu:
        add_nvidia_dlls()
    from faster_whisper import WhisperModel

    t0 = time.time()
    model, device = carregar_modelo(WhisperModel, a.model, a.models_dir, a.cpu)
    audio = load_audio(a.input, a.ffmpeg)
    if not len(audio):
        sys.exit("arquivo sem áudio")
    segments, info = model.transcribe(
        audio,
        language=a.lang,
        word_timestamps=True,
        vad_filter=a.vad == "low",
        vad_parameters=dict(threshold=0.25, min_silence_duration_ms=300, speech_pad_ms=300) if a.vad == "low" else None,
        beam_size=5,
        condition_on_previous_text=False,  # evita "alucinação" repetida em áudio de jogo
    )

    events, srt = [], []
    i = 0
    for seg in segments:
        # descarta trecho que provavelmente não é fala (ruído/música transcrito por engano)
        if seg.no_speech_prob > 0.6 and seg.avg_logprob < -1.0:
            continue
        if alucinacao(seg.text):
            continue
        i += 1
        words = seg.words or []
        events.append({
            "tStartMs": int(seg.start * 1000),
            "dDurationMs": int((seg.end - seg.start) * 1000),
            "segs": [{"utf8": w.word, "tOffsetMs": max(0, int((w.start - seg.start) * 1000))} for w in words]
            or [{"utf8": seg.text}],
        })
        srt.append(f"{i}\n{srt_time(seg.start)} --> {srt_time(seg.end)}\n{seg.text.strip()}\n")
        sys.stderr.write(f"\r  transcrevendo... {seg.end:6.0f}s / {info.duration:.0f}s")
        sys.stderr.flush()
    sys.stderr.write("\n")

    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out + ".json3", "w", encoding="utf-8") as f:
        json.dump({"lang": info.language, "events": events}, f, ensure_ascii=False)
    with open(a.out + ".srt", "w", encoding="utf-8") as f:
        f.write("\n".join(srt))

    print(json.dumps({
        "lang": info.language,
        "lang_prob": round(info.language_probability, 2),
        "duration": round(info.duration, 1),
        "segments": len(events),
        "json3": a.out + ".json3",
        "srt": a.out + ".srt",
        "seconds": round(time.time() - t0, 1),
        "device": device,
    }))


if __name__ == "__main__":
    main()
