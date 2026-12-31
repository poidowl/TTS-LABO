"""Analyse eight combinations on development lines. Never pass text to a judge."""
import argparse
import json
from pathlib import Path
from statistics import mean
import wave

from coarticulation_study import estimator
from paired import alignment, words
from readback import load_asr


def collect(items, values):
    scores = {}
    for item, value in zip(items, values, strict=True):
        row = scores.setdefault(item["id"], [])
        if len(row) != item["mask"]:
            raise ValueError("Wrong condition order")
        row.append(value)
    if len(scores) != 16 or not all(len(s) == 8 for s in scores.values()):
        raise ValueError("Expected 16 lines and 8 conditions")
    return scores


def estimate(folder, items, model):
    judge = estimator(model)
    values = []
    for item in items:
        # Use the same 80/140 ms leading/trailing silence as the held study.
        source = folder / item["file"]
        with wave.open(str(source), "rb") as f:
            if (f.getframerate(), f.getnchannels(), f.getsampwidth()) != (48000, 1, 2):
                raise ValueError("Unexpected WAV format")
            end = f.getnframes() - 140 * 48
        value, = judge(source, [(80 * 48, end)])
        values.append(value)
    scores = collect(items, values)
    means = [mean(row[k] for row in scores.values()) for k in range(8)]
    return {"bits": ["spectrum", "aperiodicity", "level"], "means": means, "lines": scores}


def errors(folder, items, source, models):
    transcripts = {}
    for engine, model in zip(("v", "w"), models, strict=True):
        judge = load_asr(engine, model)
        transcripts[engine] = collect(items, [judge(folder / item["file"]) for item in items])
    reference = {row["id"] + "_" + str(j): words(line["text"])
                 for row in json.loads(source.read_bytes())[::5]
                 for j, line in enumerate(row["lines"][:2])}
    errors = {}
    for engine, lines in transcripts.items():
        if lines.keys() != reference.keys():
            raise ValueError("Development script changed")
        errors[engine] = {k: [alignment(r, words(h)) for h in lines[k]]
                          for k, r in reference.items()}
    return {"counts": {k: len(v) for k, v in reference.items()}, "edits": errors}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    method = parser.add_mutually_exclusive_group(required=True)
    method.add_argument("--mos", type=Path)
    method.add_argument("--asr", type=Path, nargs=3, metavar=("SERVICE", "VOSK", "WHISPER"))
    args = parser.parse_args()
    items = json.loads((args.folder / "items.json").read_bytes())
    if args.mos:
        result = estimate(args.folder, items, args.mos)
    else:
        source, *models = args.asr
        result = errors(args.folder, items, source, models)
    print(json.dumps(result, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
