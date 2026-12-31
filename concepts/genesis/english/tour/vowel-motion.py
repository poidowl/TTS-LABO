"""Compare *rendered* vowel motion with two recorded readings, outside fitting.

Use the COARTICULATION.md folder layout. Send the current row of synthetic
audio down a pipe. No stored or measured features are fed back into speech.
"""
import argparse
from importlib import import_module
import json
from pathlib import Path
import subprocess

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

from arctic import labels, matching, texts

HERE = Path(__file__).resolve().parent
measure = import_module("fit-coarticulation").measure
READERS = {"slt": "A", "bdl": "B"}
RENDER = """
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {parseCMU,parseSpelling} from "./words.mjs";
import {renderDialogue} from "./dialogue.mjs";
import {encodeWav} from "../../../src/wav.mjs";
const {root,rules,scripts}=JSON.parse(readFileSync(0,"utf8"));
const read=file=>readFileSync(join(root,file),"utf8");
const settings={dictionary:parseCMU(read("cmudict.dict")),
  spelling:parseSpelling(JSON.parse(read("reader-all.json")))};
const a={contrast:JSON.parse(read("contrast.json"))},
      b={contrast:JSON.parse(readFileSync(rules,"utf8")),rhythm:JSON.parse(read("clocks/clock-12.json"))};
for (const {id,speaker,text} of scripts) {
  const result={id,speaker};
  for (const [side,params] of Object.entries({a,b})) {
    const {audio,turns}=renderDialogue([{speaker,text}],{...settings,...params});
    const lab=turns[0].words.flatMap(w=>w.timing.map(e=>
      [e.phone.replace(/[012]$/,""),24*e.startMs,24*e.endMs]));
    const pcm=Buffer.from(encodeWav(audio,48000)).subarray(44).toString("base64");
    result[side]={lab,pcm};
  }
  console.log(JSON.stringify(result));
}
"""


def observations(frames, spans):
    # 93.75 to 3000 Hz. Remove per-frame gain, then measure 10 ms steps.
    shape = frames[:, 1:33]
    shape = shape - shape.mean(axis=1, keepdims=True)
    level, pitch = frames[:, -2], frames[:, -1]
    valid = (pitch > 70) & (level > -45)
    centres = np.arange(len(pitch))*240+120
    result = {}
    for i, (symbol, start, stop) in enumerate(spans):
        if symbol[0] not in "AEIOU":
            continue
        a, b = np.searchsorted(centres, [start, stop])
        # Discard the first and last frame inside each phone to limit
        # bleed across boundaries. Never differentiate across a gap.
        a, b = a+1, b-1
        if b-a < 4:
            continue
        ix = np.flatnonzero(valid[a:b-1] & valid[a+1:b])+a
        if len(ix) < 3:
            continue
        delta = lambda x: np.abs(x[ix+1]-x[ix]).mean()
        result[i] = [delta(shape), delta(level),
                     np.abs(12*np.log2(pitch[ix+1]/pitch[ix])).mean()]
    return result


def triplets(corpus, recordings, rendered):
    import base64
    name = rendered["id"]
    rate, x = wavfile.read(recordings / "wav" / (name+".wav"))
    if rate != 16000 or x.dtype != np.int16 or x.ndim != 1:
        raise ValueError("Expected 16 kHz mono PCM16")
    lab = labels(corpus / "lab" / (name+".lab"))
    natural = observations(measure(x.astype(float)/32768), lab)
    def synth(side):
        take = rendered[side]
        pcm = np.frombuffer(base64.b64decode(take["pcm"]), dtype="<i2")
        return observations(measure(resample_poly(pcm.astype(float)/32768, 1, 3)), take["lab"])
    a, b = synth("a"), synth("b")
    phones = lambda seq: [p[0] for p in seq]
    symbols = phones(rendered["a"]["lab"])
    if symbols != phones(rendered["b"]["lab"]):
        raise ValueError("Different transcriptions")
    return [[a[i], b[i], natural[j]] for i, j in matching(symbols, phones(lab))
            if i in a and i in b and j in natural]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("context", type=Path)
    parser.add_argument("--recordings", type=Path)
    args = parser.parse_args()
    root = args.root.resolve()
    recordings = args.recordings or root
    scripts = []
    results = {}
    for reader, speaker in READERS.items():
        source = texts(root / reader)
        scripts.extend(dict(id=key, text=source[key], speaker=speaker)
                       for key in (f"arctic_b{i:04}" for i in range(7, 61)))
        results[speaker] = []
    payload = dict(scripts=scripts, root=str(root), rules=str(args.context.resolve()))
    with subprocess.Popen(["node", "--input-type=module", "-e", RENDER],
                          cwd=HERE.parent, text=True, stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE) as proc:
        proc.stdin.write(json.dumps(payload))
        proc.stdin.close()
        for row, script in zip(proc.stdout, scripts, strict=True):
            rendered = json.loads(row)
            sp = rendered["speaker"]
            if sp != script["speaker"] or rendered["id"] != script["id"]:
                raise ValueError("Wrong sentence")
            reader = "slt" if sp == "A" else "bdl"
            results[sp].extend(triplets(root / reader, recordings / reader, rendered))
        if proc.wait():
            raise ValueError("Synthesis failed")
    results["pooled"] = results["A"] + results["B"]
    report = {"columns": ["shape_dB", "rms_dB", "pitch_semitones"]}
    for key, rows in results.items():
        report[key] = dict(n=len(rows), **dict(zip(
            ("previous", "connected", "recorded"), np.median(rows, axis=0).tolist(), strict=True)))
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
