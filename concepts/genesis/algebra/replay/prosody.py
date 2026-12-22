"""Describe the error of a fixed P on a previously opened recording.

The extra conditions use statistics of each reference run; never use them
as an evaluation of predictions from text. Render the same complete clock
for each condition, retaining the gain envelope of AP throughout.
"""

import argparse
import json
import os
from pathlib import Path

import numpy as np
from algebra import LEVEL, UNVOICED
from audit import digest, fingerprint
from compose import control
from io_local import fresh, load_wav, read, save
from learn import phrases
from listening import layout, render
from measure import reopen
from replay.lab import cut, packet, panel

BORROWED = ("centre", "width", "flat")
METRICS = ("pitch_st", "gain_db")


def estimates(x, params):
    """Transport a contour without moving its peaks or editing their order."""
    u, v = params["means"]
    sx, sy = params["sd"]
    centred = x - u
    return dict(
        centre=centred + v,
        width=centred * (sy / sx if sx > 1e-10 else 1) + v,
        flat=np.full_like(x, v, dtype=float),
    )


def decompose(phones):
    """Rows of each phone are [proposed, observed, reference prediction]."""
    if not phones:
        return None
    x, y, x0 = np.concatenate(phones).T
    w = np.concatenate([np.full(len(rows), 1.0 / len(rows)) for rows in phones])

    def mean(a):
        return float(np.average(a, weights=w))

    u, v = mean(x), mean(y)
    a, b = x - u, y - v
    sx, sy = np.sqrt([mean(a * a), mean(b * b)]).tolist()
    cov = mean(a * b)
    parts = dict(centre=(u - v) ** 2, width=(sx - sy) ** 2, shape=max(0.0, 2 * (sx * sy - cov)))
    mse = mean((x - y) ** 2)
    if not np.isclose(sum(parts.values()), mse, rtol=1e-10, atol=1e-10):
        raise ArithmeticError("The squared errors must add up")
    result = dict(
        phones=len(phones),
        frames=len(x),
        means=[u, v],
        sd=[sx, sy],
        correlation=cov / (sx * sy) if sx * sy > 1e-10 else None,
        mse=mse,
        parts=parts,
    )
    trials = dict(base=x0, tested=x, **estimates(x, result))
    result["mae"] = {k: mean(abs(z - y)) for k, z in trials.items()}
    return result


def pool(runs, minimum=1):
    valid = [p for p in runs if p and p["phones"] >= minimum]
    if not valid:
        return None
    total = sum(p["phones"] for p in valid)

    def combine(key):
        return {k: sum(p[key][k] * p["phones"] for p in valid) / total for k in valid[0][key]}

    parts = combine("parts")
    return dict(
        runs=len(valid),
        phones=total,
        frames=sum(p["frames"] for p in valid),
        parts=parts,
        mse=sum(parts.values()),
        mae=combine("mae"),
    )


def analysis(group, source, base, proposed):
    orig, chosen = group
    a, b = orig[0]["lo"], orig[-1]["hi"]
    i, j = chosen[0]["lo"], chosen[-1]["hi"]
    if b - a != j - i:
        raise ValueError("Run lost its clock")
    x = 12 * np.log2(proposed["pitch"][i:j] / 220)
    x0 = 12 * np.log2(base["pitch"][i:j] / 220)
    y = source["pitch"][a:b]
    gain = base["rows"][i:j, LEVEL]
    level = np.column_stack(
        [proposed["rows"][i:j, LEVEL] - gain, source["db"][a:b] - gain, gain * 0]
    )
    out = dict(group=orig[0]["group"], at=a, stop=b, start=i, end=j, labels=[])
    samples = {k: {v: [] for v in METRICS} for k in ("proposed", "sensitivity", "three")}
    included = np.zeros(len(x), bool)
    for e, q in zip(orig, chosen, strict=True):
        lo, hi = e["lo"] - a, e["hi"] - a
        if (lo, hi) != (q["lo"] - i, q["hi"] - i):
            raise ValueError("Phone clock drift")
        same = e["symbol"] == q["symbol"]
        reliable = e["mate"] is not None and e["trust"] >= 0.5
        out["labels"].append([lo, hi, e["symbol"], same, reliable])
        if not same:
            continue
        z = slice(lo, hi)
        accepted = np.isfinite(y[z]) & (q["symbol"] not in UNVOICED)
        included[z] = accepted
        for key, data in samples.items():
            if key != "proposed" and not reliable:
                continue
            data["gain_db"].append(level[z])
            if accepted.sum() >= (3 if key == "three" else 1):
                data["pitch_st"].append(np.column_stack([x[z], y[z], x0[z]])[accepted])
    for key, data in samples.items():
        out[key] = {k: decompose(v) for k, v in data.items()}
    params = out["proposed"]["pitch_st"]
    variations = estimates(x, params) if params else {}
    out["pitch"] = dict(
        reference=[float(v) if ok else None for v, ok in zip(y, included, strict=True)],
        tested=x.tolist(),
        **{k: t.tolist() for k, t in variations.items()},
    )
    out["gain"] = dict(reference=level[:, 1].tolist(), tested=level[:, 0].tolist())
    return out


