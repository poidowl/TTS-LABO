"""Exploratory factorial replay of the four operations in articulation A.

Use the exact test clock and already selected events. No fitting or promotion.
Each option disables a fitted table before synthesis. No waveform subtraction.
"""

import argparse
import itertools
import os
from pathlib import Path

import numpy as np
from audit import digest, fingerprint
from compose import control
from evaluate import comparison
from io_local import fresh, load_wav, put_wav, read, save
from learn import phrases
from listening import bands, layout, render, rise

KEYS = ("memory", "effects", "edges", "stops")
ALL = (1 << len(KEYS)) - 1


def subset(model, mask):
    """Retain all underlying phone targets. Return a new view, never edit the model."""
    if not isinstance(mask, int) or not 0 <= mask <= ALL:
        raise ValueError("Select a subset of articulation rules")
    a = dict(model["A"])
    if not mask & 1:
        a["memory"] = {k: dict(v, k=[0.0] * len(v["k"])) for k, v in a["memory"].items()}
    for i, key in enumerate(KEYS[1:], 1):
        if not mask & (1 << i):
            a[key] = {}
    return dict(model, A=a)


def attribution(errors):
    """Mean marginal change over the 24 orders in which rules can enter."""
    x = np.asarray(errors, dtype=float)
    if x.shape != (ALL + 1,) or not np.isfinite(x).all():
        raise ValueError("Use all 16 finite errors for a given event and observation")
    paths = []
    for order in itertools.permutations(range(len(KEYS))):
        part = np.zeros(len(KEYS))
        before = 0
        for j in order:
            after = before | (1 << j)
            part[j] = x[after] - x[before]
            before = after
        paths.append(part)
    avg = np.mean(paths, axis=0)
    if abs(avg.sum() - (x[-1] - x[0])) > 1e-8:
        raise ArithmeticError("An interaction was counted twice")
    return avg.tolist()


def score(ref, played, release):
    if ref.shape != played.shape or len(ref) == 0:
        raise ValueError("Keep event times unchanged")
    err = played - ref
    stats = dict(
        shape=float(abs(err - err.mean(1, keepdims=True)).mean()),
        spectrum=float(abs(err).mean()),
    )
    if len(ref) > 1:
        stats["change"] = float(abs(np.diff(err, axis=0)).mean())
    if release:
        a, u = rise(ref)
        b, v = rise(played)
        stats.update(rise=abs(u - v), peak=10 * abs(a - b))
    return stats


def summarize(events):
    totals = {}
    for col in ("rise", "peak", "shape", "change", "spectrum"):
        metrics = []
        for ev in events:
            if col not in ev["loss"]:
                continue
            values = ev["loss"][col]
            parts = attribution(values)
            ev["contribution"][col] = parts
            metrics.append(
                dict(group=ev["group"], y=values, phi=parts, base=values[0], all=values[-1])
            )
        if not metrics:
            continue
        raw = np.asarray([m["y"] for m in metrics])
        phi = np.asarray([m["phi"] for m in metrics])
        effects = []
        for i, key in enumerate(KEYS):
            bit = 1 << i
            rows = [
                dict(
                    m, alone=m["y"][bit], absent=m["y"][ALL ^ bit], attributed=m["phi"][i], zero=0.0
                )
                for m in metrics
            ]
            effects.append(
                dict(
                    name=key,
                    alone=comparison(rows, "base", "alone"),
                    last=comparison(rows, "absent", "all"),
                    mean=comparison(rows, "zero", "attributed"),
                )
            )
        total = comparison(metrics, "base", "all")
        if abs(sum(e["mean"]["delta"] for e in effects) - total["delta"]) > 1e-8:
            raise ArithmeticError("Attributions disagree with the rendered endpoints")
        totals[col] = dict(
            total=total, factors=effects, means=raw.mean(0).tolist(), effects=phi.mean(0).tolist()
        )
    return totals


