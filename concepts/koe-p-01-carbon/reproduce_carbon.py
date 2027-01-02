"""Reproducible verification suite for KOE-P 0.1 Carbon deliverables.

Runs standard test.py contract checks on carbon.restore and carbon.predict,
verifies Neon ids hot-swappability, verifies the two constructive indistinguishable
counterexample pairs, and prints summary tables across all 12 sentences.
"""

import json
import math
from pathlib import Path

from koe_p import C, audit, grid, pack, project, restore as restore_std, rows
from carbon import (
    SCALE,
    _mid_rank_quantiles_int,
    _pearson,
    destroy_relation_global,
    destroy_relation_local,
    measure_relation,
    predict,
    restore,
    smooth_121_rank,
)

HERE = Path(__file__).resolve().parent


def select_voiced_turning_ids(base_bytes, k):
    """Base-only turning-point selector used to test Neon ids swappability."""
    x = rows(base_bytes)
    n = len(x)
    if k >= n:
        return list(range(n))
    picked = {0, n - 1}
    curv = [0.0] * n
    for t in range(1, n - 1):
        v_prev = bool(x[t - 1][0] or x[t - 1][1])
        v_cur = bool(x[t][0] or x[t][1])
        v_next = bool(x[t + 1][0] or x[t + 1][1])
        if not v_cur:
            curv[t] = -1.0
            continue
        s = 400.0 if (not v_prev or not v_next) else 0.0
        for j in range(4, 32):
            s += abs(x[t + 1][j] - 2 * x[t][j] + x[t - 1][j])
        curv[t] = s
    while len(picked) < k:
        best_t, best_val = -1, -1e18
        for t in range(1, n - 1):
            if t in picked:
                continue
            min_dist = min(abs(p - t) for p in picked)
            val = ((100.0 + curv[t]) if curv[t] >= 0 else 5.0) * (min_dist ** 1.35)
            if val > best_val:
                best_val = val
                best_t = t
        picked.add(best_t)
    return sorted(picked)


def eval_pair(out_bytes, b69, b72):
    out = rows(out_bytes)
    r69 = rows(b69)
    r72 = rows(b72)
    common = [t for t in range(len(out)) if (out[t][0] or out[t][1]) and (r72[t][0] or r72[t][1])]

    def get_rk(rs, mask):
        res = {}
        for j in C:
            q = _mid_rank_quantiles_int([rs[t][j] for t in mask])
            arr = [0.0] * len(rs)
            for idx, t in enumerate(mask):
                arr[t] = q[idx] / SCALE
            res[j] = arr
        return res

    rk_out_c = get_rk(out, common)
    rk_72_c = get_rk(r72, common)

    rel_out = measure_relation(out_bytes)
    rel_72 = measure_relation(b72)

    rc = 0.0
    sq, cnt = 0.0, 0
    a_h, a_t, o_h, o_t = 0, 0, 0, 0
    for j in C:
        rc += _pearson([rk_out_c[j][t] for t in common], [rk_72_c[j][t] for t in common]) / len(C)
        mu_o = sum(out[t][j] for t in common) / len(common)
        mu_72 = sum(r72[t][j] for t in common) / len(common)
        for t in common:
            sq += (0.5 * ((out[t][j] - mu_o) - (r72[t][j] - mu_72))) ** 2
            cnt += 1
        for t in range(len(out) - 1):
            if (r69[t][0] or r69[t][1]) and (r69[t + 1][0] or r69[t + 1][1]) and (r72[t][0] or r72[t][1]) and (r72[t + 1][0] or r72[t + 1][1]):
                d72 = r72[t + 1][j] - r72[t][j]
                d69 = r69[t + 1][j] - r69[t][j]
                do = out[t + 1][j] - out[t][j]
                if d72 != 0:
                    a_t += 1
                    if (do > 0) == (d72 > 0) and do != 0:
                        a_h += 1
                if d69 * d72 < 0:
                    o_t += 1
                    if (do > 0) == (d72 > 0) and do != 0:
                        o_h += 1

    def hnr_series(rs):
        return [0.5 * (sum(rs[t][4:32]) / 28.0 - sum(rs[t][40:52]) / 12.0) for t in common]

    return {
        "r_conv": rel_out["r_conv"],
        "r_conv_abs_err": abs(rel_out["r_conv"] - rel_72["r_conv"]),
        "delta_rho": rel_out["delta_rho"],
        "rank_corr_72": rc,
        "db_rmse_demeaned": math.sqrt(sq / cnt),
        "all_dir_match": a_h / a_t,
        "opp_dir_match": o_h / o_t,
        "hnr_corr_72": _pearson(hnr_series(out), hnr_series(r72)),
    }


