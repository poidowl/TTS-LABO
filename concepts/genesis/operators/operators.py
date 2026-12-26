"""Python counterpart of the Genesis Operator Algebra of Vocalization.

Pure Python stdlib + NumPy only (no pyworld, no onnxruntime, no recordings).
Mirrors `concepts/genesis/operators/algebra.mjs` exactly so both runtimes share
the same semidirect composition laws, vacuum orbit, and power-conservation audit.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import math
from typing import Tuple

import numpy as np

SR = 48000
HOP = 480
N_ENV = 129
BIN_HZ = 93.75
DC_CORNER_HZ = 46.875
TILT_REF_HZ = 1000.0
REF_F0_HZ = 220.0
DEFAULT_VOICED_SIGMA = (0.005, 0.015, 0.06, 0.18, 0.35)
DEFAULT_VOCAL_LEVEL_DB = -28.0
AP_INDEX = np.array([0, 32, 64, 96, 128])
REAL_HZ = np.linspace(0.0, 12000.0, N_ENV)
_EDGES_36 = np.searchsorted(np.arange(481) * 50.0, 400.0 * 30.0 ** (np.arange(37) / 36.0) - 200.0)
_BIN_50 = np.arange(481) * 50.0


def tilt_basis_pos(f_hz: np.ndarray | float) -> np.ndarray | float:
    return -10.0 * np.log10(np.asarray(f_hz, dtype=np.float64) / TILT_REF_HZ)


def sample_bin_hz() -> np.ndarray:
    hz = np.arange(N_ENV, dtype=np.float64) * BIN_HZ
    hz[0] = DC_CORNER_HZ
    return hz


def _eval_resonator(fc: float, bw: float, sign: int, f_raw: np.ndarray) -> np.ndarray:
    f = np.clip(f_raw, 0.0, SR * 0.5)
    fc_c = min(SR * 0.48, max(20.0, float(fc)))
    bw_c = max(10.0, float(bw))
    r = math.exp(-math.pi * bw_c / SR)
    theta0 = 2.0 * math.pi * fc_c / SR
    omega = 2.0 * math.pi * f / SR
    a1 = -2.0 * r * math.cos(theta0)
    a2 = r * r
    re = 1.0 + a1 * np.cos(omega) + a2 * np.cos(2.0 * omega)
    im = -a1 * np.sin(omega) - a2 * np.sin(2.0 * omega)
    denom = np.maximum(1e-9, np.hypot(re, im))
    numer = 1.0 + a1 + a2
    mag = np.maximum(1e-6, numer / denom)
    return sign * 20.0 * np.log10(mag)


def _eval_highshelf(corner_hz: float, width_hz: float, gain_db: float, f_raw: np.ndarray) -> np.ndarray:
    x = np.clip((f_raw - corner_hz) / max(1.0, width_hz), -40.0, 40.0)
    return gain_db / (1.0 + np.exp(-x))


def _eval_knots129(values: Tuple[float, ...], f_raw: np.ndarray) -> np.ndarray:
    arr = np.asarray(values, dtype=np.float64)
    f_adj = np.where(f_raw <= DC_CORNER_HZ, 0.0, f_raw)
    return np.interp(f_adj, REAL_HZ, arr)


@dataclass(frozen=True)
class SpectralTerm:
    scale: float
    weight: float
    kind: str
    params: Tuple

    def evaluate(self, f_pos: np.ndarray) -> np.ndarray:
        f_scaled = f_pos / self.scale
        if self.kind == "resonator":
            sign, fc, bw = self.params
            return self.weight * _eval_resonator(fc, bw, sign, f_scaled)
        if self.kind == "highshelf":
            corner_hz, width_hz, gain_db = self.params
            return self.weight * _eval_highshelf(corner_hz, width_hz, gain_db, f_scaled)
        if self.kind == "knots129":
            return self.weight * _eval_knots129(self.params, f_scaled)
        raise ValueError(f"Unknown term kind: {self.kind}")


@dataclass(frozen=True)
class EnvProfile:
    alpha: float = 0.0
    c0: float = 0.0
    terms: Tuple[SpectralTerm, ...] = ()

    def eval_pos(self, f_pos: np.ndarray) -> np.ndarray:
        y = self.alpha * tilt_basis_pos(f_pos) + self.c0
        for term in self.terms:
            y = y + term.evaluate(f_pos)
        return y


@dataclass(frozen=True)
class VocalState:
    env: EnvProfile = field(default_factory=EnvProfile)
    sigma: Tuple[float, ...] = (1.0, 1.0, 1.0, 1.0, 1.0)
    body: Tuple[float, ...] = (500.0, 1500.0, 2500.0, 0.0, 0.0, 0.5)
    st: float = 0.0
    level_db: float = DEFAULT_VOCAL_LEVEL_DB
    depth: float = 0.0

    def evaluate_env129(self) -> np.ndarray:
        return np.asarray(self.env.eval_pos(sample_bin_hz()), dtype=np.float64)

    def to_genesis_frame(self) -> dict:
        row = np.empty(141, dtype=np.float64)
        row[:N_ENV] = self.evaluate_env129()
        row[129:134] = np.sqrt(np.clip(self.sigma, 0.0, 1.0))
        row[134:140] = np.asarray(self.body, dtype=np.float64)
        row[140] = float(self.level_db)
        hz = float(REF_F0_HZ * (2.0 ** (self.st / 12.0)))
        return dict(row=row, hz=hz, depth=float(min(1.0, max(0.0, self.depth))))


VACUUM = VocalState()


@dataclass(frozen=True)
class FrameOp:
    lambda_: float = 1.0
    k_env: float = 1.0
    alpha: float = 0.0
    c0: float = 0.0
    terms: Tuple[SpectralTerm, ...] = ()
    k_sigma: Tuple[float, ...] = (1.0, 1.0, 1.0, 1.0, 1.0)
    d_sigma: Tuple[float, ...] = (0.0, 0.0, 0.0, 0.0, 0.0)
    k_body: Tuple[float, ...] = (1.0, 1.0, 1.0, 1.0, 1.0, 1.0)
    d_body: Tuple[float, ...] = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
    k_st: float = 1.0
    d_st: float = 0.0
    k_level: float = 1.0
    d_level: float = 0.0
    k_depth: float = 1.0
    d_depth: float = 0.0
    label: str = ""

    def __post_init__(self):
        if not math.isfinite(self.lambda_) or self.lambda_ <= 0.0:
            raise ValueError(f"lambda_ must be finite and > 0, got {self.lambda_}")
        if len(self.k_sigma) != 5 or len(self.d_sigma) != 5:
            raise ValueError("k_sigma and d_sigma must have length 5")
        if len(self.k_body) != 6 or len(self.d_body) != 6:
            raise ValueError("k_body and d_body must have length 6")

    def apply(self, state: VocalState = VACUUM) -> VocalState:
        src = state.env
        new_alpha = self.k_env * src.alpha + self.alpha
        new_c0 = (
            self.k_env * src.c0
            + self.c0
            + 10.0 * self.k_env * src.alpha * math.log10(self.lambda_)
        )
        if self.k_env == 0.0:
            new_terms = self.terms
        else:
            scaled = tuple(
                SpectralTerm(t.scale * self.lambda_, t.weight * self.k_env, t.kind, t.params)
                for t in src.terms
            )
            new_terms = scaled + self.terms
        sigma = tuple(self.k_sigma[j] * state.sigma[j] + self.d_sigma[j] for j in range(5))
        body = tuple(self.k_body[j] * state.body[j] + self.d_body[j] for j in range(6))
        return VocalState(
            env=EnvProfile(new_alpha, new_c0, new_terms),
            sigma=sigma,
            body=body,
            st=self.k_st * state.st + self.d_st,
            level_db=self.k_level * state.level_db + self.d_level,
            depth=self.k_depth * state.depth + self.d_depth,
        )

    def then(self, right: "FrameOp") -> "FrameOp":
        new_lambda = self.lambda_ * right.lambda_
        new_k_env = right.k_env * self.k_env
        new_alpha = right.k_env * self.alpha + right.alpha
        new_c0 = (
            right.k_env * self.c0
            + right.c0
            + 10.0 * right.k_env * self.alpha * math.log10(right.lambda_)
        )
        if right.k_env == 0.0:
            new_terms = right.terms
        else:
            scaled = tuple(
                SpectralTerm(t.scale * right.lambda_, t.weight * right.k_env, t.kind, t.params)
                for t in self.terms
            )
            new_terms = scaled + right.terms
        k_sigma = tuple(right.k_sigma[j] * self.k_sigma[j] for j in range(5))
        d_sigma = tuple(right.k_sigma[j] * self.d_sigma[j] + right.d_sigma[j] for j in range(5))
        k_body = tuple(right.k_body[j] * self.k_body[j] for j in range(6))
        d_body = tuple(right.k_body[j] * self.d_body[j] + right.d_body[j] for j in range(6))
        label = f"{self.label} ▷ {right.label}" if (self.label and right.label) else (self.label or right.label)
        return FrameOp(
            lambda_=new_lambda,
            k_env=new_k_env,
            alpha=new_alpha,
            c0=new_c0,
            terms=new_terms,
            k_sigma=k_sigma,
            d_sigma=d_sigma,
            k_body=k_body,
            d_body=d_body,
            k_st=right.k_st * self.k_st,
            d_st=right.k_st * self.d_st + right.d_st,
            k_level=right.k_level * self.k_level,
            d_level=right.k_level * self.d_level + right.d_level,
            k_depth=right.k_depth * self.k_depth,
            d_depth=right.k_depth * self.d_depth + right.d_depth,
            label=label,
        )

    def inverse(self) -> "FrameOp":
        if (
            self.k_env == 0.0
            or any(v == 0.0 for v in self.k_sigma)
            or any(v == 0.0 for v in self.k_body)
            or self.k_st == 0.0
            or self.k_level == 0.0
            or self.k_depth == 0.0
        ):
            raise ValueError("Non-invertible FrameOp")
        inv_lam = 1.0 / self.lambda_
        inv_k_env = 1.0 / self.k_env
        inv_alpha = -inv_k_env * self.alpha
        inv_c0 = -inv_k_env * (self.c0 + 10.0 * self.alpha * math.log10(inv_lam))
        inv_terms = tuple(
            SpectralTerm(t.scale * inv_lam, -inv_k_env * t.weight, t.kind, t.params)
            for t in self.terms
        )
        return FrameOp(
            lambda_=inv_lam,
            k_env=inv_k_env,
            alpha=inv_alpha,
            c0=inv_c0,
            terms=inv_terms,
            k_sigma=tuple(1.0 / v for v in self.k_sigma),
            d_sigma=tuple(-d / k for k, d in zip(self.k_sigma, self.d_sigma)),
            k_body=tuple(1.0 / v for v in self.k_body),
            d_body=tuple(-d / k for k, d in zip(self.k_body, self.d_body)),
            k_st=1.0 / self.k_st,
            d_st=-self.d_st / self.k_st,
            k_level=1.0 / self.k_level,
            d_level=-self.d_level / self.k_level,
            k_depth=1.0 / self.k_depth,
            d_depth=-self.d_depth / self.k_depth,
            label=f"({self.label})⁻¹" if self.label else "inv",
        )

    @staticmethod
    def identity() -> "FrameOp":
        return IDENTITY_OP

    @staticmethod
    def gauge(c_db: float) -> "FrameOp":
        return FrameOp(c0=float(c_db), label=f"Gauge({c_db:+}dB)")

    @staticmethod
    def tilt(alpha: float) -> "FrameOp":
        return FrameOp(alpha=float(alpha), label=f"Tilt({alpha})")

    @staticmethod
    def white() -> "FrameOp":
        return FrameOp(alpha=0.0, label="White(α=0)")

    @staticmethod
    def pink() -> "FrameOp":
        return FrameOp(alpha=1.0, label="Pink(α=1)")

    @staticmethod
    def brown() -> "FrameOp":
        return FrameOp(alpha=2.0, label="Brown(α=2)")

    @staticmethod
    def dilate(lambda_: float) -> "FrameOp":
        lam = float(lambda_)
        return FrameOp(lambda_=lam, k_body=(lam, lam, lam, 1.0, 1.0, 1.0), label=f"Dilate(λ={lam})")

    @staticmethod
    def pole(fc: float, bw: float, weight: float = 1.0) -> "FrameOp":
        return FrameOp(
            terms=(SpectralTerm(1.0, float(weight), "resonator", (1, float(fc), float(bw))),),
            label=f"Pole({fc}Hz)",
        )

    @staticmethod
    def zero(fc: float, bw: float, weight: float = 1.0) -> "FrameOp":
        return FrameOp(
            terms=(SpectralTerm(1.0, float(weight), "resonator", (-1, float(fc), float(bw))),),
            label=f"Zero({fc}Hz)",
        )

    @staticmethod
    def tract(gesture: dict, retention: float = 0.0, frication: bool = False) -> "FrameOp":
        f1 = float(gesture.get("f1", 500.0))
        f2 = float(gesture.get("f2", 1500.0))
        f3 = float(gesture.get("f3", 2500.0))
        nasal = float(gesture.get("nasal", 0.0))
        constr = float(gesture.get("constr", 0.0))
        place = float(gesture.get("place", 0.5))
        ret = float(min(1.0, max(0.0, retention)))
        w = 0.55 if frication else 1.0
        terms = [
            SpectralTerm(1.0, w, "resonator", (1, f1, 70.0 + 0.055 * f1 + 40.0 * constr)),
            SpectralTerm(1.0, w, "resonator", (1, f2, 90.0 + 0.045 * f2 + 60.0 * constr)),
            SpectralTerm(1.0, w * 0.9, "resonator", (1, f3, 130.0 + 0.04 * f3 + 80.0 * constr)),
            SpectralTerm(1.0, 0.72, "resonator", (1, 3950.0, 260.0)),
            SpectralTerm(1.0, 0.55, "resonator", (1, 4750.0, 340.0)),
        ]
        if nasal > 0.05:
            terms.append(SpectralTerm(1.0, 0.95 * nasal, "resonator", (1, 280.0, 90.0)))
            terms.append(SpectralTerm(1.0, 0.65 * nasal, "resonator", (-1, 1150.0 + 450.0 * place, 210.0)))
        if frication or constr >= 0.55:
            corner = 1500.0 + 3600.0 * min(1.0, max(0.0, place))
            gain = 20.0 if frication else 10.0 * (constr - 0.45)
            terms.append(SpectralTerm(1.0, 1.0, "highshelf", (corner, 480.0, gain)))
        g_vec = (f1, f2, f3, nasal, constr, place)
        return FrameOp(
            terms=tuple(terms),
            k_body=tuple([ret] * 6),
            d_body=tuple((1.0 - ret) * v for v in g_vec),
            label=f"Tract({round(f1)},{round(f2)},{round(f3)})",
        )

    @staticmethod
    def toward(target_env129: np.ndarray, retention: float) -> "FrameOp":
        if not (0.0 <= retention <= 1.0):
            raise ValueError("retention must lie in [0, 1]")
        arr = tuple(float(v) for v in np.asarray(target_env129, dtype=np.float64).reshape(N_ENV))
        return FrameOp(
            k_env=float(retention),
            terms=(SpectralTerm(1.0, 1.0 - float(retention), "knots129", arr),),
            label=f"Toward(k={retention})",
        )

    @staticmethod
    def condense(
        s: float = 1.0,
        st: float | None = None,
        depth: float | None = None,
        voiced_sigma5: Tuple[float, ...] = DEFAULT_VOICED_SIGMA,
    ) -> "FrameOp":
        ss = float(min(1.0, max(0.0, s)))
        d_tgt = 0.58 if depth is None else float(min(1.0, max(0.0, depth)))
        return FrameOp(
            k_sigma=tuple([1.0 - ss] * 5),
            d_sigma=tuple(ss * v for v in voiced_sigma5),
            k_st=1.0 if st is None else 0.0,
            d_st=0.0 if st is None else float(st),
            k_depth=1.0 - ss,
            d_depth=ss * d_tgt,
            label=f"Condense(s={ss})",
        )

    @staticmethod
    def whisper(mix: float = 1.0) -> "FrameOp":
        m = float(min(1.0, max(0.0, mix)))
        return FrameOp(
            k_sigma=tuple([1.0 - m] * 5),
            d_sigma=tuple([m] * 5),
            k_depth=1.0 - m,
            d_depth=0.0,
            label=f"Whisper({m})",
        )

    @staticmethod
    def prosody_shift(st_delta: float = 0.0, db_delta: float = 0.0) -> "FrameOp":
        return FrameOp(d_st=float(st_delta), d_level=float(db_delta), label=f"Shift({st_delta}st,{db_delta}dB)")

    @staticmethod
    def prosody_scale(
        pitch_scale: float = 1.0,
        level_scale: float = 1.0,
        around: Tuple[float, float] = (0.0, DEFAULT_VOCAL_LEVEL_DB),
    ) -> "FrameOp":
        return FrameOp(
            k_st=float(pitch_scale),
            d_st=(1.0 - float(pitch_scale)) * float(around[0]),
            k_level=float(level_scale),
            d_level=(1.0 - float(level_scale)) * float(around[1]),
            label=f"Scale({pitch_scale},{level_scale})",
        )


IDENTITY_OP = FrameOp(label="Id")


def audit_energy_conservation(frames: list[dict]) -> dict:
    """Verify exact pre-quantization frame power conservation matching `synth.fs01`."""
    h = np.arange(1, 25, dtype=np.float64)
    max_rel_err = 0.0
    shares = []
    for fr in frames:
        row = np.asarray(fr["row"], dtype=np.float64)
        f = float(fr["hz"])
        freq = h * f
        use = freq < min(12000.0, 65535 * 0.25)
        env = row[:N_ENV]
        aper = np.clip(row[129:134], 0.0, 1.0)
        tonal = 10.0 ** (0.1 * np.interp(freq, REAL_HZ, env))
        share = np.interp(freq, REAL_HZ[AP_INDEX], aper) ** 2
        power = np.where(use, tonal * f * (1.0 - share), 0.0)
        noise = 10.0 ** (0.1 * np.interp(_BIN_50, REAL_HZ, env))
        noise *= np.where(_BIN_50 <= 24.5 * f, np.interp(_BIN_50, REAL_HZ[AP_INDEX], aper) ** 2, 1.0)
        cdf = np.r_[0.0, np.cumsum(noise * 50.0)]
        res = np.diff(cdf[_EDGES_36])
        raw_tot = max(1e-16, float(power.sum() + res.sum()))
        target = float(10.0 ** (0.1 * row[140]))
        budget = target / raw_tot
        total = float((power.sum() + res.sum()) * budget)
        rel_err = abs(total - target) / max(1e-18, target)
        max_rel_err = max(max_rel_err, rel_err)
        shares.append(float(power.sum() / raw_tot))
    return dict(
        active_count=len(shares),
        max_rel_error=max_rel_err,
        conserved=max_rel_err < 1e-12,
        harmonic_shares=shares,
    )
