"""Collect selected public references with their MIT notices. Never run them."""
import argparse
import csv
import hashlib
from pathlib import Path
import re
import subprocess
from urllib.request import urlopen

PINS = Path(__file__).with_name("sources.tsv")
REPOS = ["tokiko", "tsukinami", "hikkoshiTTS", "yata"]


def get(repo, commit, path, expected, local):
    if repo not in REPOS or not re.fullmatch("[0-9a-f]{40}", commit):
        raise ValueError("invalid pin")
    if not all(re.fullmatch("[A-Za-z0-9_][A-Za-z0-9_.-]*", p) for p in path.split("/")):
        raise ValueError("invalid source path")
    if local:
        data = subprocess.check_output(
            ["git", "--git-dir=" + str(local / repo), "cat-file", "blob", commit + ":" + path]
        )
    else:
        url = f"https://raw.githubusercontent.com/poidowl/{repo}/{commit}/{path}"
        with urlopen(url, timeout=30) as source:
            data = source.read()
    actual = hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()
    if actual != expected:
        raise ValueError(f"Git blob mismatch for {repo}/{commit}/{path}")
    return data


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("destination", type=Path, help="fresh directory outside the lab")
    ap.add_argument("--local", type=Path, help="directory of bare mirrors named after repos")
    ap.add_argument("--repo", choices=REPOS)
    opts = ap.parse_args()
    base = opts.destination.resolve()
    if Path(__file__).resolve().parents[3] in base.parents:
        ap.error("keep source snapshots outside the repository")
    base.mkdir()
    count = 0
    notices = set()
    with PINS.open(encoding="utf8") as src:
        for row in csv.DictReader(src, delimiter="\t"):
            repo, sha, path = row["repo"], row["commit"], row["path"]
            if opts.repo and repo != opts.repo:
                continue
            folder = base / repo / sha
            if folder not in notices:
                license_bytes = get(repo, sha, "LICENSE", row["license_blob"], opts.local)
                if not license_bytes.strip().startswith(b"MIT License"):
                    raise ValueError("Unexpected license")
                folder.mkdir(parents=True)
                (folder / "LICENSE").write_bytes(license_bytes)
                notices.add(folder)
            data = get(repo, sha, path, row["blob"], opts.local)
            target = folder / path
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as dest:
                dest.write(data)
            count += 1
    print(f"{count} verified sources from {len(notices)} snapshots")


if __name__ == "__main__":
    main()
