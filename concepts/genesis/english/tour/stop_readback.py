"""Check landmark positions in synthesized WAVs against the planned boundaries.

Run after the paired stop study, before removing the render directory.
The ASR transcripts and the stored release times do not enter the detector.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from statistics import mean, median
import wave

import numpy as np
from scipy.signal import resample_poly

from stop_study import landmark, STOPS


def read(base, name):
    path = base / (name + ".wav")
    meta = json.loads(path.with_suffix(".json").read_bytes())
    if meta["id"] != name or sha256(path.read_bytes()).hexdigest() != meta["hash"]:
        raise ValueError("Changed render " + name)
    with wave.open(str(path), "rb") as f:
        if (f.getframerate(), f.getnchannels(), f.getsampwidth()) != (48000, 1, 2):
            raise ValueError("Expected 48 kHz mono PCM16")
        pcm = np.frombuffer(f.readframes(f.getnframes()), "<i2")
    if pcm.size != meta["ms"] * 48:
        raise ValueError("Truncated audio " + name)
    return meta, resample_poly(pcm / 32768, 1, 3)


def locate(row, before, after):
    positions = {(p, w, hi): i for i, (p, lo, hi, w) in enumerate(row["phones"])}
    seen = set()
    for marker in row["releases"]:
        key = marker["phone"], marker["wordIndex"], marker["hi"]
        i = positions.get(key)
        if key[0] not in STOPS or i is None or i+1 >= len(row["phones"]) or i in seen:
            raise ValueError("Missing or repeated release")
        seen.add(i)
        _, lo, boundary, word = row["phones"][i]
        vowel, start, end, next_word = row["phones"][i+1]
        if (boundary != start or word != next_word or not vowel[-1].isdigit()
                or i and row["phones"][i-1][-1] == word):
            raise ValueError("Expected a word-initial stop followed by a vowel")
        # ten milliseconds per FS01 row, using the *same* boundary for both WAVs
        limits = lo*10, boundary*10, end*10
        yield dict(id=row["id"], index=i, **marker, before=landmark(before, *limits),
                   after=landmark(after, *limits))


def compare(root):
    records = []
    changed = 0
    for name, text in json.loads((root/"stops.json").read_bytes()).items():
        folder = root/"takes"/"stops"
        a, before = read(folder/"fixed", name)
        b, after = read(folder/"release", name)
        if a["text"] != text or any(a[k] != b[k] for k in ("text", "voice", "ms", "phones")):
            raise ValueError("Different phone plan " + name)
        if a["hash"] != b["hash"]:
            if not b["releases"]:
                raise ValueError("Changed audio with no release rule " + name)
            changed += 1
        records.extend(locate(b, before, after))
    usable = [r for r in records if r["before"] is not None and r["after"] is not None]
    table = {}
    for p in STOPS:
        group = [r for r in usable if r["phone"] == p]
        if group:
            table[p] = [len(group), *(median(r[k] for r in group) for k in ("leadMs", "before", "after")),
                        *(round(mean(abs(r[k]-r["leadMs"]) for r in group), 2) for k in ("before", "after"))]
    return dict(changed=changed, eligible=len({r["id"] for r in records}),
                missing=len(records)-len(usable), summary=table, events=records)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = compare(args.root)
    with args.output.open("x") as stream:
        json.dump(result, stream, separators=(",", ":"))
        stream.write("\n")
    print(result["summary"])
