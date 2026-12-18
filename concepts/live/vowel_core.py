"""Vowel core experiment. Reference is synthesized only after both paths freeze."""
import sys,json
import maxi2 as mx
import numpy as np
import joins
from clock_audio import load, boundaries, features, measure
from joins import shape

TEXTS="""会場の皆さん、おはようございます。
今朝の空はどんな色でしょう。
次は港からの中継です。
遠くで鐘が鳴っていますね。
右側の数字が動きました。
二人の声を聞いてみましょう。
画面の中央に丸が出ます。
このあと音楽の時間です。
森の奥から鳥の声がします。
もう一度ゆっくり読みますね。
青い箱を開けてみましょう。
今週の予定をお伝えします。
ここで一息入れましょうか。
まもなく投票を締め切ります。
朝の市場にやってきました。
温かいお茶を用意しました。
次の角を左に曲がります。
見えるところまで近づきます。
笑顔で手を振っていますね。
それでは明日の朝もお楽しみに。""".splitlines()

def typical(bank,cuts):
    # Estimate the centre of each vowel from training units only.
    groups={}
    for (c,v),units in bank.items():
        if v not in ('a','i','u','e','o'): continue
        for u in units:
            _,i,a,b,rows=u
            if c and (i,a) not in cuts: continue
            j=cuts[i,a][0] if c else 0
            if b-a-j<3: continue
            groups.setdefault(v,[]).append((id(u),shape(rows[(j+len(rows))//2])))
    costs={}
    for g in groups.values():
        center=np.median([x for _,x in g],axis=0)
        costs.update((k,float(np.linalg.norm(x-center))) for k,x in g)
    return costs

def compile_path(bank,line,costs,weight):
    cuts=dict(boundaries(line))
    chosen=[]
    old=mx.rank
    def rank(u,ctx,n):
        return old(u,ctx,n)+weight*costs.get(id(u),.5)
    mx.rank=rank
    try:
        trace=[]
        data=mx.compile_line(bank,line,trace,continuity=5,pitch_weight=10)[0]
        data=joins.optimize(data,bank,line,trace,.065,0,selected=chosen)[0]
    finally:
        mx.rank=old
    frames=mx.unpack(data).copy()
    for a,b,u in chosen:
        if a not in cuts: continue
        k,n=cuts[a]
        rows=u[-1]
        m=len(rows)
        if n==m+1 and 0<k<m:
            frames[a:a+k]=rows[:k]
            frames[a+k:b]=rows[k:][((2*np.arange(n-k)+1)*(m-k))//(2*(n-k))]
    return data[:16]+frames.tobytes()

def core(f,ref,mask):
    n=min(len(f),len(ref))
    def norm(x):
        return x/np.maximum(np.linalg.norm(x,axis=1,keepdims=True),1e-10)
    d=np.linalg.norm(norm(f[:n])-norm(ref[:n]),axis=1)
    return np.quantile(d[mask[:n]],[.1,.5,.9])

def main(side,panel):
    assert side in (0,1) and panel==50
    assert not set(TEXTS).intersection((mx.pilot/'cases.txt').read_text().splitlines())
    engine=mx.ak.Engine()
    cuts,bank,_=load(side)
    costs=typical(bank,cuts)
    scores=[]
    changes=[]
    for text in TEXTS:
        q=engine.create_audio_query(text,69)
        line=mx.ak.rows(q.accent_phrases)
        paths=[compile_path(bank,line,costs,w) for w in (0.,1.)]
        changes.append(paths[0]!=paths[1])
        ref=features(mx.ak.audio(engine.synthesis(q,69)),24000)
        starts=dict(boundaries(line))
        mask=np.zeros(len(ref),bool)
        for (c,v),a,b,_ in mx.grid(line):
            if v not in ('a','i','u','e','o') or (c and a not in starts): continue
            a+=starts.get(a,(0,))[0]
            if b-a>=3: mask[a+1:b-1]=True
        mask &= np.linalg.norm(ref,axis=1)>.1
        if not mask.any(): raise ValueError('empty')
        row=[]
        for path in paths:
            x=mx.play(path)
            row.append(np.r_[measure(x,ref,starts),core(features(x,48000),ref,mask)])
        scores.append(row)
    s=np.array(scores)
    d=s[:,1]-s[:,0]
    if not np.isfinite(s).all(): raise ValueError('invalid')
    print(json.dumps(dict(side=side,panel=panel,n=len(s),params=[.065,5,10,1],
        metrics=['shape','motion','attack','core10','core50','core90'],
        changed=sum(changes),baseline=s[:,0].mean(0).tolist(),delta=d.mean(0).tolist(),
        tail=np.sort(d,axis=0)[-2:].mean(0).tolist(),wins=(d<-1e-7).sum(0).tolist(),
        losses=(d>1e-7).sum(0).tolist())))
if __name__=='__main__': main(*map(int,sys.argv[1:]))

