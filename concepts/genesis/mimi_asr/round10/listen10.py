"""Read Japanese phone segments from one waveform with or without longer history."""

import argparse
import json
from pathlib import Path

import background7
import context10
import foreground8
import numpy as np
import posterior8
import warp9
from features import load
from lattice10 import Search
from listen5 import digest
from listen9 import Reader9, difference, original
from loop4 import settings
from vane import vane_decode

HERE = Path(__file__).resolve().parent
# (frequency adjustment, history in the last search, extra cost per non-pause)
PLANS = {
    "R8": (False, "old", 0.0),
    "R9": (True, "old", 0.0),
    "short": (True, "short", 0.0),
    "short_charge": (True, "short", 0.25),
    "no_charge": (True, "long", 0.0),
    "no_warp": (False, "long", 0.25),
    "R10": (True, "long", 0.25),
}
BEAM = 48
CUTOFF = 0.0004
DEPTH = 6
MINIMUM = 2
DISCOUNT = 0.85


def first_path(base, cost):
    model = base.model
    _, p, left, right = posterior8.posterior(
        cost,
        settings(model, 5, 1.45)[0].durations,
        base.transition,
        base.edge,
        base.pause,
    )
    mass = p.astype("f")
    frames = cost - (0.3 * mass + 0.1 * np.log(mass.clip(1.0e-4)))[:, :, None]
    final = settings(model, 5, 1.6)[0]
    trace = vane_decode.decode(final, frames, base.history, 1.0, base.edge, 1.0, True)
    return frames, final.durations, base.edge, (p, left, right), trace


def evaluate(reader, f, methods, trace=False, mode="raw"):
    if not methods or set(methods) - set(PLANS):
        raise ValueError("unknown or empty method")
    if mode not in ("raw", "fixed", "tracking"):
        raise ValueError("unknown audio route")
    base = original(reader, f)
    factor = 1.0
    if any(PLANS[k][0] for k in methods):
        factor = warp9.choose(f, reader.large, reader.phone, reader.calibration)
    passes = {}
    full = {}
    result = {}
    for k in methods:
        warp, which, charge = PLANS[k]
        correct = warp and factor != 1.0
        key = (correct, which, charge)
        if correct not in passes:
            c = base.cost
            if correct:
                w = 1.45 if mode == "raw" else 1.0
                c = c + w * difference(reader, f, base, factor)
            passes[correct] = first_path(base, c)
        if key not in full:
            args = passes[correct]
            a = (
                args[-1]
                if which == "old"
                else reader.search[which].decode(
                    *args, charge, beam=BEAM, cutoff=CUTOFF
                )[0]
            )
            full[key] = a if trace else [s for s, _, _ in a if s != "_"]
        result[k] = full[key]
    return result


class Reader10(Reader9):
    def __init__(self, work):
        super().__init__(work)
        path = work / "r10/continuations.npz"
        self.context_hash = digest(path)
        pack = load(path)
        names = self.seed.labels
        if (
            list(names) != list(pack["labels"])
            or int(pack["depth"]) != DEPTH
            or int(pack["minimum"]) != MINIMUM
            or bool(pack["distinct"])
        ):
            raise ValueError("unexpected long context table")
        short = context10.fit([], names, 2)
        self.search = {
            k: Search(context10.build(self.params["lm"], v, DISCOUNT), names)
            for k, v in [("short", short), ("long", pack)]
        }

    def hear(self, path, methods=("R10",), trace=False):
        if not methods or set(methods) - set(PLANS):
            raise ValueError("unknown or empty method")
        raw, x = background7.read_input(path)
        f, guard, mode = foreground8.process(raw, x)
        if f is None:
            return {k: [] for k in methods}, guard, mode
        return evaluate(self, f, methods, trace, mode), guard, mode

    def listen(self, path, methods=("R10",), trace=False):
        return self.hear(path, methods, trace)[0]

    def design(self):
        if json.loads(json.dumps(super().design())) != json.loads(
            (HERE.parent / "round09/freeze.json").read_text()
        ):
            raise ValueError("unexpected R9 base")
        files = [
            "listen10.py",
            "context10.py",
            "lattice10.cpp",
            "lattice10.py",
            "panels10.py",
            "../round09/freeze.json",
            "../round09/reserves.json",
            "../round08/posterior8.cpp",
            "../round07/run7.py",
        ]
        return {
            "benchmark": "reserveA",
            "primary": "original",
            "comparison": ["R10", "R8"],
            "metric": "pooled (S+D+I)/reference phones",
            "secondary": ["mixed", "nonspeech"],
            "plans": PLANS,
            "history": {
                "depth": DEPTH,
                "min": MINIMUM,
                "discount": DISCOUNT,
                "beam": BEAM,
                "cutoff": CUTOFF,
            },
            "bootstrap": {
                "seed": 122910,
                "resamples": 20000,
                "unit": "recording",
                "paired": True,
            },
            "noise_seed": 122910,
            "snr_db": 10,
            "context_sha256": self.context_hash,
            "code": {file: digest(HERE / file) for file in files},
        }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("wav", nargs="?", type=Path)
    parser.add_argument("--trace", action="store_true")
    parser.add_argument("--method", choices=PLANS, default="R10")
    args = parser.parse_args()
    engine = Reader10(args.work)
    if args.wav:
        print(
            json.dumps(engine.listen(args.wav, (args.method,), args.trace)[args.method])
        )
    else:
        print(json.dumps(engine.design(), indent=2))
