"""Measure downstream changes in rendered audio, never read treatment labels as features."""
import json,sys
from pathlib import Path
import numpy as np
from link_trial import spans,frames,HERE,CELLS,LOW,HIGH
sys.path.insert(0,str(HERE.parent))
from mimi import verify,wav
from experiment import spec


def metrics(y,base,intervals):
    s=spec(y)
    ref=spec(base)
    flags=verify(y,base)['rules']
    lo=10*np.log10(np.sum(10**(s[:,:3]/10),axis=1))
    hi=10*np.log10(np.sum(10**(s[:,3:]/10),axis=1))
    def count(tag,a,b):
        return sum(10*a<=e['peak_ms']<10*b for e in flags[tag]['events'])
    rows=[]
    for a,b in intervals:
        v=np.diff(lo[a:b])
        w=np.diff(hi[a:b])
        mag=np.linalg.norm(v)*np.linalg.norm(w)
        mae=abs(s[a:b]-ref[a:b])[ref[a:b]>-65]
        rows.append([float(v@w/max(mag,1e-12)),np.mean(abs(v-w)),mae.mean(),
                     count('SOLO',a,b),count('REF',a,b)])
    return np.array(rows)


def score(root):
    raw=frames((root/'base.koe').read_bytes())
    intervals=list(spans(raw))
    base=wav(root/'base.wav')
    data={'base':metrics(base,base,intervals)}
    report={}
    for d in ('1','3'):
        tracks={}
        for tag in CELLS:
            for sign in 'pm':
                key=d+tag+sign
                tracks[tag+sign]=frames((root/(key+'.koe')).read_bytes())
                data[key]=metrics(wav(root/(key+'.wav')),base,intervals)
        for a,c in [('A','C'),('B','D')]:
            for sign,other in [('p','m'),('m','p')]:
                assert np.array_equal(tracks[a+sign][:,LOW],tracks[c+sign][:,LOW])
                assert np.array_equal(tracks[a+sign][:,HIGH],tracks[c+other][:,HIGH])
        group={tag:(data[d+tag+'p']+data[d+tag+'m'])/2 for tag in CELLS}
        group['ref']=data['base']
        for part,mask in [('early',[b<=2119 for a,b in intervals]),('late',[a>=2119 for a,b in intervals]),
                          ('all',[True]*len(intervals))]:
            result={}
            for k,r in group.items():
                z=r[mask]
                result[k]=list(z[:,:3].mean(0))+list(z[:,3:].sum(0))
            rng=np.random.default_rng(771)
            for a,b in [('C','A'),('D','B'),('C','B')]:
                diff=(group[a]-group[b])[mask,:3]
                stats=diff[rng.integers(len(diff),size=(4999,len(diff)))].mean(1)
                result[a+'-'+b]=dict(delta=diff.mean(0).tolist(),interval=np.percentile(stats,[2.5,97.5],axis=0).tolist(),
                                     greater=(diff>0).sum(0).tolist())
            report[d+part]=result
            if part=='all':
                for k in group:
                    print(d,k,np.round(result[k],3))
                for k in ('C-A','C-B'):
                    print(k,np.round(result[k]['interval'],3))
    record=dict(intervals=intervals,columns=['cos','balance','mae','solo','ref'],
                values={k:v.tolist() for k,v in data.items()},summary=report)
    (root/'links.json').write_text(json.dumps(record,indent=2))


if __name__=='__main__':
    score(Path(sys.argv[1]))
