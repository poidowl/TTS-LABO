"""Leave out each contiguous span of measurement centers, retaining paired times."""
import csv
from itertools import combinations
import sys
import numpy as np
from ear import STAGES

def width(values):
    return np.subtract(*np.percentile(abs(values), [90, 10], axis=-1))

def audit(ms, traces, common, span_ms=180):
    if span_ms <= 0 or len(ms) < 2 or not np.all(np.diff(ms) == 5):
        raise ValueError("Expected 5 ms centers and positive span")
    if traces.ndim != 3 or traces.shape[1:] != (3, len(ms)) or len(traces)<2:
        raise ValueError("Expected at least two inputs with three stages")
    if not np.isfinite(traces[..., common]).all() or common.sum()<2:
        raise ValueError("Insufficient finite paired data")
    base = width(traces[..., common])
    for start in ms[ms + span_ms <= ms[-1] + 5]:
        keep = common & ((ms < start) | (ms >= start + span_ms))
        n = int(keep.sum())
        if n < 2 or n == common.sum():
            continue
        w = width(traces[..., keep])
        for a,b in combinations(range(len(traces)),2):
            for s,label in enumerate(STAGES):
                yield (start,start+span_ms,n,a+1,b+1,label,
                       base[b,s]-base[a,s],w[b,s]-w[a,s])

if __name__ == '__main__':
    rows = np.loadtxt(sys.stdin, delimiter=',', skiprows=1, ndmin=2)
    out = csv.writer(sys.stdout)
    out.writerow('start_ms,end_exclusive_ms,n,a,b,stage,full_b_minus_a,kept_b_minus_a'.split(','))
    for row in audit(rows[:,0],rows[:,2:].T.reshape(-1,3,len(rows)),rows[:,1]==1):
        out.writerow(row)
