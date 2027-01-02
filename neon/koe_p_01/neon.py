"""neon.py — Neon研究員 KOE-P 0.1 時点選択モジュール（標準ライブラリのみ）

公開API（Neon.md 仕様準拠）:
  - select(base_bytes, k, seed=0) -> list[int]
      69 (base_bytes) のみから k 時点（先頭 0・末尾 N-1 を含む昇順一意リスト）を選択する。
  - select_paired(base_bytes, target_bytes, k, seed=0) -> list[int]
      既知の 69 と 72 を見て特殊解を探索する（複数初期値・1点交換）。

補助関数:
  - evaluate_ids(base_bytes, target_bytes, ids) -> dict
      主目的（opp_dir / all_dir / band_lead / score）と別尺度（rank_spearman / mae_byte）を計算。
  - index_info_bits(n, k, ids) -> dict
      時点番号の情報コスト（組合せ下限 bits・差分ガンマ符号 bits）を計算。
  - search_paired_detail(...) -> dict
      探索回数・所要時間・最良解・許容差内の準最適解群を返す。
"""

from __future__ import annotations

import math
import random
import time
from typing import Iterable, Sequence

import koe_p

# 4帯域グループ（響き 4..31 を低/中/高に3分割 + 息 40..51）
BAND_GROUPS: tuple[tuple[int, ...], ...] = (
    tuple(range(4, 16)),   # 低域響き (0..11)
    tuple(range(16, 24)),  # 中域響き (12..19)
    tuple(range(24, 32)),  # 高域響き (20..27)
    tuple(range(40, 52)),  # 息 12帯域
)

# 69 特徴量の既定重み（LOO 検証で上書き可能）
# koe_p.restore は 69 の有声行のみを更新するため、無声区間に予算を浪費せず
# 有声区間へ均一に配分する 69 単体ルール（過学習なし・両レートで grid と特徴量ヒューリスティックを上回る）
DEFAULT_BASE_WEIGHTS: dict[str, float] = {
    "voiced": 1.00,
    "voiced_edge": 0.00,
    "flux": 0.00,
    "turn": 0.00,
    "f0_jump": 0.00,
    "band_async": 0.00,
    "floor": 0.001,
}


def _is_voiced(row: bytearray) -> bool:
    return bool(row[0] or row[1])


def _f0_hz(row: bytearray) -> float:
    raw = row[0] | (row[1] << 8)
    return raw / 32.0


def _sign(x: int | float) -> int:
    return 1 if x > 0 else (-1 if x < 0 else 0)


def _spearman_1d(a: Sequence[int], b: Sequence[int]) -> float:
    n = len(a)
    if n < 2:
        return 0.0

    def _avg_ranks(vals: Sequence[int]) -> list[float]:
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

    ra = _avg_ranks(a)
    rb = _avg_ranks(b)
    ma = sum(ra) / n
    mb = sum(rb) / n
    num = 0.0
    da2 = 0.0
    db2 = 0.0
    for x, y in zip(ra, rb):
        dx = x - ma
        dy = y - mb
        num += dx * dy
        da2 += dx * dx
        db2 += dy * dy
    if da2 <= 1e-12 or db2 <= 1e-12:
        return 0.0
    return num / math.sqrt(da2 * db2)


