"""Explore pitch coverage on already opened speech. These are oracle fits.

Use the original Genesis estimate, including context-dependent inflections,
as a second reference. Hold a whole phone out of fitting, so smoothing a
13-point contour cannot leak that phone into adjacent fitted points.
"""

import argparse
import os
import sys
from pathlib import Path

import numpy as np
from remainder import audit as decompose
from scale import sample
from scipy.optimize import lsq_linear

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "algebra"))
from algebra import UNVOICED
from audit import digest, fingerprint
from compose import control
from io_local import fresh, read, save
from learn import SPLITS, contour_points, phrases, smooth_run
from listening import layout
from measure import reopen
from replay.pairs import survey

MODES = {
    "base": None,
    "up": ([-1, 0, -1], [1, 1, 1]),
    "both": ([-1, -1, -1], [1, 1, 1]),
    "free": (-np.inf, np.inf),
}


def basis(t, units):
    x = 12 * t - 6
    return np.column_stack(
        [
            np.full(len(x), units["height"]),
            units["slope"] * x / 10,
            units["bow"] * (14 - x * x) / 25,
        ]
    )


def drop_one(matrix, y, weights, ids):
    """Each unit votes once, even when it occupies several frames."""
    unique, index = np.unique(ids, return_inverse=True)
    if len(unique) < 4:
        return None
    errors = {k: [] for k in MODES}
    rows = []
    for j, token in enumerate(unique):
        here = index == j
        a = matrix[~here] * np.sqrt(weights[~here, None])
        b = y[~here] * np.sqrt(weights[~here])
        if np.linalg.matrix_rank(a) < 3:
            return None
        row = {"index": int(token), "targets": y[here].tolist(), "fits": {}}
        for k, bounds in MODES.items():
            x = np.zeros(3)
            if bounds is not None:
                fit = lsq_linear(a, b, bounds=bounds)
                if not fit.success:
                    raise ArithmeticError(fit.message)
                x = fit.x
            pred = matrix[here] @ x
            err = float(np.mean(np.abs(pred - y[here])))
            errors[k].append(err)
            row["fits"][k] = dict(parameters=x.tolist(), predictions=pred.tolist(), error=err)
        rows.append(row)
    return dict(mae={k: float(np.mean(a)) for k, a in errors.items()}, rows=rows)


def summarise(rows):
    if not rows:
        return dict(n=0)
    err = {k: np.array([t["mae"][k] for t in rows]) for k in MODES}
    change = err["both"] - err["up"]
    epsilon = 1.0e-6  # report numerical ties only, no acoustic pass threshold
    return dict(
        n=len(rows),
        mean={k: float(q.mean()) for k, q in err.items()},
        median={k: float(np.median(q)) for k, q in err.items()},
        delta=change.tolist(),
        lower=int((change < -epsilon).sum()),
        equal=int((abs(change) <= epsilon).sum()),
        higher=int((change > epsilon).sum()),
        epsilon=epsilon,
    )


def raw_phones(source, pairs, planned, units, strict):
    logs = []
    for group, new in pairs:
        a, b = group[0]["lo"], group[-1]["hi"]
        start = new[0]["lo"]
        pred = 12 * np.log2(planned["pitch"][start : start + b - a] / 220)
        error = source["pitch"][a:b] - pred
        index, data, w = [], [], []
        for i, (src, dest) in enumerate(zip(group, new, strict=True)):
            if src["symbol"] != dest["symbol"] or src["symbol"] in UNVOICED:
                continue
            if strict and (src["mate"] is None or src["trust"] < 0.5):
                continue
            q = np.arange(src["lo"] - a, src["hi"] - a)
            if (int(q[0]), int(q[-1]) + 1) != (dest["lo"] - start, dest["hi"] - start):
                raise ValueError("Inconsistent phrase clocks")
            q = q[np.isfinite(error[q])]
            if len(q) < (3 if strict else 1):
                continue
            index.extend([i] * len(q))
            data.extend(q)
            w.extend([1 / len(q)] * len(q))
        if not data:
            continue
        loc = np.array(data)
        matrix = basis((loc + 0.5) / (b - a), units)
        lot = drop_one(matrix, error[loc], np.array(w), np.array(index))
        if lot is not None:
            logs.append(dict(group=group[0]["group"], start=a, end=b, **lot))
    return dict(summary=summarise(logs), groups=logs)


