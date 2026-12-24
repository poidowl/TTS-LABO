"""Measure the four Genesis renders as new, explicitly labelled sources.

    python3 -B loopback.py /private/renders /private/measurements

Expect ja, en, es and ca pairs of 48 kHz mono PCM16 WAV and JSON with
lang and sample_rows in 48 kHz samples. Requires SciPy and aligned.py's
dependencies. Derived .laws.json files stay outside Git.
"""

import argparse
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import wave

import numpy as np
from scipy.signal import resample_poly

if __package__:
    from . import aligned
else:
    import aligned


LANGS = ("ja", "en", "es", "ca")


def downsample(directory, folder, lang):
    with wave.open(str(directory / f"{lang}.wav"), "rb") as src:
        if (src.getframerate(), src.getnchannels(), src.getsampwidth()) != (48000, 1, 2):
            raise ValueError(f"{lang}.wav requires 48 kHz mono PCM16 WAV")
        n = src.getnframes()
        data = src.readframes(n)
        if not n or len(data) != 2 * n:
            raise ValueError(f"Empty or truncated audio in {lang}.wav")

    meta = json.loads((directory / f"{lang}.json").read_text(encoding="utf-8"))
    if not isinstance(meta, dict) or meta.get("lang") != lang or not isinstance(meta.get("sample_rows"), list):
        raise ValueError(f"Expected lang={lang} and sample_rows in {lang}.json")
    rows = []
    start = 0
    for i, item in enumerate(meta["sample_rows"]):
        if not isinstance(item, list) or len(item) != 2:
            raise ValueError(f"Invalid sample_rows[{i}] in {lang}.json")
        key, count = item
        if not isinstance(key, str) or (key != "SIL" and key not in aligned.PHONES[lang]):
            raise ValueError(f"Invalid phone at sample_rows[{i}] in {lang}.json")
        if type(count) is not int or not 0 <= count <= n - start:
            raise ValueError(f"Invalid count at sample_rows[{i}] in {lang}.json")
        # Output sample j is centred at input 2*j. Round boundaries, not
        # lengths, so consecutive odd counts introduce no timing drift.
        stop = start + count
        rows.append([key, (stop + 1) // 2 - (start + 1) // 2])
        start = stop
    if start != n:
        raise ValueError(f"sample_rows total differs from {n} samples in {lang}.wav")

    signal = np.frombuffer(data, dtype="<i2").astype(np.float64)
    pcm = np.rint(resample_poly(signal, 1, 2)).clip(-32768, 32767).astype("<i2")
    with wave.open(str(folder / f"{lang}.wav"), "wb") as dst:
        dst.setparams((1, 2, aligned.RATE, 0, "NONE", "NONE"))
        dst.writeframes(pcm.tobytes())
    (folder / f"{lang}.json").write_text(json.dumps({"lang": lang, "sample_rows": rows}), encoding="utf-8")


def loopback(directory, outdir):
    outdir = outdir.resolve()
    for parent in (outdir, *outdir.parents):
        if (parent == Path(__file__).resolve().parents[3] or (parent / ".git").exists()
                or all((parent / name).exists() for name in ("HEAD", "objects", "refs"))):
            raise ValueError("Keep loopback measurements outside Git checkouts")
    outputs = {lang: outdir / f"{lang}.laws.json" for lang in LANGS}
    for path in outputs.values():
        if path.exists() or path.is_symlink():
            raise FileExistsError(path)
    outdir.mkdir(mode=0o700, parents=True, exist_ok=True)
    # Stage every fit before publishing any file. Same-filesystem links
    # preserve mode 0600 and fail if a destination appeared during fitting.
    with TemporaryDirectory(dir=outdir) as temp:
        stage = Path(temp)
        for lang, path in outputs.items():
            folder = stage / lang
            folder.mkdir()
            downsample(directory, folder, lang)
            aligned.write_laws(folder, stage / path.name, lang)
        for path in outputs.values():
            os.link(stage / path.name, path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("outdir", type=Path)
    args = parser.parse_args()
    try:
        loopback(args.directory, args.outdir)
    except (ValueError, OSError, wave.Error, EOFError) as exc:
        parser.error(str(exc))
