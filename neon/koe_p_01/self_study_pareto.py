"""self_study_pareto.py — Neon研究員 KOE-P 0.1 セルフ研究（Phase 2）

検証テーマ:
  実験 A（パレート制約付き paired 探索）:
    Phase 1 で観測した paired_best の上乗せ分（r60: +0.104, r20: +0.100）のうち、
    rank_spearman と mae_byte を base_only（69有声均一）以上に保ったまま生き残る
    「本物の利得」はどれだけか？ また、生き残った時点は 69 のどの特徴と結びつくか？

  実験 B（4帯域グループ別 時点分解）:
    低域響き(4..15)・中域響き(16..23)・高域響き(24..31)・息(40..51) の4帯域で
    独立に時点を最適化した場合、選ばれた時点集合の Jaccard 一致率と帯域別利得差は
    どれだけあるか？（全40列共通 ids 制約のボトルネック検証）

使い方:
  python3 self_study_pareto.py /path/to/KOE-P-01 /path/to/out_dir
"""

from __future__ import annotations

import json
import math
import random
import sys
import time
from pathlib import Path
from typing import Sequence

DATA_DIR = Path(sys.argv[1])
OUT_DIR = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parent
sys.path.insert(0, str(DATA_DIR))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import koe_p
import neon

BAND_NAMES = ("low_voiced", "mid_voiced", "high_voiced", "air")


def _avg_ranks(vals: Sequence[int]) -> list[float]:
    n = len(vals)
    order = sorted(range(n), key=lambda i: vals[i])
    ranks = [0.0] * n
    i = 0
    while i < n:
        j = i + 1
        while j < n and vals[order[j]] == vals[order[i]]:
            j += 1
        avg_r = 0.5 * (i + j - 1)
        for m in range(i, j):
            ranks[order[m]] = avg_r
        i = j
    return ranks


