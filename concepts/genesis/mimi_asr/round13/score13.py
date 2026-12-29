"""Score completed predictions. Only anonymous edit counts leave this step."""

import argparse
import json
import os
import tempfile
from pathlib import Path

import run13
import verify12
import verify13
from repeats import describe
from run13 import SIZES, checked, sha
from score10 import diagnostic
from stats5 import write_csv
from summary import edits


def load(path):
    return json.loads(path.read_text())


def read_data(work, part, fleurs, dev):
    if part in ("fleurs", "dev13"):
        folder, split = (
            (dev, run13.RESERVE) if part == "dev13" else (fleurs, run13.fe.SPLIT)
        )
        p = folder / "refs.json"
        if sha(p) != split["reference_sha256"]:
            raise ValueError("reference digest mismatch")
        return load(p), folder / "wavs"
    if part == "nonspeech":
        return None, None
    key = verify12.design()["benchmark"]
    p = work / "reserve9" / key / "phones.json"
    if sha(p) != run13.panels10.RESERVES[key]["phones_sha256"]:
        raise ValueError("reserve C mismatch")
    return {k: {"phones": v} for k, v in load(p).items()}, None


def measure(group, i, rec, ref, method):
    hyp = rec["pred"][method]
    if not isinstance(hyp, list) or any(
        not isinstance(x, str) or not x or x == "_" for x in hyp
    ):
        raise ValueError("invalid phone")
    used = method in rec["used"]
    if method in ("fixed", "R13") and not used and hyp != rec["pred"]["R12"]:
        raise ValueError("unchanged input must preserve R12")
    basic, extras = diagnostic(ref, hyp)
    e, s, d, a = edits(ref, hyp)
    if (s, d, a) != (basic["S"], basic["D"], basic["I"]):
        raise ValueError("alignment mismatch")
    lng, number, _ = describe(hyp)
    return {
        "group": group,
        "clip": i,
        "kind": rec["kind"],
        "guard": rec["guard"],
        "mode": rec["modes"][method],
        "method": method,
        "length": len(ref),
        "errors": e,
        **basic,
        "matches": len(ref) - s - d,
        **extras,
        "adjusted": int(used),
        "longest_a": lng,
        "runs": number,
    }


def pairs(work, folder, part, fleurs, dev, spec):
    refs, wavs = read_data(work, part, fleurs, dev)
    seen = set()
    with tempfile.TemporaryDirectory() as tmp:
        for i, (k, _, kind, src, h) in enumerate(
            run13.items(work, part, wavs, Path(tmp))
        ):
            rec = load(folder / part / f"{i:04d}.json")
            if k in seen or (
                rec["key"],
                rec["source"],
                rec["input"],
                rec["kind"],
                rec["part"],
                rec["protocol"],
            ) != (k, src, h, kind, part, spec):
                raise ValueError("unmatched input")
            seen.add(k)
            if (
                list(rec["pred"]) != spec["methods"]
                or list(rec["modes"]) != spec["methods"]
                or not set(rec["used"]) <= {"fixed", "R13"}
            ):
                raise ValueError("unexpected methods")
            if refs is not None and refs[k].get("sha256", h) != h:
                raise ValueError("wrong WAV hash")
            ref = (
                []
                if refs is None
                else [
                    s.lower() if s in ("I", "U") else s
                    for s in refs[k]["phones"]
                    if s not in ("_", "pau", "sil")
                ]
            )
            for method in spec["methods"]:
                yield measure(part, i, rec, ref, method)
    if refs is not None and seen != set(refs):
        raise ValueError("incomplete reference set")


def score(work, folder, fleurs, dev, out):
    spec = checked()
    for g, n in SIZES.items():
        if sorted(p.name for p in (folder / g).glob("*.json")) != [
            f"{i:04d}.json" for i in range(n)
        ]:
            raise ValueError("seal all predictions before scoring")
    rows = [r for part in SIZES for r in pairs(work, folder, part, fleurs, dev, spec)]
    stats = verify13.totals(rows)
    out.mkdir(exist_ok=False)
    write_csv(out / "paired.csv", rows)
    write_csv(out / "totals.csv", stats)
    verify13.verify(out)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for key in ("work", "folder", "fleurs", "dev", "out"):
        ap.add_argument(key, type=Path)
    score(**vars(ap.parse_args()))