def check(rows, report):
    summary = {}
    for k in ("proposed", "sensitivity", "three"):
        for min_phones in (1, 3):
            label = k if min_phones == 1 else k + "_long"
            summary[label] = {v: pool([r[k][v] for r in rows], min_phones) for v in METRICS}
        if k == "three":
            continue
        for v in METRICS:
            m, saved = summary[k][v], report[k][v]
            if saved is None and m is None:
                continue
            if (
                not m
                or not saved
                or m["phones"] != saved["n"]
                or m["runs"] != saved["runs"]
                or any(abs(m["mae"][name] - saved[name]) > 1e-8 for name in ("base", "tested"))
            ):
                raise ValueError(f"Replay disagrees with the original observations for {k} {v}")
    return summary


def voices(rows, proposed, sig):
    clips = {e["group"]: dict(stream=cut(sig, 480 * e["at"], 480 * e["stop"])) for e in rows}
    for variant in ("tested", *BORROWED):
        hz = proposed["pitch"].copy()
        if variant != "tested":
            for e in rows:
                if variant in e["pitch"]:
                    hz[e["start"] : e["end"]] = 220 * np.exp2(np.array(e["pitch"][variant]) / 12)
        raw = render(dict(proposed, pitch=hz), "fs01", 108)
        if len(raw) != len(hz) * 480:
            raise ValueError("Unexpected duration")
        for e in rows:
            if variant in e["pitch"]:
                clips[e["group"]][variant] = cut(raw, 480 * e["start"], 480 * e["end"])
    gain = min(
        1.0,
        0.98
        / max(1e-9, max(float(abs(z).max()) for item in clips.values() for z in item.values())),
    )
    return dict(
        gain=gain,
        clips={k: {v: packet(z * gain) for v, z in item.items()} for k, item in clips.items()},
    )


def inspect(study, wav, out):
    report = read(study / "holdout/results.json")
    plan, lock = read(study / "plan.json"), read(study / "locked.json")
    if not (
        lock["model"] == digest(study / "voice.laws.json") == report["model_sha256"]
        and lock["plan"] == digest(study / "plan.json") == report["plan_sha256"]
        and plan["code"] == fingerprint()
        and digest(wav) == plan["wav_sha256"]
    ):
        raise ValueError("Use the locked study, code and recording")
    model, source = read(study / "voice.laws.json"), reopen(study / "holdout")
    seq, pairs = layout(phrases(source["events"]), model)
    if not pairs:
        raise ValueError("Missing test phrases")
    base, proposed = control(model, seq, "A"), control(model, seq, "AP")
    rows = [analysis(p, source, base, proposed) for p in pairs]
    totals = check(rows, report)
    origin, end = plan["test"]
    results = dict(
        exploratory=True,
        origin=origin,
        lock=lock,
        code=digest(__file__),
        report=digest(study / "holdout/results.json"),
        rows=rows,
        totals=totals,
    )
    sound = voices(rows, proposed, load_wav(wav, origin / 48000, end / 48000))
    payload = json.dumps(dict(**results, **sound), separators=(",", ":"), allow_nan=False)
    doc = panel("prosody", "節の高さと抑揚", payload)
    root = fresh(out)
    save(root / "prosody.json", results)
    (root / "prosody.html").write_text(doc, encoding="utf8")
    return totals["proposed"]


if __name__ == "__main__":
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    for k in ("study", "wav", "out"):
        cli.add_argument(k, type=Path)
    print(inspect(**vars(cli.parse_args())))
