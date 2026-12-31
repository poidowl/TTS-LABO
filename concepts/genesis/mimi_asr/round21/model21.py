"""Wall ①, ② & ④: Shared-Precision K=3 Sub-Means, 51-dim [diff, mean] Boundary-Locus,
Multi-Condition Missing-Feature Seg-bMMI, Sequence-level Viterbi-bMMI, and `.mimi21` float16 Codec.

Zero neural weights, zero word dictionary, pure DSP + statistical geometry.
"""

from __future__ import annotations

import math
import struct
from dataclasses import dataclass
from pathlib import Path
import numpy as np

from dsp21 import FEAT_DIM, N_MELS, SR, assemble_features, extract_raw_frames
from noise21 import analyze_noise_and_speech
from vessel_norm21 import (
    estimate_and_apply_vessel_inv,
    fit_canonical_vowel_template_iter2,
)

MAGIC = b"MIMI21\x00\x01"
K_SUB = 3
RANK = 4
LOCUS_DIM = N_MELS * 2 + 3  # 24 diff + 24 centered mean (ki vs ko!) + 3 physics = 51


def norm_phone(sym: str) -> str:
    if sym in ("sil", "pau", "sp", "_"):
        return "sil"
    if sym == "I":
        return "i"
    if sym == "U":
        return "u"
    return sym


PHONE_CLASS_NAMES = (
    "sil",      # 0
    "v_open",   # 1: a, e, o
    "v_high",   # 2: i, u
    "nasal",    # 3: N, m, n, my, ny
    "sokuon",   # 4: cl
    "stop_v",   # 5: b, d, g, by, gy
    "stop_u",   # 6: p, t, k, py, ky
    "fric",     # 7: s, sh, f, h, hy, ts, ch
    "voiced_f", # 8: z, j, v
    "liquid",   # 9: r, ry, y, w
)
N_CLASSES = len(PHONE_CLASS_NAMES)

SHORT_PHONES = frozenset(
    {"cl", "N", "t", "k", "p", "d", "g", "b", "r", "y", "w", "i", "u", "n", "m", "ts", "ch"}
)


def phone_class_id(sym: str) -> int:
    s = norm_phone(sym)
    if s == "sil":
        return 0
    if s in ("a", "e", "o"):
        return 1
    if s in ("i", "u"):
        return 2
    if s in ("N", "m", "n", "my", "ny"):
        return 3
    if s == "cl":
        return 4
    if s in ("b", "d", "g", "by", "gy"):
        return 5
    if s in ("p", "t", "k", "py", "ky"):
        return 6
    if s in ("s", "sh", "f", "h", "hy", "ts", "ch"):
        return 7
    if s in ("z", "j", "v"):
        return 8
    return 9


def extract_boundary_locus_51(
    mel_canon: np.ndarray,
    log_rms: np.ndarray,
    harm: np.ndarray,
    zcr: np.ndarray,
) -> np.ndarray:
    """51-dim [diff(24), centered_mean(24), harm_diff, rms_diff, zcr_diff] boundary-locus vector.

    Including the loudness-centered 20 ms flanking mean spectrum lets coarticulatory pairs like
    palatal `ki` vs velar `ko` separate cleanly right at the phone boundary.
    """
    T = mel_canon.shape[0]
    out = np.zeros((T, LOCUS_DIM), dtype=np.float64)
    if T < 4:
        return out
    left_m = 0.5 * (mel_canon[:-3] + mel_canon[1:-2])
    right_m = 0.5 * (mel_canon[2:-1] + mel_canon[3:])
    n_mid = T - 3
    diff_m = right_m - left_m
    avg_m = 0.5 * (right_m + left_m)
    avg_m = avg_m - avg_m.mean(axis=1, keepdims=True)
    out[2 : 2 + n_mid, :N_MELS] = diff_m
    out[2 : 2 + n_mid, N_MELS : 2 * N_MELS] = avg_m
    out[2 : 2 + n_mid, 2 * N_MELS] = 0.5 * (harm[2:-1] + harm[3:]) - 0.5 * (harm[:-3] + harm[1:-2])
    out[2 : 2 + n_mid, 2 * N_MELS + 1] = np.clip(
        (0.5 * (log_rms[2:-1] + log_rms[3:]) - 0.5 * (log_rms[:-3] + log_rms[1:-2])) / 4.0,
        -2.5,
        2.5,
    )
    out[2 : 2 + n_mid, 2 * N_MELS + 2] = (
        0.5 * (zcr[2:-1] + zcr[3:]) - 0.5 * (zcr[:-3] + zcr[1:-2])
    ) * 4.0
    out[1] = out[2]
    out[0] = out[2]
    out[-1] = out[-2]
    return out


