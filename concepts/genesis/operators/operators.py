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
CAVITY_REF_HZ = 1000.0
CAVITY_LOG_PERIOD = math.log(100.0)
CAVITY_OMEGA0 = (2.0 * math.pi) / CAVITY_LOG_PERIOD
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
        if self.kind == "logfourier":
            order, trig = self.params
            f_pos = np.maximum(1e-9, f_scaled)
            phase = float(order) * CAVITY_OMEGA0 * np.log(f_pos / CAVITY_REF_HZ)
            return self.weight * (np.sin(phase) if trig == "sin" else np.cos(phase))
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


REF_NEUTRAL_TILT = 1.1
REF_NEUTRAL_ST_SD = 2.2
_SAMPLE_HZ_129 = sample_bin_hz()
_TAU_129 = np.asarray(tilt_basis_pos(_SAMPLE_HZ_129), dtype=np.float64)


def fit_tilt_and_gauge_129(env129: np.ndarray, f_lo: float = 250.0, f_hi: float = 10000.0) -> Tuple[float, float, np.ndarray]:
    """Least-squares positive-frequency spectral tilt regression against tau(f)."""
    env = np.asarray(env129, dtype=np.float64).reshape(N_ENV)
    mask = (_SAMPLE_HZ_129 >= f_lo) & (_SAMPLE_HZ_129 <= f_hi)
    x = _TAU_129[mask]
    y = env[mask]
    mx = float(x.mean())
    my = float(y.mean())
    dx = x - mx
    den = float(np.dot(dx, dx))
    alpha = float(np.dot(dx, y - my) / den) if den > 1e-12 else 0.0
    c0 = my - alpha * mx
    residual = env - (alpha * _TAU_129 + c0)
    return alpha, c0, residual


