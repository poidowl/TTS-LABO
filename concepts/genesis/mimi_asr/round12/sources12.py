"""Recover R11's added TRAIN readings, with an independent per-client cap.

Only one private copy of each accepted clip is necessary. The input split
and exclusion sets precede any acoustic training. Never publish this cache.
"""

import argparse
import hashlib
import json
import os
import tarfile
from collections import Counter
from pathlib import Path

import history11

HERE = Path(__file__).resolve().parent
CAP = 16


def distinct(rows, labels, occupied, transcribe, normalize):
    """Preserve the association between the stream and its surviving labels."""
    text, sounds = [set(t) for t in occupied]
    for row in rows:
        phones = next(
            history11.select([row], labels, ((), ()), transcribe, normalize), None
        )
        if not phones:
            continue
        key = normalize(row["sentence"])
        if key in text or phones in sounds:
            continue
        text.add(key)
        sounds.add(phones)
        yield row["path"], row["client_id"], phones


def balance(pool, rank, cap=CAP):
    """Take a first utterance per client, then a second, etc. Preserve tie order."""
    if type(cap) is not int or cap < 1:
        raise ValueError("invalid cap")
    count = Counter()
    chosen = []
    for i, (name, client, seq) in enumerate(pool):
        if not name or not client or not seq:
            raise ValueError("missing path, client or phones")
        if count[client] < cap:
            chosen.append((count[client], rank(client), i))
            count[client] += 1
    return [i for _, _, i in sorted(chosen)]


def clips(root, work, extra, source, labels):
    import prepare as p
    from extend import TRAIN_ARCHIVE
    from reserve9 import verify_file

    verify_file(source / "cv_train.tar", TRAIN_ARCHIVE)
    occupied = history11.blocked(root, work, extra, source)
    _, _, pcm, mp3 = p.previous(root)
    panels = p.read_json(HERE.parent / "round05/splits.json")["panels"]
    reserves = p.read_json(HERE.parent / "round09/reserves.json")["panels"]
    dirs = [root / "acc4/train", extra]
    dirs += [work / "panels" / g for g in panels]
    dirs += [work / "reserve9" / g for g in reserves]
    for directory in dirs:
        for file, item in p.read_json(directory / "references.json").items():
            # Match the same checks as on previous corpora. Include raw PCM
            # to catch equal samples in files with different WAV headers.
            wav = directory / "wavs" / file
            verify_file(wav, item["sha256"])
            pcm.add(p.pcm_digest(wav))
            mp3.add(item["source_sha256"])
    rows = sorted(p.read_tsv(source / "cvtrain.tsv"), key=lambda q: p.rank(q["path"]))
    pool = list(distinct(rows, labels, occupied, p.phones_for, p.normalized))
    if (len(pool), sum(len(t) for _, _, t in pool)) != (5875, 316921):
        raise ValueError("unexpected R11 transcript inventory")
    ids = balance(pool, p.rank)
    with tarfile.open(source / "cv_train.tar", "r:") as ar:
        paths = [m for m in ar if m.isfile() and m.name.endswith(".mp3")]
        members = {Path(m.name).name: m for m in paths}
        if len(members) != len(paths):
            raise ValueError("ambiguous training filenames")
        for i in ids:
            name, client, seq = pool[i]
            data = ar.extractfile(members[name]).read()
            src = p.digest(data)
            wav, raw, secs = p.decode(data)
            if src in mp3 or raw in pcm or 3 * len(seq) > secs * 100:
                raise ValueError("overlap or insufficient frames in training pool")
            mp3.add(src)
            pcm.add(raw)
            yield client, seq, wav


def collect(root, work, extra, source, dest):
    import numpy as np

    with np.load(work / "r6/rhythm.npz", allow_pickle=False) as m:
        labels = m["labels"].tolist()
    dest.mkdir(parents=True, exist_ok=False)
    counts = Counter()
    stamp = hashlib.sha256()
    phones = {}
    for i, (client, seq, wav) in enumerate(clips(root, work, extra, source, labels)):
        counts[client] += 1
        name = f"{i:04d}.wav"
        (dest / name).write_bytes(wav)
        phones[name] = seq
        stamp.update(hashlib.sha256(wav).digest())
        stamp.update((" ".join(seq) + "\n").encode())
    stats = {
        "cap": CAP,
        "clips": len(phones),
        "clients": len(counts),
        "maximum": max(counts.values()),
        "phones": sum(map(len, phones.values())),
        "ordered_wav_and_phones_sha256": stamp.hexdigest(),
    }
    if len(phones) != 1664 or len(counts) != 823 or stats["maximum"] != CAP:
        raise ValueError("unexpected training group")
    frozen = HERE / "training.json"
    if frozen.exists() and stats != json.loads(frozen.read_text()):
        raise ValueError("training data changed")
    (dest / "phones.json").write_text(json.dumps(phones))
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("root", "work", "extra", "source", "dest"):
        parser.add_argument(key, type=Path)
    collect(**vars(parser.parse_args()))
