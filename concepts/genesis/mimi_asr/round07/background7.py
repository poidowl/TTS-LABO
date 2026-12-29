"""Recognition-only time-frequency weighting on a single PCM recording.

No clean counterpart, labels or noise file. All analysis arrays stay in memory.
"""

import numpy as np
from mimi_phones import dsp
from scipy.ndimage import gaussian_filter1d, uniform_filter1d
from scipy.signal import resample_poly
from vane.vane import measure

SR = 16000
HOP = 160
SIZE = 480
NFFT = 512
WINDOW = np.sqrt(0.5 - 0.5 * np.cos(np.arange(SIZE) * 2 * np.pi / SIZE))


def measurements(samples, sr):
    """In-memory R3 features. The caller has dropped any sub-hop remainder."""
    f = dsp.extract_features(samples, sr)
    x = resample_poly(samples, SR, sr)
    window = dsp._frame_windows(x, len(f["db"]), 400) * dsp.HANN_25MS
    power = abs(np.fft.rfft(window, n=NFFT, axis=1)) ** 2
    axis = np.linspace(0, 8000, power.shape[1])
    points = 700 * np.expm1(np.linspace(np.log1p(50 / 700), np.log1p(7650 / 700), 34))
    a, b, c = [points[i : i + 32, None] for i in range(3)]
    bank = np.maximum(0, np.minimum((axis - a) / (b - a), (c - axis) / (c - b)))
    mel = power @ bank.T
    mel /= max(mel.mean(), 1e-12)
    return {
        "shape": f["shape"],
        "db": f["db"],
        "level": f["rel_db"],
        "period": f["periodicity"],
        "mel": mel,
        "flux": f["onset"][:, :6],
    }


def read_input(path):
    w = dsp.read_wav_pcm16(path)
    sr = w["sr"]
    if not 0.1 <= w["total_wav_samples"] / sr <= 30:
        raise ValueError("expected 0.1 to 30 seconds of audio")
    x = w["samples"]
    return measurements(x, sr), resample_poly(x * 32768, SR, sr)


def spectrum(x):
    padded = np.pad(x, (SIZE // 2, SIZE // 2 + HOP), mode="edge")
    frames = np.lib.stride_tricks.sliding_window_view(padded, SIZE)[::HOP]
    return np.fft.rfft(frames * WINDOW, n=NFFT)


def invert(z, n):
    win = np.fft.irfft(z, axis=1)[:, :SIZE] * WINDOW
    out = np.zeros(n + SIZE + HOP)
    weight = np.zeros_like(out)
    for start in range(0, SIZE, HOP):
        idx = slice(start, start + HOP * len(win))
        out[idx] += win[:, start : start + HOP].ravel()
        weight[idx] += np.tile(WINDOW[start : start + HOP] ** 2, len(win))
    crop = slice(SIZE // 2, SIZE // 2 + n)
    return out[crop] / np.maximum(weight[crop], 1e-8)


def moving_floor(st, floor, quiet):
    # For a largely broadband bed use the lower tail across bins to track
    # common changes in power. A few formant peaks must not set this scale.
    band = floor > floor.max() * 0.001
    if band.sum() < 30:
        return floor
    levels = st[:, band] / floor[band].clip(1e-6)
    slow = gaussian_filter1d(levels, 1.6, axis=0)
    k = np.quantile(slow, 0.10, axis=1)
    scale = k / np.median(k[quiet]).clip(0.1)
    return floor * scale.clip(0.6, 70.0)[:, None]


def analyse(x):
    z = spectrum(x)
    ps = gaussian_filter1d(abs(z) ** 2, 1.5, axis=1)
    st = uniform_filter1d(ps, 4, axis=0)
    level = st.sum(1)
    valid = level > level.max() * 1e-9
    if valid.sum() < 10:
        return None
    bottom, limit, mid, top = np.quantile(level[valid], [0.12, 0.15, 0.4, 0.92])
    quiet = valid & (level <= limit)
    floor = st[quiet].mean(0)
    cv = st[valid & (level <= bottom)]
    spread = cv.std(0).sum() / cv.mean(0).sum()
    typical = np.median((10 * np.log10(st[valid].clip(1e-8))).std(0))
    span = 10 * np.log10(top / bottom)
    motion = 10 * np.log10(mid / bottom)
    return {
        "z": z,
        "power": uniform_filter1d(ps, 3, axis=0),
        "st": st,
        "quiet": quiet,
        "floor": floor,
        "spread": spread,
        "typical": typical,
        "span": span,
        "motion": motion,
    }


def method(a):
    if a is None:
        return "raw"
    if a["span"] > 26 or (a["spread"] > 0.58 and a["typical"] > 8):
        return "raw"
    if a["motion"] > 3 and (a["floor"] > a["floor"].max() * 0.001).sum() >= 30:
        return "tracking"
    return "fixed"


def weight(a, n, mode):
    if mode not in ("fixed", "tracking"):
        raise ValueError("weighting mode")
    floor = a["floor"]
    if mode == "tracking":
        floor = moving_floor(a["st"], floor, a["quiet"])
        factor = 1.4
    else:
        sd = a["st"][a["quiet"]].std(0)
        floor = floor * np.clip(0.65 * floor / sd.clip(1e-7), 0.14, 1.0)
        factor = 1.8
    gain = np.maximum(1.0 - factor * floor / a["power"].clip(1e-6), 0.0) ** 0.7
    gain = gaussian_filter1d(np.maximum(gain, 0.055), 0.8, axis=0)
    y = invert(a["z"] * gain, n)
    # Match the PCM16 scale of R6. Do not play or write this intermediate.
    return np.rint(y * min(1.0, 32766 / max(1, np.max(abs(y))))) / 32768.0


def veto(mel):
    """Test whether the whole recording lacks movement typical of speech.

    Use both the effective dimension of spectral movement over nine frames
    (VANE/1) and the overlap between the smoothed shapes 50 ms apart.
    Do not turn absence of data into evidence against a short utterance.
    """
    if len(mel) < 75:
        return None
    d, valid = measure(mel)
    if valid.sum() < 32:
        return None
    q10, q50 = np.quantile(d[valid], [0.1, 0.5])
    if q10 <= 3.0 and q50 >= 1.1:
        return None
    p = mel.sum(1)
    active = (p > p.max() * 0.001) & (p > 0.0)
    shape = np.sqrt(mel / p.clip(1e-12)[:, None])
    sm = uniform_filter1d(shape, 5, axis=0)
    sm /= np.linalg.norm(sm, axis=1)[:, None].clip(1e-10)
    sim = (sm[5:] * sm[:-5]).sum(1)
    use = active[5:] & active[:-5]
    if use.sum() < 16:
        return None
    lower = np.quantile(sim[use], 0.04)
    if q10 > 3.0 and lower > 0.90:
        return "diffuse"
    if q50 < 1.1 and lower > 0.96:
        return "narrow"
    return None
