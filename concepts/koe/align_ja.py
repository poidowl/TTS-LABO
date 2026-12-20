"""Align a short Japanese WAV and its known kana reading to KOE1 frames."""
import argparse
import json
import math
from pathlib import Path
import re
import struct
import subprocess
import tempfile
import unicodedata


def normalize(text):
    text = unicodedata.normalize("NFKC", text)
    text = re.sub(r"[\s、。,.!?・…「」]+", "", text)
    text = "".join(chr(ord(c) - 96) if "ァ" <= c <= "ヶ" else c for c in text)
    if not re.fullmatch("[ぁ-ゖー]+", text):
        raise ValueError("読みをかなで指定してください")
    return text


def labels(result, reading, sr, samples, hop):
    chars = [c for seg in result["segments"] for c in seg.get("chars") or []]
    if "".join(c["char"] for c in chars) != reading:
        raise ValueError("WhisperX did not align the complete reading")
    count = math.ceil(samples / hop)

    def boundary(seconds):
        # Select frames whose centers lie in [start, end). Clip partial last hop.
        return min(count, max(0, math.ceil(seconds * sr / hop - 0.5 - 1e-9)))

    previous = 0
    rows = []
    for c in chars:
        start, end, score = (c.get(key) for key in ("start", "end", "score"))
        if (None in (start, end, score) or not 0 <= score <= 1
                or not previous <= start < end <= samples / sr + 0.001):
            raise ValueError(f"Missing or invalid alignment: {c}")
        first, stop = boundary(start), boundary(end)
        if first >= stop:
            raise ValueError(f"No frame center in interval: {c}")
        rows.append(dict(char=c["char"], start=start, end=end, score=score,
                         frame_start=first, frame_end=stop))
        previous = end
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wav", type=Path)
    parser.add_argument("reading", help="Known kana for one utterance")
    parser.add_argument("output", type=Path, help="New output directory")
    parser.add_argument("--device", default="cpu", choices=["cpu", "cuda"])
    parser.add_argument("--model", help="Local Japanese wav2vec2 model directory or HF ID")
    args = parser.parse_args()
    reading = normalize(args.reading)
    if args.output.exists():
        parser.error("Choose a new output directory")
    import whisperx

    audio = whisperx.load_audio(str(args.wav))
    duration = len(audio) / 16000
    if not 0 < duration <= 30:
        parser.error("Use a nonempty clip of up to 30 seconds")
    model, meta = whisperx.load_align_model("ja", args.device, model_name=args.model)
    unknown = set(reading).difference(meta["dictionary"])
    if unknown:
        parser.error(f"Characters missing from model vocabulary: {sorted(unknown)}")
    result = whisperx.align([dict(start=0, end=duration, text=reading)],
                            model, meta, audio, args.device, return_char_alignments=True)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=args.output.parent) as tmp:
        folder = Path(tmp)
        koe = folder / "voice.koe"
        subprocess.run(["node", Path(__file__).with_name("cli.mjs"), "encode",
                        args.wav.resolve(), koe], check=True)
        data = koe.read_bytes()
        magic, version, sr, samples, hop = struct.unpack_from("<4sHIIH", data)
        if (magic != b"KOE1" or version != 1 or not sr or not hop
                or len(data) != 16 + 52 * math.ceil(samples / hop)
                or abs(samples / sr - duration) > 0.001):
            raise ValueError("Unexpected KOE1 format or WAV duration mismatch")
        rows = labels(result, reading, sr, samples, hop)
        # Flag the whole utterance: a weak alignment can shift adjacent boundaries.
        suspect = [i for i, row in enumerate(rows) if row["score"] < 0.5]
        report = dict(review_required=bool(suspect), low_score_indices=suspect,
                      reading=reading, sample_rate=sr, hop_samples=hop,
                      total_samples=samples, chars=rows)
        (folder / "labels.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
            encoding="utf-8")
        folder.rename(args.output)
        if suspect:
            print(f"REVIEW: low character scores at zero-based indices {suspect}")


if __name__ == "__main__":
    main()
