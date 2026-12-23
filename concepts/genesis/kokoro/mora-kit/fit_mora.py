"""Fit Genesis U/A/P and MoraPlan v1 from locally aligned utterances.

Inputs and output remain on the caller's machine. No station configuration.
"""

import argparse
from collections import defaultdict
import hashlib
from itertools import groupby
import json
import math
import os
from pathlib import Path
import sys
import wave

import numpy as np
import pyworld as pw
from scipy import signal
from voicevox_core.blocking import OpenJtalk


def check(condition, message):
    if not condition:
        raise ValueError(message)


def read(path):
    return json.loads(Path(path).read_bytes())


def encoded(data):
    return json.dumps(
        data,
        ensure_ascii=False,
        separators=(",", ":"),
        allow_nan=False,
        default=lambda x: x.item(),
    ).encode("utf-8")


def load(k):
    with wave.open(str(k)) as w:
        check(
            (w.getnchannels(), w.getsampwidth(), w.getframerate()) == (1, 2, 24000),
            "Expected mono PCM16 WAV at 24 kHz",
        )
        return (
            np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(float) / 32768.0
        )


def times(d):
    """Convert cumulative sample boundaries to the 10 ms analysis grid."""
    exact = "sample_rows" in d
    check(exact != ("rows" in d), "Specify either sample_rows or rows")
    check(type(d["n"]) is int and d["n"] > 0, "Expected positive sample count")
    rows = d["sample_rows"] if exact else d["rows"]
    check(isinstance(rows, list) and rows, "Expected phoneme durations")
    idx = 0
    g = 0
    ev = []
    for sym, duration in rows:
        check(isinstance(sym, str) and sym, "Expected a phoneme symbol")
        if exact:
            check(type(duration) is int and duration >= 0, "Bad sample count")
            samples = duration
        else:
            # Legacy rows are seconds on a 256-sample synthesis clock.
            check(
                type(duration) in (int, float)
                and math.isfinite(duration)
                and duration >= 0,
                "Bad phoneme duration",
            )
            samples = round(duration * (24000 / 256)) * 256
        j = idx + samples
        if sym == "pau":
            g += 1
        if sym not in ("sil", "pau"):
            ev.append(
                dict(
                    symbol=sym,
                    group=g,
                    lo=round(idx / 240),
                    hi=round(j / 240),
                    trust=1.0,
                    adjusted=False,
                    mate=None,
                )
            )
        idx = j
    check(idx == d["n"], "Timing rows disagree with frame count")
    return ev


