"""Semi-Markov dynamic programming, 4-mode inference, competing paths, and anomaly evidence."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
import hashlib
import time
from typing import Any
import numpy as np

from . import HOP_MS, PHASES, VERSION, family
from .audit_rules import (
    build_genesis_events,
    detect_recurrent_patterns,
    inspect_rules_table,
    recording_condition_candidates,
)
from .dsp import ERB_CENTERS_HZ, extract_features, measure_wav

UNKNOWN_SYM = "?"
SILENCE_SYM = "<sil>"
NOISE_SYM = "<noise>"


@dataclass
class SearchConfig:
    max_duration_frames: int = 45
    w_shape: float = 1.00
    w_onset: float = 0.65
    w_periodicity: float = 0.85
    w_transition: float = 0.70
    w_pitch: float = 0.00
    w_cut: float = 0.85
    w_dur: float = 0.45
    w_ctx: float = 0.18
    unknown_cost: float | None = None
    poor_fit_cost: float | None = None
    local_anomaly_cost: float | None = None
    ambiguous_margin: float | None = None
    uncertain_margin: float | None = None
    noise_speech_margin: float = 0.08
    enable_unknown_state: bool = True
    force_all_withheld: bool = False
    force_all_known: bool = False

    def resolved(self, bank: dict) -> dict:
        cal = bank.get("calibration", {})
        d = asdict(self)
        if d["unknown_cost"] is None:
            d["unknown_cost"] = float(cal.get("recommended_unknown_cost", 2.60))
        if d["poor_fit_cost"] is None:
            d["poor_fit_cost"] = float(cal.get("recommended_poor_fit_cost", 2.10))
        if d["local_anomaly_cost"] is None:
            d["local_anomaly_cost"] = float(cal.get("recommended_local_anomaly_cost", 2.60))
        if d["ambiguous_margin"] is None:
            d["ambiguous_margin"] = float(cal.get("recommended_ambiguous_margin", 0.14))
        if d["uncertain_margin"] is None:
            d["uncertain_margin"] = float(cal.get("recommended_uncertain_margin", 0.055))
        return d


def _compile_bank_arrays(bank: dict, cfg: dict) -> dict:
    labels = list(bank["inventory"])
    p_count = len(labels)
    if p_count == 0:
        raise ValueError("Bank inventory is empty")

    t_shape = np.asarray([bank["phones"][p]["templates"]["shape"] for p in labels], dtype=np.float64)
    s_shape = np.asarray([bank["phones"][p]["scales"]["shape"] for p in labels], dtype=np.float64)
    t_onset = np.asarray([bank["phones"][p]["templates"]["onset"] for p in labels], dtype=np.float64)
    s_onset = np.asarray([bank["phones"][p]["scales"]["onset"] for p in labels], dtype=np.float64)
    t_per = np.asarray([bank["phones"][p]["templates"]["periodicity"] for p in labels], dtype=np.float64)
    s_per = np.asarray([bank["phones"][p]["scales"]["periodicity"] for p in labels], dtype=np.float64)
    t_tr = np.asarray([bank["phones"][p]["templates"]["transition"] for p in labels], dtype=np.float64)
    s_tr = np.asarray([bank["phones"][p]["scales"]["transition"] for p in labels], dtype=np.float64)
    t_pi = np.asarray([bank["phones"][p]["templates"]["pitch"] for p in labels], dtype=np.float64)
    s_pi = np.asarray([bank["phones"][p]["scales"]["pitch"] for p in labels], dtype=np.float64)
    v_mean = np.asarray([bank["phones"][p]["voiced_ratio_mean"] for p in labels], dtype=np.float64)
    v_std = np.asarray([bank["phones"][p]["voiced_ratio_std"] for p in labels], dtype=np.float64)

    med_dur = np.asarray([bank["phones"][p]["duration"]["median_frames"] for p in labels], dtype=np.float64)
    log_std = np.asarray([bank["phones"][p]["duration"]["log_std"] for p in labels], dtype=np.float64)

    # Smoothed bigram negative log-likelihood matrix over (labels + ['#'])
    trans = bank.get("transitions", {})
    pair_counts = trans.get("pair_counts", {})
    fam_counts = trans.get("family_pair_counts", {})
    alpha = float(trans.get("smoothing_alpha", 0.35))

    all_syms = labels + ["#"]
    idx_map = {s: i for i, s in enumerate(all_syms)}
    fams = [family(s) for s in all_syms]
    unique_fams = sorted(set(fams))
    fam_out_totals = {f: 0.0 for f in unique_fams}
    for k, cnt in fam_counts.items():
        lf, _ = k.split("|", 1)
        if lf in fam_out_totals:
            fam_out_totals[lf] += float(cnt)

    sym_out_totals = {s: 0.0 for s in all_syms}
    for k, cnt in pair_counts.items():
        ls, rs = k.split("|", 1)
        if ls in sym_out_totals and rs in idx_map:
            sym_out_totals[ls] += float(cnt)

    v_size = len(all_syms)
    ctx_nll = np.zeros((v_size, v_size), dtype=np.float64)
    for i, ls in enumerate(all_syms):
        lf = fams[i]
        ftot = fam_out_totals.get(lf, 0.0)
        stot = sym_out_totals.get(ls, 0.0)
        for j, rs in enumerate(all_syms):
            rf = fams[j]
            f_cnt = float(fam_counts.get(f"{lf}|{rf}", 0.0))
            p_fam = (f_cnt + 0.5) / (ftot + 0.5 * len(unique_fams))
            p_cnt = float(pair_counts.get(f"{ls}|{rs}", 0.0))
            prob = (p_cnt + alpha * v_size * p_fam) / (stot + alpha * v_size)
            ctx_nll[i, j] = -np.log(max(1e-9, prob))

    # Center context NLL per left-context so average transition cost does not inflate segment count
    ctx_nll = ctx_nll - np.min(ctx_nll, axis=1, keepdims=True)

    return dict(
        labels=labels,
        t_shape=t_shape,
        s_shape=s_shape,
        t_onset=t_onset,
        s_onset=s_onset,
        t_per=t_per,
        s_per=s_per,
        t_tr=t_tr,
        s_tr=s_tr,
        t_pi=t_pi,
        s_pi=s_pi,
        v_mean=v_mean,
        v_std=v_std,
        med_dur=med_dur,
        log_std=log_std,
        ctx_nll=ctx_nll,
        boundary_idx=p_count,
    )


def compute_frame_component_distances(feats_crop: dict, compiled: dict) -> dict:
    """Compute per-frame, per-phone, per-phase standardized L1 distances (N, P, 7)."""
    n = len(feats_crop["db"])
    p = len(compiled["labels"])

    def _l1_norm(obs: np.ndarray, tmpl: np.ndarray, sc: np.ndarray) -> np.ndarray:
        # obs: (N, D), tmpl: (P, 7, D), sc: (P, 7, D) -> (N, P, 7)
        diff = np.abs(obs[:, None, None, :] - tmpl[None, :, :, :]) / sc[None, :, :, :]
        return np.mean(diff, axis=-1)

    d_shape = _l1_norm(feats_crop["shape"], compiled["t_shape"], compiled["s_shape"])
    d_onset = _l1_norm(feats_crop["onset"], compiled["t_onset"], compiled["s_onset"])
    d_per = _l1_norm(feats_crop["periodicity"], compiled["t_per"], compiled["s_per"])
    d_tr = _l1_norm(feats_crop["transition"], compiled["t_tr"], compiled["s_tr"])

    # Pitch term: preserves unmeasurable F0 frames (NaN) instead of inventing values
    pst = feats_crop["pitch_st"]
    voiced = np.isfinite(pst)
    d_pitch = np.zeros((n, p, 7), dtype=np.float64)
    if np.any(voiced):
        v_diff = np.abs(pst[voiced, None, None] - compiled["t_pi"][None, :, :]) / compiled["s_pi"][None, :, :]
        d_pitch[voiced] = v_diff
    # Voicing presence discrepancy for unvoiced frames on strongly voiced phone models (and vice versa)
    v_obs = voiced.astype(np.float64)[:, None, None]
    v_pen = np.abs(v_obs - compiled["v_mean"][None, :, None]) / compiled["v_std"][None, :, None]
    d_pitch = 0.5 * d_pitch + 0.5 * v_pen

    return dict(
        shape=d_shape,
        onset=d_onset,
        periodicity=d_per,
        transition=d_tr,
        pitch=d_pitch,
    )


def build_segment_cost_tables(
    feats_crop: dict,
    compiled: dict,
    cfg: dict,
    include_non_speech: bool = False,
) -> dict:
    """Build exact segment cost tensors costs[end, dur, state] via phase prefix sums."""
    comp = compute_frame_component_distances(feats_crop, compiled)
    n = len(feats_crop["db"])
    p = len(compiled["labels"])
    cap = min(n, int(cfg["max_duration_frames"]))

    weights = {
        "shape": float(cfg["w_shape"]),
        "onset": float(cfg["w_onset"]),
        "periodicity": float(cfg["w_periodicity"]),
        "transition": float(cfg["w_transition"]),
        "pitch": float(cfg["w_pitch"]),
    }
    w_sum = sum(v for v in weights.values() if v > 0)
    if w_sum <= 0:
        raise ValueError("At least one acoustic feature weight must be positive")

    weighted_frame = sum(weights[g] * comp[g] for g in weights if weights[g] > 0) / w_sum

    prefixes = {
        g: np.concatenate([np.zeros((1, p, 7)), comp[g].cumsum(axis=0)], axis=0)
        for g in comp
    }
    pref_total = np.concatenate([np.zeros((1, p, 7)), weighted_frame.cumsum(axis=0)], axis=0)

    state_labels = list(compiled["labels"])
    unk_idx = None
    sil_idx = None
    noi_idx = None
    if cfg.get("enable_unknown_state", True) and not cfg.get("force_all_known", False):
        unk_idx = len(state_labels)
        state_labels.append(UNKNOWN_SYM)
    if include_non_speech:
        sil_idx = len(state_labels)
        state_labels.append(SILENCE_SYM)
        noi_idx = len(state_labels)
        state_labels.append(NOISE_SYM)

    s_total = len(state_labels)
    costs = np.full((n + 1, cap + 1, s_total), np.inf, dtype=np.float64)
    dur_pen = np.full((cap + 1, s_total), np.inf, dtype=np.float64)
    comp_sums = {g: np.full((n + 1, cap + 1, p), np.inf, dtype=np.float64) for g in comp}

    phase_mid = 0.5 * (PHASES[1:] + PHASES[:-1])
    for d in range(1, cap + 1):
        cut = np.searchsorted((np.arange(d) + 0.5) / d, phase_mid)
        edges = np.r_[0, cut, d]
        steps = n - d + 1
        pen_p = float(cfg["w_cut"]) + float(cfg["w_dur"]) * (
            np.log(d / compiled["med_dur"]) / compiled["log_std"]
        ) ** 2
        dur_pen[d, :p] = pen_p

        acc = np.zeros((steps, p), dtype=np.float64)
        acc_g = {g: np.zeros((steps, p), dtype=np.float64) for g in comp}
        for k, (a_e, b_e) in enumerate(zip(edges[:-1], edges[1:])):
            if a_e != b_e:
                acc += pref_total[b_e : b_e + steps, :, k] - pref_total[a_e : a_e + steps, :, k]
                for g in comp:
                    acc_g[g] += prefixes[g][b_e : b_e + steps, :, k] - prefixes[g][a_e : a_e + steps, :, k]
        costs[d:, d, :p] = acc + pen_p[None, :]
        for g in comp:
            comp_sums[g][d:, d, :] = acc_g[g]

        if unk_idx is not None:
            unk_pen = float(cfg["w_cut"]) * 1.15
            dur_pen[d, unk_idx] = unk_pen
            u_rate = 0.05 if cfg.get("force_all_withheld", False) else float(cfg["unknown_cost"])
            costs[d:, d, unk_idx] = d * u_rate + unk_pen

    if cfg.get("force_all_withheld", False):
        costs[:, :, :p] = np.inf

    if include_non_speech:
        db = feats_crop["db"]
        sil_thr = float(feats_crop["diagnostics"]["silence_threshold_db"])
        # Silence per-frame cost: cheap below threshold, steep penalty above threshold
        sil_frame = np.where(
            db <= sil_thr,
            0.18 + 0.015 * np.maximum(0.0, db - (sil_thr - 12.0)),
            0.36 + 0.42 * (db - sil_thr),
        )
        sil_pref = np.r_[0.0, np.cumsum(sil_frame)]

        # Non-speech noise cost: active energy, low periodicity, flat/low-contrast spectrum
        flatness = feats_crop["spectral_flatness"]
        ac_pk = feats_crop["periodicity"][:, 0]
        shape_std = np.std(feats_crop["shape"], axis=1)
        noi_frame = (
            1.45
            + np.maximum(0.0, sil_thr + 2.0 - db) * 0.35
            + np.maximum(0.0, ac_pk - 0.30) * 3.8
            + np.maximum(0.0, shape_std - 3.6) * 0.35
            + np.maximum(0.0, 0.18 - flatness) * 2.5
        )
        noi_pref = np.r_[0.0, np.cumsum(noi_frame)]

        for d in range(1, cap + 1):
            steps = n - d + 1
            dur_pen[d, sil_idx] = 0.18
            costs[d:, d, sil_idx] = (sil_pref[d : d + steps] - sil_pref[:steps]) + 0.18
            dur_pen[d, noi_idx] = float(cfg["w_cut"]) * 1.10
            costs[d:, d, noi_idx] = (noi_pref[d : d + steps] - noi_pref[:steps]) + dur_pen[d, noi_idx]

    # Context cost matrix over all states + boundary '#'
    b_idx = s_total
    ctx = np.zeros((s_total + 1, s_total + 1), dtype=np.float64)
    w_ctx = float(cfg["w_ctx"])
    if w_ctx > 0:
        base_ctx = w_ctx * compiled["ctx_nll"]  # (P+1, P+1)
        ctx[:p, :p] = base_ctx[:p, :p]
        ctx[b_idx, :p] = base_ctx[p, :p]
        ctx[:p, b_idx] = base_ctx[:p, p]
        median_ctx = float(np.median(base_ctx[:p, :p]))
        if unk_idx is not None:
            ctx[:p, unk_idx] = median_ctx
            ctx[unk_idx, :p] = median_ctx
            ctx[b_idx, unk_idx] = median_ctx
        if include_non_speech:
            # Silence/noise act as phrase boundaries to adjacent speech
            for ns_idx in (sil_idx, noi_idx):
                ctx[:p, ns_idx] = base_ctx[:p, p]
                ctx[ns_idx, :p] = base_ctx[p, :p]
                ctx[ns_idx, ns_idx] = 0.0

    return dict(
        state_labels=state_labels,
        p_count=p,
        unk_idx=unk_idx,
        sil_idx=sil_idx,
        noi_idx=noi_idx,
        boundary_idx=b_idx,
        costs=costs,
        dur_pen=dur_pen,
        comp_sums=comp_sums,
        frame_comp=comp,
        weighted_frame=weighted_frame,
        weights=weights,
        w_sum=w_sum,
        ctx=ctx,
    )


def decode_dp(tables: dict, guide: list[str] | None = None) -> tuple[list[tuple[int, int, int]], float]:
    """Exact Semi-Markov Viterbi with bigram context (unconstrained or sequence-constrained)."""
    costs = tables["costs"]
    ctx = tables["ctx"]
    labels = tables["state_labels"]
    b_idx = tables["boundary_idx"]
    n, cap, s_total = costs.shape[0] - 1, costs.shape[1] - 1, costs.shape[2]

    if guide is None:
        dp = np.full((n + 1, s_total), np.inf, dtype=np.float64)
        back_start = np.zeros((n + 1, s_total), dtype=np.int32)
        back_prev = np.full((n + 1, s_total), -1, dtype=np.int32)

        enter = np.full((n + 1, s_total), np.inf, dtype=np.float64)
        enter_arg = np.full((n + 1, s_total), b_idx, dtype=np.int32)
        enter[0, :] = ctx[b_idx, :s_total]

        for t in range(1, n + 1):
            max_d = min(cap, t)
            d = np.arange(1, max_d + 1)
            starts = t - d
            cand = enter[starts, :] + costs[t, d, :]  # (max_d, s_total)
            best_d_idx = np.argmin(cand, axis=0)
            dp[t, :] = cand[best_d_idx, np.arange(s_total)]
            chosen_starts = starts[best_d_idx]
            back_start[t, :] = chosen_starts
            back_prev[t, :] = enter_arg[chosen_starts, np.arange(s_total)]

            if t < n:
                trans_mat = dp[t, :, None] + ctx[:s_total, :s_total]
                enter_arg[t, :] = np.argmin(trans_mat, axis=0)
                enter[t, :] = trans_mat[enter_arg[t, :], np.arange(s_total)]

        final_scores = dp[n, :] + ctx[:s_total, b_idx]
        cur = int(np.argmin(final_scores))
        total_cost = float(final_scores[cur])
        if not np.isfinite(total_cost):
            raise ValueError("No valid segmentation path found")

        trace = []
        t = n
        while t > 0:
            st = int(back_start[t, cur])
            prev = int(back_prev[t, cur])
            trace.append((st, t, cur))
            t = st
            cur = prev
        return trace[::-1], total_cost

    # Forced alignment mode (`align`)
    idx_of = {s: i for i, s in enumerate(labels)}
    missing = sorted(set(guide) - set(idx_of))
    if missing:
        raise ValueError("Absent from bank inventory: " + " ".join(missing))
    m = len(guide)
    if m == 0 or not (m <= n <= m * cap):
        raise ValueError(f"Impossible length n={n} for guide of {m} phones (cap={cap})")

    seq_ids = [idx_of[s] for s in guide]
    last = np.full(n + 1, np.inf, dtype=np.float64)
    last[0] = 0.0
    history = []
    d_all = np.arange(1, cap + 1)

    for i, k in enumerate(seq_ids):
        prev_k = b_idx if i == 0 else seq_ids[i - 1]
        c_tr = float(ctx[prev_k, k])
        rem = m - i - 1
        t_lo = max(i + 1, n - cap * rem)
        t_hi = min(n - rem, (i + 1) * cap)
        t_grid = np.arange(t_lo, t_hi + 1)
        prior = t_grid[:, None] - d_all[None, :]
        valid = prior >= 0
        v = np.where(valid, costs[t_grid[:, None], d_all[None, :], k] + c_tr + last[np.maximum(0, prior)], np.inf)
        nxt = np.full(n + 1, np.inf, dtype=np.float64)
        nxt[t_grid] = np.min(v, axis=1)
        back = np.zeros(n + 1, dtype=np.int32)
        back[t_grid] = d_all[np.argmin(v, axis=1)]
        last = nxt
        history.append((k, back))

    total_cost = float(last[n] + ctx[seq_ids[-1], b_idx])
    if not np.isfinite(total_cost):
        raise ValueError("Impossible forced guide alignment")

    t = n
    trace = []
    for k, back in reversed(history):
        st = int(t - back[t])
        trace.append((st, t, k))
        t = st
    return trace[::-1], total_cost


def one_hole_search(tables: dict, guide: list[str | None], hole_indices: list[int] | None = None) -> list[dict]:
    """Refit every internal boundary for each candidate replacement at each masked position."""
    costs = tables["costs"]
    ctx = tables["ctx"]
    labels = tables["state_labels"]
    p_count = tables["p_count"]
    unk_idx = tables["unk_idx"]
    b_idx = tables["boundary_idx"]
    n, cap = costs.shape[0] - 1, costs.shape[1] - 1
    m = len(guide)
    if m == 0 or not (m <= n <= m * cap):
        raise ValueError(f"Impossible span length n={n} for guide length {m}")

    cand_indices = list(range(p_count)) + ([unk_idx] if unk_idx is not None else [])
    idx_of = {labels[i]: i for i in cand_indices}

    explicit_holes = [i for i, s in enumerate(guide) if s in (None, UNKNOWN_SYM, "?")]
    if len(explicit_holes) > 1:
        raise ValueError("Mode 'hole' allows at most one unspecified phone at a time")
    if explicit_holes:
        positions = explicit_holes
    elif hole_indices is not None:
        positions = list(hole_indices)
    else:
        positions = list(range(m))

    for i, s in enumerate(guide):
        if i not in explicit_holes and s not in idx_of:
            raise ValueError(f"Absent from bank inventory: {s}")

    d_all = np.arange(1, cap + 1)
    reports = []

    for pos in positions:
        # Forward prefix 0 .. pos-1
        fwd = np.full(n + 1, np.inf, dtype=np.float64)
        fwd[0] = 0.0
        for i in range(pos):
            k = idx_of[str(guide[i])]
            prev_k = b_idx if i == 0 else idx_of[str(guide[i - 1])]
            c_tr = float(ctx[prev_k, k])
            t_grid = np.arange(i + 1, min(n - (m - 1 - i), (i + 1) * cap) + 1)
            prior = t_grid[:, None] - d_all[None, :]
            v = np.where(
                prior >= 0,
                fwd[np.maximum(0, prior)] + c_tr + costs[t_grid[:, None], d_all[None, :], k],
                np.inf,
            )
            nxt = np.full(n + 1, np.inf, dtype=np.float64)
            nxt[t_grid] = np.min(v, axis=1)
            fwd = nxt

        # Backward suffix pos+1 .. m-1 (excluding ctx[hole -> pos+1], added per candidate)
        bwd = np.full(n + 1, np.inf, dtype=np.float64)
        if pos == m - 1:
            bwd[n] = 0.0
        else:
            bwd[n] = float(ctx[idx_of[str(guide[m - 1])], b_idx])
            for i in range(m - 1, pos, -1):
                k = idx_of[str(guide[i])]
                c_after = 0.0 if i == m - 1 else float(ctx[k, idx_of[str(guide[i + 1])]])
                # transition end -> start: start = end - d
                t_ends = np.arange(i + 1, n + 1)
                starts = t_ends[:, None] - d_all[None, :]
                valid = (starts >= pos + 1) & np.isfinite(bwd[t_ends][:, None])
                vals = np.where(valid, costs[t_ends[:, None], d_all[None, :], k] + c_after + bwd[t_ends][:, None], np.inf)
                nxt_b = np.full(n + 1, np.inf, dtype=np.float64)
                for r_i in range(len(t_ends)):
                    for c_i in range(len(d_all)):
                        if valid[r_i, c_i]:
                            st = int(starts[r_i, c_i])
                            if vals[r_i, c_i] < nxt_b[st]:
                                nxt_b[st] = vals[r_i, c_i]
                bwd = nxt_b

        left_state = b_idx if pos == 0 else idx_of[str(guide[pos - 1])]
        right_state = b_idx if pos == m - 1 else idx_of[str(guide[pos + 1])]

        # Enumerate valid (t1, t2) pairs for slot `pos`
        t1_valid = np.flatnonzero(np.isfinite(fwd))
        cand_scores = np.full(len(cand_indices), np.inf, dtype=np.float64)
        cand_spans = [(0, 0)] * len(cand_indices)

        pairs_t1, pairs_t2, pairs_d = [], [], []
        for t1 in t1_valid:
            t2_max = min(n, int(t1) + cap)
            for t2 in range(int(t1) + 1, t2_max + 1):
                if np.isfinite(bwd[t2]):
                    pairs_t1.append(int(t1))
                    pairs_t2.append(int(t2))
                    pairs_d.append(int(t2 - t1))

        if not pairs_t1:
            raise ValueError(f"No valid boundary assignment at hole index {pos}")

        p_t1 = np.asarray(pairs_t1, dtype=np.int32)
        p_t2 = np.asarray(pairs_t2, dtype=np.int32)
        p_d = np.asarray(pairs_d, dtype=np.int32)
        outside = fwd[p_t1] + bwd[p_t2]

        for ci, state_k in enumerate(cand_indices):
            c_tr = float(ctx[left_state, state_k] + ctx[state_k, right_state])
            totals = outside + c_tr + costs[p_t2, p_d, state_k]
            best_pair = int(np.argmin(totals))
            cand_scores[ci] = float(totals[best_pair])
            cand_spans[ci] = (int(p_t1[best_pair]), int(p_t2[best_pair]))

        min_score = float(np.min(cand_scores))
        supplied = guide[pos] if pos not in explicit_holes else None
        order = np.argsort(cand_scores, kind="stable")

        # Known-only ranking (for standard 1-hole phone classification count) + full ranking
        known_mask = np.array([labels[cand_indices[i]] != UNKNOWN_SYM for i in range(len(cand_indices))])
        known_scores = cand_scores[known_mask]
        known_labels = [labels[cand_indices[i]] for i in range(len(cand_indices)) if known_mask[i]]

        rank = None
        tie_count = int(np.sum(np.abs(known_scores - np.min(known_scores)) <= 1e-12)) - 1
        if supplied is not None and supplied in known_labels:
            sup_score = known_scores[known_labels.index(supplied)]
            rank = 1 + int(np.sum(known_scores < sup_score - 1e-12))
            tie_count = int(np.sum(np.abs(known_scores - sup_score) <= 1e-12)) - 1

        alternatives = []
        for idx_ord in order:
            sk = cand_indices[int(idx_ord)]
            lo_s, hi_s = cand_spans[int(idx_ord)]
            alternatives.append(
                dict(
                    symbol=labels[sk],
                    total_cost=float(cand_scores[int(idx_ord)]),
                    whole_path_excess=float(cand_scores[int(idx_ord)] - min_score),
                    refit_span_frames=[lo_s, hi_s],
                )
            )

        reports.append(
            dict(
                hole_index=pos,
                supplied=supplied,
                rank_among_known=rank,
                known_candidate_count=len(known_labels),
                tie_count=max(0, tie_count),
                winner=alternatives[0]["symbol"],
                alternatives=alternatives,
            )
        )

    return reports


def enumerate_local_competing_paths(
    tables: dict,
    u: int,
    v: int,
    left_state: int,
    right_state: int,
    top_k: int = 6,
) -> list[dict]:
    """Find best 1-, 2-, and 3-segment hypotheses on window [u, v) with free internal boundaries."""
    costs = tables["costs"]
    ctx = tables["ctx"]
    labels = tables["state_labels"]
    p_count = tables["p_count"]
    unk_idx = tables["unk_idx"]
    cap = costs.shape[1] - 1
    span_len = v - u
    if span_len < 1:
        return []

    cand_states = list(range(p_count)) + ([unk_idx] if unk_idx is not None else [])
    cs = np.asarray(cand_states, dtype=np.int32)
    hyps: list[dict] = []

    # 1-segment paths on [u, v)
    if span_len <= cap:
        s1 = ctx[left_state, cs] + costs[v, span_len, cs] + ctx[cs, right_state]
        for j in np.argsort(s1, kind="stable")[:3]:
            if np.isfinite(s1[j]):
                st = int(cs[j])
                hyps.append(
                    dict(
                        symbols=[labels[st]],
                        spans=[[u, v]],
                        total_cost=float(s1[j]),
                        cost_per_frame=float(s1[j] / span_len),
                        n_segments=1,
                    )
                )

    # 2-segment paths on [u, v): u < m < v
    if span_len >= 2 and span_len <= 2 * cap:
        m_lo = max(u + 1, v - cap)
        m_hi = min(v - 1, u + cap)
        if m_lo <= m_hi:
            ms = np.arange(m_lo, m_hi + 1)
            # For each pair (s_a, s_b), minimize over m
            left_c = ctx[left_state, cs][None, :] + costs[ms, ms - u][:, cs]  # (M, C)
            right_c = costs[v, v - ms][:, cs] + ctx[cs, right_state][None, :]  # (M, C)
            best_pair_cost = np.full((len(cs), len(cs)), np.inf, dtype=np.float64)
            best_pair_m = np.zeros((len(cs), len(cs)), dtype=np.int32)
            tr_ab = ctx[np.ix_(cs, cs)]
            for mi, m_val in enumerate(ms):
                mat = left_c[mi, :, None] + tr_ab + right_c[mi, None, :]
                better = mat < best_pair_cost
                best_pair_cost = np.where(better, mat, best_pair_cost)
                best_pair_m = np.where(better, int(m_val), best_pair_m)

            flat_order = np.argsort(best_pair_cost.ravel(), kind="stable")[:4]
            for flat_idx in flat_order:
                ia, ib = divmod(int(flat_idx), len(cs))
                val = float(best_pair_cost[ia, ib])
                if np.isfinite(val):
                    m_opt = int(best_pair_m[ia, ib])
                    hyps.append(
                        dict(
                            symbols=[labels[int(cs[ia])], labels[int(cs[ib])]],
                            spans=[[u, m_opt], [m_opt, v]],
                            total_cost=val,
                            cost_per_frame=float(val / span_len),
                            n_segments=2,
                        )
                    )

    # 3-segment paths on [u, v): u < m1 < m2 < v
    if 3 <= span_len <= min(60, 3 * cap):
        m1_vals = np.arange(max(u + 1, v - 2 * cap), min(v - 2, u + cap) + 1)
        m2_vals = np.arange(max(u + 2, v - cap), min(v - 1, u + 2 * cap) + 1)
        if len(m1_vals) and len(m2_vals):
            tr_cc = ctx[np.ix_(cs, cs)]
            # Best left phone s1 for each (m1, middle s2)
            left_best = np.full((len(m1_vals), len(cs)), np.inf, dtype=np.float64)
            left_arg = np.zeros((len(m1_vals), len(cs)), dtype=np.int32)
            for i1, m1 in enumerate(m1_vals):
                c1 = (ctx[left_state, cs] + costs[m1, m1 - u, cs])[:, None] + tr_cc
                a1 = np.argmin(c1, axis=0)
                left_best[i1] = c1[a1, np.arange(len(cs))]
                left_arg[i1] = a1

            # Best right phone s3 for each (m2, middle s2)
            right_best = np.full((len(m2_vals), len(cs)), np.inf, dtype=np.float64)
            right_arg = np.zeros((len(m2_vals), len(cs)), dtype=np.int32)
            for i2, m2 in enumerate(m2_vals):
                c3 = tr_cc + (costs[v, v - m2, cs] + ctx[cs, right_state])[None, :]
                a3 = np.argmin(c3, axis=1)
                right_best[i2] = c3[np.arange(len(cs)), a3]
                right_arg[i2] = a3

            best3_cost = np.full(len(cs), np.inf, dtype=np.float64)
            best3_meta: list[tuple[int, int, int, int] | None] = [None] * len(cs)
            for i1, m1 in enumerate(m1_vals):
                for i2, m2 in enumerate(m2_vals):
                    d2 = int(m2 - m1)
                    if d2 < 1 or d2 > cap:
                        continue
                    tot = left_best[i1] + costs[m2, d2, cs] + right_best[i2]
                    better = tot < best3_cost
                    for mid_i in np.flatnonzero(better):
                        best3_cost[mid_i] = float(tot[mid_i])
                        best3_meta[mid_i] = (
                            int(m1),
                            int(m2),
                            int(left_arg[i1, mid_i]),
                            int(right_arg[i2, mid_i]),
                        )

            for mid_i in np.argsort(best3_cost, kind="stable")[:4]:
                val = float(best3_cost[mid_i])
                meta = best3_meta[int(mid_i)]
                if np.isfinite(val) and meta is not None:
                    m1, m2, ia, ic = meta
                    hyps.append(
                        dict(
                            symbols=[labels[int(cs[ia])], labels[int(cs[mid_i])], labels[int(cs[ic])]],
                            spans=[[u, m1], [m1, m2], [m2, v]],
                            total_cost=val,
                            cost_per_frame=float(val / span_len),
                            n_segments=3,
                        )
                    )

    # Deduplicate by symbol sequence, keeping lowest cost per distinct sequence
    by_seq: dict[tuple[str, ...], dict] = {}
    for h in hyps:
        key = tuple(h["symbols"])
        if key not in by_seq or h["total_cost"] < by_seq[key]["total_cost"]:
            by_seq[key] = h
    ranked = sorted(by_seq.values(), key=lambda x: (x["total_cost"], len(x["symbols"]), x["symbols"]))
    if ranked:
        best_c = ranked[0]["total_cost"]
        for r in ranked:
            r["excess_cost"] = float(r["total_cost"] - best_c)
            r["excess_per_frame"] = float((r["total_cost"] - best_c) / span_len)
    return ranked[:top_k]


def _merge_contiguous_nonspeech(
    trace: list[tuple[int, int, int]],
    sil_idx: int | None,
    noi_idx: int | None,
) -> list[tuple[int, int, int]]:
    merged: list[tuple[int, int, int]] = []
    for a, b, k in trace:
        if merged and k in (sil_idx, noi_idx) and merged[-1][2] == k and merged[-1][1] == a:
            merged[-1] = (merged[-1][0], b, k)
        else:
            merged.append((a, b, k))
    return merged


def _segment_phase_indices(d: int) -> np.ndarray:
    phase_mid = 0.5 * (PHASES[1:] + PHASES[:-1])
    return np.searchsorted(phase_mid, (np.arange(d) + 0.5) / d)


def analyze_utterance(
    wav_path: str,
    bank: dict,
    mode: str = "free",
    guide: dict | None = None,
    rules: dict | None = None,
    config: SearchConfig | None = None,
    recording_id: str = "clip",
) -> dict:
    """Run MIMI phoneme diagnosis on a WAV file in one of the four isolated modes."""
    t0 = time.perf_counter()
    feats = measure_wav(wav_path)
    return _analyze_features(
        feats, bank, mode=mode, guide=guide, rules=rules, config=config, recording_id=recording_id, t0=t0
    )


def analyze_waveform(
    samples: np.ndarray,
    sr: int,
    bank: dict,
    mode: str = "free",
    guide: dict | None = None,
    rules: dict | None = None,
    config: SearchConfig | None = None,
    recording_id: str = "slice",
    origin_sample: int = 0,
) -> dict:
    """Run MIMI phoneme diagnosis on an in-memory mono float waveform."""
    t0 = time.perf_counter()
    x = np.asarray(samples, dtype=np.float64)
    pcm_i16 = np.clip(np.rint(x * 32768.0), -32768, 32767).astype("<i2")
    clipped = int(np.sum(np.abs(pcm_i16) >= 32760))
    sha = hashlib.sha256(pcm_i16.tobytes()).hexdigest()
    feats = extract_features(x, sr, origin_sample=origin_sample, clipped_samples=clipped)
    feats["total_wav_samples"] = int(origin_sample + len(x))
    feats["requested_end_sample"] = int(origin_sample + len(x))
    feats["rounding_rule"] = "floor_to_whole_10ms_hop_no_padding"
    feats["wav_sha256"] = sha
    return _analyze_features(
        feats, bank, mode=mode, guide=guide, rules=rules, config=config, recording_id=recording_id, t0=t0
    )


def _analyze_features(
    feats: dict,
    bank: dict,
    mode: str = "free",
    guide: dict | None = None,
    rules: dict | None = None,
    config: SearchConfig | None = None,
    recording_id: str = "clip",
    t0: float | None = None,
) -> dict:
    """Run MIMI phoneme diagnosis in one of the four strictly isolated modes."""
    if t0 is None:
        t0 = time.perf_counter()
    if mode not in ("free", "span", "align", "hole"):
        raise ValueError(f"Unsupported mode '{mode}'. Choose free, span, align, or hole.")

    cfg_obj = config or SearchConfig()
    cfg = cfg_obj.resolved(bank)
    compiled = _compile_bank_arrays(bank, cfg)

    # Strict hint isolation check
    if mode == "free":
        if guide:
            raise ValueError("Mode 'free' forbids any guide/transcript/span hints")
        hints_used = []
    elif mode == "span":
        if not guide or ("spans" not in guide and "start_sample" not in guide):
            raise ValueError("Mode 'span' requires span endpoints in guide")
        if "phones" in guide:
            raise ValueError("Mode 'span' forbids phone sequence hints")
        hints_used = ["span_endpoints"]
    elif mode == "align":
        if not guide or "phones" not in guide or not isinstance(guide["phones"], list):
            raise ValueError("Mode 'align' requires 'phones' list in guide")
        hints_used = ["span_endpoints", "phone_sequence"]
    else:  # hole
        if not guide or "phones" not in guide or not isinstance(guide["phones"], list):
            raise ValueError("Mode 'hole' requires 'phones' list in guide")
        hints_used = ["span_endpoints", "phone_sequence_with_one_hole"]

    hop = feats["hop_samples"]
    n_total = feats["n_frames"]

    # Determine target span(s) in 10 ms frames
    if mode == "free":
        span_list = [(0, n_total)]
    else:
        if "spans" in guide:
            if mode in ("align", "hole") and len(guide["spans"]) != 1:
                raise ValueError(f"Mode '{mode}' expects a single span")
            raw_spans = guide["spans"]
        else:
            s_samp = int(guide.get("start_sample", 0))
            e_samp = int(guide.get("end_sample", feats["analyzed_end_sample"]))
            raw_spans = [{"start_sample": s_samp, "end_sample": e_samp}]
        span_list = []
        for sp in raw_spans:
            if "lo" in sp and "hi" in sp:
                lo_f, hi_f = int(sp["lo"]), int(sp["hi"])
            else:
                lo_f = int(round(int(sp["start_sample"]) / hop))
                hi_f = int(round(int(sp["end_sample"]) / hop))
            if not (0 <= lo_f < hi_f <= n_total):
                raise ValueError(f"Invalid span frames [{lo_f}, {hi_f}) for total frames {n_total}")
            span_list.append((lo_f, hi_f))

    all_segments: list[dict] = []
    all_competing_windows: list[dict] = []
    hole_reports: list[dict] = []
    alerts: list[dict] = []
    anomalies_for_recurrence: list[dict] = []

    cursor = 0
    ev_counter = 0

    for sp_lo, sp_hi in span_list:
        if mode != "free" and sp_lo > cursor:
            all_segments.append(
                dict(
                    start_sample=int(feats["origin_sample"] + cursor * hop),
                    end_sample=int(feats["origin_sample"] + sp_lo * hop),
                    lo=cursor,
                    hi=sp_lo,
                    status="silence",
                    symbol=None,
                    top_candidate=None,
                    status_reason="outside_supplied_span",
                    score_breakdown=None,
                    fixed_span_candidates=[],
                )
            )
        cursor = sp_hi

        crop = {
            k: (feats[k][sp_lo:sp_hi] if isinstance(feats[k], np.ndarray) else feats[k])
            for k in feats
        }
        tables = build_segment_cost_tables(
            crop,
            compiled,
            cfg,
            include_non_speech=(mode == "free"),
        )
        labels = tables["state_labels"]
        p_count = tables["p_count"]
        unk_idx = tables["unk_idx"]
        sil_idx = tables["sil_idx"]
        noi_idx = tables["noi_idx"]
        b_idx = tables["boundary_idx"]

        if mode == "hole":
            hole_reports.extend(
                one_hole_search(tables, guide["phones"], guide.get("hole_indices"))
            )
            # If no explicit null hole, also align full sequence for segment inspection;
            # if explicit hole, fill with 1st-place winner to inspect intervals.
            filled = [
                (hole_reports[0]["winner"] if s in (None, "?") else str(s))
                for s in guide["phones"]
            ]
            if UNKNOWN_SYM in filled:
                # Decode unconstrained on span to still emit segment intervals
                raw_trace, _ = decode_dp(tables, None)
            else:
                raw_trace, _ = decode_dp(tables, filled)
        elif mode == "align":
            raw_trace, _ = decode_dp(tables, [str(s) for s in guide["phones"]])
        else:
            raw_trace, _ = decode_dp(tables, None)

        trace = _merge_contiguous_nonspeech(raw_trace, sil_idx, noi_idx)

        # Evaluate each segment in `trace`
        span_seg_records = []
        for idx_t, (a, b, k) in enumerate(trace):
            abs_lo = sp_lo + a
            abs_hi = sp_lo + b
            s_samp = int(feats["origin_sample"] + abs_lo * hop)
            e_samp = int(feats["origin_sample"] + abs_hi * hop)
            d = b - a
            ev_counter += 1
            ev_id = f"{recording_id}:seg{ev_counter}"

            prev_state = b_idx if idx_t == 0 else trace[idx_t - 1][2]
            next_state = b_idx if idx_t == len(trace) - 1 else trace[idx_t + 1][2]

            if k == sil_idx:
                span_seg_records.append(
                    dict(
                        evidence_id=ev_id,
                        start_sample=s_samp,
                        end_sample=e_samp,
                        lo=abs_lo,
                        hi=abs_hi,
                        status="silence",
                        symbol=None,
                        top_candidate=None,
                        status_reason="below_silence_energy_gate",
                        score_breakdown=None,
                        fixed_span_candidates=[],
                    )
                )
                continue

            # Compute exact same-boundary candidate table across all P known phones
            d_cap = min(d, tables["costs"].shape[1] - 1)
            ph_idx = _segment_phase_indices(d)
            t_range = np.arange(a, b)

            c_by_group = {
                g: np.mean(tables["frame_comp"][g][t_range, :, ph_idx], axis=0)  # (P,)
                for g in tables["frame_comp"]
            }
            ac_per_frame = np.mean(tables["weighted_frame"][t_range, :, ph_idx], axis=0)  # (P,)
            dur_vec = float(cfg["w_cut"]) + float(cfg["w_dur"]) * (
                np.log(d / compiled["med_dur"]) / compiled["log_std"]
            ) ** 2
            ctx_vec = tables["ctx"][prev_state, :p_count] + tables["ctx"][:p_count, next_state]
            tot_vec = d * ac_per_frame + dur_vec + ctx_vec

            order_p = np.argsort(tot_vec, kind="stable")
            fixed_cands = []
            for j in order_p:
                jj = int(j)
                fixed_cands.append(
                    dict(
                        symbol=labels[jj],
                        shape=float(c_by_group["shape"][jj]),
                        onset=float(c_by_group["onset"][jj]),
                        periodicity=float(c_by_group["periodicity"][jj]),
                        transition=float(c_by_group["transition"][jj]),
                        pitch=float(c_by_group["pitch"][jj]),
                        acoustic_per_frame=float(ac_per_frame[jj]),
                        duration_cost=float(dur_vec[jj]),
                        context_cost=float(ctx_vec[jj]),
                        total_cost=float(tot_vec[jj]),
                    )
                )

            best_known = fixed_cands[0]
            second_known = fixed_cands[1] if len(fixed_cands) > 1 else None
            same_span_margin = (
                float((second_known["total_cost"] - best_known["total_cost"]) / d)
                if second_known is not None
                else float("inf")
            )

            if k == noi_idx:
                # Check if noise vs speech is indistinguishable
                noi_cost = float(tables["costs"][b, d_cap, noi_idx]) if d <= d_cap else float("inf")
                diff_ns = (best_known["total_cost"] - noi_cost) / d
                if abs(diff_ns) <= float(cfg["noise_speech_margin"]):
                    st_name = "unknown"
                    st_reason = "speech_vs_noise_indistinguishable"
                else:
                    st_name = "noise"
                    st_reason = "non_speech_aperiodic_flat_spectrum"
                span_seg_records.append(
                    dict(
                        evidence_id=ev_id,
                        start_sample=s_samp,
                        end_sample=e_samp,
                        lo=abs_lo,
                        hi=abs_hi,
                        status=st_name,
                        symbol=None,
                        top_candidate=best_known["symbol"],
                        status_reason=st_reason,
                        runner_up_margin_per_frame=same_span_margin,
                        score_breakdown=best_known,
                        fixed_span_candidates=fixed_cands,
                    )
                )
                continue

            if k == unk_idx:
                chosen_info = best_known
                st_name = "unknown"
                st_reason = "unknown_state_lower_cost_than_all_known_phones"
                sym_val = None
            else:
                chosen_sym = labels[k]
                chosen_info = next(c for c in fixed_cands if c["symbol"] == chosen_sym)
                # Runner-up relative to chosen phone
                others = [c for c in fixed_cands if c["symbol"] != chosen_sym]
                same_span_margin = (
                    float((others[0]["total_cost"] - chosen_info["total_cost"]) / d)
                    if others
                    else float("inf")
                )
                if not cfg.get("force_all_known", False) and (
                    chosen_info["acoustic_per_frame"] > float(cfg["unknown_cost"])
                ):
                    st_name = "unknown"
                    st_reason = "exceeds_unknown_acoustic_threshold"
                    sym_val = None
                elif (
                    mode in ("free", "span")
                    and not cfg.get("force_all_known", False)
                    and same_span_margin <= float(cfg["uncertain_margin"])
                ):
                    st_name = "uncertain"
                    st_reason = "close_same_span_rival"
                    sym_val = None
                else:
                    st_name = "known"
                    st_reason = "committed"
                    sym_val = chosen_sym

            rec_seg = dict(
                evidence_id=ev_id,
                start_sample=s_samp,
                end_sample=e_samp,
                lo=abs_lo,
                hi=abs_hi,
                local_a=a,
                local_b=b,
                state_k=k,
                status=st_name,
                symbol=sym_val,
                top_candidate=chosen_info["symbol"],
                status_reason=st_reason,
                runner_up_margin_per_frame=same_span_margin,
                score_breakdown=chosen_info,
                fixed_span_candidates=fixed_cands,
            )
            span_seg_records.append(rec_seg)

            # Segment-level poor_fit & ambiguous alerts
            seg_db_mean = float(np.mean(crop["db"][a:b]))
            rec_causes = recording_condition_candidates(feats["diagnostics"], seg_db_mean)

            if chosen_info["acoustic_per_frame"] > float(cfg["poor_fit_cost"]):
                alerts.append(
                    dict(
                        type="poor_fit",
                        scope="segment",
                        start_sample=s_samp,
                        end_sample=e_samp,
                        lo=abs_lo,
                        hi=abs_hi,
                        observed=dict(
                            best_candidate=chosen_info["symbol"],
                            status=st_name,
                            acoustic_per_frame=chosen_info["acoustic_per_frame"],
                            component_costs={
                                g: chosen_info[g]
                                for g in ("shape", "onset", "periodicity", "transition", "pitch")
                            },
                            possible_recording_causes=rec_causes,
                        ),
                        compared_against=dict(
                            threshold=float(cfg["poor_fit_cost"]),
                            second_candidate=second_known["symbol"] if second_known else None,
                        ),
                        criterion=f"acoustic_per_frame > {cfg['poor_fit_cost']}",
                        evidence_id=ev_id,
                    )
                )

            if second_known is not None and same_span_margin <= float(cfg["ambiguous_margin"]):
                ties = [
                    c["symbol"]
                    for c in fixed_cands
                    if abs(c["total_cost"] - chosen_info["total_cost"]) <= 1e-12
                ]
                alerts.append(
                    dict(
                        type="ambiguous",
                        scope="fixed_span",
                        start_sample=s_samp,
                        end_sample=e_samp,
                        lo=abs_lo,
                        hi=abs_hi,
                        observed=dict(
                            primary=chosen_info["symbol"],
                            goodness_of_fit_acoustic_per_frame=chosen_info["acoustic_per_frame"],
                            margin_per_frame=same_span_margin,
                            tied_symbols=ties if len(ties) > 1 else [],
                        ),
                        compared_against=dict(
                            rival=second_known["symbol"],
                            rival_acoustic_per_frame=second_known["acoustic_per_frame"],
                            rival_total_cost=second_known["total_cost"],
                        ),
                        criterion=f"runner_up_margin_per_frame <= {cfg['ambiguous_margin']}",
                        evidence_id=ev_id,
                    )
                )

            # Sub-segment localized trajectory discrepancy (e.g. brief glide/transition inside committed phone)
            if k < p_count and d >= 3:
                fr_costs = tables["weighted_frame"][t_range, k, ph_idx]
                win2 = 0.5 * (fr_costs[:-1] + fr_costs[1:])
                pk_idx = int(np.argmax(win2))
                pk_val = float(win2[pk_idx])
                if pk_val > float(cfg["local_anomaly_cost"]):
                    sub_lo = abs_lo + pk_idx
                    sub_hi = abs_lo + pk_idx + 2
                    sub_frames = [a + pk_idx, a + pk_idx + 1]
                    sub_phases = [int(ph_idx[pk_idx]), int(ph_idx[pk_idx + 1])]
                    res_vec = np.mean(
                        crop["shape"][sub_frames] - compiled["t_shape"][k, sub_phases],
                        axis=0,
                    )
                    top_bands = np.argsort(np.abs(res_vec))[::-1][:3]
                    dom_hz = [round(float(ERB_CENTERS_HZ[bi]), 1) for bi in top_bands]
                    alerts.append(
                        dict(
                            type="poor_fit",
                            scope="localized_subspan",
                            start_sample=int(feats["origin_sample"] + sub_lo * hop),
                            end_sample=int(feats["origin_sample"] + sub_hi * hop),
                            lo=sub_lo,
                            hi=sub_hi,
                            observed=dict(
                                parent_symbol=chosen_info["symbol"],
                                parent_span=[abs_lo, abs_hi],
                                peak_2frame_cost=pk_val,
                                parent_mean_cost=chosen_info["acoustic_per_frame"],
                                dominant_erb_bands_hz=dom_hz,
                                erb_deviation_db=[float(res_vec[bi]) for bi in top_bands],
                                possible_recording_causes=rec_causes,
                            ),
                            compared_against=dict(
                                local_anomaly_threshold=float(cfg["local_anomaly_cost"]),
                            ),
                            criterion=f"20ms_subspan_cost > {cfg['local_anomaly_cost']}",
                            evidence_id=ev_id,
                        )
                    )
                    anomalies_for_recurrence.append(
                        dict(
                            recording_id=recording_id,
                            lo=sub_lo,
                            hi=sub_hi,
                            start_sample=int(feats["origin_sample"] + sub_lo * hop),
                            end_sample=int(feats["origin_sample"] + sub_hi * hop),
                            context=chosen_info["symbol"],
                            peak_excess=pk_val,
                            residual_vector=res_vec.tolist(),
                            dominant_bands_hz=dom_hz,
                            evidence_id=ev_id,
                        )
                    )

        # Variable-boundary multi-phone competing paths on contiguous 2- and 3-phone windows
        speech_indices = [
            i for i, r in enumerate(span_seg_records) if r["status"] in ("known", "uncertain", "unknown") and "local_a" in r
        ]
        seen_windows: set[tuple[int, int]] = set()
        for w_size in (2, 3):
            for pos_s in range(len(speech_indices) - w_size + 1):
                idxs = speech_indices[pos_s : pos_s + w_size]
                # Require contiguous speech segments
                if any(idxs[j + 1] != idxs[j] + 1 for j in range(len(idxs) - 1)):
                    continue
                first_seg = span_seg_records[idxs[0]]
                last_seg = span_seg_records[idxs[-1]]
                u, v = int(first_seg["local_a"]), int(last_seg["local_b"])
                if v - u > 55 or (u, v) in seen_windows:
                    continue
                seen_windows.add((u, v))
                left_st = b_idx if idxs[0] == 0 else trace[idxs[0] - 1][2]
                right_st = b_idx if idxs[-1] == len(trace) - 1 else trace[idxs[-1] + 1][2]

                ranked_paths = enumerate_local_competing_paths(tables, u, v, left_st, right_st)
                if len(ranked_paths) < 2:
                    continue

                abs_u, abs_v = sp_lo + u, sp_lo + v
                for rp in ranked_paths:
                    rp["spans_global"] = [[sp_lo + x0, sp_lo + x1] for x0, x1 in rp["spans"]]

                primary_syms = [
                    (span_seg_records[ii]["top_candidate"] if span_seg_records[ii]["state_k"] != unk_idx else UNKNOWN_SYM)
                    for ii in idxs
                ]
                win_record = dict(
                    lo=abs_u,
                    hi=abs_v,
                    start_sample=int(feats["origin_sample"] + abs_u * hop),
                    end_sample=int(feats["origin_sample"] + abs_v * hop),
                    primary_symbols=primary_syms,
                    hypotheses=ranked_paths,
                )
                all_competing_windows.append(win_record)

                # Check if a different-length hypothesis (e.g. 3-phone `k w a` vs 2-phone `k a`) competes closely
                p0 = ranked_paths[0]
                diff_len_rivals = [r for r in ranked_paths[1:] if r["n_segments"] != p0["n_segments"]]
                if diff_len_rivals and diff_len_rivals[0]["excess_per_frame"] <= float(cfg["ambiguous_margin"]):
                    riv = diff_len_rivals[0]
                    alerts.append(
                        dict(
                            type="ambiguous",
                            scope="multi_phone_variable_boundary",
                            start_sample=win_record["start_sample"],
                            end_sample=win_record["end_sample"],
                            lo=abs_u,
                            hi=abs_v,
                            observed=dict(
                                best_path=p0["symbols"],
                                best_spans=p0["spans_global"],
                                best_cost_per_frame=p0["cost_per_frame"],
                                excess_per_frame=riv["excess_per_frame"],
                            ),
                            compared_against=dict(
                                rival_path=riv["symbols"],
                                rival_spans=riv["spans_global"],
                                rival_cost_per_frame=riv["cost_per_frame"],
                            ),
                            criterion=f"variable_boundary_excess_per_frame <= {cfg['ambiguous_margin']}",
                            evidence_id=first_seg["evidence_id"],
                        )
                    )
                    # If margin is very tight in free/span mode, withhold contested segments as uncertain
                    if (
                        mode in ("free", "span")
                        and not cfg.get("force_all_known", False)
                        and riv["excess_per_frame"] <= float(cfg["uncertain_margin"]) * 0.75
                    ):
                        for ii in idxs:
                            if span_seg_records[ii]["status"] == "known":
                                span_seg_records[ii]["status"] = "uncertain"
                                span_seg_records[ii]["symbol"] = None
                                span_seg_records[ii]["status_reason"] = "competing_multi_phone_segmentation"

                # Also check boundary transition anomaly between adjacent committed phones (e.g. `k -> a` transition)
                if w_size == 2 and all(span_seg_records[ii]["state_k"] < p_count for ii in idxs):
                    s_left, s_right = span_seg_records[idxs[0]], span_seg_records[idxs[1]]
                    bnd = int(s_left["local_b"])
                    b_lo = max(u, bnd - 2)
                    b_hi = min(v, bnd + 2)
                    if b_hi - b_lo >= 2:
                        # Compute 2-phone boundary cost on [b_lo, b_hi)
                        k_l, k_r = int(s_left["state_k"]), int(s_right["state_k"])
                        ph_l = _segment_phase_indices(int(s_left["local_b"] - s_left["local_a"]))
                        ph_r = _segment_phase_indices(int(s_right["local_b"] - s_right["local_a"]))
                        bnd_costs = []
                        res_rows = []
                        for tf in range(b_lo, b_hi):
                            if tf < bnd:
                                pi = int(ph_l[tf - int(s_left["local_a"])])
                                bnd_costs.append(float(tables["weighted_frame"][tf, k_l, pi]))
                                res_rows.append(crop["shape"][tf] - compiled["t_shape"][k_l, pi])
                            else:
                                pi = int(ph_r[tf - int(s_right["local_a"])])
                                bnd_costs.append(float(tables["weighted_frame"][tf, k_r, pi]))
                                res_rows.append(crop["shape"][tf] - compiled["t_shape"][k_r, pi])
                        bnd_mean = float(np.mean(bnd_costs))
                        if bnd_mean > float(cfg["local_anomaly_cost"]):
                            res_vec = np.mean(np.stack(res_rows, axis=0), axis=0)
                            top_b = np.argsort(np.abs(res_vec))[::-1][:3]
                            dom_hz = [round(float(ERB_CENTERS_HZ[bi]), 1) for bi in top_b]
                            # Check if any 3-phone rival improves this transition
                            three_rivals = [r for r in ranked_paths if r["n_segments"] == 3]
                            best_3 = three_rivals[0]["symbols"] if three_rivals else None
                            abs_blo, abs_bhi = sp_lo + b_lo, sp_lo + b_hi
                            alerts.append(
                                dict(
                                    type="poor_fit",
                                    scope="boundary_transition",
                                    start_sample=int(feats["origin_sample"] + abs_blo * hop),
                                    end_sample=int(feats["origin_sample"] + abs_bhi * hop),
                                    lo=abs_blo,
                                    hi=abs_bhi,
                                    observed=dict(
                                        pair=[labels[k_l], labels[k_r]],
                                        boundary_window_cost=bnd_mean,
                                        dominant_erb_bands_hz=dom_hz,
                                        erb_deviation_db=[float(res_vec[bi]) for bi in top_b],
                                    ),
                                    compared_against=dict(
                                        local_anomaly_threshold=float(cfg["local_anomaly_cost"]),
                                        best_3phone_alternative=best_3,
                                    ),
                                    criterion=f"boundary_transition_cost > {cfg['local_anomaly_cost']}",
                                    evidence_id=s_left["evidence_id"],
                                )
                            )
                            anomalies_for_recurrence.append(
                                dict(
                                    recording_id=recording_id,
                                    lo=abs_blo,
                                    hi=abs_bhi,
                                    start_sample=int(feats["origin_sample"] + abs_blo * hop),
                                    end_sample=int(feats["origin_sample"] + abs_bhi * hop),
                                    context=f"{labels[k_l]}|{labels[k_r]}",
                                    peak_excess=bnd_mean,
                                    residual_vector=res_vec.tolist(),
                                    dominant_bands_hz=dom_hz,
                                    evidence_id=s_left["evidence_id"],
                                )
                            )

        # Clean internal temporary keys before saving
        for r in span_seg_records:
            r.pop("local_a", None)
            r.pop("local_b", None)
            r.pop("state_k", None)
        all_segments.extend(span_seg_records)

    if mode != "free" and cursor < n_total:
        all_segments.append(
            dict(
                start_sample=int(feats["origin_sample"] + cursor * hop),
                end_sample=int(feats["origin_sample"] + n_total * hop),
                lo=cursor,
                hi=n_total,
                status="silence",
                symbol=None,
                top_candidate=None,
                status_reason="outside_supplied_span",
                score_breakdown=None,
                fixed_span_candidates=[],
            )
        )

    # Extract contiguous known symbol runs for rule-table cross-checking (never bridging gaps!)
    known_runs: list[list[str]] = []
    known_seg_runs: list[list[dict]] = []
    cur_syms: list[str] = []
    cur_segs: list[dict] = []
    for seg in all_segments:
        if seg["status"] == "known" and seg["symbol"] is not None:
            cur_syms.append(seg["symbol"])
            cur_segs.append(seg)
        else:
            if cur_syms:
                known_runs.append(cur_syms)
                known_seg_runs.append(cur_segs)
                cur_syms, cur_segs = [], []
    if cur_syms:
        known_runs.append(cur_syms)
        known_seg_runs.append(cur_segs)

    rules_report = inspect_rules_table(known_runs, rules)
    for ul in rules_report["unseen_labels"]:
        seg = known_seg_runs[ul["run_index"]][ul["position"]]
        alerts.append(
            dict(
                type="unseen_label",
                start_sample=seg["start_sample"],
                end_sample=seg["end_sample"],
                lo=seg["lo"],
                hi=seg["hi"],
                observed=dict(symbol=ul["symbol"]),
                compared_against=dict(rules_target_state=ul["reason"]),
                criterion="symbol missing or zero-count in rules A.targets",
                evidence_id=seg["evidence_id"],
            )
        )
    for up in rules_report["unseen_pairs"]:
        s1 = known_seg_runs[up["run_index"]][up["position"]]
        s2 = known_seg_runs[up["run_index"]][up["position"] + 1]
        alerts.append(
            dict(
                type="unseen_pair",
                start_sample=s1["start_sample"],
                end_sample=s2["end_sample"],
                lo=s1["lo"],
                hi=s2["hi"],
                observed=dict(symbols=up["symbols"]),
                compared_against=dict(rules_pair_state=up["reason"]),
                criterion="both symbols in A.targets but ordered adjacency absent or zero-count in A.pairs",
                evidence_id=s1["evidence_id"],
            )
        )

    # Intra-clip recurrent anomalies
    alerts.extend(detect_recurrent_patterns(anomalies_for_recurrence))

    ref_q50 = float(bank.get("calibration", {}).get("cost_q50", 1.0))
    genesis_events, genesis_summary = build_genesis_events(
        all_segments,
        ref_q50=ref_q50,
        adjusted=(mode in ("free", "span", "align")),
    )

    elapsed_s = time.perf_counter() - t0
    audio_dur_s = (n_total * HOP_MS) / 1000.0

    import importlib.metadata as meta
    import platform

    deps = {"python": platform.python_version()}
    for pkg in ("numpy", "scipy"):
        deps[pkg] = meta.version(pkg)

    return dict(
        schema="mimi_evidence_v1",
        version=VERSION,
        run_info=dict(
            recording_id=recording_id,
            wav_sha256=feats["wav_sha256"],
            bank_sha256=bank.get("bank_sha256"),
            sample_rate=feats["sr"],
            hop_ms=HOP_MS,
            hop_samples=hop,
            origin_sample=feats["origin_sample"],
            analyzed_end_sample=feats["analyzed_end_sample"],
            total_wav_samples=feats["total_wav_samples"],
            remainder_samples=feats["remainder_samples"],
            rounding_rule=feats["rounding_rule"],
            n_frames=n_total,
            audio_duration_s=audio_dur_s,
            elapsed_s=elapsed_s,
            real_time_factor=elapsed_s / max(1e-6, audio_dur_s),
            mode=mode,
            hints_used=hints_used,
            config=cfg,
            dependencies=deps,
        ),
        diagnostics=feats["diagnostics"],
        segments=all_segments,
        competing_windows=all_competing_windows,
        hole_reports=hole_reports,
        rules_inspection=rules_report,
        alerts=alerts,
        anomalies_index=anomalies_for_recurrence,
        genesis_bridge=dict(
            events_count=len(genesis_events),
            summary=genesis_summary,
        ),
        genesis_events=genesis_events,
    )
