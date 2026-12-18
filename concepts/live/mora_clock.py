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

def render(bank,line,source_cuts,weight=20,continuity=2,split=True,log=None,match=False):
    cuts=dict(boundaries(line))
    def timing(u,a,n):
        if a not in cuts or (u[1],u[2]) not in source_cuts:return 0.
        k,_=cuts[a]
        j,m=source_cuts[u[1],u[2]]
        # Replace the whole-mora length error with the two component errors.
        return .32*(abs(k-j)+abs((n-k)-(m-j))-abs(n-m))
    trace=[]
    data=mx.compile_line(bank,line,trace,continuity=continuity,pitch_weight=weight,unit_cost=timing if match else None)[0]
    chosen=[] if log is None else log
    data=joins.optimize(data,bank,line,trace,.065,0,selected=chosen)[0]
    if not split:return data
    frames=mx.unpack(data).copy()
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
