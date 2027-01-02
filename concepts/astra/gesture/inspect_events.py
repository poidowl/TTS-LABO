import csv
import struct
import sys
from pathlib import Path

data = Path(sys.argv[1]).read_bytes()
assert data[:6] == b"KOE1\x05\xa0" and data[7] == 144
p = 11
t = 0
with Path(sys.argv[1]).with_suffix(".csv").open("w", newline="") as f:
    out = csv.writer(f)
    out.writerow(
        "start_ms duration_ms gesture from to air gain_dB effort pitch_anchors_Hz".split()
    )
    while p < len(data):
        k, a, b, j, g, n, flags, e = struct.unpack_from("<5BH2B", data, p)
        p += 9
        size = min(n, 3) if flags & 1 else 0
        hz = struct.unpack_from("<" + "H" * size, data, p)
        p += size * 2
        out.writerow(
            [
                t,
                n * 10,
                "silence closure vowel tap fric burst aspir breath_in".split()[k],
                *(["aiueoNwy"[u] for u in [a, b]] if size else ["", ""]),
                ["", "s", "sh", "t", "k", "p", "h"][j],
                g / 4 - 24,
                e,
                " ".join(str(h / 32) for h in hz),
            ]
        )
        t += n * 10
print(p, t)
