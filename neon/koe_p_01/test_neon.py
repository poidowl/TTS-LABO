"""test_neon.py — Neon研究員 KOE-P 0.1 納品物自動テスト

使い方:
  python3 test_neon.py /path/to/KOE-P-01

検証項目:
  1. select(base_bytes, k, seed) の仕様準拠（全12文 × rate 60, 20）
     - 長さ k、厳密昇順一意、先頭 0・末尾 N-1 を含む
     - 同一 seed で決定論的
     - koe_p.project(..., 'rank') -> koe_p.audit -> koe_p.restore が全件通過
  2. PairContext.restore_rows_fast が koe_p.restore とビット完全一致
  3. select_paired(base_bytes, target_bytes, k, seed) の仕様準拠・audit通過・grid以上のスコア
  4. select の引数契約（target_bytes を受け取らない / 69 単体入力）
"""

from __future__ import annotations

import inspect
import sys
from pathlib import Path

if len(sys.argv) < 2:
    print("Usage: python3 test_neon.py /path/to/KOE-P-01", file=sys.stderr)
    sys.exit(2)

DATA_DIR = Path(sys.argv[1])
MOD_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(DATA_DIR))
sys.path.insert(0, str(MOD_DIR))

import koe_p
import neon


def check_valid_ids(ids: list[int], n: int, k: int, label: str) -> None:
    assert isinstance(ids, list), f"{label}: expected list, got {type(ids)}"
    assert len(ids) == k, f"{label}: len {len(ids)} != {k}"
    assert all(isinstance(x, int) for x in ids), f"{label}: non-int element"
    assert ids[0] == 0, f"{label}: first index {ids[0]} != 0"
    assert ids[-1] == n - 1, f"{label}: last index {ids[-1]} != {n - 1}"
    assert all(ids[i] < ids[i + 1] for i in range(len(ids) - 1)), f"{label}: not strictly increasing"


def main() -> None:
    # 1. API シグネチャ検査
    sig_sel = inspect.signature(neon.select)
    params_sel = list(sig_sel.parameters.keys())
    assert params_sel[:3] == ["base_bytes", "k", "seed"], f"unexpected select signature: {params_sel}"
    assert "target_bytes" not in params_sel, "select must not accept target_bytes"

    sig_pair = inspect.signature(neon.select_paired)
    params_pair = list(sig_pair.parameters.keys())
    assert params_pair[:4] == ["base_bytes", "target_bytes", "k", "seed"], f"unexpected select_paired signature: {params_pair}"

    # 2. 全12文 × rate 60, 20 で select + audit + restore + restore_rows_fast ビット一致検査
    checked_base = 0
    for s in range(12):
        a = (DATA_DIR / f"{s}_69.koe").read_bytes()
        b = (DATA_DIR / f"{s}_72.koe").read_bytes()
        n = len(koe_p.rows(a))
        ctx = neon.PairContext(a, b)
        for rate in (60, 20):
            k = len(koe_p.grid(n, rate))
            ids1 = neon.select(a, k, seed=0)
            ids2 = neon.select(a, k, seed=0)
            check_valid_ids(ids1, n, k, f"select s{s} r{rate}")
            assert ids1 == ids2, f"non-deterministic select on s{s} r{rate}"

            p = koe_p.project(b, ids1, koe_p.C, "rank")
            koe_p.audit(p, b)
            restored_ref = koe_p.restore(p, a)
            restored_fast = a[:16] + b"".join(ctx.restore_rows_fast(ids1))
            assert restored_ref == restored_fast, f"restore_rows_fast bit mismatch on s{s} r{rate}"
            checked_base += 1

    # 3. select_paired 検査（代表 3 文 × rate 60, 20）
    checked_paired = 0
    for s in (0, 5, 11):
        a = (DATA_DIR / f"{s}_69.koe").read_bytes()
        b = (DATA_DIR / f"{s}_72.koe").read_bytes()
        n = len(koe_p.rows(a))
        ctx = neon.PairContext(a, b)
        for rate in (60, 20):
            grid_ids = koe_p.grid(n, rate)
            k = len(grid_ids)
            p_ids = neon.select_paired(a, b, k, seed=0)
            check_valid_ids(p_ids, n, k, f"select_paired s{s} r{rate}")
            p = koe_p.project(b, p_ids, koe_p.C, "rank")
            koe_p.audit(p, b)

            ev_grid = ctx.score_ids(grid_ids)
            ev_pair = ctx.score_ids(p_ids)
            assert ev_pair["score"] >= ev_grid["score"] - 1e-6, (
                f"select_paired underperformed grid on s{s} r{rate}: {ev_pair['score']:.4f} < {ev_grid['score']:.4f}"
            )
            checked_paired += 1

    print(f"OK: select ({checked_base} cases), restore_rows_fast bit-exact, select_paired ({checked_paired} cases)")


if __name__ == "__main__":
    main()
