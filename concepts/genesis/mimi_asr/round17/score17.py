"""Seal every prediction before reading full references and measuring errors.
Segment midpoint inside a synthetic insert is a secondary diagnostic only.
"""

import json
import tempfile
from pathlib import Path

import run17 as run
import scenes17 as sc
import verify17
from listen17 import METHODS
from stats5 import write_csv
from summary import edits


def count(meta, record, span, reference):
    traces = record["segments"]
    if (
        list(traces) != list(METHODS)
        or not isinstance(record["carrier"], bool)
        or not isinstance(record["veto"], bool)
    ):
        raise ValueError("wrong methods or flags")
    old = traces["R16"]
    if record["veto"]:
        if traces["R17"] or traces["check_only"] or not record["carrier"]:
            raise ValueError("residual check failed")
    elif traces["R17"] != traces["weight_only"] or traces["check_only"] != old:
        raise ValueError("inconsistent ablation")
    if not record["carrier"] and any(v != old for v in traces.values()):
        raise ValueError("unexpected intervention")
    for method, trace in traces.items():
        previous = 0
        inside = []
        all_tokens = []
        for p, a, b in trace:
            if (
                not isinstance(p, str)
                or p in ("", "pau", "sil")
                or type(a) != int
                or type(b) != int
                or a != previous
                or b <= a
            ):
                raise ValueError("invalid timed output")
            previous = b
            if p != "_":
                token = p.lower() if p in ("I", "U") else p
                all_tokens.append(token)
                if meta["group"] == "full" or (
                    span and 2 * span[0] <= (a + b) * 160 < 2 * span[1]
                ):
                    inside.append(token)
        _, s, d, i = edits(reference, all_tokens)
        _, ms, md, mi = edits(reference, inside)
        yield {
            "group": meta["group"],
            "clip": meta["clip"],
            "method": method,
            "carrier": int(record["carrier"]),
            "veto": int(record["veto"]),
            "length": len(reference),
            "phones": len(all_tokens),
            "S": s,
            "D": d,
            "I": i,
            "outside": len(all_tokens) - len(inside),
            "mid_S": ms,
            "mid_D": md,
            "mid_I": mi,
        }


def records(args):
    bank = []
    with tempfile.TemporaryDirectory() as tmp:
        for _, meta, span, short in run.jobs(args.new, Path(tmp)):
            rec = json.loads((args.out / run.filename(meta)).read_text())
            if rec["meta"] != meta:
                raise ValueError("predictions do not match regenerated inputs")
            bank.append((meta, rec, span, short))
    if len(list(args.out.glob("*.json"))) != len(bank):
        raise ValueError("wrong number of predictions")
    full = [
        [s for a, b, s in sc.labels(wav)]
        for wav, _ in run.trial15.files(args.new, sc.JSUT)
    ]
    for meta, rec, span, short in bank:
        g = meta["group"]
        ref = full[meta["clip"]] if g == "full" else [] if g == "bed" else short
        yield from count(meta, rec, span, ref)


if __name__ == "__main__":
    args = run.arguments(True)
    rows = list(records(args))
    totals = verify17.report(rows)
    args.report.mkdir(parents=True, exist_ok=True)
    write_csv(args.report / "rows.csv", rows)
    write_csv(args.report / "totals.csv", totals)
    print("R17 passed", verify17.passed(totals))
