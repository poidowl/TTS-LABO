"""Separate training, prediction and scoring for the English duration experiment."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re
from statistics import mean
import subprocess

from arctic import spans, texts

HERE = Path(__file__).resolve().parent
PARTS = {"train": (1, 320), "dev": (321, 400), "check": (401, 480)}
SPEAKERS = ("slt", "bdl")


def prompts(root, part):
    script = texts(root / "slt")
    a, b = PARTS[part]
    lines = {f"arctic_a{i:04}": script[f"arctic_a{i:04}"] for i in range(a, b+1)}
    sample = [re.sub("[^a-z]", "", script[f"arctic_a{i:04}"].lower()) for i in range(1, 481)]
    if len(set(sample)) != len(sample):
        raise ValueError("Duplicate reference")
    return lines


def save(path, obj):
    with path.open("x") as out:
        out.write(json.dumps(obj, separators=(",", ":")) + "\n")
    print(path.name, sha256(path.read_bytes()).hexdigest(), flush=True)


def plans(root, part, clocks=()):
    script = prompts(root, part)
    result = subprocess.run(["node", str(HERE / "clock-plans.mjs"), str(root / "cmudict.dict"),
                             *map(str, clocks)], input=json.dumps(script), text=True,
                            check=True, stdout=subprocess.PIPE)
    return json.loads(result.stdout)


def blocks(plan):
    first = 0
    for i, row in enumerate(plan):
        if i and row["lo"] != plan[i-1]["hi"]:
            yield first, i
            first = i
    if first < len(plan):
        yield first, len(plan)


def train(root, out):
    rows = []
    source = plans(root, "train")
    for speaker in SPEAKERS:
        script = texts(root / speaker)
        for name, text in prompts(root, "train").items():
            if script[name] != text:
                raise ValueError(f"Reference mismatch for {name}")
            seq = source[name]["plan"]
            observations = [None] * len(seq)
            for i, start, end in spans(root/speaker, name, [e["phone"] for e in seq])[0]:
                observations[i] = (end-start)/24
            rows.extend({"phrase": seq[a:b], "observed": observations[a:b]}
                        for a, b in blocks(seq))
    data = out / "duration-input.json"
    save(data, rows)
    for k in (2, 8, 12):
        subprocess.run(["node", str(HERE / "fit-clock.mjs"), str(data),
                        str(out / f"clock-{k}.json"), str(k)], check=True)


def score(root, part, speaker, prediction):
    script = texts(root / speaker)
    stats = {}
    aligned = raw = planned = 0
    for name, text in prompts(root, part).items():
        if script[name] != text:
            raise ValueError(f"Reference mismatch for {speaker} {name}")
        entry = prediction[name]
        seq = entry["plan"]
        marks, count = spans(root/speaker, name, [e["phone"] for e in seq])
        raw += count
        planned += len(seq)
        aligned += len(marks)
        final = {b-1 for a, b in blocks(seq)}
        ms = [(end-start)/24 for _, start, end in marks]
        for key, lengths in entry["estimates"].items():
            if len(seq) != len(lengths) or not marks:
                raise ValueError(name)
            estimate = [lengths[i] for i, _, _ in marks]
            ratio = sum(ms) / sum(estimate)
            dest = stats.setdefault(key, {k: [] for k in
                                         ("abs", "relative", "edge", "predicted", "sentence")})
            for got, ref, (i, _, _) in zip(estimate, ms, marks, strict=True):
                dest["abs"].append(abs(got-ref))
                dest["relative"].append(abs(got*ratio-ref))
                dest["predicted"].append(got)
                if i in final:
                    dest["edge"].append(abs(got-ref))
            dest["sentence"].append(sum(abs(g-r) for g, r in zip(estimate, ms, strict=True)))
    baseline = stats["plain"]["sentence"]
    result = {"aligned": aligned, "observed": raw, "planned": planned,
              "final": len(stats["plain"]["edge"]), "errors_ms": {}}
    for key, values in stats.items():
        errors = values.pop("sentence")
        changes = [round(b-a, 4) for a, b in zip(baseline, errors, strict=True)]
        result["errors_ms"][key] = {
            **{name: round(mean(v), 3) for name, v in values.items() if name != "predicted"},
            "mean_duration": round(mean(values["predicted"]), 3),
            "winDrawLoss": [sum((x>0)-(x<0)==k for x in changes) for k in (-1, 0, 1)]}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["train","predict","score","split"])
    parser.add_argument("root", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--part", choices=["dev", "check"], default="dev")
    parser.add_argument("--speakers", nargs="+", default=SPEAKERS)
    args = parser.parse_args()
    out, part = args.out, args.part
    out.mkdir(exist_ok=True)
    dest = out / f"{part}-clock-plans.json"
    if args.action == "split":
        save(args.root/"tempo.json", prompts(args.root, "check"))
    elif args.action == "train":
        train(args.root, out)
    elif args.action == "predict":
        tables = [args.root / "slt320.laws.json",
                  *(out / f"clock-{k}.json" for k in (2, 8, 12))]
        save(dest, plans(args.root, part, tables))
    else:
        prediction = json.loads(dest.read_text())
        results = {s: score(args.root, part, s, prediction) for s in args.speakers}
        save(out / f"{part}-errors.json", results)


if __name__ == "__main__":
    main()
