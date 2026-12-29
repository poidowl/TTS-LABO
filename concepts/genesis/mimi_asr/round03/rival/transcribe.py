#!/usr/bin/env python3
"""Offline Japanese ASR baseline. Run python3 transcribe.py WAV_DIRECTORY OUTPUT.json."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import sys
import time

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "lib"))
sys.dont_write_bytecode = True
os.environ.update(HF_HUB_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1",
                  OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1", MKL_NUM_THREADS="1",
                  TOKENIZERS_PARALLELISM="false")

import av
import ctranslate2
import faster_whisper
import numpy

ENGINE = dict(device="cpu", compute_type="float32", cpu_threads=1, num_workers=1,
              local_files_only=True)
DECODE = dict(language="ja", task="transcribe", beam_size=5, temperature=0.0,
              condition_on_previous_text=False, initial_prompt=None, prefix=None,
              hotwords=None, vad_filter=False, word_timestamps=False,
              without_timestamps=False)
REQUIRED = ("model.bin", "config.json", "tokenizer.json", "vocabulary.txt")

def digest(p):
    with p.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n',
                    encoding='utf-8')

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--model', type=Path, default=HERE / 'models' / 'tiny')
    args = parser.parse_args()
    files = sorted(p for p in args.folder.iterdir() if p.is_file() and p.suffix.lower()=='.wav')
    if not files:
        parser.error("no WAV files")
    model_hash = {name: digest(args.model/name) for name in REQUIRED}
    if (args.model/'preprocessor_config.json').is_file():
        model_hash['preprocessor_config.json'] = digest(args.model/'preprocessor_config.json')
    model = faster_whisper.WhisperModel(str(args.model.resolve()), **ENGINE)
    hypotheses = {}
    timings = {}
    for p in files:
        start = time.perf_counter()
        segments, info = model.transcribe(str(p), **DECODE)
        hypotheses[p.name] = ''.join(s.text for s in segments).strip()
        elapsed = time.perf_counter() - start
        timings[p.name] = dict(wav_sha256=digest(p), audio_s=info.duration, wall_s=elapsed)
        print(f'{p.name}: {info.duration:.3f} s in {elapsed:.3f} s', file=sys.stderr, flush=True)
    write_json(args.output, hypotheses)
    write_json(args.output.with_suffix(".meta.json"), {
        "python": platform.python_version(), "faster_whisper": faster_whisper.__version__,
        "ctranslate2": ctranslate2.__version__, "av": av.__version__, "numpy": numpy.__version__,
        "model": args.model.name, "model_sha256": model_hash, "engine": ENGINE,
        "compute_type": model.model.compute_type, "decode": DECODE, "files": timings,
        "audio_s": sum(t["audio_s"] for t in timings.values()),
        "wall_s": sum(t["wall_s"] for t in timings.values()),
    })

if __name__ == '__main__':
    main()
