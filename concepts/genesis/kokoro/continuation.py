"""Past-only forecasts of broad phrase movement, conditional on measured pauses.

Use opened recordings. The four coordinates are deviations from one pooled
shape. A recording gives no label for intention or listener response.
"""

import argparse
import hashlib
import math
import os
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "algebra"))
from io_local import fresh, read, save

KEYS = ("height", "level", "slope", "bow")
METHODS = ("pooled", "median", "last", "decay", "fitted")


def digest(f):
    return hashlib.sha256(Path(f).read_bytes()).hexdigest()


def rows(events, curves):
    """A missing measurement is a break, not a very long pause."""
    spans = []
    for e in events:
        g, a, b = e["group"], e["lo"], e["hi"]
        if not all(type(x) is int for x in (g, a, b)) or a < 0 or a >= b:
            raise ValueError("Expected positive spans on the frame clock")
        if spans and a < spans[-1][1]:
            raise ValueError("Overlapping events")
        if g == len(spans):
            spans.append([a, b])
        elif spans and g == len(spans) - 1:
            spans[-1][1] = b
        else:
            raise ValueError("Event groups must be contiguous and start at zero")
    if len(spans) != curves["phrases"]:
        raise ValueError("Wrong phrase count")
    out = []
    for r in curves["groups"]:
        i = r["group"]
        if type(i) is not int or (out and i <= out[-1]["group"]) or not 0 <= i < len(spans):
            raise ValueError("Invalid order of measured phrases")
        adjacent = bool(out) and i == out[-1]["group"] + 1
        gap = (spans[i][0] - spans[i - 1][1]) * 10 if adjacent else None
        y = {k: r["difference"][k] for k in KEYS}
        if not all(math.isfinite(v) for v in y.values()):
            raise ValueError("Expected four finite measurements")
        out.append(dict(group=i, gap=gap, y=y))
    return out


def coefficient(pairs):
    """Minimise sum |y - a x| on [-1,1]. Lowest weighted median, or 0 when flat."""
    points = sorted((max(-1, min(1, y / x)), abs(x)) for x, y in pairs if x)
    if not points:
        return 0.0
    half = sum(w for _, w in points) / 2
    total = 0.0
    for ratio, w in points:
        total += w
        if total >= half:
            return ratio
    raise ArithmeticError("Invalid weighted median")


def fit(train, half):
    if not (math.isfinite(half) and half > 0) or not train or not any(r["gap"] is not None for r in train):
        raise ValueError("Need a positive half-life and consecutive training phrases")
    centre = {k: statistics.median(r["y"][k] for r in train) for k in KEYS}
    rates = {}
    for k, c in centre.items():
        rates[k] = coefficient(
            [
                ((p["y"][k] - c) * 2 ** (-q["gap"] / half), q["y"][k] - c)
                for p, q in zip(train, train[1:])
                if q["gap"] is not None
            ]
        )
    return dict(centre=centre, rates=rates, halfMs=half)


def predict(model, prior, gap):
    """No access to the current target, its duration or anything after it."""
    d = 2 ** (-gap / model["halfMs"])
    c = model["centre"]
    return {
        "pooled": dict.fromkeys(KEYS, 0.0),
        "median": c,
        "last": prior["last"],
        "decay": {k: c[k] + d * (prior["decay"][k] - c[k]) for k in KEYS},
        "fitted": {k: c[k] + d * model["rates"][k] * (prior["fitted"][k] - c[k]) for k in KEYS},
    }


def forecast(data, model, reseed):
    log = []
    prior = None
    for q in data:
        if q["gap"] is None:
            prior = dict.fromkeys(METHODS, q["y"])
            origin = q["group"]
            continue
        pred = predict(model, prior, q["gap"])
        error = {name: {k: abs(v[k] - q["y"][k]) for k in KEYS} for name, v in pred.items()}
        log.append(dict(**q, origin=origin, prediction=pred, error=error))
        if reseed:
            prior = dict.fromkeys(METHODS, q["y"])
            origin = q["group"]
        else:
            prior = pred
    return log


def summary(log):
    if not log:
        return {"n": 0}
    results = {}
    for k in KEYS:
        mae = {name: statistics.mean(r["error"][name][k] for r in log) for name in METHODS}
        # Positive differences cost more. Never pool unlike coordinates.
        delta = [r["error"]["fitted"][k] - r["error"]["median"][k] for r in log]
        results[k] = dict(
            mae=mae,
            delta=statistics.mean(delta),
            improved=sum(x < -1e-10 for x in delta),
            worse=sum(x > 1e-10 for x in delta),
            tied=sum(abs(x) <= 1e-10 for x in delta),
        )
    return dict(n=len(log), axes=results)


def inspect(study, measured, out):
    meta = read(measured / "summary.json")
    if meta["study"] != read(study / "locked.json") or meta["study"]["model"] != digest(
        study / "voice.laws.json"
    ):
        raise ValueError("Mismatched study")
    evidence = {"summary": digest(measured / "summary.json"), "code": digest(__file__)}

    def interval(part):
        events = study / part / "events.json"
        curves = measured / (part + "-curves.json")
        evidence[part] = dict(events=digest(events), curves=digest(curves))
        data = read(curves)
        if {k: v for k, v in data.items() if k != "groups"} != meta["sets"][part]["curves"]:
            raise ValueError("Mismatched measured interval")
        return rows(read(events), data)

    train = interval("train")
    model = fit(train, meta["unit"]["longMs"])
    test = interval("holdout")
    result = dict(
        exploratory=True,
        inputs=evidence,
        model=model,
        train=train,
        trainPairs=sum(r["gap"] is not None for r in train),
        test=test,
    )
    for name, renew in [("observed", True), ("recursive", False)]:
        log = forecast(test, model, renew)
        result[name] = dict(log=log, summary=summary(log))
    save(fresh(out) / "continuation.json", result)


if __name__ == "__main__":
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    for key in ["study", "measured", "out"]:
        p.add_argument(key, type=Path)
    inspect(**vars(p.parse_args()))
