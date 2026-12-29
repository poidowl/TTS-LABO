"""Offline recognition from PCM16 WAV, no lexicon required. Optional full cost trace."""
from pathlib import Path
import argparse, json, numpy as np, math
from features import features,load
from mixtures import model_of, mixcost, outputs, reading

def listen(f,p):
    low,high=np.quantile(f['db'],[.1,.9])
    if high-low<6:
        return dict(status='low_contrast',phones=[],reading='',segments=[])
    m=model_of(p)
    c=mixcost(f,p).astype(np.float64)
    result=outputs(m,c,6)
    total=sum(sum(seg['phases'])+seg['duration']+seg['transition'] for seg in result['segments'])+result['exit_cost']
    if not math.isclose(total,result['total'],abs_tol=1e-6):
        raise ArithmeticError('inconsistent path cost')
    seq=[seg['symbol'] for seg in result['segments']]
    phones=[s for s in seq if s!='_']
    return dict(status='decoded' if phones else 'pause_only',phones=phones,reading=reading(seq),
                frame_ms=10,**result)

if __name__=='__main__':
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument('model',type=Path)
    a.add_argument('wav',type=Path)
    a.add_argument('--trace',action='store_true')
    args=a.parse_args()
    out=listen(features(args.wav),load(args.model))
    if not args.trace:
        out={k:out[k] for k in ('status','reading','phones')}
    print(json.dumps(out,ensure_ascii=False,allow_nan=False,indent=2))
