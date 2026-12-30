"""Post-hoc score breakdown for precise, rival-stable substitutions.

Test admissibility before beam pruning. Re-score only the proposed single
substitution with the same intervals, including all later history changes.
Re-run the complete decoder separately when toggling noise treatment.
"""

import argparse
import sys
from pathlib import Path

import numpy as np
from transitions import RIVALS, ROOT, archived, load, require, sha, write_csv

# isort: split
sys.path.insert(0, str(ROOT / "fleurs"))
import background7 as bg
import bed13
import explain13 as eh
import hear
import lattice10
import listen12 as ll
from overlap import grid, outcomes
from score import edits, fold

PAIRS = (("m", "n"), ("n", "m"), ("t", "k"), ("k", "t"), ("a", "o"), ("o", "a"))


def unique(y, h, j):
    # exactly one diagonal target and no alternatives
    left = grid(y, h)
    right = grid(y[::-1], h[::-1])[::-1, ::-1]
    best = left[-1, -1]
    if np.any(left[j] + 1 + right[j + 1] == best):
        return None
    k = [
        i
        for i, v in enumerate(h)
        if left[j, i] + (v != y[j]) + right[j + 1, i + 1] == best
    ]
    return k[0] if len(k) == 1 else None


def record(reader, f, mode):
    base = ll.original(reader, f)
    rate = ll.warp9.choose(f, reader.large, reader.phone, reader.calibration)
    cost = base.cost
    if rate != 1.0:
        cost = cost + (1.45 if mode == "raw" else 1.0) * ll.difference(
            reader, f, base, rate
        )
    u, d, e, m, path = ll.first_path(base, cost)
    _, amount, model = ll.PLANS["R12"]
    old = base.aux + 10.0 * (cost - base.cost)
    z = ll.frames12.coords(f, reader.large, rate, reader.windows[ll.frames12.BASIS])
    new = ll.context12.evidence(z, reader.variant[model])
    v = ll.refine(cost, u, old, new, amount)
    search = reader.search["scaled"]
    charge = ll.listen11.CHARGE
    seg, report = search.decode(
        v, d, e, m, path, charge, beam=ll.BEAM, cutoff=ll.CUTOFF
    )
    parts = (cost, (u - cost) * amount, v - (cost + (u - cost) * amount))
    args = (search, parts, d, e, charge)
    tally = eh.ledger(seg, *args)
    if not np.isclose(tally.sum(), report[0], atol=0.002, rtol=1e-6):
        raise ValueError("score mismatch")
    return seg, args, tally, m, path


def analysis(reader, params, x, y, src, dst, j):
    i = x["i"]
    ref = x["ref"]
    rec = load(params.pred13 / "mixed" / f"{i:04d}.json")
    path = params.mixed / rec["key"]
    require(sha(path) == y["audio"], "unexpected recording")
    raw, samples = bg.read_input(path)
    h, _g, mode, bed = bed13.route(raw, samples)
    f, mode = bed13.revise(h, mode, bed, len(samples), "R13")
    seg, args, total, m, path = record(reader, f, mode)
    hyp = fold([s for s, a, b in seg])
    require(
        hyp == fold(rec["pred"]["R13"]) and mode == rec["modes"]["R13"],
        "R13 replay changed",
    )
    index = unique(ref, hyp, j)
    variants = {}
    for name, feat, scale in [
        ("both", raw, "raw"),
        ("filter", raw, mode),
        ("scale", f, "raw"),
    ]:
        seq = (
            ll.evaluate(reader, feat, ("R12",), False, scale)["R12"]
            if feat is not f or scale != mode
            else hyp
        )
        seq = fold(seq)
        delta, c, s = outcomes(ref, seq)
        variants[name] = [int(c[j]), s[j], int(delta)]
    stat = {
        "i": i,
        "j": j,
        "src": src,
        "dst": dst,
        "mode": mode,
        "variants": variants,
        "base": edits(ref, hyp)[0],
    }
    if index is None:
        return stat
    which = [k for k, (p, a, b) in enumerate(seg) if p != "_"][index]
    p, a, b = seg[which]
    require(p == dst, "wrong competing segment")
    alt = seg.copy()
    alt[which] = (src, a, b)
    t = eh.ledger(alt, *args)
    search, parts, d, _e, _charge = args
    ix = search.labels.index(src)
    keep = lattice10.retained(path, search.labels, len(parts[0]), d)[a, ix]
    post, left, right = m
    ok = (
        np.isfinite(d[b - a - 1, ix])
        and (keep or left[a, ix] >= ll.CUTOFF)
        and (
            int(keep) == b
            or (right[b, ix] >= ll.CUTOFF and post[a:b, ix].mean() >= ll.CUTOFF)
        )
    )
    stat.update(cost=(t - total).tolist(), open=bool(ok), rate=(b - a))
    return stat


def combine(records):
    for src, dst in PAIRS:
        hits = [r for r in records if (r["src"], r["dst"]) == (src, dst)]
        cost = np.array([r["cost"] for r in hits if "cost" in r])
        require(
            cost.ndim == 2 and cost.shape[1] == 7 and np.isfinite(cost).all(),
            "missing path costs",
        )
        total = cost.sum(1)
        for name in ("both", "filter", "scale"):
            by_clip = {}
            for r in hits:
                values = (r["base"], r["variants"][name][2])
                require(
                    by_clip.setdefault(r["i"], values) == values, "inconsistent replay"
                )
            old, new = np.asarray(list(by_clip.values())).T
            yield {
                "ref": src,
                "out": dst,
                "removed": name,
                "sites": len(hits),
                "clips": len(old),
                "restored": sum(r["variants"][name][0] == 0 for r in hits),
                "tie": sum(r["variants"][name][0] == 2 for r in hits),
                "before": int(old.sum()),
                "after": int(new.sum()),
                "wins": int((new < old).sum()),
                "losses": int((new > old).sum()),
                "unique": len(cost),
                "admitted": sum(r.get("open", False) for r in hits),
                "higher_total": int((total > 0).sum()),
                "higher_frame": int((cost[:, :3].sum(1) > 0).sum()),
                "higher_history": int((cost[:, 3] > 0).sum()),
                "history_decisive": int(((total > 0) & (total - cost[:, 3] < 0)).sum()),
            }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("config", type=Path)
    cli.add_argument("out", type=Path)
    args = cli.parse_args()
    p = argparse.Namespace(**{k: Path(v) for k, v in load(args.config).items()})
    ref = p.work / "reserve9/reserveC/phones.json"
    require(
        sha(ref)
        == load(ROOT / "round09/reserves.json")["panels"]["reserveC"]["phones_sha256"],
        "reference mismatch",
    )
    refs = load(ref)
    reader = hear.reader(p.r3, p.work, "R13")
    records = []
    for x, y in zip(
        *(archived(p, g, refs) for g in ("original", "mixed")), strict=True
    ):
        require(
            x["ref"] == y["ref"] and x["audio"] == y["source"] and x["i"] == y["i"],
            "not paired",
        )
        for j, src in enumerate(x["ref"]):
            dst = y["mask"]["R13"][1][j]
            if (src, dst) not in PAIRS or x["mask"]["R13"][0][j] != 0:
                continue
            if any(t["mask"][m][0][j] for t in (x, y) for m in RIVALS):
                continue
            records.append(analysis(reader, p, x, y, src, dst, j))
    write_csv(args.out, list(combine(records)))


if __name__ == "__main__":
    main()
