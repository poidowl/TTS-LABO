"""G04. Synthetic burst + sustained friction, 10 ms frame retiming.
Compare level trajectories and extra/missing peaks. No recordings or network.
"""
import argparse
import json
import time
from pathlib import Path
import numpy as np

SEED = 41307
MODES = ['nearest', 'linear', 'attenuate_repeat', 'split_linear']


def batch(rng, size, xp, tensor):
    def draw(low, high):
        return tensor(rng.integers(low, high, (size, 1)).astype('float32'))
    m = draw(8, 20)
    n = m + draw(1, 15)
    c = draw(3, 7)
    goal = xp.minimum(n-2, c + draw(-1, 4))
    width = draw(5, 17) / 10
    peak = draw(25, 80) / 100
    noise = draw(0, 25) / 100
    j = tensor(np.arange(34, dtype='float32')[None, :])
    valid = j < n

    def envelope(t, length):
        return xp.exp(-0.5*((t-peak*length)/width)**2) + noise*(t < length)

    target = envelope(j+.5, goal) * valid
    pos = (j+.5)*m/n
    split = xp.where(j < goal, (j+.5)*c/goal, c+(j+.5-goal)*(m-c)/(n-goal))
    def linear(t):
        t = xp.minimum(m-1, xp.maximum(t-.5, t*0))
        lo = xp.floor(t)
        return envelope(lo+.5, c)*(1-(t-lo))+envelope(lo+1.5, c)*(t-lo)
    near = envelope(xp.floor(pos)+.5, c)
    repeated = xp.floor(pos) == xp.floor(pos-m/n)
    def peaks(y):
        z = y[:,1:-1]
        return ((z>y[:,:-2]) & (z>=y[:,2:]) & (z>.25)).sum(1)
    count = peaks(target)
    rows = []
    for y in [near, linear(pos), near*(1-.292054*repeated), linear(split)]:
        y = y*valid
        loss = ((y-target)**2).sum(1)/n[:,0]
        delta = peaks(y)-count
        rows.append(xp.stack([loss, (delta>0)*1., (delta<0)*1.],1))
    result = xp.stack(rows,1)
    return result, (count==1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='G04.json')
    args = ap.parse_args()
    import torch
    if not torch.cuda.is_available():
        raise RuntimeError('CUDA required')
    start = time.monotonic()
    rng = np.random.default_rng(SEED)
    total = np.zeros((4,3))
    wins = np.zeros(4)
    n = 0
    for step in range(128):
        values, mask = batch(rng, 16384, torch, lambda x: torch.as_tensor(x,device='cuda'))
        v = values[mask]
        total += v.sum(0).cpu().numpy()
        wins += (v[:,:,0]<v[:,0:1,0]).sum(0).cpu().numpy()
        n += len(v)
        if time.monotonic()-start > 360:
            raise TimeoutError('compute limit')
    assert n and np.isfinite(total).all()
    report = dict(run='G04-colab-01',device=torch.cuda.get_device_name(),seed=SEED,
                  generated=128*16384,single=n,seconds=round(time.monotonic()-start,2),
                  modes=MODES,metrics=['mse','extra_rate','missing_rate'],
                  means=(total/n).round(8).tolist(),lower_mse_than_nearest=wins.astype(int).tolist())
    payload = json.dumps(report,separators=(',',':'))
    Path(args.out).write_text(payload+'\n')
    print(payload,flush=True)


if __name__ == '__main__':
    main()
