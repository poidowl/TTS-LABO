"""Compare air representations without changing the periodic stream."""

import sys
from pathlib import Path

import numpy as np
from scipy.io.wavfile import read, write
from scipy.signal import butter, sosfilt

from analysis import encode
from astra import decode


def level(y):
    return 10 * np.log10(np.mean(y.reshape(-1, 240) ** 2, 1) + 1e-12)


def spec(y):
    bands = [150, 750, 1500, 3000, 6000, 10500]
    return np.stack(
        [
            level(
                sosfilt(butter(4, [a, b], fs=24000, btype="bandpass", output="sos"), y)
            )
            for a, b in zip(bands, bands[1:])
        ],
        1,
    )


def run(src, folder):
    raw = encode(src)
    folder.mkdir(parents=True, exist_ok=False)
    source = read(src)[1].astype(float) / 32768
    n = len(source) // 240 * 240
    if not n:
        raise ValueError("Need at least 10ms")
    frames = np.frombuffer(raw, "u1", offset=16).reshape(-1, 52)
    v = frames[: n // 240, :2].sum(1) > 0
    L = level(source[:n])
    quiet = (~v) & (L > -70) & (L < -48)
    loud = (~v) & (L >= -48)
    print("frames (weak, loud, voiced)", quiet.sum(), loud.sum(), v.sum())
    if quiet.any():
        print("weak floor fraction", np.mean(frames[: len(v)][quiet, 40:] == 0))
    S = spec(source[:n])
    print("variant,bytes,weak_dB,loud_dB,voiced_dB")
    for name, bands, lo in [
        ("v1", None, -95),
        ("smooth", None, -95),
        ("control", 12, -95),
        ("deep", 12, -115),
        ("fine", 24, -95),
        ("both", 24, -115),
        ("wide", 36, -115),
    ]:
        data = encode(src, bands, lo) if bands else raw
        row = np.frombuffer(data, "u1", offset=16).reshape(-1, 40 + (bands or 12))
        np.testing.assert_array_equal(row[:, :40], frames[:, :40])
        p = folder / (name + (".kexp" if bands else ".koe"))
        p.write_bytes(data)
        sr, y = decode(p, name == "smooth")
        if name == "v1":
            baseline = y
        if name == "control":
            np.testing.assert_array_equal(y, baseline)
        write(p.with_suffix(".wav"), sr, y)
        D = spec(y[:n].astype(float) / 32768)
        vals = []
        for mask in (quiet, loud, v):
            valid = mask[:, None] & (S > -85)
            vals.append(
                round(float(np.mean(abs(D[valid] - S[valid]))), 3)
                if valid.any()
                else "NA"
            )
        print(name, len(data), *vals, sep=",", flush=True)


if __name__ == "__main__":
    run(sys.argv[1], Path(sys.argv[2]))
