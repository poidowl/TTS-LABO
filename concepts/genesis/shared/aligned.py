"""Measure optional acoustic targets from permitted, locally aligned speech.

    python3 -B aligned.py --lang ca /private/pairs /private/voice.laws.json

Each 24 kHz mono PCM16 name.wav needs name.json in the same folder, e.g.
{"sample_rows":[["SIL",720],["ll",1200],["O",2400]]} for 4320 samples.
Use planner requested symbols or stressed CMU vowels for English. Keep
both recordings and derived targets private. Requires NumPy and pyworld.
"""

import argparse
from collections import defaultdict
import json
import os
from pathlib import Path
import sys
import wave

import numpy as np
import pyworld as pw

if __package__ and "." in __package__:
    from ..english import fit as english
else:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from english import fit as english


RATE = english.RATE
# The source labels precede the planners' fallback to acoustic proxies.
SPANISH = set("a e i o u p t k b d g f s ch m n w N r y h".split())
PHONES = {
    "ja": SPANISH | set("I U z j sh ts v cl ky gy ny hy by py my ry kw gw dy ty fy".split()),
    "en": english.PHONES - {"SIL"},
    "es": SPANISH | {"l", "ny", "x"},
    "ca": SPANISH | set("@ E O ny ll l lc rr sh zh jj dz ts z v B D G".split()),
}
VOWELS = set("aeiou@EO") | {v + s for v in english.VOWELS for s in "012"}


def pair(path, lang):
    with wave.open(str(path), "rb") as src:
        if (src.getframerate(), src.getnchannels(), src.getsampwidth()) != (RATE, 1, 2):
            raise ValueError(f"{path.name} requires 24 kHz mono PCM16 WAV")
        n = src.getnframes()
        data = src.readframes(n)
        if len(data) != 2 * n:
            raise ValueError(f"Truncated audio in {path.name}")
    meta = json.loads(path.with_suffix(".json").read_text(encoding="utf-8"))
    rows = meta.get("sample_rows") if isinstance(meta, dict) else None
    if not isinstance(rows, list):
        raise ValueError(f"Missing sample_rows for {path.name}")
    if meta.get("lang", lang) != lang:
        raise ValueError(f"Source language differs from --lang for {path.name}")
    spans = []
    start = 0
    for i, row in enumerate(rows):
        if not isinstance(row, list) or len(row) != 2:
            raise ValueError(f"Invalid sample_rows[{i}] in {path.name}")
        key, count = row
        if not isinstance(key, str) or (key != "SIL" and key not in PHONES[lang]):
            raise ValueError(f"Invalid {lang} phone at sample_rows[{i}] in {path.name}")
        if type(count) is not int or count < 0 or count > n - start:
            raise ValueError(f"Invalid sample count at sample_rows[{i}] in {path.name}")
        if key != "SIL" and count:
            spans.append((key, start, start + count))
        start += count
    if start != n:
        raise ValueError(f"sample_rows total differs from {n} samples in {path.name}")
    return np.frombuffer(data, dtype="<i2").astype(np.float64) / 32768, spans


def vowel_registers(signal, spans):
    # Keep one estimate per vowel. Neither a long silence nor a sustained
    # vowel should dominate the speaker median. Reject clipped and weak tokens.
    for key, start, stop in spans:
        if key not in VOWELS or stop - start < RATE // 20:
            continue
        x = signal[start:stop]
        if abs(x).max() >= 0.9999 or np.mean(x**2) <= 1e-6:
            continue
        hz, _ = pw.dio(x, RATE, frame_period=5.0, f0_floor=80.0, f0_ceil=680.0)
        voiced = hz[(hz >= 80) & (hz <= 680)]
        if len(voiced) >= max(8, len(hz) / 2):
            centre = np.median(voiced)
            if np.median(abs(voiced - centre)) < centre * 0.15:
                yield float(centre)


def fit(folder, lang):
    if lang not in PHONES:
        raise ValueError("Expected source language ja, en, es or ca")
    if not folder.is_dir():
        raise ValueError("Expected a folder of aligned WAV and JSON pairs")
    pool = defaultdict(list)
    registers = []
    for wav in sorted(folder.glob("*.wav")):
        signal, spans = pair(wav, lang)
        for key, knots in english.observations(signal, spans):
            pool[key].append(knots)
        registers.extend(vowel_registers(signal, spans))
    if not pool:
        raise ValueError(f"No usable {lang} phone observations")
    phones = {}
    for key, examples in sorted(pool.items()):
        # Match en-1 units after independent per-bin medians.
        rows = np.median(examples, axis=0)
        db = rows[:, :129]
        db -= 10 * np.log10(np.mean(10 ** (db / 10), axis=1, keepdims=True))
        np.maximum(db, -80, out=db)
        phones[key] = {"n": len(examples), "rows": rows.round(6).tolist()}
    base = round(float(np.median(registers)), 2) if registers else None
    return {"version": "aligned-1", "lang": lang, "baseHz": base, "phones": phones}


def write_laws(folder, destination, lang):
    if not destination.name.endswith(".laws.json"):
        raise ValueError("Expected a .laws.json destination")
    parent = destination.parent.resolve(strict=True)
    for directory in (parent, *parent.parents):
        if (directory == Path(__file__).resolve().parents[3] or (directory / ".git").exists()
                or all((directory / name).exists() for name in ("HEAD", "objects", "refs"))):
            raise ValueError("Keep private laws outside Git checkouts")
    output = parent / destination.name
    if output.exists() or output.is_symlink():
        raise FileExistsError(output)
    payload = json.dumps(fit(folder, lang), allow_nan=False, separators=(",", ":"))
    fd = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as dst:
        dst.write(payload + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lang", choices=PHONES, required=True)
    parser.add_argument("folder", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    try:
        write_laws(args.folder, args.destination, args.lang)
    except (ValueError, OSError, wave.Error, EOFError) as exc:
        parser.error(str(exc))
