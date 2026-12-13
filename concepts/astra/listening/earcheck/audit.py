"""Reference-free artifact hypotheses, 24 kHz mono. No fit, no auto-approval."""
import argparse
import json
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy import signal

FEATURES = ('high', 'excess', 'flash', 'smear', 'dip')


def measure(pcm):
    """Score one whole excerpt. All scores are dB, larger = more suspect."""
    x = np.asarray(pcm, dtype=float)
    if x.ndim != 1 or len(x) < 1200 or not np.isfinite(x).all():
        raise ValueError('Need >=50 ms finite mono audio')
    if len(x) > 30*24000:
        raise ValueError("Split recordings longer than 30 s at test boundaries")
    if np.ptp(x) == 0:
        return None
    x = x / np.max(abs(x))
    # 25 ms Hann windows, with a 5 ms hop.
    frames = np.lib.stride_tricks.sliding_window_view(x, 600)[::120]
    centered = frames - frames.mean(axis=1, keepdims=True)
    fft = np.fft.rfft(centered * np.hanning(600), n=1200)
    power = abs(fft)**2
    def band(start, stop):
        return power[:,start//20:stop//20].sum(axis=1)
    low, mid, top = band(100,2000), band(2000,4000), band(4000,8000)
    ac = np.fft.irfft(power, n=1200)
    active = ((low > low.max()*0.01) &
              (ac[:,48:201].max(axis=1) > 0.35 * ac[:,0]))
    if active.sum() < 5:
        return None
    def db(p):
        return 10*np.log10(np.maximum(p,1e-14))
    hi = db(top) - db(low)
    # A brief surplus above both neighbours, separated by 15 ms.
    flash = hi[3:-3] - np.maximum(hi[6:],hi[:-6])
    valid = active[3:-3] & active[6:] & active[:-6]
    if not valid.any():
        return None
    # Exploratory. A narrow high-band edge when the voice changes carries
    # more fast modulation. Check for loss of this modulation.
    h = signal.sosfiltfilt(signal.butter(4,[3000,8000],fs=24000,
                                      btype='bandpass',output='sos'),x)
    env = np.sqrt((h[:len(h)//24*24].reshape(-1,24)**2).mean(axis=1))
    def motion(ms):
        return np.mean((env[ms:]-env[:-ms])**2)
    smear = db(motion(20)) - db(motion(2))
    # Exploratory combination of two clip medians, in dB.
    high = float(np.median(hi[active]))
    excess = float(np.median((db(top)-db(mid))[active]))
    return dict(smear=float(smear), high=high, dip=excess - 0.5*high,
                excess=excess,
                flash=float(np.max(flash[valid])))


def profile(pcm):
    """Vary the analysis origin only. Keep every vote attached to its clip."""
    return [measure(pcm[offset:]) for offset in range(0,120,24)]


def margins(rows):
    """Compute worst flagged minus strongest unflagged per within-context group."""
    result = {}
    for pack in sorted({r['set'] for r in rows}):
        contrasts = []
        block = [r for r in rows if r['set']==pack]
        for group in sorted({r['group'] for r in block}):
            g = [r for r in block if r['group']==group]
            if {r['odd'] for r in g} != {True, False}:
                continue
            def gap(name, j):
                if any(r['scores'][j] is None for r in g):
                    return None
                yes = [r['scores'][j][name] for r in g if r['odd']]
                no = [r['scores'][j][name] for r in g if not r['odd']]
                return round(min(yes)-max(no), 4)
            contrasts.append({name: [gap(name,j) for j in range(5)]
                              for name in FEATURES})
        result[pack] = contrasts
    return result


def verdict(gaps):
    """A missing measurement or a rounded tie cannot certify a strict ordering."""
    if not gaps or any(len(g) != 5 for g in gaps):
        raise ValueError("Expected groups at five analysis origins")
    values = [x for group in gaps for x in group]
    if any(x is not None and not np.isfinite(x) for x in values):
        raise ValueError("Non-finite score")
    if any(x is not None and x < 0 for x in values):
        return 'COUNTEREXAMPLE'
    if any(x is None or x == 0 for x in values):
        return 'INCONCLUSIVE'
    return 'UNREFUTED HERE, STILL UNVALIDATED'


def audit(deltas, names=FEATURES):
    if not deltas or any(not groups for groups in deltas.values()):
        raise ValueError("Missing two-sided contrasts")
    outcomes = {}
    for name in names:
        all_gaps = [g[name] for groups in deltas.values() for g in groups]
        outcomes[name] = verdict(all_gaps)
        print(name)
        for pack, groups in deltas.items():
            gaps = [g[name] for g in groups]
            ok = sum(g[0] is not None and g[0] > 0 for g in gaps)
            robust = sum(all(x is not None and x > 0 for x in g) for g in gaps)
            print(f"  {pack:6} {ok}/{len(gaps)}   all shifts {robust}/{len(gaps)}")
        print("  " + outcomes[name])
    return outcomes


def prefix_samples(a, b):
    """Identical sample count from aligned PCM. Never normalize the full signals."""
    n = min(len(a), len(b))
    if n == 0 or a.ndim != 1 or b.ndim != 1 or a.dtype != b.dtype:
        raise ValueError("Need two nonempty mono arrays of the same type")
    diff = np.flatnonzero(a[:n] != b[:n])
    return int(diff[0]) if diff.size else n


def scan(x):
    """Search without a supplied target position. A missing score stays missing."""
    if not 4800 <= len(x) <= 720000:
        raise ValueError("Scan needs 200 ms to 30 s of audio")
    return [measure(x[t:t+4800]) for t in range(0, len(x)-4799, 1200)]


def compare_scans(a, b, name='dip'):
    """Two aligned clips, A flagged. Compare independent peaks and rank the middle gap."""
    if len(a) != len(b):
        raise ValueError("Need equally long aligned clips")
    def track(x):
        return np.array([r[name] if r else np.nan for r in scan(x)])
    u, v = track(a), track(b)
    delta = u-v
    valid = np.isfinite(delta)
    mid = len(delta)//2
    centered = (mid*1200 + 2400)*2 == len(a)
    rank = int(1 + sum(delta > delta[mid])) if centered and valid[mid] else None
    peak = float(np.nanmax(u)-np.nanmax(v)) if valid.any() else None
    return dict(valid=int(valid.sum()), centerRank=rank,
                peakGap=round(peak, 4) if peak is not None else None)


def read(path):
    sr, x = wavfile.read(path, mmap=True)
    if sr != 24000 or x.dtype != np.int16 or x.ndim != 1:
        raise ValueError("Expected 24 kHz mono PCM16")
    if not 1296 <= len(x) <= 720000:
        raise ValueError("Need 54 ms to 30 s")
    return x


def panel(path):
    rows = json.loads(path.read_text(encoding='utf8'))
    for row in rows:
        if type(row['odd']) is not bool:
            raise ValueError("Expected a boolean artifact label")
        row['scores'] = profile(read(path.parent / row['wav']))
    return margins(rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    modes = ap.add_mutually_exclusive_group()
    modes.add_argument('--prefix', nargs=2, type=Path, metavar=('A', 'B'))
    modes.add_argument('--scan', type=Path)
    modes.add_argument('--compare-scans', nargs=2, type=Path, metavar=('A', 'B'))
    ap.add_argument('--need-ms', type=int,
                    help='With --prefix, fail if the first N ms are identical')
    modes.add_argument('--panel', type=Path)
    ap.add_argument('--require', choices=FEATURES,
                    help='Exit 1 unless the selected ordering survives every group and shift')
    ap.add_argument('wav', nargs='*', type=Path)
    args = ap.parse_args()
    if args.wav and (args.panel or args.prefix or args.scan or args.compare_scans):
        ap.error('Choose a single input mode')
    if args.require and (args.wav or args.prefix or args.scan or args.compare_scans):
        ap.error('--require needs a panel or the bundled gaps')
    if args.need_ms is not None and (not args.prefix or args.need_ms <= 0):
        ap.error('--need-ms needs --prefix and a positive duration')
    if args.prefix:
        a, b = map(read, args.prefix)
        n = prefix_samples(a, b)
        print(json.dumps(dict(identical_samples=n, identical_ms=n/24)))
        if args.need_ms is not None:
            target = 24*args.need_ms
            if target > min(len(a), len(b)):
                ap.error('Prefix longer than at least one clip')
            if n >= target:
                print('COLLISION')
                return 1
    elif args.compare_scans:
        print(json.dumps(compare_scans(*map(read, args.compare_scans))))
    elif args.scan:
        print(json.dumps(scan(read(args.scan))))
    elif args.wav:
        for path in args.wav:
            print(path, json.dumps(profile(read(path))))
    else:
        data = (panel(args.panel) if args.panel else
                json.loads(Path(__file__).with_name('gaps.json').read_text()))
        results = audit(data, [args.require] if args.require else FEATURES)
        if args.require and results[args.require] != 'UNREFUTED HERE, STILL UNVALIDATED':
            return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
