"""Paired full-scene readback, with a separate numeral spelling diagnostic."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess

from paired import alignment, words
from readback import load_asr

VARIANTS = ("plain", "acted")
EXPAND = Path(__file__).resolve().with_name("spoken-text.mjs")


def counts(ref, hyp):
    s, d, i = alignment(ref, hyp)
    return dict(edits=s+d+i, S=s, D=d, I=i)


def normalize(texts):
    expanded = subprocess.run(["node", str(EXPAND)], input=json.dumps(texts), text=True,
                              capture_output=True, check=True)
    return [words(s) for s in json.loads(expanded.stdout)]


def summary(scenes, field=None):
    total = sum(scene["words"] for scene in scenes)
    aggregate = {"scenes": len(scenes), "words": total}
    for version in VARIANTS:
        rows = [scene[version][field] if field else scene[version] for scene in scenes]
        totals = {key: sum(row[key] for row in rows) for key in ("edits", "S", "D", "I")}
        wer = totals["edits"] / total
        aggregate[version] = {**totals, "wer": wer, "wer_pct": 100 * wer}
    aggregate["acted_minus_plain_pp"] = (
        100 * (aggregate["acted"]["edits"] - aggregate["plain"]["edits"]) / total
    )
    return aggregate


def evaluate(manifest, transcribe):
    items = json.loads(manifest.read_text(encoding="utf-8"))
    if not isinstance(items, list) or not items or len({i["id"] for i in items}) != len(items):
        raise ValueError("Expected distinct nonempty scenes")
    # The recognizer gets only a path. Decode each complete scene once.
    results = []
    for item in items:
        scene = {"id": item["id"], "text": item["text"],
                 "spoken": item.get("spoken", item["text"])}
        for version in VARIANTS:
            wav = manifest.parent / item[version]
            scene[version] = {"file": wav.name, "sha256": sha256(wav.read_bytes()).hexdigest(),
                              "transcript": transcribe(wav)}
        results.append(scene)
    expanded = iter(normalize([s for scene in results for s in (
        scene["spoken"], *(scene[v]["transcript"] for v in VARIANTS))]))
    for scene in results:
        ref = next(expanded)
        if not ref:
            raise ValueError(f"No reference words in scene {scene['id']}")
        scene["words"] = len(ref)
        for version in VARIANTS:
            record = scene[version]
            # Primary: keep digit strings, even when the author spells the
            # number out. Secondary: count differences after expansion.
            errors = counts(ref, words(record["transcript"]))
            record.update(**errors, wer=errors["edits"] / len(ref),
                          expanded=counts(ref, next(expanded)))
    return {"scenes": results, "aggregate": summary(results),
            "expanded": summary(results, "expanded")}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("model", type=Path)
    parser.add_argument("--recognizer", choices=("w", "v"), default="w",
                        help="w for faster-whisper, v for Vosk")
    args = parser.parse_args()
    result = evaluate(args.manifest, load_asr(args.recognizer, args.model))
    result["recognizer"] = args.recognizer
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
