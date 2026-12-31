"""Fit English acoustic trajectories from the SLT and BDL training readings.

Keep the corpus, individual speaker laws and generated tables outside Git.
Uses the CMUdict, SLT/BDL 320-sentence laws and corpus layout from CONTRAST.md.
"""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess

import numpy as np
import pyworld as pw
from scipy.io import wavfile
from scipy.signal import resample_poly

from arctic import labels, matching, texts
from fit import PHASES, private_destination

HERE = Path(__file__).resolve().parent
READERS = ("slt", "bdl")
# Planned symbols and regression keys come from the production planner.
# Alignment supplies observations, never future context at synthesis time.
PLANS = """
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {planEnglish} from "./prosody.mjs";
import {parseCMU} from "./words.mjs";
import {contextKeys,coarticulationVersion} from "./coarticulation.mjs";
import {learnContrast} from "./contrast.mjs";
const {root,script,readers}=JSON.parse(readFileSync(0,"utf8"));
const read=file=>readFileSync(join(root,file),"utf8");
const dictionary=parseCMU(read("cmudict.dict"));
const {fits}=learnContrast(readers.map(s=>JSON.parse(read(s+"320.laws.json"))));
const plans={};
for (const [id,text] of Object.entries(script)) {
  const {events}=planEnglish(text,{dictionary});
  plans[id]=events.flatMap((e,i)=>e.phone==="SIL" ? [] : [contextKeys(events,i)]);
}
process.stdout.write(JSON.stringify({version:coarticulationVersion,plans,fits}));
"""


def plan(root):
    sources = [texts(root / reader) for reader in READERS]
    script = {}
    for i in range(1, 321):
        key = f"arctic_a{i:04}"
        script[key] = sources[0][key]
        if any(s[key] != script[key] for s in sources):
            raise ValueError("Prompt mismatch " + key)
    payload = json.dumps(dict(root=str(root), script=script, readers=READERS))
    return json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", PLANS], cwd=HERE.parent, text=True, input=payload))


def measure(x):
    """One 10 ms centred analysis step. Output columns are spectrum, AP, dB, F0."""
    count = len(x) // 160
    signal = np.pad(resample_poly(x, 3, 2), 2400)
    rough, grid = pw.dio(signal, 24000, frame_period=5, f0_floor=75, f0_ceil=550)
    slots = np.arange(21, 21+2*count, 2)
    pitch = pw.stonemask(signal, rough, grid, 24000)[slots]
    pitch[~np.isfinite(pitch) | (pitch < 70) | (pitch > 550)] = 0
    t = grid[slots]
    power = pw.cheaptrick(signal, pitch, t, 24000, fft_size=1024)[:, ::4]
    ap = pw.d4c(signal, pitch, t, 24000, fft_size=1024)[:, ::128]
    ap[pitch == 0] = 1
    normal = power / np.maximum(1e-16, power.mean(1, keepdims=True))
    shape = 10*np.log10(np.maximum(normal, 1e-8))
    db = 10*np.log10(np.maximum((x[:count*160].reshape(count, -1)**2).mean(1), 1e-12))
    return np.column_stack((shape, ap, db, pitch))


def knots(rows):
    """Seven normalized centres, clamped at the first and last observation."""
    t = np.arange(len(rows))[:, None]
    basis = np.maximum(1 - abs(t - (PHASES[None, :]*len(rows)-0.5)), 0)
    return (basis / basis.sum(0)).T @ rows


