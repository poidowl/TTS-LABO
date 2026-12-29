"""Audio-only R5 and fixed ablations. No transcript or speaker input."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from boundaries import evidence
from features import features, load
from listen4 import load4
from loop4 import emit, low, path_model, settings
from mixtures import mixcost, model_of, project
from vane import vane_decode

# Non-pause charge, interaction, separate, circular lag in 10 ms frames.
PLANS = {
    "R4": (1.0, 0.0, 0.0, 0),
    "bias": (1.2, 0.0, 0.0, 0),
    "separate": (1.2, 0.0, 0.075, 0),
    "pair": (1.2, 0.2, 0.0, 0),
    "R5": (1.2, 0.2, 0.075, 0),
    "shift": (1.2, 0.2, 0.075, 30),
}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def acoustic(f, packs, best):
    return sum(emit(mixcost(f, packs[k])) * w for k, w in best["weights"].items())


class Reader:
    def __init__(self, path):
        self.packs, self.best, _ = load4()
        self.large = self.packs["large"]
        self.seed = model_of(self.large)
        self.edge = load(path)
        if any(
            p["labels"].tolist() != list(self.seed.labels)
            for p in [*self.packs.values(), self.edge]
        ):
            raise ValueError("Inconsistent phone inventory")
        if self.best["par"] != [5, 1, 1, 1, 1]:
            raise ValueError("Expected frozen R4 settings")
        self.files = {k: digest(path_model(k)) for k in self.packs}
        self.files["boundary"] = digest(path)

    def design(self):
        return {
            "benchmark": "cv6",
            "comparison": ["R5", "R4"],
            "metric": "pooled phone edit rate",
            "plans": PLANS,
            "weights": self.best["weights"],
            "sha256": self.files,
            "bootstrap": {
                "resamples": 20000,
                "seed": 122905,
                "unit": "recording",
                "paired": True,
            },
            "diagnostics": ["cv4", "cv5", "cv3", "j3", "v3", "noise", "controls"],
        }

    def listen(self, path, methods=("R5",), trace=False):
        f = features(path)
        if low(f):
            return {k: [] for k in methods}
        cost = acoustic(f, self.packs, self.best)
        return self.decode(cost, project(f, self.large).astype("f"), methods, trace)

    def decode(self, cost, u, methods, trace=False):
        pair, separate = evidence(u, self.edge)
        pred = {}
        for k in methods:
            bias, w, p, lag = PLANS[k]
            m = settings(self.seed, 5, bias, 1.0, 1.0, 1.0)[0]
            a = w * pair + p * separate
            if lag:
                a = np.roll(a, lag, axis=0)
            pred[k] = vane_decode.decode(
                m, cost / 5, self.large["lm"], 1.0, a, 1.0, trace
            )
        return pred


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("wav", type=Path, nargs="?")
    parser.add_argument(
        "--trace",
        action="store_true",
        help="Include all runs and [start,end) in 10 ms bins",
    )
    parser.add_argument("--method", choices=PLANS, default="R5")
    args = parser.parse_args()
    r = Reader(args.model)
    if args.wav:
        print(json.dumps(r.listen(args.wav, [args.method], args.trace)[args.method]))
    else:
        print(json.dumps(r.design(), indent=2))
