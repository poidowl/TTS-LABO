"""Descriptive checks. Every duration includes its denominator and selection rule."""

from collections import defaultdict

import numpy as np
from algebra import LEVEL, VOWELS
from learn import observed_events


def landmarks(obs):
    """First and last 5% phase samples are the two outer target knots.

    Keep individual occurrences. For each vowel compare last with interior
    positions at multiple absolute thresholds, without fitting to this result.
    """
    thresholds = (-45, -50, -55)
    rows = []
    for r in observed_events(obs):
        for e in r:
            if e["symbol"] not in VOWELS:
                continue
            a, b = e["lo"], e["hi"]
            y = e["law"][:, LEVEL]
            level = obs["db"][a:b]
            rows.append(
                dict(
                    group=e["group"],
                    symbol=e["symbol"],
                    zone=e["zone"],
                    at=a,
                    ms=(b - a) * 10,
                    trust=e["trust"],
                    stable=e["mate"] is not None,
                    **{"above" + str(k): int((level >= k).sum()) * 10 for k in thresholds},
                    agreed_ms=int(np.isfinite(obs["pitch"][a:b]).sum()) * 10,
                    tail_db=float(y[-1] - y[3]),
                )
            )

    def summarize(data):
        bins = defaultdict(list)
        for e in data:
            bins["all|" + e["zone"]].append(e)
            bins[e["symbol"] + "|" + e["zone"]].append(e)
        props = ["ms", *["above" + str(k) for k in thresholds], "agreed_ms", "tail_db"]
        return {
            k: dict(n=len(v), **{p: float(np.median([e[p] for e in v])) for p in props})
            for k, v in bins.items()
        }

    return dict(
        all=summarize(rows),
        stable=summarize([e for e in rows if e["stable"] and e["trust"] >= 0.5]),
        details=rows,
    )


def clock_checks(obs):
    """Count the unmodified outputs. A ratio close to two is only an observation."""
    f, h, db = obs["dio"], obs["raw"], obs["db"]
    valid = (f > 0) & (h > 0)
    semis = 12.0 * np.log2(np.maximum(1, h) / np.maximum(1, f))
    matched = valid & (abs(semis) <= 0.75)
    octaves = valid & (abs(abs(semis) - 12.0) <= 0.75)
    accepted = np.isfinite(obs["pitch"])
    return dict(
        hops=len(f),
        accepted=int(accepted.sum()),
        accepted_in_runs=sum(int(accepted[e["lo"] : e["hi"]].sum()) for e in obs["events"]),
        single=int(((f > 0) ^ (h > 0)).sum()),
        neither=int(((f <= 0) & (h <= 0)).sum()),
        both=int(valid.sum()),
        outside=int((valid & ~matched).sum()),
        octave_at=np.flatnonzero(octaves).tolist(),
        excluded_quiet=int((matched & (db < -55)).sum()),
        excluded_corr=int((matched & (db >= -55) & (obs["corr"] < 0.7)).sum()),
    )
