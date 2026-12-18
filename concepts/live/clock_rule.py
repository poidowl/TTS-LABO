"""Cross-style boundary probes. Given the total mora duration, predict
the consonant duration without reading the target split. No audio export.
"""
from collections import defaultdict
from statistics import median
import json
from style_clock import mx, units
from unit_repeat import LEVEL_LINES, PEAK_LINES, PHASE_LINES

LINES = LEVEL_LINES + PEAK_LINES + PHASE_LINES

def fit(samples):
    groups=defaultdict(list)
    for (c,v),_,k,n in samples:
        for key in [(),(c,),(c,v)]:
            groups[key].append((k,n))
    return {key:(median(k/n for k,n in rows),median(k for k,n in rows))
            for key,rows in groups.items() if len(rows)>=5 or not key}

def predict(model,key,n):
    """Return global share, phone share, fixed frames, and their phone-specific midpoint."""
    share,fixed=model.get(key,model.get(key[:1],model[()]))
    return [max(1,min(n-1,round(x))) for x in
            (n*model[()][0],n*share,fixed,(fixed+n*share)/2)]

def probe(engine,styles):
    cases=(mx.pilot/'cases.txt').read_text().splitlines()
    if set(cases).intersection(LINES):
        raise ValueError('overlap')
    def query(text,style):
        return units(mx.ak.rows(engine.create_audio_query(text,style).accent_phrases))
    model=fit(row for text in cases for row in query(text,styles[0]))
    for index,style in enumerate(styles):
        errors=[]
        for text in LINES:
            errors.append(mx.np.array([[abs(p-k) for p in predict(model,key,n)]
                                       for key,_,k,n in query(text,style)]))
        e=mx.np.concatenate(errors)
        wins=sum(x[:,3].sum()<x[:,1].sum() for x in errors)
        print(json.dumps(dict(index=index,groups=len(model),n=len(e),
            mae_ms=(10*e.mean(0)).round(3).tolist(),blend_wins=int(wins),
            over20=(e>2).sum(0).tolist())),flush=True)

if __name__=='__main__':
    probe(mx.ak.Engine(),range(69,74))
