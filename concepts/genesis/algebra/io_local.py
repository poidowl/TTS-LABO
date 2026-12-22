"""All file creation is local, private and exclusive."""

import json
import subprocess
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent


def private(path):
    path = Path(path).resolve()
    # Managed workspaces can have an empty read-only .git mount. A checkout
    # has a gitfile (worktree) or .git/HEAD (including unborn branches).
    if any(
        (p / ".git").is_file()
        or (p / ".git" / "HEAD").exists()
        or ((p / "HEAD").is_file() and (p / "objects").is_dir() and (p / "refs").is_dir())
        for p in (path, *path.parents)
    ):
        raise ValueError("Use a private output directory outside any Git checkout")
    return path


def fresh(path):
    path = private(path)
    path.mkdir(mode=0o700)
    (path / ".gitignore").write_text("*\n")
    return path


def save(path, x):
    with Path(path).open("x", encoding="utf-8") as f:
        json.dump(x, f, allow_nan=False, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def load_wav(path, start=0, stop=None):
    with wave.open(str(path)) as w:
        if (w.getframerate(), w.getsampwidth(), w.getnchannels()) != (48000, 2, 1):
            raise ValueError("Use 48 kHz mono PCM16 WAV")
        end = w.getnframes() if stop is None else round(stop * 48000)
        a = round(start * 48000)
        if not 0 <= a < end <= w.getnframes() or not 4800 <= end - a <= 600 * 48000:
            raise ValueError("Expected a 0.1–600 s interval within the recording")
        w.setpos(a)
        signal = w.readframes(end - a)
        if len(signal) != 2 * (end - a):
            raise ValueError("Truncated audio")
        return np.frombuffer(signal, "<i2").astype(np.float64) / 32768


def put_wav(path, x):
    if x.ndim != 1 or not len(x) or not np.isfinite(x).all() or np.max(abs(x)) >= 1:
        raise ValueError("Invalid signal or PCM16 overflow")
    with Path(path).open("xb") as f:
        with wave.open(f, "wb") as dst:
            dst.setparams((1, 2, 48000, 0, "NONE", "NONE"))
            dst.writeframes(np.clip(np.rint(x * 32768), -32768, 32767).astype("<i2").tobytes())


def bridge(op, data, seed=108):
    if isinstance(data, str):
        data = data.encode("utf8")
    return subprocess.run(
        ["node", str(HERE / "bridge.mjs"), op, str(seed)],
        input=data,
        check=True,
        stdout=subprocess.PIPE,
    ).stdout
