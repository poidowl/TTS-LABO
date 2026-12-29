"""Which standard-reading phones were recovered, regardless of alignment ties?

For a reference position count whether every, some or no minimum-edit path
matches that phone to the same symbol. This comparison is insensitive to which
one of several equally good alignments the backtrace happens to select.
"""

import argparse
from collections import Counter
from itertools import product
from pathlib import Path

import numpy as np
from compare import COLS, paired, read
from stats5 import write_csv

HERE = Path(__file__).resolve().parent
TRIAD = ("R12", "Whisper_retry", "HuBERT")
STATES = ("hit", "miss", "tie")


def grid(ref, hyp):
    """Prefix edit distance. Use whole rows of insertion prefix minima."""
    n = len(ref)
    m = len(hyp)
    vocab = {s: i for i, s in enumerate(dict.fromkeys([*ref, *hyp]))}
    other = np.asarray([vocab[s] for s in hyp], dtype=np.int32)
    pos = np.arange(m + 1, dtype=np.int32)
    h = np.empty((n + 1, m + 1), dtype=np.int32)
    h[0] = pos
    for i, x in enumerate(ref, 1):
        row = h[i]
        row[0] = i
        np.minimum(h[i - 1, 1:] + 1, h[i - 1, :-1] + (vocab[x] != other), out=row[1:])
        row[:] = np.minimum.accumulate(row - pos) + pos
    return h


def choices(ref, hyp):
    """A matched, substituted or deleted diagonal/vertical move consumes ref[i]."""
    left = grid(ref, hyp)
    right = grid(ref[::-1], hyp[::-1])[::-1, ::-1]
    best = int(left[-1, -1])
    if right[0, 0] != best:
        raise ValueError("inconsistent distances")
    same = (
        np.asarray(tuple(ref), dtype=object)[:, None]
        == np.asarray(tuple(hyp), dtype=object)[None, :]
    )
    through = left[:-1, :-1] + right[1:, 1:]
    yes = (same & (through == best)).any(1)
    swap = (~same) & (through + 1 == best)
    drop = ((left[:-1] + 1 + right[1:]) == best).any(1)
    no = swap.any(1) | drop
    if not (yes | no).all():
        raise ValueError("unreachable reference phone")
    return best, np.where(yes, np.where(no, 2, 0), 1), swap, drop


def certainty(ref, hyp):
    return choices(ref, hyp)[:2]


def outcomes(x, y):
    """Unique symbol, forced deletion or ambiguous miss across optimal paths."""
    best, codes, swap, drop = choices(x, y)
    states = []
    for i, c in enumerate(codes):
        if c != 1:
            states.append(None)
            continue
        symbols = {y[j] for j in np.flatnonzero(swap[i])}
        if drop[i]:
            symbols.add("<del>")
        states.append(next(iter(symbols)) if len(symbols) == 1 else "<amb>")
    return best, codes, states


def check_ref(part, method):
    base, index = paired(read(HERE / (part + ".csv")), (part,))
    if method == "Whisper_retry":
        retry = list(read(HERE / (part + "-retry.csv")))
        for (g, i), r in zip(index[part], retry, strict=True):
            if (r["group"], int(r["clip"]), r["method"]) != (g, i, method):
                raise ValueError("different retry recording")
            base[g, i, method] = tuple(int(r[c]) for c in COLS)
    return base, index[part]


def totals(part, whisper, rows):
    controls = (TRIAD[0], whisper, TRIAD[-1])
    other, keys = check_ref(part, whisper)
    names = ["MIMI", "Whisper", "HuBERT"]
    counts = {}
    for combo, row in zip(product(STATES, repeat=3), rows, strict=True):
        n = int(row["positions"])
        if (
            tuple(row[k] for k in names) != combo
            or n < 0
            or row["group"] != part
            or row["setting"] != whisper
        ):
            raise ValueError("wrong joint bin")
        counts[combo] = n
    n = sum(counts.values())
    if n != sum(other[g, i, "R12"][0] for g, i in keys):
        raise ValueError("wrong phone denominator")
    for j, m in enumerate(controls):
        size = sum(other[g, i, m][0] - sum(other[g, i, m][2:4]) for g, i in keys)
        low = sum(v for k, v in counts.items() if k[j] == "hit")
        high = sum(v for k, v in counts.items() if k[j] != "miss")
        if not low <= size <= high:
            raise ValueError("inconsistent match total")
    return {
        "group": part,
        "setting": whisper,
        "length": n,
        "unambiguous": sum(v for k, v in counts.items() if "tie" not in k),
        "all_hit": counts[("hit",) * 3],
        "all_miss": counts[("miss",) * 3],
        "only_MIMI": counts["hit", "miss", "miss"],
        "only_Whisper": counts["miss", "hit", "miss"],
        "only_HuBERT": counts["miss", "miss", "hit"],
        "only_MIMI_missed": counts["miss", "hit", "hit"],
        "only_Whisper_missed": counts["hit", "miss", "hit"],
        "only_HuBERT_missed": counts["hit", "hit", "miss"],
    }


def name(part, method):
    return part + ("-retry" if method == "Whisper_retry" else "") + "-overlap"


def detail_rows(part, method, by_symbol, missed):
    for sym, n in sorted(by_symbol.items()):
        yield {
            "group": part,
            "setting": method,
            "ref": sym,
            "positions": n,
            "unique_miss": sum(missed[sym].values()),
            "forced_deletion": missed[sym]["<del>"],
            "forced_symbol": sum(
                v for k, v in missed[sym].items() if k not in {"<amb>", "<del>"}
            ),
            "unresolved": missed[sym]["<amb>"],
        }


