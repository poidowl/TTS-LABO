"""Capture paired Nukumi / teacher utterances once, outside the checkout."""
import json
import re
import unicodedata
import wave

import numpy as np


def kana(text):
    text = re.sub(r"[\s、。,.!?・…「」]+", "", unicodedata.normalize("NFKC", text))
    text = "".join(chr(ord(c)-96) if "ァ" <= c <= "ヶ" else c for c in text)
    if not re.fullmatch("[ぁ-ゖー]*", text):
        raise ValueError("Supply a kana transcription: " + text[:40])
    return text


def read_wav(path):
    with wave.open(str(path), "rb") as stream:
        if stream.getsampwidth() != 2 or stream.getnchannels() != 1:
            raise ValueError("16-bit mono WAV required")
        sr = stream.getframerate()
        samples = np.frombuffer(stream.readframes(stream.getnframes()), "<i2").astype(float)/32768
    if sr < 16000 or len(samples) < sr/10 or len(samples) > sr*30 or samples.std() < 1e-6:
        raise ValueError(f"Check audio {path.name}: require 0.1–30 s, >=16 kHz and non-silent")
    return samples, sr


def write_wav(path, x, sr):
    if not np.isfinite(x).all() or not len(x):
        raise ValueError("Invalid samples")
    with wave.open(str(path), "wb") as stream:
        stream.setparams((1, 2, sr, 0, "NONE", "NONE"))
        stream.writeframes(np.rint(np.clip(x, -1, 1)*32767).astype("<i2").tobytes())


def prepare(source, folder):
    import say
    mx = say.mx
    engine = mx.ak.Engine()
    bank = say.load_bank(mx.root, (mx.pilot/"cases.txt").read_text().splitlines())
    entries = []
    for line in source.read_text(encoding="utf-8-sig").splitlines():
        if not line.strip():
            continue
        split, text, reading = line.split("\t")
        if split not in ("train", "test") or not kana(reading) or not text.strip():
            raise ValueError("Expected train/test, sentence and kana in TSV")
        clip = folder / str(len(entries))
        say.speak(engine, bank, text, clip)
        query = engine.create_audio_query(text, 69)
        teacher = mx.ak.audio(engine.synthesis(query, 69))
        write_wav(clip/"teacher.wav", teacher, 24000)
        entries.append(dict(split=split, text=text, reading=kana(reading)))
    (folder/"corpus.json").write_text(json.dumps(entries, ensure_ascii=False), encoding="utf8")


def corpus(folder):
    rows = json.loads((folder/"corpus.json").read_text(encoding="utf8"))
    seen = {}
    for i, row in enumerate(rows):
        reading = kana(row["reading"])
        split = row["split"]
        if not reading or len(reading) > 300 or split not in ("train", "test"):
            raise ValueError("Invalid reading or split")
        if seen.setdefault(reading, split) != split:
            raise ValueError("Same reading in train and test")
        row.update(clip=folder/str(i), reading=reading, id=i)
    if not rows:
        raise ValueError("Empty corpus")
    return rows


class LocalCTC:
    """Free decoding only. Never supply the expected reading to the recognizer."""
    def __init__(self, folder):
        import torch
        from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor
        self.torch = torch
        self.processor = Wav2Vec2Processor.from_pretrained(str(folder), local_files_only=True)
        self.model = Wav2Vec2ForCTC.from_pretrained(str(folder), local_files_only=True).eval()
        self.converter = None

    def __call__(self, path):
        from scipy.signal import resample_poly
        samples, sr = read_wav(path)
        inputs = self.processor(resample_poly(samples, 16000, sr), sampling_rate=16000,
                                return_tensors="pt").input_values
        with self.torch.inference_mode():
            ids = self.model(inputs).logits.argmax(-1)
        raw = self.processor.batch_decode(ids)[0]
        try:
            return raw, kana(raw)
        except ValueError:
            if self.converter is None:
                import pykakasi
                self.converter = pykakasi.kakasi()
            reading = "".join(part["hira"] for part in self.converter.convert(raw))
            return raw, kana(reading)
