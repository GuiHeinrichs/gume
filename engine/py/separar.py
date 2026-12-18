"""Separa a voz do resto do áudio com Demucs (CPU) e grava o fundo (jogo + música, sem voz) e a voz.

Uso: python separar.py <entrada> --fundo fundo.wav [--voz voz.wav] --ffmpeg <ffmpeg.exe> [--model htdemucs_ft]

O áudio é lido e gravado pelo ffmpeg do projeto (pipe f32le), sem depender do torchaudio para I/O.
"""
import argparse
import json
import subprocess
import sys
import time

import numpy as np
import torch

SR = 44100


def load_audio(path, ffmpeg):
    cmd = [ffmpeg, "-nostdin", "-v", "error", "-i", path, "-vn", "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"]
    out = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(out, np.float32).reshape(-1, 2).T.copy()  # (2, N)


def save_wav(path, wav, ffmpeg):
    data = np.ascontiguousarray(wav.T, dtype=np.float32).tobytes()
    cmd = [ffmpeg, "-nostdin", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-",
           "-c:a", "pcm_f32le", path]
    subprocess.run(cmd, input=data, check=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("entrada")
    ap.add_argument("--fundo", required=True)
    ap.add_argument("--voz")
    ap.add_argument("--ffmpeg", default="ffmpeg")
    ap.add_argument("--model", default="htdemucs_ft")
    ap.add_argument("--shifts", type=int, default=1)
    a = ap.parse_args()

    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    t0 = time.time()
    torch.set_num_threads(max(1, torch.get_num_threads()))
    model = get_model(a.model)
    model.eval()

    wav = torch.from_numpy(load_audio(a.entrada, a.ffmpeg))
    ref = wav.mean(0)
    mean, std = ref.mean(), ref.std() + 1e-8
    with torch.no_grad():
        src = apply_model(model, ((wav - mean) / std)[None], device="cpu", shifts=a.shifts, split=True,
                          overlap=0.25, progress=False)[0]
    src = src * std + mean
    names = list(model.sources)
    vi = names.index("vocals")
    voz = src[vi]
    fundo = src.sum(0) - voz

    save_wav(a.fundo, fundo.numpy(), a.ffmpeg)
    if a.voz:
        save_wav(a.voz, voz.numpy(), a.ffmpeg)
    print(json.dumps({"fundo": a.fundo, "voz": a.voz, "model": a.model, "secs": round(time.time() - t0, 1)}))


if __name__ == "__main__":
    sys.exit(main())
