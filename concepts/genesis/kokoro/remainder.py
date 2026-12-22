"""A complete coordinate chart for a *measured* pair of 13-knot curves.

The four interpretable contrasts form an oblique projection, not a least
squares fit. The other 22 coordinates record its exact remainder for
inspection. No residual is shipped to, or read by, the speech controller.
"""

import numpy as np
from scale import coordinates

HIDDEN = (0, 6, 12)
FREE = tuple(i for i in range(13) if i not in HIDDEN)
LEVEL = tuple(i for i in range(13) if i != 6)


def broad(q):
    x = np.arange(-6, 7, dtype=float)
    return np.column_stack(
        [
            q["height"] + q["slope"] * x / 10 + q["bow"] * (14 - x * x) / 25,
            np.full(13, q["level"]),
        ]
    )


def write(delta):
    delta = np.asarray(delta, dtype=float)
    if delta.shape != (13, 2) or not np.isfinite(delta).all():
        raise ValueError("Expected a finite 13 by 2 contour")
    q = coordinates(delta)
    r = delta - broad(q)
    return dict(wide=q, fine_pitch=r[FREE, 0].tolist(), fine_level=r[LEVEL, 1].tolist())


def read(code):
    p, g = np.asarray(code["fine_pitch"]), np.asarray(code["fine_level"])
    if p.shape != (10,) or g.shape != (12,):
        raise ValueError("Expected ten pitch and twelve level coordinates")
    local = np.zeros((13, 2))
    local[FREE, 0], local[LEVEL, 1] = p, g
    # Three zero contrasts imply equal sums in 0..2, 5..7, and 10..12.
    # Their common value cancels the four remaining samples.
    z = local[:, 0]
    same = -float(z[3] + z[4] + z[8] + z[9]) / 3
    for a, missing in zip((0, 5, 10), HIDDEN, strict=True):
        z[missing] = same - sum(z[a : a + 3])
    local[6, 1] = -sum(g)
    result = broad(code["wide"]) + local
    if result.shape != (13, 2) or not np.isfinite(result).all():
        raise ValueError("Invalid curve coordinates")
    return result


def audit(delta):
    code = write(delta)
    result = read(code)
    error = np.abs(delta - broad(code["wide"]))
    return dict(
        code=code,
        knots=delta.tolist(),
        fine_mean_abs=error.mean(axis=0).tolist(),
        fine_max=error.max(axis=0).tolist(),
        reconstructed_max=np.abs(result - delta).max(axis=0).tolist(),
    )
