"""Verify locked recognizer transcripts, then count paired English word edits."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import random
import re
from statistics import median

# The primary score preserves ASR digits as tokens. A spelling such as
# 'two' vs '2' counts as one edit. Never delete an incorrect number.
def words(s):
    return re.findall(r"[a-z]+(?:'[a-z]+)*|[0-9]+", s.lower().replace("’", "'"))


def alignment(a, b):
    """(S, D, I), choosing diagonal, deletion, insertion on equal distances."""
    row = [(0, 0, j) for j in range(len(b) + 1)]
    for i, x in enumerate(a, 1):
        new = [(0, i, 0)]
        for j, y in enumerate(b, 1):
            s, d, z = row[j-1]
            if x == y:
                new.append((s, d, z))
                continue
            a0, a1, a2 = row[j]
            b0, b1, b2 = new[-1]
            new.append(min((s+1, d, z), (a0, a1+1, a2), (b0, b1, b2+1), key=sum))
        row = new
    return row[-1]


def interval(pairs):
    # Resample sentences, keeping both systems together. No word independence.
    rng = random.Random(20261231)
    boot = []
    for _ in range(10000):
        sample = rng.choices(pairs, k=len(pairs))
        boot.append(100 * sum(d for _, d in sample) / sum(n for n, _ in sample))
    boot.sort()
    return [round(boot[i], 3) for i in (250, 9749)]


def scores(rows):
    refs = sum(row["n"] for row in rows)
    result = {"sentences": len(rows), "words": refs}
    for key in ["a", "b"]:
        e = [sum(row[key]) for row in rows]
        totals = list(map(sum, zip(*(row[key] for row in rows), strict=True)))
        result[key] = {"edits": sum(e), "wer": round(100*sum(e)/refs, 3),
                       "SDI": totals, "worst": max(e), "exact": e.count(0),
                       "median": median(e),
                       "capped": sum(min(r["n"], v) for r, v in zip(rows, e, strict=True))}
    pairs = [(r["n"], sum(r["b"])-sum(r["a"])) for r in rows]
    result["deltaPP"] = round(100*sum(d for _, d in pairs)/refs, 3)
    result["paired95"] = interval(pairs)
    result["winDrawLoss"] = [sum((d>0)-(d<0)==v for _, d in pairs) for v in (-1, 0, 1)]
    return result


def load(path, prompts, voice_offset, method):
    records = json.loads((path / (method+".json")).read_bytes())
    if [rec["id"] for rec in records] != list(prompts):
        raise ValueError("Misaligned IDs")
    for i, record in enumerate(records):
        key = record["id"]
        meta = json.loads((path / (key+".json")).read_bytes())
        if meta["id"] != key or meta["text"] != prompts[key] or record["sha"] != meta["hash"] or \
                meta["voice"] != (i+voice_offset) % 2 or not 0 < meta["peak"] < 1:
            raise ValueError(f"Invalid metadata for {key}")
        wav = path / (key+".wav")
        if wav.exists() and sha256(wav.read_bytes()).hexdigest() != record["sha"]:
            raise ValueError(f"Changed audio for {key}")
    return records


def evaluate(root, group, names):
    prompts = json.loads((root / (group+".json")).read_bytes())
    offset = int(group=="replicate")
    results = {}
    for method in ("v", "w"):
        systems = [load(root / "takes" / group / key, prompts, offset, method) for key in names]
        rows = []
        for i, (a, b) in enumerate(zip(*systems, strict=True)):
            key = a["id"]
            ref = words(prompts[key])
            if not ref:
                raise ValueError(f"Empty reference for {key}")
            rows.append(dict(id=key, voice="AB"[(i+offset) % 2], n=len(ref),
                             a=alignment(ref, words(a["hyp"])), b=alignment(ref, words(b["hyp"]))))
        results[method] = {"all": scores(rows), "rows": rows}
        for voice in "AB":
            results[method][voice] = scores([r for r in rows if r["voice"]==voice])
    return results


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("root", type=Path)
    ap.add_argument("group", choices=("dev", "more", "test", "replicate", "tempo", "path"))
    ap.add_argument("candidate", choices=("front", "contrast", "fixed", "clock", "contour"))
    ap.add_argument("--base", default="original", choices=("original", "front", "contrast"))
    args = ap.parse_args()
    if (args.group=="tempo") != (args.candidate in ("clock", "fixed")) or (
            args.group=="tempo" and args.base!="contrast"):
        ap.error("Compare tempo with --base contrast against clock or fixed")
    if (args.group=="path") != (args.candidate=="contour") or (
            args.group=="path" and args.base!="contrast"):
        ap.error("Compare path with --base contrast against contour")
    names = [args.base, args.candidate]
    result = evaluate(args.root, args.group, names)
    path = args.root / f"{args.group}-{args.base}-{args.candidate}.json"
    with path.open("x") as out:
        json.dump({"group":args.group, "names":names, **result}, out, indent=2)
    for method, rec in result.items():
        print(method, rec["all"])


if __name__ == "__main__":
    main()
