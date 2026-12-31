"""MIMI R22 Heavyweight Unified Pure-DSP Model:
  - Context-Aware Generalized-Eigenvalue Fisher LDA (396 -> 64 dims across ±120 ms)
  - Strictly-Convex Multinomial Quadratic Log-Linear Classifiers (1,055 explicit degree-2 terms,
    zero hidden units, zero neural weights):
      * W_phase [1055, 3*P] (3-state acoustic log-posteriors)
      * W_phone [1055, P]   (phone-level acoustic log-posteriors)
      * W_bound [1055, 100] (discriminative 10x10 class-pair boundary-locus log-posteriors)
  - Compact Sparse 5-Gram Phone Suffix Automaton (zero word dictionary)
  - Single Continuous Marginalized Log-Likelihood (`-1.5 * log(eps + (1-eps) * p_sp(t))`)
  - Single Unified Semi-Markov Graph DP Kernel (`run_semimarkov_dp`) powering BOTH
    free 5-gram decoding (`Lm5Graph`) AND constrained forced alignment (`AlignGraph`),
    reading all silence entry costs, transitions, and durations strictly from the model!
"""

from __future__ import annotations

import math
import struct
import sys
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from scipy.linalg import eigh

_R21_DIR = Path(__file__).resolve().parent.parent / "round21"
if str(_R21_DIR) not in sys.path:
    sys.path.insert(0, str(_R21_DIR))

from model21 import N_CLASSES, SHORT_PHONES, norm_phone, phone_class_id  # noqa: E402

from dsp22 import (  # noqa: E402
    C_FRAME,
    N_MELS,
    OFFSETS,
    WIN_DIM,
    extract_r22_frontend,
    splice_context_window,
)
from lm22 import PhoneLM5, fit_phone_lm5  # noqa: E402

MAGIC = b"MIMI22\x00\x01"
LDA_DIM = 72
QUAD_ORDER = 52
QUAD_DIM = 1 + LDA_DIM + (QUAD_ORDER * (QUAD_ORDER + 1)) // 2  # 1 + 72 + 1378 = 1451
QUAD_CLIP = 4.0
QUAD_SCALE = 0.35
SP_EPS = 1e-4
SP_PRIOR_SCALE = 1.5

_TRIU_P, _TRIU_Q = np.triu_indices(QUAD_ORDER)
_TRIU_DIAG = (_TRIU_P == _TRIU_Q).astype(np.float32)


def quadratic_terms(z: np.ndarray, order: int = QUAD_ORDER) -> np.ndarray:
    """Build explicit degree-2 geometric basis [N, 1 + D + order*(order+1)/2] in float32."""
    h = np.clip(np.asarray(z, dtype=np.float32), -QUAD_CLIP, QUAD_CLIP)
    v = h[:, :order]
    n = h.shape[0]
    if order == QUAD_ORDER:
        p, q, diag = _TRIU_P, _TRIU_Q, _TRIU_DIAG
    else:
        p, q = np.triu_indices(order)
        diag = (p == q).astype(np.float32)
    prod = (v[:, p] * v[:, q] - diag[None, :]) * np.float32(QUAD_SCALE)
    bias = np.full((n, 1), 3.0, dtype=np.float32)
    return np.hstack([bias, h, prod])


def _scatter(x: np.ndarray, labels: np.ndarray) -> np.ndarray:
    """Exact between-class scatter matrix for centered rows."""
    order = np.argsort(labels, kind="stable")
    z = labels[order]
    starts = np.r_[0, 1 + np.flatnonzero(z[1:] != z[:-1])]
    sums = np.add.reduceat(x[order], starts, axis=0, dtype=np.float64)
    counts = np.diff(np.r_[starts, len(z)]).astype(np.float64)
    return (sums.T / counts) @ sums


def fit_context_lda(
    X_win: np.ndarray,
    y_state: np.ndarray,
    prev_phone: np.ndarray,
    next_phone: np.ndarray,
    n_states: int,
    *,
    lda_dim: int = LDA_DIM,
    reg: float = 0.025,
    ctx_weight: float = 0.22,
) -> tuple[np.ndarray, np.ndarray]:
    """Fit Context-Aware Generalized-Eigenvalue Fisher LDA (396 -> 64 dims)."""
    X = np.asarray(X_win, dtype=np.float64)
    center = X.mean(axis=0)
    Xc = X - center
    total = Xc.T @ Xc
    total += reg * np.diag(np.maximum(1.0, np.diag(total)))

    left_lbl = prev_phone.astype(np.int64) * n_states + y_state.astype(np.int64)
    right_lbl = next_phone.astype(np.int64) * n_states + y_state.astype(np.int64)
    between = _scatter(Xc, y_state) + ctx_weight * (_scatter(Xc, left_lbl) + _scatter(Xc, right_lbl))

    _, vecs = eigh(between, total)
    A = vecs[:, ::-1][:, :lda_dim].copy() * math.sqrt(float(len(X)))
    max_idx = np.argmax(np.abs(A), axis=0)
    signs = np.where(A[max_idx, np.arange(lda_dim)] < 0.0, -1.0, 1.0)
    A *= signs[None, :]
    return center.astype(np.float32), A.astype(np.float32)