def waveobs(y, events):
    x = signal.resample_poly(y, 2, 1)
    x = np.pad(x, (0, -len(x) % 480))
    mono = signal.resample_poly(x, 1, 3)
    score = json.loads(bridge("measure", measure.wav_bytes(x)))
    f, t = pw.dio(mono, 16000, frame_period=10.0, f0_floor=85.0, f0_ceil=680.0)
    f = pw.stonemask(mono, f, t, 16000)[: len(x) // 480].copy()
    y = signal.resample_poly(x, 1, 2)
    t = (np.arange(len(f)) + 0.5) / 100
    sp = pw.cheaptrick(y, f, t, 24000, fft_size=1024)[:, ::4]
    ap = pw.d4c(y, f, t, 24000, fft_size=1024)[:, ::4]
    return measure.observe(x, events, score, f, sp, ap)


def analyse(files):
    ys = []
    events = []
    base = 0
    g = 0
    for file in files:
        d = read(file + ".json")
        ev = times(d)
        idx = 0
        for ia, ph in enumerate(j.analyze(d["text"])):
            for im, mora in enumerate(ph.moras):
                for sym in (mora.consonant, mora.vowel):
                    if not sym:
                        continue
                    check(
                        idx < len(ev) and ev[idx]["symbol"] == sym,
                        "Open JTalk and input symbols disagree",
                    )
                    e = ev[idx]
                    idx += 1
                    check(0 <= e["lo"] < e["hi"], "Invalid span")
                    events.append(
                        {
                            **e,
                            "group": g + e["group"],
                            "lo": base + e["lo"],
                            "hi": base + e["hi"],
                            "seg": ia,
                            "mi": im,
                            "accent": ph.accent,
                            "n": len(ph.moras),
                            "question": ph.is_interrogative,
                            "tag": file,
                        }
                    )
        check(idx and len(ev) == idx, "Unmatched phonemes")
        g += ev[-1]["group"] + 1
        a = load(file + ".wav")
        check(len(a) == d["n"], "Actual WAV length differs from specified timing")
        a = np.pad(a, (0, -len(a) % 240 + 240 * 120))
        ys.append(a)
        base += len(a) // 240
    y = np.concatenate(ys)
    obs = waveobs(y, events)
    check(len(obs["dio"]) == base, "Inconsistent acoustic analysis clock")
    t = (np.arange(base) + 0.5) / 100
    ap = pw.d4c(y, obs["dio"].copy(), t, 24000, threshold=0.0, fft_size=1024)[:, ::4]
    obs["ap0"] = ap.clip(0, 1)
    return obs


def combine(chunks):
    out = {}
    ev = []
    base = 0
    g = 0
    for chunk in chunks:
        evs = chunk["events"]
        for k, v in chunk.items():
            if k != "events":
                out.setdefault(k, []).append(v)
        for e in evs:
            ev.append(
                {
                    **e,
                    "group": g + e["group"],
                    "lo": base + e["lo"],
                    "hi": base + e["hi"],
                }
            )
        g += evs[-1]["group"] + 1
        base += len(chunk["db"])
    return dict(events=ev, **{k: np.concatenate(v) for k, v in out.items()})


def describe(text):
    p = j.analyze(text)
    groups = [[]]
    for ph in p:
        groups[-1].append(ph)
        if ph.pause_mora:
            groups.append([])
    out = []
    for g, group in enumerate(groups):
        run = []
        for idx, ph in enumerate(group):
            n = len(ph.moras)
            for mi, m in enumerate(ph.moras):
                acc = ph.accent - 1
                high = (acc == 0 and mi == 0) or (acc > 0 and 0 < mi <= acc)
                run.append(
                    dict(
                        con=m.consonant or "-",
                        v=m.vowel,
                        hi=int(high),
                        n=n,
                        mi=mi,
                        accent=acc,
                        ap=idx,
                        aps=len(group),
                        question=int(ph.is_interrogative),
                        group=g,
                        ng=len(groups),
                        kana=m.text,
                    )
                )
        for i, r in enumerate(run):
            r.update(
                index=i,
                size=len(run),
                prior=run[i - 1]["hi"] if i else 0,
                nex=run[i + 1]["hi"] if i + 1 < len(run) else 0,
            )
            out.append(r)
    return out


def features(ms, i, sym):
    m = ms[i]
    a = m["mi"]
    b = m["n"] - 1 - a
    f = m["index"]
    right = m["size"] - 1 - f
    h = m["hi"]
    pc = m["con"]
    vo = m["v"]
    prev = ms[i - 1]["v"] if i and f else "#"
    nextc = ms[i + 1]["con"] if right else "#"
    nx = ms[i + 1]["v"] if right else "#"
    pos = f / max(m["size"] - 1, 1)
    ap = m["ap"]
    acc = m["accent"]
    key = [
        "*",
        "v" + vo,
        "c" + pc,
        "prev" + prev,
        "nxt" + nextc,
        "nv" + nx,
        "voice" + str(int(vo in "IU")),
        "phone" + sym,
        "unit" + pc + vo,
        "join" + prev + pc,
        "accent" + str(a - acc if abs(a - acc) <= 2 else 3),
        "pos" + str(min(a, 3)),
        "rel" + str(min(b, 3)),
        "rise" + str(h) + str(m["prior"]),
        "go" + str(h) + str(m["nex"]),
        "down" + str(a == acc),
        "type" + str(min(acc, 2)),
        "decl" + str(min(ap, 2)),
        "sLeft" + str(min(f, 3)),
        "sRight" + str(min(right, 3)),
        "aclen" + str(min(m["n"], 5)),
        "p" + str(h),
        "probe" + str(int(m["question"])),
        "group" + str(int(m["group"] == m["ng"] - 1)),
    ]
    if not f:
        key += ["first" + sym, "init" + str(h)]
    if not right:
        key += [
            "last" + sym,
            "lastH" + str(h),
            "lastV" + vo,
            "question" + str(m["question"]),
        ]
    if not a:
        key += ["word" + str(h), "breathe" + str(h) + str(min(ap, 2))]
    if b == 0:
        key += ["endA" + str(h)]
    if a == acc and right:
        key += ["nuclear"]
    if not ap:
        key += ["firstWord" + str(h)]
    d = dict.fromkeys(key, 1.0)
    d.update(
        phase=pos,
        remaining=1 - pos,
        arch=4 * pos * (1 - pos),
        glen=m["size"] / 8.0,
        nAP=m["aps"] / 3.0,
        accentHeight=h * pos,
    )
    return d


def train(d):
    pitches = []
    durs = []
    for file, gen in groupby(d["events"], key=lambda e: e["tag"]):
        events = list(gen)
        ms = describe(read(file + ".json")["text"])
        ii = 0
        for i, m in enumerate(ms):
            for s in [m["con"], m["v"]]:
                if s == "-":
                    continue
                e = events[ii]
                ii += 1
                check(e["symbol"] == s, "Accent and phoneme order disagree")
                a = e["lo"]
                b = e["hi"]
                ft = features(ms, i, s)
                durs.append((dict(ft, roleV=int(s == m["v"])), [np.log(b - a)]))
                if s != m["v"]:
                    continue
                y = d["pitch"][a:b]
                ix = np.where(np.isfinite(y))[0]
                if len(ix) < 2 or s in ("I", "U", "cl"):
                    continue
                z = np.interp([0.15, 0.5, 0.85], (ix + 0.5) / len(y), y[ix])
                pitches.append((ft, z))
        check(ii == len(events), "Unpaired event")

    def fit(data):
        check(len(data) > 0, "No usable acoustic targets")
        labels = sorted(set().union(*(x[0] for x in data)))
        x = np.array([[d.get(k, 0) for k in labels] for d, y in data], float)
        y = np.stack([y for _, y in data])
        w = np.ones(len(data))
        shrink = np.array(
            [
                0
                if k == "*"
                else (2 if k.startswith(("phone", "role", "lastV")) else 10)
                for k in labels
            ]
        )
        for _ in range(4):
            beta = np.linalg.solve(
                (x.T * w) @ x + np.diag(shrink), x.T @ (y * w[:, None])
            )
            res = np.abs(x @ beta - y)
            w = 1 / np.maximum(1, res.mean(1) / max(0.01, 2 * np.median(res)))
        return dict(zip(labels, beta.tolist()))

    return dict(p=fit(pitches), u=fit(durs))


def corrected(d):
    # Keep the secondary estimate only in modal vowels where two independent pitch estimators agree.
    ap = d["ap"].copy()
    for e in d["events"]:
        if e["symbol"] not in ("i", "u", "a", "o", "e"):
            continue
        for i in range(e["lo"], e["hi"]):
            if (
                np.isfinite(d["pitch"][i])
                and d["ap"][i, 0] > 0.99
                and d["ap0"][i, 0] < 0.5
            ):
                ap[i] = d["ap0"][i]

    return dict(d, ap=ap)


def update(obs, m):
    runs = learn.observed_events(obs)
    a = m["A"]
    # Add supported edge information, centred on the existing context predictions.
    pool = defaultdict(list)
    for run in runs:
        for e in run:
            if e["prev"] != "#" and e["post"] != "#":
                continue
            prev = None if e["prev"] == "#" else np.array(a["targets"][e["prev"]][-1])
            pred, _ = learn.contact(a, e, prev)
            if e["prev"] == "#":
                pool["after|" + e["symbol"] + "|#"].append(e["law"] - pred)
            if e["post"] == "#":
                pool["before|" + e["symbol"] + "|#"].append(e["law"] - pred)
    for key, arr in pool.items():
        n = len(arr)
        if n < 3:
            continue
        z = np.median(arr, axis=0) * n / (n + 4)
        z[:, 134:140] = 0
        a["effects"][key] = dict(n=n, mass=float(n), delta=z.tolist())
    # Syntactic questions and all other breath groups have different contours.
    for flag, mode in [(1, "rise"), (0, "pooled")]:
        r = [run for run in runs if int(run[-1]["question"]) == flag]
        if len(r) > 3:
            m["P"]["modes"][mode] = learn.fit_p(r, obs, a)["modes"]["pooled"]


def build(chunks):
    d = combine(chunks)
    obs = corrected(d)
    model = learn.fit(obs)
    update(obs, model)
    model["moraPlan"] = dict(version=1, weights=train(d))
    laws = encoded(model)
    units = scale.derive(scale.sample(obs, model))
    units["unit"].update(
        shortMs=10 * model["U"]["short"], longMs=10 * model["U"]["long"]
    )
    units.update(model=hashlib.sha256(laws).hexdigest())
    return laws, encoded(units)


def batches(path):
    seen = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        batch = json.loads(line)
        check(
            isinstance(batch, list) and 1 <= len(batch) <= 12,
            "Expected a JSON list of 1 to 12 stems per line",
        )
        files = []
        for item in batch:
            check(
                isinstance(item, str) and item and not Path(item).is_absolute(),
                "Expected a relative input stem",
            )
            stem = (path.parent / item).resolve()
            check(
                path.parent in stem.parents and stem not in seen,
                "Duplicate stem or path outside manifest folder",
            )
            for ext in [".json", ".wav"]:
                p = Path(str(stem) + ext)
                check(p.is_file() and not p.is_symlink(), "Missing or linked input")
            seen.add(stem)
            files.append(str(stem))
        yield files


def main():
    global j, learn, measure, scale, bridge
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--repo",
        type=Path,
        required=True,
        help="Trusted local TTS-LABO checkout, Genesis branch",
    )
    parser.add_argument(
        "--dict", type=Path, required=True, help="Open JTalk dictionary"
    )
    parser.add_argument(
        "--input", type=Path, required=True, help="Private JSONL batch manifest"
    )
    parser.add_argument(
        "--out",
        type=Path,
        required=True,
        help="New private output directory outside Git",
    )
    args = parser.parse_args()
    os.umask(0o077)
    src = args.repo.resolve() / "concepts/genesis"
    check(
        (src / "algebra/learn.py").is_file() and (src / "kokoro/scale.py").is_file(),
        "Missing Genesis source tree",
    )
    sys.path[:0] = [str(src / "kokoro"), str(src / "algebra")]
    import learn
    import measure
    import scale
    from io_local import bridge, fresh, private

    target = private(args.out)
    check(not args.out.is_symlink() and not target.exists(), "Output must be new")
    j = OpenJtalk(str(args.dict.resolve()))
    groups = list(batches(args.input.resolve()))
    check(groups, "Empty manifest")

    def observations():
        for i, group in enumerate(groups, 1):
            print(f"Measuring {i}/{len(groups)}", flush=True)
            yield analyse(group)

    laws, units = build(observations())
    folder = fresh(target)
    (folder / "voice.laws.json").write_bytes(laws)
    (folder / "units.json").write_bytes(units)
    print("Saved private pair for", sum(map(len, groups)), "utterances")


if __name__ == "__main__":
    main()
