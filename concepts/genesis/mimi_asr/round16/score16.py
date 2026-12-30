"""Open references only after checking predictions for every recording."""

import run16
import score14
import verify16
from stats5 import write_csv
from summary import edits


def count(meta, rec, ref):
    hyp = rec["pred"]
    if not isinstance(hyp, list) or any(
        not isinstance(s, str) or s in ("", "_", "sil", "pau") for s in hyp
    ):
        raise ValueError("invalid phones")
    _, s, d, i = edits(ref, hyp)
    row = {k: meta[k] for k in ("group", "clip", "kind", "block", "fold")}
    row.update(length=len(ref), S=s, D=d, I=i, phones=len(hyp), a=hyp.count("a"))
    row.update({m: int(v) for m, v in zip(run16.METHODS, rec["veto"], strict=True)})
    return row


def records(args, spec):
    bank = {}
    for g, n in spec["sizes"].items():
        if sorted(p.name for p in (args.out / g).glob("*.json")) != [
            f"{i:04d}.json" for i in range(n)
        ]:
            raise ValueError("incomplete predictions")
        bank[g] = [run16.read(dst, meta) for meta, p, dst in run16.jobs(g, spec, args)]
    for g, recs in bank.items():
        refs = None
        if g in spec["refs"]:
            refs = score14.references(g, args.field if g == "field15" else args.cv)
            if set(refs) != {r["meta"]["key"] for r in recs}:
                raise ValueError("wrong reference set")
        for rec in recs:
            meta = rec["meta"]
            ref = []
            if refs is not None:
                src = refs[meta["key"]]
                if src["sha256"] != meta["source"]:
                    raise ValueError("source mismatch")
                ref = [
                    s.lower() if s in ("I", "U") else s
                    for s in src["phones"]
                    if s not in ("_", "pau", "sil")
                ]
                if not ref:
                    raise ValueError("missing speech")
            yield count(meta, rec, ref)


if __name__ == "__main__":
    args = run16.arguments(True)
    rows = list(records(args, run16.checked()))
    totals = verify16.report(rows)
    args.report.mkdir(parents=True, exist_ok=True)
    write_csv(args.report / "rows.csv", rows)
    write_csv(args.report / "totals.csv", totals)
    print("passed", verify16.passed(totals))