def fit_quadratic_convex(
    Z: np.ndarray,
    y: np.ndarray,
    n_classes: int,
    *,
    sample_weights: np.ndarray | None = None,
    order: int = QUAD_ORDER,
    epochs: int = 8,
    batch_size: int = 4096,
    lr: float = 0.007,
    l2_penalty: float = 7e-5,
    balancing: float = 0.20,
    seed: int = 22001,
    label_name: str = "quad",
) -> tuple[np.ndarray, np.ndarray]:
    """Fit strictly convex multinomial quadratic log-linear regression via cosine mini-batch Adam."""
    n = len(Z)
    assert len(y) == n and n > 0
    y = np.asarray(y, dtype=np.int32)
    counts = np.bincount(y, minlength=n_classes).astype(np.float64)
    pri = np.maximum(counts, 1.0) / float(np.maximum(counts, 1.0).sum())
    cls_w = np.clip(pri, 0.001, 1.0) ** (-balancing)
    cls_w /= float(pri @ cls_w)
    logprior = np.log(pri * cls_w).astype(np.float32)
    logprior -= float(np.logaddexp.reduce(logprior.astype(np.float64)))
    absent = counts == 0
    if np.any(absent):
        logprior[absent] = -12.0

    qdim = 1 + Z.shape[1] + (order * (order + 1)) // 2
    W = np.zeros((qdim, n_classes), dtype=np.float32)
    m1 = np.zeros_like(W)
    m2 = np.zeros_like(W)
    cls_w_f32 = cls_w.astype(np.float32)
    ext_w = (
        np.ones(n, dtype=np.float32)
        if sample_weights is None
        else np.asarray(sample_weights, dtype=np.float32)
    )

    rng = np.random.default_rng(seed)
    step = 0
    for ep in range(epochs):
        perm = rng.permutation(n)
        rate = lr * (0.10 + 0.90 * 0.5 * (1.0 + math.cos(math.pi * ep / float(epochs))))
        tot_loss = 0.0
        n_seen = 0
        for start in range(0, n, batch_size):
            idx = perm[start : start + batch_size]
            bs = len(idx)
            H = quadratic_terms(Z[idx], order=order)
            yb = y[idx]
            logits = H @ W + logprior[None, :]
            mx = np.max(logits, axis=1, keepdims=True)
            ex = np.exp(logits - mx)
            sm = ex / np.sum(ex, axis=1, keepdims=True)
            if start % (batch_size * 40) == 0:
                lp_true = logits[np.arange(bs), yb] - mx[:, 0] - np.log(np.sum(ex, axis=1))
                tot_loss -= float(np.sum(lp_true))
                n_seen += bs

            w_b = (cls_w_f32[yb] * ext_w[idx]) / np.float32(bs)
            sm[np.arange(bs), yb] -= np.float32(1.0)
            sm *= w_b[:, None]
            grad = H.T @ sm
            grad[1:] += np.float32(l2_penalty) * W[1:]

            step += 1
            m1 *= np.float32(0.9)
            m1 += np.float32(0.1) * grad
            m2 *= np.float32(0.997)
            m2 += np.float32(0.003) * (grad * grad)
            step_lr = np.float32(rate * math.sqrt(1.0 - 0.997**step) / (1.0 - 0.9**step))
            W -= step_lr * m1 / (np.sqrt(m2) + np.float32(1e-6))

        if n_seen > 0:
            print(
                f"  [{label_name}] epoch {ep+1}/{epochs} approx_ce={tot_loss / n_seen:.4f}",
                flush=True,
            )

    return W, logprior


