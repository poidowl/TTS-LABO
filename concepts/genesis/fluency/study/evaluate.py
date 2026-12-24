"""Fixed train/test regression. Writes only aggregate metrics to stdout."""
import json
import sys
import numpy as np


def predict(train_x, train_y, test_x):
    m = np.nanmedian(train_x,axis=0)
    train_x = np.where(np.isfinite(train_x),train_x,m)
    mean, scale = train_x.mean(axis=0), np.maximum(train_x.std(axis=0), 1e-9)
    train_x = (train_x-mean)/scale
    test_x = (np.where(np.isfinite(test_x),test_x,m)-mean)/scale
    weights = np.linalg.solve(train_x.T@train_x + 10*np.eye(train_x.shape[1]),
                              train_x.T@(train_y-train_y.mean()))
    return train_y.mean()+test_x@weights


def r(x,y):
    mask = np.isfinite(x) & np.isfinite(y)
    return float(np.corrcoef(x[mask], y[mask])[0,1])


def paired(delta, groups):
    """Resample speakers with all their utterances together, fixing models."""
    codes = np.unique(groups, return_inverse=True)[1]
    sums, counts = np.bincount(codes,weights=delta), np.bincount(codes)
    rng = np.random.default_rng(762)
    sample = rng.integers(len(sums), size=(10000,len(sums)))
    reps = sums[sample].sum(axis=1)/counts[sample].sum(axis=1)
    return dict(change=float(delta.mean()), ci95=np.quantile(reps,[.025,.975]).tolist())


def center(x, group):
    out = x.copy()
    for g in np.unique(group):
        keep = group==g
        if np.isfinite(x[keep]).any():
            out[keep] -= np.nanmean(x[keep])
    return out


def centered_stats(x,y,groups):
    # Use group totals to avoid giving each recording an independent vote.
    xs,ys = center(x,groups),center(y,groups)
    good = np.isfinite(xs) & np.isfinite(ys)
    xs,ys = xs[good],ys[good]
    codes = np.unique(groups[good],return_inverse=True)[1]
    xx,xy,yy = [np.bincount(codes,weights=q) for q in (xs*xs,xs*ys,ys*ys)]
    rows = np.random.default_rng(762).integers(len(xx),size=(10000,len(xx)))
    boot = xy[rows].sum(1)/np.sqrt(xx[rows].sum(1)*yy[rows].sum(1))
    return dict(withinSpeakerR=r(xs,ys),ci95=np.quantile(boot,[.025,.975]).tolist())


def speed_matched(speed, accel, score, groups, tolerance):
    """Only compare the same reader. Count every matched pair, including ties."""
    differences, speakers = [], []
    for k in np.unique(groups):
        idx = np.flatnonzero(groups == k)
        i,j = (idx[t] for t in np.triu_indices(len(idx),1))
        include = (np.maximum(speed[i],speed[j]) <= (1+tolerance)*np.minimum(speed[i],speed[j])+1e-12) & (accel[i]!=accel[j])
        differences.extend(((score[i]-score[j])*np.sign(accel[j]-accel[i]))[include])
        speakers.extend([k]*int(include.sum()))
    diff = np.asarray(differences)
    return dict(tolerance=tolerance, pairs=len(diff), smallerWins=int((diff>0).sum()),
                largerWins=int((diff<0).sum()),ties=int((diff==0).sum()),
                smallerMinusLarger=paired(diff,speakers))


def analyze(data):
    tr, te = data['split']=='train', data['split']=='test'
    spk = data['speaker'][te]
    truth = data['target'].astype(float)
    y = truth[te]
    assert tr.sum()==te.sum()==2500 and not set(spk)&set(data['speaker'][tr])
    results = dict(trainSpeakers=len(set(data['speaker'][tr])), testSpeakers=len(set(spk)),
                   trainTestCommonTexts=len(set(data['prompt'][te])&set(data['prompt'][tr])),
                   testDistinctTexts=len(set(data['prompt'][te])),
                   trainMissing={},testMissing={}, models={},contrasts={},diagnostics={})
    for key in ('rate','clock','spectrum','v3','a3','j3'):
        for part, subset in [('train',tr),('test',te)]:
            results[part+'Missing'][key] = int((~np.isfinite(data[key][subset])).any(axis=1).sum())
    pred = {}
    def model(label, names):
        if names:
            x = np.column_stack([data[key] for key in names])
            p = predict(x[tr],truth[tr],x[te])
        else:
            p = np.repeat(truth[tr].mean(), len(y))
        pred[label] = p
        results['models'][label] = dict(mae=float(np.mean(abs(p-y))), r=r(p,y) if names else None)
    def effect(new, old):
        delta = abs(pred[new]-y)-abs(pred[old]-y)
        results['contrasts'][new+' minus '+old]=paired(delta,spk)
        return delta
    base = ['rate','clock']
    shape = base+['spectrum']
    model('constant',[])
    model('pace',base)
    model('shape',shape)
    effect('pace','constant')
    effect('shape','pace')
    for tag in ['3','1','6']:
        velocity = shape+['v'+tag]
        acc = velocity+['a'+tag]
        model('v'+tag, velocity)
        model('a'+tag, acc)
        model('j'+tag, acc+['j'+tag])
        effect('v'+tag,'shape')
        effect('a'+tag,'v'+tag)
        effect('j'+tag,'a'+tag)
    model('shuffle',shape+['v3','shuffle'])
    model('accOnly',['a3'])
    model('allVane',['spectrum','v3','a3','j3'])
    effect('shuffle','v3')
    effect('a3','shuffle')
    effect('j3','pace')
    # Exploratory, including a comparison at the same speaker's own mean.
    noBreak = data['clock'][te,2]==0
    d = results['diagnostics']
    d['noBreakCount'] = int(noBreak.sum())
    diff = abs(pred['a3']-y)-abs(pred['v3']-y)
    for name, mask in [('noBreak',noBreak),('break',~noBreak)]:
        d[name] = paired(diff[mask],spk[mask])
    for name, col in [('v3',0),('a3',0),('j3',0),('spectrum',2),('rate',2),('clock',2)]:
        feat = data[name][te,col].astype(float)
        d[name] = dict(rawR=r(feat,y), **centered_stats(feat,y,spk))
    d['speedMatched'] = [speed_matched(data['rate'][te,2],data['a3'][te,0],y,spk,t)
                         for t in (.05,.10,.15)]
    return results


if __name__=='__main__':
    with np.load(sys.argv[1], allow_pickle=False) as rows:
        print(json.dumps(analyze(dict(rows)),ensure_ascii=False,allow_nan=False,indent=2))
