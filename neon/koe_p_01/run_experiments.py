"""run_experiments.py — Neon研究員 KOE-P 0.1 全実験ランナー（依頼1〜3 + CSV/JSON/KOEP出力）"""

from __future__ import annotations

import csv
import json
import math
import random
import sys
import time
from pathlib import Path

DATA_DIR = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(".")
OUT_DIR = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parent

sys.path.insert(0, str(DATA_DIR))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import koe_p
import neon

SEEDS = [0, 1, 2, 3, 4, 5]
RATES = [60, 20]
MAX_EVALS = 350


def mean(xs: list[float]) -> float:
    return sum(xs) / len(xs) if xs else 0.0


def main() -> None:
    t_all = time.perf_counter()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    koep_dir = OUT_DIR / "koep_records"
    koep_dir.mkdir(exist_ok=True)

    # 0) ビット一致監査（PairContext.restore_rows_fast === koe_p.restore）
    a0 = (DATA_DIR / "0_69.koe").read_bytes()
    b0 = (DATA_DIR / "0_72.koe").read_bytes()
    ids0 = koe_p.grid(len(koe_p.rows(a0)), 60)
    p0 = koe_p.project(b0, ids0, koe_p.C, "rank")
    ref0 = koe_p.restore(p0, a0)
    fast0 = a0[:16] + b"".join(neon.PairContext(a0, b0).restore_rows_fast(ids0))
    assert ref0 == fast0, "restore_rows_fast mismatch!"

    csv_rows: list[dict] = []
    def add_csv(sentence: int, method: str, rate: int, seed: int | str, inputs: str, metrics: dict[str, float]) -> None:
        for m, v in metrics.items():
            csv_rows.append({
                "sentence": sentence,
                "method": method,
                "rate": rate,
                "seed": seed,
                "inputs": inputs,
                "metric": m,
                "value": round(float(v), 6),
            })

    # 12文の読み込みとコンテキスト準備
    pairs = []
    for s in range(12):
        a = (DATA_DIR / f"{s}_69.koe").read_bytes()
        b = (DATA_DIR / f"{s}_72.koe").read_bytes()
        ctx = neon.PairContext(a, b)
        feats = neon.extract_base_features(a)
        pairs.append((s, a, b, ctx, feats))

    summary: dict = {
        "seeds": SEEDS,
        "rates": RATES,
        "max_evals_per_seed": MAX_EVALS,
        "by_rate": {},
    }

    # 各レート (60, 20) で実験 1・2・3 を実行
    for rate in RATES:
        rate_key = str(rate)
        rate_res = {
            "sentences": {},
            "ablation": {},
            "loo": {},
            "aggregates": {},
        }

        # --- 実験 1 & 2: 等間隔 / ランダム / paired_opt (複数seed) / base_only ---
        paired_freqs: dict[int, list[float]] = {}
        method_scores: dict[str, dict[str, list[float]]] = {
            m: {"score": [], "opp_dir": [], "all_dir": [], "band_lead": [], "rank_spearman": [], "mae_byte": []}
            for m in ["grid", "random_mean", "paired_best", "paired_mean", "base_only_default", "base_only_loo"]
        }

        for s, a, b, ctx, feats in pairs:
            n = ctx.n
            grid_ids = koe_p.grid(n, rate)
            k = len(grid_ids)

            # 1a) 等間隔 grid
            ev_grid = ctx.score_ids(grid_ids, with_extra=True)
            info_grid = neon.index_info_bits(n, k, grid_ids)
            add_csv(s, "grid", rate, 0, "base_only", {**ev_grid, **info_grid})
            for mk in method_scores["grid"]:
                method_scores["grid"][mk].append(ev_grid[mk])

            # 1b) 端固定ランダム (全 SEEDS)
            rand_evals = []
            for sd in SEEDS:
                r_ids = neon.select_random(n, k, seed=sd)
                ev_r = ctx.score_ids(r_ids, with_extra=True)
                info_r = neon.index_info_bits(n, k, r_ids)
                add_csv(s, "random", rate, sd, "base_only", {**ev_r, **info_r})
                rand_evals.append(ev_r)
            for mk in method_scores["random_mean"]:
                method_scores["random_mean"][mk].append(mean([e[mk] for e in rand_evals]))

            # 1c) base_only (既定重み, 69のみ)
            b_ids = neon.select(a, k, seed=0)
            ev_b = ctx.score_ids(b_ids, with_extra=True)
            info_b = neon.index_info_bits(n, k, b_ids)
            add_csv(s, "neon_base_only", rate, 0, "base_only", {**ev_b, **info_b})
            for mk in method_scores["base_only_default"]:
                method_scores["base_only_default"][mk].append(ev_b[mk])
            # 記録 & audit
            p_base = koe_p.project(b, b_ids, koe_p.C, "rank")
            koe_p.audit(p_base, b)
            (koep_dir / f"s{s:02d}_r{rate}_base_only.koep").write_bytes(koe_p.pack(p_base))

            # 2) paired 特殊解探索 (全 SEEDS, 1点交換, 準最適解群も保持)
            seed_runs = []
            freq = [0] * n
            total_near = 0
            total_evals = 0
            total_time = 0.0
            for sd in SEEDS:
                res = neon.search_paired_detail(a, b, k, seed=sd, max_evals=MAX_EVALS, tol=0.008, ctx=ctx)
                seed_runs.append(res)
                total_evals += res["evals"]
                total_time += res["elapsed_sec"]
                info_p = neon.index_info_bits(n, k, res["best_ids"])
                add_csv(s, "neon_paired", rate, sd, "paired", {**res["best_metrics"], **info_p, "evals": res["evals"], "elapsed_sec": res["elapsed_sec"]})
                # 各 seed の最良解＋準最適解で選択頻度を集計
                for sol in res["near_solutions"][:5]:
                    total_near += 1
                    for t in sol["ids"]:
                        freq[t] += 1

            freq_norm = [c / max(1, total_near) for c in freq]
            paired_freqs[s] = freq_norm

            best_run = max(seed_runs, key=lambda r: r["best_metrics"]["score"])
            for mk in method_scores["paired_best"]:
                method_scores["paired_best"][mk].append(best_run["best_metrics"][mk])
                method_scores["paired_mean"][mk].append(mean([r["best_metrics"][mk] for r in seed_runs]))

            # 最良 paired 解の .koep を保存＆audit
            p_best = koe_p.project(b, best_run["best_ids"], koe_p.C, "rank")
            koe_p.audit(p_best, b)
            (koep_dir / f"s{s:02d}_r{rate}_paired_best.koep").write_bytes(koe_p.pack(p_best))

            # 高頻度内部時点の分析（有声切替・有声フレームとの重なり）
            inner_ranked = sorted(range(1, n - 1), key=lambda t: freq_norm[t], reverse=True)
            top_m = max(3, (k - 2) // 3)
            common_pts = inner_ranked[:top_m]
            common_voiced_ratio = mean([feats["voiced"][t] for t in common_pts])
            common_edge_ratio = mean([feats["voiced_edge"][t] for t in common_pts])
            common_flux_mean = mean([feats["flux"][t] for t in common_pts])

            # --- 実験 3a: 共通時点を外して再最適化 vs 同数のランダム時点を外して再最適化 ---
            ban_common = set(common_pts)
            res_ban_common = neon.search_paired_detail(a, b, k, seed=0, max_evals=MAX_EVALS, banned=ban_common, ctx=ctx)
            add_csv(s, "paired_ban_common", rate, 0, "paired", res_ban_common["best_metrics"])

            rand_ban_scores = []
            for rsd in [101, 102, 103]:
                rng_b = random.Random(rsd + s * 31)
                pool = [t for t in range(1, n - 1)]
                ban_rand = set(rng_b.sample(pool, min(top_m, len(pool) - (k - 2))))
                res_ban_rand = neon.search_paired_detail(a, b, k, seed=0, max_evals=MAX_EVALS, banned=ban_rand, ctx=ctx)
                rand_ban_scores.append(res_ban_rand["best_metrics"]["score"])
                add_csv(s, "paired_ban_random", rate, rsd, "paired", res_ban_rand["best_metrics"])

            drop_common = best_run["best_metrics"]["score"] - res_ban_common["best_metrics"]["score"]
            drop_random = best_run["best_metrics"]["score"] - mean(rand_ban_scores)

            rate_res["sentences"][str(s)] = {
                "n": n,
                "k": k,
                "comb_bits": info_grid["comb_bits"],
                "grid": ev_grid,
                "random_mean": {mk: round(mean([e[mk] for e in rand_evals]), 4) for mk in ev_grid},
                "base_only": ev_b,
                "paired_best": best_run["best_metrics"],
                "paired_best_seed": best_run["seed"],
                "paired_best_ids": best_run["best_ids"],
                "paired_mean_score": round(mean([r["best_metrics"]["score"] for r in seed_runs]), 4),
                "total_evals": total_evals,
                "total_elapsed_sec": round(total_time, 3),
                "top_common_pts": common_pts,
                "common_voiced_ratio": round(common_voiced_ratio, 3),
                "common_edge_ratio": round(common_edge_ratio, 3),
                "common_flux_mean": round(common_flux_mean, 3),
                "ban_common_score": round(res_ban_common["best_metrics"]["score"], 4),
                "ban_random_mean_score": round(mean(rand_ban_scores), 4),
                "drop_common": round(drop_common, 4),
                "drop_random": round(drop_random, 4),
            }

        # --- 実験 3b: Leave-One-Out (11文の paired 選択頻度から 69 特徴重みを学習し、残る 1 文は 69 のみで select) ---
        feat_names = ["voiced", "voiced_edge", "flux", "turn", "f0_jump", "band_async"]
        for holdout_s, a, b, ctx, _ in pairs:
            k = len(koe_p.grid(ctx.n, rate))
            # 他の 11 文で、高頻度時点と低頻度時点の特徴量平均差から重みを推定
            learned = {"floor": 0.15}
            for fn in feat_names:
                hi_vals, lo_vals = [], []
                for s2, _, _, ctx2, f2 in pairs:
                    if s2 == holdout_s:
                        continue
                    fr = paired_freqs[s2]
                    med = sorted(fr)[len(fr) // 2]
                    for t in range(1, ctx2.n - 1):
                        if fr[t] > med:
                            hi_vals.append(f2[fn][t])
                        else:
                            lo_vals.append(f2[fn][t])
                diff = mean(hi_vals) - mean(lo_vals)
                learned[fn] = round(max(0.0, 0.5 + 4.0 * diff), 3)

            loo_ids = neon.select(a, k, seed=0, weights=learned)
            ev_loo = ctx.score_ids(loo_ids, with_extra=True)
            info_loo = neon.index_info_bits(ctx.n, k, loo_ids)
            add_csv(holdout_s, "neon_base_only_loo", rate, 0, "base_only", {**ev_loo, **info_loo})
            for mk in method_scores["base_only_loo"]:
                method_scores["base_only_loo"][mk].append(ev_loo[mk])
            rate_res["loo"][str(holdout_s)] = {
                "learned_weights": learned,
                "metrics": {mk: round(v, 4) for mk, v in ev_loo.items()},
                "delta_vs_grid_score": round(ev_loo["score"] - rate_res["sentences"][str(holdout_s)]["grid"]["score"], 4),
                "delta_vs_grid_opp_dir": round(ev_loo["opp_dir"] - rate_res["sentences"][str(holdout_s)]["grid"]["opp_dir"], 4),
            }

        # 全体集計
        rate_res["aggregates"] = {
            m: {mk: round(mean(vals), 4) for mk, vals in d.items()}
            for m, d in method_scores.items()
        }
        rate_res["ablation"] = {
            "mean_drop_common": round(mean([rate_res["sentences"][str(s)]["drop_common"] for s in range(12)]), 4),
            "mean_drop_random": round(mean([rate_res["sentences"][str(s)]["drop_random"] for s in range(12)]), 4),
            "mean_common_voiced_ratio": round(mean([rate_res["sentences"][str(s)]["common_voiced_ratio"] for s in range(12)]), 3),
            "mean_common_edge_ratio": round(mean([rate_res["sentences"][str(s)]["common_edge_ratio"] for s in range(12)]), 3),
        }
        # 苦手な文（base_only_loo が grid に負けた、またはスコアが最低の文）
        hard_loo = sorted(range(12), key=lambda s: rate_res["loo"][str(s)]["delta_vs_grid_score"])[:3]
        hard_paired = sorted(range(12), key=lambda s: rate_res["sentences"][str(s)]["paired_best"]["score"])[:3]
        rate_res["hard_sentences"] = {"loo_vs_grid_worst3": hard_loo, "paired_lowest3": hard_paired}

        summary["by_rate"][rate_key] = rate_res

    summary["total_wall_sec"] = round(time.perf_counter() - t_all, 2)

    # 共通 CSV 保存（先頭列: sentence,method,rate,seed,inputs,metric,value）
    csv_path = OUT_DIR / "results.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["sentence", "method", "rate", "seed", "inputs", "metric", "value"])
        w.writeheader()
        w.writerows(csv_rows)

    json_path = OUT_DIR / "summary.json"
    json_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 簡潔な結果サマリーを標準出力へ
    print(f"Done in {summary['total_wall_sec']}s -> {csv_path} ({len(csv_rows)} rows)")
    for rate in RATES:
        rk = str(rate)
        print(f"\n=== RATE {rate} (12 sentences mean) ===")
        for m, vals in summary["by_rate"][rk]["aggregates"].items():
            print(f"  {m:18s}: score={vals['score']:.4f}  opp={vals['opp_dir']:.4f}  all={vals['all_dir']:.4f}  lead={vals['band_lead']:.4f}  spear={vals['rank_spearman']:.4f}  mae={vals['mae_byte']:.2f}")
        print("  Ablation:", summary["by_rate"][rk]["ablation"])
        print("  Hard sentences:", summary["by_rate"][rk]["hard_sentences"])


if __name__ == "__main__":
    main()
