"""Resume R4's exact client order, then reserve unseen CV22 JA clients.
Run in a private work directory. Only aggregate split metadata leaves it.
"""

import argparse
from pathlib import Path

import prepare as p

FIRST = (("cv4", 72), ("cvdev", 24), ("cv5", 72))
STAGES = FIRST + (
    ("tune5", 128),
    ("cv6", 200),
    ("cv7", 200),
    ("cv8", 256),
    ("cv9", 320),
    ("cv10", 220),
)


def reserve(root, source, output):
    root = root.resolve()
    previous = p.previous

    def exclude_training(base):
        texts, phones, pcm, mp3 = previous(base)
        more = base / "acc4/train"
        meta = p.read_json(more / "references.json")
        assert len(meta) == 2400
        texts.update(p.normalized(x["text"]) for x in meta.values())
        phones.update(p.fold(z) for z in p.read_json(more / "phones.json").values())
        pcm.update(p.pcm_digest(f) for f in (more / "wavs").glob("*.wav"))
        mp3.update(z["source_sha256"] for z in meta.values())
        return texts, phones, pcm, mp3

    old = p.STAGES
    try:
        p.STAGES = STAGES
        p.previous = exclude_training
        p.main(root, output, source)
    finally:
        p.previous, p.STAGES = previous, old
    for name, _ in FIRST:
        for filename in ("references.json", "phones.json"):
            assert (root / "acc4/reserved" / name / filename).read_bytes() == (
                output / name / filename
            ).read_bytes()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("cv", type=Path)
    parser.add_argument("dest", type=Path)
    args = parser.parse_args()
    reserve(args.root, args.cv, args.dest)
