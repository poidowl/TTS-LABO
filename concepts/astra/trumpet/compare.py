"""Generate local listening controls and a three-way spectrogram."""
from pathlib import Path
import hashlib
import subprocess
import sys
import wave

import numpy as np
from scipy.signal import stft
from matplotlib.figure import Figure

station, destination = sys.argv[1:]
out = Path(destination).resolve()
tool = Path(__file__).with_name("replay.mjs")
data = subprocess.check_output(["node", tool, station])
tracks = np.frombuffer(data, "<f8").reshape(5, 169920)
if not np.array_equal(tracks[1] - tracks[0], tracks[2]):
    raise ValueError("periodic difference mismatch")
gain = 7.902129013580347
samples = np.rint(tracks * gain * 32767)
# Gains inside the intervals compatible with every original PCM sample.
for i, level in enumerate([3.60672399, 3.59868888]):
    samples[i] = np.rint(tracks[i] * level * 32767)
# Fit full renders with one common attenuation to avoid clipping.
samples[3:] = np.rint(tracks[3:] * 4 * 32767)
if np.max(abs(samples)) > 32767:
    raise ValueError("would clip")
out.mkdir(exist_ok=False)
for name, y in zip(["apple", "gorilla", "trumpet", "dm02", "s14"], samples):
    with wave.open(str(out / (name + ".wav")), "wb") as w:
        w.setparams((1, 2, 48000, 0, "NONE", "NONE"))
        w.writeframes(y.astype("<i2").tobytes())
for name, expected in [
    ("apple", "1ffcbb0761e2b6568e84e50dc30fbe8d6866e88ee8034c57f28b958d44697ce4"),
    ("gorilla", "aa69f217306fbeed6508eb4155dd60065e69413cdb86b371ff01575ba18db7cc"),
]:
    if hashlib.sha256((out / (name + ".wav")).read_bytes()).hexdigest() != expected:
        raise ValueError(name + " reference mismatch")
sha = hashlib.sha256((out / "trumpet.wav").read_bytes()).hexdigest()
if sha != "33c7b6febd40a2c470f664260f27456030e421a012bcc00ce1edbe2e1df65865":
    raise ValueError("Listening reference mismatch: " + sha)
print("Verified trumpet.wav", sha)
for start, end in [(1220, 1360), (2340, 2410), (2770, 2860)]:
    print(start, end, "ms, nonzero samples in trumpet, S14",
          np.count_nonzero(samples[[2, 4], start*48:end*48], axis=1))

fig = Figure(figsize=(14, 9), layout="constrained")
axes = fig.subplots(3, 1, sharex=True)
fig.suptitle("DM02   /   Trumpet   /   S14     •     same score, 48 kHz, 24 ms Hann, 2 ms hop")
for ax, i, title in zip(axes, [3, 2, 4], [
    "DM02   •   9253889 full synthesis, S14 score",
    "Trumpet   •   periodic component of 9253889 minus bc13917",
    "S14   •   station synthesis",
]):
    f, t, z = stft(samples[i]/32768, 48000, nperseg=1152,
                   noverlap=1056, nfft=2048, window="hann")
    z[1:-1] *= 2
    db = 20*np.log10(np.maximum(abs(z), 1e-12))
    edge = f[1]/2000
    im = ax.imshow(db[:513], origin="lower", aspect="auto", cmap="magma",
                   extent=(-.001, t[-1]+.001, -edge, 12+edge),
                   interpolation="nearest", vmin=-100, vmax=-20)
    ax.set(xlim=(0, t[-1]), ylim=(0, 12), ylabel="kHz")
    ax.set_title(title, loc="left")
    ax.set_xticks(np.arange(0, 3.51, .25))
    ax.grid(alpha=.12)
    for a, b, label in [(1.22, 1.36, "s"), (2.34, 2.41, "ch"), (2.77, 2.86, "i")]:
        ax.plot([a, b], [11.8]*2, color="cyan", lw=2)
        ax.text((a+b)/2, 11.4, label, va="top", ha="center", color="cyan",
                bbox=dict(facecolor="black", alpha=.7, pad=1))
axes[-1].set_xlabel("Time  /  s")
fig.colorbar(im, ax=axes, label="dBFS per bin   •   listening WAV levels")
fig.savefig(out / "comparison.png", dpi=160)
