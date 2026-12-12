#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""koe_fft.py — .koe を直接フーリエ解析する CLI（numpy + scipy のみ）

  python3 koe_fft.py analyze <file.koe> [--json out.json] [--full]
  python3 koe_fft.py compare <a.koe> <b.koe> [--json out.json] [--full]

WAV ではなく .koe（KOE1・10 ms フレーム列）に直接 FFT / SVD / DCT をかける道具。
  1. 時間軸 1D-FFT   : F0（半音）・有声帯域エネルギー・無声(息)帯域エネルギー・傾斜・重心の
                       モジュレーションスペクトル（0.5-4 / 4-12 / 12-50 Hz のパワーシェア）
  2. 2D-FFT          : 有声 28 帯域行列（時間 x 帯域）の時間-スペクトル同時変調マップ
                       （ゆっくり粗い包絡の動き vs 速く細かいリップル＝金属感/ブザー感の検出）
  3. 縦（帯域軸）    : SVD（90/95/99% 到達モード数・実効ランク）と DCT（ケプストラム平滑度）
  4. compare         : 2 つの .koe を全特徴で比較（日本語サマリ + 任意 JSON）

KOE1 レイアウト（little-endian）
  header 16 B : "KOE1"(4) | version u16 (1 or 2) | sampleRate u32 | totalSamples u32 | hopSamples u16
  frame  52 B : f0 u16 (/32 = Hz, 0 = 無声) | attackTilt u8 (/255) | shimmer u8 (/255)
                | voicedErb u8 x28 (-95 + 0.5*q dB) | lowPhase u8 x8 (H1..H8, q/256*2pi - pi)
                | airErb u8 x12 (-95 + 0.5*q dB)
  v1 の airErb は「FFT ビン単位の密度」、v2 は「ERB 帯域の積分パワー」。
  v1 は読み込み時に v2 相当へ自動換算する（--raw-air で無効化）。
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys

import numpy as np
from scipy.fft import dct
from scipy.signal import get_window, welch

TOOL_VERSION = "1.0.0"

# ------------------------------------------------------------------ KOE1 constants
MAGIC = b"KOE1"
HEADER_BYTES = 16
FRAME_BYTES = 52
N_VOICED = 28
N_PHASE = 8
N_AIR = 12
DB_FLOOR = -95.0
DB_STEP = 0.5
AIR_FFT_N = 512
SUPPORTED_VERSIONS = (1, 2)

# modulation bands (Hz)
MOD_BANDS = (("phrase", 0.5, 4.0), ("syllable", 4.0, 12.0), ("micro", 12.0, 50.0))
# spectral-modulation bands (cycles per ERB-band index)
SPEC_BANDS = (("coarse", 0.0, 0.10), ("mid", 0.10, 0.25), ("fine", 0.25, 0.51))
NPS_CANDIDATES = (64, 32, 16)


def hz_to_erb(f):
    return 21.4 * np.log10(1.0 + 0.00437 * np.maximum(1.0, f))


def erb_to_hz(e):
    return (10.0 ** (np.asarray(e, float) / 21.4) - 1.0) / 0.00437


VOICED_HZ = erb_to_hz(hz_to_erb(70.0) + (hz_to_erb(10800.0) - hz_to_erb(70.0)) * np.arange(N_VOICED) / (N_VOICED - 1))
_AIR_STEP = (float(hz_to_erb(11000.0)) - float(hz_to_erb(70.0))) / (N_AIR - 1)
AIR_HZ = erb_to_hz(hz_to_erb(70.0) + _AIR_STEP * np.arange(N_AIR))
VOICED_ERB_STEP = (float(hz_to_erb(10800.0)) - float(hz_to_erb(70.0))) / (N_VOICED - 1)


class KoeError(ValueError):
    pass


# ------------------------------------------------------------------ parser
def parse_koe_bytes(b: bytes, upgrade_v1_air: bool = True) -> dict:
    if len(b) < HEADER_BYTES:
        raise KoeError("truncated .koe: header needs %d bytes, got %d" % (HEADER_BYTES, len(b)))
    if b[:4] != MAGIC:
        raise KoeError("invalid .koe magic: %r (expected b'KOE1')" % (b[:4],))
    ver = int.from_bytes(b[4:6], "little")
    sr = int.from_bytes(b[6:10], "little")
    total = int.from_bytes(b[10:14], "little")
    hop = int.from_bytes(b[14:16], "little")
    if ver not in SUPPORTED_VERSIONS:
        raise KoeError("unsupported .koe version: %d (supported: 1, 2)" % ver)
    if not (1000 <= sr <= 384000):
        raise KoeError("invalid .koe sampleRate: %d" % sr)
    if hop < 1 or hop > sr:
        raise KoeError("invalid .koe hopSamples: %d" % hop)
    payload = len(b) - HEADER_BYTES
    n = payload // FRAME_BYTES
    trailing = payload - n * FRAME_BYTES
    u8 = np.frombuffer(b, dtype=np.uint8, offset=HEADER_BYTES, count=n * FRAME_BYTES).reshape(n, FRAME_BYTES)
    f0 = (u8[:, 0].astype(np.uint16) | (u8[:, 1].astype(np.uint16) << 8)).astype(float) / 32.0
    tilt = u8[:, 2].astype(float) / 255.0
    shim = u8[:, 3].astype(float) / 255.0
    erb = DB_FLOOR + DB_STEP * u8[:, 4:32].astype(float)
    phase = (u8[:, 32:40].astype(float) / 256.0) * 2.0 * np.pi - np.pi
    q = u8[:, 40:52].astype(float)
    air = DB_FLOOR + DB_STEP * q
    upgraded = False
    if ver == 1 and upgrade_v1_air and n:
        bins = np.maximum(1.0, 24.621535 * (1.0 + 0.00437 * np.maximum(55.0, AIR_HZ)) * _AIR_STEP / (sr / AIR_FFT_N))
        off = 10.0 * np.log10(bins)[None, :]
        air = np.where(q > 0, np.minimum(32.5, air + off), air)
        upgraded = True
    return dict(version=ver, sr=sr, total_samples=total, hop=hop, n=n, fs=sr / hop, f0=f0, tilt=tilt,
                shim=shim, erb=erb, phase=phase, air=air, trailing_bytes=trailing, upgraded_v1_air=upgraded)


