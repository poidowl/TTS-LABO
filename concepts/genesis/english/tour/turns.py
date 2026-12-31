"""Post-hoc readback of a full dialogue split in its existing silent gaps."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import tempfile
import wave

from dialogue_asr import VARIANTS, counts, normalize, words
from readback import load_asr


def segment(path, turns):
    with wave.open(str(path), "rb") as audio:
        params = audio.getparams()
        if (params.framerate, params.nchannels, params.sampwidth) != (48000, 1, 2):
            raise ValueError("Expected Genesis Radio PCM16 at 48 kHz")
        pcm = audio.readframes(params.nframes)
    if not turns or len(pcm) != 2*params.nframes:
        raise ValueError("Empty script or truncated audio")
    for turn in turns:
        if not 0 <= turn["startMs"] < turn["endMs"] <= params.nframes/48:
            raise ValueError("Invalid turn boundary")
    cuts = [0]
    for a, b in zip(turns, turns[1:]):
        if a["endMs"] > b["startMs"]:
            raise ValueError("Overlapping turns")
        cuts.append(round((a["endMs"]+b["startMs"])*24))
    cuts.append(params.nframes)
    for lo, hi in zip(cuts, cuts[1:]):
        if lo >= hi:
            raise ValueError("Empty slice")
        yield lo, hi, pcm[2*lo:2*hi]


def read_turns(path, turns, transcribe):
    rows = []
    with tempfile.TemporaryDirectory() as tmp:
        for i, (lo, hi, raw) in enumerate(segment(path, turns)):
            clip = Path(tmp)/f"{i}.wav"
            with wave.open(str(clip), "wb") as writer:
                writer.setparams((1, 2, 48000, 0, "NONE", "not compressed"))
                writer.writeframes(raw)
            rows.append(dict(lo=lo, hi=hi, text=turns[i]["text"], transcript=transcribe(clip)))
    return rows


def compare(pairs, scene, transcribe):
    result = {}
    for v in VARIANTS:
        record = scene[v]
        wav = pairs / record["file"]
        if sha256(wav.read_bytes()).hexdigest() != record["sha256"]:
            raise ValueError("Expected the same WAV as the complete readback")
        turns = json.loads(wav.with_suffix(".json").read_bytes())
        if scene["text"] != " ".join(t["text"] for t in turns):
            raise ValueError("Unexpected dialogue")
        rows = read_turns(wav, turns, transcribe)
        hyp = " ".join(r["transcript"] for r in rows)
        ref, expanded = normalize([scene["spoken"], hyp])
        result[v] = dict(sha256=record["sha256"], rate=48000, words=len(ref), rows=rows,
                         literal=counts(ref, words(hyp)), expanded=counts(ref, expanded),
                         whole=record["expanded"])
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pairs", type=Path)
    parser.add_argument("readback", type=Path)
    parser.add_argument("scene")
    parser.add_argument("model", type=Path)
    args = parser.parse_args()
    full = json.loads(args.readback.read_bytes())
    items = [s for s in full["scenes"] if s["id"] == args.scene]
    if len(items) != 1 or full.get("recognizer") not in ("v", "w"):
        parser.error("Expected one scene and a recognizer")
    hear = load_asr(full["recognizer"], args.model)
    print(json.dumps(compare(args.pairs, items[0], hear), indent=2))


if __name__ == "__main__":
    main()
