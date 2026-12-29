"""Unmodified original release with the first 120 records of s480."""
from features import load_manifest, r, Path, sys, json
if __name__=='__main__':
    m=r.train(list(load_manifest('s480'))[:120])
    for part in sys.argv[1:]:
        preds={}
        for p in sorted(Path(part,'wavs').glob('*.wav')):
            out=r.recognize(m,r.measure(p))
            preds[p.name]={'hyp':[s['symbol'] for s in out['segments']], 'low':out['status']=='low_contrast'}
        Path(part+'-stock.json').write_text(json.dumps(preds))
        print(part,len(preds),flush=True)
