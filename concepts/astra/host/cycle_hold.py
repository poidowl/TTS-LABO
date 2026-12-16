"""Unseen pitches and a different carrier. Keep all exploratory gates fixed."""
from pathlib import Path
from collections import Counter
import sys
import tempfile

import numpy as np
from scipy.io import wavfile

from cycle_shift import across_phases
from cycle_stress import gates


def probe(encode):
    out = {}
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "control.wav"
        for kind in ("alternate", "alt_40", "alt_30", "alt_25", "alt_20",
                     "flat", "noise_30", "noise_20", "phase", "subtone", "random"):
            totals = Counter()
            per_pitch = {}
            for hz in (163, 221, 267, 327, 371):
                row = Counter()
                for j in range(5):
                    rng = np.random.default_rng(78563 + 7*hz + j)
                    t = np.arange(36*240) * hz / 24000. + (j+.17)/5.
                    p = 2*np.pi*t
                    def wave(u):
                        return (np.sin(u) + .45*np.sin(2*u) - .32*np.sin(3*u)
                                + .15*np.sin(4*u) - .07*np.sin(7*u))
                    base = wave(p)
                    delta = 18/510.
                    if kind.startswith("alt"):
                        y = base * (1 + delta*(-1.)**np.floor(t))
                    elif kind == "phase":
                        y = wave(p + .05*np.cos(p/2))
                    elif kind == "subtone":
                        y = base + delta*np.sin(p/2)
                    elif kind == "random":
                        y = base * (1 + delta*rng.standard_normal(200)[t.astype(int)])
                    else:
                        y = base.copy()
                    if "_" in kind:
                        noise = rng.standard_normal(len(t))
                        db = float(kind.split("_")[1])
                        y += noise * np.sqrt((base@base)/(noise@noise)) * 10**(-db/20)
                    pcm = np.rint(.09*y*32767.).astype("<i2")
                    wavfile.write(path, 24000, pcm)
                    raw = np.frombuffer(encode(path), "u1", offset=16).reshape(-1, 52)
                    f = (raw[:, 0].astype(int) + 256*raw[:, 1].astype(int)) / 32.
                    idx = np.flatnonzero(f)
                    middle = (idx >= 12) & (idx < 24)
                    x = across_phases(pcm/32768., f)[middle]
                    size, agree, shape, split = gates(x)
                    row.update(total=12, voiced=int(middle.sum()), raw=int((raw[12:24, 3] >= 9).sum()),
                               size=int(size.sum()), agree=int(agree.sum()), shape=int(shape.sum()),
                               split=int(split.sum()))
                totals.update(row)
                per_pitch[str(hz)] = dict(row)
            out[kind] = dict(all=dict(totals), by_pitch=per_pitch)
    return out


if __name__ == "__main__":
    import json
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    try:
        from analysis import encode
    finally:
        sys.path.pop(0)
    print(json.dumps(probe(encode)))
