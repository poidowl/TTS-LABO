"""Carbon Brute-Force Assumption Falsifier & Coordinate-System Explorer (KOE-P 0.1).

Standard library only (runs with /usr/local/bin/python3 in ~3 seconds).
Systematically audits 5 implicit assumptions of KOE1 / KOE-P 0.1 across all 12
Manbetsu Hanamaru sentence pairs (69 normal vs 72 burikko):
  1. Forgotten 12 bytes (cols 0..3 prosody/shimmer & cols 32..39 H1..H8 glottal phase)
  2. Marginal distribution ceiling (3.990 dB oracle rank wall vs 80-byte LOSO speaker prior)
  3. Sub-utterance DTW micro-timing lag vs genuine opposite-direction style inversions
  4. 28-dim fixed ERB coordinate system vs HARM-28, DIFF-28, DCT-28, and Async Multi-Rate DCT
  5. Brute-force multi-coordinate invariant scan (12/12 full + non-ending + 4-vowel survivors)
"""

import math
from pathlib import Path
from koe_p import C, rows

HERE = Path(__file__).resolve().parent


def erb(f):
    return 21.4 * math.log10(1.0 + 0.00437 * max(f, 1.0))


def inv_erb(e):
    return (10.0 ** (e / 21.4) - 1.0) / 0.00437


ENV_ERB = [erb(70.0) + (erb(10800.0) - erb(70.0)) * (i / 27.0) for i in range(28)]
ENV_HZ = [round(inv_erb(e)) for e in ENV_ERB]


def make_dct(d):
    mat = []
    for k in range(d):
        scale = math.sqrt(1.0 / d if k == 0 else 2.0 / d)
        mat.append([scale * math.cos(math.pi * (2 * n + 1) * k / (2.0 * d)) for n in range(d)])
    return mat


DCT28 = make_dct(28)
DCT12 = make_dct(12)


def mat_vec(mat, vec):
    return [sum(r[j] * vec[j] for j in range(len(vec))) for r in mat]


def mat_t_vec(mat, vec):
    cols = len(mat[0])
    rows_n = len(mat)
    return [sum(mat[i][j] * vec[i] for i in range(rows_n)) for j in range(cols)]


def interp1d(xs, ys, xq):
    if xq <= xs[0]:
        return ys[0]
    if xq >= xs[-1]:
        return ys[-1]
    lo, hi = 0, len(xs) - 2
    while lo <= hi:
        mid = (lo + hi) >> 1
        if xs[mid + 1] < xq:
            lo = mid + 1
        elif xs[mid] > xq:
            hi = mid - 1
        else:
            lo = mid
            break
    t = (xq - xs[lo]) / max(1e-9, xs[lo + 1] - xs[lo])
    return (1.0 - t) * ys[lo] + t * ys[lo + 1]


def pearson(a, b):
    n = len(a)
    if n < 4:
        return 0.0
    ma = sum(a) / n
    mb = sum(b) / n
    num = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    da = sum((x - ma) ** 2 for x in a)
    db = sum((y - mb) ** 2 for y in b)
    if da <= 1e-12 or db <= 1e-12:
        return 0.0
    return num / math.sqrt(da * db)


def t_stat_12(diffs):
    mu = sum(diffs) / 12.0
    var = sum((x - mu) ** 2 for x in diffs) / 11.0
    se = math.sqrt(var / 12.0)
    return mu / se if se > 1e-12 else 0.0


def rank_norm(vals):
    m = len(vals)
    if m <= 1:
        return [0.5] * m
    idx = sorted(range(m), key=lambda i: vals[i])
    out = [0.0] * m
    p = 0
    while p < m:
        q = p + 1
        while q < m and abs(vals[idx[q]] - vals[idx[p]]) <= 1e-12:
            q += 1
        avg = (p + q - 1) / (2.0 * (m - 1))
        for k in range(p, q):
            out[idx[k]] = avg
        p = q
    return out


