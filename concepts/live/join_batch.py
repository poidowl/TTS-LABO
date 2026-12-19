"""One style per local run. Reuse one reference per line across all join trials."""
import sys, json, time
import maxi2 as mx
from maxi2 import np
from mora_clock import boundaries
from unit_repeat import features, measure
import joins

PARAMS=[(.065,0),(.035,0),(.095,0),(.15,0),(.065,.1),(.095,.1)]

def texts(panel):
    lead=['今朝は','今日は','明日は','今夜は','今回は','次は']
    end=['駅前からお伝えします。','会場からお届けします。','音楽の時間です。',
         '写真を紹介します。','結果を発表します。','お便りを読みます。']
    train,test=[],[]
    for i,a in enumerate(lead):
        for j,b in enumerate(end):
            (test if (j-i-panel)%6<2 else train).append(a+b)
    return train,test

def run(style,panel):
    if not 0<=panel<6: raise ValueError('panel')
    start=time.monotonic()
    train,test=texts(panel)
    engine=mx.ak.Engine()
    bank={}
    def sample(text):
        if time.monotonic()-start>690: raise TimeoutError('batch budget')
        q=engine.create_audio_query(text,style)
        return q,mx.ak.rows(q.accent_phrases)
    for i,text in enumerate(train):
        q,line=sample(text)
        mx.learn(bank,line,mx.ak.audio(engine.synthesis(q,style)),i)
    scores=[]
    changes=[]
    distinct=0
    for text in test:
        q,line=sample(text)
        trace=[]
        base,hits,total=mx.compile_line(bank,line,trace)
        if not total or hits!=total: raise ValueError('incomplete coverage')
        paths=[joins.optimize(base,bank,line,trace,p,c)[0] for p,c in PARAMS]
        ref=features(mx.ak.audio(engine.synthesis(q,style)),24000)
        starts=dict(boundaries(line))
        memo={p:measure(mx.play(p),ref,starts) for p in set(paths)}
        distinct+=len(memo)
        scores.append([memo[p] for p in paths])
        changes.append([p!=paths[0] for p in paths[1:]])
    s=np.asarray(scores)
    if not np.isfinite(s).all(): raise ValueError('invalid')
    d=s[:,1:]-s[:,:1]
    print(json.dumps(dict(panel=panel,train=len(train),n=len(test),params=PARAMS,
        unique=distinct,changed=np.sum(changes,0).tolist(),delta=d.mean(0).round(6).tolist(),
        wins=(d<-1e-7).sum(0).tolist(),losses=(d>1e-7).sum(0).tolist(),
        seconds=round(time.monotonic()-start,1))))
if __name__=='__main__': run(*map(int,sys.argv[1:]))

