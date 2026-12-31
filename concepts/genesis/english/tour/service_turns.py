"""Read the locked service audio one turn at a time, after the full-scene study.

The speaker switch is known to the synthesizer. Do not infer these cuts from
an ASR transcript. The four disjoint spans partition the original samples.
Report the same per-scene score and the cost of keeping alignments per turn.
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess

from service import VARIANTS, save, verify
from turns import read_turns
from paired import alignment, scores, words
from dialogue_asr import normalize
from readback import load_asr


def boundaries(trace):
    result = []
    for line, timing in zip(trace["lines"], trace["timing"], strict=True):
        first = timing[0][2][0][1]
        last = timing[-1][2][-1][2]
        result.append(dict(startMs=first, endMs=last, text=line["text"]))
    if len(result) != 4:
        raise ValueError("Expected four lines")
    return result


def locked(root):
    full = json.loads((root/"service-audio.json").read_bytes())
    if full != verify(root):
        raise ValueError("Changed service audio")
    return full


def listen(root, method, model):
    frozen = locked(root)
    hear = load_asr(method, model)
    results = []
    for variant in VARIANTS:
        for i, row in enumerate(frozen):
            path = root/"service"/variant/(row["id"]+".wav")
            trace = json.loads(path.with_suffix(".json").read_bytes())
            turns = read_turns(path, boundaries(trace), hear)
            if sha256(path.read_bytes()).hexdigest() != row[variant]:
                raise ValueError("WAV changed during transcription")
            results.append(dict(id=row["id"], variant=variant, sha=row[variant], turns=turns))
            if (i+1)%10 == 0:
                print(method, variant, i+1, flush=True)
    save(root/("service-turns-"+method+".json"), results)


def spoken_lines(lines):
    # Produce the same reference words as service.mjs for every line.
    # The secondary ASR normalizer expands only numbers, not titles or signs.
    js = """
    import {readEnglish} from "../words.mjs";
    import {readFileSync} from "node:fs";
    const rows = JSON.parse(readFileSync(0, "utf8"));
    const expected = rows.map(text =>
      readEnglish(text).flatMap(w=>w.spoken ?? [w.word]).join(" "));
    process.stdout.write(JSON.stringify(expected));
    """
    output = subprocess.run(["node", "--input-type=module", "-e", js], check=True,
                            cwd=Path(__file__).resolve().parent, input=json.dumps(lines),
                            capture_output=True, text=True)
    return [words(row) for row in json.loads(output.stdout)]


def collect(root, frozen, method):
    transcript = json.loads((root/("service-turns-"+method+".json")).read_bytes())
    expected = [(r["id"], v, r[v]) for v in VARIANTS for r in frozen]
    if [(r["id"], r["variant"], r["sha"]) for r in transcript] != expected:
        raise ValueError("Wrong WAV or transcription order")
    by_id = {(r["id"], r["variant"]):r["turns"] for r in transcript}
    texts = []
    for row in frozen:
        key = row["id"]
        versions = [by_id[key, v] for v in VARIANTS]
        path = root/"service"/VARIANTS[0]/(key+".json")
        trace = json.loads(path.read_bytes())
        for line, a, b in zip(trace["lines"], *versions, strict=True):
            if a["text"] != line["text"] or b["text"] != line["text"] or \
                    (a["lo"], a["hi"]) != (b["lo"], b["hi"]):
                raise ValueError("Unmatched cuts")
            texts.extend([line["text"], a["transcript"], b["transcript"]])
    normalized = normalize(texts)
    spoken = spoken_lines(texts[::3])
    result = {}
    for kind in ("literal", "expanded"):
        grouped, separate = [], []
        for i, row in enumerate(frozen):
            start = 12*i
            ids = range(start, start+12, 3)
            ref = spoken[4*i:4*i+4]
            trace = json.loads((root/"service"/VARIANTS[0]/(row["id"]+".json")).read_bytes())
            target = words(trace["spoken"])
            if sum(ref, []) != target:
                raise ValueError("Inconsistent spoken reference "+row["id"])
            g = dict(id=row["id"], n=len(target))
            s = dict(g)
            for k, direction in enumerate("ab", 1):
                hyp = [normalized[j+k] if kind == "expanded" else words(texts[j+k]) for j in ids]
                g[direction] = alignment(target, sum(hyp, []))
                costs = [alignment(r, h) for r, h in zip(ref, hyp, strict=True)]
                s[direction] = [sum(x) for x in zip(*costs, strict=True)]
            grouped.append(g)
            separate.append(s)
        result[kind] = {"all": scores(grouped), "rows": grouped,
                        "withinTurns": scores(separate), "separateRows": separate}
        print(method, kind, result[kind]["all"])
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("step", choices=("listen", "score"))
    parser.add_argument("root", type=Path)
    parser.add_argument("--method", choices=("v", "w"))
    parser.add_argument("--model", type=Path)
    args = parser.parse_args()
    root = args.root.resolve()
    if args.step == "score":
        frozen = locked(root)
        save(root/"service-turns-results.json", {k: collect(root, frozen, k) for k in "vw"})
    elif args.method and args.model:
        listen(root, args.method, args.model)
    else:
        parser.error("Supply --method and --model")


if __name__ == "__main__":
    main()
