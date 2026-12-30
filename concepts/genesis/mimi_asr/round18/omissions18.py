"""Reference positions missed under every minimum-edit alignment. Post hoc."""

import argparse
import json
from collections import Counter
from pathlib import Path

import trial18 as t

# isort: split
from overlap import outcomes
from pair import check_jsut


def rows_cv(p):
    names = ("whole", "whole-tiny", "cv")
    data = [
        [json.loads(s) for s in (p.out / (n + ".jsonl")).read_text().splitlines()]
        for n in names
    ]
    for i, ((_, ref), a, b, c) in enumerate(zip(t.cv_inputs(p), *data, strict=True)):
        t.require(a["sha"] == b["sha"], "unpaired CV inputs")
        if c[3]["R18"]:
            yield i, ref, a["phones"]["R18"], t.reading(b["text"]), None


def jsut(p):
    check_jsut(
        p.j2, t.trial15.PRIMARY, t.load(t.ROOT / "round17/freeze.json")["development"]
    )
    base = t.load(p.dual / "mimi.json")
    rival = (p.private / "jsut.jsonl").read_text(encoding="utf8").splitlines()
    for i, (key, line) in enumerate(zip(base, rival, strict=True)):
        pred = json.loads(line)
        path = p.j2 / key
        t.require(
            key == pred["key"] and base[key]["sha256"] == pred["sha"] == t.sha(path),
            "unpaired JSUT",
        )
        lab = list(t.scenes17.labels(path))
        yield (
            i,
            [sym for _, _, sym in lab],
            t.fold(base[key]["R13"]),
            t.reading(pred["pred"]["ja-Kana"]),
            [(b - a) / 48 for a, b, _ in lab],
        )


def fleurs(p):
    refs = p.fleurs / "refs.json"
    t.require(
        t.sha(refs) == t.load(t.ROOT / "fleurs/split.json")["reference_sha256"],
        "reference changed",
    )
    src = t.load(refs)
    rival = (p.private / "fleurs.jsonl").read_text(encoding="utf8").splitlines()
    for i, (key, line) in enumerate(zip(sorted(src), rival, strict=True)):
        pred = json.loads(line)
        a = t.load(p.pred13 / "fleurs" / f"{i:04d}.json")
        t.require(
            key == pred["key"] == a["key"]
            and src[key]["sha256"] == pred["sha"] == a["input"],
            "unpaired FLEURS",
        )
        yield (
            i,
            t.fold(src[key]["phones"]),
            t.fold(a["pred"]["R13"]),
            t.reading(pred["pred"]["ja-Kana"]),
            None,
        )


def summary(p):
    seen = {}
    for path in (p.out / "whole.csv", t.TINY / "edits.csv"):
        for r in t.read_csv(path):
            if r["group"] in ("whole", "jsut", "fleurs"):
                seen[r["group"], int(r["clip"]), r["method"]] = tuple(
                    int(r[k]) for k in ("N", "hyp", "S", "D", "I", "E")
                )
    groups = {"whole": rows_cv, "jsut": jsut, "fleurs": fleurs}
    data = {}
    for name, get in groups.items():
        for i, ref, own, rival, ms in get(p):
            sets = []
            for method, hyp in (
                ("R18" if name == "whole" else "R13", own),
                ("ja-Kana", rival),
            ):
                count = t.count(name, i, method, ref, hyp)
                t.require(
                    tuple(count[k] for k in ("N", "hyp", "S", "D", "I", "E"))
                    == seen[name, i, method],
                    "unaligned score",
                )
                _, hits, output = outcomes(ref, hyp)
                sets.append((hits, output))
            (u, a), (v, b) = sets
            for j, s in enumerate(ref):
                forced = a[j] == "<del>"
                other = b[j] == "<del>"
                region = (
                    "head" if j < 2 else ("tail" if j >= len(ref) - 2 else "middle")
                )
                features = [("all", "all"), ("phone", s), ("region", region)]
                if ms is not None:
                    bucket = (
                        "lt40" if ms[j] < 40 else "40to79" if ms[j] < 80 else "ge80"
                    )
                    features.extend([("ms", bucket), ("ms_phone", bucket + "_" + s)])
                for axis, value in features:
                    row = data.setdefault((name, axis, value), Counter())
                    row.update(
                        n=1,
                        drop=int(forced),
                        other_drop=int(other),
                        missed=int(forced and v[j] == 0),
                        reverse=int(other and u[j] == 0),
                        tiny_hit=int(v[j] == 0),
                        own_hit=int(u[j] == 0),
                    )
    return [
        dict(group=k, axis=axis, value=v, **r)
        for (k, axis, v), r in sorted(data.items())
    ]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path)
    args = parser.parse_args()
    p = argparse.Namespace(
        **{k: Path(v).resolve() for k, v in t.load(args.config).items()}
    )
    t.require(not p.out.is_relative_to(t.ROOT.parents[2]), "private output")
    t.write_csv(p.out / "omissions.csv", summary(p))
