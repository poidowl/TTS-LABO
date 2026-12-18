"""Offline FS01 retiming using source and target query boundaries only."""
import numpy as np
import maxi2 as mx
import joins

def boundaries(line):
    t=9
    for m in line:
        a=round(t*256/240)
        t+=round(m[3]*93.75)
        cut=round(t*256/240)
        t+=round(m[4]*93.75)
        b=round(t*256/240)
        if m[1] and a<cut<b:
            yield a,(cut-a,b-a)

def stretch(rows,n):
    return rows[((2*np.arange(n)+1)*len(rows))//(2*n)]

def render(bank,line,source_cuts,weight=20,continuity=2,split=True,log=None):
    trace=[]
    data=mx.compile_line(bank,line,trace,continuity=continuity,pitch_weight=weight)[0]
    chosen=[] if log is None else log
    data=joins.optimize(data,bank,line,trace,.065,0,selected=chosen)[0]
    if not split:return data
    frames=mx.unpack(data).copy()
    cuts=dict(boundaries(line))
    for a,b,u in chosen:
        ctx,src,left,right,rows=u
        if a not in cuts or (src,left) not in source_cuts:continue
        k,n=cuts[a]
        j,m=source_cuts[src,left]
        if n!=b-a or m!=len(rows):raise ValueError('grid')
        frames[a:a+k]=stretch(rows[:j],k)
        frames[a+k:b]=stretch(rows[j:],n-k)
    return data[:16]+frames.tobytes()

class SourceCuts(dict):
    """Rebuild missing source timings on demand, never from test audio."""
    def __init__(self,engine,cases):
        super().__init__()
        self.engine=engine
        self.cases=cases
        self.loaded=set()

    def __contains__(self,key):
        src,_=key
        if src not in self.loaded:
            query=self.engine.create_audio_query(self.cases[src],69)
            line=mx.ak.rows(query.accent_phrases)
            self.update({(src,a):v for a,v in boundaries(line)})
            self.loaded.add(src)
        return super().__contains__(key)