def main():
    # 1. Verify all 72 test.py contract cases (with source hash wiped!) + 12 predict cases
    cases = 0
    for i in range(12):
        a = (HERE / f"{i}_69.koe").read_bytes()
        b = (HERE / f"{i}_72.koe").read_bytes()
        assert a[:16] == b[:16]
        x = rows(a)
        for mode in ("rank", "sample"):
            for rate in (20, 60, 136):
                p = project(b, grid(len(x), rate), C, mode)
                audit(json.loads(pack(p)), b)
                p_blind = dict(p, source="0" * 64)
                out = rows(restore(p_blind, a))
                assert all(
                    r[:4] == t[:4] and r[32:40] == t[32:40] and (any(r[:2]) or r == t)
                    for r, t in zip(x, out)
                )
                if mode == "rank":
                    assert all(
                        sorted(r[j] for r in x) == sorted(t[j] for t in out) for j in C
                    )
                if rate == 136:
                    assert restore(project(a, p["ids"], C, mode), a) == a
                cases += 1

        pred_out = rows(predict(a))
        assert all(
            r[:4] == t[:4] and r[32:40] == t[32:40] and (any(r[:2]) or r == t)
            for r, t in zip(x, pred_out)
        )
        assert all(sorted(r[j] for r in x) == sorted(t[j] for t in pred_out) for j in C)
    print(f"[OK] {cases} paired contract cases + 12 base_only predict cases verified.")

    # 2. Verify constructive counterexample pairs (in-memory synthetic KOE1, zero committed .koep files)
    def _synth_koe1(frame_list):
        import struct
        n_frames = len(frame_list)
        header = struct.pack("<4sHIIH", b"KOE1", 1, 24000, n_frames * 240, 240)
        return header + b"".join(bytes(f) for f in frame_list)

    def _frame(f0_u16, voiced_harm, breath):
        row = bytearray(52)
        row[0] = f0_u16 & 0xFF
        row[1] = (f0_u16 >> 8) & 0xFF
        for j in range(4, 32):
            row[j] = voiced_harm
        for j in range(40, 52):
            row[j] = breath
        return row

    ce_dir = HERE / "counterexamples"
    p1_a_path = ce_dir / "pair1_A_unvoiced_hole.koe"
    p1_b_path = ce_dir / "pair1_B_voiced_valley.koe"
    if p1_a_path.exists() and p1_b_path.exists():
        k1_a = p1_a_path.read_bytes()
        k1_b = p1_b_path.read_bytes()
    else:
        k1_a = _synth_koe1([_frame(300, 120, 40), _frame(300, 120, 40), _frame(0, 10, 200), _frame(300, 120, 40), _frame(300, 120, 40)])
        k1_b = _synth_koe1([_frame(300, 120, 40), _frame(300, 120, 40), _frame(220, 10, 200), _frame(300, 120, 40), _frame(300, 120, 40)])
    pa = project(k1_a, [0, 2, 4], C, "rank")
    pb = project(k1_b, [0, 2, 4], C, "rank")
    audit(pa, k1_a)
    audit(pb, k1_b)
    assert pa["data"] == pb["data"] and pa["ids"] == pb["ids"] and pa["cols"] == pb["cols"]

    p2_c_path = ce_dir / "pair2_C_twang_leads_f2.koe"
    p2_d_path = ce_dir / "pair2_D_f2_leads_twang.koe"
    if p2_c_path.exists() and p2_d_path.exists():
        k2_c = p2_c_path.read_bytes()
        k2_d = p2_d_path.read_bytes()
    else:
        c_rows = [_frame(300, 100, 30) for _ in range(5)]
        d_rows = [_frame(300, 100, 30) for _ in range(5)]
        c_rows[1][20] = 220; c_rows[3][10] = 220
        d_rows[1][10] = 220; d_rows[3][20] = 220
        k2_c = _synth_koe1(c_rows)
        k2_d = _synth_koe1(d_rows)
    pc = project(k2_c, [0, 4], C, "rank")
    pd = project(k2_d, [0, 4], C, "rank")
    audit(pc, k2_c)
    audit(pd, k2_d)
    assert pc["data"] == pd["data"] and pc["ids"] == pd["ids"] and pc["cols"] == pd["cols"]
    print("[OK] Both indistinguishable KOE-P counterexample pairs verified in-memory via koe_p.audit.")

    # 3. Print 12-sentence mean comparison across methods
    for rate in (20, 60):
        print(f"\n--- 12-Sentence Mean Summary (rate={rate}) ---")
        agg = {}
        for i in range(12):
            b69 = (HERE / f"{i}_69.koe").read_bytes()
            b72 = (HERE / f"{i}_72.koe").read_bytes()
            n = len(rows(b69))
            ids = grid(n, rate)
            p = project(b72, ids, C, "rank")
            p_turn = project(b72, select_voiced_turning_ids(b69, len(ids)), C, "rank")
            runs = [
                ("base_69", b69),
                ("ctrl_smooth121_base", smooth_121_rank(b69)),
                ("carbon_predict", predict(b69)),
                ("std_rank", restore_std(p, b69)),
                ("ctrl_smooth121_std", smooth_121_rank(restore_std(p, b69))),
                ("ctrl_rev_global", destroy_relation_global(restore_std(p, b69))),
                ("ctrl_rev_local8", destroy_relation_local(restore(p, b69), window=8)),
                ("carbon_restore", restore(p, b69)),
                ("carbon_restore_neon_turn", restore(p_turn, b69)),
            ]
            for name, out_b in runs:
                m = eval_pair(out_b, b69, b72)
                acc = agg.setdefault(name, {k: 0.0 for k in m})
                for k, v in m.items():
                    acc[k] += v / 12.0
        for name, m in agg.items():
            print(
                f"{name:24s} | R_conv={m['r_conv']:+.3f} (err {m['r_conv_abs_err']:.3f}) "
                f"| RkCorr={m['rank_corr_72']:.4f} | dBRMSE={m['db_rmse_demeaned']:.2f} "
                f"| AllDir={100*m['all_dir_match']:.1f}% | OppDir={100*m['opp_dir_match']:.1f}% | HNR_r={m['hnr_corr_72']:.3f}"
            )


if __name__ == "__main__":
    main()
