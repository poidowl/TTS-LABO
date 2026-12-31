"""Compare plain and acted English scenes. WER is pooled over reference words."""
import argparse
import json
from pathlib import Path

from faster_whisper import WhisperModel
from asr import tokenize

VARIANTS = ("plain", "acted")


def counts(ref, hyp):
    """Each cell stores (edits, S, D, I). Ties favor diagonal, then deletion."""
    row = [(j, 0, 0, j) for j in range(len(hyp) + 1)]
    for i, word in enumerate(ref, 1):
        new = [(i, 0, i, 0)]
        for j, guess in enumerate(hyp, 1):
            if word == guess:
                new.append(row[j - 1])
                continue
            e, s, d, ins = row[j - 1]
            sub = (e + 1, s + 1, d, ins)
            e, s, d, ins = row[j]
            delete = (e + 1, s, d + 1, ins)
            e, s, d, ins = new[-1]
            insert = (e + 1, s, d, ins + 1)
            new.append(min(sub, delete, insert, key=lambda cell: cell[0]))
        row = new
    return dict(zip(("edits", "S", "D", "I"), row[-1]))


def evaluate(manifest, model):
    items = json.loads(manifest.read_text(encoding="utf-8"))
    if not isinstance(items, list) or not items:
        raise ValueError("Expected a nonempty list of scenes")
    scenes = []
    for item in items:
        ref = tokenize(item["text"])
        if not ref:
            raise ValueError(f"No reference words in scene {item['id']}")
        scene = {"id": item["id"], "text": item["text"], "words": len(ref)}
        for version in VARIANTS:
            wav = manifest.parent / item[version]
            segments, _ = model.transcribe(
                str(wav), language="en", temperature=0.0, beam_size=3,
                vad_filter=False, condition_on_previous_text=False,
            )
            transcript = "".join(seg.text for seg in segments).strip()
            errors = counts(ref, tokenize(transcript))
            scene[version] = {"file": item[version], "transcript": transcript,
                              **errors, "wer": errors["edits"] / len(ref)}
        scenes.append(scene)

    words = sum(scene["words"] for scene in scenes)
    aggregate = {"scenes": len(scenes), "words": words}
    for version in VARIANTS:
        totals = {key: sum(scene[version][key] for scene in scenes)
                  for key in ("edits", "S", "D", "I")}
        wer = totals["edits"] / words
        aggregate[version] = {**totals, "wer": wer, "wer_pct": 100 * wer}
    aggregate["acted_minus_plain_pp"] = (
        100 * (aggregate["acted"]["edits"] - aggregate["plain"]["edits"]) / words
    )
    return {"scenes": scenes, "aggregate": aggregate}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("model", type=Path)
    args = parser.parse_args()
    model = WhisperModel(str(args.model), device="cpu", compute_type="int8",
                         cpu_threads=1, local_files_only=True)
    print(json.dumps(evaluate(args.manifest, model), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
