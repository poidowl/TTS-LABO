"""Hold a new Japanese FLEURS partition for the R13 background study.

dev is unused here until R13. The earlier FLEURS test is now diagnostic.
Select by metadata only and disclose counts, without evaluating any recordings.
"""

import argparse
import csv
import json
import os
import tempfile
from pathlib import Path

import numpy as np
from dataset import FILES, URL, choose, sha, write

HERE = Path(__file__).resolve().parent
DEV = {
    "dev.tar.gz": "2547f19203e1272aeba99c2235326fea525d6cfb9348bafbea2c3a7929e8e441",
    "dev.tsv": "92beded0999347ad5b8599fe70940e2e7b9232c67c426defb258e596ade94f48",
}


def tsv(path):
    with path.open(encoding="utf-8") as f:
        return list(csv.reader(f, delimiter="\t", quoting=csv.QUOTE_NONE))


def collect(source, previous, dest, root, work, extra, cv):
    import history11
    import prepare as p

    for k, h in {**DEV, "test.tsv": FILES["test.tsv"]}.items():
        if sha(source / k) != h:
            raise ValueError("wrong FLEURS source")
    prior = p.read_json(HERE.parent / "fleurs/split.json")
    if sha(previous / "refs.json") != prior["reference_sha256"]:
        raise ValueError("unexpected prior test")
    with np.load(work / "r6/rhythm.npz", allow_pickle=False) as pack:
        labels = pack["labels"].tolist()
    words, phones = history11.blocked(root, work, extra, cv)
    phones.update(history11.transcripts(root, work, extra, cv, labels))
    words.update(
        p.normalized(row["sentence"]) for row in p.read_tsv(cv / "cvtrain.tsv")
    )
    words.update(p.normalized(r[2]) for r in tsv(source / "test.tsv"))
    _, _, pcm, _ = p.previous(root)
    for k, item in p.read_json(previous / "refs.json").items():
        path = previous / "wavs" / k
        if sha(path) != item["sha256"]:
            raise ValueError("prior audio mismatch")
        pcm.add(p.pcm_digest(path))
        phones.add(p.fold(item["phones"]))
    first = p.read_json(HERE.parent / "round05/splits.json")["panels"]
    second = p.read_json(HERE.parent / "round09/reserves.json")["panels"]
    for panel in (
        root / "acc4/train",
        extra,
        *(work / "panels" / k for k in first),
        *(work / "reserve9" / k for k in second),
    ):
        for key in p.read_json(panel / "references.json"):
            pcm.add(p.pcm_digest(panel / "wavs" / key))
    for key in p.read_json(work / "extra12/phones.json"):
        pcm.add(p.pcm_digest(work / "extra12" / key))
    rows = tsv(source / "dev.tsv")
    members = {r[1] for r in rows}
    if len(rows) != 266 or len(members) != len(rows):
        raise ValueError("wrong inputs")
    picked, excluded = choose(rows, labels, words, phones, p.normalized, p.phones_for)
    dest.mkdir(exist_ok=False, parents=True)
    (dest / "wavs").mkdir()
    with tempfile.TemporaryDirectory() as tmp:
        # R12's forward-only reader uses this local name and validates all members.
        (Path(tmp) / "test.tar.gz").symlink_to((source / "dev.tar.gz").resolve())
        refs, clipped = write(Path(tmp), members, picked, dest, pcm)
    p.save_json(dest / "refs.json", refs)
    result = {
        "source": URL,
        "partition": "dev",
        "files": DEV,
        "prompt_count": len({r[2] for r in rows}),
        "excluded": excluded,
        "clips": len(refs),
        "reference_sha256": sha(dest / "refs.json"),
        "phones": sum(len(v["phones"]) for v in refs.values()),
        "samples": sum(v["samples"] for v in refs.values()),
        "clipped_samples": clipped,
    }
    lock = HERE / "reserve.json"
    if lock.exists() and p.read_json(lock) != result:
        raise ValueError("changed reservation")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for key in ("source", "previous", "dest", "root", "work", "extra", "cv"):
        ap.add_argument(key, type=Path)
    collect(**vars(ap.parse_args()))
