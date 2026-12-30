"""Recheck earlier R16 scenes without rerunning an unchanged search.
Input hashes, routing and previous summaries are verified first.
No unknown speakers or noises are claimed for this regression test.
"""

from collections import Counter
from pathlib import Path

import listen17
import run13
import run16
import verify16
from listen12 import Reader12
from mimi_phones import dsp
from run_panel import validate
from scipy.signal import resample_poly
from stats5 import write_csv

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "round16" / "results"


def regression(args):
    spec = run16.checked()
    previous = verify16.check(verify16.read(PREV / "rows.csv"), spec)
    reader = Reader12(args.work)
    validate(reader, run13.fe.LOCK)
    for g in spec["sizes"]:
        totals = Counter()
        for meta, path, dest in run16.jobs(g, spec, args):
            rec = run16.read(dest, meta)
            expected = previous[g][meta["clip"]]
            if (
                expected["clip"] != meta["clip"]
                or expected["phones"] != len(rec["pred"])
                or expected["R16"] != int(rec["veto"][-1])
            ):
                raise ValueError("previous summary differs")
            old = [] if rec["veto"][-1] else rec["pred"]
            new = old
            if (
                not rec["veto"][-1]
                and rec["features"]
                and rec["features"]["level_db"] > -48.0
            ):
                w = dsp.read_wav_pcm16(path)
                x = resample_poly(w["samples"] * 32768.0, 16000, w["sr"])
                if listen17.carrier(x) is not None:
                    results, _, _ = listen17.decode(reader, path, ("R16", "R17"))

                    def output(result):
                        return [s for s, _, _ in result.segments if s != "_"]

                    if output(results["R16"]) != old:
                        raise ValueError("R16 replay mismatch")
                    totals["carrier"] += 1
                    new = output(results["R17"])
            totals["count"] += 1
            totals["R16_active"] += int(bool(old))
            totals["R17_active"] += int(bool(new))
            totals["R16_phones"] += len(old)
            totals["R17_phones"] += len(new)
            totals["changed"] += int(new != old)
        row = {
            "group": g,
            **{
                k: totals[k]
                for k in (
                    "count",
                    "carrier",
                    "R16_active",
                    "R17_active",
                    "R16_phones",
                    "R17_phones",
                    "changed",
                )
            },
        }
        print(row, flush=True)
        yield row


if __name__ == "__main__":
    args = run16.arguments(True)
    rows = list(regression(args))
    args.report.mkdir(parents=True, exist_ok=True)
    write_csv(args.report / "replay.csv", rows)
