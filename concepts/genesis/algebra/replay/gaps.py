"""A post-audit phase control. Never used to select a learned law."""

import numpy as np
from synth import fs01


def separate_clocks(lanes):
    """Keep the original FS01 envelope, residual and pitch bytes.

    Stop phase integration at each row with no encoded sinusoid. Copy
    only the new phase on sounding rows. Return a separate comparison.
    """
    original = fs01(lanes)
    rows = np.frombuffer(original, dtype="u1", offset=16).reshape(-1, 132)
    active = (rows[:, 2:96:4] > 0).any(1)
    rest = lanes["rest"]
    gated = fs01(dict(lanes, rest=~active))
    reset = np.frombuffer(gated, dtype="u1", offset=16).reshape(-1, 132)
    diff = (reset != rows) & active[:, None]
    if np.any(np.delete(diff, np.arange(3, 96, 4), axis=1)):
        raise ArithmeticError("A non-phase byte changed")
    out = rows.copy()
    out[active] = reset[active]
    audit = dict(
        missing=np.flatnonzero(~active & ~rest).tolist(),
        starts=np.flatnonzero(active & ~np.r_[False, active[:-1]]).tolist(),
        changed=np.flatnonzero(diff.any(1)).tolist(),
        atoms=int(diff.sum()),
    )
    return original[:16] + out.tobytes(), audit
