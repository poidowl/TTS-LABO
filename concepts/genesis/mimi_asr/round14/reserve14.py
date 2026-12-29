"""Reserve unseen CV Japanese dev after A/B/C. Validate the full prefix, no scoring."""

import argparse
import hashlib
import json
import os
import tarfile
from collections import defaultdict
from pathlib import Path

import history11
import numpy as np
import prepare as p
import reserve9
from reserve13 import DEV, tsv

HERE = Path(__file__).resolve().parent


def exclude(root, work, cv, extra, source, test, dev, labels, seen):
    texts, phones, pcm, _ = seen
    phones.update(history11.transcripts(root, work, extra, cv, labels))
    folder = work / "extra12"
    checksum = hashlib.sha256()
    for k, seq in sorted(p.read_json(folder / "phones.json").items()):
        checksum.update(hashlib.sha256((folder / k).read_bytes()).digest())
        checksum.update((" ".join(seq) + "\n").encode())
        pcm.add(p.pcm_digest(folder / k))
        phones.add(p.fold(seq))
    spec = p.read_json(HERE.parent / "round12/training.json")
    if checksum.hexdigest() != spec["ordered_wav_and_phones_sha256"]:
        raise ValueError("R12 training manifest changed")
    for split, folder, lock in (
        ("test", test, "fleurs/split.json"),
        ("dev", dev, "round13/reserve.json"),
    ):
        spec = p.read_json(HERE.parent / lock)
        metadata = source / (split + ".tsv")
        expected = spec["hashes"]["test.tsv"] if split == "test" else DEV["dev.tsv"]
        reserve9.verify_file(metadata, expected)
        for r in tsv(metadata):
            texts.add(p.normalized(r[2]))
        reserve9.verify_file(folder / "refs.json", spec["reference_sha256"])
        for name, info in p.read_json(folder / "refs.json").items():
            wav = folder / "wavs" / name
            reserve9.verify_file(wav, info["sha256"])
            pcm.add(p.pcm_digest(wav))
            phones.add(p.fold(info["phones"]))


def reserve(root, work, cv, extra, cvdev, source, test, dev, dest):
    for name, h in reserve9.FILES.items():
        reserve9.verify_file(cvdev / name, h)
    prior, seen = reserve9.block(root, work / "panels", extra, cv)
    rows = list(p.read_tsv(cvdev / "cvdev.tsv"))
    groups = defaultdict(list)
    for row in rows:
        if row["client_id"] in prior:
            raise ValueError("overlap of train/test and dev")
        if reserve9.eligible(row):
            groups[row["client_id"]].append(row)
    with np.load(work / "r6/rhythm.npz") as pack:
        labels = pack["labels"].tolist()
    panels = p.read_json(HERE.parent / "round09/reserves.json")["panels"]
    with tarfile.open(cvdev / "cv_dev.tar", "r:") as tar:
        clips = [m for m in tar if m.isfile() and m.name.endswith(".mp3")]
        files = {Path(m.name).name: m for m in clips}
        if (
            len(clips) != len(files)
            or len(files) != len(rows)
            or set(files) != {r["path"] for r in rows}
        ):
            raise ValueError("dev archive mismatch")
        it = reserve9.extract(groups, tar, files, seen)
        for name, n in reserve9.STAGES:
            src = work / "reserve9" / name
            spec = panels[name]
            for key in ("references", "phones"):
                reserve9.verify_file(src / (key + ".json"), spec[key + "_sha256"])
            meta = p.read_json(src / "references.json")
            refs = p.read_json(src / "phones.json")
            for i in range(n):
                _, seq, info = next(it)
                k = f"{i:03}.wav"
                if list(seq) != refs[k] or info != meta[k]:
                    raise ValueError("A/B/C prefix changed")
        exclude(root, work, cv, extra, source, test, dev, labels, seen)
        # Continue the same iterator. It already exhausted all previous clients.
        remaining = [
            (raw, seq, info) for raw, seq, info in it if set(seq) <= set(labels)
        ]
    if not remaining:
        raise ValueError("no remaining dev recordings")
    stats = reserve9.write_panel(dest, iter(remaining), len(remaining))
    lock = HERE / "reserve.json"
    if lock.exists() and stats != p.read_json(lock):
        raise ValueError("reserve changed")
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    os.umask(0o077)
    arg = argparse.ArgumentParser(description=__doc__)
    for k in ("root", "work", "cv", "extra", "cvdev", "source", "test", "dev", "dest"):
        arg.add_argument(k, type=Path)
    reserve(**vars(arg.parse_args()))
