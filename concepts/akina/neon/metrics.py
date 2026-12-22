"""Offline private scorecard for generated PCM16, on the original sample clock."""
import os
os.umask(0o077)
os.environ["OPENBLAS_NUM_THREADS"] = "1"
import argparse
from pathlib import Path
import json
import numpy as np
from scipy.fft import rfft
from scipy.io.wavfile import read

WIN, HOP, SR = 512, 480, 48000
HANN = np.hanning(WIN)
ERB = 21.4 * np.log10(1 + .00437 * np.asarray([70,10800]))
CENTRES = (10**(np.linspace(*ERB,64) / 21.4) - 1) / .00437
WIDTH = np.maximum(SR/WIN, .12 * CENTRES)
LOW = np.maximum(1, np.floor((CENTRES - WIDTH/2)*WIN/SR).astype(int))
HIGH = np.minimum(WIN//2, np.ceil((CENTRES + WIDTH/2)*WIN/SR).astype(int))
FILTER = np.zeros((WIN//2+1, len(LOW)))
for i, (lo, hi) in enumerate(zip(LOW, HIGH)):
    FILTER[lo:hi+1, i] = 1 / (hi - lo + 1)

def source(path):
    sr, samples = read(path, mmap=True)
    assert sr == SR and samples.ndim == 1 and samples.dtype == np.int16
    return samples

def frame(x, first, end):
    # Same windows, floors, bin edges & RMS activity threshold as
    # neon/koe3_audit/audit_koe3.mjs. Also report the final two 10ms starts.
    width = (end - first - 1) * HOP + WIN
    block = x[first*HOP:first*HOP+width].astype(float)/32768
    if len(block)<width:
        block = np.pad(block, (0, width-len(block)))
    rows = np.lib.stride_tricks.sliding_window_view(block, WIN)[::HOP]
    env = np.log10(np.sqrt(np.mean(rows*rows, axis=1)) + 1e-6)
    power = np.abs(rfft(rows * HANN, workers=1))**2
    return env, 10*np.log10(power @ FILTER + 1e-12)

def stats(x):
    if not len(x): return None
    return dict(mean=float(x.mean()),p90=float(np.quantile(x,.9)),max=float(x.max()))

def run(d):
    stems=['full', 'partials', 'guided', 'three', 'four']
    if (d/'hybrid.wav').is_file(): stems += ['hybrid']
    x = source(d/'input.wav')
    data = {name: source(d/(name+'.wav')) for name in stems}
    assert all(len(v)==len(x) for v in data.values())
    count=(len(x)+HOP-1)//HOP
    starts=np.arange(count)*10
    def blank(): return np.empty(count)
    all_data={'ms':starts,'input_rmsLog':blank()}
    for name in stems:
        for key in ('rmsLog', 'env_d', 'mae_db', 'low_mae_db', 'high_mae_db'):
            all_data[name+'_'+key]=blank()
    for i in range(0, count, 512):
        j=min(count, i + 512)
        env, spec = frame(x,i,j)
        all_data['input_rmsLog'][i:j] = env
        for name, y in data.items():
            e, s = frame(y,i,j)
            diff=np.abs(s-spec)
            all_data[name+'_rmsLog'][i:j] = e
            all_data[name+'_env_d'][i:j] = np.abs(env-e)
            all_data[name+'_mae_db'][i:j] = diff.mean(axis=1)
            all_data[name+'_low_mae_db'][i:j] = diff[:,CENTRES<3000].mean(axis=1)
            all_data[name+'_high_mae_db'][i:j] = diff[:,CENTRES>=3000].mean(axis=1)
    active=all_data['input_rmsLog']>-2.5
    all_data['active']=active
    csv=d/'metrics.csv'
    if csv.exists() or csv.with_suffix('.json').exists():
        raise FileExistsError('Use a fresh metrics destination')
    np.savetxt(csv,np.column_stack(list(all_data.values())),fmt=['%d']+['%.17g']*(len(all_data)-2)+['%d'],
               delimiter=',',header=','.join(all_data),comments='')
    report = dict(sample_rate=SR, samples=len(x), hop=HOP, window=WIN,
        spectral_definition='Hann symmetric. 64 ERB-spaced centres 70-10800 Hz, mean squared FFT magnitudes per band including both bin bounds. Mean abs difference of 10log10(P + 1e-12).',
        envelope_definition='mean abs difference of log10(rms+1e-6). Active input if log > -2.5. No lag or gain correction.',
        bands_hz=CENTRES.tolist(), bins_inclusive=list(map(list,zip(LOW.tolist(),HIGH.tolist()))))
    for label, mask in [('all',starts>=0),('repo_audit',np.arange(count)<max(1,(len(x)-WIN)//HOP))]:
        a=mask&active
        q=mask&~active
        section=dict(n=int(mask.sum()),n_active=int(a.sum()),n_quiet=int(q.sum()))
        for name in stems:
            mae=all_data[name+'_mae_db']
            envd=all_data[name+'_env_d']
            ind = np.where(a)[0][np.argmax(mae[a])] if a.any() else None
            section[name]=dict(mae_db=stats(mae[mask]),mae_active_db=stats(mae[a]),mae_quiet_db=stats(mae[q]),
                active_env_d=stats(envd[a]),quiet_env_d=stats(envd[q]),
                low_mae_active_db=stats(all_data[name+'_low_mae_db'][a]),
                high_mae_active_db=stats(all_data[name+'_high_mae_db'][a]),
                worst_active_ms=int(starts[ind]) if ind is not None else None)
        for new,base in [('partials','full'),('guided','partials'),('guided','full'),('three','full')]:
            delta=all_data[new+'_mae_db']-all_data[base+'_mae_db']
            pos=np.where(a)[0]
            if not len(pos): continue
            bad=pos[np.argmax(delta[a])]
            good=pos[np.argmin(delta[a])]
            rec = dict(better=int(np.sum(delta[a]<0)),worse=int(np.sum(delta[a]>0)),tied=int(np.sum(delta[a]==0)),
                worst_ms=int(starts[bad]),worst_change_db=float(delta[bad]),
                best_ms=int(starts[good]),best_change_db=float(delta[good]))
            for sign,idx in [('worst',bad),('best',good)]:
                rec[sign+'_mae_db']={k:float(all_data[k+'_mae_db'][idx]) for k in stems}
            section[new+'-vs-'+base]=rec
        report[label]=section
        print(label,section['n'],section['n_active'],section['n_quiet'])
        for name in stems:
            print(name,*[round(section[name][k]['mean'], 6) if section[name][k] else None for k in ('mae_db','mae_active_db','quiet_env_d')])
        if label!='repo_audit':
            for k in ('partials-vs-full','guided-vs-partials','guided-vs-full'):print(k,section[k])
    csv.with_suffix('.json').write_text(json.dumps(report,indent=2)+'\n')

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('folder',type=Path)
    run(ap.parse_args().folder)
