"""Render 5-row synchronized 0-12 kHz PNG spectrogram using pure numpy/scipy/zlib (zero matplotlib)."""
import json
import os
import struct
import sys
import wave
import zlib
from pathlib import Path

import numpy as np
from scipy.signal import stft

if len(sys.argv) != 2 or sys.argv[1] in ("-h", "--help"):
    print(
        "Usage: python3 -B tools/dm02-stem-lab/render_spec.py <out_dir>",
        file=sys.stderr,
    )
    sys.exit(0 if len(sys.argv) == 2 else 1)

OUT_DIR = Path(sys.argv[1]).resolve()
OUT_PNG = OUT_DIR / "stem_spectrogram.png"

payload = json.loads((OUT_DIR / "stems_payload.json").read_text(encoding="utf-8"))
SR = payload["sampleRate"]
MARKERS = payload["markers"]

# Magma-like perceptual colormap matching ef66ced compare.py
STOPS = np.array([
    [0.00,   4,   3,  16],
    [0.16,  34,  12,  76],
    [0.34,  94,  24, 122],
    [0.54, 168,  48, 118],
    [0.74, 232, 102,  78],
    [0.90, 252, 184,  96],
    [1.00, 255, 250, 204],
], dtype=np.float64)


def magma(norm):
    x = np.clip(norm, 0.0, 1.0)
    r = np.interp(x, STOPS[:, 0], STOPS[:, 1])
    g = np.interp(x, STOPS[:, 0], STOPS[:, 2])
    b = np.interp(x, STOPS[:, 0], STOPS[:, 3])
    return np.stack([r, g, b], axis=-1).astype(np.uint8)


def write_png(path, rgb):
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    Path(path).write_bytes(png)


def resize_lin(arr, out_h, out_w):
    h, w = arr.shape
    ys = np.linspace(0, h - 1, out_h)
    xs = np.linspace(0, w - 1, out_w)
    y0 = np.floor(ys).astype(int)
    y1 = np.minimum(y0 + 1, h - 1)
    wy = (ys - y0)[:, None]
    x0 = np.floor(xs).astype(int)
    x1 = np.minimum(x0 + 1, w - 1)
    wx = (xs - x0)[None, :]
    tmp = arr[y0, :] * (1.0 - wy) + arr[y1, :] * wy
    return tmp[:, x0] * (1.0 - wx) + tmp[:, x1] * wx


def read_wav(name):
    with wave.open(str(OUT_DIR / name), "rb") as w:
        assert w.getframerate() == SR
        raw = w.readframes(w.getnframes())
    return np.frombuffer(raw, dtype="<i2").astype(np.float64) / 32768.0


s_full = read_wav("full.wav")
s_per = read_wav("stem_vt_per.wav")
s_br = read_wav("stem_vt_breath.wav")
s_cp = read_wav("stem_cloud_per.wav")
s_cn = read_wav("stem_cloud_noi.wav")
s_an = read_wav("stem_air_noi.wav")
s_vf = read_wav("stem_vfric_rel.wav")
s_unv = read_wav("stem_unv.wav")

panels = [
    s_full,
    s_per + s_br + s_cp,
    s_cn + s_an,
    s_vf,
    s_unv,
]
dur = len(s_full) / SR

# Exact geometry (labels rendered cleanly as HTML overlays in build_html.py)
PLOT_W = 1000
PANEL_H = 128
PAD_L = 0
PAD_R = 0
PAD_T = 4
GAP_Y = 8
PAD_B = 4
CANVAS_W = PAD_L + PLOT_W + PAD_R
CANVAS_H = PAD_T + len(panels) * PANEL_H + (len(panels) - 1) * GAP_Y + PAD_B

canvas = np.full((CANVAS_H, CANVAS_W, 3), [13, 17, 26], dtype=np.uint8)

for idx, sig in enumerate(panels):
    nperseg = min(1152, max(16, len(sig)))
    noverlap = min(1056, max(0, nperseg - 96))
    _, _, z = stft(sig, SR, nperseg=nperseg, noverlap=noverlap, nfft=2048, window="hann")
    z[1:-1] *= 2.0
    db = 20.0 * np.log10(np.maximum(np.abs(z[:513]), 1e-12))[::-1, :]
    img = magma((resize_lin(db, PANEL_H, PLOT_W) + 100.0) / 80.0)

    # Subtle 3 / 6 / 9 kHz horizontal gridlines
    for hz in (3000.0, 6000.0, 9000.0):
        y = int(round((PANEL_H - 1) * (1.0 - hz / 12000.0)))
        cols = np.arange(0, PLOT_W, 4)
        img[y, cols, :] = (img[y, cols, :] * 0.72 + np.array([180, 198, 224]) * 0.28).astype(np.uint8)

    # Subtle 0.25 s vertical gridlines
    for sec in np.arange(0.25, dur, 0.25):
        x = int(round((sec / dur) * (PLOT_W - 1)))
        rows = np.arange(0, PANEL_H, 4)
        img[rows, x, :] = (img[rows, x, :] * 0.80 + np.array([180, 198, 224]) * 0.20).astype(np.uint8)

    # Cyan phoneme interval markers at top of each panel
    for m in MARKERS:
        x0 = max(0, int(round((m["startMs"] / 1000.0 / dur) * (PLOT_W - 1))))
        x1 = min(PLOT_W - 1, int(round((m["endMs"] / 1000.0 / dur) * (PLOT_W - 1))))
        img[0:3, x0:x1 + 1, :] = [34, 211, 238]

    # Top/bottom 1px subtle border
    img[0, :, :] = np.maximum(img[0, :, :], [45, 58, 78])
    img[-1, :, :] = [51, 65, 85]

    y0 = PAD_T + idx * (PANEL_H + GAP_Y)
    canvas[y0:y0 + PANEL_H, PAD_L:PAD_L + PLOT_W, :] = img

write_png(OUT_PNG, canvas)
sz = os.path.getsize(OUT_PNG)
bounds = {
    "leftFrac": PAD_L / CANVAS_W,
    "rightFrac": (PAD_L + PLOT_W) / CANVAS_W,
    "topFrac": PAD_T / CANVAS_H,
    "botFrac": (CANVAS_H - PAD_B) / CANVAS_H,
    "panelTops": [(PAD_T + i * (PANEL_H + GAP_Y)) / CANVAS_H for i in range(len(panels))],
    "panelHeightFrac": PANEL_H / CANVAS_H,
    "width": CANVAS_W,
    "height": CANVAS_H,
}
(OUT_DIR / "plot_bounds.json").write_text(json.dumps(bounds), encoding="utf-8")
print(f"Wrote {OUT_PNG} shape={canvas.shape} ({sz:,} B = {sz/1024:.1f} KB)")
