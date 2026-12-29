"""R8 and fixed controls from a single PCM recording. Offline, no transcription."""

import argparse
import json
from pathlib import Path

import background7
import foreground8
import posterior8
import rhythm
import transitions8
from features import load
from listen5 import acoustic, digest
from listen6 import Reader6
from loop4 import low, settings
from mixtures import project
from vane import vane_decode

HERE = Path(__file__).resolve().parent
# (process foreground, decoder). A single preparation is shared by identical inputs.
PLANS = {
    "R4": (False, "R4"),
    "R6": (False, "R6"),
    "front_only": (True, "R6"),
    "pairs_only": (True, "pair"),
    "no_support": (True, "charge"),
    "no_pairs": (True, "support"),
    "no_front": (False, "full"),
    "R8": (True, "full"),
}
SOURCES = [
    "listen8.py",
    "transitions8.py",
    "foreground8.py",
    "posterior8.py",
    "posterior8.cpp",
    "../round07/background7.py",
    "../round07/corrupt.py",
    "../round07/pcm7.py",
    "../round07/run7.py",
    "run8.py",
    "../round06/listen6.py",
    "../round06/quadratic.py",
    "../round06/rhythm.py",
    "../round05/boundaries.py",
    "../round05/listen5.py",
    "../round05/splits.json",
    "../round04/vane/vane_decode.cpp",
    "../round04/vane/vane_decode.py",
    "../round04/vane/vane.py",
    "../round04/loop4.py",
    "../round04/listen4.py",
    "../round03/core.py",
    "../round03/heavy.py",
    "../round03/mixtures.py",
    "../../mimi_phones/dsp.py",
]


class Reader8(Reader6):
    def __init__(self, work):
        super().__init__(work / "r5/boundary.npz", work / "r6")
        path = work / "r8/pairs.npz"
        self.transition = load(path)
        self.table = digest(path)
        transitions8.validate(self.transition, self.seed.labels)

    def design(self):
        baseline = HERE.parent / "round06/freeze.json"
        if json.loads(json.dumps(super().design())) != json.loads(baseline.read_text()):
            raise ValueError("wrong R6 models or settings")
        return {
            "R6": digest(baseline),
            "pairs_sha256": self.table,
            "benchmark": "cv9",
            "primary": "original",
            "comparison": ["R8", "R6"],
            "metric": "pooled (S+D+I)/reference phones",
            "secondary": ["mixed", "nonspeech"],
            "plans": PLANS,
            "bootstrap": {
                "seed": 122908,
                "resamples": 20000,
                "unit": "recording",
                "paired": True,
            },
            "snr_db": 10,
            "noise_seed": 122908,
            "code": {k: digest(HERE / k) for k in SOURCES},
        }

    def decode8(self, f, keys, trace):
        if not keys:
            return {}
        if f is None:
            return {k: [] for k in keys}
        u = project(f, self.large).astype("f")
        cost = acoustic(f, self.packs, self.best)
        _, rate, pair, separate, aux = self.prepare(cost, u)
        m = rhythm.timed(
            self.seed, self.params["mean"], self.params["sd"], rate * 0.85, 0.6
        )
        c = (cost + aux) * 0.5 / 5
        old = 0.26 * pair + 0.12 * separate
        lm = self.params["lm"]
        pause = m.labels.index("_")
        # The decoder resets the pause self-transition even for a trigram LM.
        history = m.transitions + (lm - m.transitions)
        history[:, pause, pause] = m.transitions[pause, pause]

        def run(model, frames, edge, history=lm):
            return vane_decode.decode(model, frames, history, 1.0, edge, 1.0, trace)

        def charge(bias):
            return settings(m, 5, bias, 1.0, 1.0, 1.0)[0]

        def final(frames, edge, initial):
            h = posterior8.adjusted(
                frames, charge(initial).durations, history, edge, pause
            )
            return run(charge(initial + 0.15), h, edge)

        out = {}
        if "R4" in keys:
            base = settings(self.seed, 5, 1.0, 1.0, 1.0, 1.0)[0]
            out["R4"] = run(base, cost / 5, 0.0 * old, self.large["lm"])
        if "R6" in keys:
            out["R6"] = run(charge(1.1), c, old)
        if "support" in keys:
            out["support"] = final(c, old, 1.1)
        if keys & {"pair", "charge", "full"}:
            interaction, marginal = transitions8.evidence(u, self.transition)
            edge = 0.7 * old + 0.3 * interaction + 0.2 * marginal
            if "pair" in keys:
                out["pair"] = run(charge(1.45), c, edge)
            if "charge" in keys:
                out["charge"] = run(charge(1.60), c, edge)
            if "full" in keys:
                out["full"] = final(c, edge, 1.45)
        return out

    def hear(self, path, methods=("R8",), trace=False):
        if not methods or set(methods) - set(PLANS):
            raise ValueError("unknown or empty plan")
        f, x = background7.read_input(path)
        h, guard, mode = foreground8.process(f, x)
        raw = None if low(f) else f
        results = {}
        for data, pre in [(raw, False), (h, True)]:
            if pre and raw is h:
                continue
            want = {k: PLANS[k][1] for k in methods if pre == PLANS[k][0] or raw is h}
            decoded = self.decode8(data, set(want.values()), trace)
            results.update({k: decoded[v] for k, v in want.items()})
        return {k: results[k] for k in methods}, guard, mode

    def listen(self, path, methods=("R8",), trace=False):
        return self.hear(path, methods, trace)[0]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("wav", type=Path, nargs="?")
    parser.add_argument("--method", choices=PLANS, default="R8")
    parser.add_argument("--trace", action="store_true")
    args = parser.parse_args()
    engine = Reader8(args.work)
    if args.wav:
        result, guard, mode = engine.hear(args.wav, [args.method], args.trace)
        print(json.dumps({"result": result, "guard": guard, "mode": mode}))
    else:
        print(json.dumps(engine.design(), indent=2))