def _fit_shared_prec_k3(
    X: np.ndarray,
    global_var: np.ndarray,
    *,
    single_mode: bool = False,
    shrink: float = 0.42,
    rank: int = RANK,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, float]:
    """Fit Shared-Precision K=3 Sub-Means: means[K, D], mix_nll[K], diag_prec[D], U[R, D], log_det.

    All K=3 sub-means share one Diagonal + Rank-4 precision matrix, keeping model size
    tiny (~120 KB) and Rust inference fast (>45x RT) while capturing multi-modal coarticulation
    (e.g. palatal ki vs velar ko).
    """
    n, D = X.shape
    mu_all = X.mean(axis=0)
    means = np.repeat(mu_all[None, :], K_SUB, axis=0)
    mix_nll = np.full(K_SUB, math.log(float(K_SUB)), dtype=np.float64)

    if not single_mode and n >= 24:
        # Deterministic PCA-axis tertile split + 6 Lloyd iterations in whitened space
        xc0 = X - mu_all
        inv_s = 1.0 / np.sqrt(global_var)
        xw0 = xc0 * inv_s
        cov0 = (xw0.T @ xw0) / float(n)
        _, vecs = np.linalg.eigh(cov0)
        v1 = vecs[:, -1]
        if v1[int(np.argmax(np.abs(v1)))] < 0.0:
            v1 = -v1
        proj = xw0 @ v1
        q1, q2 = np.percentile(proj, [33.3, 66.7])
        assign = np.where(proj <= q1, 0, np.where(proj <= q2, 1, 2))
        cent = np.empty((K_SUB, D), dtype=np.float64)
        for k in range(K_SUB):
            mk = assign == k
            cent[k] = X[mk].mean(axis=0) if np.any(mk) else mu_all

        inv_v = 1.0 / global_var
        for _ in range(6):
            # Distance [n, K]
            d2 = np.empty((n, K_SUB), dtype=np.float64)
            for k in range(K_SUB):
                diff = X - cent[k]
                d2[:, k] = np.sum(diff * diff * inv_v, axis=1)
            assign = np.argmin(d2, axis=1)
            for k in range(K_SUB):
                mk = assign == k
                if int(np.sum(mk)) >= 4:
                    cent[k] = X[mk].mean(axis=0)
                else:
                    cent[k] = mu_all

        # Empirical-Bayes shrinkage of small clusters toward state mean
        for k in range(K_SUB):
            mk = assign == k
            nk = int(np.sum(mk))
            if nk >= 6:
                means[k] = (nk * X[mk].mean(axis=0) + 5.0 * mu_all) / float(nk + 5.0)
            else:
                means[k] = mu_all
            mix_nll[k] = -math.log((nk + 2.0) / float(n + 2.0 * K_SUB))
        res = X - means[assign]
    else:
        res = X - mu_all

    # Shared Diagonal + Rank-4 precision on within-subcluster residuals
    var_emp = np.mean(res * res, axis=0)
    alpha = max(shrink, 20.0 / (n + 20.0))
    var_reg = (1.0 - alpha) * var_emp + alpha * global_var
    var_reg = np.maximum(0.35 * global_var, var_reg)
    var_reg = np.maximum(0.05, var_reg)

    diag_prec = 1.0 / var_reg
    log_det = float(np.sum(np.log(var_reg)))

    U = np.zeros((rank, D), dtype=np.float64)
    if n >= 24 and rank > 0:
        inv_std = np.sqrt(diag_prec)
        xw = res * inv_std
        corr_shrink = max(0.42, 30.0 / (n + 30.0))
        C = (1.0 - corr_shrink) * ((xw.T @ xw) / float(n)) + corr_shrink * np.eye(D)
        eigvals, eigvecs = np.linalg.eigh(C)
        eigvals = np.maximum(0.22, eigvals)
        k_out = 0
        ld_corr = 0.0
        for idx in range(D):
            if k_out >= rank:
                break
            lam = float(eigvals[idx])
            if lam < 0.86:
                boost = min(2.5, math.sqrt((1.0 / lam) - 1.0))
                U[k_out] = boost * eigvecs[:, idx] * inv_std
                ld_corr += math.log(lam)
                k_out += 1
        log_det += ld_corr

    return means, mix_nll, diag_prec, U, log_det


def _synth_train_noise(n_samples: int, kind: str, seed: int) -> np.ndarray:
    """Deterministic lightweight noise generator for Pass 3 multi-condition missing-feature bMMI."""
    rng = np.random.default_rng(seed)
    t = np.arange(n_samples, dtype=np.float64) / float(SR)
    if kind == "gust_motor":
        w = rng.standard_normal(n_samples)
        y = np.zeros(n_samples, dtype=np.float64)
        a = 0.95
        acc = 0.0
        for i in range(n_samples):
            acc = a * acc + (1.0 - a) * w[i]
            y[i] = acc
        env = 0.5 + 0.5 * np.sin(2.0 * np.pi * 0.9 * t + 0.4)
        motor = 0.35 * np.sin(2.0 * np.pi * 115.0 * t) + 0.2 * np.sin(2.0 * np.pi * 230.0 * t)
        out = y * (0.4 + 0.9 * env) + motor
    elif kind == "modulated_r17":
        w = rng.standard_normal(n_samples)
        env = 0.55 + 0.45 * np.sin(2.0 * np.pi * 4.5 * t + 0.7)
        tone = 0.25 * np.sin(2.0 * np.pi * 620.0 * t)
        out = w * env + tone
    else:
        out = rng.standard_normal(n_samples)
    rms = float(np.sqrt(np.mean(out * out) + 1e-12))
    return out / rms


def _mix_snr(clean: np.ndarray, noise: np.ndarray, snr_db: float) -> np.ndarray:
    s_rms = float(np.sqrt(np.mean(clean * clean) + 1e-12))
    n_rms = float(np.sqrt(np.mean(noise * noise) + 1e-12))
    scale = (s_rms / max(1e-12, n_rms)) * (10.0 ** (-snr_db / 20.0))
    return np.clip(clean + scale * noise, -0.99, 0.99)


