"""Two references for the very same prediction. Read the prompts only here."""

import argparse
import os
from importlib.metadata import version
from pathlib import Path

from dualmimi import recordings
from dualstats import verify
from overlap import certainty
from score import fold, phones
from score_retry import TEMPS
from score_rivals import read, settings, sha
from stats5 import write_csv
from summary import edits

TRANSCRIPT = "34150d56cf3f72d1dcadc93b4019ae087826bc422697556b57e533be9a219084"


def frozen_predictions(folder, paths):
    names = [p.name for p in paths]
    a = read(folder / "mimi.json")
    c = read(folder / "ctc.json")
    w = read(folder / "whisper.json")
    meta = read(folder / "whisper.meta.json")
    settings(meta)
    r = read(folder / "retry" / "fallback.json")
    if (
        r["seed"] != 122916
        or r["temperatures"] != TEMPS
        or r["weights"] != meta["model_sha256"]
        or r["meta_sha256"] != sha(folder / "whisper.meta.json")
        or r["options"]
        != {k: v for k, v in meta["decode"].items() if k != "temperature"}
    ):
        raise ValueError("wrong controls")
    if any(list(records) != names for records in (a, c, w, meta["files"], r["files"])):
        raise ValueError("different input sets")
    for p in paths:
        k = p.name
        if {
            a[k]["sha256"],
            meta["files"][k]["wav_sha256"],
            r["files"][k]["sha256"],
        } != {sha(p)}:
            raise ValueError("wrong input")
        if any(
            not isinstance(seq, list) or not all(isinstance(x, str) for x in seq)
            for seq in (a[k]["R13"], a[k]["R16"], c[k])
        ):
            raise ValueError("bad hypothesis")
        if a[k]["R16"] and a[k]["R16"] != a[k]["R13"]:
            raise ValueError("unexpected R16 change")
    return a, c, w, r["files"]


def make_rows(paths, predictions, transcript):
    if sha(transcript) != TRANSCRIPT or version("pyopenjtalk-plus") != "0.4.1.post11":
        raise ValueError("wrong transcript or reader")
    texts = dict(
        s.split(":", 1)
        for s in transcript.read_text(encoding="utf-8").splitlines()
        if s
    )
    a, c, w, r = predictions
    for i, p in enumerate(paths):
        k = p.name
        ref = fold(
            [
                s.split()[2].split("-", 1)[1].split("+", 1)[0]
                for s in p.with_suffix(".lab").read_text().splitlines()
            ]
        )
        script = fold(phones(texts[p.stem]))
        if not ref or not script:
            raise ValueError("missing reading")
        by_basis = {
            k: certainty(x, y)[1]
            for k, x, y in (("label", ref, script), ("script", script, ref))
        }
        for method, hyp in (
            ("R13", a[k]["R13"]),
            ("R16", a[k]["R16"]),
            ("Whisper", phones(w[k])),
            ("Whisper_retry", phones(r[k]["text"])),
            ("HuBERT", c[k]),
        ):
            seq = fold(hyp)
            data = {
                "clip": i,
                "method": method,
                "label": len(ref),
                "script": len(script),
                "between": edits(ref, script)[0],
                "phones": len(seq),
            }
            for prefix, basis in (("label", ref), ("script", script)):
                _, s, d, j = edits(basis, seq)
                data.update({prefix + "_S": s, prefix + "_D": d, prefix + "_I": j})
                best, match = certainty(basis, seq)
                if best != s + d + j:
                    raise ValueError("independent alignment check failed")
                mask = by_basis[prefix]
                forced = match[mask == 1]
                data.update(
                    {
                        prefix + "_positions": len(forced),
                        prefix + "_ambiguous": int((mask == 2).sum()),
                        prefix + "_hit": int((forced == 0).sum()),
                        prefix + "_tie": int((forced == 2).sum()),
                    }
                )
            yield data


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("source", "pred", "transcript", "out"):
        ap.add_argument(k, type=Path)
    args = ap.parse_args()
    paths = recordings(args.source)
    rows = list(make_rows(paths, frozen_predictions(args.pred, paths), args.transcript))
    summary = verify(rows)
    args.out.mkdir(exist_ok=True, parents=True)
    write_csv(args.out / "dual.csv", rows)
    write_csv(args.out / "dual-totals.csv", summary)