def read_koe(path: str, upgrade_v1_air: bool = True) -> dict:
    with open(path, "rb") as fh:
        d = parse_koe_bytes(fh.read(), upgrade_v1_air)
    d["path"] = path
    return d


# ------------------------------------------------------------------ helpers
def _num(x):
    if x is None:
        return None
    x = float(x)
    return x if math.isfinite(x) else None


def runs(mask, minlen=1):
    m = np.concatenate([[0], np.asarray(mask).astype(np.int8), [0]])
    dm = np.diff(m)
    s = np.where(dm == 1)[0]
    e = np.where(dm == -1)[0]
    return [(int(a), int(b)) for a, b in zip(s, e) if b - a >= minlen]


def frame_levels(d):
    lv = 10.0 * np.log10(np.sum(10.0 ** (d["erb"] / 10.0), axis=1) + 1e-12)
    la = 10.0 * np.log10(np.sum(10.0 ** (d["air"] / 10.0), axis=1) + 1e-12)
    return lv, la


def octave_fold(f0):
    f = f0.copy()
    for _ in range(2):
        for i in np.where(f > 0)[0]:
            nb = f[max(0, i - 6): i + 7]
            nb = nb[nb > 0]
            if len(nb) >= 3:
                m = np.median(nb)
                if f[i] > 1.7 * m:
                    f[i] /= 2.0
                elif f[i] < m / 1.7:
                    f[i] *= 2.0
    return f


def f0_semitone_track(d, act, max_gap=8):
    """octave-fold -> semitone (re 100 Hz) -> bridge short unvoiced gaps inside active speech."""
    fc = octave_fold(d["f0"])
    st = 12.0 * np.log2(np.maximum(fc, 1e-3) / 100.0)
    voiced = (fc > 0) & act
    ok = voiced.copy()
    out = st.copy()
    idx = np.where(voiced)[0]
    for a, b in zip(idx[:-1], idx[1:]):
        if 1 < b - a <= max_gap + 1 and act[a:b].all():
            out[a:b] = np.interp(np.arange(a, b), [a, b], [st[a], st[b]])
            ok[a:b] = True
    return out, ok, voiced