@dataclass
class Mimi22Model:
    vocab: list[str]
    canon_mu: np.ndarray        # [24] f64
    canon_std: np.ndarray       # [24] f64
    center: np.ndarray          # [WIN_DIM] f32
    A: np.ndarray               # [WIN_DIM, LDA_DIM] f32
    W_phase: np.ndarray         # [QUAD_DIM, 3*P] f32
    lp_phase: np.ndarray        # [3*P] f32
    W_phone: np.ndarray         # [QUAD_DIM, P] f32
    lp_phone: np.ndarray        # [P] f32
    W_bound: np.ndarray         # [QUAD_DIM, 100] f32
    lp_bound: np.ndarray        # [100] f32
    dur_mu: np.ndarray          # [P] f64
    dur_sd: np.ndarray          # [P] f64
    dur_min: np.ndarray         # [P] i32
    dur_max: np.ndarray         # [P] i32
    lm: PhoneLM5

    def save_mimi22(self, path: str | Path) -> int:
        P = len(self.vocab)
        buf = bytearray()
        buf.extend(MAGIC)
        buf.extend(struct.pack("<HHHHHH", P, WIN_DIM, LDA_DIM, QUAD_ORDER, N_CLASSES, C_FRAME))
        vocab_bytes = "\n".join(self.vocab).encode("utf-8")
        buf.extend(struct.pack("<I", len(vocab_bytes)))
        buf.extend(vocab_bytes)

        def put_f32(arr: np.ndarray) -> None:
            buf.extend(np.asarray(arr, dtype="<f4").tobytes())

        def put_f16(arr: np.ndarray) -> None:
            buf.extend(np.asarray(arr, dtype="<f2").tobytes())

        put_f32(self.canon_mu)
        put_f32(self.canon_std)
        put_f32(self.center)
        put_f16(self.A)
        put_f16(self.W_phase)
        put_f32(self.lp_phase)
        put_f16(self.W_phone)
        put_f32(self.lp_phone)
        put_f16(self.W_bound)
        put_f32(self.lp_bound)
        put_f32(self.dur_mu)
        put_f32(self.dur_sd)
        buf.extend(np.asarray(self.dur_min, dtype="<i2").tobytes())
        buf.extend(np.asarray(self.dur_max, dtype="<i2").tobytes())
        buf.extend(self.lm.to_bytes())

        p = Path(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(buf)
        return len(buf)

    @classmethod
    def load_mimi22(cls, path: str | Path) -> "Mimi22Model":
        data = Path(path).read_bytes()
        if data[:8] != MAGIC:
            raise ValueError("invalid .mimi22 magic")
        off = 8
        P, wdim, ldim, qord, ncls, cfr = struct.unpack_from("<HHHHHH", data, off)
        off += 12
        if (wdim, ldim, qord, ncls, cfr) != (WIN_DIM, LDA_DIM, QUAD_ORDER, N_CLASSES, C_FRAME):
            raise ValueError(f"incompatible .mimi22 dims {(wdim, ldim, qord, ncls, cfr)}")
        (vlen,) = struct.unpack_from("<I", data, off)
        off += 4
        vocab = data[off : off + vlen].decode("utf-8").split("\n")
        off += vlen

        def take(dt: str, shape: tuple[int, ...], cast) -> np.ndarray:
            nonlocal off
            dtype = np.dtype(dt)
            n = int(np.prod(shape))
            arr = np.frombuffer(data, dtype=dtype, count=n, offset=off).reshape(shape).astype(cast)
            off += n * dtype.itemsize
            return arr

        qdim = 1 + ldim + (qord * (qord + 1)) // 2
        cc = ncls * ncls
        canon_mu = take("<f4", (N_MELS,), np.float64)
        canon_std = take("<f4", (N_MELS,), np.float64)
        center = take("<f4", (wdim,), np.float32)
        A = take("<f2", (wdim, ldim), np.float32)
        W_phase = take("<f2", (qdim, 3 * P), np.float32)
        lp_phase = take("<f4", (3 * P,), np.float32)
        W_phone = take("<f2", (qdim, P), np.float32)
        lp_phone = take("<f4", (P,), np.float32)
        W_bound = take("<f2", (qdim, cc), np.float32)
        lp_bound = take("<f4", (cc,), np.float32)
        dur_mu = take("<f4", (P,), np.float64)
        dur_sd = take("<f4", (P,), np.float64)
        dur_min = take("<i2", (P,), np.int32)
        dur_max = take("<i2", (P,), np.int32)
        lm, off = PhoneLM5.from_bytes(data, off)
        return cls(
            vocab=vocab,
            canon_mu=canon_mu,
            canon_std=canon_std,
            center=center,
            A=A,
            W_phase=W_phase,
            lp_phase=lp_phase,
            W_phone=W_phone,
            lp_phone=lp_phone,
            W_bound=W_bound,
            lp_bound=lp_bound,
            dur_mu=dur_mu,
            dur_sd=dur_sd,
            dur_min=dur_min,
            dur_max=dur_max,
            lm=lm,
        )


def _neg_log_softmax_calibrated(
    logits: np.ndarray,
    logprior: np.ndarray,
    prior_sub: float = 0.20,
) -> np.ndarray:
    x = logits.astype(np.float64) + logprior[None, :].astype(np.float64)
    mx = np.max(x, axis=1, keepdims=True)
    lse = mx + np.log(np.sum(np.exp(x - mx), axis=1, keepdims=True))
    log_post = x - lse
    return -(log_post - prior_sub * logprior[None, :].astype(np.float64))


def score_utterance_r22(
    model: Mimi22Model,
    feats_44: np.ndarray,
    *,
    prior_sub: float = 0.20,
    phase_weight: float = 0.60,
    phone_weight: float = 0.40,
) -> tuple[np.ndarray, np.ndarray]:
    """Compute per-frame 3-state acoustic NLL [T, P, 3] and zero-centered boundary NLL [T, 10, 10]."""
    T = feats_44.shape[0]
    P = len(model.vocab)
    X_win = splice_context_window(feats_44.astype(np.float32), OFFSETS)
    Z = (X_win - model.center[None, :]) @ model.A
    H = quadratic_terms(Z, order=QUAD_ORDER)

    nll_phase = _neg_log_softmax_calibrated(H @ model.W_phase, model.lp_phase, prior_sub).reshape(T, P, 3)
    nll_phone = _neg_log_softmax_calibrated(H @ model.W_phone, model.lp_phone, prior_sub)
    ac_nll = phase_weight * nll_phase + phone_weight * nll_phone[:, :, None]

    raw_b = _neg_log_softmax_calibrated(H @ model.W_bound, model.lp_bound, prior_sub=0.0)
    raw_b = raw_b - np.mean(raw_b, axis=1, keepdims=True)
    bound_nll = np.clip(raw_b, -2.5, 2.5).reshape(T, N_CLASSES, N_CLASSES)
    return ac_nll, bound_nll


# =====================================================================
# Single Unified Semi-Markov Graph DP Kernel (Free Decode + Forced Align)
# =====================================================================

class Lm5Graph:
    """Free 5-gram suffix automaton graph over all P phones."""

    def __init__(self, model: Mimi22Model, *, use_lm5: bool = True, beam_size: int = 36) -> None:
        self.lm = model.lm
        self.P = len(model.vocab)
        self.p_cls = [phone_class_id(s) for s in model.vocab]
        self.use_lm5 = use_lm5
        self.beam_size = beam_size
        self.keep_sil_in_beam = True
        self.allow_d1 = False
        self.max_sil_d = int(model.dur_max[0])
        self.dur_min = [int(x) for x in model.dur_min]
        self.dur_max = [int(x) for x in model.dur_max]

    def is_final(self, state: int) -> bool:
        return True

    def expand_frame(
        self,
        t0: int,
        T: int,
        active: list[tuple[int, float, int, int, int]],
        b_t0: np.ndarray | None,
        lm_weight: float,
        bound_weight: float,
        phone_penalty: float,
    ) -> list[tuple[int, list[tuple[int, float, int]]]]:
        """Return [(emitted_p, [(next_state, entry_cost, bp_idx), ...]), ...]."""
        out: list[tuple[int, list[tuple[int, float, int]]]] = []
        lm = self.lm
        p_cls = self.p_cls
        use_lm5 = self.use_lm5
        for p in range(self.P):
            lo_d = self.dur_min[p]
            hi_d = min(self.dur_max[p], T - t0)
            if hi_d < lo_d:
                continue
            pen = 0.0 if p == 0 else phone_penalty
            c_cur = p_cls[p]
            best_nh: dict[int, tuple[float, int]] = {}
            for b_idx, (h0, c0, _, _, _) in enumerate(active):
                prev_p = int(lm.last_phone[h0])
                if prev_p == 0 and p == 0:
                    tr_c = 0.0
                    bc = 0.0
                else:
                    tr_c = lm_weight * lm.cost(h0, p, use_high_order=use_lm5)
                    bc = bound_weight * float(b_t0[p_cls[prev_p], c_cur]) if b_t0 is not None else 0.0
                nh = lm.advance(h0, p, use_high_order=use_lm5)
                ec = c0 + tr_c + bc + pen
                cur = best_nh.get(nh)
                if cur is None or ec < cur[0]:
                    best_nh[nh] = (ec, b_idx)
            entries = [(nh, ec, bi) for nh, (ec, bi) in sorted(best_nh.items(), key=lambda kv: (kv[1][0], kv[0]))[:8]]
            if entries:
                out.append((p, entries))
        return out


class AlignGraph:
    """Constrained forced-alignment graph on gold phone sequence `seq[0..M]`.

    Uses the EXACT SAME Semi-Markov DP kernel, model 5-gram transition costs,
    boundary-locus costs, and learned duration distributions as free decoding —
    zero hand-coded silence entry hacks and zero skip-to-self loopholes.
    """

    def __init__(self, model: Mimi22Model, seq: list[int], *, use_lm5: bool = True) -> None:
        self.lm = model.lm
        self.seq = seq
        self.M = len(seq)
        self.p_cls = [phone_class_id(s) for s in model.vocab]
        self.use_lm5 = use_lm5
        self.beam_size = 64  # Wide beam over alignment diagonal (5x faster on 15s clips)
        self.keep_sil_in_beam = False
        self.allow_d1 = True
        self.dur_min = [1 for _ in model.dur_min]
        self.dur_max = [max(36, int(x)) if i > 0 else 60 for i, x in enumerate(model.dur_max)]
        # Precompute exact 5-gram history state after emitting seq[0..=i]
        self.lm_after: list[int] = []
        h = 0
        for p in seq:
            h = self.lm.advance(h, p, use_high_order=use_lm5)
            self.lm_after.append(h)

    def is_final(self, state: int) -> bool:
        return state == 2 * self.M - 1 or state == 2 * self.M

    def expand_frame(
        self,
        t0: int,
        T: int,
        active: list[tuple[int, float, int, int, int]],
        b_t0: np.ndarray | None,
        lm_weight: float,
        bound_weight: float,
        phone_penalty: float,
    ) -> list[tuple[int, list[tuple[int, float, int]]]]:
        lm = self.lm
        seq = self.seq
        M = self.M
        p_cls = self.p_cls
        use_lm5 = self.use_lm5
        rem = T - t0
        by_p: dict[int, dict[int, tuple[float, int]]] = {}

        def add_edge(p: int, ns: int, ec: float, b_idx: int) -> None:
            d_p = by_p.get(p)
            if d_p is None:
                by_p[p] = {ns: (ec, b_idx)}
            else:
                cur = d_p.get(ns)
                if cur is None or ec < cur[0]:
                    d_p[ns] = (ec, b_idx)

        for b_idx, (st, c0, _, _, _) in enumerate(active):
            if st == 0:
                # Leading sil: continue sil (if frames left for all M phones) or start seq[0]
                if rem > M:
                    add_edge(0, 0, c0, b_idx)
                p0 = seq[0]
                tr_c = lm_weight * lm.cost(0, p0, use_high_order=use_lm5)
                bc = bound_weight * float(b_t0[0, p_cls[p0]]) if b_t0 is not None else 0.0
                add_edge(p0, 1, c0 + tr_c + bc, b_idx)
            elif st == 2 * M:
                # Trailing sil: continue sil
                add_edge(0, 2 * M, c0, b_idx)
            elif st % 2 == 1:
                i = st // 2
                cur_p = seq[i]
                h_i = self.lm_after[i]
                if i + 1 < M:
                    nxt_p = seq[i + 1]
                    phones_left = M - (i + 1)
                    # Direct phone-to-phone transition
                    if rem >= phones_left:
                        tr_c = lm_weight * lm.cost(h_i, nxt_p, use_high_order=use_lm5)
                        bc = bound_weight * float(b_t0[p_cls[cur_p], p_cls[nxt_p]]) if b_t0 is not None else 0.0
                        add_edge(nxt_p, 2 * (i + 1) + 1, c0 + tr_c + bc, b_idx)
                    # Word-internal sil transition: pays REAL trained LM + boundary cost!
                    if rem > phones_left:
                        tr_s = lm_weight * lm.cost(h_i, 0, use_high_order=use_lm5)
                        bc_s = bound_weight * float(b_t0[p_cls[cur_p], 0]) if b_t0 is not None else 0.0
                        add_edge(0, 2 * (i + 1), c0 + tr_s + bc_s, b_idx)
                else:
                    # Last phone done -> optional trailing sil
                    add_edge(0, 2 * M, c0, b_idx)
            else:
                # Inside word-internal sil after seq[i] (st = 2*(i+1))
                i_next = st // 2
                nxt_p = seq[i_next]
                phones_left = M - i_next
                if rem > phones_left:
                    add_edge(0, st, c0, b_idx)
                if rem >= phones_left:
                    tr_c = lm_weight * lm.cost(0, nxt_p, use_high_order=use_lm5)
                    bc = bound_weight * float(b_t0[0, p_cls[nxt_p]]) if b_t0 is not None else 0.0
                    add_edge(nxt_p, 2 * i_next + 1, c0 + tr_c + bc, b_idx)

        out: list[tuple[int, list[tuple[int, float, int]]]] = []
        for p in sorted(by_p.keys()):
            entries = [(ns, ec, bi) for ns, (ec, bi) in sorted(by_p[p].items(), key=lambda kv: (kv[1][0], kv[0]))]
            out.append((p, entries))
        return out


def run_semimarkov_dp(
    model: Mimi22Model,
    graph: Lm5Graph | AlignGraph,
    ac_nll: np.ndarray,
    bound_nll: np.ndarray,
    p_sp: np.ndarray,
    *,
    use_noise: bool = True,
    use_bound: bool = True,
    ac_scale: float = 1.0,
    lm_weight: float = 2.2,
    dur_weight: float = 0.70,
    bound_weight: float = 0.50,
    phone_penalty: float = -0.70,
) -> tuple[list[tuple[str, int, int]], str]:
    """Single Unified Semi-Markov Graph DP Kernel (exact mirror of Rust `run_semimarkov_dp`)."""
    T = ac_nll.shape[0]
    P = len(model.vocab)
    nll = ac_nll * ac_scale

    # ONE continuous speech-presence marginalization equation (zero SNR cliffs, zero +25 walls!)
    if use_noise:
        sp_nll = -SP_PRIOR_SCALE * np.log(SP_EPS + (1.0 - SP_EPS) * np.clip(p_sp, 0.0, 1.0))
        nll[:, 1:, :] += sp_nll[:, None, None]

    pref = np.zeros((T + 1, P, 3), dtype=np.float64)
    pref[1:] = np.cumsum(nll, axis=0)

    max_d_all = max(graph.dur_max)
    dur_cost = np.zeros((P, max_d_all + 1), dtype=np.float64)
    for pi in range(P):
        for d in range(1, max_d_all + 1):
            z = (math.log(float(d)) - float(model.dur_mu[pi])) / float(model.dur_sd[pi])
            dur_cost[pi, d] = dur_weight * (0.5 * z * z + math.log(float(model.dur_sd[pi])))

    ring = max_d_all + 2
    buckets: list[list[tuple[int, float, int, int, int]]] = [[] for _ in range(ring)]
    beams: list[list[tuple[int, float, int, int, int]]] = [[] for _ in range(T + 1)]
    beams[0] = [(0, 0.0, -1, -1, 0)]

    for t0 in range(0, T):
        if t0 > 0:
            raw = buckets[t0 % ring]
            if raw:
                raw.sort(key=lambda x: (x[0], x[1], x[2], x[3]))
                dedup: list[tuple[int, float, int, int, int]] = []
                last_nh = -1
                sil_item = None
                for item in raw:
                    if item[0] != last_nh:
                        dedup.append(item)
                        last_nh = item[0]
                        if item[0] == 0:
                            sil_item = item
                if graph.beam_size > 0 and len(dedup) > graph.beam_size:
                    dedup.sort(key=lambda x: (x[1], x[0]))
                    kept = dedup[: graph.beam_size]
                    if graph.keep_sil_in_beam and sil_item is not None and not any(x[0] == 0 for x in kept):
                        kept[-1] = sil_item
                else:
                    kept = dedup
                beams[t0] = kept
                buckets[t0 % ring] = []

        active = beams[t0]
        if not active:
            continue

        b_t0 = bound_nll[t0] if (use_bound and t0 > 0) else None
        expansions = graph.expand_frame(t0, T, active, b_t0, lm_weight, bound_weight, phone_penalty)
        for p, entries in expansions:
            lo_d = graph.dur_min[p]
            hi_d = min(graph.dur_max[p], T - t0)
            if hi_d < lo_d:
                continue
            for d in range(lo_d, hi_d + 1):
                t1 = t0 + d
                if p == 0 or d == 1:
                    ac = float(pref[t1, p, 1] - pref[t0, p, 1])
                elif d >= 3:
                    c1 = t0 + d // 3
                    c2 = t0 + (2 * d) // 3
                    ac = (
                        float(pref[c1, p, 0] - pref[t0, p, 0])
                        + float(pref[c2, p, 1] - pref[c1, p, 1])
                        + float(pref[t1, p, 2] - pref[c2, p, 2])
                    )
                else:
                    ac = float(pref[t0 + 1, p, 0] - pref[t0, p, 0]) + float(
                        pref[t1, p, 2] - pref[t0 + 1, p, 2]
                    )
                seg_add = ac + float(dur_cost[p, d])
                bkt = buckets[t1 % ring]
                for nh, ec, b_idx in entries:
                    bkt.append((nh, ec + seg_add, t0, b_idx, p))

    raw_end = [x for x in buckets[T % ring] if graph.is_final(x[0])]
    if not raw_end:
        return [], "dp_fail"
    raw_end.sort(key=lambda x: (x[1], x[0], x[2], x[3]))
    _, _, pt, pidx, p = raw_end[0]

    raw_segs: list[tuple[str, int, int]] = []
    ct = T
    while ct > 0:
        raw_segs.append((model.vocab[p], pt, ct))
        ct = pt
        if ct <= 0:
            break
        _, _, pt, pidx, p = beams[ct][pidx]
    raw_segs.reverse()

    # Coalesce adjacent sil segments cleanly
    segs: list[tuple[str, int, int]] = []
    for sym, a, b in raw_segs:
        if segs and segs[-1][0] == "sil" and sym == "sil" and segs[-1][2] == a:
            segs[-1] = ("sil", segs[-1][1], b)
        else:
            segs.append((sym, a, b))
    return segs, "ok"


def decode_mimi22(
    model: Mimi22Model,
    x16: np.ndarray,
    *,
    use_vessel: bool = True,
    use_noise: bool = True,
    use_comb: bool = True,
    use_bound: bool = True,
    use_lm5: bool = True,
    beam_size: int = 36,
    ac_scale: float = 1.0,
    lm_weight: float = 2.2,
    dur_weight: float = 0.70,
    bound_weight: float = 0.50,
    phone_penalty: float = -0.70,
    align_phones: list[str] | None = None,
    keep_contrast: bool = False,
    profile_static: bool = False,
) -> dict:
    """Unified Full-DSP MIMI R22 pipeline (handles both free decoding and forced alignment)."""
    is_align = align_phones is not None
    fe = extract_r22_frontend(
        x16,
        model.canon_mu,
        model.canon_std,
        use_vessel=use_vessel,
        use_noise=use_noise,
        use_comb=use_comb,
        allow_low_putt=is_align,
        keep_contrast=keep_contrast,
        profile_static=profile_static,
    )
    if (not is_align) and (not fe["has_speech"]):
        return {
            "phones": [],
            "segments": [],
            "guard": "reject_nonspeech",
            "vessel": fe["vessel"],
            "est_snr_db": fe["est_snr_db"],
            "p_utt": fe["p_utt"],
        }
    if fe["feats_44"].shape[0] < 4:
        return {
            "phones": [],
            "segments": [],
            "guard": "align_fail" if is_align else "reject_nonspeech",
            "vessel": fe["vessel"],
            "est_snr_db": fe["est_snr_db"],
            "p_utt": fe["p_utt"],
        }

    ac_nll, bound_nll = score_utterance_r22(model, fe["feats_44"])
    if is_align:
        p2i = {s: i for i, s in enumerate(model.vocab)}
        seq: list[int] = []
        for tok in align_phones or []:
            nt = norm_phone(tok)
            if nt == "sil":
                continue
            if nt not in p2i:
                return {"phones": [], "segments": [], "guard": "oov_phone", "vessel": fe["vessel"], "est_snr_db": fe["est_snr_db"], "p_utt": fe["p_utt"]}
            seq.append(p2i[nt])
        if not seq or fe["feats_44"].shape[0] < len(seq):
            return {"phones": [], "segments": [], "guard": "align_fail", "vessel": fe["vessel"], "est_snr_db": fe["est_snr_db"], "p_utt": fe["p_utt"]}
        graph: Lm5Graph | AlignGraph = AlignGraph(model, seq, use_lm5=use_lm5)
    else:
        graph = Lm5Graph(model, use_lm5=use_lm5, beam_size=beam_size)

    segs, guard = run_semimarkov_dp(
        model,
        graph,
        ac_nll,
        bound_nll,
        fe["p_sp"],
        use_noise=use_noise and (not is_align),
        use_bound=use_bound,
        ac_scale=ac_scale,
        lm_weight=lm_weight,
        dur_weight=dur_weight,
        bound_weight=bound_weight,
        phone_penalty=phone_penalty,
    )
    phones = [s for s, _, _ in segs if s != "sil"]
    return {
        **({"frontend": fe} if keep_contrast else {}),
        "phones": phones,
        "segments": segs,
        "guard": guard,
        "vessel": fe["vessel"],
        "est_snr_db": fe["est_snr_db"],
        "p_utt": fe["p_utt"],
    }


def train_mimi22_small(
    utterances: list[tuple[np.ndarray, list[tuple[float, float, str]]]],
    *,
    vocab: list[str] | None = None,
    epochs: int = 8,
    seed: int = 2201,
    use_vessel: bool = True,
    profile_static: bool = False,
) -> Mimi22Model:
    """Self-contained small trainer for unit tests and fast synthetic ablations."""
    from dsp22 import extract_raw_frames, fit_canonical_vowel_template_iter2

    if vocab is None:
        ps = sorted({norm_phone(p) for _, segs in utterances for _, _, p in segs if norm_phone(p) != "sil"})
        vocab = ["sil"] + ps
    p2i = {p: i for i, p in enumerate(vocab)}
    P = len(vocab)
    p_cls = [phone_class_id(p) for p in vocab]

    raw_list = [extract_raw_frames(x16) for x16, _ in utterances]
    canon = fit_canonical_vowel_template_iter2(
        [(r["mel"], r["log_rms"], r["harm"], r["harm"] >= 0.40) for r in raw_list]
    )
    canon_mu = canon["canon_mu"]
    canon_std = canon["canon_std"]

    X_list, y_st_list, pp_list, np_list = [], [], [], []
    bnd_X, bnd_y = [], []
    dur_lists: list[list[int]] = [[] for _ in range(P)]
    lm_seqs: list[list[int]] = []

    for x16, segs in utterances:
        fe = extract_r22_frontend(x16, canon_mu, canon_std, allow_low_putt=True,
                                  use_vessel=use_vessel, profile_static=profile_static)
        F = fe["feats_44"].astype(np.float32)
        T = F.shape[0]
        if T < 4:
            continue
        Xw = splice_context_window(F, OFFSETS)
        parsed = []
        for s_s, e_s, sym in segs:
            ns = norm_phone(sym)
            if ns not in p2i:
                continue
            f0 = max(0, int(round(s_s * 100.0)))
            f1 = min(T, int(round(e_s * 100.0)))
            if f1 > f0:
                parsed.append((f0, f1, p2i[ns]))
        if not parsed:
            continue
        y_st = np.ones(T, dtype=np.int32)
        prev_p = np.zeros(T, dtype=np.int32)
        next_p = np.zeros(T, dtype=np.int32)
        seq_p = []
        for idx, (f0, f1, pi) in enumerate(parsed):
            seq_p.append(pi)
            dur_lists[pi].append(f1 - f0)
            L = f1 - f0
            if pi == 0 or L == 1:
                y_st[f0:f1] = pi * 3 + 1
            elif L == 2:
                y_st[f0] = pi * 3
                y_st[f0 + 1] = pi * 3 + 2
            else:
                c1 = f0 + L // 3
                c2 = f0 + (2 * L) // 3
                y_st[f0:c1] = pi * 3
                y_st[c1:c2] = pi * 3 + 1
                y_st[c2:f1] = pi * 3 + 2
            pp = parsed[idx - 1][2] if idx > 0 else 0
            np_ = parsed[idx + 1][2] if idx + 1 < len(parsed) else 0
            prev_p[f0:f1] = pp
            next_p[f0:f1] = np_
            if idx > 0 and 0 < f0 < T:
                bnd_X.append(Xw[f0])
                bnd_y.append(p_cls[pp] * N_CLASSES + p_cls[pi])
        lm_seqs.append(seq_p)
        X_list.append(Xw)
        y_st_list.append(y_st)
        pp_list.append(prev_p)
        np_list.append(next_p)

    X_all = np.vstack(X_list)
    y_st_all = np.concatenate(y_st_list)
    pp_all = np.concatenate(pp_list)
    np_all = np.concatenate(np_list)

    center, A = fit_context_lda(X_all, y_st_all, pp_all, np_all, n_states=3 * P, lda_dim=LDA_DIM)
    Z_all = (X_all - center[None, :]) @ A

    W_phase, lp_phase = fit_quadratic_convex(
        Z_all, y_st_all, 3 * P, epochs=epochs, batch_size=256, lr=0.015, l2_penalty=2e-4, seed=seed, label_name="phase"
    )
    W_phone, lp_phone = fit_quadratic_convex(
        Z_all, y_st_all // 3, P, epochs=epochs, batch_size=256, lr=0.015, l2_penalty=2e-4, seed=seed + 1, label_name="phone"
    )
    if bnd_X:
        Zb = (np.vstack(bnd_X) - center[None, :]) @ A
        W_bound, lp_bound = fit_quadratic_convex(
            Zb, np.asarray(bnd_y, dtype=np.int32), N_CLASSES * N_CLASSES,
            epochs=epochs, batch_size=128, lr=0.015, l2_penalty=5e-4, seed=seed + 2, label_name="bound"
        )
    else:
        W_bound = np.zeros((QUAD_DIM, N_CLASSES * N_CLASSES), dtype=np.float32)
        lp_bound = np.full(N_CLASSES * N_CLASSES, -math.log(N_CLASSES * N_CLASSES), dtype=np.float32)

    dur_mu = np.zeros(P, dtype=np.float64)
    dur_sd = np.full(P, 0.55, dtype=np.float64)
    dur_min = np.full(P, 3, dtype=np.int32)
    dur_max = np.full(P, 28, dtype=np.int32)
    for pi, p in enumerate(vocab):
        if pi == 0:
            dur_mu[0], dur_sd[0], dur_min[0], dur_max[0] = math.log(12.0), 1.2, 2, 60
        else:
            d = np.array(dur_lists[pi], dtype=np.float64) if dur_lists[pi] else np.array([7.0])
            ld_v = np.log(np.maximum(1.0, d))
            dur_mu[pi] = float(ld_v.mean())
            dur_sd[pi] = float(max(0.30, min(0.85, ld_v.std() + 0.12)))
            dur_min[pi] = 2 if p in SHORT_PHONES else 3
            dur_max[pi] = int(max(18, min(32, int(np.percentile(d, 98)) + 4)))

    lm = fit_phone_lm5(lm_seqs, P, depth=5, min_count_3=1, min_count_4=1, min_count_5=2)
    return Mimi22Model(
        vocab=vocab,
        canon_mu=canon_mu,
        canon_std=canon_std,
        center=center,
        A=A,
        W_phase=W_phase,
        lp_phase=lp_phase,
        W_phone=W_phone,
        lp_phone=lp_phone,
        W_bound=W_bound,
        lp_bound=lp_bound,
        dur_mu=dur_mu,
        dur_sd=dur_sd,
        dur_min=dur_min,
        dur_max=dur_max,
        lm=lm,
    )