def checks(part, method, agg, rows, subs):
    by_symbol = {}
    for row in rows:
        sym = row["ref"]
        n, miss, d, s, u = (
            int(row[k])
            for k in (
                "positions",
                "unique_miss",
                "forced_deletion",
                "forced_symbol",
                "unresolved",
            )
        )
        if (
            row["group"] != part
            or row["setting"] != method
            or not sym
            or sym in by_symbol
            or not (
                n > 0 and 0 <= miss <= n and min(d, s, u) >= 0 and d + s + u == miss
            )
        ):
            raise ValueError("inconsistent symbol breakdown")
        by_symbol[sym] = n, miss, s
    if (
        sum(v[0] for v in by_symbol.values()) != agg["length"]
        or sum(v[1] for v in by_symbol.values()) != agg["only_MIMI_missed"]
    ):
        raise ValueError("inconsistent totals")
    seen = set()
    summed = Counter()
    for row in subs:
        x, y, v = row["ref"], row["hyp"], int(row["positions"])
        if (
            row["group"] != part
            or row["setting"] != method
            or not y
            or x == y
            or x not in by_symbol
            or (x, y) in seen
            or v <= 0
            or y in {"<del>", "<amb>"}
        ):
            raise ValueError("invalid substitution")
        seen.add((x, y))
        summed[x] += v
    if any(summed[x] != v[2] for x, v in by_symbol.items()):
        raise ValueError("inconsistent substitution counts")


def score(part, work, folder, wavs, rivals, pred, out, use_retry=False, retry_dir=None):
    from score import fold, phones
    from score_rivals import read as load
    from score_rivals import references, settings, sha
    from summary import edits

    method = "Whisper_retry" if use_retry else "Whisper"
    base, keys = check_ref(part, method)
    fixed = load(rivals / "whisper.meta.json")
    settings(fixed)
    ctc = load(rivals / "ctc.json")
    wm = load(rivals / "whisper.json")
    if use_retry:
        retry = load((retry_dir or pred) / "fallback.json")
        if retry["meta_sha256"] != sha(rivals / "whisper.meta.json"):
            raise ValueError("mismatched retry settings")
        wm = {k: r["text"] for k, r in retry["files"].items()}
    if part != "fleurs":
        mimi = load(work / "pred12" / (part + ".json"))["data"]
    ct = Counter()
    by_symbol = Counter()
    missed = {}
    for (g, i), (k, y, h) in zip(
        keys, references(work, folder, part, wavs), strict=True
    ):
        src = load(pred / (k[:-4] + ".json")) if part == "fleurs" else mimi[k]
        if (
            src["input"] != h
            or fixed["files"][k]["wav_sha256"] != h
            or (use_retry and retry["files"][k]["sha256"] != h)
        ):
            raise ValueError("audio mismatch")
        trial = (
            ("R12", src["pred"]["R12"]),
            (method, fold(phones(wm[k]))),
            ("HuBERT", fold(ctc[k])),
        )
        masks = []
        for m, seq in trial:
            if m == "R12":
                dist, code, causes = outcomes(y, seq)
            else:
                dist, code = certainty(y, seq)
            if dist != base[g, i, m][1] or (len(y), *edits(y, seq)) != base[g, i, m]:
                raise ValueError("reference or prediction mismatch")
            masks.append(code)
        by_symbol.update(y)
        for sym, cause, combo in zip(y, causes, zip(*masks, strict=True), strict=True):
            ct[combo] += 1
            misses = missed.setdefault(sym, Counter())
            if combo == (1, 0, 0):
                misses[cause] += 1
    rows = [
        {
            "group": part,
            "setting": method,
            "MIMI": STATES[m],
            "Whisper": STATES[w],
            "HuBERT": STATES[h],
            "positions": ct[m, w, h],
        }
        for m, w, h in product(range(3), repeat=3)
    ]
    agg = totals(part, method, rows)
    out.mkdir(exist_ok=True, parents=True)
    details = list(detail_rows(part, method, by_symbol, missed))
    subs = [
        {"group": part, "setting": method, "ref": x, "hyp": y, "positions": c}
        for x in sorted(missed)
        for y, c in sorted(missed[x].items())
        if y not in {"<del>", "<amb>"}
    ]
    checks(part, method, agg, details, subs)
    for suffix, table in (("", rows), ("-miss", details), ("-subs", subs)):
        write_csv(out / (name(part, method) + suffix + ".csv"), table)
    print(agg)


def verify(part, use_retry=False):
    method = "Whisper_retry" if use_retry else "Whisper"
    base = name(part, method)
    agg = totals(part, method, list(read(HERE / (base + ".csv"))))
    checks(
        part,
        method,
        agg,
        read(HERE / (base + "-miss.csv")),
        read(HERE / (base + "-subs.csv")),
    )
    print(agg)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(required=True)
    a = sub.add_parser("score")
    b = sub.add_parser("verify")
    a.set_defaults(run=score)
    a.add_argument("--retry-dir", type=Path)
    b.set_defaults(run=verify)
    for p in (a, b):
        p.add_argument("part", choices=("original", "mixed", "fleurs"))
        p.add_argument("--use-retry", action="store_true")
    for k in ("work", "folder", "wavs", "rivals", "pred", "out"):
        a.add_argument(k, type=Path)
    args = vars(ap.parse_args())
    func = args.pop("run")
    if (
        func == score
        and args["part"] == "fleurs"
        and args["use_retry"]
        and not args["retry_dir"]
    ):
        ap.error("Provide --retry-dir separately from the FLEURS predictions")
    func(**args)
