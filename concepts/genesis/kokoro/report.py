"""Report both directions, individual losses and ties of a completed read-back."""

import hashlib
import json
import sys
from pathlib import Path

import numpy as np


def load(folder):
    def read(f):
        return json.loads(f.read_text())

    def digest(f):
        return hashlib.sha256(f.read_bytes()).hexdigest()

    marker = read(folder / "results" / "done.json")
    if digest(folder / "plan.json") != marker["plan"]:
        raise ValueError("Plan changed")
    rows = []
    for k, v in marker["files"].items():
        p = folder / "results" / k
        if Path(k).name != k or digest(p) != v:
            raise ValueError("Result changed")
        rows.append(read(p))
    return rows


def summary(rows):
    report = dict(n=len(rows), phones=sum(len(r["reference"]) for r in rows), routes={})
    for route in ("fs", "dm"):
        parts = {key: [r["cases"][key]["output"][route] for r in rows] for key in rows[0]["cases"]}
        totals = {
            key: dict(
                raw=sum(x["raw_edits"] for x in take),
                norm=sum(x["norm_edits"] for x in take),
                length=sum(r["cases"][key]["frames"] for r in rows) * 10,
                peak=max(x["peak"] for x in take),
                clip=sum(x["audit"].get("clipSamples", 0) for x in take),
                HzLimits=sum(x["hzBounded"] for x in take),
            )
            for key, take in parts.items()
        }
        compare = []
        for old, new in [
            ("base", "first"),
            ("base", "retry"),
            ("base", "ack"),
            ("base", "repair"),
            ("noRepair", "repair"),
            ("noA", "memoryOnly"),
            ("noA", "repair"),
        ]:
            same = sum(
                x["audio"] == y["audio"] for x, y in zip(parts[old], parts[new], strict=True)
            )
            delta = dict(a=old, b=new, sameWav=same)
            for key in ("raw", "norm"):
                values = np.array(
                    [
                        y[key + "_edits"] - x[key + "_edits"]
                        for x, y in zip(parts[old], parts[new], strict=True)
                    ]
                )
                delta[key] = dict(
                    delta=int(values.sum()),
                    lower=int((values < 0).sum()),
                    higher=int((values > 0).sum()),
                    equal=int((values == 0).sum()),
                    all=values.tolist(),
                )
            compare.append(delta)
        report["routes"][route] = dict(totals=totals, pairs=compare)
    return report


if __name__ == "__main__":
    print(json.dumps(summary(load(Path(sys.argv[1]))), ensure_ascii=False, indent=2))
