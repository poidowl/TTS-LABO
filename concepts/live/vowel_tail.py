"""J51 held-out test of an outlier-only vowel penalty."""
import sys,json
import maxi2 as mx
import numpy as np
from vowel_core import load,boundaries,features,measure,typical,core,compile_path
TEXTS=["放送室の窓を開けました。","駅前に人が集まっています。","今の場面をもう一度どうぞ。","お昼のニュースをお届けします。","青空が少し見えてきました。","次の問題は三択です。","どちらの音が先でしたか。","会場の照明が変わります。","大きな画面に切り替えます。","続いて海辺の様子です。","今日は風が穏やかですね。","左の写真をご覧ください。","先週の記録を超えました。","戻るまで少々お待ちください。","ここで一つお知らせがあります。","それでは順番に開けますね。","答えは黄色い封筒の中です。","お二人に感想を伺います。","まもなく夜の部が始まります。","明日も同じ時間にお会いしましょう。"]

def main(side,panel):
    assert side in (0,1) and panel==51
    assert not set(TEXTS).intersection((mx.pilot/'cases.txt').read_text().splitlines())
    engine=mx.ak.Engine()
    cuts,bank,_=load(side)
    costs=typical(bank,cuts)
    # Only penalize distances above each vowel's training upper quartile.
    excess={}
    for v in 'aiueo':
        ids=[id(u) for (_,key),pool in bank.items() if key==v for u in pool if id(u) in costs]
        if not ids: continue
        threshold=np.quantile([costs[i] for i in ids],.75)
        excess.update((i,max(0.,costs[i]-threshold)) for i in ids)
    scores=[]
    pairs=[(1,0),(2,0),(2,1)]
    changes=[]
    for text in TEXTS:
        q=engine.create_audio_query(text,69)
        line=mx.ak.rows(q.accent_phrases)
        paths=[compile_path(bank,line,costs,w) for w in (0.,1.)]
        paths.append(compile_path(bank,line,excess,1.))
        changes.append([paths[i]!=paths[j] for i,j in pairs])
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
    d=np.stack([s[:,i]-s[:,j] for i,j in pairs],axis=1)
    if not np.isfinite(s).all(): raise ValueError('invalid')
    print(json.dumps(dict(side=side,panel=panel,n=len(s),params=[.065,5,10,1],
        metrics=['shape','motion','attack','core10','core50','core90'],
        arms=['all-base','tail-base','tail-all'],changed=np.sum(changes,0).tolist(),baseline=s[:,0].mean(0).tolist(),delta=d.mean(0).tolist(),
        tail=np.sort(d,axis=0)[-2:].mean(0).tolist(),wins=(d<-1e-7).sum(0).tolist(),
        losses=(d>1e-7).sum(0).tolist())))
if __name__=='__main__': main(*map(int,sys.argv[1:]))