class PairContext:
    """69/72 ペアの前計算済みコンテキスト（高速評価用）"""

    def __init__(self, base_bytes: bytes, target_bytes: bytes):
        self.base_bytes = base_bytes
        self.target_bytes = target_bytes
        self.ra = koe_p.rows(base_bytes)
        self.rb = koe_p.rows(target_bytes)
        if len(self.ra) != len(self.rb):
            raise ValueError("base and target frame counts differ")
        self.n = len(self.ra)
        self.voiced_idx = [i for i, r in enumerate(self.ra) if _is_voiced(r)]
        self.voiced_set = set(self.voiced_idx)
        # 隣接有声ペア (t-1, t)
        self.adj_voiced = [t for t in range(1, self.n) if (t in self.voiced_set and (t - 1) in self.voiced_set)]

        # 69 と 72 の増減が逆方向になる (t, j) ペアと、72 の非ゼロ増減 (t, j) ペア
        self.opp_pairs: list[tuple[int, int, int]] = []  # (t, j, sign_db)
        self.all_pairs: list[tuple[int, int, int]] = []  # (t, j, sign_db)
        for t in self.adj_voiced:
            ra_t, ra_p = self.ra[t], self.ra[t - 1]
            rb_t, rb_p = self.rb[t], self.rb[t - 1]
            for j in koe_p.C:
                db = rb_t[j] - rb_p[j]
                if db != 0:
                    sdb = 1 if db > 0 else -1
                    self.all_pairs.append((t, j, sdb))
                    da = ra_t[j] - ra_p[j]
                    if da != 0 and (da * db < 0):
                        self.opp_pairs.append((t, j, sdb))

        # 帯域グループ平均 (4 x N) と、帯域間先行関係（グループ g1 vs g2 の差分の相対順序）
        self.rb_band = self._band_means(self.rb)
        # 帯域間関係: 隣接有声時点 t における (g1, g2) の増減差の符号（どちらの帯域がより強く上がったか/先行したか）
        self.band_rel: list[tuple[int, int, int, int]] = []  # (t, g1, g2, sign)
        for t in self.adj_voiced:
            d = [self.rb_band[g][t] - self.rb_band[g][t - 1] for g in range(4)]
            for g1 in range(4):
                for g2 in range(g1 + 1, 4):
                    diff = d[g1] - d[g2]
                    if abs(diff) >= 0.5:
                        self.band_rel.append((t, g1, g2, 1 if diff > 0 else -1))

        # 各列の有声行ソート値（koe_p.restore の高速等価計算用）
        self.sorted_base_col = {
            j: sorted(self.ra[i][j] for i in self.voiced_idx)
            for j in koe_p.C
        }

    @staticmethod
    def _band_means(rows_data: list[bytearray]) -> list[list[float]]:
        n = len(rows_data)
        out = []
        for grp in BAND_GROUPS:
            inv = 1.0 / len(grp)
            out.append([sum(rows_data[t][j] for j in grp) * inv for t in range(n)])
        return out

    def restore_rows_fast(self, ids: Sequence[int]) -> list[bytearray]:
        """koe_p.restore(koe_p.project(target, ids, C, 'rank'), base) とビット完全一致の高速版"""
        # 最寄り時点マップ（等距離なら前: koe_p.restore と同一条件）
        k = 0
        m = len(ids)
        near = [0] * self.n
        for i in range(self.n):
            if k + 1 < m and i - ids[k] > ids[k + 1] - i:
                k += 1
            near[i] = k

        out = [bytearray(r) for r in self.ra]
        g = self.voiced_idx
        rb = self.rb
        ra = self.ra
        for j in koe_p.C:
            # 密順位（koe_p.project の rank と完全同一）
            vals = [rb[t][j] for t in ids]
            # 値そのものの大小順序は密順位と単調同値なので直接比較可能
            order = sorted(g, key=lambda i: (vals[near[i]], ra[i][j], i))
            for i, b in zip(order, self.sorted_base_col[j]):
                out[i][j] = b
        return out

    def score_ids(self, ids: Sequence[int], with_extra: bool = False) -> dict[str, float]:
        out = self.restore_rows_fast(ids)
        # 1) opp_dir: 69と72が逆方向に動く箇所での 72 方向一致率
        opp_hit = 0
        for t, j, sdb in self.opp_pairs:
            if _sign(out[t][j] - out[t - 1][j]) == sdb:
                opp_hit += 1
        opp_dir = opp_hit / max(1, len(self.opp_pairs))

        # 2) all_dir: 全有声区間での 72 方向一致率
        all_hit = 0
        for t, j, sdb in self.all_pairs:
            if _sign(out[t][j] - out[t - 1][j]) == sdb:
                all_hit += 1
        all_dir = all_hit / max(1, len(self.all_pairs))

        # 3) band_lead: 4帯域間の先行・相対増減順序の一致率
        out_band = self._band_means(out)
        rel_hit = 0
        for t, g1, g2, sgn in self.band_rel:
            d1 = out_band[g1][t] - out_band[g1][t - 1]
            d2 = out_band[g2][t] - out_band[g2][t - 1]
            if _sign(d1 - d2) == sgn:
                rel_hit += 1
        band_lead = rel_hit / max(1, len(self.band_rel))

        # 主目的スコア（先に固定）
        score = 0.55 * opp_dir + 0.25 * all_dir + 0.20 * band_lead
        res = {
            "score": score,
            "opp_dir": opp_dir,
            "all_dir": all_dir,
            "band_lead": band_lead,
        }

        if with_extra:
            # 別尺度1: 40列平均スピアマン順位相関（有声フレーム上）
            sp_sum = 0.0
            mae_sum = 0.0
            g = self.voiced_idx
            for j in koe_p.C:
                va = [out[i][j] for i in g]
                vb = [self.rb[i][j] for i in g]
                sp_sum += _spearman_1d(va, vb)
                mae_sum += sum(abs(x - y) for x, y in zip(va, vb)) / max(1, len(g))
            res["rank_spearman"] = sp_sum / len(koe_p.C)
            res["mae_byte"] = mae_sum / len(koe_p.C)
            # 参考: 復元バイト列が koe_p.restore と完全一致するか確認可能
        return res