def mod_spectrum(values, mask, fs, full=False):
    """Welch PSD over contiguous masked runs, then power share in the three modulation bands."""
    values = np.asarray(values, float)
    for nps in NPS_CANDIDATES:
        acc, wsum, nseg = None, 0, 0
        f = None
        for a, b in runs(mask, nps):
            seg = values[a:b]
            if not np.all(np.isfinite(seg)):
                continue
            f, P = welch(seg, fs=fs, window="hann", nperseg=nps, noverlap=nps // 2, detrend="linear")
            acc = P * len(seg) if acc is None else acc + P * len(seg)
            wsum += len(seg)
            nseg += 1
        if acc is not None:
            break
    if acc is None:
        return None
    P = acc / wsum
    df = f[1] - f[0]
    nyq = fs / 2.0
    pw = []
    for name, lo, hi in MOD_BANDS:
        hi = min(hi, nyq)
        m = (f >= lo) & ((f < hi) if hi < nyq else (f <= hi))
        pw.append(float(P[m].sum() * df))
    tot = sum(pw)
    res = dict(nperseg=int(nps), segments=int(nseg), frames_used=int(wsum), seconds=float(wsum / fs), total_power=_num(tot))
    if tot < 1e-14:
        res["bands"] = {n: dict(lo=lo, hi=hi, share=None, db=None) for n, lo, hi in MOD_BANDS}
        res["note"] = "flat track (no modulation energy)"
        res.update(centroid_hz=None, peak_hz=None, peak_prominence_db=None)
        return res
    res["bands"] = {n: dict(lo=lo, hi=hi, share=_num(p / tot), db=_num(10 * np.log10(p + 1e-20)))
                    for (n, lo, hi), p in zip(MOD_BANDS, pw)}
    sel = (f >= 0.5) & (f <= nyq)
    res["centroid_hz"] = _num((f[sel] * P[sel]).sum() / P[sel].sum())
    s2 = (f >= 1.0) & (f <= min(20.0, nyq))
    if s2.any():
        i = int(np.argmax(P[s2]))
        ref = np.median(P[f >= 1.0]) + 1e-30
        res["peak_hz"] = _num(f[s2][i])
        res["peak_prominence_db"] = _num(10 * np.log10(P[s2][i] / ref))
    else:
        res["peak_hz"] = None
        res["peak_prominence_db"] = None
    if full:
        res["psd_f_hz"] = [float(x) for x in f]
        res["psd_rel_db"] = [_num(x) for x in 10 * np.log10(P / (tot / df) + 1e-20)]
    return res


# ------------------------------------------------------------------ 1D temporal FFT section
def temporal_section(d, act, voiced, full=False):
    fs = d["fs"]
    out = {}
    st, ok, vz = f0_semitone_track(d, act)
    out["f0_semitone"] = mod_spectrum(st, ok, fs, full)
    lv, la = frame_levels(d)
    out["voiced_energy_db"] = mod_spectrum(lv, act, fs, full)
    out["unvoiced_energy_db"] = mod_spectrum(la, act, fs, full)
    vm = voiced & act
    b = np.arange(4, N_VOICED)
    bc = b - b.mean()
    tilt = ((d["erb"][:, 4:] - d["erb"][:, 4:].mean(1, keepdims=True)) * bc).sum(1) / (bc ** 2).sum()
    out["tilt_db_per_band"] = mod_spectrum(tilt, vm, fs, full)
    p = 10.0 ** (d["erb"] / 10.0)
    cen = (p * VOICED_HZ).sum(1) / (p.sum(1) + 1e-30)
    out["spectral_centroid_hz"] = mod_spectrum(cen, vm, fs, full)
    fm = (VOICED_HZ >= 200) & (VOICED_HZ <= 3500)
    fcen = (p[:, fm] * VOICED_HZ[fm]).sum(1) / (p[:, fm].sum(1) + 1e-30)
    out["formant_centroid_hz"] = mod_spectrum(fcen, vm, fs, full)
    return out, (st, ok, vz, tilt)


def micro_prosody(st, vz):
    """F0 residual (semitone RMS) after a 50 ms moving average, over voiced runs >= 12 frames."""
    ker = np.ones(5) / 5.0
    res = []
    for a, b in runs(vz, 12):
        x = st[a:b]
        sm = np.convolve(np.pad(x, (2, 2), mode="edge"), ker, mode="valid")
        res.append(x - sm)
    return _num(np.sqrt(np.mean(np.concatenate(res) ** 2))) if res else None


# ------------------------------------------------------------------ 2D FFT section
def spectro_temporal(d, mask, full=False):
    """Joint (time-modulation Hz) x (band-axis modulation cycles/band) power map of the voiced band matrix."""
    fs = d["fs"]
    S = d["erb"] - d["erb"].mean(1, keepdims=True)
    for W in (64, 32):
        starts = [s for s in range(0, len(S) - W + 1, max(1, W // 4)) if mask[s:s + W].mean() >= 0.9]
        if starts:
            break
    if not starts:
        return None
    wt = get_window("hann", W)[:, None]
    wb = get_window("hann", N_VOICED)[None, :]
    ft = np.fft.rfftfreq(W, 1.0 / fs)
    fb = np.fft.fftfreq(N_VOICED)
    fbs = np.fft.rfftfreq(N_VOICED)
    t = np.arange(W) - (W - 1) / 2.0
    bb = np.arange(N_VOICED) - (N_VOICED - 1) / 2.0
    P2 = np.zeros((len(ft), N_VOICED))
    Ps = np.zeros(len(fbs))
    for s in starts:
        x = S[s:s + W]
        static = x.mean(0)
        static = static - ((static * bb).sum() / (bb ** 2).sum()) * bb - static.mean()
        Ps += np.abs(np.fft.rfft(static * wb[0])) ** 2
        xd = x - x.mean(0, keepdims=True)
        xd = xd - np.outer(t, (xd * t[:, None]).sum(0) / (t ** 2).sum())
        T = np.fft.rfft(xd * wt * wb, axis=0)
        P2 += np.abs(np.fft.fft(T, axis=1)) ** 2
    P2 /= len(starts)
    Ps /= len(starts)
    tmask = ft >= 0.5
    a_fb = np.abs(fb)
    nyq = fs / 2.0
    cells = {}
    tot = float(P2[tmask].sum())
    if tot <= 0.0:
        return dict(windows=len(starts), window_frames=W, note="flat matrix", total_power=0.0)
    for tn, tlo, thi in MOD_BANDS:
        thi = min(thi, nyq)
        tm = (ft >= tlo) & ((ft < thi) if thi < nyq else (ft <= thi))
        row = {}
        for sn, slo, shi in SPEC_BANDS:
            sm = (a_fb >= slo) & (a_fb < shi)
            row[sn] = _num(P2[np.ix_(tm, sm)].sum() / tot)
        cells[tn] = row
    fine = sum(cells[t_]["fine"] for t_ in cells)
    coarse = sum(cells[t_]["coarse"] for t_ in cells)
    buzz = cells["micro"]["fine"]
    pos = float(P2[np.ix_(tmask, fb > 0)].sum())
    neg = float(P2[np.ix_(tmask, fb < 0)].sum())
    M = P2[tmask]
    sv = np.linalg.svd(M, compute_uv=False)
    stat = {}
    ps_tot = float(Ps[1:].sum())
    for sn, slo, shi in SPEC_BANDS:
        sm = (fbs[1:] >= slo) & (fbs[1:] < shi)
        stat[sn] = _num(Ps[1:][sm].sum() / ps_tot) if ps_tot > 0 else None
    res = dict(
        windows=int(len(starts)), window_frames=int(W), total_power=_num(tot),
        dynamic_shares=cells,
        coarse_motion_share=_num(coarse), fine_ripple_share=_num(fine), buzz_index=_num(buzz),
        rising_over_falling_db=_num(10 * np.log10((neg + 1e-20) / (pos + 1e-20))),
        separability=_num(sv[0] ** 2 / (sv ** 2).sum()),
        static_ripple_shares=stat,
        static_fine_ripple_share=stat.get("fine"),
    )
    if full:
        fold = P2[:, :15].copy()
        for k in range(1, 14):
            fold[:, k] = P2[:, k] + P2[:, N_VOICED - k]
        res["map_time_hz"] = [float(x) for x in ft]
        res["map_band_cycles"] = [float(x) for x in fbs]
        res["map_rel_db"] = [[_num(v) for v in row] for row in 10 * np.log10(fold / tot + 1e-20)]
    return res


# ------------------------------------------------------------------ vertical (band axis) SVD / DCT
def vertical_section(d, sel):
    E = d["erb"][sel]
    if len(E) < 4:
        return None, None
    S = E - E.mean(1, keepdims=True)
    mean_shape = S.mean(0)
    X = S - mean_shape
    mean_abs = E.mean(0)
    _, sv, Vt = np.linalg.svd(X, full_matrices=False)
    e2 = sv ** 2
    tot = e2.sum()
    if tot <= 0:
        return None, None
    ev = e2 / tot
    cum = np.cumsum(ev)
    need = {str(int(p * 100)): int(np.searchsorted(cum, p - 1e-12) + 1) for p in (0.90, 0.95, 0.99)}
    q = sv / sv.sum()
    eff_rank = float(np.exp(-np.sum(q[q > 0] * np.log(q[q > 0]))))
    part_ratio = float(tot ** 2 / (e2 ** 2).sum())
    C = dct(S, type=2, norm="ortho", axis=1)
    ce = np.mean(C ** 2, axis=0)
    cs = ce / ce.sum()
    qk = np.arange(N_VOICED)
    b = np.arange(4, N_VOICED)
    tilt = np.polyfit(b, mean_abs[4:], 1)[0]
    rough = np.sqrt(np.mean(np.diff(S, 2, axis=1) ** 2))
    res = dict(
        frames=int(len(E)),
        svd90=need["90"], svd95=need["95"], svd99=need["99"],
        effective_rank=_num(eff_rank), participation_ratio=_num(part_ratio),
        cum_energy_top=[_num(x) for x in cum[:8]],
        tilt_db_per_band=_num(tilt),
        level_std_db=_num(E.mean(1).std()),
        dct_shares=dict(q1_5=_num(cs[1:6].sum()), q6_13=_num(cs[6:14].sum()), q14_27=_num(cs[14:].sum())),
        dct_smoothness=_num(1.0 - cs[14:].sum()),
        quefrency_centroid=_num((qk[1:] * cs[1:]).sum() / cs[1:].sum()),
        band_roughness_db=_num(rough),
    )
    return res, dict(Vt=Vt, X=X, mean_shape=mean_shape)


# ------------------------------------------------------------------ glottal / static extras
def circ_var(ph):
    return float(1.0 - np.abs(np.mean(np.exp(1j * ph))))


def static_section(d, act, voiced, st, vz):
    vm = voiced & act
    out = dict(
        active_fraction=_num(act.mean()) if len(act) else None,
        voiced_fraction=_num(vm.sum() / max(1, act.sum())),
        f0_median_hz=_num(np.median(d["f0"][vm])) if vm.any() else None,
        f0_st_std=_num(np.std(st[vm])) if vm.any() else None,
        f0_micro_rms_st=micro_prosody(st, vz),
    )
    if vm.any():
        ph = d["phase"][vm]
        cv = [circ_var(ph[:, h]) for h in range(N_PHASE)]
        out["phase_circvar_mean"] = _num(np.mean(cv))
        out["phase_circvar_H1_H8"] = [_num(x) for x in cv]
        both = vm[1:] & vm[:-1]
        if both.any():
            dp = (np.diff(d["phase"], axis=0) + np.pi) % (2 * np.pi) - np.pi
            out["phase_step_absmean_rad"] = _num(np.mean(np.abs(dp[both])))
        out["air_minus_voiced_db"] = _num((d["air"][vm].mean(1) - d["erb"][vm].mean(1)).mean())
        out["attack_tilt_mean"] = _num(d["tilt"][vm].mean())
        out["shimmer_mean"] = _num(d["shim"][vm].mean())
        S = d["erb"] - d["erb"].mean(1, keepdims=True)
        am = act[1:] & act[:-1]
        if am.any():
            out["flux_shape_db"] = _num(np.sqrt(np.mean(np.diff(S, axis=0)[am] ** 2)))
    return out


# ------------------------------------------------------------------ analyze
def analyze_data(d, name=None, active_db=35.0, full=False):
    warnings = []
    n = d["n"]
    base = os.path.basename(d.get("path", "")) if name is None else name
    header = dict(version=d["version"], sample_rate=d["sr"], total_samples=d["total_samples"], hop_samples=d["hop"],
                  frame_rate_hz=_num(d["fs"]), n_frames=n, duration_s=_num(n / d["fs"]),
                  upgraded_v1_air=d["upgraded_v1_air"], trailing_bytes=d["trailing_bytes"])
    if d["trailing_bytes"]:
        warnings.append("payload has %d trailing bytes (not a whole frame); ignored" % d["trailing_bytes"])
    res = dict(tool="koe-fourier", tool_version=TOOL_VERSION, file=base, header=header, warnings=warnings)
    if n < 16:
        warnings.append("too few frames (%d) for modulation analysis" % n)
        res.update(masks=None, static=None, temporal=None, spectro_temporal=None, vertical=None)
        return res, None
    lv, la = frame_levels(d)
    level = np.maximum(lv, la)
    act = level > level.max() - active_db
    voiced = d["f0"] > 0
    res["masks"] = dict(active_db_below_peak=active_db, active_frames=int(act.sum()),
                        voiced_frames=int(voiced.sum()), voiced_active_frames=int((voiced & act).sum()))
    temporal, (st, ok, vz, tilt) = temporal_section(d, act, voiced, full)
    res["static"] = static_section(d, act, voiced, st, vz)
    res["temporal"] = temporal
    vm = voiced & act
    res["spectro_temporal"] = spectro_temporal(d, vm, full)
    vert, internal = vertical_section(d, vm)
    res["vertical"] = vert
    for k, v in temporal.items():
        if v is None:
            warnings.append("temporal.%s: no contiguous run long enough" % k)
    if res["spectro_temporal"] is None:
        warnings.append("spectro_temporal: no voiced window of >= 32 frames")
    if vert is None:
        warnings.append("vertical: fewer than 4 voiced+active frames")
    return res, internal


# ------------------------------------------------------------------ compare
def flatten(o, prefix=""):
    out = {}
    if isinstance(o, dict):
        for k, v in o.items():
            out.update(flatten(v, prefix + ("." if prefix else "") + str(k)))
    elif isinstance(o, bool):
        pass
    elif isinstance(o, (int, float)) and o is not None:
        out[prefix] = float(o)
    return out


SKIP_DELTA = ("header.sample_rate", "header.total_samples", "header.version", "header.hop_samples",
              "header.trailing_bytes", ".nperseg", ".segments", ".frames_used", ".seconds", ".windows",
              ".window_frames", ".total_power", ".lo", ".hi", "tool_version", "masks.active_db_below_peak")


def cross_section(ia, ib):
    if ia is None or ib is None:
        return None
    ks = (1, 2, 3, 4, 6, 8)
    cap = {}
    ov = {}
    X = ib["X"]
    tot = float(np.sum(X ** 2)) + 1e-30
    for k in ks:
        V = ia["Vt"][:k]
        R = X - X @ V.T @ V
        cap[str(k)] = _num(1.0 - np.sum(R ** 2) / tot)
        s = np.linalg.svd(V @ ib["Vt"][:k].T, compute_uv=False)
        ov[str(k)] = _num(np.mean(s ** 2))
    diff = ib["mean_shape"] - ia["mean_shape"]
    return dict(
        b_captured_by_a_subspace=cap, subspace_overlap=ov,
        mean_shape_rms_db=dict(all=_num(np.sqrt(np.mean(diff ** 2))), low=_num(np.sqrt(np.mean(diff[:10] ** 2))),
                               mid=_num(np.sqrt(np.mean(diff[10:20] ** 2))), high=_num(np.sqrt(np.mean(diff[20:] ** 2)))),
    )


def _g(o, path):
    for p in path.split("."):
        if o is None:
            return None
        o = o.get(p) if isinstance(o, dict) else None
    return o


def highlights(a, b, cross):
    out = []

    def pair(path):
        x, y = _g(a, path), _g(b, path)
        return (x, y) if x is not None and y is not None else (None, None)

    x, y = pair("spectro_temporal.buzz_index")
    if x is not None and abs(y - x) > 0.002 and max(x, y) > 1.5 * min(x, y):
        hi, lo, who = (y, x, "B") if y > x else (x, y, "A")
        out.append("%s の方が『細かい帯域リップル x 12–50 Hz の速い揺れ』(金属感・ブザー感の目安) が %.1f 倍多い" % (who, hi / max(lo, 1e-9)))
    x, y = pair("spectro_temporal.fine_ripple_share")
    if x is not None and abs(x - y) > 0.05:
        out.append("微細リップル全体の割合: A %.1f%% / B %.1f%% （%s の方が包絡がギザギザ）" % (100 * x, 100 * y, "B" if y > x else "A"))
    x, y = pair("vertical.svd90")
    if x is not None and abs(x - y) >= 2:
        out.append("縦 SVD の 90%% モード数: A %d / B %d （多い方が声色の自由度が大きい／散らばっている）" % (x, y))
    x, y = pair("temporal.f0_semitone.bands.syllable.share")
    if x is not None and abs(x - y) > 0.10:
        out.append("F0 の音節帯 (4–12 Hz) シェア: A %.0f%% / B %.0f%% （%s の方が音節リズムのキレがある）" % (100 * x, 100 * y, "B" if y > x else "A"))
    x, y = pair("temporal.f0_semitone.bands.phrase.share")
    if x is not None and abs(x - y) > 0.10:
        out.append("F0 の句・アクセント帯 (0.5–4 Hz) シェア: A %.0f%% / B %.0f%%" % (100 * x, 100 * y))
    x, y = pair("vertical.tilt_db_per_band")
    if x is not None and abs(x - y) > 0.1:
        out.append("帯域傾斜: A %.2f / B %.2f dB/band （大きい=高域が残り明るい）" % (x, y))
    x, y = pair("static.f0_median_hz")
    if x is not None and x > 0 and y > 0 and abs(12 * math.log2(y / x)) > 1.0:
        out.append("F0 中央値: A %.0f Hz / B %.0f Hz （差 %.1f 半音）" % (x, y, 12 * math.log2(y / x)))
    x, y = pair("vertical.dct_smoothness")
    if x is not None and abs(x - y) > 0.03:
        out.append("包絡の滑らかさ(DCT): A %.3f / B %.3f （小さい方が包絡に細かい凹凸が多い／1.0 に近いほどなめらか）" % (x, y))
    if cross:
        o3 = _g(cross, "subspace_overlap.3")
        if o3 is not None and o3 < 0.5:
            out.append("縦の主成分 (上位3) の重なりが %.2f と小さく、声色の動き方の軸が別物" % o3)
    if not out:
        out.append("目立った差はありません（しきい値内）")
    return out


def compare_data(da, db, na, nb, active_db=35.0, full=False):
    ra, ia = analyze_data(da, na, active_db, full)
    rb, ib = analyze_data(db, nb, active_db, full)
    fa, fb_ = flatten(ra), flatten(rb)
    delta = {}
    for k in sorted(set(fa) & set(fb_)):
        if any(s in k for s in SKIP_DELTA):
            continue
        delta[k] = dict(a=_num(fa[k]), b=_num(fb_[k]), diff=_num(fb_[k] - fa[k]))
    cross = cross_section(ia, ib)
    return dict(tool="koe-fourier", tool_version=TOOL_VERSION, mode="compare", a=ra, b=rb, delta=delta,
                cross=cross, highlights=highlights(ra, rb, cross))


# ------------------------------------------------------------------ pretty printing (Japanese)
def _w(s):
    import unicodedata
    return sum(2 if unicodedata.east_asian_width(c) in "WF" else 1 for c in s)


def _pad(s, width):
    return s + " " * max(0, width - _w(s))


def _pct(x):
    return "   -  " if x is None else "%5.1f%%" % (100 * x)


def _f(x, fmt="%.2f"):
    return "-" if x is None else fmt % x


TRACK_JA = (("f0_semitone", "F0(半音)"), ("voiced_energy_db", "有声エネルギー"), ("unvoiced_energy_db", "無声(息)エネルギー"),
            ("tilt_db_per_band", "スペクトル傾斜"), ("spectral_centroid_hz", "スペクトル重心"), ("formant_centroid_hz", "フォルマント重心"))


def render_analysis(r) -> str:
    L = []
    h = r["header"]
    L.append("=== .koe フーリエ解析: %s ===" % r["file"])
    L.append("ヘッダ: KOE1 v%d / %d Hz / hop %d (%.1f フレーム/秒) / %d フレーム (%.2f 秒)%s"
             % (h["version"], h["sample_rate"], h["hop_samples"], h["frame_rate_hz"], h["n_frames"], h["duration_s"],
                " / v1 の息帯域を v2 相当へ換算" if h["upgraded_v1_air"] else ""))
    for w in r["warnings"]:
        L.append("注意: " + w)
    if r.get("masks") is None:
        return "\n".join(L)
    m, s = r["masks"], r["static"]
    L.append("アクティブ %d / 有声 %d / 有声かつアクティブ %d フレーム（ピーク -%.0f dB 以内を発話とみなす）"
             % (m["active_frames"], m["voiced_frames"], m["voiced_active_frames"], m["active_db_below_peak"]))
    L.append("F0 中央値 %s Hz / F0 揺れ σ %s 半音 / 微細 F0 残差 %s 半音 / 有声率 %s"
             % (_f(s["f0_median_hz"], "%.1f"), _f(s["f0_st_std"]), _f(s["f0_micro_rms_st"], "%.3f"), _pct(s["voiced_fraction"]).strip()))
    L.append("")
    L.append("--- ① 時間軸 1D-FFT: モジュレーション帯域シェア（合計100%） ---")
    L.append("%s %8s %8s %8s   %s" % (_pad("トラック", 24), "0.5-4Hz", "4-12Hz", "12-50Hz", "ピーク(1-20Hz)"))
    for key, ja in TRACK_JA:
        t = r["temporal"].get(key)
        if not t:
            L.append("%s  (走査できる連続区間なし)" % _pad(ja, 24))
            continue
        b = t["bands"]
        pk = "%s Hz (+%s dB)" % (_f(t["peak_hz"], "%.1f"), _f(t["peak_prominence_db"], "%.1f")) if t["peak_hz"] is not None else "-"
        L.append("%s %8s %8s %8s   %s" % (_pad(ja, 24), _pct(b["phrase"]["share"]), _pct(b["syllable"]["share"]), _pct(b["micro"]["share"]), pk))
    L.append("  0.5-4Hz=句・アクセント / 4-12Hz=音節・モーラ / 12-50Hz=微細(ビブラート・震え・ざらつき)")
    L.append("")
    L.append("--- ② 2D-FFT: 有声28帯域 (時間 x 帯域) の同時変調マップ ---")
    st = r["spectro_temporal"]
    if st and "dynamic_shares" in st:
        L.append("%s %9s %9s %9s   (列: 帯域軸の変調 粗い<0.10 / 中 / 細かい>=0.25 cycle/band)" % (_pad("時間変調", 12), _pad("粗い", 9), _pad("中", 9), _pad("細かい", 9)))
        for tn, ja in (("phrase", "0.5-4Hz"), ("syllable", "4-12Hz"), ("micro", "12-50Hz")):
            c = st["dynamic_shares"][tn]
            L.append("%-12s %9s %9s %9s" % (ja, _pct(c["coarse"]), _pct(c["mid"]), _pct(c["fine"])))
        L.append("粗い動き(滑らかな包絡の移動) %s / 微細リップル %s / ブザー指数(細かい x 12-50Hz) %s"
                 % (_pct(st["coarse_motion_share"]).strip(), _pct(st["fine_ripple_share"]).strip(), _pct(st["buzz_index"]).strip()))
        L.append("上昇/下降スイープ比 %s dB（+ は上昇優勢）/ 分離度 %s / 静的リップル(細かい) %s"
                 % (_f(st["rising_over_falling_db"], "%.1f"), _f(st["separability"]), _pct(st["static_fine_ripple_share"]).strip()))
    else:
        L.append("(解析できる有声ウィンドウなし)")
    L.append("")
    L.append("--- ③ 縦(帯域軸) SVD / DCT ---")
    v = r["vertical"]
    if v:
        L.append("SVD モード数 90/95/99%%: %d / %d / %d    実効ランク %s    参加率 %s"
                 % (v["svd90"], v["svd95"], v["svd99"], _f(v["effective_rank"]), _f(v["participation_ratio"])))
        d = v["dct_shares"]
        L.append("DCT ケプストラム 低(1-5) %s / 中(6-13) %s / 高(14-27) %s → 滑らかさ %s    帯域ざらつき %s dB"
                 % (_pct(d["q1_5"]).strip(), _pct(d["q6_13"]).strip(), _pct(d["q14_27"]).strip(), _f(v["dct_smoothness"], "%.3f"), _f(v["band_roughness_db"])))
        L.append("帯域傾斜 %s dB/band / 音量σ %s dB" % (_f(v["tilt_db_per_band"]), _f(v["level_std_db"])))
    else:
        L.append("(有声フレーム不足)")
    return "\n".join(L)


KEY_ROWS = (
    ("static.f0_median_hz", "F0 中央値 [Hz]", "%.1f"),
    ("static.f0_st_std", "F0 揺れ σ [半音]", "%.2f"),
    ("static.f0_micro_rms_st", "微細 F0 残差 [半音]", "%.3f"),
    ("temporal.f0_semitone.bands.phrase.share", "F0 句帯 0.5-4Hz シェア", "%.3f"),
    ("temporal.f0_semitone.bands.syllable.share", "F0 音節帯 4-12Hz シェア", "%.3f"),
    ("temporal.f0_semitone.bands.micro.share", "F0 微細帯 12-50Hz シェア", "%.3f"),
    ("temporal.voiced_energy_db.bands.syllable.share", "有声E 音節帯シェア", "%.3f"),
    ("temporal.unvoiced_energy_db.bands.syllable.share", "息E 音節帯シェア", "%.3f"),
    ("temporal.tilt_db_per_band.bands.micro.share", "傾斜 微細帯シェア", "%.3f"),
    ("spectro_temporal.coarse_motion_share", "2D 粗い動きシェア", "%.3f"),
    ("spectro_temporal.fine_ripple_share", "2D 微細リップルシェア", "%.3f"),
    ("spectro_temporal.buzz_index", "2D ブザー指数", "%.4f"),
    ("spectro_temporal.rising_over_falling_db", "2D 上昇/下降比 [dB]", "%.1f"),
    ("vertical.svd90", "縦 SVD90 モード数", "%.0f"),
    ("vertical.svd99", "縦 SVD99 モード数", "%.0f"),
    ("vertical.effective_rank", "縦 実効ランク", "%.2f"),
    ("vertical.dct_smoothness", "縦 DCT 滑らかさ", "%.3f"),
    ("vertical.tilt_db_per_band", "縦 傾斜 [dB/band]", "%.2f"),
    ("vertical.band_roughness_db", "縦 帯域ざらつき [dB]", "%.2f"),
    ("static.phase_circvar_mean", "H1-H8 位相の散らばり", "%.3f"),
    ("static.air_minus_voiced_db", "息 - 有声 [dB]", "%.1f"),
)


def render_compare(c) -> str:
    a, b = c["a"], c["b"]
    L = ["=== .koe 比較  A: %s   vs   B: %s ===" % (a["file"], b["file"]),
         "A: %.2f 秒 %d フレーム / B: %.2f 秒 %d フレーム" % (a["header"]["duration_s"], a["header"]["n_frames"], b["header"]["duration_s"], b["header"]["n_frames"]),
         "", "%s %12s %12s %12s" % (_pad("指標", 28), "A", "B", "B-A")]
    for path, ja, fmt in KEY_ROWS:
        x, y = _g(a, path), _g(b, path)
        if x is None and y is None:
            continue
        dd = (y - x) if (x is not None and y is not None) else None
        L.append("%s %12s %12s %12s" % (_pad(ja, 28), "-" if x is None else fmt % x, "-" if y is None else fmt % y,
                                           "-" if dd is None else (fmt % dd if "%.0f" not in fmt else "%+.0f" % dd)))
    cr = c["cross"]
    if cr:
        L.append("")
        L.append("縦サブスペース: 上位k軸で B の形がどれだけ A の軸で説明できるか")
        L.append("  " + "  ".join("k=%s:%s" % (k, _pct(v).strip()) for k, v in cr["b_captured_by_a_subspace"].items()))
        L.append("  主成分の重なり(1.0=同じ軸) " + "  ".join("k=%s:%s" % (k, _f(v)) for k, v in cr["subspace_overlap"].items()))
        m = cr["mean_shape_rms_db"]
        L.append("  平均スペクトル形状の差 全体 %s / 低域 %s / 中域 %s / 高域 %s dB RMS" % (_f(m["all"]), _f(m["low"]), _f(m["mid"]), _f(m["high"])))
    L.append("")
    L.append("--- 見どころ ---")
    for h in c["highlights"]:
        L.append(" ・" + h)
    return "\n".join(L)


# ------------------------------------------------------------------ CLI
def _clean(o):
    if isinstance(o, dict):
        return {str(k): _clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_clean(v) for v in o]
    if isinstance(o, (np.floating, float)):
        return _num(o)
    if isinstance(o, np.integer):
        return int(o)
    if isinstance(o, np.bool_):
        return bool(o)
    return o


def _dump(obj, path):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(_clean(obj), fh, ensure_ascii=False, indent=1, allow_nan=False)
        fh.write("\n")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="koe_fft.py", description=".koe を直接フーリエ解析 / 比較する CLI")
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("analyze", "compare"):
        p = sub.add_parser(name)
        if name == "analyze":
            p.add_argument("koe")
        else:
            p.add_argument("koe_a")
            p.add_argument("koe_b")
        p.add_argument("--json", metavar="OUT.json", help="結果を JSON で書き出す")
        p.add_argument("--full", action="store_true", help="PSD 曲線・2D マップも JSON に含める")
        p.add_argument("--active-db", type=float, default=35.0, help="ピークからこの dB 以内を発話フレームとみなす（既定 35）")
        p.add_argument("--raw-air", action="store_true", help="v1 の息帯域を v2 相当へ換算しない")
    args = ap.parse_args(argv)
    try:
        if args.cmd == "analyze":
            d = read_koe(args.koe, not args.raw_air)
            res, _ = analyze_data(d, None, args.active_db, args.full)
            print(render_analysis(res))
            if args.json:
                _dump(res, args.json)
                print("\nJSON を書き出しました: %s" % args.json)
        else:
            da = read_koe(args.koe_a, not args.raw_air)
            db = read_koe(args.koe_b, not args.raw_air)
            if abs(da["fs"] - db["fs"]) > 1e-6:
                print("注意: フレームレートが異なります (A %.2f / B %.2f fps)。比較は参考値です。" % (da["fs"], db["fs"]), file=sys.stderr)
            c = compare_data(da, db, os.path.basename(args.koe_a), os.path.basename(args.koe_b), args.active_db, args.full)
            print(render_compare(c))
            if args.json:
                _dump(c, args.json)
                print("\nJSON を書き出しました: %s" % args.json)
    except (KoeError, OSError) as e:
        print("エラー: %s" % e, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
