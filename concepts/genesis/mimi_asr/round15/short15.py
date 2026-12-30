"""Audit a clipped sound without subtracting its own spectral identity.

A narrowly scoped fallback for a low-variation rejection, never an edit to
an existing phone path. Features, scores and reasons stay inspectable.
"""

from dataclasses import dataclass

import numpy as np
import quadratic
from scipy.fft import dct
from scipy.special import log_softmax

VOWELS = ("a", "i", "u", "e", "o")
SHORT = 25
SIZE = 31
DIM = 24
ORDER = 20
SAMPLE = 740_000
SEED = 122917


def channels(f):
    mel, shape, period = (np.asarray(f[k]) for k in ("mel", "shape", "period"))
    n = len(mel)
    if (
        not n
        or mel.shape != (n, 32)
        or shape.shape != (n, 24)
        or period.shape != (n, 3)
        or not np.isfinite(mel).all()
        or np.min(mel) < 0
        or not np.isfinite(shape).all()
        or not np.isfinite(period).all()
    ):
        raise ValueError("expected aligned, finite R7 measurements")
    # The level reference is local to the frame. No estimate of the clip
    # average spectral envelope or a neighboring phone is needed.
    level = np.maximum(1e-10, mel.mean(1))[:, None]
    return np.column_stack(
        [
            dct((mel / level) ** (1 / 15), axis=1, norm="ortho")[:, 1:17],
            dct(shape, axis=1, norm="ortho")[:, 1:13],
            period,
        ]
    ).astype("f")


def validate(model, labels):
    sizes = {
        "m": (SIZE,),
        "A": (SIZE, DIM),
        "W": (1 + DIM + ORDER * (ORDER + 1) // 2, len(labels)),
        "lp": (len(labels),),
    }
    if (
        set(model) != {*sizes, "labels", "d"}
        or list(model["labels"]) != list(labels)
        or len(labels) != len(set(labels))
        or not {*VOWELS, "_"} <= set(labels)
        or np.shape(model["d"]) != ()
        or model["d"] != ORDER
        or any(
            model[k].shape != s or not np.isfinite(model[k]).all()
            for k, s in sizes.items()
        )
        or not np.isclose(np.logaddexp.reduce(model["lp"]), 0, atol=1e-4)
    ):
        raise ValueError("bad short-input table")


def predict(f, model):
    z = ((channels(f) - model["m"]) @ model["A"]).astype("f")
    return log_softmax(
        quadratic.terms(z, ORDER) @ model["W"] + 0.8 * model["lp"], axis=1
    )


@dataclass(frozen=True)
class Evidence:
    best: str
    margin: float
    periodic: float
    outside: float
    agreement: float
    peak_db: float


def inspect(f, model):
    """Winner among all 35 symbols from the middle half of the clip."""
    n = len(f["db"])
    if not 10 <= n <= SHORT or len(f["mel"]) != n or not np.isfinite(f["db"]).all():
        raise ValueError("expected 10 to 25 measured frames")
    mid = slice(n // 4, n - n // 4)
    scores = predict(f, model)[mid]
    mean = scores.mean(0)
    i = int(mean.argmax())
    top = np.sort(mean)
    power = f["mel"][mid]
    return Evidence(
        str(model["labels"][i]),
        float(top[-1] - top[-2]),
        float(np.median(f["period"][mid, 0])),
        float(np.median(1 - power.max(1) / (power.sum(1) + 1e-14))),
        float(np.mean(scores.argmax(1) == i)),
        float(np.max(f["db"])),
    )


def eligible(hint):
    return (
        hint.best in VOWELS
        and hint.margin >= 1.0
        and hint.periodic >= 0.5
        and hint.outside >= 0.37
        and hint.agreement >= 0.70
        and hint.peak_db >= -65.0
    )


def proposal(f, guard, model):
    n = len(f["db"])
    if guard != "low" or not 10 <= n <= SHORT:
        return None
    info = inspect(f, model)
    return info if eligible(info) else None


def rescue(f, guard, base, model):
    if base or guard != "low":
        return base, None
    hint = proposal(f, guard, model)
    if hint is None:
        return base, None
    return [(hint.best, 0, len(f["db"]))], hint
