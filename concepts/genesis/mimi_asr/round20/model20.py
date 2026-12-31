"""Weapon ① & ④: 3-State Diagonal+Rank-4 Acoustic Model, R19 Boundary-Locus Coarticulation,
20 ms Short-Phone HSMM Decoder, and Compact `float16` `.mimi20` Binary Codec.

Zero neural weights, zero word dictionary, pure DSP + statistical geometry.
"""

from __future__ import annotations

import math
import struct
from dataclasses import dataclass
from pathlib import Path
import numpy as np

from dsp20 import FEAT_DIM, N_MELS, assemble_features, extract_raw_frames
from noise20 import analyze_noise_and_speech
from vessel_norm20 import estimate_and_apply_vessel_inv, fit_canonical_vowel_template

MAGIC = b"MIMI20\x00\x01"
RANK = 4
LOCUS_DIM = N_MELS + 3  # 24 Mel step (right20ms - left20ms) + (harm_diff, rms_diff, zcr_diff) = 27

# Phones folded to canonical Japanese phoneme inventory (matching round19 & HuBERT folded eval)
def norm_phone(sym: str) -> str:
    if sym in ("sil", "pau", "sp", "_"):
        return "sil"
    if sym == "I":
        return "i"
    if sym == "U":
        return "u"
    return sym


