"""Held-out waveform comparison. Reuse the private bank, export counts only."""
import maxi2 as mx
from maxi2 import np
import joins, json, sys
from unit_repeat import features, measure
from voice_counter import load_bank

def pitch(x,rate):
    h=rate//100
    x=x/np.sqrt(np.mean(x*x))
    frames=np.lib.stride_tricks.sliding_window_view(np.pad(x,(h+h//2,h//2)),4*h)[::h]
    z=frames-frames.mean(axis=1,keepdims=True)
    n=1<<(8*h-1).bit_length()
    ac=np.fft.irfft(abs(np.fft.rfft(z,n))**2)[:,:h+1]
    energy=np.pad(np.cumsum(z*z,axis=1),((0,0),(1,0)))
    k=np.arange(h+1)
    norm=np.sqrt(energy[:,4*h-k]*(energy[:,[-1]]-energy[:,k]))
    ac=ac/np.maximum(norm,1e-10)
    lo=round(rate/545)
    local=(ac>=np.roll(ac,1,axis=1))&(ac>=np.roll(ac,-1,axis=1))
    local[:,-1]=ac[:,-1]>=ac[:,-2]
    near=local[:,lo:]&(ac[:,lo:]>=.95*ac[:,lo:].max(1,keepdims=True))
    lag=lo+near.argmax(1)
    rms=np.mean(frames[:,h+h//2:2*h+h//2]**2,axis=1)
    return np.where((ac[:,lo:].max(axis=1)>.55)&(rms>.001)&near.any(1),rate/lag,np.nan)

def run(side,panel):
    if panel not in (21,22) or side not in (0,1):raise ValueError('args')
    prompts=[a+b for a in ('ところで、','さて皆さん、','続きまして、','もう一度だけ、')
             for b in ('手元の時計をご覧ください。','お二人の意見を伺います。','拍手で応援してください。','今回の得点を読み上げます。','次の出題をお願いします。')]
    if panel==22:
        from mora_clock import SourceCuts,render
        prompts=[a+b for a in ('このあとは、','それでは皆さん、','最後の最後に、','お待たせしました、')
                 for b in ('会場の様子をお伝えします。','こちらの写真をご覧ください。','得点を確かめてみましょう。','拍手の準備をお願いします。','二人に質問してみます。')]
    bank=load_bank(side,prompts)
    engine=mx.ak.Engine()
    rows=[]
    changed=0
    coverage=np.zeros(4,int)
    params=[[.065,5,10],[.065,2,20]]
    if panel==22:
        params=[[.065,5,10,0],[.065,2,20,1]]
        cuts=SourceCuts(engine,(mx.pilot/'cases.txt').read_text().splitlines())
    for text in prompts:
        q=engine.create_audio_query(text,69)
        line=mx.ak.rows(q.accent_phrases)
        scores=[]
        for penalty,continuity,weight,*mode in params:
            if mode and mode[0]:
                scores.append(render(bank,line,cuts,weight,continuity))
                continue
            trace=[]
            code=mx.compile_line(bank,line,trace,continuity=continuity,pitch_weight=weight)[0]
            scores.append(joins.optimize(code,bank,line,trace,penalty,0)[0])
        changed+=scores[0]!=scores[1]
        wav=mx.ak.audio(engine.synthesis(q,69))
        ref=features(wav,24000)
        starts=[a for k,a,b,c in mx.grid(line) if k[0]]
        ys=[mx.play(s) for s in scores]
        tracks=[pitch(wav,24000)]+[pitch(y,48000) for y in ys]
        n=min(map(len,tracks))
        p=np.stack([v[:n] for v in tracks])
        ok=np.isfinite(p).all(0)
        if not ok.any():raise ValueError('no common voiced frames')
        coverage+=np.array([np.isfinite(p[0]).sum(),*(np.isfinite(p[0]+v).sum() for v in p[1:]),ok.sum()])
        errors=abs(12*np.log2(p[1:,ok]/p[0,ok])).mean(1)
        rows.append(np.r_[measure(ys[1],ref,starts)-measure(ys[0],ref,starts),errors[1]-errors[0]])
    d=np.stack(rows)
    if not np.isfinite(d).all():raise ValueError('invalid')
    print(json.dumps(dict(side=side,panel=panel,n=len(d),params=params,changed=changed,
        coverage=coverage.tolist(),delta=d.mean(0).tolist(),worst_tenth=np.sort(d,axis=0)[-2:].mean(0).tolist(),
        wins=(d < -1e-7).sum(0).tolist(),losses=(d > 1e-7).sum(0).tolist())))

if __name__=='__main__':run(*map(int,sys.argv[1:]))