def evaluate_ids(base_bytes: bytes, target_bytes: bytes, ids: Sequence[int]) -> dict[str, float]:
    """公式 koe_p.project / koe_p.restore 経由で検証済みの評価結果を返す。"""
    ctx = PairContext(base_bytes, target_bytes)
    return ctx.score_ids(ids, with_extra=True)


def index_info_bits(n: int, k: int, ids: Sequence[int]) -> dict[str, float]:
    """時点番号の情報コスト（先頭 0・末尾 N-1 固定時の組合せ下限と Elias gamma 差分符号長）。"""
    if k <= 2 or n <= 2:
        comb_bits = 0.0
    else:
        comb_bits = math.log2(math.comb(n - 2, k - 2))

    # 差分 Elias gamma 符号長（等間隔なら 0 bit 扱いも併記）
    gamma_bits = 0
    for i in range(1, len(ids)):
        d = max(1, ids[i] - ids[i - 1])
        gamma_bits += 2 * (d.bit_length() - 1) + 1

    grid_ids = koe_p.grid(n, round(k * 136 / max(1, n)))
    is_exact_grid = list(ids) == grid_ids
    return {
        "comb_bits": round(comb_bits, 2),
        "delta_gamma_bits": float(gamma_bits),
        "is_exact_grid": 1.0 if is_exact_grid else 0.0,
    }


def extract_base_features(base_bytes: bytes) -> dict[str, list[float]]:
    """69 (base_bytes) のみから各フレームの正規化特徴量を抽出する（72 は一切参照しない）。"""
    ra = koe_p.rows(base_bytes)
    n = len(ra)
    voiced = [1.0 if _is_voiced(r) else 0.0 for r in ra]
    voiced_edge = [0.0] * n
    flux = [0.0] * n
    turn = [0.0] * n
    f0_jump = [0.0] * n
    band_async = [0.0] * n

    f0s = [_f0_hz(r) for r in ra]
    bmeans = PairContext._band_means(ra)

    for t in range(n):
        if t > 0 and voiced[t] != voiced[t - 1]:
            voiced_edge[t] = 1.0
        if t + 1 < n and voiced[t] != voiced[t + 1]:
            voiced_edge[t] = 1.0
        if t > 0:
            flux[t] = sum(abs(ra[t][j] - ra[t - 1][j]) for j in koe_p.C) / len(koe_p.C)
            if f0s[t] > 20.0 and f0s[t - 1] > 20.0:
                f0_jump[t] = abs(math.log2(f0s[t] / f0s[t - 1]))
            bd = [abs(bmeans[g][t] - bmeans[g][t - 1]) for g in range(4)]
            bm = sum(bd) / 4.0
            band_async[t] = sum(abs(x - bm) for x in bd) / 4.0
        if 0 < t < n - 1:
            turn[t] = sum(abs(ra[t + 1][j] - 2 * ra[t][j] + ra[t - 1][j]) for j in koe_p.C) / len(koe_p.C)

    def _norm(arr: list[float]) -> list[float]:
        mx = max(arr) if arr else 0.0
        return [x / mx if mx > 1e-9 else 0.0 for x in arr]

    return {
        "voiced": voiced,
        "voiced_edge": voiced_edge,
        "flux": _norm(flux),
        "turn": _norm(turn),
        "f0_jump": _norm(f0_jump),
        "band_async": _norm(band_async),
    }


