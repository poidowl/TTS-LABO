"""Reproduce the English phone contrast experiment in a private directory."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile

from arctic import prepare, texts

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
SPLITS = {
    "fit": ("a", 1, 320), "dev": ("a", 321, 360), "more": ("a", 361, 400),
    "test": ("b", 41, 120), "replicate": ("b", 121, 180),
}


def dump(path, obj):
    with path.open("x") as out:
        out.write(json.dumps(obj, separators=(",", ":")) + "\n")
    print(path.name, hashlib.sha256(path.read_bytes()).hexdigest(), flush=True)


def split(root):
    speakers = [texts(root / name) for name in ("slt", "bdl")]
    norm = lambda s: re.sub("[^a-z]", "", s.lower())
    used = {norm(speakers[0][f"arctic_b{i:04}"]) for i in range(1, 41)}
    for name, (part, start, stop) in SPLITS.items():
        prompts = {}
        for i in range(start, stop + 1):
            key = f"arctic_{part}{i:04}"
            text = speakers[0][key]
            if text != speakers[1][key] or norm(text) in used:
                raise ValueError(f"Repeated or conflicting sentence {key}")
            used.add(norm(text))
            prompts[key] = text
        dump(root / f"{name}.json", prompts)


def split_contour(root):
    slt, bdl = (texts(root / key) for key in ("slt", "bdl"))
    norm = lambda s: re.sub("[^a-z]", "", s.lower())
    used = {norm(slt[f"arctic_{part}{i:04}"])
            for part, stop in (("a", 480), ("b", 180)) for i in range(1, stop+1)}
    rows = {}
    for i in range(181, 261):
        key = f"arctic_b{i:04}"
        text = slt[key]
        if bdl[key] != text or not norm(text) or norm(text) in used:
            raise ValueError(f"Conflicting or repeated prompt {key}")
        used.add(norm(text))
        rows[key] = text
    dump(root / "path.json", rows)


def fit(root):
    from fit import write_laws
    baseline = root / "baseline"
    phones = json.loads(subprocess.check_output(
        ["node", HERE / "readback.mjs", "phones", baseline, root, "fit"]))
    for name in ("slt", "bdl"):
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            for key, seq in phones.items():
                prepare(root / name, key, seq, Path(tmp))
            write_laws(Path(tmp), root / f"{name}320.laws.json", rhythm=True)
    subprocess.run(["node", HERE / "learn-contrast.mjs", root / "contrast.json",
                    root / "slt320.laws.json", root / "bdl320.laws.json"], check=True)


def load_asr(method, model_dir):
    if method == "v":
        import vosk
        from scipy.signal import resample_poly
        import numpy as np
        import wave
        vosk.SetLogLevel(-1)
        model = vosk.Model(str(model_dir))

        def transcribe(path):
            with wave.open(str(path), "rb") as inp:
                if (inp.getnchannels(), inp.getsampwidth(), inp.getframerate()) != (1, 2, 48000):
                    raise ValueError(path)
                x = np.frombuffer(inp.readframes(inp.getnframes()), "<i2")
            pcm = resample_poly(x.astype(float), 1, 3).round().clip(-32768, 32767).astype("<i2")
            rec = vosk.KaldiRecognizer(model, 16000)
            partial = []
            if rec.AcceptWaveform(pcm.tobytes()):
                partial.append(json.loads(rec.Result())["text"])
            partial.append(json.loads(rec.FinalResult())["text"])
            return " ".join(partial).strip()
    else:
        from faster_whisper import WhisperModel
        model = WhisperModel(str(model_dir), device="cpu", compute_type="int8",
                             cpu_threads=1, local_files_only=True)

        def transcribe(path):
            segments, _ = model.transcribe(str(path), language="en", temperature=0.0,
                                           beam_size=3, condition_on_previous_text=False,
                                           vad_filter=False)
            return "".join(s.text for s in segments).strip()
    return transcribe


def listen(root, group, condition, method, model_dir):
    path = root / "takes" / group / condition
    transcribe = load_asr(method, model_dir)
    # No reference tokenization or scoring until both sides are locked.
    records = []
    for i, wav in enumerate(sorted(path.glob("arctic_*.wav")), 1):
        digest = hashlib.sha256(wav.read_bytes()).hexdigest()
        if digest != json.loads(wav.with_suffix(".json").read_text())["hash"]:
            raise ValueError("Changed WAV " + wav.name)
        records.append({"id": wav.stem, "sha": digest, "hyp": transcribe(wav)})
        if i % 20 == 0:
            print(group, condition, method, i, flush=True)
    if [r["id"] for r in records] != list(json.loads((root / f"{group}.json").read_text())):
        raise ValueError("Incomplete WAV set")
    dump(path / f"{method}.json", records)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("action", choices=("split", "fit", "render", "listen", "split-contour"))
    ap.add_argument("root", type=Path)
    ap.add_argument("group", nargs="?", choices=(*SPLITS, "tempo", "path"))
    ap.add_argument("condition", nargs="?", choices=("original", "front", "contrast", "fixed", "clock", "contour"))
    ap.add_argument("method", nargs="?", choices=("v", "w"))
    ap.add_argument("model", nargs="?", type=Path)
    args = ap.parse_args()
    root = args.root.resolve()
    if args.action == "split":
        split(root)
    elif args.action == "split-contour":
        split_contour(root)
    elif args.action == "fit":
        fit(root)
    elif not args.condition:
        ap.error("Group and condition required")
    elif (args.condition in ("fixed", "clock") and args.group != "tempo") or (
            args.group == "tempo" and args.condition not in ("contrast", "fixed", "clock")):
        ap.error("Use contrast, fixed or clock for the separate tempo study")
    elif (args.condition == "contour" and args.group != "path") or (
            args.group == "path" and args.condition not in ("contrast", "contour")):
        ap.error("Use contrast or contour for the path study")
    elif args.action == "render":
        repo = root / "baseline" if args.condition == "original" else REPO
        subprocess.run(["node", HERE / "readback.mjs", "render", repo, root,
                        args.group, args.condition], check=True)
    elif not args.model:
        ap.error("Use v or w and a local model directory")
    else:
        listen(root, args.group, args.condition, args.method, args.model)


if __name__ == "__main__":
    main()