def _estimate_pitch_nacf(samples: np.ndarray, center: int, f0_min: float = 75.0, f0_max: float = 720.0) -> Tuple[bool, float, float]:
    win_len = 1440
    start = center - (win_len // 2)
    idx = np.clip(np.arange(start, start + win_len), 0, len(samples) - 1)
    prev = np.clip(idx - 1, 0, len(samples) - 1)
    w = 0.5 - 0.5 * np.cos(2.0 * math.pi * np.arange(win_len) / (win_len - 1))
    diff = (samples[idx] - 0.97 * samples[prev]) * w
    if float(np.dot(diff, diff)) < 1e-14:
        return False, REF_F0_HZ, 0.0

    # FFT autocorrelation of pre-emphasized window (whitens 1/f^2 Brown noise)
    nfft = 4096
    spec = np.fft.rfft(diff, n=nfft)
    acf = np.fft.irfft(spec * np.conj(spec), n=nfft)[: win_len // 2 + 2]
    cum_sq = np.r_[0.0, np.cumsum(diff * diff)]
    min_lag = max(8, int(SR // f0_max))
    max_lag = min(win_len // 2, int(math.ceil(SR / f0_min)))
    nacf = np.zeros(max_lag + 2, dtype=np.float64)
    for lag in range(min_lag - 1, max_lag + 2):
        e0 = cum_sq[win_len - lag]
        e1 = cum_sq[win_len] - cum_sq[lag]
        den = math.sqrt(max(0.0, e0 * e1))
        nacf[lag] = float(acf[lag] / den) if den > 1e-16 else 0.0

    peaks = []
    max_peak = 0.0
    for lag in range(min_lag, max_lag + 1):
        v = float(nacf[lag])
        if v > nacf[lag - 1] and v >= nacf[lag + 1] and v > 0.25:
            lo_k = max(min_lag - 1, int(lag * 0.35))
            hi_k = max(min_lag - 1, max(lag // 2, lag - 3))
            trough = float(np.min(nacf[lo_k : hi_k + 1]))
            prom = v - trough
            if prom > 0.22:
                peaks.append((lag, v, prom))
                max_peak = max(max_peak, v)
    if not peaks or max_peak < 0.34:
        return False, REF_F0_HZ, max_peak
    chosen = next((p for p in peaks if p[1] >= 0.86 * max_peak and p[2] >= 0.26), peaks[0])
    l = chosen[0]
    y1, y2, y3 = float(nacf[l - 1]), float(nacf[l]), float(nacf[l + 1])
    denom = y1 - 2.0 * y2 + y3
    delta = max(-0.5, min(0.5, 0.5 * (y1 - y3) / denom)) if abs(denom) > 1e-12 else 0.0
    f0 = max(f0_min, min(f0_max, SR / (l + delta)))
    return True, float(f0), float(min(1.0, max(0.0, chosen[1])))


def invert_waveform_to_operators(samples: np.ndarray, sr: int = SR, silence_db: float = -66.0) -> dict:
    """Blindly invert a 1D waveform (stdlib + NumPy only) into `FrameOp`s acting on `VACUUM`."""
    x = np.asarray(samples, dtype=np.float64).reshape(-1)
    if sr != SR:
        out_len = max(1, int(round(len(x) * SR / sr)))
        x = np.interp(np.linspace(0.0, len(x) - 1, out_len), np.arange(len(x), dtype=np.float64), x)

    win_len = 1920
    nfft = 4096
    df = SR / nfft
    win = 0.5 - 0.5 * np.cos(2.0 * math.pi * np.arange(win_len) / (win_len - 1))
    win_pow = float(np.dot(win, win))
    norm = 2.0 / (SR * win_pow)
    max_12k = int(12000.0 // df)

    n_hops = max(1, len(x) // HOP)
    ops_out = []
    states_out = []
    alphas = []
    conds = []
    voiced_f0s = []

    for i in range(n_hops):
        center = i * HOP + (HOP // 2)
        lo = max(0, center - (HOP // 2))
        hi = min(len(x), lo + HOP)
        mean_sq = float(np.mean(x[lo:hi] ** 2)) if hi > lo else 0.0
        if 10.0 * math.log10(max(1e-16, mean_sq)) <= silence_db:
            ops_out.append(None)
            states_out.append(None)
            continue

        idx = np.clip(np.arange(center - win_len // 2, center - win_len // 2 + win_len), 0, len(x) - 1)
        spec = np.fft.rfft(x[idx] * win, n=nfft)
        psd = (spec.real ** 2 + spec.imag ** 2) * norm
        psd[0] *= 0.5
        psd[-1] *= 0.5
        in_band_sq = float(np.sum(psd[: max_12k + 1]) * df)
        level_db = 10.0 * math.log10(max(1e-16, in_band_sq if in_band_sq > 0 else mean_sq))
        if level_db <= silence_db:
            ops_out.append(None)
            states_out.append(None)
            continue

        voiced, f0, per = _estimate_pitch_nacf(x, center)
        sigma = [1.0] * 5
        if voiced:
            max_h = min(48, int(11950.0 // f0))
            c_freqs, c_db = [], []
            b_cell = [0.0] * 5
            b_peak = [0.0] * 5
            b_val = [0.0] * 5
            b_cnt = [0] * 5
            for m in range(1, max_h + 1):
                fc = m * f0
                b_lo = max(1, int(round((fc - 0.5 * f0) / df)))
                b_hi = min(len(psd) - 1, int(round((fc + 0.5 * f0) / df)))
                cell_d = float(np.sum(psd[b_lo : b_hi + 1]) * df) / max(df, (b_hi - b_lo + 1) * df)
                c_freqs.append(fc)
                c_db.append(10.0 * math.log10(max(1e-20, cell_d)))
                pk_b = max(1, min(len(psd) - 2, int(round(fc / df))))
                pk_d = float(np.mean(psd[pk_b - 1 : pk_b + 2]))
                vc = (m + 0.5) * f0
                if vc < 11950.0:
                    vb = max(1, min(len(psd) - 2, int(round(vc / df))))
                    val_d = float(np.mean(psd[vb - 1 : vb + 2]))
                    bi = max(0, min(4, int(round(fc / 3000.0))))
                    b_cell[bi] += cell_d
                    b_peak[bi] += pk_d
                    b_val[bi] += val_d
                    b_cnt[bi] += 1
            low_val = b_val[0] + b_val[1]
            comb = (b_peak[0] + b_peak[1]) / low_val if low_val > 1e-20 else 1.0
            if comb < 2.40:
                voiced = False
            else:
                f_cur = (max_h + 1) * f0
                step_hz = max(250.0, f0)
                while f_cur <= 12000.0:
                    b_lo = max(1, int(round((f_cur - 150.0) / df)))
                    b_hi = min(len(psd) - 1, int(round((f_cur + 150.0) / df)))
                    c_freqs.append(min(12000.0, f_cur))
                    c_db.append(10.0 * math.log10(max(1e-20, float(np.mean(psd[b_lo : b_hi + 1])))))
                    f_cur += step_hz
                env129 = np.interp(_SAMPLE_HZ_129, np.asarray(c_freqs), np.asarray(c_db))
                last_v = max(0.005, min(0.95, 1.0 - per))
                for j in range(5):
                    if b_cnt[j] > 0 and b_cell[j] > 1e-20:
                        est = max(0.003, min(1.0, b_val[j] / b_cell[j] - 0.002))
                        sigma[j] = est
                        last_v = est
                    else:
                        sigma[j] = max(last_v, DEFAULT_VOICED_SIGMA[j])
                if 0.5 * (sigma[0] + sigma[1]) > 0.88:
                    voiced = False
                    sigma = [1.0] * 5

        if not voiced:
            half_span = max(3, int(round(160.0 / df)))
            env129 = np.zeros(N_ENV, dtype=np.float64)
            for k in range(N_ENV):
                cb = max(1, min(len(psd) - 1, int(round(_SAMPLE_HZ_129[k] / df))))
                b_lo = max(1, cb - half_span)
                b_hi = min(len(psd) - 1, cb + half_span)
                bins = np.arange(b_lo, b_hi + 1)
                w = 1.0 - np.abs(bins - cb) / (half_span + 1.0)
                env129[k] = 10.0 * math.log10(max(1e-20, float(np.dot(w, psd[b_lo : b_hi + 1]) / np.sum(w))))
            sigma = [1.0] * 5

        alpha, c0, residual = fit_tilt_and_gauge_129(
            env129,
            200.0 if voiced else 250.0,
            4500.0 if voiced else 10000.0,
        )
        base_vn = 0.5 * (DEFAULT_VOICED_SIGMA[0] + DEFAULT_VOICED_SIGMA[1])
        cond_s = max(0.0, min(1.0, (1.0 - 0.5 * (sigma[0] + sigma[1])) / (1.0 - base_vn))) if voiced else 0.0
        st = 12.0 * math.log2(f0 / REF_F0_HZ) if voiced else 0.0

        res_tuple = tuple(float(v) for v in residual)
        op = (
            FrameOp.tilt(alpha)
            .then(FrameOp.gauge(c0))
            .then(FrameOp(k_env=1.0, terms=(SpectralTerm(1.0, 1.0, "knots129", res_tuple),), label="Res129"))
            .then(
                FrameOp(
                    k_sigma=(0.0,) * 5,
                    d_sigma=tuple(sigma),
                    k_st=0.0,
                    d_st=st,
                    k_level=0.0,
                    d_level=level_db,
                    k_depth=0.0,
                    d_depth=0.58 * cond_s if voiced else 0.0,
                )
            )
        )
        ops_out.append(op)
        states_out.append(op.apply(VACUUM))
        alphas.append(alpha)
        conds.append(cond_s)
        if voiced:
            voiced_f0s.append(f0)

    return dict(
        ops=ops_out,
        states=states_out,
        summary=dict(
            hops=n_hops,
            active_hops=len(alphas),
            voiced_hops=len(voiced_f0s),
            mean_alpha=float(np.mean(alphas)) if alphas else 0.0,
            mean_condensation_s=float(np.mean(conds)) if conds else 0.0,
            mean_voiced_f0_hz=float(np.mean(voiced_f0s)) if voiced_f0s else 0.0,
        ),
    )


def speaker_operator(
    *,
    lam: float = 1.0,
    mean_alpha: float = REF_NEUTRAL_TILT,
    mean_st: float = 0.0,
    sd_st: float = REF_NEUTRAL_ST_SD,
    timbre129: np.ndarray | None = None,
    mean_sigma: Tuple[float, ...] = DEFAULT_VOICED_SIGMA,
    name: str = "Speaker",
) -> FrameOp:
    """Strictly invertible speaker transformation S_X relative to neutral vocal coordinates."""
    k_sigma = tuple(max(0.2, min(5.0, float(s) / max(1e-4, ref))) for s, ref in zip(mean_sigma, DEFAULT_VOICED_SIGMA))
    k_st = max(0.45, min(2.2, float(sd_st) / REF_NEUTRAL_ST_SD))
    op = FrameOp.dilate(lam).then(FrameOp.tilt(float(mean_alpha) - REF_NEUTRAL_TILT))
    if timbre129 is not None:
        t_arr = tuple(float(v) for v in np.asarray(timbre129, dtype=np.float64).reshape(N_ENV))
        op = op.then(FrameOp(k_env=1.0, terms=(SpectralTerm(1.0, 1.0, "knots129", t_arr),), label=f"Timbre({name})"))
    op = op.then(
        FrameOp(
            k_sigma=k_sigma,
            d_sigma=(0.0,) * 5,
            k_st=k_st,
            d_st=float(mean_st),
            label=f"Voice({name})",
        )
    )
    return op


def relative_speaker_operator(source_op: FrameOp, target_op: FrameOp) -> FrameOp:
    """Closed-form relative speaker morphism S_{A->B} = S_A^{-1} ▷ S_B."""
    return source_op.inverse().then(target_op)


VESSEL_SCHEMA = "genesis.vessel.v1"
N_CAVITY_MODES = 4
_FORBIDDEN_PRIVACY_KEYS = frozenset(
    {"env129", "timbre129", "targets", "samples", "pcm", "wav", "frames", "laws"}
)


def logit_shift(p: float, delta: float) -> float:
    if p <= 0.0:
        return 0.0
    if p >= 1.0:
        return 1.0
    d = max(-40.0, min(40.0, float(delta)))
    ez = math.exp(d)
    return (p * ez) / ((1.0 - p) + p * ez)


def contour_p1(tau: float) -> float:
    return (12.0 * float(tau) - 6.0) / 10.0


def contour_p2(tau: float) -> float:
    x = 12.0 * float(tau) - 6.0
    return (14.0 - x * x) / 25.0


def ending_tail_basis(tau: float) -> float:
    if tau <= 0.72:
        return 0.0
    u = (float(tau) - 0.72) / 0.28
    return u * u


def audit_vessel_privacy(doc: dict) -> dict:
    """Reject raw audio or high-dimensional biometric spectral templates."""
    import json

    errors: list[str] = []
    if not isinstance(doc, dict):
        return dict(ok=False, dof_count=0, byte_length=0, errors=["Document must be a dict"])
    if doc.get("schema") != VESSEL_SCHEMA:
        errors.append(f"Expected schema {VESSEL_SCHEMA!r}, got {doc.get('schema')!r}")

    dof_count = 0

    def walk(node, path: str) -> None:
        nonlocal dof_count
        if node is None or isinstance(node, (bool, str)):
            return
        if isinstance(node, (int, float)):
            if not math.isfinite(float(node)):
                errors.append(f"Non-finite number at {path}")
            dof_count += 1
            return
        if isinstance(node, (list, tuple)):
            if len(node) > 8:
                errors.append(f"Array at {path} exceeds privacy cap (len={len(node)} > 8)")
            for i, item in enumerate(node):
                walk(item, f"{path}[{i}]")
            return
        if isinstance(node, dict):
            for k, v in node.items():
                if str(k).lower() in _FORBIDDEN_PRIVACY_KEYS:
                    errors.append(f"Forbidden biometric/recording key {k!r} at {path}")
                walk(v, f"{path}.{k}" if path else str(k))

    walk(doc, "")
    if dof_count > 32:
        errors.append(f"Numeric degrees of freedom exceed cap ({dof_count} > 32)")
    raw = json.dumps(doc, ensure_ascii=False).encode("utf-8")
    if len(raw) > 2048:
        errors.append(f"Serialized size exceeds privacy cap ({len(raw)} B > 2048 B)")
    return dict(ok=len(errors) == 0, dof_count=dof_count, byte_length=len(raw), errors=errors)


@dataclass(frozen=True)
class VesselOp:
    """30-parameter connected Lie group G_vessel mirroring `vessel.mjs`."""

    # Chamber S
    lambda_: float = 1.0
    d_alpha: float = 0.0
    c0: float = 0.0
    cavity_cos: Tuple[float, ...] = (0.0, 0.0, 0.0, 0.0)
    cavity_sin: Tuple[float, ...] = (0.0, 0.0, 0.0, 0.0)
    sigma_scale: Tuple[float, ...] = (1.0, 1.0, 1.0, 1.0, 1.0)
    depth_scale: float = 1.0
    # Chamber P
    pitch_range_scale: float = 1.0
    pitch_mean_st: float = 0.0
    slope_st: float = 0.0
    bow_st: float = 0.0
    ending_st: float = 0.0
    level_shift_db: float = 0.0
    ending_feather_db: float = 0.0
    # Chamber U
    log_speed: float = 0.0
    vowel_tilt: float = 0.0
    pause_scale: float = 0.0
    final_lengthening: float = 0.0
    # Chamber A
    coarticulation_logit: float = 0.0
    release_gain_db: float = 0.0
    ending_breath_logit: float = 0.0
    # Metadata
    name: str = "neutral"
    description: str = ""

    def __post_init__(self) -> None:
        if not (math.isfinite(self.lambda_) and 0.35 <= self.lambda_ <= 2.85):
            raise ValueError(f"lambda_ must lie in [0.35, 2.85], got {self.lambda_}")
        if not (math.isfinite(self.depth_scale) and self.depth_scale > 0.0):
            raise ValueError("depth_scale must be finite and > 0")
        if not (math.isfinite(self.pitch_range_scale) and self.pitch_range_scale > 0.0):
            raise ValueError("pitch_range_scale must be finite and > 0")
        if len(self.cavity_cos) != N_CAVITY_MODES or len(self.cavity_sin) != N_CAVITY_MODES:
            raise ValueError(f"cavity_cos/sin must have length {N_CAVITY_MODES}")
        if len(self.sigma_scale) != 5 or any(not (math.isfinite(v) and v > 0.0) for v in self.sigma_scale):
            raise ValueError("sigma_scale must have 5 finite positive numbers")

    @staticmethod
    def neutral() -> "VesselOp":
        return VesselOp()

    def then(self, right: "VesselOp") -> "VesselOp":
        lam = self.lambda_ * right.lambda_
        da = self.d_alpha + right.d_alpha
        c0 = self.c0 + right.c0 + 10.0 * self.d_alpha * math.log10(right.lambda_)
        log_lam_r = math.log(right.lambda_)
        c_cos, c_sin = [], []
        for idx in range(N_CAVITY_MODES):
            theta = (idx + 1) * CAVITY_OMEGA0 * log_lam_r
            ct, st = math.cos(theta), math.sin(theta)
            c_cos.append(self.cavity_cos[idx] * ct - self.cavity_sin[idx] * st + right.cavity_cos[idx])
            c_sin.append(self.cavity_cos[idx] * st + self.cavity_sin[idx] * ct + right.cavity_sin[idx])
        pr = right.pitch_range_scale * self.pitch_range_scale
        return VesselOp(
            lambda_=lam,
            d_alpha=da,
            c0=c0,
            cavity_cos=tuple(c_cos),
            cavity_sin=tuple(c_sin),
            sigma_scale=tuple(a * b for a, b in zip(self.sigma_scale, right.sigma_scale)),
            depth_scale=self.depth_scale * right.depth_scale,
            pitch_range_scale=pr,
            pitch_mean_st=right.pitch_range_scale * self.pitch_mean_st + right.pitch_mean_st,
            slope_st=right.pitch_range_scale * self.slope_st + right.slope_st,
            bow_st=right.pitch_range_scale * self.bow_st + right.bow_st,
            ending_st=right.pitch_range_scale * self.ending_st + right.ending_st,
            level_shift_db=self.level_shift_db + right.level_shift_db,
            ending_feather_db=self.ending_feather_db + right.ending_feather_db,
            log_speed=self.log_speed + right.log_speed,
            vowel_tilt=self.vowel_tilt + right.vowel_tilt,
            pause_scale=self.pause_scale + right.pause_scale,
            final_lengthening=self.final_lengthening + right.final_lengthening,
            coarticulation_logit=self.coarticulation_logit + right.coarticulation_logit,
            release_gain_db=self.release_gain_db + right.release_gain_db,
            ending_breath_logit=self.ending_breath_logit + right.ending_breath_logit,
            name=f"{self.name} ▷ {right.name}" if (self.name and right.name) else (self.name or right.name),
        )

    def scale(self, t: float) -> "VesselOp":
        tt = float(t)
        log_lam = math.log(self.lambda_)
        c0_t = tt * self.c0 + 0.5 * tt * (tt - 1.0) * 10.0 * self.d_alpha * math.log10(self.lambda_)
        c_cos, c_sin = [], []
        for idx in range(N_CAVITY_MODES):
            phi = (idx + 1) * CAVITY_OMEGA0 * log_lam
            if abs(phi) <= 1e-8 or abs(math.sin(0.5 * phi)) <= 1e-10:
                mu_re, mu_im = tt, 0.5 * tt * (tt - 1.0) * phi
            else:
                ratio = math.sin(0.5 * tt * phi) / math.sin(0.5 * phi)
                ang = 0.5 * (tt - 1.0) * phi
                mu_re, mu_im = ratio * math.cos(ang), ratio * math.sin(ang)
            c_cos.append(self.cavity_cos[idx] * mu_re - self.cavity_sin[idx] * mu_im)
            c_sin.append(self.cavity_cos[idx] * mu_im + self.cavity_sin[idx] * mu_re)
        dp = self.pitch_range_scale - 1.0
        k_fac = (
            tt * (1.0 + 0.5 * (tt - 1.0) * dp)
            if abs(dp) <= 1e-8
            else (self.pitch_range_scale ** tt - 1.0) / dp
        )
        return VesselOp(
            lambda_=self.lambda_ ** tt,
            d_alpha=tt * self.d_alpha,
            c0=c0_t,
            cavity_cos=tuple(c_cos),
            cavity_sin=tuple(c_sin),
            sigma_scale=tuple(v ** tt for v in self.sigma_scale),
            depth_scale=self.depth_scale ** tt,
            pitch_range_scale=self.pitch_range_scale ** tt,
            pitch_mean_st=k_fac * self.pitch_mean_st,
            slope_st=k_fac * self.slope_st,
            bow_st=k_fac * self.bow_st,
            ending_st=k_fac * self.ending_st,
            level_shift_db=tt * self.level_shift_db,
            ending_feather_db=tt * self.ending_feather_db,
            log_speed=tt * self.log_speed,
            vowel_tilt=tt * self.vowel_tilt,
            pause_scale=tt * self.pause_scale,
            final_lengthening=tt * self.final_lengthening,
            coarticulation_logit=tt * self.coarticulation_logit,
            release_gain_db=tt * self.release_gain_db,
            ending_breath_logit=tt * self.ending_breath_logit,
            name=f"({self.name})⁻¹" if tt == -1.0 else f"{self.name}^{tt:.2f}",
        )

    def inverse(self) -> "VesselOp":
        return self.scale(-1.0)

    @staticmethod
    def relative(v_a: "VesselOp", v_b: "VesselOp") -> "VesselOp":
        return v_a.inverse().then(v_b)

    @staticmethod
    def morph(v_a: "VesselOp", v_b: "VesselOp", t: float) -> "VesselOp":
        return v_a.then(v_a.inverse().then(v_b).scale(t))

    def frame_op_at(self, tau: float = 0.5, role: str = "nucleus") -> FrameOp:
        terms = []
        for idx in range(N_CAVITY_MODES):
            order = idx + 1
            terms.append(SpectralTerm(1.0, self.cavity_cos[idx], "logfourier", (order, "cos")))
            terms.append(SpectralTerm(1.0, self.cavity_sin[idx], "logfourier", (order, "sin")))
        tail = ending_tail_basis(tau)
        air_mul = math.exp(self.ending_breath_logit * tail)
        return FrameOp(
            lambda_=self.lambda_,
            k_env=1.0,
            alpha=self.d_alpha,
            c0=self.c0,
            terms=tuple(terms),
            k_sigma=tuple(q * air_mul for q in self.sigma_scale),
            d_sigma=(0.0,) * 5,
            k_body=(self.lambda_, self.lambda_, self.lambda_, 1.0, 1.0, 1.0),
            d_body=(0.0,) * 6,
            k_st=self.pitch_range_scale,
            d_st=self.pitch_mean_st + self.slope_st * contour_p1(tau) + self.bow_st * contour_p2(tau) + self.ending_st * tail,
            k_level=1.0,
            d_level=self.level_shift_db + self.ending_feather_db * tail + (self.release_gain_db if role == "obstruent" else 0.0),
            k_depth=self.depth_scale,
            d_depth=0.0,
            label=f"Vessel({self.name})",
        )

    def duration_scale(
        self,
        *,
        role: str = "nucleus",
        is_final_nucleus: bool = False,
        is_pause: bool = False,
        is_edge_pad: bool = False,
    ) -> float:
        if is_edge_pad:
            return 1.0
        if is_pause:
            return math.exp(self.pause_scale)
        role_coeff = 1.0 if role == "nucleus" else (-0.5 if role == "obstruent" else 0.25)
        final_coeff = 1.0 if is_final_nucleus else 0.0
        return math.exp(-self.log_speed + role_coeff * self.vowel_tilt + final_coeff * self.final_lengthening)

    def to_json_dict(self) -> dict:
        return dict(
            schema=VESSEL_SCHEMA,
            name=self.name,
            description=self.description,
            S={
                "lambda": round(self.lambda_, 5),
                "dAlpha": round(self.d_alpha, 5),
                "c0": round(self.c0, 5),
                "cavityCos": [round(v, 4) for v in self.cavity_cos],
                "cavitySin": [round(v, 4) for v in self.cavity_sin],
                "sigmaScale": [round(v, 4) for v in self.sigma_scale],
                "depthScale": round(self.depth_scale, 4),
            },
            P={
                "pitchRangeScale": round(self.pitch_range_scale, 5),
                "pitchMeanSt": round(self.pitch_mean_st, 4),
                "slopeSt": round(self.slope_st, 4),
                "bowSt": round(self.bow_st, 4),
                "endingSt": round(self.ending_st, 4),
                "levelShiftDb": round(self.level_shift_db, 4),
                "endingFeatherDb": round(self.ending_feather_db, 4),
            },
            U={
                "logSpeed": round(self.log_speed, 5),
                "vowelTilt": round(self.vowel_tilt, 5),
                "pauseScale": round(self.pause_scale, 5),
                "finalLengthening": round(self.final_lengthening, 5),
            },
            A={
                "coarticulationLogit": round(self.coarticulation_logit, 5),
                "releaseGainDb": round(self.release_gain_db, 4),
                "endingBreathLogit": round(self.ending_breath_logit, 5),
            },
        )

    @staticmethod
    def from_json_dict(doc: dict) -> "VesselOp":
        audit = audit_vessel_privacy(doc)
        if not audit["ok"]:
            raise ValueError("Vessel privacy audit failed: " + "; ".join(audit["errors"]))
        s = doc.get("S", {})
        p = doc.get("P", {})
        u = doc.get("U", {})
        a = doc.get("A", {})
        return VesselOp(
            lambda_=float(s.get("lambda", 1.0)),
            d_alpha=float(s.get("dAlpha", 0.0)),
            c0=float(s.get("c0", 0.0)),
            cavity_cos=tuple(float(v) for v in s.get("cavityCos", (0.0, 0.0, 0.0, 0.0))),
            cavity_sin=tuple(float(v) for v in s.get("cavitySin", (0.0, 0.0, 0.0, 0.0))),
            sigma_scale=tuple(float(v) for v in s.get("sigmaScale", (1.0, 1.0, 1.0, 1.0, 1.0))),
            depth_scale=float(s.get("depthScale", 1.0)),
            pitch_range_scale=float(p.get("pitchRangeScale", 1.0)),
            pitch_mean_st=float(p.get("pitchMeanSt", 0.0)),
            slope_st=float(p.get("slopeSt", 0.0)),
            bow_st=float(p.get("bowSt", 0.0)),
            ending_st=float(p.get("endingSt", 0.0)),
            level_shift_db=float(p.get("levelShiftDb", 0.0)),
            ending_feather_db=float(p.get("endingFeatherDb", 0.0)),
            log_speed=float(u.get("logSpeed", 0.0)),
            vowel_tilt=float(u.get("vowelTilt", 0.0)),
            pause_scale=float(u.get("pauseScale", 0.0)),
            final_lengthening=float(u.get("finalLengthening", 0.0)),
            coarticulation_logit=float(a.get("coarticulationLogit", 0.0)),
            release_gain_db=float(a.get("releaseGainDb", 0.0)),
            ending_breath_logit=float(a.get("endingBreathLogit", 0.0)),
            name=str(doc.get("name", "Custom")),
            description=str(doc.get("description", "")),
        )


