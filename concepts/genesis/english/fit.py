"""Learn optional English spectral shapes from permitted local recordings.

    python3 -B fit.py /private/aligned /private/speaker.laws.json

Pair each 24 kHz mono PCM16 name.wav with name.json in the same folder.
{"sample_rows":[["SIL",1200],["AH0",2400],["N",1200]]} describes 4800
samples in order. Vowels take a CMU stress digit. Counts must partition
the waveform exactly. Keep both inputs and derived rules private.
"""

import argparse
from collections import defaultdict
import json
import os
from pathlib import Path
import wave

import numpy as np
import pyworld as pw

RATE = 24000
HOP = 120  # Local 5 ms analysis windows. Output has no absolute time grid.
PHASES = np.linspace(0.05, 0.95, 7)
VOWELS = "AA AE AH AO AW AY EH ER EY IH IY OW OY UH UW".split()
PHONES = set("B CH D DH F G HH JH K L M N NG P R S SH T TH V W Y Z ZH SIL".split())
PHONES.update(v + stress for v in VOWELS for stress in "012")


def pair(path):
    with wave.open(str(path), "rb") as src:
        if (src.getframerate(), src.getnchannels(), src.getsampwidth()) != (RATE, 1, 2):
            raise ValueError(f"{path.name} requires 24 kHz mono PCM16 WAV")
        n = src.getnframes()
        data = src.readframes(n)
        if len(data) != n * 2:
            raise ValueError(f"Truncated audio in {path.name}")

    meta = json.loads(path.with_suffix(".json").read_text(encoding="utf-8"))
    rows = meta.get("sample_rows") if isinstance(meta, dict) else None
    if not isinstance(rows, list):
        raise ValueError(f"Missing sample_rows for {path.name}")
    spans = []
    start = 0
    for i, item in enumerate(rows):
        if not isinstance(item, list) or len(item) != 2:
            raise ValueError(f"Invalid sample_rows[{i}] for {path.name}")
        symbol, count = item
        if not isinstance(symbol, str) or symbol not in PHONES:
            raise ValueError(f"Invalid phone at sample_rows[{i}] for {path.name}")
        if type(count) is not int or count < 0:
            raise ValueError(f"Invalid sample count at sample_rows[{i}] for {path.name}")
        if symbol != "SIL" and count:
            spans.append((symbol, start, start + count))
        start += count
    if start != n:
        raise ValueError(f"sample_rows total differs from {n} samples in {path.name}")
    return np.frombuffer(data, dtype="<i2").astype(np.float64) / 32768, spans


def shapes(signal, centres):
    # Pad before estimating periods so even short clips have full WORLD
    # windows. F0 is used only to choose the analysis window at each centre.
    pad = RATE // 10
    x = np.pad(signal, pad)
    rough, grid = pw.dio(x, RATE, frame_period=5.0, f0_floor=80.0, f0_ceil=680.0)
    refined = pw.stonemask(x, rough, grid, RATE)
    times = (pad + np.asarray(centres, dtype=float)) / RATE
    f0 = refined[np.rint(times * RATE / HOP).astype(int)]
    f0[~np.isfinite(f0) | (f0 < 75) | (f0 > 700)] = 0

    # Genesis spectral spacing is 93.75 Hz. D4C amplitudes are sampled
    # every 3 kHz and are squared only later by the FS01 encoder.
    power = pw.cheaptrick(x, f0, times, RATE, fft_size=1024)[:, ::4]
    ap = pw.d4c(x, f0, times, RATE, fft_size=1024)[:, ::128]
    valid = np.isfinite(power).all(1) & (power >= 0).all(1)
    valid &= np.isfinite(ap).all(1) & (ap >= 0).all(1) & (ap <= 1).all(1)
    valid &= (power.max(1) > 1e-16) & (power.max(1) < 1e12)
    power = power[valid]
    db = 10 * np.log10(np.maximum(power / power.mean(axis=1, keepdims=True), 1e-8))
    return valid, np.column_stack((db, ap[valid]))


def observations(signal, spans, *, with_duration=False):
    # Partition each label independently. A loud neighbour must not make
    # an empty label eligible. Each phone occurrence gets one vote.
    centres, regions = [], []
    for symbol, start, stop in spans:
        first = len(centres)
        for lo in range(start, stop, HOP):
            hi = min(stop, lo + HOP)
            window = signal[lo:hi]
            if np.mean(window**2) > 1e-6 and np.max(abs(window)) < 0.9999:
                centres.append((lo + hi) / 2)
        if first < len(centres):
            regions.append((symbol, start, stop, first, len(centres)))
    if not centres:
        return
    valid, measured = shapes(signal, centres)
    active = np.flatnonzero(valid)
    for symbol, start, stop, first, last in regions:
        a, b = np.searchsorted(active, [first, last])
        if a == b:
            continue
        phase = (np.asarray(centres[first:last]) - start) / (stop - start)
        phase = phase[valid[first:last]]
        knots = np.column_stack([np.interp(PHASES, phase, lane) for lane in measured[a:b].T])
        yield (symbol, knots, 1000 * (stop - start) / RATE) if with_duration else (symbol, knots)


def fit(folder, *, rhythm=False):
    if not folder.is_dir():
        raise ValueError("Expected a folder of aligned WAV and JSON pairs")
    pool = defaultdict(list)
    durations = defaultdict(list)
    for wav in sorted(folder.glob("*.wav")):
        for symbol, knots, ms in observations(*pair(wav), with_duration=True):
            pool[symbol].append(knots)
            if rhythm and 15 <= ms <= 450:
                durations[symbol].append(ms)
    if not pool:
        raise ValueError("No usable English phone observations")
    phones = {}
    for symbol, examples in sorted(pool.items()):
        # Median in log power resists a few atypical tokens. Restore unit
        # mean power after taking independent medians across the bins.
        rows = np.median(examples, axis=0)
        db = rows[:, :129]
        db -= 10 * np.log10(np.mean(10 ** (db / 10), axis=1, keepdims=True))
        np.maximum(db, -80, out=db)
        phones[symbol] = {"n": len(examples), "rows": rows.round(6).tolist()}
        if durations[symbol]:
            phones[symbol]["rhythm"] = {
                "n": len(durations[symbol]),
                "medianMs": round(float(np.median(durations[symbol])), 3),
            }
    return {"version": "en-1", "phones": phones}


def private_destination(destination):
    parent = destination.parent.resolve(strict=True)
    source_root = Path(__file__).resolve().parents[3]
    for directory in (parent, *parent.parents):
        git = directory / ".git"
        if (directory == source_root or git.is_file() or (git / "HEAD").exists()
                or ((directory / "HEAD").is_file() and (directory / "objects").is_dir()
                    and (directory / "refs").is_dir())):
            raise ValueError("Keep private laws outside Git checkouts")
    output = parent / destination.name
    if output.exists() or output.is_symlink():
        raise FileExistsError(output)
    return output


def write_laws(folder, destination, *, rhythm=False):
    if not destination.name.endswith(".laws.json"):
        raise ValueError("Expected a .laws.json destination")
    output = private_destination(destination)
    payload = json.dumps(fit(folder, rhythm=rhythm), allow_nan=False, separators=(",", ":")) + "\n"
    # Exclusive creation also protects against a file appearing during fit.
    fd = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as dst:
        dst.write(payload)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--rhythm", action="store_true", help="Also measure stressed phone durations")
    args = parser.parse_args()
    try:
        write_laws(args.folder, args.destination, rhythm=args.rhythm)
    except (ValueError, OSError, wave.Error, EOFError) as exc:
        parser.error(str(exc))
