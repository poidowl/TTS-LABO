"""Paired style probe. dim19 direction participation ratio, 24k input,
24 equal bands up to 8kHz. Compare native and shared prosody separately."""
import numpy as np
from style_clock import mx, LINES
from clock_audio import NEW_LINES

def trajectory(wave):
    windows=np.lib.stride_tricks.sliding_window_view
    frames=windows(np.pad(wave,360),720)[::240]
    power=abs(np.fft.rfft(frames*np.hanning(720)))[:,1:241]**2
    bands=np.sqrt(power.reshape(-1,24,10).sum(2))
    norm=lambda x:np.linalg.norm(x,axis=1,keepdims=True)
    level=norm(bands)
    steps=np.diff(bands/level.clip(1e-10),axis=0)
    x=windows(steps/norm(steps).clip(1e-10),12,axis=0)
    g=x.transpose(0,2,1)@x
    d=np.trace(g,axis1=1,axis2=2)**2/(g*g).sum((1,2)).clip(1e-10)
    d[np.median(windows(level.ravel(),13),axis=1)<level.max()*.03]=np.nan
    return d

def measure(wave, line):
    d=trajectory(wave)
    # Centers 6 and 9 frames after start, midpoint at 7.5.
    time=np.arange(len(d)-3)+7.5
    change=abs(d[3:]-d[:-3])
    return [(key,change[(time>=a)&(time<b)]) for key,a,b,_ in mx.grid(line)]

def run(engine, shared=False, texts=LINES):
    results=[]
    for text in texts:
        group=[]
        for style in range(69,74):
            q=engine.create_audio_query(text,69 if shared else style)
            group.append(measure(mx.ak.audio(engine.synthesis(q,style)),mx.ak.rows(q.accent_phrases)))
        if any([k for k,_ in v]!=[k for k,_ in group[0]] for v in group):raise ValueError('phones')
        values=[]
        for units in zip(*group):
            spans=[v[np.isfinite(v)] for k,v in units]
            if min(map(len,spans))>=3:
                values.append([[np.mean(v),np.max(v),len(v)] for v in spans])
        results.append(np.array(values))
    # Columns follow style IDs 69 through 73. Count paired sentence wins.
    for metric in range(3):
        line=np.array([r[:,:,metric].mean(0) for r in results])
        print(shared,len(texts),('mean_change','peak_change','valid_steps')[metric],line.mean(0).round(3), (line>line[:,0:1]).sum(0),flush=True)
    a=np.concatenate(results)[:,:,1]
    print('paired peaks',len(a),(a>a[:,:1]).sum(0),'above normal p90',(a>np.quantile(a[:,0],.9)).sum(0),flush=True)

if __name__=='__main__':
    engine=mx.ak.Engine()
    run(engine)
    run(engine,True)
    run(engine,False,NEW_LINES)
