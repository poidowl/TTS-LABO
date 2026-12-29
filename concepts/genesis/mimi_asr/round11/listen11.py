"""Japanese phoneme search with separate controls for context, support and VANE."""

import argparse
import json
from dataclasses import replace
from pathlib import Path

import background7
import context10
import foreground8
import warp9
import window11
from features import load
from lattice10 import Search
from listen5 import digest
from listen9 import difference, original
from listen10 import BEAM, CUTOFF, DEPTH, DISCOUNT, MINIMUM, Reader10, first_path

HERE = Path(__file__).resolve().parent
SCALE = 1.13
CHARGE = 0.25
# (history table and strength, first-pass support weight, window model)
PLANS = {
    "R10": ("long", 1.0, None),
    "extra_counts": ("extended", 1.0, None),
    "history_only": ("scaled", 1.0, None),
    "no_window": ("scaled", 0.5, None),
    "full_support": ("scaled", 1.0, "window"),
    "old_history": ("long", 0.5, "window"),
    "no_vane": ("scaled", 0.5, "without_rank"),
    "R11": ("scaled", 0.5, "window"),
}


def validate_methods(methods):
    if not methods or set(methods) - set(PLANS):
        raise ValueError("unknown or empty method")


def final_cost(cost, supported, level, delta=None):
    """Keep the same first-pass path and admissible arcs for every comparison."""
    if level not in (0.5, 1.0):
        raise ValueError("unknown support scale")
    v = supported if level == 1.0 else 0.5 * (cost + supported)
    return v if delta is None else v + delta


def evaluate(reader, f, methods, trace=False, mode="raw"):
    validate_methods(methods)
    if mode not in ("raw", "fixed", "tracking"):
        raise ValueError("unknown routing mode")
    base = original(reader, f)
    rate = warp9.choose(f, reader.large, reader.phone, reader.calibration)
    cost = base.cost
    if rate != 1.0:
        cost = cost + (1.45 if mode == "raw" else 1.0) * difference(
            reader, f, base, rate
        )
    supported, duration, edge, margins, path = first_path(base, cost)
    updates = {}
    out = {}
    for name in methods:
        graph, level, win = PLANS[name]
        if win is not None and win not in updates:
            x = window11.channels(warp9.remap(f, rate), reader.large, win == "window")
            # R8 frame = 0.1 * (mixture terms + old phone/phase scores).
            # Replace only half of the corrected phone/phase contribution.
            prev = base.aux + 10.0 * (cost - base.cost)
            updates[win] = 0.05 * (window11.evaluate(x, reader.windows[win]) - prev)
        v = final_cost(cost, supported, level, updates.get(win))
        a = reader.search[graph].decode(
            v, duration, edge, margins, path, CHARGE, beam=BEAM, cutoff=CUTOFF
        )[0]
        out[name] = a if trace else [s for s, _, _ in a if s != "_"]
    return out


class Reader11(Reader10):
    def __init__(self, work):
        super().__init__(work)
        paths = {
            k: work / "r11" / (k + ".npz")
            for k in ("window", "without_rank", "history")
        }
        self.r11_digests = {k: digest(path) for k, path in paths.items()}
        self.windows = {k: load(paths[k]) for k in ("window", "without_rank")}
        labels = self.seed.labels
        for key, pack in self.windows.items():
            window11.check(pack, labels, key == "window")
        pack = load(paths["history"])
        if (
            list(labels) != list(pack["labels"])
            or int(pack["depth"]) != DEPTH
            or int(pack["minimum"]) != MINIMUM
            or bool(pack["distinct"])
        ):
            raise ValueError("wrong context pack")
        graph = context10.build(self.params["lm"], pack, DISCOUNT)
        self.search["extended"] = Search(graph, labels)
        self.search["scaled"] = Search(replace(graph, cost=graph.cost * SCALE), labels)

    def hear(self, path, methods=("R11",), trace=False):
        validate_methods(methods)
        raw, samples = background7.read_input(path)
        f, guard, mode = foreground8.process(raw, samples)
        if f is None:
            return {k: [] for k in methods}, guard, mode
        return evaluate(self, f, methods, trace, mode), guard, mode

    def listen(self, path, methods=("R11",), trace=False):
        return self.hear(path, methods, trace)[0]

    def design(self):
        previous = super().design()
        if json.loads(json.dumps(previous)) != json.loads(
            (HERE.parent / "round10/freeze.json").read_text()
        ):
            raise ValueError("unexpected R10 base")
        files = [
            "listen11.py",
            "window11.py",
            "fit11.py",
            "history11.py",
            "audit11.py",
            "panels11.py",
            "../round10/freeze.json",
            "../round10/panels10.py",
            "../round04/vane/vane.py",
        ]
        return {
            "benchmark": "reserveB",
            "primary": "original",
            "comparison": ["R11", "R10"],
            "metric": previous["metric"],
            "secondary": previous["secondary"],
            "plans": PLANS,
            "history": {**previous["history"], "scale": SCALE, "charge": CHARGE},
            "bootstrap": {**previous["bootstrap"], "seed": 122911},
            "noise_seed": 122911,
            "snr_db": 10,
            "models": self.r11_digests,
            "code": {path: digest(HERE / path) for path in files},
        }


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("work", type=Path)
    ap.add_argument("wav", nargs="?", type=Path)
    ap.add_argument("--method", choices=PLANS, default="R11")
    ap.add_argument("--trace", action="store_true")
    args = ap.parse_args()
    reader = Reader11(args.work)
    if args.wav:
        print(
            json.dumps(reader.listen(args.wav, (args.method,), args.trace)[args.method])
        )
    else:
        print(json.dumps(reader.design(), indent=2))
