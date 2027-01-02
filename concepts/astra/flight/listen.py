"""Generate a private, offline blind listening comparison."""
import base64
import io
import json
from pathlib import Path
import random
import sys

import numpy as np
from scipy.io.wavfile import read, write


def clip(y):
    b = io.BytesIO()
    write(b,24000,np.rint(y).astype('<i2'))
    return base64.b64encode(b.getvalue()).decode()


def build(root):
    trials = []
    rng = random.Random(247)
    for name, start in [('Angel',52.5),('Talk',14),('Angel',112.8),('Talk',33)]:
        sounds = {}
        for label in ['base','other4','other12','plain12','resolver8','slow']:
            sr, y = read(root/name/(label+'.wav'))
            assert sr == 24000
            y = y[round(start*sr):round((start+3)*sr)].astype(float)
            assert len(y)==72000 and np.any(y)
            y /= np.sqrt(np.mean(y*y))
            sounds[label]=y
        scale = min(2100,30000/max(abs(y).max() for y in sounds.values()))
        order = list(sounds)
        rng.shuffle(order)
        trials.append(dict(name=name,start=start,order=order,
                           wav={label:clip(y*scale) for label,y in sounds.items()}))
    page = Path(__file__).with_name('listen.html').read_text()
    (root/'listen.html').write_text(page.replace('__DATA__',json.dumps(trials)))


if __name__ == '__main__':
    build(Path(sys.argv[1]))
