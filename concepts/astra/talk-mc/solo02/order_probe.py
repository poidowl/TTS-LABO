"""Order controls for the last 80 ms of voicing. See ORDER.md."""
import argparse
import itertools
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from scipy.io.wavfile import read

from motion import features, load, split, score, N
from release_probe import ROOT, raw, blocks, partial, flags, generate, check


def data(p):
    buf = Path(p).read_bytes()
    n = int.from_bytes(buf[10:14], 'little')
    if (buf[:10] != b"KOE1\x01\x00\xc0\x5d\x00\x00" or
            buf[14:16] != bytes([240,0]) or len(buf) != 16 + 52*((n+239)//240)):
        raise ValueError("expected 24 kHz KOE1 v1, 240 sample hops")
    return np.frombuffer(buf, offset=16, dtype='u1').reshape(-1, 52)


def cuts(m):
    v = m[:, :2].any(axis=1)
    return np.array([i for i in range(8, len(v)-4)
                     if v[i-8:i].all() and not v[i:i+5].any()], dtype=int)


def distance(x):
    # Squared Euclidean distances between all pairs within each endpoint.
    z = x @ x.transpose(0, 2, 1)
    a = np.diagonal(z, axis1=1, axis2=2)
    return a[:, :, None] + a[:, None, :] - 2*z


def order(x, pin):
    # For shapes, lock first and last states. For velocities all seven
    # steps can move because a permutation preserves the displacement.
    n = x.shape[1]
    p = np.array(list(itertools.permutations(range(int(pin), n-int(pin)))))
    if pin:
        p = np.pad(p, ((0,0),(1,1)), constant_values=(0,n-1))
    if not len(x):
        raise ValueError("no qualifying releases")
    if len(x) > 64:
        parts = [order(x[i:i+64], pin) for i in range(0, len(x), 64)]
        return tuple(np.concatenate(a) for a in zip(*parts))
    costs = distance(x)[:,p[:,:-1],p[:,1:]].sum(-1)
    original = costs[:,:1]
    rank = ((costs < original) + 0.5*(costs == original)).mean(1)
    return rank, original[:,0] / np.maximum(costs.mean(1),1e-12)


def paths(files):
    out = []
    for p in files:
        m = data(p)
        for i in cuts(m):
            z = m[i-8:i,4:32].astype(float)
            # Integer scaling keeps equal costs tied. Remove global gain.
            out.append(z*28 - z.sum(1, keepdims=True))
    return np.asarray(out)


def ranks(files):
    z = paths(files)
    print(len(z), 'ends')
    if not len(z):
        raise ValueError("no qualifying releases")
    for name,x,pin in [('levels',z,True),('steps',np.diff(z,axis=1),False)]:
        rank, ratio = order(x,pin)
        print(name, 'rank quartiles',np.round(np.percentile(rank,[25,50,75]),4),
              'below 5%',int((rank<.05).sum()),'cost ratio',round(np.median(ratio),3))


def continuity(x):
    # Compare joint displacement with the same two steps at right angles.
    step = np.diff(x,axis=1)
    pair = step[:,1:]+step[:,:-1]
    power = np.sum(step*step,axis=2)
    return np.sum(pair*pair,axis=(1,2))/np.maximum(np.sum(power[:,1:]+power[:,:-1],axis=1),1e-12)


def shape(windows):
    # Unshared 10 ms Hann windows at the encoded time base.
    x=windows.reshape(len(windows),8,240)
    power=abs(np.fft.rfft(x*np.hanning(240)))**2
    bands=np.add.reduceat(power,[1,4,7,11,15,21,30,41,55,75,108],axis=2)[:,:,:-1]
    return np.sqrt(bands/np.maximum(bands.sum(2,keepdims=True),1e-18))


def energy(shape, hz):
    freq = np.arange(1, int(10800/hz)+1)*hz
    k = 1/.00437
    grid = (70+k)*((10800+k)/(70+k))**(np.arange(28)/27)-k
    db = np.interp(np.log(freq+k), np.log(grid+k), shape)
    return 10*np.log10(np.sum(10**(db/10)))


def edit(m, mode, seed):
    out = m.copy()
    rng = np.random.default_rng(seed)
    errors = []
    for end in cuts(m):
        region = slice(end-8, end)
        x = m[region,4:32]*0.5-95
        if mode == 'shuffle':
            y = x.copy()
            y[1:-1] = rng.permutation(x[1:-1])
        elif mode == 'reverse':
            y = x.copy()
            y[1:-1] = x[1:-1][::-1]
        elif mode == 'steps':
            y = x.copy()
            y[1:] = x[0] + rng.permutation(np.diff(x,axis=0)).cumsum(0)
        else:
            raise ValueError(mode)
        for j in range(1,7):
            i = end-8+j
            f = int.from_bytes(m[i,:2].tobytes(),'little')/32
            original = energy(x[j],f)
            shape = y[j]+original-energy(y[j],f)
            out[i,4:32] = np.rint((shape+95)*2).clip(0,255)
            errors.append(abs(energy(out[i,4:32]*0.5-95,f)-original))
    assert np.array_equal(m[:,:4],out[:,:4]) and np.array_equal(m[:,32:],out[:,32:])
    return out, max(errors)


def experiment(ref, koe, replay, repeats):
    original = data(koe)
    if repeats < 1:
        raise ValueError("need positive repeats")
    header = koe.read_bytes()[:16]
    ends = cuts(original)
    if not len(ends):
        raise ValueError('no qualifying releases')
    if len(raw(ref)) != int.from_bytes(header[10:14], "little"):
        raise ValueError("reference length mismatch")
    blocks = load(ref)
    # Use original reference activity and the same window locations in every arm.
    def local(y):
        return continuity(shape(np.array([y[(i-8)*240:i*240] for i in ends])))
    print('reference',len(ends),np.median(local(raw(ref))))
    def offsets(y):
        return [np.median(local(np.roll(y, -shift))) for shift in (-120,0,120)]
    calibration = list(split(blocks))
    selected = np.zeros(len(blocks),dtype=bool)
    for i in ends:
        selected[(i-7)//10:(i-2)//10+1] = True
    masks = [sel & features(fold[2])[0] for sel,fold in
             zip(np.array_split(selected,5),calibration)]
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)/'test.koe'
        pcm = Path(tmp)/'test.f32'
        for mode in ['unaltered','reverse','shuffle','steps']:
            results = []
            for seed in range(repeats if mode in ['shuffle','steps'] else 1):
                m,error = (original,0) if mode=='unaltered' else edit(original,mode,seed)
                path.write_bytes(header+m.tobytes())
                subprocess.run([replay.resolve(), path, pcm],check=True)
                y = np.fromfile(pcm,'<f4').astype(float)
                if len(y)//N != len(blocks):
                    raise ValueError('reference and payload lengths differ')
                rates = []
                for (train, cutoff, _), part, keep in zip(calibration,
                        np.array_split(y[:len(blocks)*N].reshape(-1,N),5), masks):
                    _, v = features(part)
                    rates.extend(score(train,v[keep])[0]/cutoff)
                _, v = features(np.array([y[(i-8)*240:(i+2)*240] for i in ends]))
                if seed == 0:
                    print(mode, 'C at -5, 0, +5 ms', np.round(offsets(y),3))
                stat = local(y)
                if mode == 'unaltered':
                    baseline = stat
                results.append([np.median(stat), (stat < baseline).sum(), sum(np.array(rates)>1), np.median(rates),
                                *np.median(v[:,[3,5,6]],axis=0), error])
            print(mode, len(rates), 'median_C lower_than_replay flags ratio rank turn bend power_error_dB')
            print(np.round(np.percentile(results,[0,50,100],axis=0),4),flush=True)


def report(ref, lines, rate, folder):
    folds=list(split(blocks(raw(ref))))
    clips={k:[] for k in ('edge','both','linked')}
    stats={k:[] for k in clips}
    for line in lines:
        for mode in clips:
            m,y=generate(ROOT/mode,line,rate,folder)
            if mode=='edge':
                original=m
                idx=partial(blocks(y))
            check(original,m)
            clips[mode].extend(y[(i-8)*240:i*240] for i in cuts(m))
            active, alarm=flags(blocks(y),folds)
            stats[mode].append((idx.sum(),alarm[idx].sum(),active.sum(),alarm[active].sum()))
    for mode in clips:
        a,b,c,d=np.sum(stats[mode],axis=0)
        t=continuity(shape(np.array(clips[mode])))
        print(rate, mode, len(t), np.round(np.percentile(t,[10,50,90]),3),
              round(100*b/a,2), round(100*d/c,2),flush=True)

if __name__ == '__main__':
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest='task', required=True)
    sub.add_parser('rank').add_argument('files', nargs='+', type=Path)
    test = sub.add_parser('replay')
    test.add_argument('ref', type=Path)
    test.add_argument('koe', type=Path)
    test.add_argument('binary', type=Path)
    test.add_argument('--repeats', type=int, default=12)
    sub.add_parser('synth').add_argument('ref', type=Path)
    args = p.parse_args()
    if args.task == 'rank':
        ranks(args.files)
    elif args.task == 'replay':
        experiment(args.ref, args.koe, args.binary, args.repeats)
    else:
        with tempfile.TemporaryDirectory() as tmp:
            for rate in (1., 0.65, 1.6):
                report(args.ref, (ROOT/'more.txt').read_text().splitlines(), rate, Path(tmp))
