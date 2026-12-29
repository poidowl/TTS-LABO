"""Add phone-history counts from the transcripts of more CV22 train recordings.

No additional acoustic training here. Split hygiene and g2p are offline.
Recognition only sees counts, indexed by at most six preceding phones.
"""

import argparse
import os
import re
from pathlib import Path

import numpy as np
from context10 import build, fit
from listen5 import digest
from rhythm import training_rows

HERE = Path(__file__).resolve().parent
PROMPT = re.compile("[ぁ-んァ-ヶー一-龥、。？！々・]{3,90}")
DEPTH = 6
MINIMUM = 2


def select(records, alphabet, occupied, transcribe, normalize):
    """Train rows arrive in a fixed order. Reject duplicates before counting."""
    seen_text, seen_phones = occupied
    words = set(seen_text)
    readings = set(seen_phones)
    valid = set(alphabet) - {"_"}
    for row in records:
        if int(row["up_votes"]) < 2 or int(row["down_votes"]) != 0:
            continue
        text = row["sentence"]
        if not PROMPT.fullmatch(text):
            continue
        key = normalize(text)
        if not key or key in words:
            continue
        seq = tuple(transcribe(text))
        if not seq or set(seq) - valid or seq in readings:
            continue
        words.add(key)
        readings.add(seq)
        yield seq


def blocked(root, work, extra, source):
    import prepare as p
    from reserve9 import verify_file

    texts, phones, _, _ = p.previous(root)
    before = p.read_json(HERE.parent / "round05/splits.json")["panels"]
    others = p.read_json(HERE.parent / "round09/reserves.json")["panels"]
    extension = p.read_json(HERE.parent / "round06/training_split.json")
    # Read each transcript only for exclusion. No alignment, audio, recognition
    # results or reference counts from held panels enter the frequency table.
    for d, stats in [
        (root / "acc4/train", None),
        (extra, extension),
        *((work / "panels" / g, v) for g, v in before.items()),
        *((work / "reserve9" / g, v) for g, v in others.items()),
    ]:
        if stats:
            for k in ("phones", "references"):
                verify_file(d / (k + ".json"), stats[k + "_sha256"])
        meta = p.read_json(d / "references.json")
        refs = p.read_json(d / "phones.json")
        if meta.keys() != refs.keys() or len(meta) != (
            stats["clips"] if stats else 2400
        ):
            raise ValueError("incomplete split")
        texts.update(p.normalized(r["text"]) for r in meta.values() if "text" in r)
        phones.update(p.fold(seq) for seq in refs.values())
    for key in ["cvtrain.tsv", "cvtest.tsv"]:
        verify_file(source / key, p.EXPECTED[key])
    for row in p.read_tsv(source / "cvtest.tsv"):
        texts.add(p.normalized(row["sentence"]))
    return texts, phones


def transcripts(root, work, extra, source, labels):
    import prepare as p

    occupied = blocked(root, work, extra, source)
    rows = sorted(
        p.read_tsv(source / "cvtrain.tsv"), key=lambda row: p.rank(row["path"])
    )
    return list(select(rows, labels, occupied, p.phones_for, p.normalized))


def joined(rows, seqs):
    """Dummy times are not acoustic labels. Count transitions without crossing clips."""
    return rows + [
        [(s, i, i + 1) for i, s in enumerate(["_", *seq, "_"])] for seq in seqs
    ]


def train(root, work, extra, source, dest):
    with np.load(work / "r6/rhythm.npz", allow_pickle=False) as m:
        labels = m["labels"].tolist()
        base = m["lm"]
    a, b = training_rows(extra, labels)
    seqs = transcripts(root, work, extra, source, labels)
    if (len(seqs), sum(map(len, seqs))) != (5875, 316921):
        raise ValueError("unexpected transcript inventory")
    pack = fit(joined(a + b, seqs), labels, DEPTH, MINIMUM)
    graph = build(base, pack)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("xb") as f:
        np.savez_compressed(f, **pack)
    print(
        len(seqs),
        "additional transcripts,",
        len(graph.last),
        "states,",
        len(pack["keys"]),
        "transitions",
        digest(dest),
    )


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("root", "work", "extra", "source", "dest"):
        parser.add_argument(key, type=Path)
    train(**vars(parser.parse_args()))
