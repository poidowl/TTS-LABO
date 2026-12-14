"""KOE-P 0.1 Carbon relational restoration and base-only prediction.

Standard library only. Never reads target 72 bytes or record['source'] hash during
restoration or prediction. Compatible with arbitrary ascending record['ids']
(e.g., koe_p.grid or neon.select) and arbitrary subsets of koe_p.C.
"""

import json
import math
import sys
from pathlib import Path

from koe_p import C, check, restore as restore_standard, rows, valid

SCALE = 1_000_000

GLOT_COLS = [4, 5, 6, 7, 8, 9]          # 70 - 354 Hz (H1 / glottal closure foundation)
F1_COLS = [10, 11, 12, 13]              # 437 - 766 Hz (F1 jaw opening)
F2_COLS = [15, 16, 17, 18]              # 1071 - 1712 Hz (F2 oral vowel tongue-body)
TWANG_COLS = [20, 21, 22, 23]           # 2307 - 3557 Hz (epilaryngeal cute twang ring)
REV_DEFAULT_COLS = [20, 21, 22, 23, 24, 25, 44, 45, 46, 47, 48, 49, 50, 51]


def _exp_decay_int(dist, tau_tenths):
    if dist <= 0:
        return SCALE
    if dist >= 250:
        return 0
    return int(math.floor(SCALE * math.exp((-10.0 * dist) / tau_tenths) + 0.5))


def _mid_rank_quantiles_int(values):
    m = len(values)
    if m == 0:
        return []
    if m == 1:
        return [500_000]
    sorted_vals = sorted(values)
    out = [0] * m
    for idx, val in enumerate(values):
        lo, hi = 0, m
        while lo < hi:
            mid = (lo + hi) >> 1
            if sorted_vals[mid] < val:
                lo = mid + 1
            else:
                hi = mid
        lo2 = lo
        while lo2 < m and sorted_vals[lo2] == val:
            lo2 += 1
        out[idx] = ((lo + lo2 - 1) * SCALE) // (2 * (m - 1))
    return out


def _validate_record(record, n_frames):
    check(
        isinstance(record, dict)
        and record.get("version") == "KOE-P/0.1"
        and record.get("frames") == n_frames
        and record.get("mode") in ("rank", "sample")
    )
    ids = record.get("ids")
    cols = record.get("cols")
    data = record.get("data")
    check(valid(ids, n_frames) and bool(ids) and ids == sorted(set(ids)))
    check(
        valid(cols, 52)
        and bool(cols)
        and cols == sorted(set(cols))
        and set(cols) <= set(C)
        and isinstance(data, list)
        and len(cols) == len(data)
    )
    for v in data:
        check(valid(v, 256) and len(v) == len(ids))
        if record["mode"] == "rank":
            check(set(v) == set(range(max(v) + 1)))


