"""Exercise a trusted Genesis checkout with a local private pair and isolated HOME."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import struct
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ["repo", "home", "pair", "lines"]:
        parser.add_argument("--" + name, required=True, type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    root = args.pair.resolve()
    runtime = args.repo.resolve() / "concepts/genesis/kokoro/runtime.mjs"
    laws = (root / "voice.laws.json").read_bytes()
    units = (root / "units.json").read_bytes()
    digest = hashlib.sha256(laws).hexdigest()
    if (
        json.loads(units)["model"] != digest
        or json.loads(laws)["moraPlan"]["version"] != 1
    ):
        raise ValueError("Expected matching private v1 pair")
    env = dict(
        PATH=os.environ["PATH"],
        HOME=str(args.home.resolve()),
        KOKORO_DIR=str(root),
        KOKORO_LAWS_SHA256=digest,
        KOKORO_UNITS_SHA256=hashlib.sha256(units).hexdigest(),
    )
    lines = [
        s.strip()
        for s in args.lines.read_text(encoding="utf-8").splitlines()
        if s.strip()
    ]
    if not lines:
        raise ValueError("No test lines")
    for i, text in enumerate(lines, 1):
        if not re.fullmatch(r"[ぁ-ゖァ-ヶー、。，,.!?！？・… 　\t]+", text):
            raise ValueError(f"Kana required on item {i}")
        kana = "".join(chr(ord(c) + 96) if "ぁ" <= c <= "ゖ" else c for c in text)
        moras = re.findall("[ァ-ヶ][ャュョァィゥェォ]?|ー", kana)
        q = json.dumps(dict(text=text, moras=moras), ensure_ascii=False).encode()
        r = subprocess.run(
            ["node", str(runtime)], env=env, input=q, capture_output=True, timeout=20
        )
        if r.returncode or len(r.stdout) < 12:
            raise ValueError(f"Render failed on item {i}")
        magic, count, frames = struct.unpack_from("<4sII", r.stdout)
        if not (
            magic == b"KKR1"
            and count == len(moras)
            and frames > 0
            and len(r.stdout) == 12 + 24 * count + 1920 * frames
        ):
            raise ValueError(f"Invalid response on item {i}")
    print("Valid FS01 packets:", len(lines))


if __name__ == "__main__":
    main()
