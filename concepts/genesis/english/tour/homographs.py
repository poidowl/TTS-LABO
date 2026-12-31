"""Distinguish US pronunciation alternatives without relying on ASR spelling.

The train and eval TSV files stay local. Use the original UTF-8 byte spans.
Only the target word and its surroundings are sent to each reader, never
the annotation or a normalized spelling chosen by one of the readers.
"""
import argparse
import csv
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess

from paired import scores

HERE = Path(__file__).resolve().parent
# WORDIDs grouped according to the two pronunciations displayed by the reader.
# The annotations are lexical choices, not exact phone transcriptions.
LABELS = {
    "bass": ("bass", "bass_corp"),
    "close": ("close_adj-nou", "close_vrb"),
    "lead": ("lead_nou-vrb", "lead_nou"),
    "live": ("live_vrb", "live_adj"),
    "lives": ("lives_vrb", "lives_nou"),
    "minute": ("minute", "minute_adj"),
    "object": ("object_nou", "object_vrb"),
    "permit": ("permit_nou", "permit_vrb"),
    "present": ("present_adj-nou", "present_vrb"),
    "project": ("project_nou", "project_vrb"),
    "read": ("read_present", "read_past"),
    "record": ("record_nou", "record_vrb"),
    "tear": ("tear_nou", "tear_vrb"),
    "use": ("use_nou", "use_vrb"),
    "wind": ("wind_nou", "wind_vrb"),
}


def parts(r):
    start, end = int(r["start"]), int(r["end"])
    raw = r["sentence"].encode()
    if not 0 <= start < end <= len(raw):
        raise ValueError("Invalid homograph span")
    word = raw[start:end].decode()
    if word.lower() != r["homograph"]:
        raise ValueError("Wrong byte offsets")
    # The classifiers work on English word context. Strip unsupported
    # characters from both sides equally, never the target itself.
    def clean(buf):
        return re.sub(r"[^a-zA-Z.,;:!? ’'\-]", " ", buf.decode()).strip()
    return [clean(raw[:start]), word, clean(raw[end:])]


def read(folder):
    manifest = {}
    items = []
    for key, labels in LABELS.items():
        file = folder/(key+".tsv")
        manifest[key] = sha256(file.read_bytes()).hexdigest()
        with file.open(encoding="utf-8", newline="") as inp:
            for i, row in enumerate(csv.DictReader(inp, delimiter="\t")):
                if row["homograph"] != key:
                    raise ValueError("Wrong file")
                items.append((f"{key}-{i+1}", parts(row), labels.index(row["wordid"])))
    return manifest, items


def predict(engine, dictionary, items):
    cmd = ["node", HERE/"homographs.mjs", engine.resolve(), dictionary.resolve()]
    output = subprocess.check_output(cmd, input=json.dumps([x for _, x, _ in items]).encode())
    return json.loads(output)


def totals(rows, name):
    counts = {}
    for r in rows:
        pair = counts.setdefault(r["word"], [[0,0],[0,0]])
        pair[r["label"]][0] += 1
        pair[r["label"]][1] += int(r[name] == r["label"])
    rates = [right/n for pair in counts.values() for n, right in pair if n]
    return dict(n=len(rows), correct=sum(r[name] == r["label"] for r in rows),
                classes=len(rates), meanRecall=round(100*sum(rates)/len(rates), 3), counts=counts)


def compare(rows, name):
    # One example is one decision. Positive delta means more mistakes.
    data = [dict(n=1, a=[int(r[name] != r["label"]), 0, 0],
                 b=[int(r["current"] != r["label"]), 0, 0]) for r in rows]
    return scores(data)


def run(root, split, trees):
    corpus = root/"homographs/data"
    checklist, cases = read(corpus/split)
    train, examples = read(corpus/"train")
    def normalized(case):
        return " ".join(" ".join(case[1]).lower().split())
    development = {normalized(case) for case in examples}
    overlap = sum(normalized(case) in development for case in cases) if split=="eval" else None
    mode = {k: int(sum(c == 1 for ident, _, c in examples if ident.startswith(k+"-")) >
                   sum(c == 0 for ident, _, c in examples if ident.startswith(k+"-"))) for k in LABELS}
    models = {key:predict(tree, root/"cmudict.dict", cases) for key, tree in trees.items()}
    if any(len(values) != len(cases) for values in models.values()):
        raise ValueError("Missing reader output")
    rows = []
    for i, (ident, text, gold) in enumerate(cases):
        key = text[1].lower()
        row = dict(id=ident, word=key, label=gold, majority=mode[key])
        for model, values in models.items():
            row[model] = values[i]["choice"]
        rows.append(row)
    summaries = {name:totals(rows, name) for name in [*trees, "majority"]}
    pairs = {name:compare(rows, name) for name in [*trees, "majority"] if name != "current"}
    for name, data in summaries.items():
        print(name, data["correct"], "/", len(rows), "macro", data["meanRecall"], data["classes"])
    return dict(split=split, repeatedTrainText=overlap, files=checklist, train=train, summaries=summaries, comparisons=pairs, rows=rows)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("root", type=Path)
    p.add_argument("split", choices=["train", "eval"])
    p.add_argument("--old", required=True, type=Path)
    p.add_argument("--prior", type=Path)
    p.add_argument("--out", required=True, type=Path)
    args = p.parse_args()
    trees = {"old": args.old, "current": HERE.parents[3]}
    if args.prior:
        trees["prior"] = args.prior
    result = run(args.root, args.split, trees)
    with args.out.open("x", encoding="utf-8") as out:
        json.dump(result, out, separators=(",", ":"))
        out.write("\n")


if __name__ == "__main__":
    main()
