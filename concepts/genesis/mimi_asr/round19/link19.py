"""Test whether tied context states can vote for the actual neighbouring phone."""

import sys
from pathlib import Path
from unittest.mock import patch

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = (
    [str(ROOT)]
    + [str(ROOT / f"round{i:02}") for i in range(18, 2, -1)]
    + [str(ROOT / "round03/cv22")]
)

GAIN = 0.17  # R12 acoustic cost scale (1.7 * 0.1)
MODES = ("base", "link", "shift", "left", "right", "short", "joint")


def link_votes(logits, prior, parent, rule, pause):
    """Log posterior / prior of a context group conditional on its parent phase.
    Incoming neighbour is examined at onset, outgoing at offset. Pause untouched.
    Output indices are boundary time, previous phone, next phone.
    """
    n = len(logits)
    m = rule.shape[1]
    if rule.shape != (3 * m, m) or not np.array_equal(
        parent[rule], np.broadcast_to(np.arange(3 * m)[:, None], rule.shape)
    ):
        raise ValueError("context does not belong to this phase")
    first = np.r_[0, 1 + np.flatnonzero(np.diff(parent))]
    group = np.logaddexp.reduceat(
        logits + prior, first, axis=1
    ) - np.logaddexp.reduceat(prior, first)
    delta = np.clip(logits - group[:, parent], -4.0, 4.0)
    if not np.isfinite(delta).all():
        raise ValueError("invalid vote")
    # L ending at t asks if R follows it; R starting at t asks if L preceded it.
    left = np.zeros((n + 1, m, m), dtype="f")
    right = np.zeros_like(left)
    left[1:n] = delta[:-1, rule[2::3]]
    right[1:n] = delta[1:, rule[0::3]].transpose(0, 2, 1)
    for a in (left, right):
        a[:, pause, :] = 0
        a[:, :, pause] = 0
    return left, right


def probe(reader, path, modes=MODES):
    """Run one utterance. Only the final lattice changes. Single-threaded harness."""
    import context12
    import hear
    import quadratic

    search = reader.search["scaled"]
    old = search.decode
    evidence = context12.evidence
    state = {}

    def capture(z, model):
        state["votes"] = link_votes(
            quadratic.terms(z, context12.ORDER) @ model["W"],
            model["lp"],
            model["parent"],
            model["rule"],
            search.pause,
        )
        return evidence(z, model)

    def run(cost, duration, edge, *args, **kwargs):
        if "out" in state:
            raise ValueError("multiple searches")
        a, b = state.pop("votes")
        total = a + b
        d = duration.copy()
        ids = np.arange(len(search.labels)) != search.pause
        if not np.all(np.isinf(d[1, ids])):
            raise ValueError("expected 30 ms floor")
        d[1, ids] = d[2, ids]
        base = old(cost, duration, edge, *args, **kwargs)
        out = {"base": base[0]}
        for name in modes:
            if name == "base":
                continue
            adj = edge
            if name != "short":
                vote = {"left": a, "right": b, "link": total, "joint": total}.get(name)
                if name == "shift":
                    vote = total.copy()
                    vote[1:-1] = np.roll(total[1:-1], len(total[1:-1]) // 2, axis=0)
                adj = edge - GAIN * vote
            out[name] = old(
                cost,
                d if name in ("short", "joint") else duration,
                adj,
                *args,
                **kwargs,
            )[0]
        state["out"] = out
        return base

    with (
        patch.object(context12, "evidence", capture),
        patch.object(search, "decode", run),
    ):
        y = hear.transcribe(reader, path, "R18", True)["segments_10ms"]
    if "out" not in state or state["out"]["base"] != y:
        raise ValueError("not a normal R18 path")
    return state["out"]


def decode(config, folder):
    import hashlib
    import json
    import time

    import hear

    c = json.loads(Path(config).read_text())
    reader = hear.reader(Path(c["r3"]), Path(c["mimi_work"]) / "base6", "R18")
    work = Path(c["work"])
    with np.load(work / "r18-tables.npz", allow_pickle=False) as f:
        reader.variant["split"]["W"] = f["guided"]
    gold = json.loads((work / "transfer.json").read_text())["rows"]
    folder = Path(folder)
    folder.mkdir(mode=0o700, parents=True, exist_ok=False)
    start = time.monotonic()
    for j, i in enumerate(range(839, 1095), 1):
        wav = Path(c["fresh"]) / f"BASIC5000_{i:04d}.wav"
        out = probe(reader, wav)
        if [s for s, _, _ in out["base"] if s != "_"] != gold[str(i)]["guided"]:
            raise ValueError("frozen guided baseline differs")
        rec = dict(paths=out, wav=hashlib.sha256(wav.read_bytes()).hexdigest())
        (folder / f"{i}.json").write_text(json.dumps(rec))
        if j % 16 == 0 or j == 1:
            print(j, round(time.monotonic() - start, 1), flush=True)


if __name__ == "__main__":
    import os

    os.umask(0o077)
    decode(*sys.argv[1:])
