"""An optional i/u allophone, conditional on a fully observed consonant pair.

Require both label and signal evidence in at least two separate runs.
Keep every counterexample and the unreplaced vowel on the trace.
"""

from collections import defaultdict

import numpy as np
from algebra import FRICATION, STOPS, context


def proposal(event):
    s = event["symbol"]
    quiet = FRICATION | STOPS
    if s not in ("i", "I", "u", "U") or event["prev"] not in quiet or event["post"] not in quiet:
        return None
    return "|".join((event["prev"], s.lower(), event["post"]))


def observed(e, d):
    a, b = e["lo"], e["hi"]
    return bool(
        e["symbol"] in ("U", "I")
        and not np.isfinite(d["pitch"][a:b]).any()
        and np.median(d["ap"][a:b, 0]) >= 0.8
    )


def fit_variants(events, d):
    buckets = defaultdict(list)
    for e in events:
        key = proposal(e)
        if key:
            buckets[key].append(e)
    variants = {}
    for key, items in buckets.items():
        support = [e for e in items if observed(e, d)]
        n = len(set(e["group"] for e in support))
        variants[key] = dict(
            positive=len(support),
            total=len(items),
            runs=n,
            enabled=n >= 2 and len(support) == len(items),
        )
    return variants


def decide(seq, variants, use):
    """One pass over the supplied spelling. Neighbouring replacements never cascade."""
    out = []
    for e in context(seq):
        key = proposal(e)
        found = variants.get(key)
        change = bool(use and found and found["enabled"] and not e.get("long") and not e.get("acc"))
        out.append(
            dict(
                e,
                spelling=e["symbol"],
                variant=key if found else None,
                symbol=e["symbol"].upper() if change else e["symbol"],
            )
        )
    return out


def check_variants(runs, d, variants):
    rows = []
    for seq in runs:
        for e in seq:
            key = proposal(e)
            if not key:
                continue
            pred = bool(variants.get(key, {}).get("enabled"))
            rows.append(
                dict(
                    group=e["group"],
                    at=e["lo"],
                    context=key,
                    pred=pred,
                    symbol=e["symbol"],
                    supported=observed(e, d),
                )
            )
    return dict(
        n=len(rows),
        selected=sum(e["pred"] for e in rows),
        hit=sum(e["pred"] and e["supported"] for e in rows),
        miss=sum(not e["pred"] and e["supported"] for e in rows),
        false_alarm=sum(e["pred"] and not e["supported"] for e in rows),
        details=rows,
    )
