"""Hold out one recording per Japanese FLEURS test prompt without inference.

The test split and rules are independent of acoustic and language training.
This command never extracts arbitrary archive paths. Keep its output private.
"""

import argparse
import csv
import hashlib
import io
import json
import os
import re
import tarfile
import wave
from collections import Counter
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
URL = "https://huggingface.co/datasets/google/fleurs/resolve/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/ja_jp"
FILES = {
    "test.tsv": "5dd9643511437414681ad3f23508596c621cdf78978724a09f1f06fefe9d300b",
    "test.tar.gz": "5de465fa7aaafc4e2c13aba44771550b8cd2dd29bb9b265daeb6d92ca8e0c136",
}
SIMPLE = re.compile("[ぁ-んァ-ヶー一-龥、。？！々・]{3,180}")


def sha(file):
    with file.open("rb") as fp:
        return hashlib.file_digest(fp, "sha256").hexdigest()


def convert(raw, size):
    """Decode the float WAV, preserving length, gain and leading/trailing silence."""
    from scipy.io import wavfile

    rate, x = wavfile.read(io.BytesIO(raw))
    if (
        x.ndim != 1
        or x.dtype != np.float32
        or len(x) != size
        or rate != 16000
        or not 1600 <= len(x) <= 480_000
        or not np.isfinite(x).all()
    ):
        raise ValueError("unexpected WAV geometry or sample")
    a = np.rint(x.astype("d") * 32768)
    clips = int(((a < -32768) | (a > 32767)).sum())
    pcm = a.clip(-32768, 32767).astype("<i2").tobytes()
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setparams((1, 2, 16000, 0, "NONE", "NONE"))
        w.writeframes(pcm)
    return out.getvalue(), hashlib.sha256(pcm).hexdigest(), clips


def choose(rows, labels, words, seen, normalize, transcribe):
    """The hash order depends only on the filename, never on sound or scores."""
    texts = set(words)
    readings = set(seen)
    labels = set(labels) - {"_"}
    data = {}
    reasons = Counter()

    def key(row):
        return hashlib.sha256(("mimi-fleurs-v1|" + row[1]).encode()).digest()

    for row in sorted(rows, key=key):
        _, name, text, _, _, count, _ = row
        norm = normalize(text)
        if norm in texts:
            reasons["repeat_or_overlap"] += 1
            continue
        seq = tuple(transcribe(text))
        if not norm or not seq or set(seq) - labels:
            reasons["unrepresented"] += 1
            continue
        if seq in readings:
            reasons["repeat_or_overlap"] += 1
            continue
        if name in data or Path(name).name != name or not name.endswith(".wav"):
            raise ValueError("ambiguous filename")
        texts.add(norm)
        readings.add(seq)
        kind = "simple" if SIMPLE.fullmatch(text) else "other"
        data[name] = (len(data), seq, kind, int(count))
    return data, dict(reasons)


def write(directory, members, picked, out, blocked):
    records = {}
    seen = set()
    n_clipped = 0
    with tarfile.open(directory / "test.tar.gz", mode="r|gz") as ar:
        for entry in ar:
            if not entry.isfile():
                continue
            name = Path(entry.name).name
            if name not in members or name in seen:
                raise ValueError("unknown or repeated member")
            seen.add(name)
            if name not in picked:
                continue
            index, seq, kind, n = picked[name]
            wav, raw, clipped = convert(ar.extractfile(entry).read(), n)
            if raw in blocked:
                raise ValueError("duplicate PCM")
            blocked.add(raw)
            n_clipped += clipped
            local = f"{index:04d}.wav"
            with (out / "wavs" / local).open("xb") as f:
                f.write(wav)
            records[local] = {
                "kind": kind,
                "phones": seq,
                "samples": n,
                "sha256": hashlib.sha256(wav).hexdigest(),
            }
    if seen != members or len(records) != len(picked):
        raise ValueError("missing recordings")
    return dict(sorted(records.items())), n_clipped


def collect(source, dest, root, work, extra, cv):
    import history11
    import prepare as p

    for k, h in FILES.items():
        if sha(source / k) != h:
            raise ValueError("mismatched FLEURS split")
    with (source / "test.tsv").open(encoding="utf-8") as fp:
        rows = list(csv.reader(fp, delimiter="\t", quoting=csv.QUOTE_NONE))
    members = {r[1] for r in rows}
    if (
        len(rows) != 650
        or len(members) != len(rows)
        or len({r[2] for r in rows}) != 321
    ):
        raise ValueError("wrong test inventory")
    with np.load(work / "r6/rhythm.npz", allow_pickle=False) as m:
        labels = m["labels"].tolist()
    words, phones = history11.blocked(root, work, extra, cv)
    phones.update(history11.transcripts(root, work, extra, cv, labels))
    for r in p.read_tsv(cv / "cvtrain.tsv"):
        words.add(p.normalized(r["sentence"]))
    _, _, pcm, _ = p.previous(root)
    splits = HERE.parent
    old = p.read_json(splits / "round05/splits.json")["panels"]
    new = p.read_json(splits / "round09/reserves.json")["panels"]
    for d in (
        root / "acc4/train",
        extra,
        *(work / "panels" / k for k in old),
        *(work / "reserve9" / k for k in new),
    ):
        for name in p.read_json(d / "references.json"):
            pcm.add(p.pcm_digest(d / "wavs" / name))
    more = p.read_json(work / "extra12/phones.json")
    for name in more:
        pcm.add(p.pcm_digest(work / "extra12" / name))
    picked, why = choose(rows, labels, words, phones, p.normalized, p.phones_for)
    dest.mkdir(parents=True, exist_ok=False)
    (dest / "wavs").mkdir()
    rec, n_clipped = write(source, members, picked, dest, pcm)
    p.save_json(dest / "refs.json", rec)
    report = {
        "source": URL,
        "hashes": FILES,
        "source_rows": len(rows),
        "prompt_count": len({r[2] for r in rows}),
        "omitted_rows": why,
        "clips": len(rec),
        "clipped_samples": n_clipped,
        "reference_sha256": sha(dest / "refs.json"),
    }
    for group in ("all", "simple", "other"):
        selected = [v for v in rec.values() if group == "all" or v["kind"] == group]
        report[group] = {
            "clips": len(selected),
            "phones": sum(len(v["phones"]) for v in selected),
            "samples": sum(v["samples"] for v in selected),
        }
    lock = HERE / "split.json"
    if lock.exists() and report != p.read_json(lock):
        raise ValueError("replay did not match the registered split")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for key in ("source", "dest", "root", "work", "extra", "cv"):
        ap.add_argument(key, type=Path)
    collect(**vars(ap.parse_args()))
