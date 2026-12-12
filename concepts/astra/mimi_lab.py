"""Build a local listening panel and retain full-file counterexamples."""
import argparse
import base64
import io
import json
import random
from pathlib import Path

import numpy as np
from scipy.io.wavfile import write
from scipy.signal import sosfilt

from mimi import SR, HOP, HP, high, verify, wav


def relocated(x, seed):
    """Place exactly the same 20 ms burst twice in different local contexts."""
    db = high(x)
    w = np.lib.stride_tricks.sliding_window_view(db, 24)
    # 50 ms each side of a 20 ms centre. Require a locally quiet gap.
    quiet = np.maximum(w[:, :10].max(1), w[:, 14:].max(1))
    quiet = np.maximum(quiet, w[:, 10:14].max(1))
    positions = [int(np.argmin(quiet)), int(np.argmax(w[:, 10:14].mean(1)))]
    if positions[0] == positions[1]:
        raise ValueError("No contrasting contexts")
    z = sosfilt(HP, np.random.default_rng(seed).normal(size=4*HOP))
    z *= np.hanning(len(z))
    z *= 10**(-39/20) / np.sqrt(np.mean(z*z))
    for label, pos in zip(("quiet", "busy"), positions):
        i = (pos + 10) * HOP
        y = x.copy()
        y[i:i+len(z)] += z
        yield label, y, i//24


def audio(x):
    f = io.BytesIO()
    write(f, SR, np.rint(x * 32768).astype('<i2'))
    return base64.b64encode(f.getvalue()).decode()


def panel(sources, output):
    output.mkdir(exist_ok=False, parents=True)
    trials, full = [], {}
    for name, src, folder, starts in sources:
        ref = wav(src)
        voices = {"original": ref, "H24A": wav(folder/'phase.wav'), "E24A": wav(folder/'soft.wav')}
        full[name] = {kind: verify(x, ref) for kind, x in voices.items()}
        for j, start in enumerate(starts):
            at = round(start * SR)
            clip = slice(at, at + SR*3)
            x = ref[clip]
            if len(x) < SR*3:
                raise ValueError("Missing three-second trial at " + str(start))
            if j < 2:
                items = [(kind, y[clip], None) for kind, y in voices.items()]
            else:
                items = list(relocated(x, 100*len(full)+j))
            # Unity gain unless needed for headroom. Same gain across a matched set.
            gain = min(1., .95 / max(1e-9, *(np.max(abs(y)) for _, y, _ in items)))
            for kind, y, place in items:
                y = np.rint(y*gain*32768)/32768
                r = verify(y, np.rint(x*gain*32768)/32768)['rules']
                hits = {k: [e['peak_ms'] for e in rule['events']] for k, rule in r.items()}
                trials.append(dict(source=name, start=start, kind=kind, burst_ms=place,
                                   hits=hits, gain=gain, audio=audio(y)))
    random.Random(777).shuffle(trials)
    (output/'audit.json').write_text(json.dumps(full, indent=2))
    (output/'key.json').write_text(json.dumps([{k:v for k,v in t.items() if k!='audio'}
                                                for t in trials], indent=2))
    template = Path(__file__).with_name('mimi.html').read_text()
    (output/'listen.html').write_text(template.replace('__TRIALS__', json.dumps(trials)))


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    for arg in ('angel', 'angel_dir', 'talk', 'talk_dir', 'output'):
        p.add_argument(arg, type=Path)
    a = p.parse_args()
    panel([('Angel', a.angel, a.angel_dir, [112.8, 52.5, 65, 80]),
           ('Talk', a.talk, a.talk_dir, [14, 33, 5, 20])], a.output)
