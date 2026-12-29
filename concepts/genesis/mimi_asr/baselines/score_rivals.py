"""Join two independent controls only after inference. Emit anonymous counts."""

import argparse
import hashlib
import json
import os
import tempfile
from pathlib import Path

from compare import NEW, ROOT, table
from panels10 import items
from stats5 import write_csv
from summary import edits
from verify12 import design, sources


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def materialize(work, out):
    """Generate the exact R12 test inputs separately from scoring."""
    out.mkdir(exist_ok=False, parents=True)
    with tempfile.TemporaryDirectory() as tmp:
        for key, p, _, _, h in items(work, "mixed", design(), Path(tmp)):
            dest = out / key
            with dest.open("xb") as f:
                f.write(p.read_bytes())
            if sha(dest) != h:
                raise ValueError("wrong mixed audio")


def references(work, folder, part, wavs):
    if part == "fleurs":
        spec = read(ROOT / "fleurs/split.json")
        p = folder / "refs.json"
        if sha(p) != spec["reference_sha256"]:
            raise ValueError("wrong external references")
        for k, item in read(p).items():
            if sha(wavs / k) != item["sha256"]:
                raise ValueError("wrong FLEURS WAV")
            yield k, item["phones"], item["sha256"]
        return
    key = design()["benchmark"]
    spec = read(ROOT / "round09/reserves.json")["panels"][key]
    p = work / "reserve9" / key / "phones.json"
    if sha(p) != spec["phones_sha256"]:
        raise ValueError("wrong reserve references")
    refs = read(p)
    batch = read(work / "pred12" / (part + ".json"))
    if batch["design"] != design():
        raise ValueError("mismatched R12 protocol")
    with tempfile.TemporaryDirectory() as tmp:
        for k, _, _, src, h in items(work, part, design(), Path(tmp)):
            if (
                batch["data"][k]["source"] != src
                or batch["data"][k]["input"] != h
                or sha(wavs / k) != h
            ):
                raise ValueError("control and MIMI audio differ")
            yield k, refs[k], h


def settings(meta):
    expected = {
        "language": "ja",
        "task": "transcribe",
        "beam_size": 5,
        "temperature": 0.0,
        "condition_on_previous_text": False,
        "initial_prompt": None,
        "prefix": None,
        "hotwords": None,
        "vad_filter": False,
        "word_timestamps": False,
        "without_timestamps": False,
    }
    if meta["decode"] != expected or meta["compute_type"] != "float32":
        raise ValueError("changed Whisper settings")
    models = {}
    for line in (ROOT / "round03/rival/tiny.sha256").read_text().splitlines():
        digest, name = line.split()
        models[Path(name).name] = digest
    if models != meta["model_sha256"]:
        raise ValueError("wrong Whisper model")


def score(work, folder, part, wavs, pred, out):
    from score import fold, phones

    sources()
    ctc = read(pred / "ctc.json")
    whisper = read(pred / "whisper.json")
    meta = read(pred / "whisper.meta.json")
    settings(meta)
    names = sorted(p.name for p in wavs.glob("*.wav"))
    if any(list(d) != names for d in (ctc, whisper, meta["files"])):
        raise ValueError("different recording inventories")
    rows = []
    for i, (k, ref, h) in enumerate(references(work, folder, part, wavs)):
        if names[i] != k or meta["files"][k]["wav_sha256"] != h:
            raise ValueError("different order or input")
        if (
            not isinstance(ctc[k], list)
            or not all(isinstance(p, str) for p in ctc[k])
            or not isinstance(whisper[k], str)
        ):
            raise ValueError("unexpected prediction")
        for m, hyp in (("Whisper", phones(whisper[k])), ("HuBERT", ctc[k])):
            e, s, d, a = edits(ref, fold(hyp))
            rows.append(
                {
                    "group": part,
                    "clip": i,
                    "method": m,
                    "length": len(ref),
                    "errors": e,
                    "S": s,
                    "D": d,
                    "I": a,
                }
            )
    stats = table(rows, (part,))
    if len(rows) != len(names) * 2:
        raise ValueError("unpaired clips")
    out.mkdir(exist_ok=True, parents=True)
    write_csv(out / (part + ".csv"), rows)
    write_csv(out / (part + "-totals.csv"), stats)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    cmd = ap.add_subparsers(required=True)
    build = cmd.add_parser("materialize")
    build.set_defaults(run=materialize)
    for k in ("work", "out"):
        build.add_argument(k, type=Path)
    join = cmd.add_parser("score")
    join.set_defaults(run=score)
    join.add_argument("part", choices=NEW)
    for k in ("work", "folder", "wavs", "pred", "out"):
        join.add_argument(k, type=Path)
    args = vars(ap.parse_args())
    args.pop("run")(**args)
