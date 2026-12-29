from adapt import *
rows=load_manifest('training/120.jsonl')
model=r.train(rows)
f=r.measure(Path('confirm/wavs/012.wav'))
for name,m,dof in [('base',model,0),('pause',pause(model),0),('t',model,35),('t-pause',pause(model),35)]:
    result=r.decode(m,robust(m,f,dof))
    print(name,m.transitions[m.labels.index('_'),m.labels.index('_')],[(x['lo'],x['hi'],x['symbol']) for x in result['segments'] if x['lo']<79])
