"""Read complete conversations both ways. Copy the verdict only for identical PCM."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import re

from service import save
from paired import alignment, scores, words
from readback import load_asr

SELECTION = "3908f9182732efea53c9312fcfcb8203625919a2ff55a03108caadfe4e652292"


def recordings(root):
    data = (root/"link-scenes.json").read_bytes()
    audio = json.loads((root/"link-scenes-audio.json").read_bytes())
    if sha256(data).hexdigest() != SELECTION or audio["selection"] != SELECTION:
        raise ValueError("Wrong selection")
    visits = []
    for ref, sample in zip(json.loads(data), audio["cases"], strict=True):
        ident = ref["id"]
        if not re.fullmatch(r"\d{1,2}_\d{5}", ident) or ident != sample["id"] or ref["order"] != sample["order"]:
            raise ValueError("Different scene")
        changed = sample["a"] != sample["b"]
        if bool(sample["moves"]) != changed:
            raise ValueError("Unexpected audio change")
        for side in ref["order"] if changed else "a":
            file = f"link-scenes/{ident}-{side}.wav"
            if sha256((root/file).read_bytes()).hexdigest() != sample[side]:
                raise ValueError("WAV mismatch "+file)
            visits.append(dict(file=file, sha=sample[side]))
    return audio["cases"], visits


def listen(root, method, model):
    _, visits = recordings(root)
    hear = load_asr(method, model)
    heard = []
    for i, item in enumerate(visits, 1):
        heard.append(dict(**item, text=hear(root/item["file"])))
        if i % 10 == 0:
            print(method, i, len(visits), flush=True)
    if visits != recordings(root)[1]:
        raise ValueError("Audio changed during ASR")
    save(root/f"link-scenes-{method}.json", heard)


def evaluate(cases, visits, heard):
    if [{k:v for k,v in row.items() if k != "text"} for row in heard] != visits:
        raise ValueError("Mismatched recognizer output")
    by_file = {r["file"]:words(r["text"]) for r in heard}
    rows = []
    for s in cases:
        ref = words(s["spoken"])
        ident = s["id"]
        if not ref:
            raise ValueError("Missing reference")
        a = by_file[f"link-scenes/{ident}-a.wav"]
        b = by_file[f"link-scenes/{ident}-b.wav"] if s["moves"] else a
        rows.append(dict(id=ident, moves=len(s["moves"]), n=len(ref),
                         a=alignment(ref, a), b=alignment(ref, b)))
    changed = [r for r in rows if r["moves"]]
    return {"rows": rows, "all": scores(rows), "changed": scores(changed) if changed else None}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("step", choices=("listen", "score"))
    parser.add_argument("root", type=Path)
    parser.add_argument("--method", choices=("v", "w"))
    parser.add_argument("--model", type=Path)
    args = parser.parse_args()
    root = args.root
    if args.step == "listen":
        if not args.model or not args.method:
            parser.error("Specify --method and --model")
        listen(root, args.method, args.model)
    else:
        cases, visits = recordings(root)
        result = {m:evaluate(cases, visits, json.loads((root/f"link-scenes-{m}.json").read_bytes()))
                  for m in "vw"}
        save(root/"link-scenes-results.json", result)
        for m, data in result.items():
            print(m, data["all"], data["changed"])


if __name__ == "__main__":
    main()
