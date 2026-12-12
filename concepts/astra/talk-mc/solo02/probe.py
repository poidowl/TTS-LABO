"""Compare opt-in trials. Requires Python 3.11+, NumPy, SciPy and rustc."""
import tempfile
import numpy as np
import subprocess as sp
from pathlib import Path
from contextlib import chdir
from scipy.io.wavfile import read

def gen(exe, line, rate):
    sp.run(['./' + exe, line, 'probe', str(rate)], check=True)
    return (np.fromfile('probe.koe', offset=16, dtype='u1').reshape(-1, 52), read('probe.wav')[1].astype(float))

def power(x, a, b):
    """Hann-windowed 3.1–4.5 kHz power for paired equal-length spans."""
    y = x[a * 240:b * 240]
    f = np.fft.rfftfreq(len(y), 1 / 24000)
    return 10 * np.log10(np.sum(abs(np.fft.rfft(y * np.hanning(len(y))))[(f >= 3100) & (f <= 4500)] ** 2) + 1e-12)

def spans(a, b):
    """Contiguous runs of changed KOE1 frames, end exclusive."""
    ids = np.flatnonzero((a != b).any(1))
    for r in np.split(ids, np.flatnonzero(np.diff(ids) > 1) + 1):
        if len(r):
            yield (r[0], r[-1] + 1)


root = Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as tmp, chdir(tmp):
    args = ['rustc', '--edition=2021', '-O', '--cfg', 'join_air', '--cfg', 'soft_stop', '--cfg', 'nasal_body']
    for name, flags in [('body', []), ('edge', ['--cfg', 'deess']), ('trial', ['--cfg', 'round_i'])]:
        args.extend(flags)
        sp.run(args + [str(root / 'main.rs'), '-o', name], check=True)
    lines = (root / 'lines.txt').read_text().splitlines()
    words = ['きみ', 'きた', 'きいろい', 'すきな', 'けしきを', 'みなと', 'みず', 'みみ', 'にじ', 'にわ', 'みにいこう', 'きいて', 'にいさん', 'あした、すきな、けしきを、みにいこう。']
    for rate in [0.65, 1.0, 1.6]:
        stats = []
        s_lines = 0
        i_lines = 0
        for line in lines + words:
            a, x = gen('body', line, rate)
            b, y = gen('edge', line, rate)
            c, z = gen('trial', line, rate)
            assert np.array_equal(a[:, :40], b[:, :40]) and (b[:, 40:] <= a[:, 40:]).all()
            assert np.array_equal(b[:, 32:], c[:, 32:]) and np.array_equal(b[:, :4], c[:, :4])
            if (a != b).any():
                s_lines += 1
            if (b != c).any():
                i_lines += 1
            for l, r in spans(b, c):
                stats.append(power(z, l, r) - power(y, l, r))
        print(rate, s_lines, i_lines, len(stats), np.percentile(stats, [0, 50, 100]))
