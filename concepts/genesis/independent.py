"""Handwritten CV control for Genesis FS01. No bank, atlas, pilot or service."""
import math
import struct
import numpy as np

# Illustrative resonances in Hz, not measurements of any speaker.
PEAKS = dict(a=(820, 1450, 2950), i=(345, 2550, 3310), u=(415, 1480, 2720),
             e=(535, 2180, 3120), o=(540, 960, 2750), N=(280, 1150, 2400))
GOJUON = {ch: (c, v) for c, row in zip(
    ("", "k", "s", "t", "n", "h", "m", "r", "g", "z", "d", "b", "p"),
    "あいうえお かきくけこ さしすせそ たちつてと なにぬねの はひふへほ まみむめも らりるれろ がぎぐげご ざじずぜぞ だぢづでど ばびぶべぼ ぱぴぷぺぽ".split())
    for ch, v in zip(row, "aiueo")}
GOJUON.update(わ=("w", "a"), を=("", "o"), ん=("", "N"), っ=("", "cl"),
              や=("y", "a"), ゆ=("y", "u"), よ=("y", "o"), ゔ=("v", "u"))


def manual(reading):
    """Return (CV, start, end) with a deliberately fixed clock."""
    units = []
    for ch in reading:
        if ch in "ゃゅょ" and units and units[-1][1] == "i":
            c, _ = units.pop()
            units.append((c+"y", "auo"["ゃゅょ".index(ch)]))
        elif ch == "ー" and units and units[-1][1] in "aiueo":
            units.append(("", units[-1][1]))
        elif ch in GOJUON:
            units.append(GOJUON[ch])
        else:
            raise ValueError("unsupported kana " + ch)
    if not units:
        raise ValueError("empty score")
    return [(cv, 8+15*i, 23+15*i) for i, cv in enumerate(units)]


def level(x):
    return np.clip(np.rint(210+40*np.log10(np.maximum(x, 1e-9))), 0, 255).astype("u1")


def synth(spans, samples):
    n = (samples+479)//480
    if not 1 <= n <= 3000:
        raise ValueError("invalid duration")
    rows = np.zeros((n,132), "u1")
    phase, last = 0., 0
    for (c,v), a,b in spans:
        if not last <= a < b <= n:
            raise ValueError("invalid grid")
        last = b
        if v == "cl":
            continue
        peaks = PEAKS[v.lower() if v != "N" else v]
        c = c or ""
        for t in range(a,b):
            pos = (t-a+.5)/(b-a)
            onset = bool(c) and pos < .31
            f0 = 236 + 18*math.sin(math.pi*t/n) - 22*t/n
            f = np.rint(f0*np.arange(1,25)*4)/4
            gain = .1 * min(1, pos*7, (1-pos)*9)
            if onset and c.startswith(("s","z","sh","f","h","t","k","p","ch","j")):
                if c.startswith(("s","z","f","h","ch","j")) or pos>.19:
                    rows[t,118:132] = level(gain*.07)
                gain *= .04
            form = (300,1200,2350) if onset and c.startswith(("m","n")) else peaks
            if onset and c.endswith("y"):
                form = PEAKS["i"]
            env = sum(w*np.exp(-.5*((f-p)/bw)**2)
                      for p,w,bw in zip(form,(1,.68,.32),(115,180,260)))
            amp = level(gain*(env+.045)/np.sqrt(np.arange(1,25)))
            atoms = rows[t,:96].reshape(24,4)
            q = (4*f).astype(int)
            atoms[:,0], atoms[:,1], atoms[:,2] = q%256, q//256, amp
            atoms[:,3] = np.rint(256*phase*np.arange(1,25)).astype(int)%256
            atoms[amp==0] = 0
            phase = (phase+f[0]*.01)%1
    return struct.pack("<4sIII", b"FS01",48000,samples,n)+rows.tobytes()