def trials(root, model, runs, reference, report, route, seed):
    plan, groups = layout(runs, model)
    if not groups:
        raise ValueError("No reproducible phrases")
    target = {r["at"]: r for r in report["events"]}
    events = []
    for src, dest in groups:
        for r, e in zip(src, dest, strict=True):
            if r["symbol"] != e["symbol"]:
                continue
            a, b = r["lo"], r["hi"]
            if target[a]["symbol"] != r["symbol"] or e["hi"] - e["lo"] != b - a:
                raise ValueError("Event changed after audit")
            events.append(
                dict(
                    at=a,
                    stop=b,
                    lo=e["lo"],
                    hi=e["hi"],
                    symbol=e["symbol"],
                    post=e["post"],
                    prev=e["prev"],
                    group=e["group"],
                    release="rise0" in target[a],
                    loss={},
                    contribution={},
                )
            )
    if len(events) != len(target):
        raise ValueError("Lost an event during replay")
    old = control(model, plan, "")
    paths = {}
    for mask in range(ALL + 1):
        lanes = control(subset(model, mask), plan, "A")
        if not mask:
            for key in old:
                if not np.array_equal(old[key], lanes[key]):
                    raise ValueError("Empty selection must match per-phone synthesis")
        if not np.array_equal(old["pitch"], lanes["pitch"]) or not np.array_equal(
            old["rest"], lanes["rest"]
        ):
            raise ValueError("Timing or pitch instruction changed")
        pcm = render(lanes, route, seed)
        if len(pcm) != 480 * len(lanes["pitch"]):
            raise ValueError("Clock drift")
        path = root / f"{mask:02}.wav"
        put_wav(path, pcm)
        paths[path.name] = digest(path)
        p = bands(pcm)
        for ev in events:
            ref = reference[ev["at"] : ev["stop"]]
            trial = p[ev["lo"] : ev["hi"]]
            data = score(ref, trial, ev["release"])
            for tag, val in data.items():
                if mask in (0, ALL) and seed == 108:
                    original = target[ev["at"]][tag + ("1" if mask else "0")]
                    if abs(val - original) > 1e-7:
                        raise ValueError("Rendered endpoints do not match the sealed measurements")
                ev["loss"].setdefault(tag, []).append(val)
    totals = summarize(events)
    save(
        root / "scores.json",
        dict(
            route=route,
            seed=seed if route == "fs01" else None,
            files=paths,
            events=events,
            totals=totals,
        ),
    )
    print(
        root.name,
        {k: [v["total"]["base"], v["total"]["tested"], v["effects"]] for k, v in totals.items()},
        flush=True,
    )


def main():
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    for k in ("study", "wav", "out"):
        cli.add_argument(k, type=Path)
    cli.add_argument("--dm02", action="store_true")
    a = cli.parse_args()
    lock = read(a.study / "locked.json")
    plan = read(a.study / "plan.json")
    folder = a.study / "holdout"
    result = read(folder / "results.json")
    if not (
        digest(a.study / "voice.laws.json") == lock["model"] == result["model_sha256"]
        and digest(a.study / "plan.json") == lock["plan"] == result["plan_sha256"]
        and plan["code"] == fingerprint()
        and digest(a.wav) == plan["wav_sha256"]
    ):
        raise ValueError("Use the locked study, code and recording")
    m = read(a.study / "voice.laws.json")
    runs = phrases(read(folder / "events.json"))
    origin, end = plan["test"]
    signal = load_wav(a.wav, origin / 48000, end / 48000)
    ref = bands(signal)
    options = [("fs01", s) for s in (108, 137, 911)]
    if a.dm02:
        options.append(("dm02", 108))
    root = fresh(a.out)
    files = {}
    for route, seed in options:
        name = f"{route}-{seed}" if route == "fs01" else route
        dest = fresh(root / name)
        trials(dest, m, runs, ref, result["rendered"][route], route, seed)
        files[name] = digest(dest / "scores.json")
    save(
        root / "matrix.json",
        dict(
            exploratory=True,
            keys=list(KEYS),
            origin=origin,
            source=digest(a.wav),
            lock=lock,
            report=digest(folder / "results.json"),
            events=digest(folder / "events.json"),
            code=digest(__file__),
            files=files,
        ),
    )


if __name__ == "__main__":
    main()
