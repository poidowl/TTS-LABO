#!/usr/bin/env python3
"""Smoke test for voice-metrics-77 (no audio files are committed; everything is synthesised).

  python3 tools/voice-metrics-77/test_smoke.py

1. synthesises ~6 s of a voice-like signal (glottal-ish harmonics through 4 formant
   resonators, F0 contour with jitter, breath noise, /s/-like fricatives, pauses)
2. writes it as 44.1 kHz *stereo 24-bit* WAV (exercises resampling + mono mix + 24-bit decode)
3. writes a matching synthetic .koe (KOE1 v2 header + 52-byte frames)
4. runs analyze.py end-to-end via the CLI with --json / --md for both profiles
5. checks: 77 metric keys present, required metrics finite, statuses valid
"""
import json, os, struct, subprocess, sys, tempfile
import numpy as np
from scipy.signal import lfilter

HERE = os.path.dirname(os.path.abspath(__file__))

def synth(sr=44100, seed=7):
    rng = np.random.default_rng(seed); out = []
    def resonate(x, f, bw):
        r = np.exp(-np.pi * bw / sr); th = 2 * np.pi * f / sr
        return lfilter([1 - r], [1, -2 * r * np.cos(th), r * r], x)
    vowels = [(800, 1200), (350, 2300), (300, 800), (500, 1800), (700, 1100)]
    for k in range(9):
        dur = 0.45 + 0.1 * (k % 3); n = int(dur * sr); t = np.arange(n) / sr
        f0 = 290 * 2 ** ((1.5 * np.sin(2 * np.pi * 1.3 * t + k) - 1.2 * t / dur) / 12) * (1 + 0.004 * rng.standard_normal(n).cumsum() / np.sqrt(n))
        ph = 2 * np.pi * np.cumsum(f0) / sr
        src = sum((1 / h ** 1.3) * np.sin(h * ph) for h in range(1, 40) if h * 300 < sr / 2 - 2000)
        src = src + 0.02 * rng.standard_normal(n)
        F1, F2 = vowels[k % 5]
        y = sum(g * resonate(src, f, bw) for g, f, bw in [(1.0, F1, 90), (0.6, F2, 120), (0.3, 2900, 180), (0.15, 4000, 250)])
        env = np.minimum(1, np.minimum(t / 0.03, (dur - t) / 0.08)); y = y * env
        y = y / (np.abs(y).max() + 1e-9) * 0.5
        fric = resonate(rng.standard_normal(int(0.09 * sr)), 6800, 1800); fric = fric / np.abs(fric).max() * 0.06 * np.hanning(len(fric))
        out += [fric, y]
        if k % 3 == 2: out.append(1e-4 * rng.standard_normal(int(0.35 * sr)))
    return np.concatenate(out), sr

def write_wav24_stereo(path, x, sr):
    st = np.stack([x, 0.9 * x], 1).reshape(-1); v = np.clip(np.round(st * (2 ** 23 - 1)), -2 ** 23, 2 ** 23 - 1).astype(np.int32)
    b = np.stack([(v & 255), (v >> 8) & 255, (v >> 16) & 255], 1).astype(np.uint8).tobytes()
    hdr = b'RIFF' + struct.pack('<I', 36 + len(b)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 2, sr, sr * 6, 6, 24) + b'data' + struct.pack('<I', len(b))
    open(path, 'wb').write(hdr + b)

def write_koe(path, nfr=600, seed=3):
    rng = np.random.default_rng(seed); frames = bytearray()
    for k in range(nfr):
        voiced = (k % 60) < 45
        f0 = int((280 + 10 * np.sin(k / 9)) * 32) if voiced else 0
        erb = np.clip(150 + 20 * np.sin(np.arange(28) / 3 + k / 20) + rng.normal(0, 4, 28) - np.arange(28) * 2, 0, 255).astype(np.uint8)
        ph = rng.integers(0, 256, 8, dtype=np.uint8); air = np.clip(erb[::28 // 12][:12].astype(int) - 14, 0, 255).astype(np.uint8)
        frames += struct.pack('<HBB', f0, 128, 40) + erb.tobytes() + ph.tobytes() + air.tobytes()
    open(path, 'wb').write(b'KOE1' + struct.pack('<HIIH', 2, 48000, nfr * 480, 480) + bytes(frames))

REQUIRED_FINITE = ['H1_H2', 'H1c_H2c', 'H1_A3', 'tilt_0.2-8k', 'HNR_ac', 'HNR_0-1.5k', 'HNR_4-8k', 'CPP', 'f0_med', 'f0_iqr_st',
                   'F1_med', 'F2_med', 'formant_contrast_detrended_dB', 'band_vowel_5.5-8k', 'xover_0.5_Hz', 'HIR_2-4k', 'CV_ratio_dB',
                   'onset_slope_full', 'mod_0.5-4Hz', 'dyn_range_active_p95_p10_dB',
                   'koe_svd90', 'koe_dct_q14_27_pct', 'koe_phase_circvar', 'koe_dphase', 'koe_breath_core_dB']

def main():
    sys.path.insert(0, HERE); import metrics77 as M
    with tempfile.TemporaryDirectory() as td:
        x, sr = synth(); wav = os.path.join(td, 'smoke.wav'); koe = os.path.join(td, 'smoke.koe')
        write_wav24_stereo(wav, x, sr); write_koe(koe)
        for prof in ['angel', 'maruko']:
            js = os.path.join(td, f'r_{prof}.json'); md = os.path.join(td, f'r_{prof}.md')
            r = subprocess.run([sys.executable, os.path.join(HERE, 'analyze.py'), wav, '--koe', koe, '--profile', prof, '--json', js, '--md', md, '--quiet'],
                               capture_output=True, text=True)
            assert r.returncode == 0, r.stderr
            res = json.load(open(js, encoding='utf-8')); rows = {m['key']: m for m in res['metrics']}
            assert len(res['metrics']) == 77 and set(rows) == set(M.METRIC_KEYS), 'metric keys mismatch'
            assert all(m['status'] in ('PASS', 'OUT', 'INFO', 'N/A') for m in res['metrics'])
            bad = [k for k in REQUIRED_FINITE if rows[k]['value'] is None or not np.isfinite(rows[k]['value'])]
            assert not bad, f'non-finite required metrics: {bad}'
            assert 260 < rows['f0_med']['value'] < 330, rows['f0_med']['value']
            assert sum(c['pass'] + c['out'] + c['info'] + c['na'] for c in res['domains'].values()) == 77
            assert os.path.getsize(md) > 1000
            n_fin = sum(1 for m in res['metrics'] if m['value'] is not None)
            print(f'[{prof}] OK  77 keys, {n_fin}/77 finite, PASS {sum(c["pass"] for c in res["domains"].values())}, '
                  f'f0_med={rows["f0_med"]["value"]:.1f} Hz, HNR_native={rows["HNR_native"]["value"]}, notes={res["notes"]}')
        r = subprocess.run([sys.executable, os.path.join(HERE, 'analyze.py'), wav, '--quiet', '--no-node', '--json', os.path.join(td, 'nk.json')], capture_output=True, text=True)
        assert r.returncode == 0, r.stderr
        res = json.load(open(os.path.join(td, 'nk.json'), encoding='utf-8'))
        assert all(m['status'] == 'N/A' for m in res['metrics'] if m['domain'] == 7), 'domain 7 must be N/A without --koe'
        print('[no-koe/no-node] OK  domain 7 = N/A, HNR_native/inspect = N/A')
    print('SMOKE TEST PASSED')

if __name__ == '__main__':
    main()