def collect(folder, wavs, plans):
    contexts, rows = [], []
    for name, keys in plans.items():
        rate, pcm = wavfile.read(wavs / (name+".wav"))
        if rate != 16000 or pcm.ndim != 1 or pcm.dtype != np.int16 or len(pcm) < 320:
            raise ValueError("Expected mono 16 kHz PCM16 in " + name)
        frames = measure(pcm.astype(float)/32768)
        if not np.isfinite(frames).all():
            raise ValueError("Invalid analysis in " + name)
        if ((frames[:, -1] > 70) & (frames[:, -2] > -50)).sum() < 5:
            continue
        # The tracker is used for spectral analysis only. Discard F0.
        values = frames[:, np.r_[0:76, 129:135]]
        values[:, -1] -= np.percentile(values[:, -1], 89)
        centres = np.arange(len(values))*240+120
        actual = labels(folder / "lab" / (name+".lab"))
        pairs = sorted(matching([k[0] for k in keys], [a[0] for a in actual]))
        for i, j in pairs:
            _, start, stop = actual[j]
            a, b = np.searchsorted(centres, [start, stop])
            if not 2 <= b-a <= 48 or frames[a:b, -2].max() <= -62:
                continue
            segment = values[a:b].copy()
            segment[:, :76] = segment[:, :76].clip(-70, 21)
            segment[:, -1] = segment[:, -1].clip(-48, 6)
            contexts.append(keys[i])
            rows.append(knots(segment))
    if not rows:
        raise ValueError("No aligned observations")
    return contexts, np.asarray(rows)


def fit_reader(contexts, observations):
    """Single robust residual sweep from phone identity to phone pairs."""
    result = {}
    residual = observations.copy()
    limit = np.r_[np.full(76, 8.), np.full(5, .4), 8.]
    for col, prior in enumerate([0, 6, 9, 16, 16, 11, 11, 9, 9, 4, 4]):
        groups = defaultdict(list)
        for i, terms in enumerate(contexts):
            groups[terms[col]].append(i)
        for key, ids in groups.items():
            n = len(ids)
            if n < 3:
                continue
            x = residual[ids]
            m = np.median(x, axis=0)
            estimate = m + np.clip(x-m, -limit, limit).mean(0)
            value = estimate * n / (n+prior)
            residual[ids] -= value
            if n >= 6:
                result[key] = (n, value)
    return result


def pool(profiles, scales):
    """Align vocal tract scales, then give each reader equal weight."""
    terms = {}
    bins = np.arange(76)
    for key in profiles[0]:
        if any(key not in p for p in profiles):
            continue
        aligned = []
        for p, scale in zip(profiles, scales, strict=True):
            _, y = p[key]
            target = y.copy()
            for i, row in enumerate(y):
                target[i, :76] = np.interp(bins*scale, bins, row[:76])
            aligned.append(target)
        joint = np.mean(aligned, 0)
        joint[:, :76] = joint[:, :76].round(2)
        joint[:, -1] = joint[:, -1].round(2)
        terms[key] = [sum(p[key][0] for p in profiles), joint.round(3).tolist()]
    return terms


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--recordings", type=Path, help="Separate slt/wav and bdl/wav root")
    args = parser.parse_args()
    root = args.root.resolve()
    dest = private_destination(args.output)
    inputs = plan(root)
    profiles = []
    for reader in READERS:
        keys, y = collect(root / reader, (args.recordings or root) / reader / "wav", inputs["plans"])
        print(reader, len(keys), "aligned phones", flush=True)
        profiles.append(fit_reader(keys, y))
        del keys, y
    terms = pool(profiles, [f["scale"] for f in inputs["fits"]])
    table = dict(version=inputs["version"], contour=True, readers=len(READERS), terms=terms)
    raw = (json.dumps(table, allow_nan=False, separators=(",", ":"))+"\n").encode()
    subprocess.run(["node", "--input-type=module", "-e", """
import {readFileSync} from "node:fs";
import {validateContrast} from "./contrast.mjs";
validateContrast(JSON.parse(readFileSync(0,"utf8")));
"""], input=raw, check=True, cwd=HERE.parent)
    fd = os.open(dest, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as out:
        out.write(raw)
    print(len(terms), "terms", sha256(raw).hexdigest(), flush=True)


if __name__ == "__main__":
    main()
