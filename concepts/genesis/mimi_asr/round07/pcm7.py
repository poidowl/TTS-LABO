"""Common gain retry only on a failed mixed-PCM quantization check."""

import numpy as np
from corrupt import SEED, mix, realization
from scipy.io.wavfile import read


def precise(path, kind, i, seed=SEED, snr=10):
    try:
        return realization(path, kind, i, seed, snr)
    except ValueError as exc:
        if str(exc) != "target SNR not attained after PCM quantization":
            raise
        sr, x = read(path)
        gain = min(128, 32766 // int(np.max(np.abs(x.astype(float)))))
        if gain < 2:
            raise
        # Exact integer rescaling before computing noise RMS also scales the
        # same noise realization. All other post-mix checks remain in force.
        return sr, mix(
            (x.astype(np.int32) * gain).astype("<i2"), sr, kind, seed * 10000 + i, snr
        )
