"""One-utterance MIMI reader. Keep timing, context and speech decisions fixed."""

import argparse
import json
from dataclasses import dataclass
from pathlib import Path

import background7
import foreground8
import numpy as np
import posterior8
import quadratic
import rhythm
import transitions8
import warp9
from features import load
from listen5 import acoustic, digest
from listen8 import Reader8
from loop4 import settings
from mixtures import project
from vane import vane_decode

HERE = Path(__file__).resolve().parent
# Spectral correction strength, posterior support, final phone charge.
PLANS = {
    "R8": (0.0, True, 1.60),
    "unadjusted": (0.0, False, 1.45),
    "reverse": (-1.0, True, 1.60),
    "unit": (1.0, True, 1.60),
    "warp_only": (1.45, False, 1.45),
    "no_support": (1.45, False, 1.60),
    "strong": (1.45, True, 1.60),
    "R9": ("auto", True, 1.60),
}


@dataclass(frozen=True)
class Scores:
    model: object
    cost: np.ndarray
    history: np.ndarray
    transition: np.ndarray
    edge: np.ndarray
    aux: np.ndarray
    pause: int


def original(reader, f):
    """All unwarped R8 terms, shared across the experimental conditions."""
    u = project(f, reader.large).astype("f")
    cost = acoustic(f, reader.packs, reader.best)
    _, speed, pair, separate, aux = reader.prepare(cost, u)
    model = rhythm.timed(
        reader.seed, reader.params["mean"], reader.params["sd"], speed * 0.85, 0.6
    )
    frame = (cost + aux) * 0.5 / 5
    interaction, marginal = transitions8.evidence(u, reader.transition)
    edge = 0.7 * (0.26 * pair + 0.12 * separate) + 0.3 * interaction + 0.2 * marginal
    history = reader.params["lm"]
    pause = model.labels.index("_")
    transition = model.transitions + (history - model.transitions)
    transition[:, pause, pause] = model.transitions[pause, pause]
    return Scores(model, frame, history, transition, edge, aux, pause)


def difference(reader, f, base, factor):
    """A unit change in the R6 term. The other half of the R8 frame is fixed."""
    if factor == 1.0:
        return 0.0
    u = project(warp9.remap(f, factor), reader.large).astype("f")
    return 0.1 * (quadratic.evidence(u, reader.phase, reader.phone) - base.aux)


def read_scores(scores, cost, support, charge, trace):
    model = scores.model
    if support:
        cost = posterior8.adjusted(
            cost,
            settings(model, 5, 1.45)[0].durations,
            scores.transition,
            scores.edge,
            scores.pause,
        )
    final = settings(model, 5, charge)[0]
    return vane_decode.decode(final, cost, scores.history, 1.0, scores.edge, 1.0, trace)


def resolve(name, mode):
    if mode not in ("raw", "fixed", "tracking"):
        raise ValueError("unknown R8 route")
    return ("strong" if mode == "raw" else "unit") if name == "R9" else name


def evaluate(reader, f, methods, trace=False, mode="raw"):
    selected = {name: PLANS[resolve(name, mode)] for name in methods}
    base = original(reader, f)
    rate = 1.0
    if any(p[0] for p in selected.values()):
        rate = warp9.choose(f, reader.large, reader.phone, reader.calibration)
    corrections = {}
    answers = {}
    memo = {}
    for name, (strength, support, charge) in selected.items():
        factor = rate if strength > 0 else 2.0 - rate if strength < 0 else 1.0
        factor_key = (factor, abs(strength) if factor != 1.0 else 0.0, support, charge)
        if factor_key not in memo:
            cost = base.cost
            if factor != 1.0:
                if factor not in corrections:
                    corrections[factor] = difference(reader, f, base, factor)
                cost = cost + abs(strength) * corrections[factor]
            memo[factor_key] = read_scores(base, cost, support, charge, trace)
        answers[name] = memo[factor_key]
    return answers


class Reader9(Reader8):
    def __init__(self, work):
        super().__init__(work)
        path = work / "r9/warp.npz"
        self.calibration = load(path)
        self.warp_hash = digest(path)
        ref = self.calibration["reference"]
        if (
            not np.array_equal(self.calibration["rates"], warp9.RATES)
            or ref.shape != (len(warp9.RATES), 2)
            or not np.isfinite(ref).all()
        ):
            raise ValueError("wrong calibration")

    def design(self):
        prev = HERE.parent / "round08/freeze.json"
        if json.loads(json.dumps(super().design())) != json.loads(prev.read_text()):
            raise ValueError("unexpected R8 base")
        files = [
            "listen9.py",
            "warp9.py",
            "run9.py",
            "../round08/freeze.json",
            "../round06/freeze.json",
            "../round05/run_panel.py",
            "../round04/listen4.py",
            "../round03/features.py",
            "../round03/mimi_phones/dsp.py",
        ]
        return {
            "benchmark": "cv10",
            "primary": "original",
            "comparison": ["R9", "R8"],
            "metric": "pooled (S+D+I)/reference phones",
            "secondary": ["mixed", "nonspeech"],
            "plans": PLANS,
            "bootstrap": {
                "seed": 122909,
                "resamples": 20000,
                "unit": "recording",
                "paired": True,
            },
            "noise_seed": 122909,
            "snr_db": 10,
            "warp_sha256": self.warp_hash,
            "route": {k: resolve("R9", k) for k in ("raw", "fixed", "tracking")},
            "code": {k: digest(HERE / k) for k in files},
        }

    def hear(self, path, methods=("R9",), trace=False):
        if not methods or set(methods) - set(PLANS):
            raise ValueError("unknown or empty plan")
        f, x = background7.read_input(path)
        h, guard, mode = foreground8.process(f, x)
        if h is None:
            return {k: [] for k in methods}, guard, mode
        return evaluate(self, h, methods, trace, mode), guard, mode

    def listen(self, path, methods=("R9",), trace=False):
        return self.hear(path, methods, trace)[0]


if __name__ == "__main__":
    cmd = argparse.ArgumentParser(description=__doc__)
    cmd.add_argument("work", type=Path)
    cmd.add_argument("wav", type=Path, nargs="?")
    cmd.add_argument("--method", choices=PLANS, default="R9")
    cmd.add_argument("--trace", action="store_true")
    args = cmd.parse_args()
    engine = Reader9(args.work)
    if args.wav:
        print(
            json.dumps(engine.listen(args.wav, (args.method,), args.trace)[args.method])
        )
    else:
        print(json.dumps(engine.design(), indent=2))
