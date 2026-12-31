"""Estimate timing targets from aligned D-to-weak-vowel transitions, before scoring."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
from statistics import median
import subprocess

from arctic import spans, texts

HERE = Path(__file__).resolve().parent
PLAN = """
import {readFileSync} from "node:fs";
import {parseCMU} from "../words.mjs";
import {planEnglish} from "../prosody.mjs";
const d=JSON.parse(readFileSync(0,"utf8"));
const dictionary=parseCMU(readFileSync(process.argv[1],"utf8"));
for (const [id,text] of Object.entries(d)) {
  const {events}=planEnglish(text,{dictionary,style:"conversational"});
  d[id]=events.filter(e=>e.phone!=="SIL").map(e=>({
    phone:e.phone,stress:e.stress,lo:e.lo,hi:e.hi,word:e.wordIndex,reduced:e.reduced,coda:e.isCoda
  }));
}
process.stdout.write(JSON.stringify(d));
"""


def measure(corpus, plans):
    durations = defaultdict(list)
    for key, events in plans.items():
        aligned, _ = spans(corpus, key, [e["phone"] for e in events])
        known = {i:(a,b) for i,a,b in aligned}
        for i in range(1, len(events)-1):
            previous, stop, vowel = events[i-1:i+2]
            if (stop["phone"] != "D" or not stop["coda"] or stop["hi"] != vowel["lo"] or
                    stop["word"]+1 != vowel["word"] or vowel["stress"] is None or
                    not (vowel["reduced"] or vowel["stress"] == 0)):
                continue
            if i not in known or i+1 not in known or known[i][1] != known[i+1][0]:
                continue
            kind = "N" if previous["phone"] == "N" else "vowel" if previous["stress"] is not None else "other"
            durations[kind].append((known[i][1]-known[i][0])/24)  # 24 kHz sample indices
    return {k:dict(count=len(v), medianMs=median(v)) for k,v in sorted(durations.items())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    root = parser.parse_args().root.resolve()
    names = [f"arctic_a{i:04}" for i in range(1,321)]
    source = texts(root/"slt")
    sample = {k:source[k] for k in names}
    plans = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", PLAN, str(root/"cmudict.dict")],
        input=json.dumps(sample).encode(), cwd=HERE))
    for speaker in ("slt", "bdl"):
        recording = root/speaker
        prompts = texts(recording)
        if any(prompts.get(k) != sample[k] for k in names):
            raise ValueError("Different prompt list in "+speaker)
        print(speaker, json.dumps(measure(recording, plans)))


if __name__ == "__main__":
    main()
