"""Explore constant, linear and curved pitch differences in repeated phone strings.

One median per aligned phone, no filling gaps. The jackknife removes a
phone from each occurrence together. Pairs can overlap. Their held-out
phones are not a new speech evaluation. Generate controls only after audit.
"""

import argparse
import json
import os
from pathlib import Path

import numpy as np
from audit import digest, fingerprint
from io_local import HERE, fresh, load_wav, read, save
from page import inline_source
from replay.lab import cut, packet, panel
from replay.pairs import survey


def fit(x, y, degree):
    if degree not in (0, 1, 2) or len(x) <= degree or len(set(x)) != len(x):
        raise ValueError("Need distinct pitch landmarks for a degree 0, 1 or 2 curve")
    return np.polynomial.polynomial.polyfit(x, y, degree)


def curve(x, a, b, degree):
    """Hold the clock fixed, refit both sides independently and compare the difference."""
    val = np.polynomial.polynomial.polyval
    ca, cb = fit(x, a, degree), fit(x, b, degree)
    diff = fit(x, a - b, degree)
    if not np.allclose(ca - cb, diff, rtol=1e-10, atol=1e-10):
        raise ArithmeticError("Coefficient subtraction must equal the paired fit")
    pred = []
    for i, t in enumerate(x):
        keep = np.arange(len(x)) != i
        pred.append(float(val(t, fit(x[keep], a[keep] - b[keep], degree))))
    err = np.asarray(pred) - (a - b)
    return dict(
        degree=degree,
        a=ca.tolist(),
        b=cb.tolist(),
        diff=diff.tolist(),
        fit_mae=float(abs(val(x, diff) - (a - b)).mean()),
        predictions=pred,
        errors=err.tolist(),
        mae=float(abs(err).mean()),
    )


def compare(record, filter_name):
    if filter_name not in ("one", "three", "paired"):
        raise ValueError("Unknown measurement filter")
    points = []
    for i, e in enumerate(record["details"]):
        if e["step"] is None:
            continue
        if filter_name != "one" and min(e[k]["n"] for k in ("a", "b")) < 3:
            continue
        if filter_name == "paired" and not all(
            e[k]["paired"] and e[k]["trust"] >= 0.5 for k in ("a", "b")
        ):
            continue
        points.append([i, e["a"]["st"], e["b"]["st"]])
    if len(points) != record[filter_name]["n"]:
        raise ValueError("Selection disagrees with repeated phone survey")
    if len(points) < 4:
        return None
    where, a, b = np.array(points).T
    x = (where - where[0]) * 2 / (where[-1] - where[0]) - 1
    return dict(
        ids=where.astype(int).tolist(),
        x=x.tolist(),
        a=a.tolist(),
        b=b.tolist(),
        laws=[curve(x, a, b, n) for n in range(3)],
    )


def fit_pairs(records):
    rows = []
    for i, rec in enumerate(records["pairs"]):
        row = dict(pair=i, labels=rec["labels"], a=rec["a"], b=rec["b"])
        for key in ("one", "three", "paired"):
            row[key] = compare(rec, key)
        rows.append(row)
    summary = {}
    for key in ("one", "three", "paired"):
        maes = [[c["mae"] for c in row[key]["laws"]] for row in rows if row[key]]
        if maes:
            summary[key] = dict(pairs=len(maes), mae=np.mean(maes, axis=0).tolist())
    return rows, summary


def make(study, wav, out, reading):
    plan = read(study / "plan.json")
    lock = read(study / "locked.json")
    if not (
        digest(study / "voice.laws.json") == lock["model"]
        and digest(study / "plan.json") == lock["plan"]
        and plan["code"] == fingerprint()
        and digest(wav) == plan["wav_sha256"]
        and read(study / "holdout/results.json")["model_sha256"] == lock["model"]
    ):
        raise ValueError("Expected a verified study and its recording")
    records = survey(study)
    rows, summary = fit_pairs(records)
    if "paired" not in summary:
        raise ValueError("Need four matched and reliable pitched phones in at least one pair")
    source = load_wav(wav)
    audio = {}
    for row in rows:
        rec = records["pairs"][row["pair"]]
        t = []
        for k in ("a", "b"):
            origin = records["origins_48k"][row[k].split("/")[0]]
            start = origin + rec["details"][0][k]["lo"] * 480
            end = origin + rec["details"][-1][k]["hi"] * 480
            t.append([start / 48000, end / 48000])
            if row["paired"]:
                audio.setdefault(row[k], packet(cut(source, start, end)))
        row["seconds"] = t
    data = dict(
        rows=rows,
        summary=summary,
        exploratory=True,
        lock=lock,
        code=digest(__file__),
        procedure="least squares in semitones; leave one matched phone out",
        unit="x in [-1,1] on ordered phone indices, Hz = 220 * 2^(st/12)",
    )
    doc = json.dumps(
        dict(**data, audio=audio, reading=reading, model=read(study / "voice.laws.json")),
        ensure_ascii=False,
        allow_nan=False,
        separators=(",", ":"),
    )
    lib = inline_source().removesuffix((HERE / "desk-ui.js").read_text(encoding="utf8"))
    js = Path(__file__).with_name("gesture.mjs").read_text(encoding="utf8")
    lib += (
        "\nconst transplant=(()=>{\n"
        + js.replace("export function ", "function ")
        + "\nreturn transplant;})();\n"
    )
    root = fresh(out)
    save(root / "curves.json", data)
    (root / "gesture.html").write_text(panel("gesture", "言い方を移す", doc, lib), encoding="utf8")
    return summary


if __name__ == "__main__":
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    for arg in ("study", "wav", "out"):
        cli.add_argument(arg, type=Path)
    cli.add_argument("--reading", required=True)
    print(make(**vars(cli.parse_args())))
