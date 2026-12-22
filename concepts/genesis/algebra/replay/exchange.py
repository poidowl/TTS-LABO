"""Exploratory exchange between two *observed* repeats; never an inference benchmark.

Run in the algebra directory with python3 -m replay.exchange. Keep the learned
A targets, U clock and FS01 decoder fixed. Select P from either observation.
This intentionally lives outside the sealed fit and verification entrypoints.
"""

import argparse
import hashlib
import os
from pathlib import Path

import numpy as np
from algebra import LEVEL, UNVOICED
from audit import digest, fingerprint
from compose import control, plan
from io_local import fresh, put_wav, read, save
from learn import phrases
from listening import layout
from measure import reopen
from synth import fs01, play


def select(root, request, count):
    part, group, start = request.split("/")
    if part not in ("train", "holdout") or min(int(group), int(start)) < 0 or count < 1:
        raise ValueError("Specify train or holdout, zero-based group and offset, positive count")
    folder = root / part
    d = reopen(folder)
    meta = read(folder / "interval.json")
    seq = phrases(d["events"])[int(group)][int(start) :][:count]
    if len(seq) != count:
        raise ValueError("Requested phones exceed group")
    return (
        d,
        seq,
        dict(
            selection=request,
            origin_samples=meta["start"],
            rate=meta["sr"],
            source_pcm_sha256=meta["pcm16_sha256"],
            events_sha256=digest(folder / "events.json"),
            observations_sha256=digest(folder / "frames.study.npz"),
        ),
    )


def projection(source, model, events):
    """Individual observations and level residuals on their own native clock."""
    d, seq, provenance = source
    clock, groups = layout([seq], model)
    baseline = control(model, clock, "A")["rows"][:, LEVEL]
    rows = []
    for a, old, new in zip(seq, groups[0][1], events, strict=True):
        lo, hi = a["lo"], a["hi"]
        p = d["pitch"][lo:hi]
        db = d["db"][lo:hi]
        delta = db - baseline[old["lo"] : old["hi"]]
        ok = np.isfinite(p)
        if a["symbol"] != new["symbol"] or not len(p) or not np.isfinite(delta).all():
            raise ValueError("Use exact, nonempty repeats")
        x = new["lo"] + (np.arange(len(p)) + 0.5) * (new["hi"] - new["lo"]) / len(p)
        rows.append(
            dict(
                symbol=a["symbol"],
                lo=lo,
                hi=hi,
                st=[float(q) if np.isfinite(q) else None for q in p],
                db=db.tolist(),
                residual_db=delta.tolist(),
                selected=x[ok].tolist(),
                values=p[ok].tolist(),
                level=float(np.median(delta[ok])) if ok.any() else None,
            )
        )
    return dict(source=provenance, phones=rows)


def transfer(take, events, common, total):
    """Map matched observations into the *same* 10 ms output clock.

    Linear interpolation in semitones across accepted positions, and in dB
    across phone centres. Hold the first and last samples outside support.
    """
    pos, st, centre, gain = [], [], [], []
    for e, row, used in zip(events, take["phones"], common, strict=True):
        if not used:
            continue
        pos.extend(row["selected"])
        st.extend(row["values"])
        centre.append((e["hi"] + e["lo"]) / 2)
        gain.append(row["level"])
    if not pos:
        raise ValueError("No corresponding evidence for an exchange")
    t = np.arange(total) + 0.5
    take.update(
        st=np.interp(t, pos, st).tolist(),
        db=np.interp(t, centre, gain).tolist(),
        positions=pos,
        levels_at=centre,
        pivot=float(np.median(st)),
    )


def exchange(first, second, model):
    tokens = [dict(symbol=e["symbol"]) for e in first[1]]
    if not tokens or not all(e["symbol"] in model["A"]["targets"] for e in tokens):
        raise ValueError("The comparison cannot use proxy phones")
    if [e["symbol"] for e in tokens] != [e["symbol"] for e in second[1]]:
        raise ValueError("Both observations must contain the same estimated symbols in order")
    events = plan([(tokens, "")], model, "UA")
    base = control(model, events, "UA")
    body = events[1:-1]
    a, b = [projection(obs, model, body) for obs in (first, second)]
    common = [
        e["symbol"] not in UNVOICED and bool(u["selected"]) and bool(v["selected"])
        for e, u, v in zip(body, a["phones"], b["phones"], strict=True)
    ]
    for take in (a, b):
        transfer(take, body, common, len(base["rest"]))
    return base, dict(
        a=a,
        b=b,
        common=common,
        events=body,
        hop_ms=10,
        centre=model["P"]["base"][0],
        model_kind="exploratory paired observations",
    )


def variants(base, score):
    """Yield the same controls with explicit changes to just two fields."""
    rest = base["rest"]
    for k in ("a", "b"):
        alt = score[k]
        for mode in ("flat", "centred", "pitch", "gain", "a", "b"):
            hz = base["pitch"].copy()
            rows = base["rows"].copy()
            st = np.array(alt["st"])
            if mode == "flat":
                st.fill(alt["pivot"])
            if mode == "centred":
                st += score["centre"] - alt["pivot"]
            if mode != "gain":
                hz[~rest] = 220 * np.exp2(st[~rest] / 12)
            if mode in ("a", "b", "gain"):
                gain = score[k if mode == "gain" else mode]["db"]
                rows[~rest, LEVEL] += np.asarray(gain)[~rest]
            yield k + "-" + mode, dict(rows=rows, pitch=hz, rest=rest)


def write(root, out, first, second, count, seed=108):
    lock = read(root / "locked.json")
    if (
        lock["plan"] != digest(root / "plan.json")
        or lock["model"] != digest(root / "voice.laws.json")
        or fingerprint() != read(root / "plan.json")["code"]
    ):
        raise ValueError("Mismatched fit or code")
    model = read(root / "voice.laws.json")
    base, score = exchange(select(root, first, count), select(root, second, count), model)
    out = fresh(out)
    score.update(lock=lock, seed=seed, takes={}, implementation=digest(__file__))
    audio = {}
    for key, ctrl in variants(base, score):
        code = fs01(ctrl)
        (out / (key + ".koe")).write_bytes(code)
        audio[key] = play(code, seed=seed)
        score["takes"][key] = dict(
            sha256=hashlib.sha256(code).hexdigest(),
            pitch_hz=ctrl["pitch"].tolist(),
            db=ctrl["rows"][:, LEVEL].tolist(),
        )
    peak = max(np.max(abs(x)) for x in audio.values())
    score["master"] = float(min(1, 0.95 / max(1e-10, peak)))
    for key, x in audio.items():
        put_wav(out / (key + ".wav"), x * score["master"])
    save(out / "exchange.json", score)
    return score


def main():
    os.umask(0o077)
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("study", type=Path)
    cli.add_argument("out", type=Path)
    cli.add_argument("first", help="split/group/offset")
    cli.add_argument("second", help="split/group/offset")
    cli.add_argument("count", type=int)
    args = cli.parse_args()
    score = write(args.study, args.out, args.first, args.second, args.count)
    print("Shared pitch support", sum(score["common"]), "of", len(score["common"]), "symbols")


if __name__ == "__main__":
    main()
