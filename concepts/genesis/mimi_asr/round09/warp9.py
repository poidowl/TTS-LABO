"""Estimate one spectral warp per recording using a fixed acoustic reference.

Compare the confidence of the R6 phone classifier under candidate shifts. Use
only labeled TRAINING *audio* for calibration (no alignments or phone labels
enter the fit here). The input waveform and its time axis are never modified.
"""

import argparse
import os
from functools import lru_cache
from pathlib import Path

import numpy as np
import quadratic
from features import load
from mimi_phones.dsp import ERB_CENTERS_HZ
from mixtures import project
from scipy.interpolate import CubicSpline
from scipy.special import log_softmax

RATES = (1.0, 0.96, 1.04, 0.92, 1.08, 0.88, 1.12)
MEL_HZ = 700 * np.expm1(np.linspace(np.log1p(50 / 700), np.log1p(7650 / 700), 34))[1:-1]
SIZE = 1024
SEED = 9125
MIN_ACTIVE = 20


def sites(hz, rate):
    """Sample the input at rate*f below 4.5 kHz. Taper to identity at 8 kHz."""
    if not np.isfinite(rate) or rate < 0.8 or rate > 1.2:
        raise ValueError("warp outside the supported range")
    return hz + (rate - 1) * hz * np.minimum(1.0, (8000 - hz) / 3500.0)


@lru_cache(maxsize=32)
def maps(rate):
    def coeff(hz):
        x = sites(hz, rate).clip(min=hz[0], max=hz[-1])
        matrix = CubicSpline(hz, np.eye(len(hz)), axis=0, bc_type="natural")(x).T
        matrix.setflags(write=False)
        return matrix

    return coeff(MEL_HZ), coeff(ERB_CENTERS_HZ)


def remap(f, rate):
    """Interpolate powers after compression, not dB values as linear power."""
    if rate == 1.0:
        return f
    mel, erb = maps(rate)
    m = (f["mel"] ** (1 / 15) @ mel).clip(0.0, None) ** 15
    sh = f["shape"] @ erb
    return {
        **f,
        "mel": m / max(m.mean(), 1e-10),
        "shape": sh - sh.mean(1, keepdims=True),
    }


def profile(f, pack, phone):
    """Two scores per candidate. Average over active frames of one utterance."""
    use = f["level"] > -24
    if use.sum() < MIN_ACTIVE:
        return None
    rows = []
    for r in RATES:
        u = project(remap(f, r), pack).astype("f")

        # Limit the memory used by explicit pairwise products on long clips.
        def logits(a):
            return quadratic.terms(a, int(phone["d"])) @ phone["W"] + phone["lp"]

        ll = log_softmax(
            np.concatenate([logits(u[i : i + 1024]) for i in range(0, len(u), 1024)]),
            axis=1,
        )
        peak = ll.max(1)
        concentration = (ll * np.exp(ll)).sum(1)
        rows.append((peak[use].mean(), concentration[use].mean()))
    values = np.array(rows)
    if not np.isfinite(values).all():
        raise ValueError("invalid acoustic profile")
    return values


def contrasts(values, reference, penalty=1.8):
    """Subtract the ordinary response to each warp measured on training data."""
    shape = (len(RATES), 2)
    if any(v.shape != shape or not np.isfinite(v).all() for v in (values, reference)):
        raise ValueError("missing or invalid warp profile")
    delta = values - reference
    return delta[:, 0] + 0.5 * delta[:, 1] - penalty * (np.asarray(RATES) - 1.0) ** 2


def choose(f, pack, phone, calibration):
    if not np.array_equal(calibration["rates"], RATES):
        raise ValueError("wrong warp coordinates")
    values = profile(f, pack, phone)
    if values is None:
        return 1.0
    scores = contrasts(values, calibration["reference"])
    return RATES[int(np.argmax(scores))]


def fit(work, extra):
    """Private training data from R4 and R6. No reference or evaluation file."""
    pack = load("large.npz")
    phone = load(work / "r6/phone.npz")
    paths = [Path("more") / f"{i}.npz" for i in range(2400)]
    paths += [extra / "features" / f"{i}.npz" for i in range(3261)]
    order = np.random.default_rng(SEED).permutation(len(paths))[:SIZE]
    rows = []
    for i in order:
        values = profile(load(paths[i]), pack, phone)
        if values is not None:
            rows.append(values)
    if len(rows) != SIZE:
        raise ValueError("incorrect calibration coverage")
    return {"reference": np.mean(rows, axis=0), "rates": np.asarray(RATES)}


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("extra", type=Path)
    args = parser.parse_args()
    dest = args.work / "r9/warp.npz"
    dest.parent.mkdir(parents=True, exist_ok=True)
    data = fit(args.work, args.extra)
    with dest.open("xb") as fp:
        np.savez(fp, **data)
    print(SIZE, "training utterances,", data["reference"].size, "calibration values")