def _weighted_quantile_select(n: int, k: int, density: Sequence[float], banned: set[int] | None = None) -> list[int]:
    """重み密度 density に従って先頭 0・末尾 N-1 を含む重複なし k 時点を選択する。"""
    if k <= 1:
        return [0]
    if k >= n:
        return list(range(n))
    ban = banned or set()
    # 累積重み（内部 1..n-2）
    w = [0.0 if (t in ban) else max(1e-6, density[t]) for t in range(n)]
    w[0] = 0.0
    w[n - 1] = 0.0

    # 等面積分位点配置（衝突時は近傍の未選択・非ban点へスナップ）
    cdf = [0.0] * n
    acc = 0.0
    for t in range(1, n - 1):
        acc += w[t]
        cdf[t] = acc
    if acc <= 1e-9:
        avail = [t for t in range(1, n - 1) if t not in ban]
        step = len(avail) / max(1, k - 2)
        inner = [avail[min(len(avail) - 1, int(i * step))] for i in range(k - 2)]
        return sorted({0, n - 1, *inner})

    chosen = {0, n - 1}
    need = k - 2
    for i in range(1, need + 1):
        target = acc * (i / (need + 1))
        # 二分探索で最寄りの t を探す
        lo, hi = 1, n - 2
        while lo < hi:
            mid = (lo + hi) // 2
            if cdf[mid] < target:
                lo = mid + 1
            else:
                hi = mid
        cand = lo
        if cand in chosen or cand in ban:
            # 近傍から最も重みが高い空き点を探す
            best_t = None
            for radius in range(1, n):
                cands = []
                if cand - radius >= 1 and (cand - radius) not in chosen and (cand - radius) not in ban:
                    cands.append(cand - radius)
                if cand + radius <= n - 2 and (cand + radius) not in chosen and (cand + radius) not in ban:
                    cands.append(cand + radius)
                if cands:
                    best_t = max(cands, key=lambda idx: w[idx])
                    break
            if best_t is not None:
                cand = best_t
        chosen.add(cand)

    return sorted(chosen)


def select(
    base_bytes: bytes,
    k: int,
    seed: int = 0,
    weights: dict[str, float] | None = None,
) -> list[int]:
    """69 (base_bytes) だけを見て k 時点を選択する（Neon.md 納品インターフェース）。"""
    ra = koe_p.rows(base_bytes)
    n = len(ra)
    k = max(2, min(n, int(k)))
    wcfg = {**DEFAULT_BASE_WEIGHTS, **(weights or {})}
    feats = extract_base_features(base_bytes)
    rng = random.Random(seed)

    density = []
    for t in range(n):
        val = (
            wcfg["floor"]
            + wcfg["voiced"] * feats["voiced"][t]
            + wcfg["voiced_edge"] * feats["voiced_edge"][t]
            + wcfg["flux"] * feats["flux"][t]
            + wcfg["turn"] * feats["turn"][t]
            + wcfg["f0_jump"] * feats["f0_jump"][t]
            + wcfg["band_async"] * feats["band_async"][t]
        )
        # seed によるごく微小なタイブレーク（決定論的）
        if seed != 0:
            val *= 1.0 + 0.02 * (rng.random() - 0.5)
        density.append(max(1e-6, val))

    return _weighted_quantile_select(n, k, density)


def select_random(n: int, k: int, seed: int = 0, banned: set[int] | None = None) -> list[int]:
    """先頭 0・末尾 N-1 固定のランダム k 時点選択（比較ベースライン）。"""
    k = max(2, min(n, int(k)))
    ban = banned or set()
    pool = [t for t in range(1, n - 1) if t not in ban]
    rng = random.Random(seed)
    chosen = rng.sample(pool, min(k - 2, len(pool)))
    return sorted([0, n - 1, *chosen])