class FastParetoContext(neon.PairContext):
    """PairContext 拡張: 前計算済み target 順位を使って高速に rank_spearman / mae_byte と帯域別スコアを計算"""

    def __init__(self, base_bytes: bytes, target_bytes: bytes):
        super().__init__(base_bytes, target_bytes)
        g = self.voiced_idx
        self.v_len = len(g)
        self.rb_voiced_col = {j: [self.rb[i][j] for i in g] for j in koe_p.C}
        # target の平均順位と中心化ノルムを前計算
        self.rb_rank_centered: dict[int, tuple[list[float], float]] = {}
        for j in koe_p.C:
            rr = _avg_ranks(self.rb_voiced_col[j])
            m = sum(rr) / max(1, self.v_len)
            c = [x - m for x in rr]
            norm = math.sqrt(sum(x * x for x in c))
            self.rb_rank_centered[j] = (c, norm)

        # 帯域ごとの opp_pairs / all_pairs
        self.band_opp: list[list[tuple[int, int, int]]] = [[] for _ in range(4)]
        self.band_all: list[list[tuple[int, int, int]]] = [[] for _ in range(4)]
        col_to_band = {}
        for b_idx, grp in enumerate(neon.BAND_GROUPS):
            for j in grp:
                col_to_band[j] = b_idx
        for item in self.opp_pairs:
            self.band_opp[col_to_band[item[1]]].append(item)
        for item in self.all_pairs:
            self.band_all[col_to_band[item[1]]].append(item)

    def score_full_fast(self, ids: Sequence[int]) -> dict[str, float]:
        out = self.restore_rows_fast(ids)
        opp_hit = sum(1 for t, j, sdb in self.opp_pairs if neon._sign(out[t][j] - out[t - 1][j]) == sdb)
        all_hit = sum(1 for t, j, sdb in self.all_pairs if neon._sign(out[t][j] - out[t - 1][j]) == sdb)
        opp_dir = opp_hit / max(1, len(self.opp_pairs))
        all_dir = all_hit / max(1, len(self.all_pairs))

        out_band = self._band_means(out)
        rel_hit = 0
        for t, g1, g2, sgn in self.band_rel:
            d1 = out_band[g1][t] - out_band[g1][t - 1]
            d2 = out_band[g2][t] - out_band[g2][t - 1]
            if neon._sign(d1 - d2) == sgn:
                rel_hit += 1
        band_lead = rel_hit / max(1, len(self.band_rel))
        score = 0.55 * opp_dir + 0.25 * all_dir + 0.20 * band_lead

        g = self.voiced_idx
        v_len = max(1, self.v_len)
        sp_sum = 0.0
        mae_sum = 0.0
        for j in koe_p.C:
            va = [out[i][j] for i in g]
            vb = self.rb_voiced_col[j]
            mae_sum += sum(abs(x - y) for x, y in zip(va, vb)) / v_len
            ra = _avg_ranks(va)
            ma = sum(ra) / v_len
            num = 0.0
            da2 = 0.0
            rc, norm_b = self.rb_rank_centered[j]
            for x, yb in zip(ra, rc):
                dx = x - ma
                num += dx * yb
                da2 += dx * dx
            if da2 > 1e-12 and norm_b > 1e-12:
                sp_sum += num / (math.sqrt(da2) * norm_b)

        return {
            "score": score,
            "opp_dir": opp_dir,
            "all_dir": all_dir,
            "band_lead": band_lead,
            "rank_spearman": sp_sum / len(koe_p.C),
            "mae_byte": mae_sum / len(koe_p.C),
        }

    def score_band_only(self, ids: Sequence[int], band_idx: int) -> dict[str, float]:
        """指定した 1 帯域グループのみを復元・評価（高速）"""
        cols = neon.BAND_GROUPS[band_idx]
        k = 0
        m = len(ids)
        near = [0] * self.n
        for i in range(self.n):
            if k + 1 < m and i - ids[k] > ids[k + 1] - i:
                k += 1
            near[i] = k

        g = self.voiced_idx
        v_len = max(1, self.v_len)
        rb = self.rb
        ra = self.ra
        # 対象列だけ復元値を保持
        col_out: dict[int, list[int]] = {}
        sp_sum = 0.0
        for j in cols:
            vals = [rb[t][j] for t in ids]
            order = sorted(g, key=lambda i: (vals[near[i]], ra[i][j], i))
            arr = [ra[i][j] for i in range(self.n)]
            for i, b in zip(order, self.sorted_base_col[j]):
                arr[i] = b
            col_out[j] = arr

            va = [arr[i] for i in g]
            r_a = _avg_ranks(va)
            ma = sum(r_a) / v_len
            rc, norm_b = self.rb_rank_centered[j]
            num = 0.0
            da2 = 0.0
            for x, yb in zip(r_a, rc):
                dx = x - ma
                num += dx * yb
                da2 += dx * dx
            if da2 > 1e-12 and norm_b > 1e-12:
                sp_sum += num / (math.sqrt(da2) * norm_b)

        opp_p = self.band_opp[band_idx]
        all_p = self.band_all[band_idx]
        opp_hit = sum(1 for t, j, sdb in opp_p if neon._sign(col_out[j][t] - col_out[j][t - 1]) == sdb)
        all_hit = sum(1 for t, j, sdb in all_p if neon._sign(col_out[j][t] - col_out[j][t - 1]) == sdb)
        opp_dir = opp_hit / max(1, len(opp_p))
        all_dir = all_hit / max(1, len(all_p))
        spear = sp_sum / len(cols)
        return {
            "band_obj": 0.55 * opp_dir + 0.25 * all_dir + 0.20 * spear,
            "opp_dir": opp_dir,
            "all_dir": all_dir,
            "rank_spearman": spear,
        }