@dataclass
class Mimi21Model:
    vocab: list[str]
    canon_mu: np.ndarray        # [24]
    canon_std: np.ndarray       # [24]
    mean: np.ndarray            # [P, 3, K_SUB, D]
    mix_nll: np.ndarray         # [P, 3, K_SUB]
    diag_prec: np.ndarray       # [P, 3, D]
    U: np.ndarray               # [P, 3, RANK, D]
    log_det: np.ndarray         # [P, 3]
    dur_mu: np.ndarray          # [P]
    dur_sd: np.ndarray          # [P]
    dur_min: np.ndarray         # [P] int32
    dur_max: np.ndarray         # [P] int32
    locus_mean: np.ndarray      # [C, C, 51]
    locus_prec: np.ndarray      # [C, C, 51]
    locus_logdet: np.ndarray    # [C, C]
    bigram_nll: np.ndarray      # [P, P]
    unigram_nll: np.ndarray     # [P]

    def save_mimi21(self, path: str | Path) -> int:
        P = len(self.vocab)
        buf = bytearray()
        buf.extend(MAGIC)
        buf.extend(struct.pack("<HHHHHH", P, FEAT_DIM, K_SUB, RANK, N_CLASSES, LOCUS_DIM))
        vocab_bytes = "\n".join(self.vocab).encode("utf-8")
        buf.extend(struct.pack("<I", len(vocab_bytes)))
        buf.extend(vocab_bytes)

        def put_f32(arr: np.ndarray) -> None:
            buf.extend(np.asarray(arr, dtype="<f4").tobytes())

        def put_f16(arr: np.ndarray) -> None:
            buf.extend(np.asarray(arr, dtype="<f2").tobytes())

        put_f32(self.canon_mu)
        put_f32(self.canon_std)
        put_f16(self.mean)
        put_f16(self.mix_nll)
        put_f16(self.diag_prec)
        put_f16(self.U)
        put_f32(self.log_det)
        put_f32(self.dur_mu)
        put_f32(self.dur_sd)
        buf.extend(np.asarray(self.dur_min, dtype="<i2").tobytes())
        buf.extend(np.asarray(self.dur_max, dtype="<i2").tobytes())
        put_f16(self.locus_mean)
        put_f16(self.locus_prec)
        put_f32(self.locus_logdet)
        put_f16(self.bigram_nll)
        put_f16(self.unigram_nll)

        p = Path(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(buf)
        return len(buf)

    @classmethod
    def load_mimi21(cls, path: str | Path) -> "Mimi21Model":
        data = Path(path).read_bytes()
        if data[:8] != MAGIC:
            raise ValueError("invalid .mimi21 magic")
        off = 8
        P, D, K, R, C, LD = struct.unpack_from("<HHHHHH", data, off)
        off += 12
        if (D, K, R, C, LD) != (FEAT_DIM, K_SUB, RANK, N_CLASSES, LOCUS_DIM):
            raise ValueError(f"incompatible .mimi21 dims {(D, K, R, C, LD)}")
        (vlen,) = struct.unpack_from("<I", data, off)
        off += 4
        vocab = data[off : off + vlen].decode("utf-8").split("\n")
        off += vlen

        def take(dtype: str, shape: tuple[int, ...]) -> np.ndarray:
            nonlocal off
            dt = np.dtype(dtype)
            n = int(np.prod(shape))
            arr = np.frombuffer(data, dtype=dt, count=n, offset=off).reshape(shape).astype(np.float64)
            off += n * dt.itemsize
            return arr

        canon_mu = take("<f4", (N_MELS,))
        canon_std = take("<f4", (N_MELS,))
        mean = take("<f2", (P, 3, K, D))
        mix_nll = take("<f2", (P, 3, K))
        diag_prec = take("<f2", (P, 3, D))
        U = take("<f2", (P, 3, R, D))
        log_det = take("<f4", (P, 3))
        dur_mu = take("<f4", (P,))
        dur_sd = take("<f4", (P,))
        dur_min = take("<i2", (P,)).astype(np.int32)
        dur_max = take("<i2", (P,)).astype(np.int32)
        locus_mean = take("<f2", (C, C, LD))
        locus_prec = take("<f2", (C, C, LD))
        locus_logdet = take("<f4", (C, C))
        bigram_nll = take("<f2", (P, P))
        unigram_nll = take("<f2", (P,))

        return cls(
            vocab=vocab,
            canon_mu=canon_mu,
            canon_std=canon_std,
            mean=mean,
            mix_nll=mix_nll,
            diag_prec=diag_prec,
            U=U,
            log_det=log_det,
            dur_mu=dur_mu,
            dur_sd=dur_sd,
            dur_min=dur_min,
            dur_max=dur_max,
            locus_mean=locus_mean,
            locus_prec=locus_prec,
            locus_logdet=locus_logdet,
            bigram_nll=bigram_nll,
            unigram_nll=unigram_nll,
        )


def score_frames_mimi21(
    model: Mimi21Model,
    feats: np.ndarray,
    weights: np.ndarray,
    *,
    use_rank4: bool = True,
    use_k3: bool = True,
    return_best_k: bool = False,
) -> np.ndarray | tuple[np.ndarray, np.ndarray]:
    """Compute per-frame NLL [T, P, 3] under Shared-Precision K=3 Sub-Means & W^(1/2) Sigma^-1 W^(1/2)."""
    T, D = feats.shape
    P = len(model.vocab)
    S = P * 3
    dp = model.diag_prec.reshape(S, D)         # [S, D]
    ld = model.log_det.reshape(S)              # [S]
    w_mean = weights.mean(axis=1)              # [T]
    k_lim = K_SUB if use_k3 else 1

    wx = weights * feats                       # [T, D]
    wx2 = wx * feats                           # [T, D]
    # Shared x^2 term computed ONCE per (t, s) across all K=3 sub-means!
    base_x2 = wx2 @ dp.T                       # [T, S]

    if use_rank4:
        sw = np.sqrt(weights)                  # [T, D]
        swx = sw * feats                       # [T, D]
        U_flat = model.U.reshape(S, RANK, D)   # [S, R, D]
        # Shared U * swx projections computed ONCE per (t, s, r) across all K=3 sub-means!
        ux = np.empty((RANK, T, S), dtype=np.float64)
        for r in range(RANK):
            ux[r] = swx @ U_flat[:, r, :].T    # [T, S]

    mu_all = model.mean.reshape(S, K_SUB, D)
    mn_all = model.mix_nll.reshape(S, K_SUB)

    comp_nll = np.empty((k_lim, T, S), dtype=np.float64)
    for k in range(k_lim):
        muk = mu_all[:, k, :]                  # [S, D]
        dp_mu = dp * muk
        dp_mu2 = dp_mu * muk
        quad = base_x2 - 2.0 * (wx @ dp_mu.T) + weights @ dp_mu2.T
        if use_rank4:
            for r in range(RANK):
                Ur_mu = U_flat[:, r, :] * muk  # [S, D]
                proj = ux[r] - sw @ Ur_mu.T    # [T, S]
                quad = quad + proj * proj
        comp_nll[k] = 0.5 * quad + (mn_all[:, k][None, :] if k_lim > 1 else 0.0)

    if k_lim == 1:
        nll = comp_nll[0] + 0.5 * w_mean[:, None] * ld[None, :]
        if return_best_k:
            return nll.reshape(T, P, 3), np.zeros((T, P, 3), dtype=np.int32)
        return nll.reshape(T, P, 3)

    # Exact log-sum-exp in NLL space: -log(sum_k exp(-comp_nll[k]))
    mn = np.min(comp_nll, axis=0)              # [T, S]
    sum_exp = np.sum(np.exp(mn[None, :, :] - comp_nll), axis=0)
    nll = mn - np.log(sum_exp) + 0.5 * w_mean[:, None] * ld[None, :]
    if return_best_k:
        best_k = np.argmin(comp_nll, axis=0).astype(np.int32)
        return nll.reshape(T, P, 3), best_k.reshape(T, P, 3)
    return nll.reshape(T, P, 3)


def _viterbi_from_precomputed(
    model: Mimi21Model,
    feats: np.ndarray,
    weights: np.ndarray,
    locus_vec: np.ndarray,
    speech_mask: np.ndarray,
    *,
    est_snr_db: float = 30.0,
    use_noise: bool = True,
    use_locus: bool = True,
    allow_short_20ms: bool = True,
    use_rank4: bool = True,
    use_k3: bool = True,
    lm_weight: float = 1.8,
    dur_weight: float = 1.0,
    locus_weight: float = 0.35,
    phone_penalty: float = 0.2,
    acoustic_scale: float = 0.28,
) -> tuple[list[tuple[str, int, int]], str]:
    """O(T * (P^2 + D_max * P)) Segmental HSMM Viterbi DP on precomputed utterance features."""
    T = feats.shape[0]
    P = len(model.vocab)
    nll = (
        score_frames_mimi21(model, feats, weights, use_rank4=use_rank4, use_k3=use_k3)
        * acoustic_scale
    )
    if use_noise:
        non_sp = ~speech_mask
        if np.any(non_sp):
            if est_snr_db < 14.0 and np.any(speech_mask):
                # Keep full +25.0 silence wall on leading/trailing padding, but soften interior
                # mid-utterance gaps in heavy noise (e.g. 0 dB) so consonants are not crushed to sil.
                sp_idx = np.nonzero(speech_mask)[0]
                first_sp, last_sp = int(sp_idx[0]), int(sp_idx[-1])
                gap_pen = 2.0 + 23.0 * max(0.0, (est_snr_db - 6.0) / 8.0)
                outer = non_sp.copy()
                outer[first_sp : last_sp + 1] = False
                inner = non_sp & (~outer)
                if np.any(outer):
                    nll[outer, 1:, :] += 25.0
                if np.any(inner):
                    nll[inner, 1:, :] += gap_pen
            else:
                nll[non_sp, 1:, :] += 25.0

    pref = np.zeros((T + 1, P, 3), dtype=np.float64)
    pref[1:] = np.cumsum(nll, axis=0)

    if use_locus:
        CC = N_CLASSES * N_CLASSES
        lm_f = model.locus_mean.reshape(CC, LOCUS_DIM)
        lp_f = model.locus_prec.reshape(CC, LOCUS_DIM)
        lld_f = model.locus_logdet.reshape(CC)
        b2 = locus_vec * locus_vec
        q_l = b2 @ lp_f.T - 2.0 * (locus_vec @ (lp_f * lm_f).T) + np.sum(lp_f * lm_f * lm_f, axis=1)[None, :]
        locus_nll = (0.5 * (q_l + lld_f[None, :]) * (locus_weight / float(LOCUS_DIM)) * 8.0).reshape(
            T, N_CLASSES, N_CLASSES
        )
        locus_nll -= locus_nll.mean(axis=(1, 2), keepdims=True)
        np.clip(locus_nll, -2.0, 2.0, out=locus_nll)
    else:
        locus_nll = None

    p_cls = np.array([phone_class_id(p) for p in model.vocab], dtype=np.int32)
    d_min = model.dur_min.copy()
    if not allow_short_20ms:
        d_min[1:] = np.maximum(d_min[1:], 3)
    d_max = model.dur_max

    max_d_all = int(d_max.max())
    dur_cost = np.zeros((P, max_d_all + 1), dtype=np.float64)
    for pi in range(P):
        for d in range(1, max_d_all + 1):
            z = (math.log(float(d)) - model.dur_mu[pi]) / model.dur_sd[pi]
            c = 0.5 * z * z + math.log(model.dur_sd[pi])
            if pi > 0 and d == 2:
                c += 0.55
            dur_cost[pi, d] = dur_weight * c

    INF = 1e18
    dp = np.full((T + 1, P), INF, dtype=np.float64)
    bp_prev_p = np.full((T + 1, P), -1, dtype=np.int32)
    bp_prev_t = np.full((T + 1, P), -1, dtype=np.int32)
    entry_cost = np.full((T + 1, P), INF, dtype=np.float64)
    entry_pp = np.full((T + 1, P), -1, dtype=np.int32)
    entry_cost[0] = lm_weight * model.unigram_nll

    trans = lm_weight * model.bigram_nll.copy()
    np.fill_diagonal(trans, INF)
    trans[0, 0] = 0.0

    pen_vec = np.full(P, phone_penalty, dtype=np.float64)
    pen_vec[0] = 0.0
    # Precompute per-duration valid phone mask and duration+penalty vector: [max_d_all + 1, P]
    d_grid = np.arange(max_d_all + 1)[:, None]
    valid_dp = (d_grid >= d_min[None, :]) & (d_grid <= d_max[None, :])
    dur_pen_T = dur_cost.T + pen_vec[None, :]  # [max_d_all + 1, P]
    p_arange = np.arange(P)
    min_d_global = int(d_min.min())

    for t in range(2, T + 1):
        best_val = np.full(P, INF, dtype=np.float64)
        best_pp = np.full(P, -1, dtype=np.int32)
        best_pt = np.full(P, -1, dtype=np.int32)
        hi_all = min(t, max_d_all)

        for d in range(min_d_global, hi_all + 1):
            t0 = t - d
            ec = entry_cost[t0]
            if d >= 3:
                c1 = t0 + d // 3
                c2 = t0 + (2 * d) // 3
                ac = (
                    (pref[c1, :, 0] - pref[t0, :, 0])
                    + (pref[c2, :, 1] - pref[c1, :, 1])
                    + (pref[t, :, 2] - pref[c2, :, 2])
                )
            else:
                ac = (pref[t0 + 1, :, 0] - pref[t0, :, 0]) + (pref[t, :, 2] - pref[t0 + 1, :, 2])
            ac[0] = pref[t, 0, 1] - pref[t0, 0, 1]

            cand = ec + ac + dur_pen_T[d]
            better = valid_dp[d] & (ec < INF * 0.5) & (cand < best_val)
            if np.any(better):
                best_val[better] = cand[better]
                best_pp[better] = entry_pp[t0, better]
                best_pt[better] = t0

        dp[t] = best_val
        bp_prev_p[t] = best_pp
        bp_prev_t[t] = best_pt

        if t < T:
            mat = dp[t][:, None] + trans
            if locus_nll is not None:
                mat = mat + locus_nll[t][p_cls[:, None], p_cls[None, :]]
            best_pp_row = np.argmin(mat, axis=0)
            entry_pp[t] = best_pp_row
            entry_cost[t] = mat[best_pp_row, p_arange]

    end_p = int(np.argmin(dp[T]))
    if dp[T, end_p] >= INF * 0.5:
        return [], "no_path"

    segs = []
    cur_t = T
    cur_p = end_p
    while cur_t > 0 and cur_p >= 0:
        pt = int(bp_prev_t[cur_t, cur_p])
        pp = int(bp_prev_p[cur_t, cur_p])
        segs.append((model.vocab[cur_p], pt, cur_t))
        cur_t = pt
        cur_p = pp
    segs.reverse()
    return segs, "ok"


def train_mimi21(
    utterances: list[tuple[np.ndarray, list[tuple[float, float, str]]]],
    *,
    discriminative_epochs: int = 8,
    seq_epochs: int = 2,
    multi_cond: bool = True,
    bmmi_lr: float = 0.22,
    bmmi_margin: float = 12.0,
    bmmi_l2: float = 0.06,
    seq_lr_mu: float = 0.12,
    seq_lr_bg: float = 0.04,
) -> Mimi21Model:
    """Train MIMI R21 from labeled `(x16, [(start_s, end_s, phone), ...])` tuples.

    Pass 1: 2-iteration alternating VesselOp canonicalizer (sharp multi-speaker manifold).
    Pass 2: Shared-Precision K=3 Sub-Means + 51-dim [diff, mean] Boundary-Locus MLE.
    Pass 3: Multi-Condition Missing-Feature Segment-level bMMI (including sil competition).
    Pass 4: Fast cached-feature Sequence-level Viterbi-bMMI (mean + sil + bigram_nll).
    """
    raw_cache = []
    utt_voiced_raw = []
    vocab_set = set()
    for x16, segs in utterances:
        raw = extract_raw_frames(x16)
        raw_cache.append((x16, raw, segs))
        T = raw["mel"].shape[0]
        vmask = np.zeros(T, dtype=bool)
        for s_s, e_s, sym in segs:
            p = norm_phone(sym)
            vocab_set.add(p)
            if p in ("a", "i", "u", "e", "o"):
                f0 = max(0, int(round(s_s * 100.0)))
                f1 = min(T, int(round(e_s * 100.0)))
                if f1 > f0:
                    vmask[f0:f1] = True
        utt_voiced_raw.append((raw["mel"], raw["log_rms"], raw["harm"], vmask))

    vocab = ["sil"] + sorted(p for p in vocab_set if p != "sil")
    p2i = {p: i for i, p in enumerate(vocab)}
    P = len(vocab)

    # Pass 1: 2-iteration alternating VesselOp canonical manifold
    tmpl = fit_canonical_vowel_template_iter2(utt_voiced_raw)
    canon_mu = tmpl["canon_mu"]
    canon_std = tmpl["canon_std"]

    # Pass 2: Canonicalize all utterances & collect Shared-Precision K=3 and 51D Locus stats
    state_frames: list[list[list[np.ndarray]]] = [[[] for _ in range(3)] for _ in range(P)]
    clean_cache = []
    dur_lists: list[list[int]] = [[] for _ in range(P)]
    locus_lists: list[list[list[np.ndarray]]] = [[[] for _ in range(N_CLASSES)] for _ in range(N_CLASSES)]
    all_locus = []
    bigram_counts = np.full((P, P), 0.25, dtype=np.float64)
    unigram_counts = np.full(P, 0.5, dtype=np.float64)

    for x16, raw, segs in raw_cache:
        ns = analyze_noise_and_speech(
            raw["mel"], raw["mel_comb"], raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"], raw["burst"],
            enabled=True,
        )
        mel_c, _ = estimate_and_apply_vessel_inv(
            ns["mel_clean"], raw["log_rms"], raw["harm"], canon_mu, canon_std,
            speech_mask=ns["speech_mask"], enabled=True,
        )
        feats = assemble_features(
            mel_c, raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"], raw["burst"],
            speech_mask=ns["speech_mask"],
        )
        locus = extract_boundary_locus_51(mel_c, raw["log_rms"], raw["harm"], raw["zcr"])
        T = feats.shape[0]
        parsed_segs: list[tuple[int, int, int]] = []
        oracle_p = np.zeros(T, dtype=np.int32)
        oracle_st = np.ones(T, dtype=np.int32)

        prev_pi = None
        for s_s, e_s, sym in segs:
            p = norm_phone(sym)
            pi = p2i[p]
            f0 = max(0, int(round(s_s * 100.0)))
            f1 = min(T, int(round(e_s * 100.0)))
            if f1 <= f0:
                continue
            parsed_segs.append((f0, f1, pi))
            L = f1 - f0
            oracle_p[f0:f1] = pi
            dur_lists[pi].append(L)
            unigram_counts[pi] += 1.0
            if prev_pi is not None:
                bigram_counts[prev_pi, pi] += 1.0
                if 2 <= f0 <= T - 2:
                    c_prev = phone_class_id(vocab[prev_pi])
                    c_cur = phone_class_id(p)
                    locus_lists[c_prev][c_cur].append(locus[f0])
                    all_locus.append(locus[f0])
            prev_pi = pi

            if pi == 0:
                oracle_st[f0:f1] = 1
                for st in range(3):
                    state_frames[0][st].append(feats[f0:f1])
            elif L >= 3:
                c1 = f0 + max(1, L // 3)
                c2 = f0 + max(c1 - f0 + 1, (2 * L) // 3)
                c2 = min(c2, f1 - 1)
                oracle_st[f0:c1] = 0
                oracle_st[c1:c2] = 1
                oracle_st[c2:f1] = 2
                state_frames[pi][0].append(feats[f0:c1])
                state_frames[pi][1].append(feats[c1:c2])
                state_frames[pi][2].append(feats[c2:f1])
            elif L == 2:
                oracle_st[f0 : f0 + 1] = 0
                oracle_st[f0 + 1 : f1] = 2
                state_frames[pi][0].append(feats[f0 : f0 + 1])
                state_frames[pi][1].append(feats[f0:f1])
                state_frames[pi][2].append(feats[f1 - 1 : f1])
            else:
                oracle_st[f0:f1] = 1
                for st in range(3):
                    state_frames[pi][st].append(feats[f0:f1])

        clean_cache.append((x16, feats, ns["feat_weights"], locus, ns["speech_mask"], parsed_segs, oracle_p, oracle_st))

    # Pooled within-phone variance across speech phones (excluding silence)
    ss_within = np.zeros(FEAT_DIM, dtype=np.float64)
    n_within = 0
    for pi in range(1, P):
        parts = [np.vstack(state_frames[pi][st]) for st in range(3) if state_frames[pi][st]]
        if not parts:
            continue
        Xp = np.vstack(parts)
        xc = Xp - Xp.mean(axis=0, keepdims=True)
        ss_within += np.sum(xc * xc, axis=0)
        n_within += Xp.shape[0]
    global_var = np.maximum(0.08, ss_within / max(1, n_within))

    mean = np.zeros((P, 3, K_SUB, FEAT_DIM), dtype=np.float64)
    mix_nll = np.full((P, 3, K_SUB), math.log(float(K_SUB)), dtype=np.float64)
    diag_prec = np.ones((P, 3, FEAT_DIM), dtype=np.float64)
    U = np.zeros((P, 3, RANK, FEAT_DIM), dtype=np.float64)
    log_det = np.zeros((P, 3), dtype=np.float64)

    for pi in range(P):
        pooled_p = np.vstack([np.vstack(state_frames[pi][st]) for st in range(3) if state_frames[pi][st]])
        for st in range(3):
            if state_frames[pi][st]:
                Xs = np.vstack(state_frames[pi][st])
                if Xs.shape[0] < 8:
                    Xs = np.vstack([Xs, pooled_p])
            else:
                Xs = pooled_p
            mk, mnk, dp, u_mat, ld = _fit_shared_prec_k3(Xs, global_var, single_mode=(pi == 0))
            mean[pi, st] = mk
            mix_nll[pi, st] = mnk
            diag_prec[pi, st] = dp
            U[pi, st] = u_mat
            log_det[pi, st] = ld

    dur_mu = np.zeros(P, dtype=np.float64)
    dur_sd = np.full(P, 0.55, dtype=np.float64)
    dur_min = np.full(P, 3, dtype=np.int32)
    dur_max = np.full(P, 28, dtype=np.int32)
    for pi, p in enumerate(vocab):
        if pi == 0:
            dur_mu[0] = math.log(12.0)
            dur_sd[0] = 1.2
            dur_min[0] = 2
            dur_max[0] = 60
        else:
            d = np.array(dur_lists[pi], dtype=np.float64) if dur_lists[pi] else np.array([7.0])
            ld_v = np.log(np.maximum(1.0, d))
            dur_mu[pi] = float(ld_v.mean())
            dur_sd[pi] = float(max(0.32, min(0.85, ld_v.std() + 0.15)))
            dur_min[pi] = 2 if p in SHORT_PHONES else 3
            dur_max[pi] = int(max(18, min(32, int(np.percentile(d, 98)) + 4)))

    all_L = np.vstack(all_locus)
    g_l_mu = all_L.mean(axis=0)
    g_l_var = np.maximum(0.15, np.var(all_L, axis=0))
    locus_mean = np.zeros((N_CLASSES, N_CLASSES, LOCUS_DIM), dtype=np.float64)
    locus_prec = np.ones((N_CLASSES, N_CLASSES, LOCUS_DIM), dtype=np.float64)
    locus_logdet = np.zeros((N_CLASSES, N_CLASSES), dtype=np.float64)
    for ca in range(N_CLASSES):
        for cb in range(N_CLASSES):
            lst = locus_lists[ca][cb]
            if len(lst) >= 4:
                arr = np.vstack(lst)
                n_l = arr.shape[0]
                sh = max(0.25, 8.0 / (n_l + 8.0))
                mu_l = (1.0 - sh) * arr.mean(axis=0) + sh * g_l_mu
                var_l = np.maximum(0.15, (1.0 - sh) * np.var(arr, axis=0) + sh * g_l_var)
            else:
                mu_l = g_l_mu
                var_l = g_l_var
            locus_mean[ca, cb] = mu_l
            locus_prec[ca, cb] = 1.0 / var_l
            locus_logdet[ca, cb] = float(np.sum(np.log(var_l)))

    row_sums = bigram_counts.sum(axis=1, keepdims=True)
    bigram_nll = -np.log(bigram_counts / row_sums)
    unigram_nll = -np.log(unigram_counts / unigram_counts.sum())

    model = Mimi21Model(
        vocab=vocab,
        canon_mu=canon_mu,
        canon_std=canon_std,
        mean=mean,
        mix_nll=mix_nll,
        diag_prec=diag_prec,
        U=U,
        log_det=log_det,
        dur_mu=dur_mu,
        dur_sd=dur_sd,
        dur_min=dur_min,
        dur_max=dur_max,
        locus_mean=locus_mean,
        locus_prec=locus_prec,
        locus_logdet=locus_logdet,
        bigram_nll=bigram_nll,
        unigram_nll=unigram_nll,
    )

    if discriminative_epochs <= 0 and seq_epochs <= 0:
        return model

    # Build multi-condition training views (clean weight 1.0 + noisy missing-feature weight 0.30)
    bmmi_views: list[tuple[np.ndarray, np.ndarray, list[tuple[int, int, int]], float]] = [
        (F, W, segs, 1.0) for _, F, W, _, _, segs, _, _ in clean_cache
    ]
    if multi_cond and P > 2:
        kinds = ("gust_motor", "modulated_r17", "white")
        snrs = (10.0, 6.0, 12.0)
        for idx_u, (x16, _, _, _, _, segs, _, _) in enumerate(clean_cache):
            nk = kinds[idx_u % len(kinds)]
            snr = snrs[idx_u % len(snrs)]
            w_mix = _mix_snr(x16, _synth_train_noise(len(x16), nk, 5000 + idx_u), snr)
            raw_n = extract_raw_frames(w_mix)
            ns_n = analyze_noise_and_speech(
                raw_n["mel"], raw_n["mel_comb"], raw_n["log_rms"], raw_n["harm"],
                raw_n["zcr"], raw_n["flux"], raw_n["burst"], enabled=True,
            )
            if not ns_n["has_speech"]:
                continue
            mel_cn, _ = estimate_and_apply_vessel_inv(
                ns_n["mel_clean"], raw_n["log_rms"], raw_n["harm"], canon_mu, canon_std,
                speech_mask=ns_n["speech_mask"], enabled=True,
            )
            F_n = assemble_features(
                mel_cn, raw_n["log_rms"], raw_n["harm"], raw_n["zcr"], raw_n["flux"], raw_n["burst"],
                speech_mask=ns_n["speech_mask"],
            )
            # Align segment bounds to F_n length
            Tn = F_n.shape[0]
            segs_n = [(f0, min(f1, Tn), pi) for f0, f1, pi in segs if f0 < Tn and min(f1, Tn) > f0]
            bmmi_views.append((F_n, ns_n["feat_weights"], segs_n, 0.30))

    mu_mle = model.mean.copy()
    bg_mle = model.bigram_nll.copy()

    # Pass 3: Multi-Condition Missing-Feature Segment-level bMMI (including sil competition!)
    if discriminative_epochs > 0 and P > 2:
        for _ in range(discriminative_epochs):
            num_mu = np.zeros_like(model.mean)
            den_mu = np.zeros((P, 3, K_SUB), dtype=np.float64)
            for F, W, segs, view_w in bmmi_views:
                if F.shape[0] == 0:
                    continue
                nll, best_k = score_frames_mimi21(model, F, W, use_rank4=True, use_k3=True, return_best_k=True)
                for f0, f1, pi in segs:
                    L = f1 - f0
                    if pi == 0:
                        seg_sc = nll[f0:f1, :, 1].sum(axis=0)
                        slices = ((f0, f1, 1),)
                    elif L >= 3:
                        c1 = f0 + L // 3
                        c2 = f0 + (2 * L) // 3
                        seg_sc = (
                            nll[f0:c1, :, 0].sum(axis=0)
                            + nll[c1:c2, :, 1].sum(axis=0)
                            + nll[c2:f1, :, 2].sum(axis=0)
                        )
                        slices = ((f0, c1, 0), (c1, c2, 1), (c2, f1, 2))
                    elif L == 2:
                        seg_sc = nll[f0 : f0 + 1, :, 0].sum(axis=0) + nll[f0 + 1 : f1, :, 2].sum(axis=0)
                        slices = ((f0, f0 + 1, 0), (f0 + 1, f1, 2))
                    else:
                        seg_sc = nll[f0:f1, :, 1].sum(axis=0)
                        slices = ((f0, f1, 1),)

                    sc_true = float(seg_sc[pi])
                    seg_comp = seg_sc.copy()
                    seg_comp[pi] = 1e18
                    p_riv = int(np.argmin(seg_comp))
                    sc_riv = float(seg_comp[p_riv])
                    gap = bmmi_margin - (sc_riv - sc_true)
                    gamma = view_w / (1.0 + math.exp(-max(-20.0, min(20.0, gap / 8.0))))
                    if gamma < 0.015:
                        continue

                    for a, b, st in slices:
                        if b <= a:
                            continue
                        rst = 1 if p_riv == 0 else st
                        Xm = F[a:b]
                        Wm = W[a:b]
                        # Route each frame's update to its active sub-mean k* (weighted by feature reliability W!)
                        kt_arr = best_k[a:b, pi, st]
                        kr_arr = best_k[a:b, p_riv, rst]
                        for k in range(K_SUB):
                            mt = kt_arr == k
                            if np.any(mt):
                                g_w = gamma * Wm[mt]
                                num_mu[pi, st, k] += np.sum(g_w * (Xm[mt] - model.mean[pi, st, k]), axis=0)
                                den_mu[pi, st, k] += float(np.sum(g_w)) / float(FEAT_DIM)
                            mr = kr_arr == k
                            if np.any(mr):
                                g_w = gamma * Wm[mr]
                                num_mu[p_riv, rst, k] -= np.sum(g_w * (Xm[mr] - model.mean[p_riv, rst, k]), axis=0)
                                den_mu[p_riv, rst, k] += float(np.sum(g_w)) / float(FEAT_DIM)

            step_mu = num_mu / (den_mu[:, :, :, None] + 15.0)
            model.mean = model.mean + bmmi_lr * step_mu + bmmi_l2 * (mu_mle - model.mean)
            # Keep silence's 3 state copies synchronized
            model.mean[0, 0] = model.mean[0, 1]
            model.mean[0, 2] = model.mean[0, 1]

    # Pass 4: Fast Cached-Feature Sequence-level Viterbi-bMMI (updates mean + sil boundary + bigram_nll!)
    if seq_epochs > 0 and P > 2:
        for _ in range(seq_epochs):
            num_mu = np.zeros_like(model.mean)
            den_mu = np.zeros((P, 3, K_SUB), dtype=np.float64)
            d_bg = np.zeros_like(model.bigram_nll)
            for _, F, W, locus, smask, oracle_segs, op, ost in clean_cache:
                T = F.shape[0]
                if T < 4:
                    continue
                hyp_segs, guard = _viterbi_from_precomputed(model, F, W, locus, smask)
                if guard != "ok":
                    continue
                _, best_k = score_frames_mimi21(model, F, W, use_rank4=True, use_k3=True, return_best_k=True)
                hp = np.zeros(T, dtype=np.int32)
                hst = np.ones(T, dtype=np.int32)
                hyp_seq = []
                for sym, a, b in hyp_segs:
                    pi = p2i.get(sym, 0)
                    hyp_seq.append(pi)
                    a = max(0, a)
                    b = min(T, b)
                    if b <= a:
                        continue
                    hp[a:b] = pi
                    L = b - a
                    if pi == 0 or L == 1:
                        hst[a:b] = 1
                    elif L == 2:
                        hst[a] = 0
                        hst[a + 1] = 2
                    else:
                        c1 = a + L // 3
                        c2 = a + (2 * L) // 3
                        hst[a:c1] = 0
                        hst[c1:c2] = 1
                        hst[c2:b] = 2

                for t in np.nonzero(hp != op)[0]:
                    pt = int(op[t])
                    st_t = 1 if pt == 0 else int(ost[t])
                    ph = int(hp[t])
                    st_h = 1 if ph == 0 else int(hst[t])
                    kt = int(best_k[t, pt, st_t])
                    kh = int(best_k[t, ph, st_h])
                    x = F[t]
                    num_mu[pt, st_t, kt] += x - model.mean[pt, st_t, kt]
                    den_mu[pt, st_t, kt] += 1.0
                    num_mu[ph, st_h, kh] -= x - model.mean[ph, st_h, kh]
                    den_mu[ph, st_h, kh] += 1.0

                if seq_lr_bg > 0.0:
                    ref_seq = [pi for _, _, pi in oracle_segs]
                    for a, b in zip(ref_seq[:-1], ref_seq[1:]):
                        d_bg[a, b] -= 1.0
                    for a, b in zip(hyp_seq[:-1], hyp_seq[1:]):
                        d_bg[a, b] += 1.0

            step_mu = num_mu / (den_mu[:, :, :, None] + 25.0)
            model.mean = model.mean + seq_lr_mu * step_mu + bmmi_l2 * (mu_mle - model.mean)
            model.mean[0, 0] = model.mean[0, 1]
            model.mean[0, 2] = model.mean[0, 1]
            if seq_lr_bg > 0.0:
                model.bigram_nll = np.clip(
                    model.bigram_nll + seq_lr_bg * np.tanh(d_bg / 8.0) + 0.12 * (bg_mle - model.bigram_nll),
                    0.1,
                    9.0,
                )

    return model


def decode_mimi21(
    model: Mimi21Model,
    x16: np.ndarray,
    *,
    use_vessel: bool = True,
    use_noise: bool = True,
    use_comb: bool = True,
    use_locus: bool = True,
    allow_short_20ms: bool = True,
    use_rank4: bool = True,
    use_k3: bool = True,
    lm_weight: float = 1.8,
    dur_weight: float = 1.0,
    locus_weight: float = 0.35,
    phone_penalty: float = 0.2,
    acoustic_scale: float = 0.28,
) -> dict:
    """Full-DSP MIMI R21 decode pipeline with per-component ablation switches."""
    raw = extract_raw_frames(x16)
    T = raw["mel"].shape[0]
    ns = analyze_noise_and_speech(
        raw["mel"], raw["mel_comb"], raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"], raw["burst"],
        enabled=use_noise, use_comb=use_comb,
    )
    if not ns["has_speech"] or T < 4:
        return {
            "phones": [],
            "segments": [],
            "guard": "reject_nonspeech",
            "vessel": {"lambda": 1.0, "alpha": 0.0, "c0": 0.0, "voiced_frames": 0},
            "est_snr_db": float(ns["est_snr_db"]),
        }

    mel_c, v_params = estimate_and_apply_vessel_inv(
        ns["mel_clean"], raw["log_rms"], raw["harm"],
        model.canon_mu, model.canon_std,
        speech_mask=ns["speech_mask"],
        enabled=use_vessel,
    )
    feats = assemble_features(
        mel_c, raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"], raw["burst"],
        speech_mask=ns["speech_mask"],
    )
    locus_vec = extract_boundary_locus_51(mel_c, raw["log_rms"], raw["harm"], raw["zcr"])
    segs, guard = _viterbi_from_precomputed(
        model, feats, ns["feat_weights"], locus_vec, ns["speech_mask"],
        est_snr_db=float(ns["est_snr_db"]),
        use_noise=use_noise, use_locus=use_locus, allow_short_20ms=allow_short_20ms,
        use_rank4=use_rank4, use_k3=use_k3,
        lm_weight=lm_weight, dur_weight=dur_weight, locus_weight=locus_weight,
        phone_penalty=phone_penalty, acoustic_scale=acoustic_scale,
    )
    phones = [sym for sym, _, _ in segs if sym != "sil"]
    return {
        "phones": phones,
        "segments": segs,
        "guard": guard,
        "vessel": v_params,
        "est_snr_db": float(ns["est_snr_db"]),
    }
