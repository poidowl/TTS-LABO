"""Diagnostic changes to the last search only. No oracle locations at decode."""

import argparse
import json
import os
from pathlib import Path

import omissions18 as om
import trial18 as t

# isort: split
import alternatives as alt
import numpy as np
from overlap import outcomes

MODES = ("base", "wide", "open", "free", "duration")


def decode(reader, path):
    f0, x = alt.bg.read_input(path)
    h, guard, mode, a = alt.bed13.route(f0, x)
    t.require(h is not None, "earlier rejection " + guard)
    f, mode = alt.bed13.revise(h, mode, a, len(x), "R13")
    seg, args, _, margins, path = alt.record(reader, f, mode)
    search, parts, d, edge, charge = args
    v = sum(parts)
    out = {"base": t.fold([s for s, _, _ in seg])}
    for name in MODES:
        dur = d
        if name == "duration":
            dur = d.copy()
            mask = np.isfinite(dur)
            mask[:, search.pause] = False
            dur[mask] = 0.0
        trace, _ = search.decode(
            v,
            dur,
            edge,
            margins,
            path,
            0.0 if name == "free" else charge,
            beam=alt.ll.BEAM * (4 if name == "wide" else 1),
            cutoff=0.0 if name == "open" else alt.ll.CUTOFF,
        )
        hyp = t.fold([s for s, _, _ in trace])
        if name == "base":
            t.require(hyp == out["base"], "base reconstruction")
        out[name] = hyp
    return out


def replay(p):
    reader = t.hear.reader(p.r3, p.work, "R17")
    with (p.out / "search.jsonl").open("x", encoding="utf8") as dst:
        for i in t.trial15.PRIMARY:
            path = p.j2 / f"BASIC5000_{i:04d}.wav"
            print(json.dumps([t.sha(path), decode(reader, path)]), file=dst, flush=True)


def score(p):
    rows = []
    with (p.out / "search.jsonl").open(encoding="utf8") as inp:
        for number, (item, line) in zip(
            t.trial15.PRIMARY, zip(om.jsut(p), inp, strict=True), strict=True
        ):
            i, ref, base, rival, ms = item
            sha, decoded = json.loads(line)
            path = p.j2 / f"BASIC5000_{number:04d}.wav"
            t.require(
                t.sha(path) == sha
                and base == decoded["base"]
                and tuple(decoded) == MODES,
                "bad replay",
            )
            _, orig, deleted = outcomes(ref, base)
            _, other, _ = outcomes(ref, rival)
            target = np.equal(deleted, "<del>") & (other == 0)
            keep = orig == 0
            for mode, seq in decoded.items():
                _, state, actions = outcomes(ref, seq)
                hit = state == 0
                forced = np.equal(actions, "<del>")
                row = t.count("jsut", i, mode, ref, seq)
                row.update(
                    wanted=int(target.sum()),
                    rescued=int((target & hit).sum()),
                    still=int((target & forced).sum()),
                    lost=int((keep & (state == 1)).sum()),
                    changed=int(seq != base),
                )
                for k, mask in (
                    ("lt40", np.array(ms) < 40),
                    ("special", np.isin(ref, ["N", "cl"])),
                ):
                    row[k + "_wanted"] = int((target & mask).sum())
                    row[k + "_rescued"] = int((target & mask & hit).sum())
                rows.append(row)
    t.write_csv(p.out / "search.csv", rows)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path)
    parser.add_argument("--score-only", action="store_true")
    args = parser.parse_args()
    p = argparse.Namespace(
        **{k: Path(v).resolve() for k, v in t.load(args.config).items()}
    )
    t.require(not p.out.is_relative_to(t.ROOT.parents[2]), "private output")
    if not args.score_only:
        replay(p)
    score(p)