def search_pareto(
    ctx: FastParetoContext,
    init_ids: list[int],
    k: int,
    mode: str,
    sp_floor: float,
    mae_ceil: float,
    seed: int = 0,
    max_evals: int = 260,
) -> dict:
    """
    mode:
      - 'unconstrained': maximize score
      - 'pareto_hard'  : maximize score subject to rank_spearman >= sp_floor and mae_byte <= mae_ceil
      - 'multiobj'     : maximize 0.5 * score + 0.5 * rank_spearman
    """
    rng = random.Random(seed)
    n = ctx.n
    cur_ids = list(init_ids)
    cur_set = set(cur_ids)
    cur_ev = ctx.score_full_fast(cur_ids)

    def obj(ev: dict[str, float]) -> float:
        if mode == "unconstrained":
            return ev["score"]
        if mode == "pareto_hard":
            pen = 0.0
            if ev["rank_spearman"] < sp_floor:
                pen += 10.0 * (sp_floor - ev["rank_spearman"])
            if ev["mae_byte"] > mae_ceil:
                pen += 0.5 * (ev["mae_byte"] - mae_ceil)
            return ev["score"] - pen
        if mode == "multiobj":
            return 0.50 * ev["score"] + 0.50 * ev["rank_spearman"]
        raise ValueError(mode)

    cur_o = obj(cur_ev)
    best_ids = list(cur_ids)
    best_ev = dict(cur_ev)
    best_o = cur_o
    evals = 1

    voiced_avail = [t for t in range(1, n - 1) if t in ctx.voiced_set]
    all_avail = list(range(1, n - 1))

    while evals < max_evals:
        inner = [t for t in cur_ids if 0 < t < n - 1]
        if not inner:
            break
        t_out = rng.choice(inner)
        # 70% 近傍±4（有声優先）、30% 有声全体からランダム
        if rng.random() < 0.70:
            lo = max(1, t_out - 4)
            hi = min(n - 2, t_out + 4)
            cands = [t for t in range(lo, hi + 1) if t not in cur_set]
        else:
            cands = [t for t in voiced_avail if t not in cur_set]
            if not cands:
                cands = [t for t in all_avail if t not in cur_set]
        if not cands:
            cands = [t for t in all_avail if t not in cur_set]
            if not cands:
                break
        t_in = rng.choice(cands)
        cand_ids = sorted((cur_set - {t_out}) | {t_in})
        ev = ctx.score_full_fast(cand_ids)
        evals += 1
        o = obj(ev)
        if o > cur_o + 1e-9:
            cur_ids = cand_ids
            cur_set = set(cur_ids)
            cur_ev = ev
            cur_o = o
            if o > best_o:
                best_ids = list(cur_ids)
                best_ev = dict(ev)
                best_o = o

    return {"best_ids": best_ids, "metrics": best_ev, "evals": evals}


def search_single_band(ctx: FastParetoContext, init_ids: list[int], band_idx: int, seed: int = 0, max_evals: int = 200) -> dict:
    rng = random.Random(seed)
    n = ctx.n
    cur_ids = list(init_ids)
    cur_set = set(cur_ids)
    cur_ev = ctx.score_band_only(cur_ids, band_idx)
    voiced_avail = [t for t in range(1, n - 1) if t in ctx.voiced_set]
    evals = 1
    while evals < max_evals:
        inner = [t for t in cur_ids if 0 < t < n - 1]
        t_out = rng.choice(inner)
        if rng.random() < 0.70:
            cands = [t for t in range(max(1, t_out - 4), min(n - 2, t_out + 4) + 1) if t not in cur_set]
        else:
            cands = [t for t in voiced_avail if t not in cur_set]
        if not cands:
            cands = [t for t in range(1, n - 1) if t not in cur_set]
        t_in = rng.choice(cands)
        cand_ids = sorted((cur_set - {t_out}) | {t_in})
        ev = ctx.score_band_only(cand_ids, band_idx)
        evals += 1
        if ev["band_obj"] > cur_ev["band_obj"] + 1e-9:
            cur_ids = cand_ids
            cur_set = set(cur_ids)
            cur_ev = ev
    return {"ids": cur_ids, "metrics": cur_ev}


def mean(xs: Sequence[float]) -> float:
    return sum(xs) / len(xs) if xs else 0.0


