"""Read a fixed ESC-50 subset of nominally non-speech recordings.

Keep the data and identifiers private. No automatic conclusion about
incidental speech in a background recording. See README for attribution.
"""

import csv
import hashlib
from collections import Counter

META = "ca660da60191a97de289983a05821c9382d852a38a2ba8428980816b68cf6246"
REVISION = "33c8ce9eb2cf0b1c2f8bcf322eb349b6be34dbb6"
GROUPS = [
    "rain",
    "sea_waves",
    "crackling_fire",
    "wind",
    "water_drops",
    "pouring_water",
    "thunderstorm",
    "door_wood_knock",
    "keyboard_typing",
    "washing_machine",
    "vacuum_cleaner",
    "clock_tick",
    "engine",
    "helicopter",
    "train",
]


def paths(directory, folds):
    manifest = directory / "meta.csv"
    if hashlib.sha256(manifest.read_bytes()).hexdigest() != META:
        raise ValueError("wrong ESC-50 metadata")
    with manifest.open() as fp:
        rows = [r for r in csv.DictReader(fp) if r["category"] in GROUPS]
    counts = Counter((r["category"], int(r["fold"])) for r in rows)
    seen = {}
    if counts != Counter({(k, i): 8 for k in GROUPS for i in range(1, 6)}) or len(
        {r["filename"] for r in rows}
    ) != len(rows):
        raise ValueError("wrong fold sizes")
    for r in rows:
        fold = int(r["fold"])
        if seen.setdefault(r["src_file"], fold) != fold:
            raise ValueError("source in different folds")
        if fold in folds:
            yield fold, r["category"], directory / "raw" / r["filename"], r["src_file"]


def lock(directory):
    t = hashlib.sha256()
    individual = set()
    sources = set()
    for _, _, p, s in paths(directory, range(1, 6)):
        h = hashlib.sha256(p.read_bytes()).digest()
        if h in individual:
            raise ValueError("duplicate WAV")
        t.update(h)
        sources.add(s)
        individual.add(h)
    return {"sha": t.hexdigest(), "clips": len(individual), "sources": len(sources)}


def read(wav):
    import numpy as np
    from scipy.io import wavfile

    rate, x = wavfile.read(wav)
    if rate != 44100 or x.shape != (5 * rate,) or x.dtype != np.int16:
        raise ValueError("not a five second mono PCM16 file")
    return rate, x


def crop(wav):
    rate, x = read(wav)
    return rate, x[24 * rate // 10 : 26 * rate // 10]


def checked(section):
    manifest = lock(section)
    if manifest != {
        "sha": "e8d0598c1a0ea25fa3793b65a09bf4573b40d5a16f5de9c021d2beb88e1ba0e1",
        "clips": 600,
        "sources": 455,
    }:
        raise ValueError("ESC-50 contents changed")
    return manifest
