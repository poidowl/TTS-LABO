"""Read phones from PCM using the frozen R5 path followed by one rate correction."""

import argparse
import json
from pathlib import Path

import quadratic
import rhythm
from boundaries import evidence
from features import load
from listen5 import Reader, digest
from loop4 import settings
from vane import vane_decode

# charge, pair, separate, quadratic, length penalty, tempo, new phonetic history
PLANS = {
    "R4": (1.0, 0.0, 0.0, 0.0, 1.0, 0.0, False),
    "R5": (1.2, 0.2, 0.075, 0.0, 1.0, 0.0, False),
    "no_products": (1.1, 0.26, 0.12, 0.0, 0.6, 0.85, True),
    "no_tempo": (1.1, 0.26, 0.12, 0.5, 0.6, 0.0, True),
    "old_history": (1.1, 0.26, 0.12, 0.5, 0.6, 0.85, False),
    "min_dev": (1.2, 0.26, 0.12, 0.5, 0.65, 0.85, True),
    "R6": (1.1, 0.26, 0.12, 0.5, 0.6, 0.85, True),
}


def symbols(trace):
    return [s for s, _, _ in trace if s != "_"]


class Reader6(Reader):
    def __init__(self, edge, folder):
        super().__init__(edge)
        models = {}
        for key in ("phase", "phone", "rhythm"):
            path = folder / (key + ".npz")
            models[key] = load(path)
            self.files[key] = digest(path)
        self.params = models["rhythm"]
        self.phase = models["phase"]
        self.phone = models["phone"]
        if self.params["labels"].tolist() != list(self.seed.labels):
            raise ValueError("unexpected inventory")
        for p, n in [(self.phase, 105), (self.phone, 35)]:
            if int(p["d"]) != 36 or p["W"].shape != (721, n) or p["lp"].shape != (n,):
                raise ValueError("incompatible regression table")

    def design(self):
        state = super().design()
        state["benchmark"] = "cv7"
        state["comparison"] = ["R6", "R5"]
        state["plans"] = PLANS
        state["bootstrap"]["seed"] = 122906
        state["diagnostics"] = ["cv6", *state["diagnostics"]]
        state["tempo_intercept"] = 0.13
        state["secondary"] = "min_dev is diagnostic, never substituted for R6"
        return state

    def listen(self, path, methods=("R6",), trace=False):
        return super().listen(path, methods, trace)

    def prepare(self, cost, u):
        pair, separate = evidence(u, self.edge)
        lm = self.large["lm"]
        m = settings(self.seed, 5, 1.2, 1.0, 1.0, 1.0)[0]
        first = vane_decode.decode(
            m, cost / 5, lm, 1.0, pair * 0.2 + separate * 0.075, 1.0, True
        )
        rate = rhythm.tempo(first, m.labels, self.params["mean"]) - 0.13
        aux = quadratic.evidence(u, self.phase, self.phone)
        return first, rate, pair, separate, aux

    def decode(self, cost, u, methods, trace=False):
        first, rate, pair, separate, aux = self.prepare(cost, u)
        lm = self.large["lm"]
        pred = {}
        for k in methods:
            if k == "R5":
                pred[k] = first if trace else symbols(first)
                continue
            bias, w, p, q, d, strength, new_lm = PLANS[k]
            model = self.seed
            if d != 1.0 or strength:
                model = rhythm.timed(
                    model, self.params["mean"], self.params["sd"], rate * strength, d
                )
            model = settings(model, 5, bias, 1.0, 1.0, 1.0)[0]
            acoustic = (1.0 - q) * cost + q * aux
            pred[k] = vane_decode.decode(
                model,
                acoustic / 5,
                self.params["lm"] if new_lm else lm,
                1.0,
                pair * w + separate * p,
                1.0,
                trace,
            )
        return pred


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("edge", type=Path)
    parser.add_argument("folder", type=Path)
    parser.add_argument("wav", nargs="?", type=Path)
    parser.add_argument("--method", choices=PLANS, default="R6")
    parser.add_argument("--trace", action="store_true")
    args = parser.parse_args()
    engine = Reader6(args.edge, args.folder)
    if args.wav:
        print(
            json.dumps(engine.listen(args.wav, [args.method], args.trace)[args.method])
        )
    else:
        print(json.dumps(engine.design(), indent=2))
