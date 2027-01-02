"""Matched resolver presentation, blind A/B for eight synthetic lines."""
import json
from pathlib import Path
import random
import sys

import numpy as np
from scipy.io.wavfile import read
from listen import clip
from weight import inspect


def build(root):
    trials = []
    order = [0,1]*4
    random.Random(17).shuffle(order)
    back = {p.stem:inspect(p.read_bytes())[0] for p in sorted((root/'back').glob('*.koe'))}
    (root/'back-weight.json').write_text(json.dumps(back,indent=2))
    for j, sentence in enumerate(Path(__file__).with_name('lines.txt').read_text().splitlines()):
        waves = []
        for folder in ['direct','attenuated']:
            y = read(root/folder/f'{j+1}.wav')[1].astype(float)
            waves.append(y/np.sqrt(np.mean(y*y)))
        gain = min(2100,30000/np.max(np.abs(waves)))
        if order[j]:
            waves.reverse()
        trials.append(dict(line=sentence,original=order[j],wav=[clip(y*gain) for y in waves]))
    page = Path(__file__).with_name('pair.html').read_text()
    (root/'pair.html').write_text(page.replace('__DATA__',json.dumps(trials,ensure_ascii=False)))


if __name__=='__main__':
    build(Path(sys.argv[1]))
