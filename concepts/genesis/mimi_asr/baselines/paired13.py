"""Compare the research default with two Whisper settings and phone CTC.

No new ASR runs. Both the baseline and the R13 scores must reproduce the
original per-recording R12 edit counts in the same order.
"""

import argparse
from pathlib import Path

import numpy as np
from compare import COLS, NEW, ROOT, paired, read
from score_retry import RETRY, stats
from stats5 import interval, write_csv

HERE = Path(__file__).resolve().parent


def joined(part):
    records, index = paired(read(HERE / (part + ".csv")), (part,))
    trial = list(read(HERE / (part + "-retry.csv")))
    stats(part, trial)
    rows = [
        r
        for r in read(ROOT / "round13/results/paired.csv")
        if r["group"] == part and r["method"] in ("R12", "R13")
    ]
    keys = index[part]
    if len(rows) != 2 * len(keys):
        raise ValueError("incomplete R13 comparison")
    for j, ((g, i), r) in enumerate(zip(keys, trial, strict=True)):
        records[g, i, RETRY] = tuple(int(r[k]) for k in COLS)
        for m, b in zip(("R12", "R13"), rows[2 * j : 2 * j + 2], strict=True):
            if (g, i, m) != (b["group"], int(b["clip"]), b["method"]):
                raise ValueError("R13 recording mismatch")
            counts = tuple(int(b[k]) for k in COLS)
            n, e, s, d, ins = counts
            base = records[g, i, "R12"]
            if (
                n != base[0]
                or min(counts) < 0
                or s + d > n
                or e != s + d + ins
                or (m == "R12" and counts != base)
            ):
                raise ValueError("edit mismatch")
            records[g, i, m] = counts
    return {
        m: np.array([records[g, i, m] for g, i in keys], dtype=np.int64)
        for m in ("R13", "Whisper", RETRY, "HuBERT")
    }


def summary(part, arrays):
    r = arrays["R13"]
    n = r[:, 0]
    answer = []
    for m, a in arrays.items():
        delta = r[:, 1] - a[:, 1]
        lo, hi = interval(delta, n, 122917, 20000) if m != "R13" else (0.0, 0.0)
        answer.append(
            {
                "group": part,
                "method": m,
                "clips": len(r),
                **dict(zip(COLS, a.sum(0).tolist(), strict=True)),
                "PER": round(100 * a[:, 1].sum() / n.sum(), 3),
                "median_PER": round(float(np.median(100 * a[:, 1] / n)), 3),
                "R13_wins": int((delta < 0).sum()),
                "ties": int((delta == 0).sum()),
                "R13_losses": int((delta > 0).sum()),
                "R13_minus_other_pp": round(100 * delta.sum() / n.sum(), 3),
                "low_pp": lo,
                "high_pp": hi,
            }
        )
    return answer


def tail(part, arrays):
    base = arrays["Whisper"]
    retry = arrays[RETRY]
    marker = base[:, 4] > 100
    return {
        "group": part,
        "original_over_100_insertions": int(marker.sum()),
        "errors_before": int(base[marker, 1].sum()),
        "errors_after": int(retry[marker, 1].sum()),
        "other_clips": int((~marker).sum()),
        "other_error_delta": int((retry[~marker, 1] - base[~marker, 1]).sum()),
    }


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--out",
        type=Path,
        help="write a new comparison instead of checking the published one",
    )
    opt = ap.parse_args()
    results = []
    details = []
    for part in NEW:
        arrays = joined(part)
        results.extend(summary(part, arrays))
        details.append(tail(part, arrays))
    for file, rows in (("paired13.csv", results), ("tail.csv", details)):
        if opt.out:
            write_csv(opt.out / file, rows)
        elif list(read(HERE / file)) != [
            {k: str(v) for k, v in r.items()} for r in rows
        ]:
            raise ValueError("recount differs")
        print(file, len(rows))
