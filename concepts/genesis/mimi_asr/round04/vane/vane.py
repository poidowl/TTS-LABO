"""VANE/1. Offline measurement of a time-varying participation ratio.
No audio samples, utterance IDs, or exemplars are saved in the law table.
"""

from collections import defaultdict
import json
from pathlib import Path
import numpy as np

GRID = np.arange(-4, 5, 2)
FORMAT = dict(
    schema="vane.1",
    feature="MIMI-R4-mel32-sqrt-share",
    hop_ms=10,
    radius_frames=4,
    offsets_ms=(GRID * 10).tolist(),
    anchor="halfway between adjacent frame centres",
    power_floor_rel=0.001,
    min_prior_count=20,
)


def measure(mel):
    """Return D and coverage flags for each frame (9 centres, 80 ms span)."""
    x = np.asarray(mel, dtype=float)
    if (
        x.ndim != 2
        or x.shape[1] != 32
        or len(x) == 0
        or not np.isfinite(x).all()
        or (x < 0).any()
    ):
        raise ValueError("expected finite [time,32] nonnegative mel power")
    p = x.sum(1)
    r = np.sqrt(x / p.clip(min=1e-20)[:, None])
    z = np.lib.stride_tricks.sliding_window_view(
        np.pad(r, ((4, 4), (0, 0)), mode="edge"), 9, axis=0
    )
    z = z - z.mean(axis=2, keepdims=True)
    gram = z.transpose(0, 2, 1) @ z
    trace = np.trace(gram, axis1=1, axis2=2)
    d = trace**2 / np.sum(gram**2, axis=(1, 2)).clip(min=1e-24)
    med = np.median(
        np.lib.stride_tricks.sliding_window_view(np.pad(p, 4, mode="edge"), 9), 1
    )
    ok = (trace > 1e-10) & (med >= FORMAT["power_floor_rel"] * p.max()) & (med > 1e-20)
    ok[:4] = False
    ok[-4:] = False
    return d, ok


def trajectory(mel):
    """Row t is the boundary immediately before frame t. Missing rows have no vote."""
    d, ok = measure(mel)
    idx = np.arange(len(d) + 1)[:, None] + GRID
    valid = (idx >= 1) & (idx < len(d))
    idx = idx.clip(0, len(d) - 1)
    valid &= ok[idx] & ok[idx - 1]
    vals = (d[idx] + d[idx - 1]) * 0.5
    return np.where(valid, vals, np.nan)


def stats(x):
    return dict(n=len(x), meanD=x.mean(0).tolist(), sdD=x.std(0).tolist())


def fit(examples):
    """examples yields (mel, [(phone,start,end),...]); half-open 10 ms bins."""
    pairs = defaultdict(list)
    relative = defaultdict(list)
    baselines = []
    used = missed = files = 0
    for mel, row in examples:
        files += 1
        v = trajectory(mel)
        good = np.isfinite(v[:, 2])
        if not good.any():
            missed += sum(
                a != "_" and b != "_" and t == s and 0 <= lo < t < hi <= len(mel)
                for (a, lo, t), (b, s, hi) in zip(row, row[1:])
            )
            continue
        baseline = float(v[good, 2].mean())
        baselines.append(baseline)
        for (a, lo, t), (b, s, hi) in zip(row, row[1:]):
            if a == "_" or b == "_" or t != s or not 0 <= lo < t < hi <= len(mel):
                continue
            if not np.isfinite(v[t]).all():
                missed += 1
                continue
            pairs[a + "|" + b].append(v[t])
            relative[a + "|" + b].append(v[t] - baseline)
            used += 1
    if not used:
        raise ValueError("no covered transitions")
    return dict(
        **FORMAT,
        utterances=files,
        missing=missed,
        utteranceD=dict(
            n=len(baselines),
            mean=float(np.mean(baselines)),
            sd=float(np.std(baselines)),
            weight="equal per utterance",
        ),
        pooled=stats(np.vstack(list(pairs.values()))),
        pairs={
            key: dict(
                **stats(np.array(pairs[key])), relative=stats(np.array(relative[key]))
            )
            for key in sorted(pairs)
        },
    )


def read_table(path):
    t = json.loads(Path(path).read_text())
    if any(t.get(k) != v for k, v in FORMAT.items()):
        raise ValueError("wrong VANE schema or grid")
    for row in [t["pooled"], *t["pairs"].values()]:
        u = np.asarray([row["meanD"], row["sdD"]])
        if (
            u.shape != (2, 5)
            or not np.isfinite(u).all()
            or (u < 0).any()
            or row["n"] < 1
        ):
            raise ValueError("bad VANE row")
    return t


def coefficients(table, labels):
    """Diagonal Gaussian negative log likelihood relative to all joins.
    Shrink small samples by adding 20 observations of the pooled distribution.
    The offset scores are averaged, not treated as five independent votes.
    """
    base = table["pooled"]
    mean = np.asarray(base["meanD"])
    var = np.maximum(np.square(base["sdD"]), 1e-8)
    coeff = np.zeros((11, len(labels), len(labels)))
    for key, row in table["pairs"].items():
        a, b = key.split("|")
        if a not in labels or b not in labels or "_" in (a, b):
            continue
        w = row["n"] / (row["n"] + table["min_prior_count"])
        u = np.asarray(row["meanD"])
        mu = w * u + (1 - w) * mean
        v = w * np.square(row["sdD"]) + (1 - w) * var + w * (1 - w) * (u - mean) ** 2
        v = np.maximum(v, 1e-8)
        coeff[:, labels.index(a), labels.index(b)] = (
            np.r_[
                0.5 * (1 / v - 1 / var),
                mean / var - mu / v,
                0.5 * sum(mu**2 / v - mean**2 / var + np.log(v / var)),
            ]
            / 5
        )
    return coeff


def evidence(v, coeff):
    ok = np.isfinite(v).all(1)
    x = np.where(ok[:, None], v, 0.0)
    b = np.c_[x * x, x, ok.astype(float)]
    m = coeff.shape[1]
    return (b @ coeff.reshape(11, -1)).reshape(len(v), m, m).clip(-2.0, 2.0)


if __name__ == "__main__":
    import sys
    from fit import samples

    files, seg = samples()
    files.extend(Path("more", str(i) + ".npz") for i in range(2400))
    seg.extend(json.loads(Path("extra.json").read_text()))

    def examples():
        for p, row in zip(files, seg, strict=True):
            with np.load(p) as f:
                yield f["mel"], row

    res = fit(examples())
    dest = Path(sys.argv[1])
    dest.write_text(json.dumps(res, indent=2, allow_nan=False) + "\n")
    check = read_table(dest)
    print(len(check["pairs"]), check["pooled"]["n"], check["missing"], flush=True)
    for key in ("n|a", "m|a", "k|a", "s|a"):
        q = check["pairs"][key]
        print(key, q["n"], np.round(q["meanD"], 3), flush=True)
