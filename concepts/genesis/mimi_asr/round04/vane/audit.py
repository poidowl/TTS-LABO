"""Compare an utterance with a VANE table, or build a local table from timed WAVs."""

from pathlib import Path
import argparse, json, wave
import numpy as np
from scipy.signal import resample_poly
import vane


def mel(path):
    # Same sampling, padding, FFT and triangles as ASR-04 kit/features.py.
    with wave.open(str(path)) as w:
        sr = w.getframerate()
        if w.getnchannels() != 1 or w.getsampwidth() != 2 or sr < 16000 or sr % 100:
            raise ValueError(
                "Expected mono 16-bit PCM, sample rate >= 16k and divisible by 100"
            )
        x = np.frombuffer(w.readframes(w.getnframes()), "<i2").astype("d") / 32768
    n = len(x) // (sr // 100)
    if n < 1:
        raise ValueError("empty clip")
    a = resample_poly(x[: n * (sr // 100)], 16000, sr)
    z = np.lib.stride_tricks.sliding_window_view(
        np.pad(a, (200, 200), mode="edge"), 400
    )[80::160][:n]
    energy = np.abs(np.fft.rfft(z * np.hanning(400), n=512, axis=1)) ** 2
    axis = np.linspace(0, 8000, 257)
    edges = 700 * np.expm1(np.linspace(np.log1p(50 / 700), np.log1p(7650 / 700), 34))
    u, v, w = [edges[i : i + 32, None] for i in range(3)]
    filt = np.maximum(0, np.minimum((axis - u) / (v - u), (w - axis) / (w - v)))
    p = energy @ filt.T
    return p / max(p.mean(), 1e-12)


def example(folder):
    x = mel(folder / "voice.wav")
    events = json.loads((folder / "events.json").read_text())
    row = []
    group = None
    end = 0
    for e in events:
        a, s, t = e["symbol"], e["lo"], e["hi"]
        if (
            not isinstance(a, str)
            or not a
            or "|" in a
            or type(s) != int
            or type(t) != int
            or not end <= s < t <= len(x)
        ):
            raise ValueError("invalid or overlapping phone run")
        if row and e.get("group") != group:
            row.append(("_", s, s))
        group = e.get("group")
        row.append((a, s, t))
        end = t
    return x, row


def audit(folder, table):
    x, row = example(folder)
    v = vane.trajectory(x)
    out = []
    baseline = float(np.nanmean(v[:, 2])) if np.isfinite(v[:, 2]).any() else None
    for (a, l, t), (b, s, h) in zip(row, row[1:]):
        if "_" in (a, b) or t != s:
            continue
        key = a + "|" + b
        target = table["pairs"].get(key)
        item = {
            "pair": key,
            "ms": int(10 * t),
            "examples": target["n"] if target else 0,
        }
        if not np.isfinite(v[t]).all():
            item["status"] = "no coverage"
        elif not target:
            item["status"] = "unknown pair"
        else:
            diff = v[t] - target["meanD"]
            if "relative" in target:
                item["relativeD"] = (v[t] - baseline).round(4).tolist()
                item["relativeDeltaD"] = (
                    (v[t] - baseline - target["relative"]["meanD"]).round(4).tolist()
                )
            item.update(
                status="observed",
                D=v[t].round(4).tolist(),
                meanD=np.round(target["meanD"], 4).tolist(),
                deltaD=diff.round(4).tolist(),
            )
        out.append(item)
    return dict(offsets_ms=table["offsets_ms"], utteranceD=baseline, joins=out)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("folders", nargs="+", type=Path)
    action = p.add_mutually_exclusive_group(required=True)
    action.add_argument("--fit", type=Path)
    action.add_argument("--table", type=Path)
    a = p.parse_args()
    if a.fit:
        result = vane.fit(example(d) for d in a.folders)
        with a.fit.open("x") as f:
            json.dump(result, f, indent=2, allow_nan=False)
    else:
        table = vane.read_table(a.table)
        print(
            json.dumps([audit(d, table) for d in a.folders], indent=2, allow_nan=False)
        )
