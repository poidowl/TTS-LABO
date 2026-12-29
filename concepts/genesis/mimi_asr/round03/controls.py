"""Negative controls, deterministic and independent of speech."""
import sys
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfilt
from scipy.io import wavfile
out = Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)
x = np.random.default_rng(5603).standard_normal(16000*4)
for key, freqs in [('silence', None), ('fan', (60, 480)), ('hiss', (3000,7000)), ('wide', (60,7000))]:
    y = np.zeros_like(x)
    if freqs:
        y = sosfilt(butter(4,freqs,btype='bandpass',fs=16000,output='sos'),x)
        y *= .03/y.std()
    wavfile.write(out / (key+'.wav'),16000,np.rint(y*32767).astype('<i2'))
