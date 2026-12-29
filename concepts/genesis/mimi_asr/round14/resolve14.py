"""Pause evidence and independent training votes, with separate matched controls.

The observation for every phone is available at every time. Only a pause may
receive extra first-pass support, never an unconditional phone-specific cost.
"""

from dataclasses import replace

import bed13
import context10
import context12
import frames12
import listen11
import listen12
import numpy as np
import warp9
from features import load
from lattice10 import Search
from listen9 import difference, original
from listen10 import BEAM, CUTOFF, first_path

# Long-history table, pause evidence, stationary-background routing
METHODS = {
    "R10": ("long", False, False),
    "R12": ("scaled", False, False),
    "R13": ("scaled", False, True),
    "votes": ("votes", False, False),
    "pause": ("scaled", True, False),
    "paired": ("votes", True, False),
    "R14": ("votes", True, True),
}


def pause_support(v, cost, supported, pause):
    """Restore only a positive first-pass lead of quiet over all non-pause states.

    R12 carries 30 percent of the first-pass term. If a non-pause state is
    ahead it stays that way. Otherwise add the remaining 70 percent of the
    gap to the strongest speech rival. Non-pause pairwise costs never change.
    """
    if (
        v.ndim != 3
        or cost.shape != v.shape
        or supported.shape != v.shape
        or v.shape[-1] != 3
        or v.shape[1] < 2
        or not 0 <= pause < v.shape[1]
    ):
        raise ValueError("invalid phase costs or pause index")
    delta = supported[:, :, 0] - cost[:, :, 0]
    rival = np.min(np.delete(delta, pause, axis=1), axis=1)
    step = np.minimum(delta[:, pause] - rival, 0.0)
    result = v.copy()
    result[:, pause, :] += 0.70 * step[:, None]
    return result


def check(votes, baseline):
    if set(votes) != set(baseline) or not all(
        np.array_equal(votes[k], value) for k, value in baseline.items() if k != "count"
    ):
        raise ValueError("changed suffix inventory")
    v = votes["count"]
    if (
        v.shape != baseline["count"].shape
        or v.dtype != np.int64
        or np.any(v < 1)
        or np.any(v > baseline["count"])
    ):
        raise ValueError("invalid vote count")


def vote_search(params, labels, pack):
    graph = context10.build(params["lm"], pack, listen11.DISCOUNT)
    return Search(replace(graph, cost=graph.cost * listen11.SCALE), labels)


def attach(reader, work):
    pack = load(work / "r14/votes.npz")
    check(pack, load(work / "r11/history.npz"))
    reader.search["votes"] = vote_search(reader.params, reader.seed.labels, pack)


def evaluate(reader, f, mode, methods, trace=False):
    """Compute a single set of acoustics for all requested history comparisons."""
    if mode not in ("raw", "fixed", "tracking"):
        raise ValueError("unknown audio route")
    base = original(reader, f)
    rate = warp9.choose(f, reader.large, reader.phone, reader.calibration)
    cost = base.cost
    if rate != 1.0:
        cost = cost + (1.45 if mode == "raw" else 1.0) * difference(
            reader, f, base, rate
        )
    supported, duration, edge, margins, path = first_path(base, cost)
    raw = adjusted = None
    cache = {}
    result = {}
    for m in methods:
        graph, recover, _ = METHODS[m]
        if (graph, recover) not in cache:
            search = reader.search[graph]
            if m == "R10":
                v = supported
            else:
                if raw is None:
                    previous = base.aux + 10.0 * (cost - base.cost)
                    z = frames12.coords(
                        f, reader.large, rate, reader.windows[frames12.BASIS]
                    )
                    evidence = context12.evidence(z, reader.variant["split"])
                    raw = listen12.refine(cost, supported, previous, evidence, 0.3)
                if recover and adjusted is None:
                    adjusted = pause_support(raw, cost, supported, search.pause)
                v = adjusted if recover else raw
            segments = search.decode(
                v,
                duration,
                edge,
                margins,
                path,
                listen11.CHARGE,
                beam=BEAM,
                cutoff=CUTOFF,
            )[0]
            cache[graph, recover] = (
                segments if trace else [s for s, _, _ in segments if s != "_"]
            )
        result[m] = cache[graph, recover]
    return result


def hear(reader, path, methods=tuple(METHODS), trace=False):
    if (
        not methods
        or not set(methods) <= METHODS.keys()
        or len(set(methods)) != len(methods)
    ):
        raise ValueError("unknown, duplicate, or empty request")
    f, samples = bed13.bg.read_input(path)
    h, guard, mode, a = bed13.route(f, samples)
    if h is None:
        return {m: [] for m in methods}, guard, {m: mode for m in methods}, []
    want = [m for m in methods if METHODS[m][2]]
    z, r = bed13.revise(h, mode, a, len(samples), "R13") if want else (h, mode)
    used = want if z is not h else []
    modes = {m: r if m in used else mode for m in methods}
    raw = [m for m in methods if m not in used]
    pred = evaluate(reader, h, mode, raw, trace) if raw else {}
    if used:
        pred.update(evaluate(reader, z, r, used, trace))
    return {m: pred[m] for m in methods}, guard, modes, used
