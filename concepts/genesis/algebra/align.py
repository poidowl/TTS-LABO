"""Japanese CTC anchors + word-constrained Julius boundaries on disjoint excerpts.

All times in 10 ms hops, half-open. Do not equate CTC emission time with
consonant onset. A forced path is conditional on the proposed transcription.
"""

import hashlib
import re
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from labels import PHONES

HMM_HASH = "58952ccfe60f283c7efb1c22f9e012c7d297429700b7eeb4b60f7651a6e65940"
MONO = {
    "cl": "q",
    "I": "i",
    "U": "u",
    "v": "b",
    "fy": "hy",
    "kw": "k",
    "gw": "g",
    "dy": "d",
    "ty": "t",
}
PATH = re.compile(r"^\[\s*(\d+)\s+(\d+)\]\s+([-\d.]+)\s+(\S+)", re.MULTILINE)


def groups(points, gap=27):
    """Long gaps cut the CTC stream into runs. This is not punctuation."""
    out = []
    for i, p in enumerate(points):
        if p["symbol"] not in PHONES:
            raise ValueError("Unsupported phone")
        if i and p["frame"] <= points[i - 1]["frame"]:
            raise ValueError("Expected increasing timestamps")
        if not i or p["frame"] - points[i - 1]["frame"] >= gap:
            out.append([])
        out[-1].append(p)
    return out


def soft_edges(anchors, n):
    """A bounded proposal in case no credible constrained path exists."""
    edges = []
    for i, p in enumerate(anchors):
        lead = (
            0
            if p["symbol"] in ("a", "i", "u", "e", "o", "I", "U")
            else (7 if p["symbol"] in ("k", "t", "p", "ch", "ts", "s", "sh") else 3)
        )
        lo = edges[-1] + 1 if edges else 0
        edges.append(min(n - (len(anchors) - i), max(lo, p["frame"] - lead)))
    return edges + [min(n, anchors[-1]["frame"] + 12)]


