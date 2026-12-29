# Independent Japanese speech baseline

This script transcribes each WAV separately with the multilingual OpenAI Whisper Tiny model converted by SYSTRAN to CTranslate2. The model is [Systran/faster-whisper-tiny at d90ca5fe260221311c53c58e660288d3deb8d356](https://huggingface.co/Systran/faster-whisper-tiny/tree/d90ca5fe260221311c53c58e660288d3deb8d356). The model.bin SHA-256 is `dcb76c6586fc06cbdac6dd21f14cfd129cc4cdd9dce19bf4ffa62e59cbe6e6d1`. The remaining model file hashes are in `tiny.sha256`.

## Reproduce the run

Use Linux x86-64 with Python 3.12.14. Run these setup commands from the directory containing this script to install dependencies and obtain weights. Setup needs internet access.

```sh
set -eu
python3 -m pip install --target lib -r requirements.txt
mkdir -p models/tiny
revision=d90ca5fe260221311c53c58e660288d3deb8d356
for name in config.json model.bin tokenizer.json vocabulary.txt; do
    curl -fsSL "https://huggingface.co/Systran/faster-whisper-tiny/resolve/$revision/$name" -o "models/tiny/$name"
done
sha256sum --check tiny.sha256
```

Inference works offline. Replace the directory and output paths as needed.

```sh
umask 077
python3 transcribe.py /path/to/wavs predictions.json
```

The script reads only WAVs from that directory, in filename order. It writes a UTF-8 JSON map keyed by the original filename including extension. It joins segment text and strips outer whitespace. Empty hypotheses stay empty. It also writes a sibling `predictions.meta.json` with the exact hashes, software versions, inference settings, audio durations and per-file wall time. Timing covers WAV decoding, resampling and recognition, including collection of all segments. It excludes model loading, WAV checksums and result serialization. Shared CPU contention can affect timings.

## Decoding

PyAV 16.0.1 resamples the WAV to 16 kHz mono using the faster-whisper audio loader. The run uses faster-whisper 1.2.1, CTranslate2 4.9.5, NumPy 2.6.0, float32 on CPU, one CPU thread and one worker. The requested language is Japanese (`ja`) and the task is transcription. Beam size is 5, temperature is fixed at 0 with no temperature fallback. Segment timestamps are enabled. Word timestamps and VAD are disabled. No previous text, initial prompt, prefix, hotwords, reference, or external language model is supplied. All unspecified options use faster-whisper 1.2.1 defaults, including its no-speech threshold of 0.6 and log probability threshold of −1.0. The script uses a local model directory and enables offline mode. Device-specific numerical differences can affect beam rankings.
