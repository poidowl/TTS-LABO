"""Post-hoc check of short real /a/ inserts against each identical, voice-free bed.

Take the first eligible /a/ in each source. This is not a new speaker or a
selection trial. No label or target time enters either recognizer.
"""

import argparse
import json
import os
import tempfile
from collections import Counter
from pathlib import Path

import listen17
import run13
import scenes17 as sc
import trial15
from corrupt import save
from listen12 import Reader12
from run_panel import validate
from scipy.io import wavfile
from scipy.signal import resample_poly
from stats5 import write_csv


def observation(segments, span):
    tokens = [(p, a, b) for p, a, b in segments if p != "_"]
    lo, hi = span
    middle = any(p == "a" and 320 * a <= lo + hi < 320 * b for p, a, b in tokens)
    inside = [p for p, a, b in tokens if 2 * lo <= (a + b) * 160 < 2 * hi]
    return {
        "active": int(bool(tokens)),
        "phones": len(tokens),
        "a": sum(p == "a" for p, _, _ in tokens),
        "at_target": int(middle),
        "exact": int(len(tokens) == 1 and middle),
        "inside": len(inside),
        "outside": len(tokens) - len(inside),
        "any_inside": int(bool(inside)),
    }


def collect(work, folder):
    frozen = json.loads((Path(__file__).resolve().parent / "freeze.json").read_text())
    if trial15.fingerprints(folder, sc.JSUT) != frozen["fresh"]:
        raise ValueError("wrong audio or labels")
    reader = Reader12(work)
    validate(reader, run13.fe.LOCK)
    methods = ("R16", "R17")
    groups = ("quiet", "bed", "mixed10", "mixed0")
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "trial.wav"
        for i, (path, _) in enumerate(trial15.files(folder, sc.JSUT)):
            r = next(
                ((a, b) for a, b, s in sc.labels(path) if s == "a" and b - a >= 4800),
                None,
            )
            if r is None:
                continue
            sr, x = wavfile.read(path)
            v = resample_poly(x[r[0] : r[1]].astype(float), sc.SR, sr)
            variants, span = sc.scene(v, i + 1000)
            pair = {}
            for g in groups:
                save(p, sc.SR, variants[g])
                results, _, _ = listen17.decode(reader, p, methods)
                pair[g] = {m: observation(results[m].segments, span) for m in methods}
            for g in groups:
                for m in methods:
                    stats = pair[g][m]
                    baseline = pair[g]["R16"]
                    bg = pair["bed"][m]
                    yield {
                        "group": g,
                        "method": m,
                        "trials": 1,
                        **stats,
                        "lost_target": int(stats["at_target"] < baseline["at_target"]),
                        "gained_target": int(
                            stats["at_target"] > baseline["at_target"]
                        ),
                        "target_and_quiet_bed": int(
                            g == "mixed10" and stats["at_target"] and not bg["active"]
                        ),
                    }


def totals(rows):
    counts = {}
    for r in rows:
        key = (r["group"], r["method"])
        counts.setdefault(key, Counter()).update(
            {k: v for k, v in r.items() if k not in ("group", "method")}
        )
    return [{"group": g, "method": m, **dict(c)} for (g, m), c in counts.items()]


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("work", "new", "out"):
        ap.add_argument(k, type=Path)
    args = ap.parse_args()
    write_csv(args.out, totals(collect(args.work, args.new)))
