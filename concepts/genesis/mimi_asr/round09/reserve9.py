"""Reserve fresh recordings from Common Voice 22 Japanese dev, with no inference.

The local name "cvdev" in R4 refers to a subset of CV test. None of the CV dev
archive is used for training. Never upload any of the individual outputs.
"""

import argparse
import os
import re
import tarfile
from collections import defaultdict
from hashlib import file_digest
from pathlib import Path

import prepare as p

HERE = Path(__file__).resolve().parent
FILES = {
    "cvdev.tsv": "d99973e6e617ce318b74b75d5ce0c585007600a15c83536a46d19b4b40016702",
    "cv_dev.tar": "81891e712b1866e293aca099a9a049223bdcf621dfa1c1fa6b43b3e709034fe2",
}
STAGES = (("reserveA", 224), ("reserveB", 224), ("reserveC", 224))


def checksum(file):
    with file.open("rb") as fp:
        return file_digest(fp, "sha256").hexdigest()


def verify_file(path, expected):
    if checksum(path) != expected:
        raise ValueError("unexpected file " + path.name)


def block(root, panels, extra, source):
    # Old train and test prompts, including prior non-CV panels.
    known = p.previous(root)
    texts, phones, pcm, mp3 = known
    old = p.read_json(HERE.parent / "round05/splits.json")["panels"]
    extra_stats = p.read_json(HERE.parent / "round06/training_split.json")
    for directory, stats in [
        (root / "acc4/train", None),
        (extra, extra_stats),
        *((panels / g, v) for g, v in old.items()),
    ]:
        if stats:
            for key in ("phones", "references"):
                verify_file(directory / (key + ".json"), stats[key + "_sha256"])
        meta = p.read_json(directory / "references.json")
        seq = p.read_json(directory / "phones.json")
        if meta.keys() != seq.keys() or len(meta) != (
            stats["clips"] if stats else 2400
        ):
            raise ValueError("incomplete historical data")
        for name, rec in meta.items():
            if "text" in rec:
                texts.add(p.normalized(rec["text"]))
            phones.add(p.fold(seq[name]))
            mp3.add(rec["source_sha256"])
            wav = directory / "wavs" / name
            verify_file(wav, rec["sha256"])
            pcm.add(p.pcm_digest(wav))
    clients = set()
    # Exclude all source prompts, not just those in the training subset.
    for name in ("cvtrain.tsv", "cvtest.tsv"):
        path = source / name
        verify_file(path, p.EXPECTED[name])
        for rec in p.read_tsv(path):
            texts.add(p.normalized(rec["sentence"]))
            clients.add(rec["client_id"])
    return clients, known


def eligible(row):
    return (
        int(row["up_votes"]) >= 2
        and int(row["down_votes"]) == 0
        and re.fullmatch("[ぁ-んァ-ヶー一-龥、。？！々・]{7,40}", row["sentence"])
    )


def extract(groups, archive, files, seen):
    texts, phones, pcm, mp3 = seen
    for client in sorted(groups, key=p.rank):
        for row in sorted(groups[client], key=lambda x: p.rank(x["path"])):
            text = p.normalized(row["sentence"])
            if not text or text in texts:
                continue
            seq = p.phones_for(row["sentence"])
            if not seq or seq in phones or set(seq) - p.PHONE_SET:
                continue
            raw = archive.extractfile(files[row["path"]]).read()
            src = p.digest(raw)
            if src in mp3:
                continue
            wav, h, seconds = p.decode(raw)
            if h in pcm:
                continue
            phones.add(seq)
            texts.add(text)
            pcm.add(h)
            mp3.add(src)
            yield (
                wav,
                seq,
                {"sha256": p.digest(wav), "seconds": seconds, "source_sha256": src},
            )
            break


def write_panel(dest, recordings, n):
    labels = {}
    meta = {}
    out = dest / "wavs"
    out.mkdir(parents=True, exist_ok=True)
    for i in range(n):
        name = f"{i:03}.wav"
        wav, seq, info = next(recordings)
        p.save(out / name, wav)
        labels[name] = seq
        meta[name] = info
    if {f.name for f in out.glob("*.wav")} != set(meta):
        raise ValueError("unexpected recording")
    p.save_json(dest / "phones.json", labels)
    p.save_json(dest / "references.json", meta)
    return {
        "clips": n,
        "distinct_clients": n,
        "phones": sum(map(len, labels.values())),
        "seconds": round(sum(x["seconds"] for x in meta.values()), 3),
        "phones_sha256": checksum(dest / "phones.json"),
        "references_sha256": checksum(dest / "references.json"),
    }


def reserve(root, source, panels, extra, dev, dest):
    for name, h in FILES.items():
        verify_file(dev / name, h)
    prior, seen = block(root, panels, extra, source)
    rows = list(p.read_tsv(dev / "cvdev.tsv"))
    clients = {r["client_id"] for r in rows}
    if clients & prior:
        raise ValueError("overlap with CV train or test client")
    groups = defaultdict(list)
    for row in rows:
        if eligible(row):
            groups[row["client_id"]].append(row)
    info = {
        "inputs": FILES,
        "clients": len(clients),
        "eligible_clients": len(groups),
        "panels": {},
    }
    with tarfile.open(dev / "cv_dev.tar", "r:") as a:
        clips = [m for m in a if m.isfile() and m.name.endswith(".mp3")]
        files = {Path(m.name).name: m for m in clips}
        if (
            len(clips) != len(files)
            or len(files) != len(rows)
            or set(files) != {r["path"] for r in rows}
        ):
            raise ValueError("incomplete dev archive")
        recordings = extract(groups, a, files, seen)
        for name, n in STAGES:
            v = write_panel(dest / name, recordings, n)
            info["panels"][name] = v
            print(name, v["clips"], v["phones"], flush=True)
    p.save_json(dest / "summary.json", info)


if __name__ == "__main__":
    os.umask(0o077)
    arg = argparse.ArgumentParser(description=__doc__)
    for k in ("root", "source", "panels", "extra", "dev", "dest"):
        arg.add_argument(k, type=Path)
    reserve(**vars(arg.parse_args()))