def restore(record, base_bytes):
    """Restore a KOE1 byte stream from a .koep dict and base KOE1 bytes.

    Preserves base header, pitch/shimmer/air-tilt (0..3), phase residual (32..39),
    unvoiced rows, unspecified columns, and exact per-column voiced byte multisets.
    Never reads original 72 or record['source'].
    """
    x = rows(base_bytes)
    n = len(x)
    _validate_record(record, n)

    ids = record["ids"]
    cols = record["cols"]
    p_data = record["data"]
    mode = record["mode"]

    if mode == "sample" or len(ids) == n:
        return restore_standard(record, base_bytes)

    g = []
    is_voiced_base = [0] * n
    run_id = [-1] * n
    r_cnt = 0
    for t in range(n):
        if x[t][0] or x[t][1]:
            g.append(t)
            is_voiced_base[t] = 1
            if t == 0 or run_id[t - 1] == -1:
                r_cnt += 1
            run_id[t] = r_cnt

    if len(g) <= 1:
        return restore_standard(record, base_bytes)

    near_g = [0] * n
    gp = 0
    for t in range(n):
        while gp + 1 < len(g) and abs(g[gp + 1] - t) <= abs(g[gp] - t):
            gp += 1
        near_g[t] = g[gp]

    # 1. Separate unvoiced -95 dB knots (where all harmonic columns hit rank 0)
    env_c = [c for c, col in enumerate(cols) if 4 <= col < 32]
    has_pos_env = any(any(v > 0 for v in p_data[c]) for c in env_c)
    v_knots = []
    for k in range(len(ids)):
        if len(env_c) >= 4 and has_pos_env:
            voiced_knot = any(p_data[c][k] > 0 for c in env_c)
        else:
            voiced_knot = bool(is_voiced_base[ids[k]])
        if voiced_knot:
            v_knots.append(k)

    if len(v_knots) < 2:
        return restore_standard(record, base_bytes)

    # 2. Within-sentence voiced quantile ranks of base_bytes in [0, SCALE]
    q_base = {}
    for j in cols:
        q_vals = _mid_rank_quantiles_int([x[t][j] for t in g])
        arr = [0] * n
        for idx, t in enumerate(g):
            arr[t] = q_vals[idx]
        q_base[j] = arr

    # 3. Subset-calibrated voiced knot quantiles in [0, SCALE]
    kv = len(v_knots)
    density_milli = min(1000, (kv * 1000) // len(g))
    calib_milli = max(0, (850 * (1000 - density_milli)) // 1000)

    knot_trust_milli = [0] * len(ids)
    for k in v_knots:
        dist_v = abs(near_g[ids[k]] - ids[k])
        knot_trust_milli[k] = 1000 if dist_v == 0 else (650 if dist_v == 1 else 300)

    q_knot = []
    for c, j in enumerate(cols):
        v = p_data[c]
        sorted_rec = sorted(v[k] for k in v_knots)
        sorted_base_sub = sorted(q_base[j][near_g[ids[k]]] for k in v_knots)
        arr = [0] * len(ids)
        for k in v_knots:
            val = v[k]
            lo, hi = 0, kv
            while lo < hi:
                mid = (lo + hi) >> 1
                if sorted_rec[mid] < val:
                    lo = mid + 1
                else:
                    hi = mid
            lo2 = lo
            while lo2 < kv and sorted_rec[lo2] == val:
                lo2 += 1
            unif_q = ((lo + lo2 - 1) * SCALE) // (2 * (kv - 1))
            cal_q = sum(sorted_base_sub[lo:lo2]) // (lo2 - lo)
            raw_q = ((1000 - calib_milli) * unif_q + calib_milli * cal_q) // 1000
            base_ref = q_base[j][near_g[ids[k]]]
            if density_milli >= 850:
                tr_milli = 1000
            else:
                tr_milli = (knot_trust_milli[k] * (450 + (550 * density_milli) // 1000)) // 1000
            arr[k] = base_ref + (tr_milli * (raw_q - base_ref)) // 1000
        q_knot.append(arr)

    # 4. Adaptive Voiced-Knot + Base Articulatory Carrier Transport
    knot_dist = [0] * n
    vp = 0
    for i in g:
        while vp + 1 < kv and abs(ids[v_knots[vp + 1]] - i) <= abs(ids[v_knots[vp]] - i):
            vp += 1
        knot_dist[i] = abs(ids[v_knots[vp]] - i)

    score = {}
    first_t = ids[v_knots[0]]
    last_t = ids[v_knots[kv - 1]]
    for c, j in enumerate(cols):
        qk = q_knot[c]
        qb = q_base[j]
        sc = [0] * n
        vp = 0
        for i in g:
            while vp + 1 < kv and ids[v_knots[vp + 1]] <= i:
                vp += 1
            k0 = v_knots[vp]
            t0 = ids[k0]
            g0 = near_g[t0]
            d0 = qk[k0] - qb[g0]

            if i == t0:
                sc[i] = qk[k0]
            elif i < first_t:
                dk = qk[v_knots[0]] - qb[near_g[first_t]]
                tau_t = 50 if run_id[first_t] == run_id[i] else 22
                sc[i] = qb[i] + (_exp_decay_int(first_t - i, tau_t) * dk) // SCALE
            elif i > last_t:
                dk = qk[v_knots[kv - 1]] - qb[near_g[last_t]]
                tau_t = 50 if run_id[last_t] == run_id[i] else 22
                sc[i] = qb[i] + (_exp_decay_int(i - last_t, tau_t) * dk) // SCALE
            else:
                k1 = v_knots[vp + 1]
                t1 = ids[k1]
                g1 = near_g[t1]
                d1 = qk[k1] - qb[g1]
                same0 = run_id[t0] == run_id[i]
                same1 = run_id[t1] == run_id[i]
                gap = t1 - t0

                if same0 and same1:
                    num = i - t0
                    q_lin = qk[k0] + ((qk[k1] - qk[k0]) * num) // gap
                    b_lin = qb[g0] + ((qb[g1] - qb[g0]) * num) // gap
                    w_car_milli = (10000 * (gap - 1)) // (10 * gap + 14)
                    interp_car = q_lin + (w_car_milli * (qb[i] - b_lin)) // 1000
                    mid_dist = min(i - t0, t1 - i)
                    shrink = _exp_decay_int(mid_dist - 1, 50) if (gap >= 5 and mid_dist > 1) else SCALE
                    sc[i] = qb[i] + (shrink * (interp_car - qb[i])) // SCALE
                elif same0:
                    sc[i] = qb[i] + (_exp_decay_int(i - t0, 45) * d0) // SCALE
                elif same1:
                    sc[i] = qb[i] + (_exp_decay_int(t1 - i, 45) * d1) // SCALE
                else:
                    w0 = _exp_decay_int(i - t0, 25)
                    w1 = _exp_decay_int(t1 - i, 25)
                    den = max(1_800_000, w0 + w1)
                    sc[i] = qb[i] + (w0 * d0 + w1 * d1) // den
        score[j] = sc

    # 5. Inter-band Relational Convergence Coupling (R_conv: Glottal+F0 <-> Twang/HighAir, F2 decoupling)
    gl_cols = [j for j in cols if 4 <= j <= 9]
    f2_cols = [j for j in cols if 15 <= j <= 18]
    tw_cols = [j for j in cols if (20 <= j <= 24) or (48 <= j <= 51)]
    if gl_cols and tw_cols:
        f0_vals = _mid_rank_quantiles_int([x[t][0] + 256 * x[t][1] for t in g])
        f0q = [0] * n
        for idx, t in enumerate(g):
            f0q[t] = f0_vals[idx]

        for i in g:
            if knot_dist[i] == 0:
                continue
            w_milli = min(160, (160 * knot_dist[i] * 10) // 25)
            gl_val = sum(score[gj][i] for gj in gl_cols) // len(gl_cols)
            if f2_cols:
                f2_val = sum(score[fj][i] for fj in f2_cols) // len(f2_cols)
            else:
                f2_val = 500_000
            rel_shift = ((gl_val + f0q[i]) // 2) - f2_val
            for tj in tw_cols:
                eff_w = w_milli if tj < 32 else (w_milli * 6) // 10
                score[tj][i] += (eff_w * rel_shift) // 1000

    # 6. Value-multiset-preserving rank assignment on voiced frames g
    for j in cols:
        sc = score[j]
        order = sorted(g, key=lambda i: (sc[i], x[i][j], i))
        for i, b in zip(order, sorted(x[i][j] for i in g)):
            x[i][j] = b

    return base_bytes[:16] + b"".join(x)


def predict(base_bytes):
    """Predict 72-like column rank order for an unknown sentence from 69 base_bytes alone.

    Uses zero target-72 input: applies intra-run 3-tap rank carrier plus
    Glottal+F0 <-> Twang convergence and passive F2 decoupling on cols 20..24.
    """
    x = rows(base_bytes)
    n = len(x)
    g = []
    is_v = [0] * n
    for t in range(n):
        if x[t][0] or x[t][1]:
            g.append(t)
            is_v[t] = 1
    if len(g) <= 1:
        return bytes(base_bytes)

    q_base = {}
    for j in C:
        q_vals = _mid_rank_quantiles_int([x[t][j] for t in g])
        arr = [0] * n
        for idx, t in enumerate(g):
            arr[t] = q_vals[idx]
        q_base[j] = arr

    f0_vals = _mid_rank_quantiles_int([x[t][0] + 256 * x[t][1] for t in g])
    f0q = [0] * n
    for idx, t in enumerate(g):
        f0q[t] = f0_vals[idx]

    gl = [0] * n
    f2 = [0] * n
    for t in g:
        gl[t] = sum(q_base[j][t] for j in GLOT_COLS) // len(GLOT_COLS)
        f2[t] = sum(q_base[j][t] for j in F2_COLS) // len(F2_COLS)

    for j in C:
        sc = [0] * n
        qb = q_base[j]
        for t in g:
            rp = qb[t - 1] if (t > 0 and is_v[t - 1]) else qb[t]
            rc = qb[t]
            rn = qb[t + 1] if (t + 1 < n and is_v[t + 1]) else qb[t]
            s_val = (180 * rp + 640 * rc + 180 * rn) // 1000
            if 20 <= j <= 24:
                rel_shift = ((gl[t] + f0q[t]) // 2) - f2[t]
                s_val += (140 * rel_shift) // 1000
            sc[t] = s_val
        order = sorted(g, key=lambda i: (sc[i], x[i][j], i))
        for i, b in zip(order, sorted(x[i][j] for i in g)):
            x[i][j] = b

    return base_bytes[:16] + b"".join(x)


def destroy_relation_global(koe_bytes, cols=None):
    """Control operation where R_conv vanishes via global voiced time-reversal of upper bands.

    Strictly preserves every column's value multiset and unvoiced rows.
    """
    target_cols = REV_DEFAULT_COLS if cols is None else cols
    x = rows(koe_bytes)
    g = [t for t in range(len(x)) if x[t][0] or x[t][1]]
    for j in target_cols:
        rev = [x[t][j] for t in reversed(g)]
        for t, val in zip(g, rev):
            x[t][j] = val
    return koe_bytes[:16] + b"".join(x)


def destroy_relation_local(koe_bytes, window=8, cols=None):
    """Local control operation where R_conv weakens/vanishes without breaking vowel pronunciation.

    Reverses non-overlapping intra-run voiced windows (default 8 frames = 80 ms) on upper bands
    while keeping macro vowel F1/F2 trajectories and every column's value multiset intact.
    """
    check(isinstance(window, int) and window >= 2)
    target_cols = REV_DEFAULT_COLS if cols is None else cols
    x = rows(koe_bytes)
    n = len(x)
    i = 0
    while i < n:
        if not (x[i][0] or x[i][1]):
            i += 1
            continue
        end = i
        while end < n and (x[end][0] or x[end][1]):
            end += 1
        b = i
        while b + 1 < end:
            b_end = min(end, b + window)
            for j in target_cols:
                l_idx, r_idx = b, b_end - 1
                while l_idx < r_idx:
                    x[l_idx][j], x[r_idx][j] = x[r_idx][j], x[l_idx][j]
                    l_idx += 1
                    r_idx -= 1
            b += window
        i = end
    return koe_bytes[:16] + b"".join(x)


def smooth_121_rank(koe_bytes, cols=None):
    """Control operation applying 1:2:1 adjacent voiced-row smoothing while preserving exact column multisets."""
    target_cols = C if cols is None else cols
    x = rows(koe_bytes)
    n = len(x)
    g = []
    is_v = [0] * n
    for t in range(n):
        if x[t][0] or x[t][1]:
            g.append(t)
            is_v[t] = 1
    for j in target_cols:
        sc = [0] * n
        for t in g:
            prev_v = x[t - 1][j] if (t > 0 and is_v[t - 1]) else x[t][j]
            next_v = x[t + 1][j] if (t + 1 < n and is_v[t + 1]) else x[t][j]
            sc[t] = prev_v + 2 * x[t][j] + next_v
        order = sorted(g, key=lambda i: (sc[i], x[i][j], i))
        for i, b in zip(order, sorted(x[i][j] for i in g)):
            x[i][j] = b
    return koe_bytes[:16] + b"".join(x)


def _pearson(a, b):
    n = len(a)
    if n < 3:
        return 0.0
    ma = sum(a) / n
    mb = sum(b) / n
    num = sum((xa - ma) * (xb - mb) for xa, xb in zip(a, b))
    da = sum((xa - ma) ** 2 for xa in a)
    db = sum((xb - mb) ** 2 for xb in b)
    if da <= 1e-12 or db <= 1e-12:
        return 0.0
    return num / math.sqrt(da * db)


def measure_relation(koe_bytes):
    """Compute pure rank-space laryngeal-twang convergence R_conv and differential coupling delta_rho."""
    x = rows(koe_bytes)
    g = [t for t in range(len(x)) if x[t][0] or x[t][1]]
    if len(g) < 4:
        return {"r_conv": 0.0, "delta_rho": 0.0, "rho_glot_twang": 0.0, "rho_f2_twang": 0.0}
    rk = {j: [v / SCALE for v in _mid_rank_quantiles_int([x[t][j] for t in g])] for j in (GLOT_COLS + F2_COLS + TWANG_COLS)}
    gl = [sum(rk[j][m] for j in GLOT_COLS) / len(GLOT_COLS) for m in range(len(g))]
    f2 = [sum(rk[j][m] for j in F2_COLS) / len(F2_COLS) for m in range(len(g))]
    tw = [sum(rk[j][m] for j in TWANG_COLS) / len(TWANG_COLS) for m in range(len(g))]
    r_gt = _pearson(gl, tw)
    r_ft = _pearson(f2, tw)
    r_gf = _pearson(gl, f2)
    den = math.sqrt(max(1e-12, (1.0 - r_gf * r_gf) * (1.0 - r_ft * r_ft)))
    return {
        "r_conv": (r_gt - r_gf * r_ft) / den,
        "delta_rho": r_gt - r_ft,
        "rho_glot_twang": r_gt,
        "rho_f2_twang": r_ft,
    }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(
            "Usage: python3 carbon.py <restore|predict|destroy-global|destroy-local|smooth121|measure> ..."
        )
    cmd = sys.argv[1]
    if cmd == "restore":
        rec_path, base_path, out_path = sys.argv[2:5]
        rec = json.loads(Path(rec_path).read_bytes())
        Path(out_path).write_bytes(restore(rec, Path(base_path).read_bytes()))
    elif cmd == "predict":
        base_path, out_path = sys.argv[2:4]
        Path(out_path).write_bytes(predict(Path(base_path).read_bytes()))
    elif cmd == "destroy-global":
        in_path, out_path = sys.argv[2:4]
        Path(out_path).write_bytes(destroy_relation_global(Path(in_path).read_bytes()))
    elif cmd == "destroy-local":
        in_path, out_path = sys.argv[2:4]
        win = int(sys.argv[4]) if len(sys.argv) > 4 else 8
        Path(out_path).write_bytes(destroy_relation_local(Path(in_path).read_bytes(), window=win))
    elif cmd == "smooth121":
        in_path, out_path = sys.argv[2:4]
        Path(out_path).write_bytes(smooth_121_rank(Path(in_path).read_bytes()))
    elif cmd == "measure":
        in_path = sys.argv[2]
        print(json.dumps(measure_relation(Path(in_path).read_bytes()), indent=2, sort_keys=True))
    else:
        raise SystemExit("Unknown command: " + cmd)
