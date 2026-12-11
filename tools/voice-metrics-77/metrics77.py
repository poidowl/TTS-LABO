"""metrics77.py — 77-metric voice analyzer core (numpy + scipy only).

7 domains:
  1 声源 (glottal / voice source)     2 音程 (pitch / F0)
  3 声道・帯域 (vocal tract, formants, band balance)
  4 倍音/ノイズ境界・透明度 (harmonic-noise crossover)
  5 子音・アタック (consonants & attacks)
  6 時間リズム・微細ダイナミクス (temporal rhythm)
  7 .koe 空間 (.koe space; needs a .koe file)

All analysis runs at 48 kHz mono, 40 ms Hann frames, 10 ms hop.
Long recordings are processed in 60 s chunks and pooled.
"""
import struct
import wave
import numpy as np
from scipy.signal import resample_poly, butter, sosfiltfilt, welch, find_peaks
from scipy.optimize import brentq
from scipy.fft import dct

SR = 48000; HOP = 480; WIN = 1920; NFFT = 8192; EPS = 1e-12
CHUNK_SEC = 60

# ---------------------------------------------------------------- metric registry
# key, unit, domain, Japanese name, what an out-of-band value tends to sound like
METRICS = [
    ('H1_H2', 'dB', 1, 'H1−H2（生）', '低い=声門が硬く閉じた押し声・金属感'),
    ('H1c_H2c', 'dB', 1, 'H1*−H2*（フォルマント補正）', '低すぎ=プレス声 / 高すぎ=息漏れ過多'),
    ('H1_A3', 'dB', 1, 'H1−A3（生）', '小さい=高域が近く鋭い声'),
    ('H1c_A3c', 'dB', 1, 'H1*−A3*（補正）', '負=高域倍音が強すぎ'),
    ('Rd', '-', 1, 'LF Rd（H1*−H2* / H1*−A3* 推定の平均）', '<0.7 で張り詰めた声'),
    ('OQ', '-', 1, '開放率 OQ（LF, Rd換算）', '低い=硬い'),
    ('Ta_ms', 'ms', 1, 'リターン相 Ta（LF, Rd換算）', '短すぎ=高域ギラつき'),
    ('tilt_0.2-1.5k', 'dB/oct', 1, '傾斜 0.2–1.5 kHz', '正=低域が痩せた軽い声'),
    ('tilt_1.5-4k', 'dB/oct', 1, '傾斜 1.5–4 kHz', '緩い=明るく硬い'),
    ('tilt_4-8k', 'dB/oct', 1, '傾斜 4–8 kHz', '緩い=シャリつき'),
    ('tilt_0.2-8k', 'dB/oct', 1, '全体傾斜 0.2–8 kHz', '平坦=金属シンセ'),
    ('HNR_ac', 'dB', 1, 'HNR（全帯域自己相関）', '低い=濁り・ガラつき'),
    ('HNR_native', 'dB', 1, 'HNR（純JS有声HNRメータ, −18 dBFS揃え）', '低い=濁り'),
    ('HNR_0-1.5k', 'dB', 1, '帯域HNR 0–1.5 kHz', '低い=芯がぼやける'),
    ('HNR_1.5-4k', 'dB', 1, '帯域HNR 1.5–4 kHz', '高すぎ=ブザー的'),
    ('HNR_4-8k', 'dB', 1, '帯域HNR 4–8 kHz', '正=金属クシ'),
    ('CPP', 'dB', 1, 'CPP（ケプストラムピーク卓立度）', '高すぎ=倍音整列しすぎ（合成臭）'),
    ('jitter_pct_core', '%', 1, 'ジッタ（母音コア）', '大きい=震え'),
    ('jitter_pct_edge', '%', 1, 'ジッタ（立上り/語尾）', '小さい=機械的な入り/切れ'),
    ('shimmer_dB_core', 'dB', 1, 'シマー（母音コア）', '大きい=ガサつき'),
    ('shimmer_dB_edge', 'dB', 1, 'シマー（立上り/語尾）', '小さい=ぶつ切り'),
    ('f0_med', 'Hz', 2, 'F0 中央値', '基準ピッチ'),
    ('f0_iqr_st', 'st', 2, 'F0 IQR', '狭い=棒読み / 広い=芝居がかる'),
    ('f0_p10_p90_st', 'st', 2, 'F0 p10–p90 幅', '狭い=棒読み / 広い=芝居がかる'),
    ('declination_st_per_s', 'st/s', 2, 'フレーズ内下降率', '急=ため息 / 無=棒読み'),
    ('final_minus_initial_st', 'st', 2, 'フレーズ末−頭 F0差', '語尾下げの量'),
    ('flutter50_st_core', 'st', 2, '50 ms微揺れ（コア）', '大きい=ビブラート過多'),
    ('flutter50_st_edge', 'st', 2, '50 ms微揺れ（エッジ）', 'エッジは少し大きめが自然'),
    ('drift_0.5-4Hz_rms_st', 'st', 2, 'ゆっくり揺れ 0.5–4 Hz RMS', '小さい=平板'),
    ('f0_loud_corr', 'r', 2, 'F0–音量相関', '高い=力んだ機械的強調'),
    ('F1_med', 'Hz', 3, 'F1 中央値（LPC）', '発話内容依存'),
    ('F2_med', 'Hz', 3, 'F2 中央値', '発話内容依存'),
    ('F3_med', 'Hz', 3, 'F3 中央値', '発話内容依存'),
    ('F4_med', 'Hz', 3, 'F4 中央値', '声道長の目安'),
    ('F5_med', 'Hz', 3, 'F5 中央値', '声道長の目安'),
    ('B1_med', 'Hz', 3, 'B1 帯域幅', '狭い=鼻にかかった鋭さ'),
    ('B2_med', 'Hz', 3, 'B2 帯域幅', '—'),
    ('B3_med', 'Hz', 3, 'B3 帯域幅', '狭い=高域リンギング'),
    ('B4_med', 'Hz', 3, 'B4 帯域幅', '—'),
    ('VTL_dF_cm', 'cm', 3, '声道長（ΔF法）', '体格の印象'),
    ('formant_contrast_detrended_dB', 'dB', 3, '傾斜除去フォルマント山谷差', '小さい=こもり・平板'),
    ('band_vowel_0.1-0.5k', 'dB', 3, '母音 0.1–0.5 kHz（0.5–1.5k比）', '負=芯の無い軽い声'),
    ('band_vowel_1.5-3.5k', 'dB', 3, '母音 1.5–3.5 kHz', '高い=キンキン'),
    ('band_vowel_3.5-5.5k', 'dB', 3, '母音 3.5–5.5 kHz', '高い=硬い'),
    ('band_vowel_5.5-8k', 'dB', 3, '母音 5.5–8 kHz', '高い=ギラつき'),
    ('band_vowel_8-12k', 'dB', 3, '母音 8–12 kHz', '高い=シャリ'),
    ('band_cons_5.5-8k', 'dB', 3, '子音 5.5–8 kHz（0.5–1.5k比）', '子音の明るさ'),
    ('xover_0.5_Hz', 'Hz', 4, 'シルク境界 周期ロック<0.5', '高い=全帯域ブザー（金属）'),
    ('xover_0.3_Hz', 'Hz', 4, 'シルク境界 周期ロック<0.3', '高い=硬い高域'),
    ('HIR_2-4k', 'dB', 4, '倍音/谷比 2–4 kHz', '高い=クシ状の金属感'),
    ('HIR_4-8k', 'dB', 4, '倍音/谷比 4–8 kHz', '高い=金属'),
    ('CV_ratio_dB', 'dB', 5, '子音/母音エネルギー比', '高い=子音が刺さる'),
    ('fric_s_type_centroid_Hz', 'Hz', 5, 's型摩擦 重心', '低い=こもった歯擦音'),
    ('fric_s_type_level_rel_vowel_dB', 'dB', 5, 's型摩擦 レベル（母音比）', '高い=歯擦音が痛い'),
    ('fric_sh_type_centroid_Hz', 'Hz', 5, 'sh型摩擦 重心', '—'),
    ('fric_sh_type_level_rel_vowel_dB', 'dB', 5, 'sh型摩擦 レベル（母音比）', '高い=摩擦が強すぎ'),
    ('onset_slope_full', 'dB/10ms', 5, '立上り勾配（全帯域）', '大きい=パチッと硬い'),
    ('onset_slope_hf', 'dB/10ms', 5, '立上り勾配（3.5–8 kHz）', '大きい=チクッと刺さる'),
    ('attack_ramp_ms_full', 'ms', 5, 'アタック時間（−20→−3 dB, 全帯域）', '短い=硬い'),
    ('attack_ramp_ms_hf', 'ms', 5, 'アタック時間（3.5–8 kHz）', '短い=刺さる'),
    ('inspect_ripples_per_ms', '/ms', 5, 'TTS-LABO --inspect リップル密度', '高い=ザラつき'),
    ('inspect_curv', '-', 5, 'TTS-LABO --inspect 曲率', '高い=ギザギザ'),
    ('artic_rate_syl_per_s', '/s', 6, '包絡ピーク率（音節核の近似）', '高い=せかせか'),
    ('mod_0.5-4Hz', 'share', 6, '変調 0.5–4 Hz 比率', '低い=ぶつ切れ'),
    ('mod_4-12Hz', 'share', 6, '変調 4–12 Hz 比率', '高い=パタパタ'),
    ('mod_12-50Hz', 'share', 6, '変調 12–50 Hz 比率', '高い=ガサつき'),
    ('syl_dip_dB_full', 'dB', 6, '音節間ディップ深さ', '深い=スタッカート'),
    ('attack_ms_phrase', 'ms', 6, 'フレーズ立上り（−6 dB到達）', '—'),
    ('release_ms_phrase', 'ms', 6, 'フレーズ減衰（−6 dB以降の尾）', '短い=ブツ切れ'),
    ('dyn_range_active_p95_p10_dB', 'dB', 6, '発話ダイナミックレンジ', '狭い=平板'),
    ('pause_floor_rel_speech_p95_dB', 'dB', 6, 'ポーズ床（発話p95比）', '−100 dB級=デジタル無音で不自然'),
    ('koe_svd90', 'modes', 7, '.koe 縦SVD 90%モード数', '少ない=単調な音色'),
    ('koe_dct_q14_27_pct', '%', 7, '.koe DCT高次 q14–27', '高い=包絡がギザつく'),
    ('koe_phase_circvar', '-', 7, '.koe 位相散らばり', '低い=位相固定（ブザー）'),
    ('koe_dphase', 'rad', 7, '.koe フレーム間位相変化', '小さい=位相が凍る'),
    ('koe_breath_core_dB', 'dB', 7, '.koe 息 air−voiced（コア）', '低い=息のない人工声'),
    ('koe_breath_edge_dB', 'dB', 7, '.koe 息（エッジ）', '高すぎ=息漏れ'),
]
METRIC_KEYS = [m[0] for m in METRICS]
DOMAINS = {1: '声源 Glottal/Voice Source', 2: '音程 Pitch/F0', 3: '声道・帯域 Vocal Tract/Formants',
           4: '倍音/ノイズ境界 Harmonic-Noise Crossover', 5: '子音・アタック Consonants/Attacks',
           6: '時間リズム Temporal Rhythm/Micro-Dynamics', 7: '.koe 空間 .koe Space'}
