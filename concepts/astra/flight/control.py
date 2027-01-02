"""Equal-size runs of 160 active voiced observations for rank, no time FFT on joined frames."""
import json
from pathlib import Path
import sys
import numpy as np

from study import active, k, shape


def compare(root):
    groups = {}
    for stage in ['direct', 'back', 'reference', 'loop']:
        paths = (sorted((root/stage).glob('[1-8].koe')) if stage in ('direct','back')
                 else [root/name/'base.koe' if stage=='reference' else root/'back'/(name+'.koe')
                       for name in ['Angel','Talk']])
        for path in paths:
            d = k.read_koe(path)
            x = shape(d['erb'][active(d)])
            for i in range(0,len(x)-159,160):
                s = x[i:i+160]
                energy = np.linalg.svd(s-s.mean(0),compute_uv=False)**2
                r = int(np.searchsorted(energy.cumsum(), .90*energy.sum())+1)
                label = stage if len(paths)==8 else stage+'-'+(path.parent.name if stage=='reference' else path.stem)
                groups.setdefault(label,[]).append(r)
    return {key:dict(ranks=v,median=float(np.median(v))) for key,v in groups.items()}


if __name__=='__main__':
    print(json.dumps(compare(Path(sys.argv[1])),indent=2))
