"""Optional blind decoding for the lamp controls. Accept one PCM WAV on stdin."""
import hashlib
import io
import json
from pathlib import Path
import re
import sys
import wave

import numpy as np
import pykakasi
from pywhispercpp.model import Model
from rapidfuzz.distance.Levenshtein import distance
from scipy.signal import resample_poly
import sherpa_onnx


# Pinned to the two public model revisions linked in README.md.
FILES = {
    "tokens": ("judge/tokens.txt", "2c3ac659818a48a0c04010e0593bbc4d7c8a24a054340b01131499c05fd52def"),
    "decoder": ("judge/decoder-epoch-99-avg-1.int8.onnx", "8f0bff94d38797b03b762634ed03211a8e303d06cc4603cdd0cf4199d6eb1485"),
    "encoder": ("judge/encoder-epoch-99-avg-1.int8.onnx", "2c7bd08a8a99f9ddd0d9e458456577b1f6279214e51426f114f9eced44c54e1d"),
    "joiner": ("judge/joiner-epoch-99-avg-1.int8.onnx", "49cc7ea1d3d35a40a27442db5e89996da64bf0e683a903dce76e99e57a12e4de"),
    "whisper": ("ggml-base.bin", "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe"),
}


def checked_files(folder):
    files = {}
    for key, (name, expected) in FILES.items():
        path = folder / name
        with path.open("rb") as fp:
            if hashlib.file_digest(fp, "sha256").hexdigest() != expected:
                raise ValueError(f"Unexpected model checksum for {name}")
        files[key] = str(path.resolve())
    return files


def decode(data, files):
    with wave.open(io.BytesIO(data), "rb") as wav:
        if (wav.getframerate(), wav.getsampwidth(), wav.getnchannels()) != (48000, 2, 1):
            raise ValueError("Expected 48 kHz mono PCM16")
        samples = np.frombuffer(wav.readframes(wav.getnframes()), "<i2").astype("f") / 32768.0
    audio = resample_poly(np.pad(samples, 10560), 1, 3).astype("f")
    whisper_path = files.pop("whisper")
    k2 = sherpa_onnx.OfflineRecognizer.from_transducer(**files, num_threads=1)
    stream = k2.create_stream()
    stream.accept_waveform(16000, audio)
    k2.decode_stream(stream)
    whisper = Model(
        whisper_path, n_threads=1, language="ja", no_context=True,
        translate=False, single_segment=True, no_timestamps=True,
        temperature=0.0, temperature_inc=0.0, print_progress=False,
        print_realtime=False, print_timestamps=False, context_params={"use_gpu": False},
    )
    return stream.result.text, "".join(segment.text for segment in whisper.transcribe(audio))


def normalize(s):
    kana = "".join(chr(ord(c) - 96) if "ァ" <= c <= "ヶ" else c for c in s)
    return re.sub(r"[\s。、！？!?]+", "", kana).translate(str.maketrans("をぢづ", "おじず"))


if __name__ == "__main__":
    data = sys.stdin.buffer.read()
    texts = decode(data, checked_files(Path(sys.argv[1])))
    # No reference text or vocabulary hint enters either decoder.
    tokenizer = pykakasi.kakasi()
    reference = normalize("あかいらんぷをつけました")
    results = []
    for text in texts:
        reading = "".join(z["hira"] for z in tokenizer.convert(text))
        kana = normalize(re.sub("[^ぁ-んゔーァ-ヶ]", "", reading))
        results.append(dict(transcript=text, edits=distance(kana, reference)))
    print(json.dumps(dict(sha256=hashlib.sha256(data).hexdigest(), asr=results), ensure_ascii=False))
