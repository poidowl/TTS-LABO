"""Independent PCM measurement on the second utterance. No analysis model."""
import json
from pathlib import Path
import sys
import wave
import numpy as np


def spectrum(path):
    with wave.open(str(path), "rb") as src:
        if src.getparams()[:3] != (1, 2, 48000):
            raise ValueError("Expected 48 kHz PCM16 mono")
        n = src.getnframes()
        data = src.readframes(n)
        if len(data) != 2 * n or n < 1920:
            raise ValueError("Truncated or short WAV")
        x = np.frombuffer(data, "<i2").astype(float) / 32768
    frames = np.lib.stride_tricks.sliding_window_view(x, 1920)[::480]
    active = np.mean(frames**2, axis=1) > 1e-5
    power = np.abs(np.fft.rfft(frames * np.hanning(1920), axis=1))**2
    # 25 Hz bins, sum adjacent bands one third of an octave apart.
    edges = np.rint(5 * 2**(np.arange(19) / 3)).astype(int)
    bands = np.stack([power[:, a:b].sum(axis=1) for a, b in zip(edges, edges[1:])], axis=1)
    shape = bands / np.maximum(bands.sum(axis=1, keepdims=True), 1e-20)
    return 10 * np.log10(np.maximum(shape, 1e-6)), active, n


def compare(root):
    langs = ["ja", "en", "es", "ca"]
    results = {}
    for dest in langs:
        ref, active, n = spectrum(root / "target" / (dest + ".wav"))
        if not active.any():
            raise ValueError("Silent target")
        for src in langs:
            pair = {"windows": int(active.sum())}
            for run in ["register", "estimate", "colour", "reversed"]:
                trial, _, count = spectrum(root / src / run / (dest + ".wav"))
                if n != count or trial.shape != ref.shape:
                    raise ValueError("Duration mismatch")
                delta = np.abs(trial[active] - ref[active]).mean(axis=1)
                tail = int(np.ceil(len(delta) / 10))
                pair[run] = {"mean": float(delta.mean()), "tail": float(np.sort(delta)[-tail:].mean())}
            results[src + "-" + dest] = pair
    return results


if __name__ == "__main__":
    print(json.dumps(compare(Path(sys.argv[1])), allow_nan=False))