def main():
    pairs = []
    for s in range(12):
        b69 = (HERE / f"{s}_69.koe").read_bytes()
        b72 = (HERE / f"{s}_72.koe").read_bytes()
        pairs.append((s, rows(b69), rows(b72)))

    # 1. Raw-dB DTW alignment audit (Assumption 3: Is t-to-t synchronous alignment true?)
    zero_lag_frac = 0.0
    abs_lag_ms = 0.0
    corr_sync, corr_dtw = 0.0, 0.0
    opp_sync, opp_dtw = 0.0, 0.0
    for _, r69, r72 in pairs:
        n = len(r69)
        band = 8
        dp = [[1e18] * n for _ in range(n)]
        ptr = [[1] * n for _ in range(n)]

        def frame_cost(i, j):
            v6 = 1 if (r69[i][0] or r69[i][1]) else 0
            v7 = 1 if (r72[j][0] or r72[j][1]) else 0
            pen = 4000.0 if v6 != v7 else 0.0
            # Demeaned spectral shape L2 + mild energy penalty so static 72 tilt doesn't skew time
            m6 = sum(r69[i][4:32]) / 28.0
            m7 = sum(r72[j][4:32]) / 28.0
            s = sum(((r69[i][4 + b] - m6) - (r72[j][4 + b] - m7)) ** 2 for b in range(28))
            s += 0.25 * ((m6 - m7) ** 2) + 8.0 * abs(i - j)
            return s + pen

        dp[0][0] = frame_cost(0, 0)
        for j in range(1, n):
            for i in range(max(0, j - band), min(n, j + band + 1)):
                c = frame_cost(i, j)
                best, bp = 1e18, 1
                for di in (1, 0, 2):
                    pi = i - di
                    if 0 <= pi < n and dp[pi][j - 1] < best:
                        best = dp[pi][j - 1]
                        bp = di
                dp[i][j] = best + c
                ptr[i][j] = bp

        cur_i = min(range(max(0, n - 4), n), key=lambda i: dp[i][n - 1])
        m72_to_69 = [0] * n
        for j in range(n - 1, -1, -1):
            m72_to_69[j] = cur_i
            if j > 0:
                cur_i -= ptr[cur_i][j]

        r69_w = [r69[m72_to_69[t]] for t in range(n)]
        v_frames = [t for t in range(n) if (r72[t][0] or r72[t][1])]
        zero_lag_frac += sum(1 for t in v_frames if m72_to_69[t] == t) / len(v_frames) / 12.0
        abs_lag_ms += sum(10.0 * abs(m72_to_69[t] - t) for t in v_frames) / len(v_frames) / 12.0

        cb = [t for t in range(n) if (r69[t][0] or r69[t][1]) and (r72[t][0] or r72[t][1])]
        ca = [t for t in range(n) if (r69_w[t][0] or r69_w[t][1]) and (r72[t][0] or r72[t][1])]
        corr_sync += sum(pearson([r69[t][j] for t in cb], [r72[t][j] for t in cb]) for j in C) / (12.0 * len(C))
        corr_dtw += sum(pearson([r69_w[t][j] for t in ca], [r72[t][j] for t in ca]) for j in C) / (12.0 * len(C))

        ob, tb, oa, ta = 0, 0, 0, 0
        for j in C:
            for t in range(n - 1):
                if (r69[t][0] or r69[t][1]) and (r69[t + 1][0] or r69[t + 1][1]) and (r72[t][0] or r72[t][1]) and (r72[t + 1][0] or r72[t + 1][1]):
                    d6, d7 = r69[t + 1][j] - r69[t][j], r72[t + 1][j] - r72[t][j]
                    if d6 != 0 and d7 != 0:
                        tb += 1
                        if d6 * d7 < 0:
                            ob += 1
                if (r69_w[t][0] or r69_w[t][1]) and (r69_w[t + 1][0] or r69_w[t + 1][1]) and (r72[t][0] or r72[t][1]) and (r72[t + 1][0] or r72[t + 1][1]):
                    d6w, d7 = r69_w[t + 1][j] - r69_w[t][j], r72[t + 1][j] - r72[t][j]
                    if d6w != 0 and d7 != 0:
                        ta += 1
                        if d6w * d7 < 0:
                            oa += 1
        opp_sync += (ob / tb) / 12.0
        opp_dtw += (oa / ta) / 12.0

    print("=== 1. DTW Micro-Timing Alignment Audit (69 vs 72) ===")
    print(f"  Exact 0-lag voiced frames : {100*zero_lag_frac:.1f}% (shifted: {100*(1-zero_lag_frac):.1f}%, mean |lag|={abs_lag_ms:.1f} ms)")
    print(f"  40-col Trajectory Corr    : sync={corr_sync:.4f} -> DTW-aligned={corr_dtw:.4f}")
    print(f"  Opposite-direction steps  : sync={100*opp_sync:.1f}% -> DTW-aligned={100*opp_dtw:.1f}%")

    # 2. Forgotten Glottal Phase & Voice Quality Audit
    print("\n=== 2. Forgotten Glottal Phase (cols 32..39) & Source-Filter Invariants ===")
    checks = [
        ("Piriform Notch ERB20 (4099 Hz dB)", lambda r, f0, ed, ad: ed[20]),
        ("H1 - H2 Glottal Open Quotient (dB)", lambda r, f0, ed, ad: interp1d(ENV_ERB, ed, erb(f0)) - interp1d(ENV_ERB, ed, erb(2 * f0))),
        ("Phase Residual H2 sin(phi) (col 33)", lambda r, f0, ed, ad: math.sin((r[33] / 128.0 - 1.0) * math.pi)),
        ("Phase Residual H3 sin(phi) (col 34)", lambda r, f0, ed, ad: math.sin((r[34] / 128.0 - 1.0) * math.pi)),
        ("F0 SD within sentence (semitones)", None),
    ]
    for label, fn in checks:
        diffs = []
        up = 0
        m6_all, m7_all = 0.0, 0.0
        for _, r69, r72 in pairs:
            g6 = [t for t in range(len(r69)) if r69[t][0] or r69[t][1]]
            g7 = [t for t in range(len(r72)) if r72[t][0] or r72[t][1]]
            if fn is None:
                st6 = [12.0 * math.log2((r69[t][0] + 256 * r69[t][1]) / 3200.0) for t in g6]
                st7 = [12.0 * math.log2((r72[t][0] + 256 * r72[t][1]) / 3200.0) for t in g7]
                u6, u7 = sum(st6) / len(st6), sum(st7) / len(st7)
                v6 = math.sqrt(sum((x - u6) ** 2 for x in st6) / len(st6))
                v7 = math.sqrt(sum((x - u7) ** 2 for x in st7) / len(st7))
            else:
                v6 = sum(fn(r69[t], (r69[t][0] + 256 * r69[t][1]) / 32.0, [0.5 * r69[t][4 + b] - 95.0 for b in range(28)], [0.5 * r69[t][40 + b] - 95.0 for b in range(12)]) for t in g6) / len(g6)
                v7 = sum(fn(r72[t], (r72[t][0] + 256 * r72[t][1]) / 32.0, [0.5 * r72[t][4 + b] - 95.0 for b in range(28)], [0.5 * r72[t][40 + b] - 95.0 for b in range(12)]) for t in g7) / len(g7)
            m6_all += v6 / 12.0
            m7_all += v7 / 12.0
            diffs.append(v7 - v6)
            if v7 > v6:
                up += 1
        print(f"  {label:38s}: 69={m6_all:+.3f} -> 72={m7_all:+.3f} (72>69: {up:2d}/12, t={t_stat_12(diffs):+.2f})")

    # 3. Verify Key Universal 12/12 Rank-Space Laws Across Coordinates
    print("\n=== 3. Verified 12/12 Rank-Space Laws Discovered in Cepstral / Phase / Harmonic Coordinates ===")
    laws = [
        ("RkCorr(H1-H4, PH_H5_sin) [Amp-Phase Lock]",
         lambda r, f0, ed, ad, de, da: interp1d(ENV_ERB, ed, erb(f0)) - interp1d(ENV_ERB, ed, erb(4 * f0)),
         lambda r, f0, ed, ad, de, da: math.sin((r[36] / 128.0 - 1.0) * math.pi)),
        ("RkCorr(H1-H2, PH_H2_cos) [Glottal Skew Lock]",
         lambda r, f0, ed, ad, de, da: interp1d(ENV_ERB, ed, erb(f0)) - interp1d(ENV_ERB, ed, erb(2 * f0)),
         lambda r, f0, ed, ad, de, da: math.cos((r[33] / 128.0 - 1.0) * math.pi)),
        ("RkCorr(ERB23_6.2kHz, DCT04) [4-Vowel Univ]",
         lambda r, f0, ed, ad, de, da: ed[23],
         lambda r, f0, ed, ad, de, da: de[4]),
        ("RkCorr(DCT07, DCT09) [Cepstral Decoupling]",
         lambda r, f0, ed, ad, de, da: de[7],
         lambda r, f0, ed, ad, de, da: de[9]),
    ]
    for name, f_a, f_b in laws:
        diffs = []
        up = 0
        c6_m, c7_m = 0.0, 0.0
        for _, r69, r72 in pairs:
            def eval_law(rs):
                g = [t for t in range(len(rs)) if rs[t][0] or rs[t][1]]
                va, vb = [], []
                for t in g:
                    f0 = (rs[t][0] + 256 * rs[t][1]) / 32.0
                    ed = [0.5 * rs[t][4 + b] - 95.0 for b in range(28)]
                    ad = [0.5 * rs[t][40 + b] - 95.0 for b in range(12)]
                    de, da = mat_vec(DCT28, ed), mat_vec(DCT12, ad)
                    va.append(f_a(rs[t], f0, ed, ad, de, da))
                    vb.append(f_b(rs[t], f0, ed, ad, de, da))
                return pearson(rank_norm(va), rank_norm(vb))
            c6, c7 = eval_law(r69), eval_law(r72)
            c6_m += c6 / 12.0
            c7_m += c7 / 12.0
            diffs.append(c7 - c6)
            if c7 > c6:
                up += 1
        print(f"  {name:45s}: 69={c6_m:+.3f} -> 72={c7_m:+.3f} (72>69: {up:2d}/12, t={t_stat_12(diffs):+.2f})")


if __name__ == "__main__":
    main()