assert len(METRICS) == 77

# ---------------------------------------------------------------- WAV I/O
def read_wav_any(path):
    """Read PCM 8/16/24/32-bit or 32/64-bit float WAV (incl. EXTENSIBLE). Returns (float32 mono, sr)."""
    b = open(path, 'rb').read()
    if b[:4] != b'RIFF' or b[8:12] != b'WAVE':
        raise ValueError(f'not a RIFF/WAVE file: {path}')
    o = 12; fmt = None; data = None
    while o + 8 <= len(b):
        cid = b[o:o + 4]; sz = struct.unpack_from('<I', b, o + 4)[0]
        if cid == b'fmt ':
            tag, ch, sr, _, _, bits = struct.unpack_from('<HHIIHH', b, o + 8)
            if tag == 0xFFFE and sz >= 40:
                tag = struct.unpack_from('<H', b, o + 8 + 24)[0]
            fmt = (tag, ch, sr, bits)
        elif cid == b'data':
            data = b[o + 8:o + 8 + sz]
        o += 8 + sz + (sz & 1)
    if fmt is None or data is None:
        raise ValueError('WAV without fmt/data chunk')
    tag, ch, sr, bits = fmt; bps = bits // 8
    n = len(data) // (bps * ch); data = data[:n * bps * ch]
    if tag == 3:
        x = np.frombuffer(data, '<f4' if bits == 32 else '<f8').astype(np.float64)
    elif tag == 1:
        if bits == 8:
            x = (np.frombuffer(data, np.uint8).astype(np.float64) - 128) / 128
        elif bits == 16:
            x = np.frombuffer(data, '<i2') / 32768.0
        elif bits == 24:
            u = np.frombuffer(data, np.uint8).reshape(-1, 3).astype(np.int32)
            v = u[:, 0] | (u[:, 1] << 8) | (u[:, 2] << 16); v = np.where(v >= 1 << 23, v - (1 << 24), v)
            x = v / float(1 << 23)
        elif bits == 32:
            x = np.frombuffer(data, '<i4') / float(1 << 31)
        else:
            raise ValueError(f'unsupported PCM bit depth {bits}')
    else:
        raise ValueError(f'unsupported WAV format tag {tag}')
    if ch > 1:
        x = x.reshape(-1, ch).mean(1)
    return x.astype(np.float32), sr

