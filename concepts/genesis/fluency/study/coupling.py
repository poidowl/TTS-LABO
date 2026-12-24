"""Exploratory: do D changes move together with spectral and level changes?"""
import io
import json
import tarfile
import sys
from pathlib import Path
import numpy as np
from measure import wav,series,motion
from evaluate import predict,paired,center,r


def correlations(y,x):
    """Sign of lag gives ordering. All 3 comparisons use the same valid centers."""
    if len(y) < 7:
        return np.full(3,np.nan)
    ym = y[3:-3]
    shifted = np.stack([x[:-6],x[3:-3],x[6:]])
    valid = np.isfinite(ym) & np.isfinite(shifted).all(axis=0)
    if valid.sum()<12:
        return np.full(3,np.nan)
    resp = ym[valid]-ym[valid].mean()
    support = shifted[:,valid]
    support -= support.mean(axis=1,keepdims=True)
    norm = np.linalg.norm(support,axis=1)*np.linalg.norm(resp)
    return np.divide(support@resp,norm,out=np.full(3,np.nan),where=norm>1e-10)


def coordination(x,rate):
    level,step,d = series(x,rate)
    v,a,_ = motion(d,3)
    # Move the distance series from step midpoints onto the frame centers.
    flux = np.r_[np.nan,(step[:-1]+step[1:])/2,np.nan]
    power = np.log(np.maximum(level,1e-10))
    power[~np.isfinite(flux)] = np.nan
    # Require a continuous above-floor portion for the whole measurement,
    # from t-90 ms to t+90 ms. Keep this mask also for level/flux controls.
    ok = np.convolve(np.isfinite(flux).astype(float),np.ones(19),mode='same') == 19
    if len(level) < 19:
        return np.full((4,3),np.nan)
    def derivative(x):
        diff = np.full(len(x),np.nan)
        diff[3:-3] = (x[6:]-x[:-6])/2
        return diff
    f, l = derivative(flux), derivative(power)
    return np.stack([correlations(np.where(ok,first,np.nan),second)
                     for first,second in [(f,l),(v,f),(a,f),(a,l)]])


def read(path):
    outs, ids = {}, {}
    with tarfile.open(path,'r|gz') as archive:
        for item in archive:
            name = Path(item.name)
            if not item.isfile():
                continue
            if name.suffix.lower()=='.wav':
                outs[name.stem] = coordination(*wav(io.BytesIO(archive.extractfile(item).read())))
            if name.name=='utt2spk':
                ids[name.parent.name] = sorted(t.split()[0] for t in archive.extractfile(item).read().decode().splitlines())
    return np.stack([outs[uid] for part in ['train','test'] for uid in ids[part]])


def results(rows,co):
    tr,te = rows['split']=='train',rows['split']=='test'
    y = rows['target'].astype(float)
    groups = rows['speaker'][te]
    out = {}
    for k,block in enumerate(['fluxLevel','vFlux','aFlux','aLevel']):
        vals = co[te,k]
        out[block] = dict(valid=int(np.isfinite(vals[:,1]).sum()),mean=np.nanmean(vals,axis=0).tolist(),
                          rawR=[r(a,y[te]) for a in vals.T],
                          withinSpeakerR=[r(center(a,groups),center(y[te],groups)) for a in vals.T])
    base = np.column_stack([rows[k] for k in ['rate','clock','spectrum','v3','a3']])
    def err(mat):
        return abs(predict(mat[tr],y[tr],mat[te])-y[te])
    motionOnly = err(base)
    control = err(np.column_stack([base,co[:,0]]))
    added = err(np.column_stack([base,co.reshape(len(y),-1)]))
    out['levelFluxControl'] = paired(control-motionOnly,groups)
    out['additionalVaneCoupling'] = paired(added-control,groups)
    out['mae'] = [float(u.mean()) for u in (motionOnly,control,added)]
    return out


if __name__=='__main__':
    with np.load(sys.argv[2],allow_pickle=False) as rows:
        print(json.dumps(results(dict(rows),read(sys.argv[1])),allow_nan=False,indent=2))
