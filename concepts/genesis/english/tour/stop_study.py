"""Estimate release locations from US English readings at the word edge.

Use only a single-consonant onset directly before a vowel in the same word.
Times are relative to the aligned start of the vowel, not glottal VOT.
"""
import argparse
import json
from pathlib import Path
from statistics import median
import subprocess
import wave

import numpy as np

from arctic import spans, texts

HERE = Path(__file__).resolve().parent
STOPS = "BDGPTK"
RANGES = {"train": (1, 320), "dev": (321, 400), "check": (401, 480)}


def candidates(rows):
    """Indices of word-initial stops followed by a vowel, without a gap."""
    for i, (e, q) in enumerate(zip(rows, rows[1:])):
        if (e["phone"] in tuple(STOPS) and q["stress"] is not None
                and q["wordIndex"] == e["wordIndex"] and e["hi"] == q["lo"]
                and (not i or rows[i-1]["wordIndex"] != e["wordIndex"])):
            yield i


def landmark(pcm, start, boundary, end):
    """Locate a rise in 1–7 kHz around one phone boundary. Unit is ms."""
    if boundary-start < 24 or end-boundary < 30 or start < 0 or end*16 > len(pcm):
        return None
    left = max(start+8, boundary-55)
    # 10 ms Hann window, 1 ms hop, 8 ms look-back. Keep the same convention
    # for every place of articulation. Ignore DC, hum and frequencies >7 kHz.
    x = np.pad(pcm, 80)
    windows = np.lib.stride_tricks.sliding_window_view(x, 160)[::16]
    frames = windows[left-8:boundary+5]
    spec = np.abs(np.fft.rfft(frames*np.hanning(160), 256))**2
    power = spec[:, 16:113].sum(axis=1)
    if power.max() < 1e-10:
        return None
    db = 10*np.log10(np.maximum(1e-10, power))
    rise = db[8:] - 0.65*np.maximum(db.max()-40, db[:-8])
    pos = int(rise.argmax())
    return boundary-left-pos


def record(root, speaker, name, rows):
    corpus = root / speaker
    matched, _ = spans(corpus, name, [e["phone"] for e in rows])
    boundaries = {i: (round(a/24), round(b/24)) for i, a, b in matched}
    with wave.open(str(corpus / "wav" / (name+".wav")), "rb") as src:
        if src.getframerate() != 16000 or src.getsampwidth() != 2 or src.getnchannels() != 1:
            raise ValueError("Expected mono 16 kHz PCM16")
        pcm = np.frombuffer(src.readframes(src.getnframes()), "<i2") / 32768
    for i in candidates(rows):
        if i not in boundaries or i+1 not in boundaries:
            continue
        start, boundary = boundaries[i]
        next_start, end = boundaries[i+1]
        if boundary != next_start:
            continue
        ms = landmark(pcm, start, boundary, end)
        if ms is not None:
            yield dict(speaker=speaker, id=name, index=i, phone=rows[i]["phone"],
                       vowel=rows[i+1]["phone"], leadMs=ms)


def collect(root, part):
    a, b = RANGES[part]
    scripts = {s: texts(root / s) for s in ("slt", "bdl")}
    prompts = {f"arctic_a{i:04}": scripts["slt"][f"arctic_a{i:04}"] for i in range(a, b+1)}
    raw = subprocess.check_output(["node", HERE / "clock-plans.mjs", root / "cmudict.dict"],
                                  input=json.dumps(prompts).encode())
    plans = json.loads(raw)
    records = []
    for speaker, script in scripts.items():
        for name, text in prompts.items():
            if text != script[name]:
                raise ValueError("Different prompts for "+name)
            records.extend(record(root, speaker, name, plans[name]["plan"]))
    return records


def summarise(records):
    result = {}
    for p in STOPS:
        ms = [r["leadMs"] for r in records if r["phone"] == p]
        if ms:
            result[p] = [len(ms), median(ms)]
    return result


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("root", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--part", choices=RANGES, default="train")
    ap.add_argument("--clock", type=Path, help="Attach trained release times to an en-clock-1 table")
    args = ap.parse_args()
    if args.clock and args.part != "train":
        ap.error("Only the training split can supply coefficients")
    records = collect(args.root, args.part)
    table = summarise(records)
    if args.clock:
        result = json.loads(args.clock.read_bytes())
        if result.get("version") != "en-clock-1" or "release" in result or len(table) != len(STOPS):
            raise ValueError("Expected a complete fit and a clock without release timing")
        result["release"] = table
    else:
        result = {"part": args.part, "summary": table, "events": records}
    with args.out.open("x") as stream:
        json.dump(result, stream, separators=(",", ":"))
        stream.write("\n")
    print(args.part, table)


if __name__ == "__main__":
    main()
