"""Download only the named non-musical ESC-50 classes, for local research."""

import argparse
import hashlib
import os
import tempfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import ambient16 as amb

BASE = f"https://raw.githubusercontent.com/karolpiczak/ESC-50/{amb.REVISION}"


def fetch(relative, path):
    if path.exists():
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
        q = Path(tmp) / "download"
        with urllib.request.urlopen(f"{BASE}/{relative}", timeout=45) as stream:
            content = stream.read(600001)
        if len(content) > 600000 or not content:
            raise ValueError("wrong size")
        if path.suffix == ".csv":
            if hashlib.sha256(content).hexdigest() != amb.META:
                raise ValueError("wrong metadata")
        elif content[:4] != b"RIFF" or content[8:12] != b"WAVE":
            raise ValueError("expected PCM WAV")
        q.write_bytes(content)
        os.link(q, path)


if __name__ == "__main__":
    os.umask(0o077)
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("directory", type=Path)
    folder = ap.parse_args().directory
    fetch("meta/esc50.csv", folder / "meta.csv")
    files = [p for _, _, p, _ in amb.paths(folder, range(1, 6))]
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda p: fetch("audio/" + p.name, p), files))
    print(amb.checked(folder))
