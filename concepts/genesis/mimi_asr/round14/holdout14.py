"""Read the official FLEURS train archive once as a stream for independent evaluation.

The source partition is never used to train MIMI. Each text is reserved at most
once. Keep recordings under anonymous names in local scratch storage only.
"""

import argparse
import hashlib
import io
import json
import os
import sys
import tarfile
from pathlib import Path

import numpy as np
import prepare as p
import reserve9
from dataset import choose, convert, sha
from reserve13 import tsv
from reserve14 import HERE, exclude

MANIFEST = "728ddfac77544b63692c9b3f39b998b9604822832b2cf733a2620ae1da1aa227"
ARCHIVE = "9a67e38bff0077e74dded7c7b735f7958f1d1d2075e330e62f95c9e18deb30a7"
# Disjoint later reservations must not be used for design selection.
PARTS = {"field14": 200, "field15": 200, "field16": 200}


class Hashing(io.RawIOBase):
    def __init__(self, stream):
        self.src = stream
        self.h = hashlib.sha256()

    def read(self, n=-1):
        chunk = self.src.read(n)
        self.h.update(chunk)
        return chunk


def materialize(stream, files, wanted, dest, blocked):
    source = Hashing(stream)
    seen = set()
    data = {g: {} for g in PARTS}
    clipped = {g: 0 for g in PARTS}
    for g in PARTS:
        (dest / g / "wavs").mkdir(parents=True, exist_ok=False)
    with tarfile.open(fileobj=source, mode="r|gz", bufsize=1 << 20) as archive:
        for item in archive:
            if not item.isfile():
                continue
            name = Path(item.name).name
            if name not in files or name in seen:
                raise ValueError("unknown or repeated member")
            seen.add(name)
            if name not in wanted:
                continue
            g, i, seq, kind, n = wanted[name]
            if item.size > 2000000:
                raise ValueError("oversized file")
            wav, raw, offset = convert(archive.extractfile(item).read(), n)
            if raw in blocked:
                raise ValueError("duplicate audio")
            blocked.add(raw)
            out = f"{i:04d}.wav"
            if out in data[g]:
                raise ValueError("duplicate slot")
            p.save(dest / g / "wavs" / out, wav)
            clipped[g] += offset
            data[g][out] = {
                "kind": kind,
                "phones": seq,
                "samples": n,
                "sha256": p.digest(wav),
            }
    while source.read(1 << 20):
        pass
    if source.h.hexdigest() != ARCHIVE or seen != files:
        raise ValueError("unexpected or truncated FLEURS source")
    summary = {}
    for g, refs in data.items():
        if len(refs) != PARTS[g]:
            raise ValueError("incomplete panel")
        ref = dest / g / "refs.json"
        p.save_json(ref, dict(sorted(refs.items())))
        summary[g] = {
            "clips": len(refs),
            "phones": sum(len(x["phones"]) for x in refs.values()),
            "samples": sum(x["samples"] for x in refs.values()),
            "clipped_samples": clipped[g],
            "reference_sha256": sha(ref),
        }
    return summary


def collect(root, work, cv, extra, source, test, dev, cvd, dest):
    reserve9.verify_file(source / "train.tsv", MANIFEST)
    rows = tsv(source / "train.tsv")
    files = {r[1] for r in rows}
    if len(rows) != 2292 or len(files) != len(rows):
        raise ValueError("unexpected FLEURS information")
    with np.load(work / "r6/rhythm.npz") as pack:
        labels = pack["labels"].tolist()
    _, known = reserve9.block(root, work / "panels", extra, cv)
    exclude(root, work, cv, extra, source, test, dev, labels, known)
    texts, phones, pcm, _ = known
    for name, spec in {
        **p.read_json(HERE.parent / "round09/reserves.json")["panels"],
        "reserveD": p.read_json(HERE / "reserve.json"),
    }.items():
        folder = cvd if name == "reserveD" else work / "reserve9" / name
        reserve9.verify_file(folder / "phones.json", spec["phones_sha256"])
        reserve9.verify_file(folder / "references.json", spec["references_sha256"])
        refs = p.read_json(folder / "references.json")
        for key, seq in p.read_json(folder / "phones.json").items():
            wav = folder / "wavs" / key
            reserve9.verify_file(wav, refs[key]["sha256"])
            phones.add(p.fold(seq))
            pcm.add(p.pcm_digest(wav))
    selected, excluded = choose(rows, labels, texts, phones, p.normalized, p.phones_for)
    if len(selected) < sum(PARTS.values()):
        raise ValueError("insufficient independent material")
    it = iter(selected.items())
    wanted = {}
    for g, count in PARTS.items():
        for i in range(count):
            k, (_, seq, kind, n) = next(it)
            wanted[k] = (g, i, seq, kind, n)
    info = materialize(sys.stdin.buffer, files, wanted, dest, pcm)
    split = {
        "source": "ja_jp/train",
        "metadata": MANIFEST,
        "archive": ARCHIVE,
        "excluded": excluded,
        "available": len(selected),
        "sets": info,
    }
    lock = HERE / "fields.json"
    if lock.exists() and p.read_json(lock) != split:
        raise ValueError("inconsistent selection")
    print(json.dumps(split, indent=2))


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("root", "work", "cv", "extra", "source", "test", "dev", "cvd", "dest"):
        ap.add_argument(k, type=Path)
    collect(**vars(ap.parse_args()))