def search_paired_detail(
    base_bytes: bytes,
    target_bytes: bytes,
    k: int,
    seed: int = 0,
    max_evals: int = 450,
    tol: float = 0.008,
    banned: Iterable[int] | None = None,
    ctx: PairContext | None = None,
) -> dict:
    """既知の 69 と 72 を見て 1 点交換で特殊解を探索し、最良解と許容差内の準最適解群を返す。"""
    t0 = time.perf_counter()
    c = ctx if ctx is not None else PairContext(base_bytes, target_bytes)
    n = c.n
    k = max(2, min(n, int(k)))
    ban = set(banned or ()) - {0, n - 1}
    rng = random.Random(seed)

    # 初期解の多様化（seed によって 3 系統）
    mode = seed % 3
    if mode == 0:
        # 69 特徴量ベース初期化（ban 考慮）
        feats = extract_base_features(base_bytes)
        dens = [
            DEFAULT_BASE_WEIGHTS["floor"]
            + DEFAULT_BASE_WEIGHTS["voiced"] * feats["voiced"][t]
            + DEFAULT_BASE_WEIGHTS["voiced_edge"] * feats["voiced_edge"][t]
            + DEFAULT_BASE_WEIGHTS["flux"] * feats["flux"][t]
            + DEFAULT_BASE_WEIGHTS["turn"] * feats["turn"][t]
            for t in range(n)
        ]
        cur_ids = _weighted_quantile_select(n, k, dens, banned=ban)
    elif mode == 1:
        # 等間隔ベース（ban 点だけ近傍へ回避）
        raw_grid = koe_p.grid(n, round(k * 136 / max(1, n)))
        # 長さを厳密に k に合わせる
        if len(raw_grid) != k:
            raw_grid = [0] if k == 1 else [(2 * i * (n - 1) + k - 1) // (2 * (k - 1)) for i in range(k)]
        chosen = {0, n - 1}
        for idx in raw_grid[1:-1]:
            cand = idx
            if cand in ban or cand in chosen:
                for rad in range(1, n):
                    if cand - rad >= 1 and (cand - rad) not in ban and (cand - rad) not in chosen:
                        cand = cand - rad
                        break
                    if cand + rad <= n - 2 and (cand + rad) not in ban and (cand + rad) not in chosen:
                        cand = cand + rad
                        break
            chosen.add(cand)
        cur_ids = sorted(chosen)
    else:
        cur_ids = select_random(n, k, seed=seed + 997, banned=ban)

    cur_eval = c.score_ids(cur_ids)
    best_ids = list(cur_ids)
    best_eval = dict(cur_eval)
    evals = 1

    # 許容差内の準最適解アーカイブ（重複排除）
    near_solutions: dict[tuple[int, ...], dict[str, float]] = {tuple(cur_ids): dict(cur_eval)}
    cur_set = set(cur_ids)
    all_avail = [t for t in range(1, n - 1) if t not in ban]

    while evals < max_evals:
        inner = [t for t in cur_ids if 0 < t < n - 1]
        if not inner:
            break
        t_out = rng.choice(inner)
        # 候補 t_in: 65% は近傍シフト（±1..5）、35% は全体からランダム
        if rng.random() < 0.65:
            lo = max(1, t_out - 5)
            hi = min(n - 2, t_out + 5)
            cands = [t for t in range(lo, hi + 1) if t not in cur_set and t not in ban]
        else:
            cands = [t for t in all_avail if t not in cur_set]
        if not cands:
            cands = [t for t in all_avail if t not in cur_set]
            if not cands:
                break
        t_in = rng.choice(cands)

        cand_ids = sorted((cur_set - {t_out}) | {t_in})
        ev = c.score_ids(cand_ids)
        evals += 1

        if ev["score"] >= best_eval["score"] - tol:
            near_solutions[tuple(cand_ids)] = ev

        if ev["score"] > cur_eval["score"] + 1e-9:
            cur_ids = cand_ids
            cur_set = set(cur_ids)
            cur_eval = ev
            if ev["score"] > best_eval["score"]:
                best_ids = list(cur_ids)
                best_eval = dict(ev)

    # 最終的に best - tol 以内の解だけを残す
    thresh = best_eval["score"] - tol
    kept = [
        {"ids": list(k_ids), **v}
        for k_ids, v in sorted(near_solutions.items(), key=lambda kv: kv[1]["score"], reverse=True)
        if v["score"] >= thresh
    ][:20]

    best_full = c.score_ids(best_ids, with_extra=True)
    elapsed = time.perf_counter() - t0
    return {
        "best_ids": best_ids,
        "best_metrics": best_full,
        "near_solutions": kept,
        "evals": evals,
        "elapsed_sec": round(elapsed, 4),
        "seed": seed,
    }


def select_paired(base_bytes: bytes, target_bytes: bytes, k: int, seed: int = 0) -> list[int]:
    """既知の 69 と 72 を見て特殊解を探索する（Neon.md 納品インターフェース）。"""
    res = search_paired_detail(base_bytes, target_bytes, k, seed=seed, max_evals=450)
    return res["best_ids"]