def main() -> None:
    t0 = time.perf_counter()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    pairs = []
    for s in range(12):
        a = (DATA_DIR / f"{s}_69.koe").read_bytes()
        b = (DATA_DIR / f"{s}_72.koe").read_bytes()
        pairs.append((s, a, b, FastParetoContext(a, b), neon.extract_base_features(a)))

    result: dict = {"exp_a_pareto": {}, "exp_b_bands": {}}

    # === 実験 A: パレート制約付き paired 探索（全12文 × rate 60, 20 × 3 seed） ===
    for rate in (60, 20):
        rk = str(rate)
        modes = ("base_only", "unconstrained", "pareto_hard", "multiobj")
        agg = {m: {k: [] for k in ("score", "opp_dir", "all_dir", "band_lead", "rank_spearman", "mae_byte")} for m in modes}
        # base_only から pareto_hard へ「追加された点」vs「外された点」の 69 特徴量比較
        feat_names = ("flux", "turn", "f0_jump", "band_async", "voiced_edge")
        added_feats = {fn: [] for fn in feat_names}
        removed_feats = {fn: [] for fn in feat_names}
        # 代表文 (0, 1, 4, 7) の pareto_hard / multiobj ids を保存（音声監査用）
        rep_ids: dict[str, dict[str, list[int]]] = {}
        per_sent = {}

        for s, a, b, ctx, feats in pairs:
            k = len(koe_p.grid(ctx.n, rate))
            base_ids = neon.select(a, k, seed=0)
            ev_base = ctx.score_full_fast(base_ids)
            for mk in agg["base_only"]:
                agg["base_only"][mk].append(ev_base[mk])

            sp_floor = ev_base["rank_spearman"] - 0.002
            mae_ceil = ev_base["mae_byte"] + 0.15

            best_by_mode = {}
            for mode in ("unconstrained", "pareto_hard", "multiobj"):
                runs = [
                    search_pareto(ctx, base_ids, k, mode=mode, sp_floor=sp_floor, mae_ceil=mae_ceil, seed=sd, max_evals=220)
                    for sd in (0, 1, 2)
                ]
                best = max(runs, key=lambda r: r["metrics"]["score"] if mode != "multiobj" else (0.5 * r["metrics"]["score"] + 0.5 * r["metrics"]["rank_spearman"]))
                best_by_mode[mode] = best
                for mk in agg[mode]:
                    agg[mode][mk].append(best["metrics"][mk])

            # base_only vs pareto_hard の差分フレームの特徴量集計
            bset = set(base_ids)
            pset = set(best_by_mode["pareto_hard"]["best_ids"])
            for t in (pset - bset):
                for fn in feat_names:
                    added_feats[fn].append(feats[fn][t])
            for t in (bset - pset):
                for fn in feat_names:
                    removed_feats[fn].append(feats[fn][t])

            if s in (0, 1, 4, 7):
                rep_ids[str(s)] = {
                    "base_only": base_ids,
                    "unconstrained": best_by_mode["unconstrained"]["best_ids"],
                    "pareto_hard": best_by_mode["pareto_hard"]["best_ids"],
                    "multiobj": best_by_mode["multiobj"]["best_ids"],
                }
            per_sent[str(s)] = {
                "base_only": {mk: round(ev_base[mk], 4) for mk in ev_base},
                "unconstrained": {mk: round(best_by_mode["unconstrained"]["metrics"][mk], 4) for mk in ev_base},
                "pareto_hard": {mk: round(best_by_mode["pareto_hard"]["metrics"][mk], 4) for mk in ev_base},
                "multiobj": {mk: round(best_by_mode["multiobj"]["metrics"][mk], 4) for mk in ev_base},
                "pareto_diff_count": len(pset - bset),
            }

        agg_mean = {m: {mk: round(mean(vs), 4) for mk, vs in d.items()} for m, d in agg.items()}
        # 真の利得残存率 = (pareto_hard - base_only) / (unconstrained - base_only)
        gain_uncon = agg_mean["unconstrained"]["score"] - agg_mean["base_only"]["score"]
        gain_pareto = agg_mean["pareto_hard"]["score"] - agg_mean["base_only"]["score"]
        survival_pct = round(100.0 * gain_pareto / max(1e-9, gain_uncon), 1)

        feat_shift = {
            fn: {
                "added_mean": round(mean(added_feats[fn]), 4),
                "removed_mean": round(mean(removed_feats[fn]), 4),
                "delta": round(mean(added_feats[fn]) - mean(removed_feats[fn]), 4),
            }
            for fn in feat_names
        }

        result["exp_a_pareto"][rk] = {
            "aggregates": agg_mean,
            "gain_unconstrained_vs_base": round(gain_uncon, 4),
            "gain_pareto_hard_vs_base": round(gain_pareto, 4),
            "pareto_survival_pct": survival_pct,
            "feat_shift_added_vs_removed": feat_shift,
            "rep_ids": rep_ids,
            "sentences": per_sent,
        }
        print(f"\n=== EXP A (RATE {rate}) | pareto survival = {survival_pct}% ({gain_pareto:+.4f} / {gain_uncon:+.4f}) ===")
        for m in modes:
            x = agg_mean[m]
            print(f"  {m:14s}: score={x['score']:.4f}  opp={x['opp_dir']:.4f}  spear={x['rank_spearman']:.4f}  mae={x['mae_byte']:.2f}")
        print("  Feature shift (added - removed):", {k: v["delta"] for k, v in feat_shift.items()})

    # === 実験 B: 4帯域グループ別 時点分解（代表4文 s00, s01, s04, s07 × rate 60, 20） ===
    for rate in (60, 20):
        rk = str(rate)
        jacc_pairs = {f"{BAND_NAMES[i]}_vs_{BAND_NAMES[j]}": [] for i in range(4) for j in range(i + 1, 4)}
        band_gains = {bn: {"shared_obj": [], "indep_obj": [], "shared_opp": [], "indep_opp": []} for bn in BAND_NAMES}
        for s in (0, 1, 4, 7):
            _, a, _, ctx, _ = pairs[s]
            k = len(koe_p.grid(ctx.n, rate))
            base_ids = neon.select(a, k, seed=0)
            shared_ids = result["exp_a_pareto"][rk]["rep_ids"][str(s)]["pareto_hard"]

            indep_sets = []
            for b_idx, bn in enumerate(BAND_NAMES):
                ev_sh = ctx.score_band_only(shared_ids, b_idx)
                res_in = search_single_band(ctx, base_ids, b_idx, seed=0, max_evals=180)
                ev_in = res_in["metrics"]
                indep_sets.append(set(res_in["ids"]) - {0, ctx.n - 1})
                band_gains[bn]["shared_obj"].append(ev_sh["band_obj"])
                band_gains[bn]["indep_obj"].append(ev_in["band_obj"])
                band_gains[bn]["shared_opp"].append(ev_sh["opp_dir"])
                band_gains[bn]["indep_opp"].append(ev_in["opp_dir"])

            for i in range(4):
                for j in range(i + 1, 4):
                    u = len(indep_sets[i] | indep_sets[j])
                    inter = len(indep_sets[i] & indep_sets[j])
                    jacc_pairs[f"{BAND_NAMES[i]}_vs_{BAND_NAMES[j]}"].append(inter / max(1, u))

        result["exp_b_bands"][rk] = {
            "jaccard_mean": {k: round(mean(v), 3) for k, v in jacc_pairs.items()},
            "band_comparison": {
                bn: {
                    "shared_obj": round(mean(d["shared_obj"]), 4),
                    "indep_obj": round(mean(d["indep_obj"]), 4),
                    "delta_obj": round(mean(d["indep_obj"]) - mean(d["shared_obj"]), 4),
                    "shared_opp": round(mean(d["shared_opp"]), 4),
                    "indep_opp": round(mean(d["indep_opp"]), 4),
                }
                for bn, d in band_gains.items()
            },
        }
        print(f"\n=== EXP B (RATE {rate}) 4-Band Decomposition (s00, s01, s04, s07) ===")
        print("  Jaccard:", result["exp_b_bands"][rk]["jaccard_mean"])
        for bn, d in result["exp_b_bands"][rk]["band_comparison"].items():
            print(f"  {bn:12s}: shared_obj={d['shared_obj']:.4f} -> indep_obj={d['indep_obj']:.4f} ({d['delta_obj']:+.4f}) | opp {d['shared_opp']:.4f} -> {d['indep_opp']:.4f}")

    result["elapsed_sec"] = round(time.perf_counter() - t0, 2)
    out_path = OUT_DIR / "pareto_study.json"
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\nDone in {result['elapsed_sec']}s -> {out_path}")


if __name__ == "__main__":
    main()
