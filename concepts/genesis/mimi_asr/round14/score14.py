"""Open held references for scoring after all predictions have been written."""

import argparse
import json
import os
import tempfile
from pathlib import Path

import run14
import verify14
from dataset import sha
from score13 import measure
from stats5 import write_csv


def checked_file(path, h):
    if sha(path) != h:
        raise ValueError("reference digest mismatch")
    return json.loads(path.read_text())


def references(g, folder):
    if g.startswith("field"):
        return checked_file(folder / "refs.json", run14.FIELD[g]["reference_sha256"])
    if g not in ("original", "mixed"):
        raise ValueError("unknown group")
    meta = checked_file(folder / "references.json", run14.CV["references_sha256"])
    phones = checked_file(folder / "phones.json", run14.CV["phones_sha256"])
    if meta.keys() != phones.keys():
        raise ValueError("CV reference set changed")
    return {k: {"phones": v, "sha256": meta[k]["sha256"]} for k, v in phones.items()}


def records(spec, folders, pred, switch=verify14.SWITCH):
    for g, n in spec["sizes"].items():
        if sorted(p.name for p in (pred / g).glob("*.json")) != [
            f"{i:04d}.json" for i in range(n)
        ]:
            raise ValueError("all predictions must exist before scoring")
    for g in spec["sizes"]:
        folder = folders.get(g)
        if folder is None and g != "nonspeech":
            raise ValueError("missing evaluation folder")
        refs = None if folder is None else references(g, folder)
        seen = set()
        with tempfile.TemporaryDirectory() as tmp:
            for i, item in enumerate(run14.audio(folder, g, spec, Path(tmp))):
                key, _, _, src, _ = item
                if key in seen:
                    raise ValueError("duplicate clip")
                seen.add(key)
                rec = run14.read(
                    pred / g / f"{i:04d}.json", run14.header(g, spec, item)
                )
                if rec["used"] not in ([], list(switch)):
                    raise ValueError("unexpected background correction")
                for m, base in switch.items():
                    if not rec["used"] and rec["pred"][m] != rec["pred"][base]:
                        raise ValueError("unchanged audio gave a different prediction")
                ref = []
                if refs is not None:
                    if refs[key]["sha256"] != src:
                        raise ValueError("mismatched source")
                    ref = [
                        s.lower() if s in ("I", "U") else s
                        for s in refs[key]["phones"]
                        if s not in ("_", "pau", "sil")
                    ]
                for m in spec["methods"]:
                    yield measure(g, i, rec, ref, m)
        if refs is not None and set(refs) != seen:
            raise ValueError("incomplete panel")


def score(pred, field, cv, out):
    spec = run14.checked()
    rows = list(records(spec, {"field14": field, "original": cv, "mixed": cv}, pred))
    stats = verify14.summarize(rows, spec)
    out.mkdir(exist_ok=False)
    write_csv(out / "paired.csv", rows)
    write_csv(out / "totals.csv", stats)
    verify14.verify(out)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("pred", "field", "cv", "out"):
        ap.add_argument(k, type=Path)
    score(**vars(ap.parse_args()))
