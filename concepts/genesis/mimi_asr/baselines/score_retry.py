"""Compare temperature fallback with the original run on all clips in the panel."""

import argparse
from pathlib import Path

import numpy as np
from compare import COLS, FIELDS, paired
from compare import read as csv_rows
from stats5 import interval, write_csv

HERE = Path(__file__).resolve().parent
RETRY = "Whisper_retry"
TEMPS = [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]


def score(part, work, folder, wavs, original, second, out):
    from score import fold, phones
    from score_rivals import read, references, settings, sha
    from summary import edits

    earlier = read(original / "whisper.meta.json")
    settings(earlier)
    retry = read(second / "fallback.json")
    if (
        retry["seed"] != 122916
        or retry["temperatures"] != TEMPS
        or retry["weights"] != earlier["model_sha256"]
        or retry["meta_sha256"] != sha(original / "whisper.meta.json")
        or retry["options"]
        != {k: v for k, v in earlier["decode"].items() if k != "temperature"}
        or list(retry["files"]) != list(earlier["files"])
    ):
        raise ValueError("different controls")
    rows = []
    for i, (k, ref, h) in enumerate(references(work, folder, part, wavs)):
        r = retry["files"][k]
        if r["sha256"] != h or earlier["files"][k]["wav_sha256"] != h:
            raise ValueError("different audio")
        e, s, d, a = edits(ref, fold(phones(r["text"])))
        rows.append(
            {
                "group": part,
                "clip": i,
                "method": RETRY,
                "length": len(ref),
                "errors": e,
                "S": s,
                "D": d,
                "I": a,
                "warm_segments": r["warm_segments"],
            }
        )
    summary = stats(part, rows)
    out.mkdir(parents=True, exist_ok=True)
    write_csv(out / (part + "-retry.csv"), rows)
    write_csv(out / (part + "-retry-totals.csv"), summary)


def stats(part, rows):
    records, index = paired(csv_rows(HERE / (part + ".csv")), (part,))
    keys = index[part]
    used = 0
    for (g, i), r in zip(keys, rows, strict=True):
        v = tuple(int(r[k]) for k in COLS)
        n, e, s, d, a = v
        w = int(r["warm_segments"])
        if (
            (r["group"], int(r["clip"]), r["method"]) != (g, i, RETRY)
            or set(r) != {*FIELDS, "warm_segments"}
            or w < 0
            or n != records[g, i, "Whisper"][0]
            or e != s + d + a
            or s + d > n
            or min(v) < 0
        ):
            raise ValueError("invalid retry count")
        used += int(w > 0)
        records[g, i, RETRY] = v
    trial = np.asarray([records[g, i, RETRY] for g, i in keys])
    n = trial[:, 0]
    result = []
    for m in ("Whisper", "R12", "HuBERT"):
        delta = trial[:, 1] - np.asarray([records[g, i, m][1] for g, i in keys])
        low, high = interval(delta, n, 122916, 20000)
        result.append(
            dict(
                group=part,
                method=RETRY,
                base=m,
                clips=len(keys),
                **dict(zip(COLS, trial.sum(0).tolist(), strict=True)),
                PER=round(100 * int(trial[:, 1].sum()) / int(n.sum()), 3),
                median_PER=round(float(np.median(100 * trial[:, 1] / n)), 3),
                max_I=int(trial[:, 4].max()),
                over_100_I=int((trial[:, 4] > 100).sum()),
                empty=int(((trial[:, 4] == 0) & (trial[:, 3] == n)).sum()),
                clips_with_warm_output=used,
                wins=int((delta < 0).sum()),
                ties=int((delta == 0).sum()),
                losses=int((delta > 0).sum()),
                delta_pp=round(100 * int(delta.sum()) / int(n.sum()), 3),
                low_pp=low,
                high_pp=high,
            )
        )
    return result


def check(part):
    measured = stats(part, list(csv_rows(HERE / (part + "-retry.csv"))))
    if list(csv_rows(HERE / (part + "-retry-totals.csv"))) != [
        {k: str(v) for k, v in r.items()} for r in measured
    ]:
        raise ValueError("inconsistent aggregate")
    print("checked retry", part, len(measured))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    subs = ap.add_subparsers(required=True)
    s = subs.add_parser("score")
    s.set_defaults(run=score)
    c = subs.add_parser("check")
    c.set_defaults(run=check)
    for p in (s, c):
        p.add_argument("part", choices=["original", "mixed", "fleurs"])
    for key in ("work", "folder", "wavs", "original", "second", "out"):
        s.add_argument(key, type=Path)
    args = vars(ap.parse_args())
    args.pop("run")(**args)
