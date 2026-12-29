"""Alternatives for each phase of each phone from deterministic splits of training frames."""
from heavy import *

def separate(a,limit,leaf=180):
    # Deterministic divisive k-means. Direction initialized by principal motion.
    groups=[np.arange(len(a))]
    while len(groups)<limit:
        which=int(np.argmax(list(map(len,groups))))
        if len(groups[which])<2*leaf:break
        indices=groups.pop(which)
        x=a[indices]
        z=x-x.mean(0)
        axis=eigh(z.T@z,subset_by_index=[z.shape[1]-1,z.shape[1]-1])[1][:,-1]
        axis*=np.sign(axis[np.abs(axis).argmax()]) or 1.
        dist=z@axis
        side=dist>np.median(dist)
        for _ in range(5):
            if not side.any() or side.all():break
            left,right=x[~side].mean(0),x[side].mean(0)
            candidate=(x-(left+right)/2)@(right-left)>0
            if min(sum(candidate),len(candidate)-sum(candidate))<leaf//2:break
            side=candidate
        if not side.any() or side.all():groups.append(indices); break
        groups.extend([indices[~side],indices[side]])
    return groups
def fitmix(pack,u,y,limit):
    centres=[];covs=[];logw=[];index=[]
    idx=np.argsort(y,kind='stable')
    k=len(pack['mu'])
    bounds=np.searchsorted(y[idx],np.arange(k+1))
    priors=np.linalg.inv(pack['p'])
    for i in range(k):
        x=u[idx[bounds[i]:bounds[i+1]]]
        index.append(len(centres))
        pieces=separate(x,limit)
        if len(pieces)==1:
            centres.append(pack['mu'][i])
            covs.append(priors[i]);logw.append(0.)
            continue
        for j in pieces:
            subs=x[j]
            mu=subs.mean(0)
            z=subs-mu
            scatter=(z.T@z+70*priors[i])/(len(j)+70)+np.eye(x.shape[1])*.012
            centres.append(mu)
            covs.append(scatter)
            logw.append(np.log(len(j)/len(x)))
    mat=np.stack(covs)
    return dict(center=pack['center'],A=pack['A'],kind=pack['kind'],labels=pack['labels'],trans=pack['trans'],dur=pack['dur'],
                mu=np.stack(centres),p=np.linalg.inv(mat),det=np.linalg.slogdet(mat)[1],index=np.asarray(index),logw=np.asarray(logw))

def mixcost(f,pack):
    x=project(f,pack)
    c=fastcost(x,(pack['mu'],pack['p'],pack['det']))
    if 'index' in pack:
        c=-np.logaddexp.reduceat(pack['logw'][None,:]-c,pack['index'],axis=1)
    return c.reshape(len(x),-1,3)
def bytes_in(p):return sum(v.nbytes for v in p.values())

if __name__=='__main__':
    groups=['dev','multi']
    test=[raw(p) for p in groups]
    for name in sys.argv[1:]:
        started=time.time()
        origin=load(name+'.npz')
        data=load('projected-'+name+'.npz')
        pack=fitmix(origin,data['u'],data['y'],8)
        np.savez('mix-'+name+'.npz',**pack)
        print(name,len(pack['mu']),bytes_in(pack),time.time()-started,flush=True)
        arrays=[[mixcost(f,pack) for f in fs] for fs in test]
        evaluate(model_of(pack),arrays,groups)
