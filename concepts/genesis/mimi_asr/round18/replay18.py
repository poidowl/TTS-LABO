"""Check whether R18 could change any original TinyASR benchmark result.

R18 is identically R17 for nonempty output and prior vetoes. Re-decode the
remaining original ambient recordings, where the control has no transcripts.
"""

import argparse
from collections import Counter
from pathlib import Path

import trial18 as t


def replay(p):
    import pair

    groups = Counter()
    for r in t.read_csv(t.TINY / "edits.csv"):
        if (
            r["group"] in ("jsut", "original", "mixed", "fleurs")
            and r["method"] == "R13"
        ):
            t.require(int(r["hyp"]) > 0, "unexpected empty R13")
            groups[r["group"]] += 1
    t.require(
        dict(groups) == {"jsut": 128, "original": 224, "mixed": 224, "fleurs": 317},
        "primary panels",
    )
    reader = t.hear.reader(p.r3, p.work, "R17")
    rows = [
        {
            "group": "ordinary",
            "clips": sum(groups.values()),
            "replayed": 0,
            "changed": 0,
        }
    ]
    t.ambient16.checked(p.ambient)
    hits = 0
    changed = 0
    for i, (_, _, path, _) in enumerate(t.ambient16.paths(p.ambient, [4, 5])):
        old = t.load(p.pred16 / "ambient" / f"{i:04d}.json")
        t.require(old["meta"]["audio"] == t.sha(path), "wrong ambient input")
        if old["veto"][-1] or old["pred"]:
            continue
        results, _, _, _ = t.listen18.decode(reader, path)
        t.require(
            not results["R17"].segments
            or all(s == "_" for s, _, _ in results["R17"].segments),
            "old ambient output",
        )
        hits += 1
        changed += int(results["R17"] != results["R18"])
    rows.append(
        {"group": "full_ambient", "clips": 240, "replayed": hits, "changed": changed}
    )
    counter = Counter()
    for key, path in pair.sources(p, "scenes"):
        part, i = key.split("_")
        if part == "quiet":
            continue
        old = t.load(p.pred17 / f"{i}-{part}.json")
        t.require(old["meta"]["audio"] == t.sha(path), "original scene changed")
        counter[part, "n"] += 1
        if old["segments"]["R17"] or old["veto"]:
            continue
        results, _, _, _ = t.listen18.decode(reader, path)
        t.require(not results["R17"].segments, "earlier scene error")
        counter[part, "replay"] += 1
        counter[part, "changed"] += int(results["R17"] != results["R18"])
    rows.extend(
        {
            "group": g,
            "clips": counter[g, "n"],
            "replayed": counter[g, "replay"],
            "changed": counter[g, "changed"],
        }
        for g in ("full", "bed", "mixed10", "mixed0")
    )
    return rows


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("config", type=Path)
    args = ap.parse_args()
    p = argparse.Namespace(
        **{k: Path(v).resolve() for k, v in t.load(args.config).items()}
    )
    t.write_csv(p.out / "replay.csv", replay(p))
