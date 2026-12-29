"""Select additional training-only recordings with all reserved prompts excluded."""

import argparse
import os
import re
import tarfile
from collections import Counter, defaultdict
from hashlib import file_digest
from pathlib import Path

import numpy as np
import prepare as p

TRAIN_ARCHIVE = "debd6436cab57702b1686916b43232c07655bd0414a07be8bb0a108171e3d591"


def collect(base, source, panels, dest, limit=24):
    if not __debug__:
        raise RuntimeError("Use without -O")
    os.umask(0o077)
    for name, sha in [
        ("cv_train.tar", TRAIN_ARCHIVE),
        ("cvtrain.tsv", p.EXPECTED["cvtrain.tsv"]),
        ("cvtest.tsv", p.EXPECTED["cvtest.tsv"]),
    ]:
        with (source / name).open("rb") as stream:
            assert file_digest(stream, "sha256").hexdigest() == sha
    texts, phones, pcm, mp3 = p.previous(base)
    for d in [
        base / "acc4/train",
        *(panels / g for g in p.read_json(panels / "summary.json")["panels"]),
    ]:
        rec = p.read_json(d / "references.json")
        texts.update(p.normalized(v["text"]) for v in rec.values())
        phones.update(p.fold(y) for y in p.read_json(d / "phones.json").values())
        pcm.update(p.pcm_digest(d / "wavs" / name) for name in rec)
        mp3.update(v["source_sha256"] for v in rec.values())
    test = set()
    for item in p.read_tsv(source / "cvtest.tsv"):
        test.add(item["client_id"])
        texts.add(p.normalized(item["sentence"]))
    with np.load(base / "acc4/large.npz") as a:
        inventory = set(a["labels"].tolist()) - {"_"}
    by = defaultdict(list)
    for row in p.read_tsv(source / "cvtrain.tsv"):
        assert row["client_id"] not in test
        text = row["sentence"]
        if (
            p.normalized(text) not in texts
            and int(row["up_votes"]) >= 2
            and int(row["down_votes"]) == 0
            and re.fullmatch("[ぁ-んァ-ヶー一-龥、。？！々・]{7,40}", text)
        ):
            by[row["client_id"]].append(row)
    for values in by.values():
        values.sort(key=lambda r: p.rank(r["path"]), reverse=True)
    keys = sorted(by, key=p.rank)
    print("eligible", len(keys), sum(map(len, by.values())), flush=True)
    labels = {}
    refs = {}
    counts = Counter()
    (dest / "wavs").mkdir(parents=True, exist_ok=True)
    with tarfile.open(source / "cv_train.tar", "r:") as archive:
        files = {
            Path(m.name).name: m
            for m in archive
            if m.isfile() and m.name.endswith(".mp3")
        }
        for epoch in range(limit):
            before = len(refs)
            for i, k in enumerate(keys):
                while by[k]:
                    row = by[k].pop()
                    text = row["sentence"]
                    key = p.normalized(text)
                    if not key or key in texts:
                        continue
                    seq = p.phones_for(text)
                    if not seq or set(seq) - inventory or seq in phones:
                        continue
                    raw = archive.extractfile(files[row["path"]]).read()
                    wav, ash, seconds = p.decode(raw)
                    if (
                        ash in pcm
                        or p.digest(raw) in mp3
                        or seconds * 100 < 3 * len(seq)
                    ):
                        continue
                    texts.add(key)
                    phones.add(seq)
                    pcm.add(ash)
                    mp3.add(p.digest(raw))
                    name = f"{len(refs):05}.wav"
                    p.save(dest / "wavs" / name, wav)
                    labels[name] = seq
                    refs[name] = {
                        "speaker": i,
                        "sha256": p.digest(wav),
                        "seconds": seconds,
                        "source_sha256": p.digest(raw),
                    }
                    counts[i] += 1
                    break
            print("pass", epoch + 1, len(labels), flush=True)
            if before == len(refs):
                break
    assert len(labels) == len(list((dest / "wavs").glob("*.wav")))
    p.save_json(dest / "phones.json", labels)
    p.save_json(dest / "references.json", refs)
    summary = {
        "sources": {name: p.EXPECTED[name] for name in ["cvtrain.tsv", "cvtest.tsv"]},
        "archive": TRAIN_ARCHIVE,
        "clients": len(counts),
        "max_extra": limit,
        "clips": len(labels),
        "phones": sum(map(len, labels.values())),
        "seconds": round(sum(v["seconds"] for v in refs.values()), 6),
        "phones_sha256": p.digest((dest / "phones.json").read_bytes()),
        "references_sha256": p.digest((dest / "references.json").read_bytes()),
    }
    p.save_json(dest / "summary.json", summary)
    print(summary, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("base", "source", "panels", "dest"):
        parser.add_argument(name, type=Path)
    a = parser.parse_args()
    collect(a.base, a.source, a.panels, a.dest)
