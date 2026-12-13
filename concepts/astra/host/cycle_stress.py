"""Generated controls for the repeating-cycle probe. No recorded speech."""
from pathlib import Path
import sys
import tempfile
from collections import Counter

import numpy as np
from scipy.io import wavfile
from scipy.signal import lfilter

from cycle_shift import across_phases, repeating


def signal(kind, hz, seed):
    rng = np.random.default_rng(seed)
    step = 24000 // hz
    t = np.arange(36*240)
    q = t / step
    p = q * 2 * np.pi
    def wave(phase):
        return np.sin(phase) + .29*np.sin(2*phase) + .14*np.sin(3*phase)
    clean = wave(p)
    alt = 18 / 510.
    sign = np.where((t // step) % 2 == 0, 1., -1.)
    if kind == "flat":
        y = clean
    elif kind in ("rise", "fall"):
        slope = np.log((1+alt)/(1-alt))
        shape = np.clip(q - len(q)/(2*step), -16, 16)
        y = clean * np.exp(shape * slope * (1 if kind == "rise" else -1))
    elif kind == "tremolo":
        y = clean * (1 + .3*np.sin(2*np.pi*6*t/24000.))
    elif kind == "vibrato":
        y = wave(p + (hz*.035/6)*np.sin(2*np.pi*6*t/24000.))
    elif kind == "glide":
        y = wave(2*np.pi*np.cumsum(hz * np.linspace(.85, 1.15, len(p)) / 24000.))
    elif kind == "subtone":
        y = clean + alt*np.sin(p/2.)
    elif kind == "phase":
        y = wave(p + .05*np.cos(p/2.))
    elif kind == "smooth_am":
        y = clean * (1 + .05*np.cos(p/2.))
    elif kind == "random_am":
        y = clean * (1 + alt*rng.standard_normal(len(p)//step)[t // step])
    elif kind in ("alternate", "white30", "white20", "coloured20",
                  "alt_white30", "alt_white40", "alt_white20"):
        y = clean * (1 + alt*sign) if kind.startswith("alt") else clean.copy()
        if kind != "alternate":
            db = float(kind[-2:])
            e = rng.standard_normal(len(p))
            if kind == "coloured20":
                e = lfilter([1], [1., -.94], e)
            y += e * 10**(-db/20) * np.sqrt((clean@clean)/(e@e))
    else:
        raise ValueError("unknown signal")
    y *= .09
    assert max(abs(y)) < 1.
    return np.rint(y*32767).astype("<i2")


def gates(x):
    # Exploratory. Freeze these thresholds for the separate pitch sweep.
    size = x[:, 1] >= 9
    agree = size & (x[:, 2] >= .8)
    return size, agree, agree & (x[:, 3] >= .95), agree & (x[:, 4] >= .95)


def evaluate(encode):
    counts = {}
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "control.wav"
        for kind in ("flat", "rise", "fall", "tremolo", "vibrato", "glide",
                     "white30", "white20", "coloured20", "phase", "subtone",
                     "random_am", "smooth_am", "alternate", "alt_white40",
                     "alt_white30", "alt_white20"):
            row = Counter()
            for pitch in (200, 300, 400):
                step = 24000 // pitch
                for j, shift in enumerate([0, step//4, step//2, 3*step//4, step]):
                    y = signal(kind, pitch, 1103 + 11*pitch + j)
                    if kind == "alternate":
                        np.testing.assert_array_equal(y, repeating(pitch))
                    pcm = np.roll(y, shift)
                    wavfile.write(path, 24000, pcm)
                    rows = np.frombuffer(encode(path), "u1", offset=16).reshape(-1, 52)
                    f0 = (rows[:, 0].astype(int) + 256 * rows[:, 1].astype(int)) / 32.
                    active = np.flatnonzero(f0)
                    keep = (active >= 12) & (active < 24)
                    w = across_phases(pcm/32768., f0)[keep]
                    size, agree, shape, split = gates(w)
                    row.update(total=12, voiced=int(keep.sum()), byte9=int((rows[12:24, 3] >= 9).sum()),
                               size=int(size.sum()), agree=int(agree.sum()), shape=int(shape.sum()), split=int(split.sum()))
            counts[kind] = dict(row)
    return counts


if __name__ == "__main__":
    import json
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    try:
        from analysis import encode
    finally:
        sys.path.pop(0)
    print(json.dumps(evaluate(encode)))
