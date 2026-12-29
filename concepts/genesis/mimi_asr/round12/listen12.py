"""Score all contextual variants from audio, and search one phone graph."""

import argparse
import json
from pathlib import Path

import background7
import context12
import foreground8
import frames12
import listen11
import numpy as np
import warp9
from features import load
from fit12 import TRAIN
from listen5 import digest
from listen9 import difference, original
from listen10 import BEAM, CUTOFF, first_path

HERE = Path(__file__).resolve().parent
# (history model, weight of the first-pass support, acoustic model)
PLANS = {
    "R10": ("long", 1.0, None),
    "R11": ("scaled", 0.5, "window"),
    "no_vane": ("scaled", 0.5, "without_rank"),
    "old_support": ("scaled", 0.5, "split"),
    "no_support": ("scaled", 0.0, "split"),
    "plain_earlier": ("scaled", 0.3, "plain_earlier"),
    "plain": ("scaled", 0.3, "plain"),
    "earlier": ("scaled", 0.3, "earlier"),
    "R12": ("scaled", 0.3, "split"),
}


def checked(pack, name, labels):
    context12.validate(pack, labels)
    if (
        str(pack["basis"]) != frames12.BASIS
        or (bool(pack["extra"]), bool(pack["split"])) != TRAIN[name]
        or int(pack["seed"]) != context12.SEED
        or bool(pack["split"]) != (len(pack["parent"]) > 3 * len(labels))
    ):
        raise ValueError("training control mislabeled")


def refine(cost, supported, previous, next_cost, strength):
    """Replace exactly the R6 part. No additional adjustment at the boundary."""
    if not np.isfinite(strength) or not 0 <= strength <= 1:
        raise ValueError("invalid support")
    v = cost + strength * (supported - cost)
    return v + 0.1 * (next_cost - previous)


def validate(methods):
    if not methods or set(methods) - set(PLANS):
        raise ValueError("unknown or empty method")


def evaluate(reader, f, methods, trace=False, mode="raw"):
    validate(methods)
    if mode not in ("raw", "fixed", "tracking"):
        raise ValueError("unknown mode")
    base = original(reader, f)
    rate = warp9.choose(f, reader.large, reader.phone, reader.calibration)
    cost = base.cost
    if rate != 1.0:
        cost = cost + (1.45 if mode == "raw" else 1.0) * difference(
            reader, f, base, rate
        )
    previous = base.aux + 10.0 * (cost - base.cost)
    supported, duration, edge, margins, path = first_path(base, cost)
    output = {}
    updated = {}
    z = None
    for method in methods:
        graph, amount, model = PLANS[method]
        if model in TRAIN:
            if z is None:
                z = frames12.coords(
                    f, reader.large, rate, reader.windows[frames12.BASIS]
                )
            if model not in updated:
                updated[model] = context12.evidence(z, reader.variant[model])
            v = refine(cost, supported, previous, updated[model], amount)
        elif model is not None:
            x = listen11.window11.channels(
                warp9.remap(f, rate), reader.large, model == "window"
            )
            adj = 0.05 * (
                listen11.window11.evaluate(x, reader.windows[model]) - previous
            )
            v = listen11.final_cost(cost, supported, amount, adj)
        else:
            v = supported
        segments = reader.search[graph].decode(
            v, duration, edge, margins, path, listen11.CHARGE, beam=BEAM, cutoff=CUTOFF
        )[0]
        output[method] = segments if trace else [s for s, _, _ in segments if s != "_"]
    return output


class Reader12(listen11.Reader11):
    def __init__(self, work):
        super().__init__(work)
        self.variant = {}
        self.r12_digests = {}
        for name in TRAIN:
            p = work / "r12" / (name + ".npz")
            model = load(p)
            checked(model, name, self.seed.labels)
            self.variant[name] = model
            self.r12_digests[name] = digest(p)

    def hear(self, path, methods=("R12",), trace=False):
        validate(methods)
        raw, samples = background7.read_input(path)
        f, guard, mode = foreground8.process(raw, samples)
        if f is None:
            return {k: [] for k in methods}, guard, mode
        return evaluate(self, f, methods, trace, mode), guard, mode

    def listen(self, path, methods=("R12",), trace=False):
        return self.hear(path, methods, trace)[0]

    def design(self):
        previous = super().design()
        if json.loads(json.dumps(previous)) != json.loads(
            (HERE.parent / "round11/freeze.json").read_text()
        ):
            raise ValueError("unexpected R11 base")
        files = [
            "listen12.py",
            "context12.py",
            "frames12.py",
            "fit12.py",
            "sources12.py",
            "training.json",
            "panels12.py",
            "../round11/freeze.json",
            "../fleurs/split.json",
            "../fleurs/dataset.py",
        ]
        return {
            "benchmark": "reserveC",
            "primary": "original",
            "comparison": ["R12", "R10"],
            "metric": previous["metric"],
            "secondary": previous["secondary"],
            "plans": PLANS,
            "history": previous["history"],
            "bootstrap": {**previous["bootstrap"], "seed": 122912},
            "noise_seed": 122912,
            "snr_db": 10,
            "models": self.r12_digests,
            "basis": frames12.BASIS,
            "code": {f: digest(HERE / f) for f in files},
        }


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("work", type=Path)
    ap.add_argument("wav", nargs="?", type=Path)
    ap.add_argument("--method", choices=PLANS, default="R12")
    ap.add_argument("--trace", action="store_true")
    args = ap.parse_args()
    reader = Reader12(args.work)
    if args.wav:
        print(
            json.dumps(reader.listen(args.wav, (args.method,), args.trace)[args.method])
        )
    else:
        print(json.dumps(reader.design(), indent=2))
