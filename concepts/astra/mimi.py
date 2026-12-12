"""MIMI 0.1: falsifiable short-time acoustic rules, no learned weights."""
import argparse
import json

import numpy as np
from scipy.io.wavfile import read
from scipy.signal import butter, sosfilt

SR = 24000
HOP = 120
HP = butter(5, 3000, fs=SR, btype="high", output="sos")


def wav(path):
    sr, x = read(path)
    if sr != SR or x.ndim != 1 or x.dtype != np.int16 or len(x) < HOP:
        raise ValueError("Expected 24 kHz mono PCM16, at least 5 ms")
    return x.astype(float) / 32768


def high(x):
    y = sosfilt(HP, x)
    frames = y[:len(y)//HOP*HOP].reshape(-1, HOP)
    return 10 * np.log10(np.mean(frames**2, axis=1) + 1e-12)


def events(margin, db, baseline):
    indices = np.flatnonzero(margin > 0)
    out = []
    # Group hits with at most 10 ms of intervening non-hits.
    for group in np.split(indices, np.flatnonzero(np.diff(indices) > 3) + 1):
        if not len(group):
            continue
        i = int(group[np.argmax(margin[group])])
        out.append(dict(start_ms=int(group[0])*5, end_ms=int(group[-1]+1)*5,
                        peak_ms=i*5, high_dbfs=round(float(db[i]), 2),
                        baseline_dbfs=round(float(baseline[i]), 2),
                        violation_db=round(float(margin[i]), 2)))
    return sorted(out, key=lambda e: -e['violation_db'])


def verify(x, ref=None):
    db = high(x)
    report = dict(version="MIMI-0.1", samples=len(x), ignored_samples=len(x) % HOP,
                  clear_probability=None, rules={})

    def rule(name, base, threshold, offset=0):
        # Absolute floor and contextual contrast must both be exceeded.
        margin = np.minimum(db + 60, db - base - threshold)
        if offset:
            margin[:offset] = margin[-offset:] = -np.inf
        found = events(margin, db, base)
        evaluated = max(0, len(db) - 2*offset)
        report['rules'][name] = dict(evaluated_frames=evaluated,
            status="REVIEW" if found else ("PASS" if evaluated else "NO_DATA"),
            count=len(found), events=found)

    # Compare against both flanks, leaving a 10 ms guard on each side.
    context = np.zeros_like(db)
    if len(db) >= 21:
        w = np.lib.stride_tricks.sliding_window_view(db, 21)
        context[10:-10] = np.maximum(np.median(w[:, :8], axis=1),
                                     np.median(w[:, -8:], axis=1))
    rule("SOLO", context, 15, 10)
    if ref is not None:
        if len(x) != len(ref):
            raise ValueError("REF requires sample-aligned recordings of equal length")
        rule("REF", high(ref), 9)
    return report


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("input")
    p.add_argument("--ref")
    a = p.parse_args()
    print(json.dumps(verify(wav(a.input), wav(a.ref) if a.ref else None), indent=2))
