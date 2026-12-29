"""One realignment of the non-timed training recordings only; fixed scripts."""
from mixtures import *

def make_view(F,S,name,kind='motion',leaves=8):
    t=time.time()
    pack,x,y=train_view(F,S,kind)
    np.savez(name+'.npz',**pack)
    model=fitmix(pack,x,y,leaves)
    np.savez('mix-'+name+'.npz',**model)
    print(name,leaves,len(model['mu']),bytes_in(model),round(time.time()-t,3),flush=True)
    return model
if __name__=='__main__':
    F,S=data_set()
    model=load('mix-motion.npz')
    m=model_of(model)
    ref=read('cvtrain/phones.json')
    sec=[]
    for i,name in enumerate(sorted(ref)):
        f=F[480+i]
        cost=mixcost(f,model)/6
        sec.append(align(m,cost,ref[name],f['level']))
        if i%100==99:print(i+1,flush=True)
    Path('alignment2.json').write_text(json.dumps(sec))
    S[480:]=sec
    pack=make_view(F,S,'second',leaves=16)
    groups=['dev','multi']
    test=[raw(p) for p in groups]
    arrays=[[mixcost(f,pack) for f in fs] for fs in test]
    evaluate(model_of(pack),arrays,groups)