def julius(y, start, end, phones, exe, hmm):
    """Use the monophone model in julius-speech/segmentation-kit. No shell."""
    from scipy.io.wavfile import write

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "cut.dfa").write_text("0 2 1 0 1\n1 1 2 0 0\n2 0 3 0 0\n3 -1 -1 1 0\n")
        (tmp / "cut.dict").write_text(
            "0 [pre] silB\n1 [word] " + " ".join(phones) + "\n2 [end] silE\n"
        )
        wave = np.clip(np.rint(y[start * 160 : end * 160] * 32768), -32768, 32767).astype("<i2")
        write(tmp / "cut.wav", 16000, wave)
        result = subprocess.run(
            [
                str(exe),
                "-h",
                str(hmm),
                "-dfa",
                "cut.dfa",
                "-v",
                "cut.dict",
                "-input",
                "file",
                "-palign",
            ],
            input=b"cut.wav\n",
            cwd=tmp,
            timeout=25,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        log = result.stdout.decode("utf8", errors="replace")
    found = PATH.findall(
        log.partition("begin forced alignment")[2].partition("end forced alignment")[0]
    )
    if result.returncode or [x[3] for x in found] != ["silB"] + phones + ["silE"]:
        return None
    # 12.5 ms window-centre offset per segmentation-kit, rounded to 10 ms edges.
    return [(start + int(a) + 1, start + int(b) + 2, float(s)) for a, b, s, _ in found[1:-1]]


def align(y, labels, exe=None, hmm=None, gap=27):
    if (exe is None) != (hmm is None):
        raise ValueError("Supply both Julius and HMM")
    if exe:
        exe, hmm = Path(exe).resolve(strict=True), Path(hmm).resolve(strict=True)
        if hashlib.sha256(hmm.read_bytes()).hexdigest() != HMM_HASH:
            raise ValueError("Unexpected monophone model")
    n = len(y) // 160
    runs = groups(labels["hits"], gap)
    records = []
    for j, phrase in enumerate(runs):
        first, last = phrase[0]["frame"], phrase[-1]["frame"]
        l = 0 if not j else (runs[j - 1][-1]["frame"] + first) // 2
        r = n if j == len(runs) - 1 else (last + runs[j + 1][0]["frame"]) // 2
        left, right = max(l, first - 25), min(r, last + 40)
        symbols = [MONO.get(e["symbol"], e["symbol"]) for e in phrase]
        forced = julius(y, left, right, symbols, exe, hmm) if exe else None
        proposal = soft_edges(phrase, n)
        proposal[0] = max(left, proposal[0])
        proposal[-1] = min(right, proposal[-1])
        for i, p in enumerate(phrase):
            approx = proposal[i : i + 2]
            a, b, score = forced[i] if forced else (*approx, None)
            distance = max(a - p["frame"], p["frame"] - b + 1, 0)
            extra = max(0, b - a - 32)
            weight = (
                p["weight"]
                * (1 if forced else 0.45)
                / (1 + (distance / 4) ** 2 + (extra / 12) ** 2)
            )
            records.append(
                dict(
                    **p,
                    group=j,
                    index=i,
                    size=len(phrase),
                    lo=a,
                    hi=b,
                    proposal=approx,
                    am=score,
                    miss=distance,
                    trust=weight,
                )
            )
    edges = [(x["lo"], x["hi"]) for x in records]
    if any(not 0 <= a < b <= n for a, b in edges) or any(
        a[1] > b[0] for a, b in zip(edges[:-1], edges[1:], strict=True)
    ):
        raise ValueError("Invalid segmentation")
    return records


def reconcile(raw, energy):
    """Monotone consensus. Large CTC/HMM disagreements keep less weight.

    Use a constrained shortest path over possible *shared* segment edges.
    Never erase either proposal or convert uncertain voicing to a pitch.
    """
    from itertools import groupby

    out = []
    for _, it in groupby(raw, key=lambda e: e["group"]):
        run = list(it)
        forced = [e["lo"] for e in run] + [run[-1]["hi"]]
        hint = [e["proposal"][0] for e in run] + [run[-1]["proposal"][1]]
        lows = [max(0, min(forced[0], hint[0]))]
        highs = [run[0]["frame"]]
        for l, r in zip(run[:-1], run[1:], strict=True):
            # A release may coincide with the vowel's onset. Allow a 20 ms offset.
            lows.append(l["frame"] - 1)
            highs.append(r["frame"] + 2)
        lows.append(run[-1]["frame"] + 1)
        highs.append(min(len(energy), max(forced[-1], hint[-1])))
        best = {}
        for k, (a, b, x, y) in enumerate(zip(lows, highs, forced, hint, strict=True)):
            next_best = {}
            for edge in range(max(0, a), min(len(energy), b) + 1):
                # A long-held vowel can extend to its HMM end. Bound the influence
                # of contradictory landmarks inside the run.
                prior = min(abs(edge - x), 7) + (0 if k == len(run) else abs(edge - y) * 0.55)
                if 0 < edge < len(energy) and k not in (0, len(run)):
                    prior -= min(1.0, abs(energy[edge] - energy[edge - 1]) / 15)
                if not k:
                    next_best[edge] = (prior, [edge])
                    continue
                costs = [
                    (s + prior + 3 * max(0, 3 - (edge - prev)), path + [edge])
                    for prev, (s, path) in best.items()
                    if edge > prev
                ]
                if costs:
                    next_best[edge] = min(costs)
            best = next_best
        if not best:
            raise ValueError("No monotone segmentation")
        chosen = min(best.values())[1]
        for e, a, b in zip(run, chosen[:-1], chosen[1:], strict=True):
            out.append(
                dict(
                    e,
                    first=e["lo"],
                    last=e["hi"],
                    lo=a,
                    hi=b,
                    adjusted=a != e["lo"] or b != e["hi"],
                )
            )
    if any(x["hi"] > y["lo"] for x, y in zip(out[:-1], out[1:], strict=True)):
        raise ValueError("Overlapping reconciled segments")
    return out
