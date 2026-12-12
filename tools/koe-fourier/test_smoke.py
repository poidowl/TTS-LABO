#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""koe-fourier のスモークテスト（音声・.koe ファイルは一切同梱せず、すべて合成）

  python3 tools/koe-fourier/test_smoke.py

1. 合成 KOE1 を 2 本つくる（A: なめらか v2 / B: 微細リップル+速い揺れ v1）
2. analyze / compare を CLI 経由で実行し JSON スキーマ・有限値・シェア合計≒1 を確認
3. 2D-FFT / SVD が非ゼロで、リップル入り B の方がブザー指数が大きいことを確認
4. 壊れた入力（マジック不正・短すぎ）がエラー終了することを確認
"""
import json
import math
import os
import struct
import subprocess
import sys
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
TOOL = os.path.join(HERE, "koe_fft.py")
sys.path.insert(0, HERE)
import koe_fft  # noqa: E402

SR = 48000
HOP = 480  # 10 ms


def synth_koe(path, version, ripple, seconds=8.0, seed=1):
    rng = np.random.default_rng(seed)
    n = int(seconds * 100)
    t = np.arange(n) / 100.0
    # F0: 270 Hz base + 1.5 Hz phrase swing (3 st) + 5.5 Hz syllable swing (1.2 st)
    st = 3.0 * np.sin(2 * np.pi * 1.5 * t) + 1.2 * np.sin(2 * np.pi * 5.5 * t)
    f0 = 270.0 * 2 ** (st / 12.0)
    voiced = np.ones(n, bool)
    for a in range(0, n, 200):  # 0.4 s pause every 2 s
        voiced[a + 160: a + 200] = False
    f0[~voiced] = 0.0
    centers = 8 + 6 * np.sin(2 * np.pi * 0.8 * t)  # slow formant-like band-centre motion
    b = np.arange(28)[None, :]
    env = -20.0 + 28.0 * np.exp(-0.5 * ((b - centers[:, None]) / 3.0) ** 2) - 1.4 * b
    env += 6.0 * np.exp(-0.5 * ((b - 18 - 2 * np.sin(2 * np.pi * 0.5 * t)[:, None]) / 2.5) ** 2)
    if ripple:
        sign = np.where(np.arange(28) % 2 == 0, 1.0, -1.0)[None, :]
        env = env + 5.0 * sign * np.sin(2 * np.pi * 20.0 * t)[:, None]  # alternating bands flicker at 20 Hz
    env = env + 0.4 * rng.standard_normal(env.shape)
    erb = np.where(voiced[:, None], env, -95.0)
    erb = np.clip(erb, -95.0, 32.5)
    air = np.where(voiced[:, None], -60.0 + 3 * rng.standard_normal((n, 12)), -50.0 + 6.0 * rng.standard_normal((n, 12)))
    air = air + 4.0 * np.sin(2 * np.pi * 4.0 * t)[:, None]
    phase = rng.uniform(-0.6, 0.6, size=(n, 8))
    out = bytearray(b"KOE1" + struct.pack("<HIIH", version, SR, n * HOP, HOP))
    for k in range(n):
        out += struct.pack("<H", int(round(f0[k] * 32.0)))
        out += bytes([int(0.4 * 255), int(0.1 * 255)])
        out += bytes(np.clip(np.round((erb[k] + 95.0) / 0.5), 0, 255).astype(np.uint8).tolist())
        out += bytes(np.clip(np.round((phase[k] + np.pi) / (2 * np.pi) * 256.0), 0, 255).astype(np.uint8).tolist())
        out += bytes(np.clip(np.round((air[k] + 95.0) / 0.5), 0, 255).astype(np.uint8).tolist())
    assert len(out) == 16 + 52 * n
    with open(path, "wb") as fh:
        fh.write(out)


def finite_everywhere(o, where="$"):
    if isinstance(o, dict):
        for k, v in o.items():
            finite_everywhere(v, where + "." + k)
    elif isinstance(o, list):
        for i, v in enumerate(o):
            finite_everywhere(v, "%s[%d]" % (where, i))
    elif isinstance(o, float):
        assert math.isfinite(o), "non-finite at " + where


def run(*args):
    return subprocess.run([sys.executable, TOOL] + list(args), capture_output=True, text=True, encoding="utf-8")


def check_analysis(r, label):
    for key in ("tool", "tool_version", "file", "header", "masks", "static", "temporal", "spectro_temporal", "vertical", "warnings"):
        assert key in r, "%s: missing %s" % (label, key)
    h = r["header"]
    assert h["n_frames"] == 800 and abs(h["frame_rate_hz"] - 100.0) < 1e-9, label
    for name in ("f0_semitone", "voiced_energy_db", "unvoiced_energy_db", "tilt_db_per_band", "spectral_centroid_hz", "formant_centroid_hz"):
        t = r["temporal"][name]
        assert t is not None, "%s: temporal.%s is None" % (label, name)
        s = sum(t["bands"][b]["share"] for b in ("phrase", "syllable", "micro"))
        assert abs(s - 1.0) < 1e-6, "%s: %s shares sum %.9f" % (label, name, s)
    st = r["spectro_temporal"]
    cells = [st["dynamic_shares"][a][b] for a in ("phrase", "syllable", "micro") for b in ("coarse", "mid", "fine")]
    assert abs(sum(cells) - 1.0) < 1e-6, "%s: 2D shares sum %.9f" % (label, sum(cells))
    assert st["total_power"] > 0 and st["separability"] > 0, label
    assert abs(sum(st["static_ripple_shares"].values()) - 1.0) < 1e-6, label
    v = r["vertical"]
    assert v["svd90"] >= 1 and v["svd99"] >= v["svd90"] and v["effective_rank"] > 1.0, label
    assert 0.0 < v["dct_smoothness"] <= 1.0, label
    finite_everywhere(r)


def main():
    with tempfile.TemporaryDirectory() as td:
        pa, pb = os.path.join(td, "a.koe"), os.path.join(td, "b.koe")
        synth_koe(pa, version=2, ripple=False, seed=1)
        synth_koe(pb, version=1, ripple=True, seed=2)

        # --- analyze (+JSON)
        ja = os.path.join(td, "a.json")
        r = run("analyze", pa, "--json", ja)
        assert r.returncode == 0, r.stderr
        assert "時間軸 1D-FFT" in r.stdout and "2D-FFT" in r.stdout and "SVD" in r.stdout, r.stdout
        with open(ja, encoding="utf-8") as fh:
            A = json.load(fh)
        check_analysis(A, "A")
        # injected 5.5 Hz syllable swing must dominate the F0 syllable band; 1.5 Hz swing the phrase band
        f0 = A["temporal"]["f0_semitone"]
        assert f0["bands"]["syllable"]["share"] > 0.05 and f0["bands"]["phrase"]["share"] > 0.3, f0["bands"]
        assert 1.0 <= f0["peak_hz"] <= 2.5, f0["peak_hz"]  # 1.5 Hz phrase swing

        jb = os.path.join(td, "b.json")
        r = run("analyze", pb, "--json", jb, "--full")
        assert r.returncode == 0, r.stderr
        with open(jb, encoding="utf-8") as fh:
            B = json.load(fh)
        check_analysis(B, "B")
        assert B["header"]["version"] == 1 and B["header"]["upgraded_v1_air"] is True
        assert "map_rel_db" in B["spectro_temporal"] and "psd_rel_db" in B["temporal"]["f0_semitone"]
        # B has alternating-band 20 Hz flicker: fine-ripple x micro-rate power must be much larger
        assert B["spectro_temporal"]["buzz_index"] > 5 * max(A["spectro_temporal"]["buzz_index"], 1e-6), (
            A["spectro_temporal"]["buzz_index"], B["spectro_temporal"]["buzz_index"])
        assert B["spectro_temporal"]["fine_ripple_share"] > A["spectro_temporal"]["fine_ripple_share"]

        # --- compare (+JSON)
        jc = os.path.join(td, "c.json")
        r = run("compare", pa, pb, "--json", jc)
        assert r.returncode == 0, r.stderr
        assert "見どころ" in r.stdout and "ブザー指数" in r.stdout, r.stdout
        with open(jc, encoding="utf-8") as fh:
            C = json.load(fh)
        for key in ("a", "b", "delta", "cross", "highlights", "mode"):
            assert key in C, key
        check_analysis(C["a"], "C.a")
        check_analysis(C["b"], "C.b")
        d = C["delta"]["spectro_temporal.buzz_index"]
        assert abs(d["diff"] - (d["b"] - d["a"])) < 1e-9 and d["diff"] > 0
        cap = C["cross"]["b_captured_by_a_subspace"]
        assert all(0.0 <= cap[k] <= 1.0 + 1e-9 for k in cap) and cap["8"] >= cap["1"]
        assert 0.0 <= C["cross"]["subspace_overlap"]["3"] <= 1.0 + 1e-9
        assert any("ブザー" in h for h in C["highlights"]), C["highlights"]
        finite_everywhere(C)
        # self-compare: no differences, subspace identical
        r = run("compare", pa, pa, "--json", os.path.join(td, "s.json"))
        assert r.returncode == 0, r.stderr
        with open(os.path.join(td, "s.json"), encoding="utf-8") as fh:
            S = json.load(fh)
        assert all(abs(v["diff"]) < 1e-9 for v in S["delta"].values() if v["diff"] is not None)
        assert S["cross"]["subspace_overlap"]["3"] > 0.999

        # --- band-axis direction convention: a rising spectral ridge must read as rising_over_falling_db > 0
        pr, pf = os.path.join(td, "rise.koe"), os.path.join(td, "fall.koe")
        for path, sgn in ((pr, +1), (pf, -1)):
            synth_ridge(path, sgn)
        up = koe_fft.analyze_data(koe_fft.read_koe(pr))[0]["spectro_temporal"]["rising_over_falling_db"]
        dn = koe_fft.analyze_data(koe_fft.read_koe(pf))[0]["spectro_temporal"]["rising_over_falling_db"]
        assert up > 3.0 and dn < -3.0, (up, dn)

        # --- error handling
        bad = os.path.join(td, "bad.koe")
        with open(bad, "wb") as fh:
            fh.write(b"XXXX" + b"\0" * 40)
        r = run("analyze", bad)
        assert r.returncode == 2 and "magic" in r.stderr, (r.returncode, r.stderr)
        short = os.path.join(td, "short.koe")
        with open(short, "wb") as fh:
            fh.write(b"KOE1\x02\x00")
        r = run("analyze", short)
        assert r.returncode == 2, r.returncode
        r = run("analyze", os.path.join(td, "missing.koe"))
        assert r.returncode == 2

    print("OK: koe-fourier smoke test passed (analyze / compare / 2D-FFT / SVD / error handling)")
    return 0


def synth_ridge(path, sgn, seconds=8.0):
    """a single Gaussian spectral ridge that sweeps across the bands at 2 Hz (sgn=+1 rising, -1 falling)."""
    n = int(seconds * 100)
    t = np.arange(n) / 100.0
    ph = (2.0 * t * 28.0) % 28.0
    centre = ph if sgn > 0 else 27.0 - ph
    b = np.arange(28)[None, :]
    env = -40.0 + 30.0 * np.exp(-0.5 * ((b - centre[:, None]) / 2.0) ** 2)
    out = bytearray(b"KOE1" + struct.pack("<HIIH", 2, SR, n * HOP, HOP))
    for k in range(n):
        out += struct.pack("<H", int(260 * 32))
        out += bytes([100, 25])
        out += bytes(np.clip(np.round((env[k] + 95.0) / 0.5), 0, 255).astype(np.uint8).tolist())
        out += bytes([128] * 8)
        out += bytes(np.clip(np.round((np.full(12, -70.0) + 95.0) / 0.5), 0, 255).astype(np.uint8).tolist())
    with open(path, "wb") as fh:
        fh.write(out)


if __name__ == "__main__":
    sys.exit(main())
