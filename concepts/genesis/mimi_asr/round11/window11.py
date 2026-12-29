"""Look 120 ms to either side. No text, labels or neighbor clips at inference."""

import numpy as np
import quadratic
from mixtures import project
from scipy.fft import dct
from scipy.ndimage import gaussian_filter1d
from vane.vane import measure

OFFSETS = (-12, -7, -4, -2, 0, 2, 4, 7, 12)
ACTIVE = -26
CORE = 29
DIM = 55
ORDER = 34
FLOOR = 0.018


def normalized(x, active):
    a = x[active] if active.any() else x
    return (x - a.mean(0)) / np.maximum(a.std(0), FLOOR)


def motion(power):
    # Smooth background on both sides. Relative change of the compressed bands.
    base = gaussian_filter1d(power, 12, axis=0)
    return dct((power - base) / (base + 0.04), norm="ortho", axis=1)[:, :16]


def vane_channels(mel):
    # Mask weak/unobserved points, supply validity separately. Neutral fill
    # 2.2 is an engineering setting, not a physical law about vowels.
    rank, ok = measure(mel)
    d = np.where(ok, rank, 2.2)
    smooth = gaussian_filter1d(d, 1.2)
    # Differentiate the smoothed trajectory by symmetric one-frame
    # differences. Constant input must give exactly zero at both orders.
    a = np.pad(smooth, 1, mode="edge")
    speed = (a[2:] - a[:-2]) / 2
    accel = (a[2:] - a[1:-1]) - (a[1:-1] - a[:-2])
    return np.column_stack([d - 2.2, smooth - 2.2, speed * 4, accel * 5, ok])


def channels(warped, large, include_rank=True):
    """All computations stay inside one recording, including centering and rank."""
    mel = np.asarray(warped["mel"], dtype="d")
    shape = np.asarray(warped["shape"])
    u = project(warped, large).astype("f")
    if (
        mel.shape != (len(u), 32)
        or shape.shape != (len(u), 24)
        or not len(u)
        or u.shape[1] < CORE
        or not np.isfinite(mel).all()
        or (mel < 0).any()
    ):
        raise ValueError("invalid mel or projected coordinates")
    power = mel ** (1 / 15)
    active = warped["level"] > ACTIVE
    cep = normalized(dct(power, axis=1, norm="ortho")[:, :22], active)
    shape = normalized(dct(shape, axis=1, norm="ortho")[:, 1:13], active)
    extra = [cep, shape]
    if include_rank:
        extra.append(vane_channels(mel))
    extra.append(motion(power))
    # Fixed storage precision, shared with the training cache.
    aux = np.column_stack(extra).astype("f").astype("e").astype("f")
    x = np.column_stack([u[:, :CORE], aux])
    if not np.isfinite(x).all():
        raise ValueError("invalid acoustic observation")
    return x


def window(x, ends, ids, offsets=OFFSETS):
    """Clamp, never pad with audio from other examples. ends begins with zero."""
    which = np.searchsorted(ends, ids, side="right")
    first = ends[which - 1]
    last = ends[which] - 1
    return np.column_stack(
        [x[np.maximum(first, np.minimum(last, ids + off))] for off in offsets]
    )


def check(pack, names, include_rank):
    d = (84 if include_rank else 79) * len(OFFSETS)
    k = len(names)
    z = 1 + DIM + ORDER * (ORDER + 1) // 2
    shapes = {
        "A": (d, DIM),
        "center": (d,),
        "phone": (z, k),
        "phase": (z, 3 * k),
        "p_prior": (k,),
        "s_prior": (3 * k,),
    }
    if (
        list(pack["labels"]) != list(names)
        or not np.array_equal(pack["offsets"], OFFSETS)
        or any(
            pack[k].shape != shape or not np.isfinite(pack[k]).all()
            for k, shape in shapes.items()
        )
    ):
        raise ValueError("wrong window geometry, parameter or label order")


def evaluate(x, pack):
    n = len(x)
    if not 1 <= n <= 3000 or x.shape[1] * len(OFFSETS) != len(pack["center"]):
        raise ValueError("acoustic window size mismatch")
    coords = (window(x, np.array([0, n]), np.arange(n)) - pack["center"]) @ pack["A"]
    h = quadratic.terms(coords, ORDER)
    p = h @ pack["phone"] + 0.8 * pack["p_prior"]
    s = h @ pack["phase"] + 0.8 * pack["s_prior"]
    return -0.85 * (p[:, :, None] + s.reshape(n, -1, 3))
