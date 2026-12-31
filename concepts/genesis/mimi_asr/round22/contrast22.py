"""Information preserved and erased by the *existing* R22 spectral observation.

All coordinates refer to cleaned log-Mel, before the blind warp.  They are
not a speaker ID, PCM, a learned model, or a second recognizer.  See CONTRAST.md.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np

if __package__:
    from . import dsp22 as dsp
else:
    import dsp22 as dsp


def log_cross_ratios(log_mel: np.ndarray) -> np.ndarray:
    """Adjacent time/frequency log cross-ratios. Invariant to arbitrary
    frame gains and a stationary band response in the log-power field.
    """
    return np.diff(np.diff(log_mel, axis=1), axis=0)


def observation(lam: float) -> np.ndarray:
    """X @ observation(lam) is the uncentered, warped DCT (row convention)."""
    return dsp.warp_mel_spectrum(np.eye(dsp.N_MELS), lam) @ dsp.DCT_MAT.T


def _basis(lam: float) -> tuple[np.ndarray, np.ndarray]:
    # The first 16 axes span the actual observation. Next is DC, then
    # seven orthogonal detail axes. Never invert the clamped warp itself.
    a = observation(lam)
    q, r = np.linalg.qr(np.column_stack((a, np.ones(dsp.N_MELS))), mode="complete")
    if np.linalg.matrix_rank(a) != dsp.N_CEP:
        raise ValueError("expected a full-column-rank R22 observation")
    if q[:, dsp.N_CEP].sum() < 0:
        q[:, dsp.N_CEP] *= -1
    return q, r[:dsp.N_CEP, :dsp.N_CEP]


def split_change(change: np.ndarray, p_sp: np.ndarray, lam: float) -> tuple[np.ndarray, np.ndarray]:
    """Return the nearest spectrally invisible change and its observable remainder.

    The speech field, chosen warp and non-spectral channels are held fixed.
    With strictly positive weights this is the unique weighted least-squares
    projection. Returned matrices are in the original Mel axes, also across warps.
    """
    q, _ = _basis(lam)
    u = q[:, :dsp.N_CEP]
    _, w = dsp.active_weights(p_sp, len(change))
    moving = change - w @ change
    seen = (moving @ u) @ u.T
    return change - seen, seen


def _solve(c: np.ndarray, m: np.ndarray, w: np.ndarray,
           original: np.ndarray | None = None, witness: np.ndarray | None = None):
    """Use both channels to recover one centered DCT trajectory.

    Z = B theta. One unknown scale ties all open CMVN entries together.
    Each saturated CMVN entry has its own unknown. Only open Motion rows
    and the zero-mean constraint are equalities. Store a coordinate only
    in their residual null space. Usually the matrix has just one column.
    """
    saturated = np.flatnonzero(np.abs(c) >= dsp.SPECTRAL_LIMIT)
    open_c = c.copy()
    open_c[saturated] = 0
    norm = np.linalg.norm(open_c)
    B = np.zeros((len(c), len(saturated) + int(norm > 0)))
    B[saturated, np.arange(len(saturated))] = 1.0
    if norm > 0:
        B[:, -1] = open_c / norm
    if B.shape[1] == 0:
        return np.zeros_like(c), np.empty(0)

    keep = np.abs(m) < dsp.SPECTRAL_LIMIT
    motion = 0.5 * (B - dsp.smooth_120ms_clamped(B))
    mat = np.vstack((w @ B, motion[keep]))
    rhs = np.r_[0.0, m[keep]]
    # Avoid a T-by-T SVD when there are many more equations than unknowns.
    u, s, vt = np.linalg.svd(mat, full_matrices=mat.shape[0] < mat.shape[1])
    rank = int(np.sum(s > np.finfo(float).eps * max(mat.shape) * max(1.0, s[0])))
    null = vt[rank:]
    if original is not None:
        witness = null @ (B.T @ original)  # B has orthonormal columns.
    if witness is None or len(witness) != len(null):
        raise ValueError("inconsistent clipping witness")
    theta = vt[:rank].T @ ((u[:, :rank].T @ rhs) / s[:rank]) + null.T @ witness
    return B @ theta, witness


@dataclass(frozen=True)
class Contrast:
    """An optional, in-memory complement to float64 feats_44 + p_sp + lambda."""

    lam: float
    mean: np.ndarray               # 24 original (unwarped) log-power means
    hidden: np.ndarray             # (T-1) x 8, omitted row follows from w
    ambiguity: tuple[np.ndarray, ...]  # extra coordinates if clipping loses rank

    @classmethod
    def capture(cls, x: np.ndarray, feats: np.ndarray, p_sp: np.ndarray, lam: float):
        _, w = dsp.active_weights(p_sp, len(x))
        q, r = _basis(lam)
        mean = w @ x
        rotating = (x - mean) @ q
        hidden = np.delete(rotating[:, dsp.N_CEP:], np.argmax(w), axis=0)
        z = rotating[:, :dsp.N_CEP] @ r
        ambiguity = tuple(
            _solve(feats[:, j], feats[:, j + dsp.N_CEP], w, original=z[:, j])[1]
            for j in range(dsp.N_CEP)
        )
        return cls(lam, mean, hidden, ambiguity)

    def invisible(self, p_sp: np.ndarray) -> np.ndarray:
        """Static spectrum + unobserved motion in *original* frequency axes."""
        _, w = dsp.active_weights(p_sp, len(self.hidden) + 1)
        q, _ = _basis(self.lam)
        pivot = int(np.argmax(w))
        row = -(np.delete(w, pivot) @ self.hidden) / w[pivot]
        detail = np.insert(self.hidden, pivot, row, axis=0)
        return self.mean + detail @ q[:, dsp.N_CEP:].T

    def recover(self, feats: np.ndarray, p_sp: np.ndarray) -> np.ndarray:
        """Recover the cleaned 24-band spectrum, not phase or PCM."""
        if len(feats) != len(self.hidden) + 1 or len(p_sp) != len(feats):
            raise ValueError("frame count mismatch")
        _, w = dsp.active_weights(p_sp, len(feats))
        q, r = _basis(self.lam)
        z = np.column_stack([
            _solve(feats[:, j], feats[:, j + dsp.N_CEP], w, witness=self.ambiguity[j])[0]
            for j in range(dsp.N_CEP)
        ])
        observable = np.linalg.solve(r.T, z.T).T @ q[:, :dsp.N_CEP].T
        return observable + self.invisible(p_sp)


def _quadratic(row, slope: np.ndarray, inside: float):
    """Coefficients in ascending powers on one interval of constant clamp state."""
    base, alpha, weight, offset = row.base, row.raw_alpha, row.weight, row.offset
    rate = slope @ dsp._TILT_BASIS / dsp._TILT_NORM2
    value = alpha + inside * rate
    if abs(value) >= dsp.TILT_LIMIT:
        alpha, rate = np.copysign(dsp.TILT_LIMIT, value), 0.0
    u, v = base - alpha * dsp._TILT_BASIS, slope - rate * dsp._TILT_BASIS
    u, v = u - u.mean(), v - v.mean()
    return np.array([np.mean(weight * u**2) + offset, 2 * np.mean(weight * u * v),
                     np.mean(weight * v**2)])


def _real_roots(poly):
    """Avoid cancellation at a small root. Zero polynomials need no subdivision."""
    c, b, a = map(float, poly)
    if a == 0:
        return () if b == 0 else (-c / b,)
    disc = b * b - 4 * a * c
    if disc < 0:
        return ()
    q = -0.5 * (b + np.copysign(np.sqrt(disc), b))
    return (0.0,) if q == 0 else (q / a, c / q)


def first_warp_exit(x: np.ndarray, v_core: np.ndarray, canon_mu: np.ndarray,
                    canon_std: np.ndarray, shift: np.ndarray) -> float | None:
    """First open change of winner on X(t) = X + t * shift, 0 <= t <= 1.

    Freeze the upstream field, but let R22 choose its warp again. Return
    the infimum of intervals where the initial warp loses, not the outcome
    of an isolated floating point tie. No monotonicity assumption.
    """
    shift = np.asarray(shift, dtype=np.float64)
    if shift.shape != (dsp.N_MELS,) or not np.all(np.isfinite(shift)):
        raise ValueError("expected one finite stationary 24-band shift")
    idx = np.flatnonzero(v_core >= dsp.CORE_MIN)
    if len(idx) < 4:
        return None  # blind warp disabled, lambda = 1
    w = v_core[idx]
    rows = list(dsp.vessel_grid(x[idx], w / w.sum(), canon_mu, canon_std))
    initial = min(range(len(rows)), key=lambda i: rows[i].score)
    slopes, breaks = [], []
    for row in rows:
        delta = dsp.warp_mel_spectrum(shift[None, :], row.lam)[0]
        delta -= delta.mean()
        rate = delta @ dsp._TILT_BASIS / dsp._TILT_NORM2
        breaks.append([] if rate == 0 else [
            t for side in (-dsp.TILT_LIMIT, dsp.TILT_LIMIT)
            if 0 < (t := (side - row.raw_alpha) / rate) < 1
        ])
        slopes.append(delta)

    end = 1.0
    for i, row in enumerate(rows):
        if i == initial:
            continue
        cuts = sorted({0.0, 1.0, *breaks[i], *breaks[initial]})
        for left, right in zip(cuts, cuts[1:]):
            if left >= end:
                break
            t = (left + right) / 2
            delta = (_quadratic(row, slopes[i], t)
                     - _quadratic(rows[initial], slopes[initial], t))
            roots = sorted({r for r in _real_roots(delta) if left < r < right})
            for lo, hi in zip([left] + roots, roots + [right]):
                mid = (lo + hi) / 2
                gap = delta[0] + mid * (delta[1] + mid * delta[2])
                if gap < 0 or (gap == 0 and i < initial):
                    end = min(end, lo)
                    break
    return None if end == 1.0 else float(end)
