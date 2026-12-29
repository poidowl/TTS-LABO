"""One WAV in, phone labels out. R7 uses the unchanged R6 models."""

import argparse
import json
from pathlib import Path

import background7 as bg
from listen5 import acoustic, digest
from listen6 import Reader6
from loop4 import low
from mixtures import project

PLANS = {
    "R6": "unchanged baseline",
    "vane_only": "VANE veto on R6, no background weighting",
    "no_vane": "background weighting only",
    "no_tracking": "VANE plus fixed floor when weighting",
    "R7": "VANE plus automatic background weighting",
}
HERE = Path(__file__).resolve().parent


class Reader7(Reader6):
    def design(self):
        prior = super().design()
        expected = HERE.parent / "round06/freeze.json"
        if json.loads(json.dumps(prior)) != json.loads(expected.read_text()):
            raise ValueError("expected frozen R6 including all model hashes")
        return {
            "R6": digest(expected),
            "benchmark": "cv8",
            "comparison": ["R7", "R6"],
            "primary": "mixed",
            "secondary": ["original", "nonspeech"],
            "metric": "pooled phone edit rate, S+D+I over reference phones",
            "plans": PLANS,
            "bootstrap": {
                "seed": 122907,
                "resamples": 20000,
                "unit": "recording",
                "paired": True,
            },
            "degradation_margin_pp": 0.5,
            "snr_db": 10,
            "noise_seed": 122907,
            "code": {
                p: digest(HERE / p)
                for p in ["background7.py", "listen7.py", "corrupt.py"]
            },
        }

    def hear(self, path, methods=("R7",), trace=False):
        if not methods or not set(methods) <= set(PLANS):
            raise ValueError("unknown or empty selection")
        f, x = bg.read_input(path)
        if low(f):
            return {k: [] for k in methods}, "low", "raw"
        guard = bg.veto(f["mel"])
        a = bg.analyse(x)
        weight = bg.method(a)
        decoded = {}
        answers = {}
        for name in methods:
            if guard and name not in ("R6", "no_vane"):
                answers[name] = []
                continue
            mode = "raw" if name in ("R6", "vane_only") else weight
            if mode == "tracking" and name == "no_tracking":
                mode = "fixed"
            if mode not in decoded:
                h = (
                    f
                    if mode == "raw"
                    else bg.measurements(bg.weight(a, len(x), mode), bg.SR)
                )
                if low(h):
                    decoded[mode] = []
                else:
                    cost = acoustic(h, self.packs, self.best)
                    u = project(h, self.large).astype("f")
                    decoded[mode] = self.decode(cost, u, ["R6"], trace)["R6"]
            answers[name] = decoded[mode]
        return answers, guard or "pass", weight

    def listen(self, path, methods=("R7",), trace=False):
        return self.hear(path, methods, trace)[0]


def reader(work):
    return Reader7(work / "r5/boundary.npz", work / "r6")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("wav", nargs="?", type=Path)
    parser.add_argument("--method", choices=PLANS, default="R7")
    parser.add_argument("--trace", action="store_true")
    args = parser.parse_args()
    engine = reader(args.work)
    if args.wav:
        pred, status, weight = engine.hear(args.wav, [args.method], args.trace)
        print(
            json.dumps({"result": pred, "guard": status, "proposed_weighting": weight})
        )
    else:
        print(json.dumps(engine.design(), indent=2))
