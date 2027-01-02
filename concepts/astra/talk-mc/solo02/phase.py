"""Check dependence on block alignment using the same reference calibration."""
from pathlib import Path
import subprocess
import sys
import tempfile

import numpy as np
from scipy.io.wavfile import read
from motion import load, split, features, score, N

def main(ref, engine):
    calibration = list(split(load(ref)))
    lines = Path(__file__).with_name('lines.txt').read_text().splitlines()
    records = []
    with tempfile.TemporaryDirectory() as tmp:
        for line in lines:
            subprocess.run([Path(engine).resolve(), line, str(Path(tmp)/'clip')], check=True)
            x = read(Path(tmp)/'clip.wav')[1].astype(float)
            for offset in (0, 25, 50, 75):
                buf = x[24*offset:]
                keep, vals = features(buf[:len(buf)//N*N].reshape(-1, N))
                alarms = np.mean([score(t, vals)[0] > c for t,c,_ in calibration], axis=0)
                for i in np.flatnonzero(keep):
                    records.append((offset, vals[i,-1] < 9, alarms[i]))
    data = np.array(records)
    for offset in (0, 25, 50, 75):
        for partial in (0,1):
            subset = data[(data[:,0]==offset) & (data[:,1]==partial),2]
            print(offset, 'partial' if partial else 'full', len(subset), round(subset.mean()*100, 2))

if __name__ == '__main__':
    main(*sys.argv[1:])
