"""Optional KOE1 encoder experiment. Recover periodic tails under broadband noise."""
import numpy as np
from scipy.signal import butter, sosfiltfilt


def low(x):
    return sosfiltfilt(butter(4, [100, 1700], fs=24000, btype='bandpass', output='sos'), x)


def period(x, pitch):
    x = x-x.mean()
    lag = np.arange(max(36, int(24000/pitch*.85)), min(291, int(24000/pitch*1.18)+1))
    if len(lag) < 3:
        return pitch, 0.
    p = np.r_[0., np.cumsum(x*x)]
    ac = np.correlate(x, x, 'full')[len(x)-1+lag]
    r = 2*ac/(p[len(x)-lag]+p[-1]-p[lag]+1e-12)
    j = r.argmax()
    return 24000/lag[j], r[j]


def extend(x, f):
    # Inspect only original runs. No forward propagation between decisions.
    out = f.copy()
    if len(f) < 13:
        return out
    z = low(x)
    for i in np.flatnonzero((f[:-1] > 0) & (f[1:] == 0))+1:
        if i < 8 or i+5 > len(f) or not f[i-8:i].all() or f[i:i+5].any():
            continue
        reference = np.mean(z[240*(i-4):240*i]**2)
        prev = f[i-1]
        tail = []
        for j in range(i, min(i+8, len(f)-1)):
            if f[j:j+2].any():
                break
            s = z[240*j:240*(j+1)]
            if np.mean(s*s) < max(reference*.01, 1e-9):
                break
            hz, r = period(z[240*(j-1):240*(j+2)], prev)
            if r < .70:
                break
            tail.append(hz)
            prev = hz
        if len(tail) >= 2:
            out[i:i+len(tail)] = tail
    return out