def load(path):
    """Load any WAV → 48 kHz mono float32."""
    x, sr = read_wav_any(path)
    if sr != SR:
        g = np.gcd(SR, sr); x = resample_poly(x, SR // g, sr // g).astype(np.float32)
    return x, sr

def write_wav16(path, x, sr=SR):
    y = np.clip(np.asarray(x, np.float64), -1, 1)
    w = wave.open(path, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
    w.writeframes((y * 32767).astype('<i2').tobytes()); w.close()

# ---------------------------------------------------------------- LF glottal model (Fant 1995)
def lf_params(Rd):
    Ra = (-1 + 4.8 * Rd) / 100; Rk = (22.4 + 11.8 * Rd) / 100; Rg = Rk / (4 * (0.11 * Rd / (0.5 + 1.2 * Rk) - Ra))
    Tp = 1 / (2 * Rg); Te = Tp * (1 + Rk)
    return dict(Ra=Ra, Rk=Rk, Rg=Rg, Tp=Tp, Te=Te, OQ=Te, Ta=Ra)

def _lf_harm(Rd, K=80, N=8192):
    p = lf_params(Rd); Tp, Te, Ta = p['Tp'], p['Te'], p['Ta']; D = 1 - Te; wg = np.pi / Tp
    eps = brentq(lambda e: e * Ta - 1 + np.exp(-e * D), 0.5 / Ta, 1000 / Ta) if Ta < D else 1 / Ta
    def area(a):
        E0 = -1 / (np.exp(a * Te) * np.sin(wg * Te))
        op = E0 * (np.exp(a * Te) * (a * np.sin(wg * Te) - wg * np.cos(wg * Te)) + wg) / (a * a + wg * wg)
        rt = -(1 / (eps * Ta)) * ((1 - np.exp(-eps * D)) / eps - D * np.exp(-eps * D))
        return op + rt
    gs = np.linspace(-20, 400, 4201); v = np.array([area(a) for a in gs])
    i = np.where(np.sign(v[:-1]) != np.sign(v[1:]))[0][0]
    a = brentq(area, gs[i], gs[i + 1]); E0 = -1 / (np.exp(a * Te) * np.sin(wg * Te))
    t = np.arange(N) / N
    e = np.where(t <= Te, E0 * np.exp(a * t) * np.sin(wg * t), -(1 / (eps * Ta)) * (np.exp(-eps * (t - Te)) - np.exp(-eps * D)))
    return 20 * np.log10(np.abs(np.fft.rfft(e))[1:K + 1] + 1e-12)

_LF = {}
def _lf_table():
    if not _LF:
        RD = np.round(np.arange(0.3, 2.71, 0.02), 3)
        TAB = np.array([_lf_harm(r) for r in RD]); _LF.update(RD=RD, TAB=TAB, H12=TAB[:, 0] - TAB[:, 1])
    return _LF

def rd_from_h12(v):
    L = _lf_table(); o = np.argsort(L['H12'])
    return np.interp(v, L['H12'][o], L['RD'][o], left=np.nan, right=np.nan)

def rd_from_h1ak(v, k):
    L = _lf_table(); out = np.full(len(v), np.nan)
    for kk in np.unique(k[~np.isnan(k)]).astype(int):
        if kk < 2 or kk > 80: continue
        m = k == kk; col = L['TAB'][:, 0] - L['TAB'][:, kk - 1]; o = np.argsort(col)
        out[m] = np.interp(v[m], col[o], L['RD'][o], left=np.nan, right=np.nan)
    return out

# ---------------------------------------------------------------- frame analysis
NB = [(c / 2 ** (1 / 6), c * 2 ** (1 / 6), c) for c in [500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000]]
NBC = np.array([c for _, _, c in NB], float)
HB = [(70, 1500), (1500, 4000), (4000, 8000)]
PBANDS = NB + [(a, b, None) for a, b in HB]
SIX = np.array([100 * 2 ** (k / 6) for k in range(45)])
CB = {'0.1-0.5k': (100, 500), '0.5-1.5k': (500, 1500), '1.5-3.5k': (1500, 3500), '3.5-5.5k': (3500, 5500), '5.5-8k': (5500, 8000), '8-12k': (8000, 12000)}
FQ = np.fft.rfftfreq(NFFT, 1 / SR); DF = FQ[1]

def fr(x, starts, L):
    idx = np.asarray(starts, int)[:, None] + np.arange(L)[None, :]
    return x[np.clip(idx, 0, len(x) - 1)]

def yin16(x16, centers16):
    W = 640; tmax = 228; tmin = 20; L = W + tmax
    X = fr(x16, (centers16 - W // 2).astype(int), L).astype(np.float64); X -= X.mean(1, keepdims=True)
    N = 2048; A = np.fft.rfft(X[:, :W], N); B = np.fft.rfft(X, N); c = np.fft.irfft(np.conj(A) * B, N)[:, :tmax + 1]
    cs = np.concatenate([np.zeros((len(X), 1)), np.cumsum(X ** 2, 1)], 1)
    e0 = cs[:, W][:, None]; et = cs[:, W:W + tmax + 1] - cs[:, 0:tmax + 1]
    d = e0 + et - 2 * c; d[:, 0] = 0
    cm = np.cumsum(d[:, 1:], 1); dn = np.ones_like(d); dn[:, 1:] = d[:, 1:] * np.arange(1, tmax + 1) / np.maximum(cm, EPS)
    seg = dn[:, tmin:]; below = seg < 0.15; has = below.any(1)
    k = np.where(has, below.argmax(1), seg.argmin(1)); ar = np.arange(len(k))
    for _ in range(40):
        nxt = np.minimum(k + 1, seg.shape[1] - 1); m = has & (seg[ar, nxt] < seg[ar, k])
        if not m.any(): break
        k = np.where(m, nxt, k)
    kk = np.clip(k, 1, seg.shape[1] - 2)
    a, b, cc = seg[ar, kk - 1], seg[ar, kk], seg[ar, kk + 1]; den = a - 2 * b + cc
    off = np.where(np.abs(den) > EPS, 0.5 * (a - cc) / np.where(np.abs(den) > EPS, den, 1), 0)
    return (kk + tmin + np.clip(off, -1, 1)) * 3.0, seg[ar, k]

def levinson(R, p):
    n = R.shape[0]; a = np.zeros((n, p + 1)); a[:, 0] = 1; E = R[:, 0].copy()
    for i in range(1, p + 1):
        k = -(R[:, i] + (a[:, 1:i] * R[:, i - 1:0:-1]).sum(1)) / np.maximum(E, EPS)
        an = a.copy(); an[:, i] = k; an[:, 1:i] = a[:, 1:i] + k[:, None] * a[:, i - 1:0:-1]
        a = an; E = E * (1 - k ** 2)
    return a

def formants(x11, c11, order=12, fs=11000):
    W = 275; F = np.full((len(c11), 5), np.nan); B = np.full((len(c11), 5), np.nan)
    if len(c11) == 0: return F, B
    X = fr(x11, (c11 - W // 2).astype(int), W).astype(np.float64)
    X = np.concatenate([X[:, :1], X[:, 1:] - 0.97 * X[:, :-1]], 1) * np.hamming(W)
    R = np.array([(X[:, :W - k] * X[:, k:]).sum(1) for k in range(order + 1)]).T; R[:, 0] = R[:, 0] * (1 + 1e-9) + EPS
    a = levinson(R, order)
    C = np.zeros((len(a), order, order)); C[:, 0, :] = -a[:, 1:]; C[:, 1:, :-1] = np.eye(order - 1)
    r = np.linalg.eigvals(C)
    ang = np.angle(r) * fs / (2 * np.pi); bw = -np.log(np.abs(r) + EPS) * fs / np.pi
    for i in range(len(a)):
        m = (ang[i] > 150) & (ang[i] < fs / 2 - 150) & (bw[i] < 700)
        fi = ang[i][m]; bi = bw[i][m]; o = np.argsort(fi); fi = fi[o][:5]; bi = bi[o][:5]
        F[i, :len(fi)] = fi; B[i, :len(bi)] = bi
    return F, B

def _runs(m):
    out = []; s = None
    for i, v in enumerate(m):
        if v and s is None: s = i
        if (not v) and s is not None: out.append((s, i)); s = None
    if s is not None: out.append((s, len(m)))
    return out

def analyze_frames(x):
    """Frame-level tables for one ≤60 s chunk of 48 kHz mono audio."""
    if len(x) < WIN + HOP:
        x = np.concatenate([x, np.zeros(WIN + HOP - len(x), np.float32)])
    n = (len(x) - WIN) // HOP + 1; T = {}
    cen = np.arange(n) * HOP + WIN // 2
    X = fr(x, cen - WIN // 2, WIN).astype(np.float64)
    lev = 10 * np.log10((X ** 2).mean(1) + EPS); T['lev'] = lev
    x16 = resample_poly(x, 1, 3); per, ap = yin16(x16, cen / 3.0); T['ap'] = ap
    p95 = np.percentile(lev, 95); act = (lev > p95 - 35) & (lev > -75); T['act'] = act
    voiced = act & (ap < 0.25) & (per > SR / 800) & (per < SR / 75)
    f0 = np.where(voiced, SR / per, 0.0)
    lf = np.where(voiced, np.log2(np.maximum(f0, 1)), np.nan)
    for _ in range(2):  # octave correction against running median
        for i in np.where(voiced)[0]:
            nb = lf[max(0, i - 10):i + 11]; nb = nb[~np.isnan(nb)]
            if len(nb) >= 5:
                m = np.median(nb)
                if lf[i] - m > 0.75: lf[i] -= 1
                elif m - lf[i] > 0.75: lf[i] += 1
    f0 = np.where(voiced, 2 ** np.nan_to_num(lf), 0.0); T['f0'] = f0; T['voiced'] = voiced
    vi = np.where(voiced)[0]; st = cen - WIN // 2
    T0 = np.where(voiced, SR / np.maximum(f0, 1), 0); lag0 = np.round(T0[vi]).astype(int)
    X0v = fr(x, st[vi], WIN).astype(np.float64); e0v = (X0v ** 2).sum(1)
    cc = []
    for d in range(-3, 4):
        X1 = fr(x, st[vi] + lag0 + d, WIN).astype(np.float64)
        cc.append((X0v * X1).sum(1) / np.sqrt(e0v * (X1 ** 2).sum(1) + EPS))
    cc = np.array(cc).reshape(7, len(vi))
    lagr = lag0 + (cc.argmax(0) if len(vi) else 0) - 3
    T['r_wide'] = np.full(n, np.nan)
    if len(vi): T['r_wide'][vi] = np.clip(cc.max(0), 1e-3, 0.999)
    sub = vi[::2]; lsub = lagr[::2] if len(vi) else lagr
    P = np.full((n, len(PBANDS)), np.nan)
    if len(sub):
        for bi, (lo, hi, _) in enumerate(PBANDS):
            sos = butter(4, [lo / (SR / 2), min(hi, SR / 2 * 0.98) / (SR / 2)], 'band', output='sos')
            xb = sosfiltfilt(sos, x).astype(np.float32)
            X0 = fr(xb, st[sub], WIN).astype(np.float64); e0 = (X0 ** 2).sum(1); best = np.full(len(sub), -1.0)
            for d in range(-2, 3):
                X1 = fr(xb, st[sub] + lsub + d, WIN).astype(np.float64)
                best = np.maximum(best, (X0 * X1).sum(1) / np.sqrt(e0 * (X1 ** 2).sum(1) + EPS))
            P[sub, bi] = np.clip(best, 1e-3, 0.999)
    T['per'] = P
    ai = np.where(act)[0]; win = np.hanning(WIN); f = FQ
    bandP = np.full((n, len(SIX)), np.nan, np.float32); cbP = np.full((n, len(CB)), np.nan, np.float32)
    H = {k: np.full(n, np.nan) for k in ['H1', 'H2', 'A1', 'A2', 'A3', 'H1c', 'H2c', 'A1c', 'A2c', 'A3c', 'k3', 'HIR24', 'HIR48', 'CPP', 'envctr', 'cent', 'pkf', 'pkflat']}
    F11 = np.full((n, 5), np.nan); B11 = np.full((n, 5), np.nan)
    x11 = resample_poly(x, 11, 48)
    Fv, Bv = formants(x11, cen[vi] * 11 / 48); F11[vi] = Fv; B11[vi] = Bv
    lo6 = SIX / 2 ** (1 / 12); hi6 = SIX * 2 ** (1 / 12)
    bidx = [(f >= a) & (f < b) for a, b in zip(lo6, hi6)]
    cidx = [(f >= a) & (f < b) for a, b in CB.values()]
    m5 = f <= 5000; dq = 1 / (2 * f[m5][-1])
    lo_q = int(np.ceil((1 / 800) / dq)); hi_q = int((1 / 75) / dq); l2 = int(0.001 / dq)
    Xq = np.vstack([np.arange(l2, hi_q + 1), np.ones(hi_q + 1 - l2)]).T
    mb = (f >= 200) & (f <= 4500); lfm = np.log2(f[mb]); Xe = np.vstack([lfm, np.ones_like(lfm)]).T; Lc = int(0.002 * SR)
    dB = lambda v: 10 * np.log10(v + EPS)
    for s0 in range(0, len(ai), 1500):
        ii = ai[s0:s0 + 1500]
        S = np.abs(np.fft.rfft(X[ii] * win, NFFT)) ** 2
        for k, m in enumerate(bidx): bandP[ii, k] = S[:, m].mean(1) if m.any() else np.nan
        for k, m in enumerate(cidx): cbP[ii, k] = S[:, m].sum(1)
        hf = (f >= 1000) & (f <= 12000); Sh = S[:, hf]; fh = f[hf]
        H['cent'][ii] = (Sh * fh).sum(1) / (Sh.sum(1) + EPS)
        g6 = (SIX >= 1500) & (SIX <= 12000); bpd = 10 * np.log10(bandP[ii][:, g6] + EPS)
        H['pkf'][ii] = SIX[g6][bpd.argmax(1)]; H['pkflat'][ii] = bpd.max(1) - bpd.mean(1)
        isv = voiced[ii]; vv = ii[isv]
        if len(vv) == 0: continue
        Sv = S[isv]; f0v = f0[vv]; rows = np.arange(len(vv))
        def harm(freq):
            w = np.maximum(1, np.round(0.15 * f0v / DF)).astype(int); c = np.round(freq / DF).astype(int)
            o = np.arange(-30, 31); idx = np.clip(c[:, None] + o[None, :], 0, len(f) - 1); msk = np.abs(o)[None, :] <= w[:, None]
            return np.where(msk, Sv[rows[:, None], idx], 0).max(1)
        h1 = harm(f0v); h2 = harm(2 * f0v); Fm = F11[vv]; Bm = B11[vv]
        kf = lambda Fi: np.maximum(1, np.round(np.nan_to_num(Fi, nan=1000) / f0v))
        k1, k2, k3 = kf(Fm[:, 0]), kf(Fm[:, 1]), kf(Fm[:, 2])
        a1, a2, a3 = harm(k1 * f0v), harm(k2 * f0v), harm(k3 * f0v)
        H['H1'][vv] = dB(h1); H['H2'][vv] = dB(h2); H['A1'][vv] = dB(a1); H['A2'][vv] = dB(a2); H['A3'][vv] = dB(a3); H['k3'][vv] = k3
        def corr(freq, nf):  # Iseli–Alwan formant correction
            tot = 0
            for i in range(nf):
                Fi = Fm[:, i]; Bi = Bm[:, i]; rr = np.exp(-np.pi * Bi / SR); wi = 2 * np.pi * Fi / SR; w = 2 * np.pi * freq / SR
                num = (1 - 2 * rr * np.cos(wi) + rr ** 2) ** 2; den = (1 - 2 * rr * np.cos(w + wi) + rr ** 2) * (1 - 2 * rr * np.cos(w - wi) + rr ** 2)
                tot = tot + 10 * np.log10(num / den)
            return tot
        H['H1c'][vv] = dB(h1) - corr(f0v, 2); H['H2c'][vv] = dB(h2) - corr(2 * f0v, 2)
        H['A1c'][vv] = dB(a1) - corr(k1 * f0v, 2); H['A2c'][vv] = dB(a2) - corr(k2 * f0v, 2); H['A3c'][vv] = dB(a3) - corr(k3 * f0v, 3)
        for key, (lo, hi) in [('HIR24', (2000, 4000)), ('HIR48', (4000, 8000))]:
            K = int(hi / 60) + 2; ks = np.arange(1, K + 1)[None, :]
            fh_ = ks * f0v[:, None]; fm_ = (ks + 0.5) * f0v[:, None]; ok = (fh_ >= lo) & (fh_ < hi)
            w = np.maximum(1, np.round(0.2 * f0v / DF)).astype(int); o = np.arange(-35, 36)
            def gsum(q):
                c = np.round(q / DF).astype(int); idx = np.clip(c[:, :, None] + o[None, None, :], 0, len(f) - 1)
                msk = np.abs(o)[None, None, :] <= w[:, None, None]
                return np.where(msk, Sv[rows[:, None, None], idx], 0).sum(2)
            H[key][vv] = 10 * np.log10(((gsum(fh_) * ok).sum(1) + EPS) / ((gsum(fm_) * ok).sum(1) + EPS))
        ce = np.fft.irfft(10 * np.log10(Sv[:, m5] + EPS), axis=1)  # CPP
        kk = ce[:, lo_q:hi_q + 1].argmax(1) + lo_q
        coef = np.linalg.lstsq(Xq, ce[:, l2:hi_q + 1].T, rcond=None)[0]
        H['CPP'][vv] = ce[rows, kk] - (coef[0] * kk + coef[1])
        c2 = np.fft.irfft(10 * np.log10(Sv + EPS), axis=1); c2[:, Lc:-Lc + 1] = 0  # tilt-removed envelope contrast
        env = np.fft.rfft(c2, axis=1).real[:, mb]
        ce2 = np.linalg.lstsq(Xe, env.T, rcond=None)[0]; rs = env - (lfm[None, :] * ce2[0][:, None] + ce2[1][:, None])
        H['envctr'][vv] = np.percentile(rs, 95, axis=1) - np.percentile(rs, 5, axis=1)
    T.update(H); T['bandP'] = bandP; T['cbP'] = cbP; T['F'] = F11; T['B'] = B11
    W10 = 480; H5 = 240; m = max(1, (len(x) - W10) // H5 + 1)  # 5 ms envelopes
    T['env_full'] = 10 * np.log10((fr(x, np.arange(m) * H5, W10).astype(np.float64) ** 2).mean(1) + EPS)
    xh = sosfiltfilt(butter(4, [3500 / (SR / 2), 8000 / (SR / 2)], 'band', output='sos'), x)
    T['env_hf'] = 10 * np.log10((fr(xh, np.arange(m) * H5, W10) ** 2).mean(1) + EPS)
    xs = sosfiltfilt(butter(2, [300 / (SR / 2), 2500 / (SR / 2)], 'band', output='sos'), x)
    T['env_syl'] = 10 * np.log10((fr(xs, np.arange(m) * H5, W10) ** 2).mean(1) + EPS)
    xl = sosfiltfilt(butter(4, 1800 / (SR / 2), output='sos'), x)  # cycle marks for jitter/shimmer
    cyc = []
    for a, b in _runs(voiced):
        if b - a < 6: continue
        t = int(cen[a]); tend = cen[b - 1]
        while t < tend:
            k = min(max(int((t - WIN // 2) / HOP), a), b - 1)
            if f0[k] <= 0: break
            Tn = SR / f0[k]; Ti = int(round(Tn)); lo = int(0.8 * Tn); hi = int(1.25 * Tn)
            if t + hi + Ti >= len(xl): break
            tmp = xl[t:t + Ti]; c = np.correlate(xl[t + lo:t + hi + Ti], tmp, 'valid'); j = int(c.argmax())
            off = 0.0
            if 0 < j < len(c) - 1:
                den = c[j - 1] - 2 * c[j] + c[j + 1]; off = 0.5 * (c[j - 1] - c[j + 1]) / den if den != 0 else 0.0
            cyc.append((t, lo + j + off, float(tmp.max() - tmp.min()), a, b)); t = t + lo + j
    T['cyc'] = np.array(cyc) if cyc else np.zeros((0, 5))
    T['n'] = n; T['dur'] = len(x) / SR
    return _prep(T)

def _prep(T):
    n = T['n']; v = T['voiced']; core = np.zeros(n, bool); edge = np.zeros(n, bool)
    for a, b in _runs(v):
        if b - a >= 12: edge[a:a + 6] = True; edge[b - 6:b] = True; core[a + 6:b - 6] = True
        else: edge[a:b] = True
    T['core'] = core; T['edge'] = edge
    act = T['act']; ph = []; pa = []; idx = np.where(act)[0]
    if len(idx):
        for a, b in _runs(~act):
            if a <= idx[0] or b > idx[-1]: continue
            if b - a >= 20: pa.append((a, b))
        bounds = [idx[0]] + [q for p in pa for q in p] + [idx[-1] + 1]
        for i in range(0, len(bounds), 2):
            a, b = bounds[i], bounds[i + 1]
            if b - a >= 30: ph.append((a, b))
    T['pauses'] = pa; T['phrases'] = ph
    ev = {}
    for tag in ['full', 'hf']:
        l5 = np.convolve(T['env_' + tag], np.ones(3) / 3, 'same'); l5 = np.maximum(l5, np.percentile(l5, 98) - 60)
        pk, _ = find_peaks(l5, prominence=10, distance=10); sl = []; rp = []; tt = []
        for p in pk:
            a = max(0, p - 30); k = a + int(np.argmin(l5[a:p + 1])); seg = l5[k:p + 1]
            if len(seg) < 3: continue
            sl.append(np.max(np.diff(seg)) * 2)
            i20 = np.where(seg >= l5[p] - 20)[0]; i3 = np.where(seg >= l5[p] - 3)[0]
            rp.append((i3[0] - i20[0]) * 5.0 if len(i20) and len(i3) else np.nan); tt.append(p * 240 + 240)
        pk2, _ = find_peaks(l5, prominence=6, distance=8); dips = []; dt = []
        for a, b in zip(pk2[:-1], pk2[1:]):
            if b - a < 60: dips.append(min(l5[a], l5[b]) - l5[a:b + 1].min()); dt.append(a * 240)
        ev[tag] = dict(t=np.array(tt), slope=np.array(sl), ramp=np.array(rp), dip=np.array(dips), dipt=np.array(dt))
    ls = np.convolve(T['env_syl'], np.ones(5) / 5, 'same'); pk, _ = find_peaks(ls, prominence=2, distance=16)
    pk = pk[ls[pk] > np.percentile(ls, 95) - 30]; ev['syl_t'] = pk * 240 + 240
    T['ev'] = ev
    return T

# ---------------------------------------------------------------- pooled summary
def _med(a):
    a = np.asarray(a, float); a = a[~np.isnan(a)]; return float(np.median(a)) if len(a) else np.nan

NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
def note(f):
    if f is None or not np.isfinite(f) or f <= 0: return None
    m = int(round(69 + 12 * np.log2(f / 440))); return NOTES[m % 12] + str(m // 12 - 1)

def summarize(Ts):
    """Pool frame tables (list of chunk dicts) into the 69 audio metrics (+ helpers)."""
    cat = lambda k, sel: np.concatenate([T[k][sel(T)] for T in Ts])
    V = lambda T: T['voiced']; Cm = lambda T: T['core']; E = lambda T: T['edge']; U = lambda T: T['act'] & ~T['voiced']
    R = {}; nv = int(sum(T['voiced'].sum() for T in Ts)); R['n_voiced_frames'] = nv
    if nv < 30: return R
    f0 = cat('f0', V); R['f0_med'] = _med(f0)
    for q in (10, 25, 75, 90): R[f'f0_p{q}'] = float(np.percentile(f0, q))
    R['f0_iqr_st'] = 12 * np.log2(R['f0_p75'] / R['f0_p25']); R['f0_p10_p90_st'] = 12 * np.log2(R['f0_p90'] / R['f0_p10'])
    g = {k: cat(k, V) for k in ['H1', 'H2', 'A1', 'A3', 'H1c', 'H2c', 'A3c', 'k3']}
    R['H1_H2'] = _med(g['H1'] - g['H2']); R['H1_A3'] = _med(g['H1'] - g['A3'])
    R['H1c_H2c'] = _med(g['H1c'] - g['H2c']); R['H1c_A3c'] = _med(g['H1c'] - g['A3c'])
    rd1 = rd_from_h12(g['H1c'] - g['H2c']); rd2 = rd_from_h1ak(g['H1c'] - g['A3c'], g['k3'])
    with np.errstate(all='ignore'):
        rd = np.nanmean(np.vstack([rd1, rd2]), 0)
    R['Rd'] = _med(rd)
    if np.isfinite(R['Rd']):
        p = lf_params(R['Rd']); R['OQ'] = p['OQ']; R['Ta_ms'] = p['Ra'] * 1000 / R['f0_med']
    bp = np.concatenate([T['bandP'][T['voiced']] for T in Ts]).astype(float)
    with np.errstate(all='ignore'):
        L = 10 * np.log10(np.nanmean(bp, 0) + 1e-20)
    lg = np.log2(SIX)
    for nm, (lo, hi) in {'0.2-1.5k': (200, 1500), '1.5-4k': (1500, 4000), '4-8k': (4000, 8000), '0.2-8k': (200, 8000)}.items():
        mm = (SIX >= lo) & (SIX <= hi) & np.isfinite(L)
        R['tilt_' + nm] = float(np.polyfit(lg[mm], L[mm], 1)[0]) if mm.sum() > 2 else np.nan
    r = cat('r_wide', V); R['HNR_ac'] = _med(10 * np.log10(r / (1 - r)))
    P = np.concatenate([T['per'][T['voiced']] for T in Ts]); P = P[~np.isnan(P[:, 0])]
    if len(P):
        for j, nm in zip([14, 15, 16], ['0-1.5k', '1.5-4k', '4-8k']):
            pv = P[:, j]; R['HNR_' + nm] = _med(10 * np.log10(pv / (1 - pv))); R['per_' + nm] = _med(pv)
        curve = np.nanmedian(P[:, :14], 0); R['_per_curve'] = curve.tolist()
        def cross(th):
            for i in range(1, 14):
                if curve[i - 1] >= th and curve[i] < th:
                    x0, x1 = np.log2(NBC[i - 1]), np.log2(NBC[i])
                    return float(2 ** (x0 + (th - curve[i - 1]) * (x1 - x0) / (curve[i] - curve[i - 1])))
            return float(NBC[0]) if curve[0] < th else float(NBC[-1])  # never crosses → ≥ top band
        R['xover_0.5_Hz'] = cross(0.5); R['xover_0.3_Hz'] = cross(0.3)
    R['CPP'] = _med(cat('CPP', V)); R['HIR_2-4k'] = _med(cat('HIR24', V)); R['HIR_4-8k'] = _med(cat('HIR48', V))
    for tag, sel in [('core', Cm), ('edge', E)]:
        js = []; sd = []
        for T in Ts:
            cy = T['cyc']
            if len(cy) < 3: continue
            fi = np.clip(((cy[:, 0] - WIN // 2) / HOP).astype(int), 0, T['n'] - 1); keep = sel(T)[fi]
            Pd = cy[:, 1]; Am = cy[:, 2]; okp = (Pd > SR / 800) & (Pd < SR / 75)
            pair = keep[1:] & keep[:-1] & okp[1:] & okp[:-1] & (cy[1:, 3] == cy[:-1, 3]) & \
                (np.maximum(Pd[1:], Pd[:-1]) / np.minimum(Pd[1:], Pd[:-1]) < 1.3) & (Am[1:] > 0) & (Am[:-1] > 0)
            js.append(np.c_[np.abs(np.diff(Pd))[pair], ((Pd[1:] + Pd[:-1]) / 2)[pair]])
            sd.append(np.abs(20 * np.log10(Am[1:] / np.maximum(Am[:-1], 1e-9)))[pair])
        if js and sum(len(j) for j in js) > 20:
            J = np.concatenate(js)
            R['jitter_pct_' + tag] = float(100 * J[:, 0].mean() / J[:, 1].mean()); R['shimmer_dB_' + tag] = float(np.concatenate(sd).mean())
    dec = []; cpl = []; fl = {'core': [], 'edge': []}; drift = []; fin = []
    for T in Ts:
        st = np.where(T['voiced'], 12 * np.log2(np.maximum(T['f0'], 1) / 100), np.nan)
        for a, b in _runs(T['voiced']):
            if b - a < 6: continue
            s = st[a:b]; sm = np.convolve(np.pad(s, (2, 2), mode='edge'), np.ones(5) / 5, 'valid'); res = s - sm
            fl['core'].append(res[T['core'][a:b]]); fl['edge'].append(res[T['edge'][a:b]])
            if b - a >= 64:
                y = s - np.polyval(np.polyfit(np.arange(b - a), s, 1), np.arange(b - a))
                ff, Pw = welch(y, fs=100, nperseg=64, detrend=False)
                drift.append((Pw[(ff >= 0.5) & (ff <= 4)].sum() * (ff[1] - ff[0]), b - a))
        for a, b in T['phrases']:
            vv = T['voiced'][a:b]
            if vv.sum() < 30 or (b - a) < 100: continue
            t = np.arange(a, b)[vv] / 100; s = st[a:b][vv]; dec.append(np.polyfit(t, s, 1)[0])
            l = T['lev'][a:b][vv]
            cpl.append(np.corrcoef(s - np.polyval(np.polyfit(t, s, 1), t), l - np.polyval(np.polyfit(t, l, 1), t))[0, 1])
            k = max(3, len(s) // 5); fin.append(np.median(s[-k:]) - np.median(s[:k]))
    R['declination_st_per_s'] = _med(dec); R['final_minus_initial_st'] = _med(fin); R['f0_loud_corr'] = _med(cpl)
    for k in fl:
        a = np.concatenate(fl[k]) if fl[k] else np.array([]); R['flutter50_st_' + k] = float(np.std(a)) if len(a) > 10 else np.nan
    R['drift_0.5-4Hz_rms_st'] = float(np.sqrt(np.average([d for d, _ in drift], weights=[w for _, w in drift]))) if drift else np.nan
    Fc = np.concatenate([T['F'][T['core']] for T in Ts]); Bc = np.concatenate([T['B'][T['core']] for T in Ts])
    for i in range(5):
        R[f'F{i + 1}_med'] = _med(Fc[:, i])
        if i < 4: R[f'B{i + 1}_med'] = _med(Bc[:, i])
    w4 = np.array([.5, 1.5, 2.5, 3.5])
    with np.errstate(all='ignore'):
        dF = np.nansum(Fc[:, :4] * w4, 1) / np.sum(w4 ** 2)
        R['VTL_dF_cm'] = _med(35000.0 / (2 * dF)) if len(dF) else np.nan
    R['formant_contrast_detrended_dB'] = _med(cat('envctr', V))
    cbv = np.concatenate([T['cbP'][T['voiced']] for T in Ts]).astype(float)
    cbu = np.concatenate([T['cbP'][T['act'] & ~T['voiced']] for T in Ts]).astype(float)
    names = list(CB.keys())
    for tag, M in [('vowel', cbv), ('cons', cbu)]:
        if len(M) < 10: continue
        tot = 10 * np.log10(np.nansum(M, 0) + 1e-20)
        for j, nm in enumerate(names):
            if nm != '0.5-1.5k': R[f'band_{tag}_{nm}'] = float(tot[j] - tot[1])
    levv = _med(cat('lev', Cm)); levu = cat('lev', U); cen = cat('cent', U); pkf = cat('pkf', U); pkfl = cat('pkflat', U)
    if len(levu): R['CV_ratio_dB'] = _med(levu) - levv
    for nm, mm in [('s_type', (pkfl >= 8) & (pkf >= 5000)), ('sh_type', (pkfl >= 8) & (pkf >= 2500) & (pkf < 5000))]:
        if mm.sum() >= 5:
            R[f'fric_{nm}_centroid_Hz'] = _med(cen[mm]); R[f'fric_{nm}_level_rel_vowel_dB'] = _med(levu[mm]) - levv
    for tag in ['full', 'hf']:
        s = np.concatenate([T['ev'][tag]['slope'] for T in Ts]); rp = np.concatenate([T['ev'][tag]['ramp'] for T in Ts])
        dp = np.concatenate([T['ev'][tag]['dip'] for T in Ts])
        R['onset_slope_' + tag] = _med(s); R['attack_ramp_ms_' + tag] = _med(rp); R['syl_dip_dB_' + tag] = _med(dp)
    nsyl = 0; tsp = 0; att = []; rel = []
    for T in Ts:
        stt = np.array(T['ev']['syl_t'])
        for a, b in T['phrases']:
            nsyl += int(((stt >= a * HOP) & (stt < b * HOP)).sum()); tsp += (b - a) / 100
            e = T['env_full'][a * 2:b * 2]
            if len(e) == 0: continue
            i6 = np.where(e >= np.percentile(e, 90) - 6)[0]
            if len(i6): att.append(i6[0] * 5.0); rel.append((len(e) - 1 - i6[-1]) * 5.0)
    R['artic_rate_syl_per_s'] = nsyl / tsp if tsp > 0 else np.nan
    R['attack_ms_phrase'] = _med(att); R['release_ms_phrase'] = _med(rel)
    env = np.concatenate([10 ** (T['lev'] / 20) for T in Ts])
    if len(env) >= 128:  # 2.56 s+ uses 256-pt Welch; 1.28–2.56 s clips fall back to 128 pts
        ff, Pm = welch(env - env.mean(), fs=100, nperseg=256 if len(env) >= 256 else 128); tot = Pm[(ff > 0.5) & (ff < 50)].sum()
        for a, b in [(0.5, 4), (4, 12), (12, 50)]: R[f'mod_{a}-{b}Hz'] = float(Pm[(ff >= a) & (ff < b)].sum() / tot)
    la = np.concatenate([T['lev'][T['act']] for T in Ts]); R['dyn_range_active_p95_p10_dB'] = float(np.percentile(la, 95) - np.percentile(la, 10))
    lp = np.concatenate([T['lev'][~T['act']] for T in Ts])
    if len(lp) > 20: R['pause_floor_rel_speech_p95_dB'] = float(np.median(lp) - np.percentile(la, 95))
    return R

def analyze_audio(x):
    """48 kHz mono → pooled metric dict. Long input is chunked (60 s, 40 ms overlap)."""
    CH = CHUNK_SEC * SR; Ts = []
    for s in range(0, max(1, len(x)), CH):
        seg = x[s:min(len(x), s + CH + WIN)]
        if len(seg) < SR // 10 and s > 0: break
        Ts.append(analyze_frames(seg))
    R = summarize(Ts)
    R['_duration_s'] = len(x) / SR
    R['_phrases'] = sum(len(T['phrases']) for T in Ts); R['_pauses'] = sum(len(T['pauses']) for T in Ts)
    return R

# ---------------------------------------------------------------- .koe space (KOE1, 52 B/frame)
def read_koe(path):
    b = open(path, 'rb').read()
    if b[:4] != b'KOE1': raise ValueError(f'not a .koe (KOE1) file: {path}')
    ver, sr, ns, hop = struct.unpack_from('<HIIH', b, 4)
    n = (len(b) - 16) // 52
    A = np.frombuffer(b[16:16 + 52 * n], np.uint8).reshape(n, 52)
    f0 = (A[:, 0].astype(np.float64) + 256.0 * A[:, 1].astype(np.float64)) / 32.0
    erb = -95.0 + 0.5 * A[:, 4:32].astype(np.float64)
    ph = A[:, 32:40] / 256.0 * 2 * np.pi - np.pi
    air = -95.0 + 0.5 * A[:, 40:52].astype(np.float64)
    return dict(ver=ver, sr=sr, ns=ns, hop=hop, n=n, f0=f0, erb=erb, phase=ph, air=air)

def koe_metrics(d):
    wrap = lambda a: (a + np.pi) % (2 * np.pi) - np.pi
    L = 10 * np.log10(np.sum(10 ** (d['erb'] / 10), 1) + 1e-12); La = 10 * np.log10(np.sum(10 ** (d['air'] / 10), 1) + 1e-12)
    lv = np.maximum(L, La); act = lv > np.percentile(lv, 99.5) - 35; v = (d['f0'] > 0) & act
    core = np.zeros(d['n'], bool); edge = np.zeros(d['n'], bool)
    for a, b in _runs(v):
        if b - a >= 12: edge[a:a + 6] = True; edge[b - 6:b] = True; core[a + 6:b - 6] = True
        else: edge[a:b] = True
    E = d['erb'][v]
    if len(E) < 50: return {'_koe_voiced_frames': int(len(E))}
    Sx = E - E.mean(1, keepdims=True); X = Sx - Sx.mean(0); sv = np.linalg.svd(X, compute_uv=False); cum = np.cumsum(sv ** 2) / np.sum(sv ** 2)
    ce = np.mean(dct(Sx, type=2, norm='ortho', axis=1) ** 2, 0); cs = ce / ce.sum()
    ph = d['phase'][v]; cv = np.mean([1 - np.abs(np.mean(np.exp(1j * ph[:, h]))) for h in range(8)])
    both = v[1:] & v[:-1]; dp = np.abs(wrap(d['phase'][1:] - d['phase'][:-1])[both])
    R = dict(koe_svd90=int(np.searchsorted(cum, 0.9) + 1), koe_dct_q14_27_pct=float(cs[14:28].sum() * 100),
             koe_phase_circvar=float(cv), koe_dphase=float(np.mean(dp)) if len(dp) else np.nan, _koe_voiced_frames=int(len(E)), _koe_version=int(d['ver']))
    for tag, m in [('core', core), ('edge', edge)]:
        a = d['air'][m].mean(1) - d['erb'][m].mean(1) if m.any() else np.array([])
        R['koe_breath_' + tag + '_dB'] = float(a.mean()) if len(a) else np.nan
    return R
