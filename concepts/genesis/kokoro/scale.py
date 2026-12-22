"""Estimate acoustic units from the training half of a local study. No fit of intentions."""

import argparse
import os
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "algebra"))
from audit import digest, fingerprint
from io_local import fresh, read, save
from learn import contour_points, duration, phrases, smooth_run, trend
from measure import reopen


def coordinates(curve):
    """Mean, edge difference and middle excess on Genesis's 13-knot grid."""
    p, db = np.asarray(curve).T
    if len(p) != 13 or not np.all(np.isfinite(curve)):
        raise ValueError("Need thirteen measured knots")
    a, b = np.mean(p[:3]), np.mean(p[-3:])
    return dict(height=p.mean(), level=db.mean(), slope=b - a, bow=p[5:8].mean() - (a + b) / 2)


def sample(train, rules):
    result = []
    for i, run in enumerate(phrases(train["events"])):
        points = contour_points(run, train, rules["A"]["targets"])
        curve = smooth_run(points)
        if curve is None or trend(run, train) is None:
            continue
        neutral = sum(duration(rules["U"], e)[0] for e in run)
        observed = sum(e["hi"] - e["lo"] for e in run)
        result.append(
            dict(
                group=i,
                phones=len(run),
                trust=float(np.mean([e["trust"] for e in run])),
                ms=observed * 10,
                logLength=np.log(observed / neutral),
                **coordinates(curve),
            )
        )
    return result


def derive(rows):
    if len(rows) < 4:
        raise ValueError("At least four usable training phrases required")
    quantiles = {
        key: np.quantile([r[key] for r in rows], [0.25, 0.5, 0.75]).tolist()
        for key in ("ms", "logLength", "height", "level", "slope", "bow")
    }
    spread = {k: q[2] - q[0] for k, q in quantiles.items() if k != "ms"}
    return dict(n=len(rows), unit={**spread, "phraseMs": quantiles["ms"][1]}, quartiles=quantiles)


def fit(study, out):
    rules = study / "voice.laws.json"
    plan, lock = read(study / "plan.json"), read(study / "locked.json")
    if (
        digest(rules) != lock["model"]
        or digest(study / "plan.json") != lock["plan"]
        or plan["code"] != fingerprint()
    ):
        raise ValueError("Unmatched Genesis rules, training plan or implementation")
    source = study / "train"
    interval = read(source / "interval.json")
    if [interval["start"], interval["end"]] != plan["fit"]:
        raise ValueError("Training interval does not match")
    model = read(rules)
    rows = sample(reopen(source), model)
    result = derive(rows)
    result["unit"].update(shortMs=10 * model["U"]["short"], longMs=10 * model["U"]["long"])
    strict = [r for r in rows if r["trust"] >= 0.75]
    result.update(
        model=lock["model"],
        plan=lock["plan"],
        scale=digest(__file__),
        input={f: digest(source / f) for f in ("events.json", "frames.study.npz", "interval.json")},
        gap_support=model["U"]["evidence"],
        strict=derive(strict) if len(strict) >= 4 else None,
        rows=rows,
    )
    save(fresh(out) / "units.json", result)
    return result["unit"]


if __name__ == "__main__":
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("study", type=Path)
    p.add_argument("out", type=Path)
    print(fit(**vars(p.parse_args())))
