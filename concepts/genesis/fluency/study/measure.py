"""Acoustic measures only. No ratings, alignment data or transcript input."""
import math
import wave
import numpy as np
from numpy.lib.stride_tricks import sliding_window_view as windows


def series(audio, rate):
    """Matches witness.mjs at 48 kHz. Includes the 8 kHz bin at 16 kHz."""
    if rate not in (16000, 48000):
        raise ValueError("expected 16 or 48 kHz")
    hop = rate // 100
    width = 3 * hop
    x = windows(np.pad(audio, width//2), width)[::hop]
    p = abs(np.fft.rfft(x*np.hanning(width), axis=1)[:, 1:241])**2
    bands = np.sqrt(p.reshape(len(x), 24, 10).sum(axis=-1))
    level = np.linalg.norm(bands, axis=1)
    floor = max(1e-10, 0.03*level.max())
    dx = np.diff(bands / np.maximum(1e-10, level[:, None]), axis=0)
    move = np.linalg.norm(dx, axis=1)
    direction = dx / np.maximum(1e-10, move[:, None])
    d = np.full(len(level), np.nan)
    if len(level) >= 13:
        local = windows(direction, 12, axis=0).transpose(0, 2, 1)
        gram = local @ local.transpose(0, 2, 1)
        trace = np.trace(gram, axis1=1, axis2=2)
        sq = np.einsum('ijk,ijk->i', gram, gram)
        use = (np.median(windows(level, 13), axis=1) >= floor) & (trace > 0)
        d[6:-6] = np.where(use, trace**2/np.maximum(1e-10, sq), np.nan)
    move[np.minimum(level[:-1], level[1:]) < floor] = np.nan
    return level, move, d


def motion(d, h):
    """Centered differences per h hops. Suppress windows crossing a gap."""
    v, a, j = np.full((3,len(d)), np.nan)
    if len(d) >= 2*h+1:
        good = np.isfinite(windows(d, 2*h+1)).all(axis=1)
        v[h:-h] = np.where(good, (d[2*h:] - d[:-2*h])/2, np.nan)
        a[h:-h] = np.where(good, d[2*h:] - 2*d[h:-h] + d[:-2*h], np.nan)
    if len(d) >= 4*h+1:
        good = np.isfinite(windows(d, 4*h+1)).all(axis=1)
        j[2*h:-2*h] = np.where(good, (a[3*h:-h] - a[h:-3*h])/2, np.nan)
    return v,a,j


def profile(x):
    """RMS, 90th percentile of magnitude and signed fraction of squared energy."""
    x = x[np.isfinite(x)]
    if not x.size:
        return [np.nan]*3
    power = x*x
    return [math.sqrt(power.mean()), np.quantile(abs(x),.9),
            (power*np.sign(x)).sum()/max(1e-12, power.sum())]


def baseline(level):
    # Remove quiet lead-in and tail. Quiet intervals are acoustic proxies.
    on = np.flatnonzero(level >= max(1e-10, .03 * level.max()))
    if not len(on):
        return [np.nan]*8
    span = (on[-1] - on[0] + 1)/100
    intervals = (np.diff(on)-1)/100
    breaks = intervals[intervals >= .15]
    db = 20*np.log10(np.maximum(level[on], 1e-10))
    return [span, len(on)/100, breaks.sum()/span, len(breaks)/span,
            breaks.max(initial=0), 1-len(on)/(100*span), db.mean(), db.std()]


def summary(audio, rate, seed):
    level, move, d = series(audio, rate)
    valid = d[np.isfinite(d)]
    center = [valid.mean(),valid.std()] if valid.size else [np.nan,np.nan]
    out = dict(clock=baseline(level), spectrum=profile(move)[:2]+center)
    for h in [1,3,6]:
        v,a,j = motion(d,h)
        for name,x in zip('vaj', (v,a,j)):
            out[name+str(h)] = profile(x)
    # Shuffle the time order while retaining D's distribution and missing frames.
    shuffled = d.copy()
    shuffled[np.isfinite(d)] = np.random.default_rng(seed).permutation(valid)
    out['shuffle'] = profile(motion(shuffled,3)[1])
    return out


def wav(fp):
    with wave.open(fp,'rb') as r:
        if r.getsampwidth() != 2 or r.getnchannels() != 1:
            raise ValueError("expected mono 16-bit WAV")
        pcm = np.frombuffer(r.readframes(r.getnframes()),dtype='<i2')
        return pcm.astype(float)/32768., r.getframerate()
