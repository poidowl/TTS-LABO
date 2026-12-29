"""Repeat the same Japanese Whisper tiny control with upstream temperature fallback.

Separate from MIMI. Never consult a reference, the previous output text, a
token repetition count from the test, or any MIMI decision to select files.
"""

import argparse
import hashlib
import inspect
import json
import os
import time
from pathlib import Path

os.environ.update(
    HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", TOKENIZERS_PARALLELISM="false"
)
from importlib.util import module_from_spec, spec_from_file_location

import ctranslate2
import faster_whisper

TRIAL = Path(__file__).resolve().parents[1] / "round03" / "rival"
SEED = 122916
TEMPERATURES = [0.0, 0.2, 0.4, 0.6, 0.8, 1.0]


def tiny():
    spec = spec_from_file_location("whisper_original_settings", TRIAL / "transcribe.py")
    old = module_from_spec(spec)
    spec.loader.exec_module(old)
    return old


def run(wavs, first, weights, out):
    old = tiny()
    source = json.loads((first / "whisper.meta.json").read_text())
    expected = {
        Path(f).name: h
        for h, f in (
            row.split() for row in (TRIAL / "tiny.sha256").read_text().splitlines()
        )
    }
    if (
        source["decode"] != old.DECODE
        or source["engine"] != old.ENGINE
        or source["model_sha256"] != expected
    ):
        raise ValueError("incorrect antecedent")
    if any(old.digest(weights / k) != h for k, h in expected.items()):
        raise ValueError("unexpected Whisper model")
    if (
        source["ctranslate2"] != ctranslate2.__version__
        or source["faster_whisper"] != faster_whisper.__version__
    ):
        raise ValueError("mismatched library versions")
    files = sorted(wavs.glob("*.wav"))
    if [p.name for p in files] != list(source["files"]):
        raise ValueError("different input set")
    options = {**old.DECODE}
    del options["temperature"]
    # Use upstream fallback thresholds and the same no-prompt deterministic first pass.
    for key, default in {
        "temperature": TEMPERATURES,
        "compression_ratio_threshold": 2.4,
        "log_prob_threshold": -1.0,
        "best_of": 5,
    }.items():
        if (
            inspect.signature(faster_whisper.WhisperModel.transcribe)
            .parameters[key]
            .default
            != default
        ):
            raise ValueError("changed default retry policy")
    ctranslate2.set_random_seed(SEED)
    model = faster_whisper.WhisperModel(str(weights.resolve()), **old.ENGINE)
    if model.model.compute_type != "float32":
        raise ValueError("wrong compute type")
    out.mkdir(exist_ok=False, parents=True)
    records = {}
    began = time.perf_counter()
    for p in files:
        digest = old.digest(p)
        if digest != source["files"][p.name]["wav_sha256"]:
            raise ValueError("different waveform")
        segments, _ = model.transcribe(str(p), **options)
        parsed = list(segments)
        records[p.name] = {
            "sha256": digest,
            "text": "".join(s.text for s in parsed).strip(),
            "warm_segments": sum(float(s.temperature) > 0.0 for s in parsed),
        }
        if len(records) % 16 == 0:
            print(len(records), len(files), flush=True)
    meta = {
        "options": options,
        "temperatures": TEMPERATURES,
        "seed": SEED,
        "files": records,
        "weights": expected,
        "meta_sha256": hashlib.sha256(
            (first / "whisper.meta.json").read_bytes()
        ).hexdigest(),
        "seconds": time.perf_counter() - began,
    }
    with (out / "fallback.json").open("x") as f:
        json.dump(meta, f, ensure_ascii=False)
    print("complete", len(records), round(meta["seconds"], 1), flush=True)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    for k in ("wavs", "first", "weights", "out"):
        ap.add_argument(k, type=Path)
    run(**vars(ap.parse_args()))