def curves(source, model, units):
    runs = phrases(source["events"])
    rows = sample(source, model)
    base = np.array(model["P"]["modes"]["pooled"]["knots"])
    logs = []
    for row in rows:
        run = runs[row["group"]]
        measured = smooth_run(contour_points(run, source, model["A"]["targets"]))
        y = measured[:, 0] - base[:, 0]
        lot = drop_one(basis(SPLITS, units), y, np.ones(13), np.arange(13))
        if lot is not None:
            evidence = decompose(measured - base)
            difference = evidence["code"]["wide"]
            normal = {k: difference[k] / units[k] if units[k] else None for k in difference}
            logs.append(
                dict(
                    group=row["group"],
                    difference=difference,
                    normal=normal,
                    original=measured.tolist(),
                    evidence=evidence,
                    **lot,
                )
            )

    def evidence(key, op):
        return op(np.asarray([r["evidence"][key] for r in logs]), axis=0).tolist() if logs else None

    return dict(
        eligible=len(rows),
        phrases=len(runs),
        falling_relative_to_pooled=sum(bool(q["difference"]["slope"] < 0) for q in logs),
        lower_and_louder=sum(
            bool(q["difference"]["height"] < 0 < q["difference"]["level"]) for q in logs
        ),
        higher_and_softer=sum(
            bool(q["difference"]["height"] > 0 > q["difference"]["level"]) for q in logs
        ),
        fine_mean_abs=evidence("fine_mean_abs", np.mean),
        fine_max=evidence("fine_max", np.max),
        reconstructed_max=evidence("reconstructed_max", np.max),
        summary=summarise(logs),
        groups=logs,
    )


def repeats(study):
    rows = []
    for item in survey(study)["pairs"]:
        detail = item["details"]
        rows.append(
            dict(
                a=item["a"],
                b=item["b"],
                n=item["n"],
                ms=sum(-q["ms"] for q in detail),
                level=float(np.median([-q["level_db"] for q in detail])),
            )
        )
    return dict(
        n=len(rows),
        longer=sum(q["ms"] > 0 for q in rows),
        softer=sum(q["level"] < 0 for q in rows),
        both=sum(q["ms"] > 0 and q["level"] < 0 for q in rows),
        rows=rows,
    )


def inspect(study, scales, out):
    rules = study / "voice.laws.json"
    plan, lock = read(study / "plan.json"), read(study / "locked.json")
    data = read(scales)
    if not (
        digest(rules) == lock["model"] == data["model"]
        and digest(study / "plan.json") == lock["plan"] == data["plan"]
        and plan["code"] == fingerprint()
    ):
        raise ValueError("Use the original locked study and measured scales")
    root = fresh(out)
    model = read(rules)
    report = dict(
        exploratory=True,
        unit=data["unit"],
        study=lock,
        scales=digest(scales),
        code=digest(__file__),
        decomposition=digest(Path(__file__).with_name("remainder.py")),
        repeat=repeats(study),
        sets={},
    )
    for name, key in (("train", "fit"), ("holdout", "test")):
        path = study / name
        if not (path / "events.json").exists():
            continue
        interval = read(path / "interval.json")
        if [interval["start"], interval["end"]] != plan[key]:
            raise ValueError("Unexpected time interval")
        source = reopen(path)
        seq, pairs = layout(phrases(source["events"]), model)
        planned = control(model, seq, "AP")
        group = dict(curves=curves(source, model, data["unit"]))
        for kind, strict in (("phones", False), ("strict", True)):
            group[kind] = raw_phones(source, pairs, planned, data["unit"], strict)
        report["sets"][name] = {}
        for k, v in group.items():
            report["sets"][name][k] = {key: value for key, value in v.items() if key != "groups"}
            save(root / f"{name}-{k}.json", v)
    save(root / "summary.json", report)


if __name__ == "__main__":
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    for k in ["study", "scales", "out"]:
        p.add_argument(k, type=Path)
    inspect(**vars(p.parse_args()))