# Broad articulatory classes for boundary-locus generalization across unseen speakers/words
PHONE_CLASS_NAMES = (
    "sil",      # 0: silence / pause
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


def extract_boundary_locus(
    mel_canon: np.ndarray,
    log_rms: np.ndarray,
    harm: np.ndarray,
    zcr: np.ndarray,
) -> np.ndarray:
    """Compute R19-inspired 20 ms flanking acoustic transition vector at every candidate boundary t.

    b[t] = [mean(mel[t:t+2]) - mean(mel[t-2:t]), harm_diff, rel_rms_diff, zcr_diff]  (27 dims).
    """
    T = mel_canon.shape[0]
    out = np.zeros((T, LOCUS_DIM), dtype=np.float64)
    if T < 4:
        return out
    # Left 20 ms = frames [t-2, t-1], Right 20 ms = frames [t, t+1]
    left_m = 0.5 * (mel_canon[:-3] + mel_canon[1:-2])
    right_m = 0.5 * (mel_canon[2:-1] + mel_canon[3:])
    # Align at boundary index t in 2..T-1 (i.e. t=2..T-2 has full 2 frames on each side)
    n_mid = T - 3
    out[2 : 2 + n_mid, :N_MELS] = right_m - left_m
    out[2 : 2 + n_mid, N_MELS] = 0.5 * (harm[2:-1] + harm[3:]) - 0.5 * (harm[:-3] + harm[1:-2])
    out[2 : 2 + n_mid, N_MELS + 1] = np.clip(
        (0.5 * (log_rms[2:-1] + log_rms[3:]) - 0.5 * (log_rms[:-3] + log_rms[1:-2])) / 4.0,
        -2.5,
        2.5,
    )
    out[2 : 2 + n_mid, N_MELS + 2] = (
        0.5 * (zcr[2:-1] + zcr[3:]) - 0.5 * (zcr[:-3] + zcr[1:-2])
    ) * 4.0
    out[1] = out[2]
    out[0] = out[2]
    out[-1] = out[-2]
    return out


def _fit_diag_rank4_precision(
    X: np.ndarray,
    global_var: np.ndarray,
    shrink: float = 0.40,
    rank: int = RANK,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, float]:
    """Fit Diagonal + Rank-R precision matrix Σ⁻¹ ≈ diag(d) + U^T U (positive-definite).

    Returns (mean[D], diag_prec[D], U[R, D], log_det_sigma).
    Uses Empirical-Bayes shrinkage toward pooled within-phone variance + proportional
    variance floor so rare phones never develop degenerate log-determinant holes.
    """
    n, D = X.shape
    mu = X.mean(axis=0)
    xc = X - mu
    var_emp = np.mean(xc * xc, axis=0)
    # Empirical-Bayes shrinkage toward pooled within-phone diagonal variance
    alpha = max(shrink, 20.0 / (n + 20.0))
    var_reg = (1.0 - alpha) * var_emp + alpha * global_var
    # Proportional floor per dimension prevents Δ/ΔΔ dimensions from collapsing log_det
    var_reg = np.maximum(0.35 * global_var, var_reg)
    var_reg = np.maximum(0.05, var_reg)

    # Diagonal baseline precision
    diag_prec = 1.0 / var_reg
    log_det = float(np.sum(np.log(var_reg)))

    U = np.zeros((rank, D), dtype=np.float64)
    if n >= 24 and rank > 0:
        inv_std = np.sqrt(diag_prec)
        xw = xc * inv_std
        corr_shrink = max(0.40, 30.0 / (n + 30.0))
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
                boost = math.sqrt((1.0 / lam) - 1.0)
                boost = min(boost, 2.5)
                U[k_out] = boost * eigvecs[:, idx] * inv_std
                ld_corr += math.log(lam)
                k_out += 1
        log_det += ld_corr

    return mu, diag_prec, U, log_det


@dataclass
class Mimi20Model:
    vocab: list[str]            # length P (index 0 = "sil")
    canon_mu: np.ndarray        # [24]
    canon_std: np.ndarray       # [24]
    # Per-phone 3-state (onset, nucleus, coda) parameters: shape [P, 3, ...]
    # (For sil index 0, all 3 states hold the same silence model.)
    mean: np.ndarray            # [P, 3, D]
    diag_prec: np.ndarray       # [P, 3, D]
    U: np.ndarray               # [P, 3, RANK, D]
    log_det: np.ndarray         # [P, 3]
    # Duration log-normal priors per phone: (mu_log_dur, sd_log_dur, min_frames, max_frames)
    dur_mu: np.ndarray          # [P]
    dur_sd: np.ndarray          # [P]
    dur_min: np.ndarray         # [P] int32
    dur_max: np.ndarray         # [P] int32
    # R19 Boundary-Locus class-pair transition model: [N_CLASSES, N_CLASSES, LOCUS_DIM]
    locus_mean: np.ndarray      # [C, C, 27]
    locus_prec: np.ndarray      # [C, C, 27]
    locus_logdet: np.ndarray    # [C, C]
    # Smoothed phone bigram negative log-probability: [P, P] (-log P(next | prev))
    bigram_nll: np.ndarray      # [P, P]
    unigram_nll: np.ndarray     # [P]

    def save_mimi20(self, path: str | Path) -> int:
        """Serialize model to compact IEEE-754 float16 `.mimi20` binary format. Returns bytes written."""
        P = len(self.vocab)
        buf = bytearray()
        buf.extend(MAGIC)
        buf.extend(struct.pack("<HHHHH", P, FEAT_DIM, RANK, N_CLASSES, LOCUS_DIM))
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
    def load_mimi20(cls, path: str | Path) -> "Mimi20Model":
        data = Path(path).read_bytes()
        if data[:8] != MAGIC:
            raise ValueError("invalid .mimi20 magic")
        off = 8
        P, D, R, C, LD = struct.unpack_from("<HHHHH", data, off)
        off += 10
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
        mean = take("<f2", (P, 3, D))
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


def train_mimi20(
    utterances: list[tuple[np.ndarray, list[tuple[float, float, str]]]],
    *,
    discriminative_epochs: int = 10,
    bmmi_lr: float = 0.22,
    bmmi_margin: float = 12.0,
    bmmi_l2: float = 0.06,
) -> Mimi20Model:
    """Train MIMI R20 strictly from labeled (x16, [(start_s, end_s, phone), ...]) tuples.

    Pass 1-2 fit Empirical-Bayes Diagonal+Rank-4 MLE parameters.
    Pass 3 (when discriminative_epochs > 0) runs Segment-level Boosted-MMI discriminative
    mean refinement with an MLE L2 anchor, sharpening confusable phone boundaries while
    keeping `.mimi20` byte size (81.8 KB) and inference speed completely unchanged.
    """
    # Pass 1: extract raw frames & fit canonical VesselOp voiced-vowel template
    raw_cache = []
    voiced_mels = []
    vocab_set = set()
    for x16, segs in utterances:
        raw = extract_raw_frames(x16)
        raw_cache.append((raw, segs))
        T = raw["mel"].shape[0]
        for s_s, e_s, sym in segs:
            p = norm_phone(sym)
            vocab_set.add(p)
            if p in ("a", "i", "u", "e", "o"):
                f0 = max(0, int(round(s_s * 100.0)))
                f1 = min(T, int(round(e_s * 100.0)))
                if f1 > f0:
                    voiced_mels.append(raw["mel"][f0:f1])

    vocab = ["sil"] + sorted(p for p in vocab_set if p != "sil")
    p2i = {p: i for i, p in enumerate(vocab)}
    P = len(vocab)

    tmpl = fit_canonical_vowel_template(np.vstack(voiced_mels))
    canon_mu = tmpl["canon_mu"]
    canon_std = tmpl["canon_std"]

    # Pass 2: canonicalize each training utterance with VesselOp⁻¹ and collect 3-state & locus stats
    state_frames: list[list[list[np.ndarray]]] = [[[] for _ in range(3)] for _ in range(P)]
    utt_cache: list[tuple[np.ndarray, list[tuple[int, int, int]]]] = []
    dur_lists: list[list[int]] = [[] for _ in range(P)]
    locus_lists: list[list[list[np.ndarray]]] = [[[] for _ in range(N_CLASSES)] for _ in range(N_CLASSES)]
    all_locus = []
    bigram_counts = np.full((P, P), 0.25, dtype=np.float64)
    unigram_counts = np.full(P, 0.5, dtype=np.float64)

    for raw, segs in raw_cache:
        ns = analyze_noise_and_speech(
            raw["mel"], raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"], enabled=True
        )
        mel_c, _ = estimate_and_apply_vessel_inv(
            ns["mel_clean"], raw["log_rms"], raw["harm"], canon_mu, canon_std,
            speech_mask=ns["speech_mask"], enabled=True,
        )
        feats = assemble_features(
            mel_c, raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"], speech_mask=ns["speech_mask"]
        )
        locus = extract_boundary_locus(mel_c, raw["log_rms"], raw["harm"], raw["zcr"])
        T = feats.shape[0]
        parsed_segs: list[tuple[int, int, int]] = []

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
                # Silence: all 3 states share the same silence distribution
                for st in range(3):
                    state_frames[0][st].append(feats[f0:f1])
            elif L >= 3:
                c1 = f0 + max(1, L // 3)
                c2 = f0 + max(c1 - f0 + 1, (2 * L) // 3)
                c2 = min(c2, f1 - 1)
                state_frames[pi][0].append(feats[f0:c1])
                state_frames[pi][1].append(feats[c1:c2])
                state_frames[pi][2].append(feats[c2:f1])
            elif L == 2:
                state_frames[pi][0].append(feats[f0 : f0 + 1])
                state_frames[pi][1].append(feats[f0 : f1])
                state_frames[pi][2].append(feats[f1 - 1 : f1])
            else:
                for st in range(3):
                    state_frames[pi][st].append(feats[f0:f1])

        utt_cache.append((feats, parsed_segs))

    # Compute pooled within-phone variance across SPEECH phones (excluding silence!)
    # so rare phones shrink toward true within-phone acoustic variance instead of speech-vs-silence variance.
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

    mean = np.zeros((P, 3, FEAT_DIM), dtype=np.float64)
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
            mu, dp, u_mat, ld = _fit_diag_rank4_precision(Xs, global_var)
            mean[pi, st] = mu
            diag_prec[pi, st] = dp
            U[pi, st] = u_mat
            log_det[pi, st] = ld

    # Duration priors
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
            ld = np.log(np.maximum(1.0, d))
            dur_mu[pi] = float(ld.mean())
            dur_sd[pi] = float(max(0.32, min(0.85, ld.std() + 0.15)))
            dur_min[pi] = 2 if p in SHORT_PHONES else 3
            dur_max[pi] = int(max(18, min(32, int(np.percentile(d, 98)) + 4)))

    # R19 Boundary-Locus class-pair models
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

    # Bigram & Unigram NLL
    row_sums = bigram_counts.sum(axis=1, keepdims=True)
    bigram_nll = -np.log(bigram_counts / row_sums)
    unigram_nll = -np.log(unigram_counts / unigram_counts.sum())

    model = Mimi20Model(
        vocab=vocab,
        canon_mu=canon_mu,
        canon_std=canon_std,
        mean=mean,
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

    if discriminative_epochs > 0 and P > 2:
        # Pass 3: Segment-level Boosted-MMI (soft-margin competing-phone mean refinement)
        # with an MLE L2 anchor. Sharpens confusable phone boundaries (a/o, i/e, k/t, N/n)
        # without adding a single byte to `.mimi20` or a single FLOP to inference.
        mu_mle = model.mean.copy()
        w_cache = [np.ones_like(F) for F, _ in utt_cache]
        for _ in range(discriminative_epochs):
            num_mu = np.zeros_like(model.mean)
            den_mu = np.zeros((P, 3), dtype=np.float64)
            for (F, segs), W in zip(utt_cache, w_cache):
                if F.shape[0] == 0:
                    continue
                nll = score_frames_mimi20(model, F, W, use_rank4=True)
                for f0, f1, pi in segs:
                    if pi == 0:
                        continue
                    L = f1 - f0
                    if L >= 3:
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
                    seg_comp[0] = 1e18
                    p_riv = int(np.argmin(seg_comp))
                    sc_riv = float(seg_comp[p_riv])
                    gap = bmmi_margin - (sc_riv - sc_true)
                    gamma = 1.0 / (1.0 + math.exp(-max(-20.0, min(20.0, gap / 8.0))))
                    if gamma < 0.02:
                        continue
                    for a, b, st in slices:
                        if b <= a:
                            continue
                        Xm = F[a:b]
                        cnt = float(b - a) * gamma
                        num_mu[pi, st] += gamma * (Xm - model.mean[pi, st]).sum(axis=0)
                        den_mu[pi, st] += cnt
                        num_mu[p_riv, st] -= gamma * (Xm - model.mean[p_riv, st]).sum(axis=0)
                        den_mu[p_riv, st] += cnt
            step_mu = num_mu / (den_mu[:, :, None] + 15.0)
            model.mean = model.mean + bmmi_lr * step_mu + bmmi_l2 * (mu_mle - model.mean)

    return model


def score_frames_mimi20(
    model: Mimi20Model,
    feats: np.ndarray,
    weights: np.ndarray,
    use_rank4: bool = True,
) -> np.ndarray:
    """Compute per-frame negative log-likelihood [T, P, 3] with Bayesian missing-feature marginalization."""
    T, D = feats.shape
    P = len(model.vocab)
    # Reshape states as S = P * 3 for vectorized BLAS speed
    S = P * 3
    mu = model.mean.reshape(S, D)
    dp = model.diag_prec.reshape(S, D)
    ld = model.log_det.reshape(S)
    w_mean = weights.mean(axis=1)  # [T]

    # Diagonal weighted Mahalanobis: sum_j w[t,j] * dp[s,j] * (x[t,j] - mu[s,j])^2
    # Expanded cleanly via matrix multiplication for speed:
    # sum_j (w*x^2)*dp - 2*(w*x)*(dp*mu) + w*(dp*mu^2)
    wx = weights * feats             # [T, D]
    wx2 = wx * feats                 # [T, D]
    dp_mu = dp * mu                  # [S, D]
    dp_mu2 = dp_mu * mu              # [S, D]
    quad = wx2 @ dp.T - 2.0 * (wx @ dp_mu.T) + weights @ dp_mu2.T  # [T, S]

    if use_rank4:
        # Rank-4 correction matching W^(1/2) Sigma^-1 W^(1/2):
        # sum_r (sum_j sqrt(w[t,j]) * U[s,r,j] * (x[t,j] - mu[s,j]))^2
        sw = np.sqrt(weights)                # [T, D]
        swx = sw * feats                     # [T, D]
        U_flat = model.U.reshape(S, RANK, D)
        for r in range(RANK):
            Ur = U_flat[:, r, :]             # [S, D]
            Ur_mu = Ur * mu                  # [S, D]
            proj = swx @ Ur.T - sw @ Ur_mu.T # [T, S]
            quad += proj * proj

    nll = 0.5 * (quad + w_mean[:, None] * ld[None, :])
    return nll.reshape(T, P, 3)


def decode_mimi20(
    model: Mimi20Model,
    x16: np.ndarray,
    *,
    use_vessel: bool = True,
    use_noise: bool = True,
    use_locus: bool = True,
    allow_short_20ms: bool = True,
    use_rank4: bool = True,
    lm_weight: float = 1.5,
    dur_weight: float = 1.0,
    locus_weight: float = 0.35,
    phone_penalty: float = 0.8,
    acoustic_scale: float = 0.28,
) -> dict:
    """Full-DSP MIMI R20 decode pipeline with per-weapon ablation switches."""
    raw = extract_raw_frames(x16)
    T = raw["mel"].shape[0]
    ns = analyze_noise_and_speech(
        raw["mel"], raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"], enabled=use_noise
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
        mel_c, raw["log_rms"], raw["harm"], raw["zcr"], raw["flux"],
        speech_mask=ns["speech_mask"],
    )
    locus_vec = extract_boundary_locus(mel_c, raw["log_rms"], raw["harm"], raw["zcr"])
    nll = score_frames_mimi20(model, feats, ns["feat_weights"], use_rank4=use_rank4) * acoustic_scale

    # Hard-mask non-speech frames outside speech islands to silence (prevents 0 dB hallucinations!)
    speech_mask = ns["speech_mask"]
    if use_noise:
        non_sp = ~speech_mask
        if np.any(non_sp):
            nll[non_sp, 1:, :] += 25.0

    P = len(model.vocab)
    # Prefix sums of per-state acoustic costs for O(1) segment evaluation
    # pref[t, p, st] = sum_{k=0..t-1} nll[k, p, st]
    pref = np.zeros((T + 1, P, 3), dtype=np.float64)
    pref[1:] = np.cumsum(nll, axis=0)

    # Precompute boundary-locus class-pair NLL at every frame t: locus_nll[t, ca, cb]
    if use_locus:
        lm_c = model.locus_mean  # [C, C, 27]
        lp_c = model.locus_prec  # [C, C, 27]
        lld_c = model.locus_logdet  # [C, C]
        CC = N_CLASSES * N_CLASSES
        lm_f = lm_c.reshape(CC, LOCUS_DIM)
        lp_f = lp_c.reshape(CC, LOCUS_DIM)
        lld_f = lld_c.reshape(CC)
        b2 = locus_vec * locus_vec
        q_l = b2 @ lp_f.T - 2.0 * (locus_vec @ (lp_f * lm_f).T) + np.sum(lp_f * lm_f * lm_f, axis=1)[None, :]
        locus_nll = (0.5 * (q_l + lld_f[None, :]) * (locus_weight / float(LOCUS_DIM)) * 8.0).reshape(T, N_CLASSES, N_CLASSES)
        # Zero-mean center per frame (log-odds preference: negative bonus for good boundaries,
        # positive penalty for mismatched ones — zero hidden boundary-tax deletion bias!)
        locus_nll -= locus_nll.mean(axis=(1, 2), keepdims=True)
        np.clip(locus_nll, -2.0, 2.0, out=locus_nll)
    else:
        locus_nll = None

    p_cls = np.array([phone_class_id(p) for p in model.vocab], dtype=np.int32)
    d_min = model.dur_min.copy()
    if not allow_short_20ms:
        d_min[1:] = np.maximum(d_min[1:], 3)
    d_max = model.dur_max

    # Precompute duration NLL table [P, max_d + 1]
    max_d_all = int(d_max.max())
    dur_cost = np.zeros((P, max_d_all + 1), dtype=np.float64)
    for pi in range(P):
        for d in range(1, max_d_all + 1):
            z = (math.log(float(d)) - model.dur_mu[pi]) / model.dur_sd[pi]
            c = 0.5 * z * z + math.log(model.dur_sd[pi])
            if pi > 0 and d == 2:
                # Slight extra prior on 20 ms phones so only locus-backed short phones fire
                c += 0.55
            dur_cost[pi, d] = dur_weight * c

    # Segmental HSMM Viterbi DP in O(T * (P^2 + D_max * P)):
    # Precompute entry_cost[t0, p] = min_{pp} (dp[t0, pp] + trans[pp, p] + locus[t0, cls(pp), cls(p)])
    # once per finalized frame t0 instead of repeating it inside the duration loop!
    INF = 1e18
    dp = np.full((T + 1, P), INF, dtype=np.float64)
    bp_prev_p = np.full((T + 1, P), -1, dtype=np.int32)
    bp_prev_t = np.full((T + 1, P), -1, dtype=np.int32)

    entry_cost = np.full((T + 1, P), INF, dtype=np.float64)
    entry_pp = np.full((T + 1, P), -1, dtype=np.int32)
    entry_cost[0] = lm_weight * model.unigram_nll

    # Precompute transition matrix: trans[prev_p, cur_p]
    trans = lm_weight * model.bigram_nll.copy()
    # Disallow self-transition for identical speech phone (merge into longer duration),
    # BUT ALLOW sil -> sil with 0 cost so arbitrarily long multi-second silence padding
    # (e.g. 5s/30s digital silence around sparse 6-phone speech) never forces fake insertions!
    np.fill_diagonal(trans, INF)
    trans[0, 0] = 0.0

    for t in range(2, T + 1):
        for p in range(P):
            lo_d = int(d_min[p])
            hi_d = min(t, int(d_max[p]))
            if hi_d < lo_d:
                continue
            pen = 0.0 if p == 0 else phone_penalty
            best_val = INF
            best_pp = -1
            best_pt = -1

            for d in range(lo_d, hi_d + 1):
                t0 = t - d
                ec = float(entry_cost[t0, p])
                if ec >= INF * 0.5:
                    continue
                # 3-state segmental acoustic cost in O(1) via prefix sums!
                if p == 0:
                    ac = pref[t, 0, 1] - pref[t0, 0, 1]
                elif d >= 3:
                    c1 = t0 + d // 3
                    c2 = t0 + (2 * d) // 3
                    ac = (
                        (pref[c1, p, 0] - pref[t0, p, 0])
                        + (pref[c2, p, 1] - pref[c1, p, 1])
                        + (pref[t, p, 2] - pref[c2, p, 2])
                    )
                else:
                    # d == 2: onset + coda
                    ac = (pref[t0 + 1, p, 0] - pref[t0, p, 0]) + (pref[t, p, 2] - pref[t0 + 1, p, 2])

                cand = ec + ac + dur_cost[p, d] + pen
                if cand < best_val:
                    best_val = cand
                    best_pp = int(entry_pp[t0, p])
                    best_pt = t0

            dp[t, p] = best_val
            bp_prev_p[t, p] = best_pp
            bp_prev_t[t, p] = best_pt

        # Precompute best transition entry into every phone p starting at boundary t (O(P^2) once!)
        if t < T:
            mat = dp[t][:, None] + trans  # [P_prev, P_cur]
            if locus_nll is not None:
                mat = mat + locus_nll[t][p_cls[:, None], p_cls[None, :]]
            best_pp_row = np.argmin(mat, axis=0)
            entry_pp[t] = best_pp_row
            entry_cost[t] = mat[best_pp_row, np.arange(P)]

    # Backtrack from best ending state at T
    end_p = int(np.argmin(dp[T]))
    if dp[T, end_p] >= INF * 0.5:
        return {
            "phones": [],
            "segments": [],
            "guard": "no_path",
            "vessel": v_params,
            "est_snr_db": float(ns["est_snr_db"]),
        }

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

    phones = [sym for sym, _, _ in segs if sym != "sil"]
    return {
        "phones": phones,
        "segments": segs,
        "guard": "ok",
        "vessel": v_params,
        "est_snr_db": float(ns["est_snr_db"]),
    }
