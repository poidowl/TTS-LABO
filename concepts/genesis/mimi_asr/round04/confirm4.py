"""Append a reserved independent confirmation panel, preserving both prior panels."""

import prepare as p
from pathlib import Path
import sys

before = p.previous


def extended(root):
    texts, phones, pcm, mp3 = before(root)
    for k in ("cv4", "cvdev"):
        base = root / "accuracy4-fresh" / k
        mp3s = json.loads((base / "references.json").read_text())
        assert mp3s
    more = Path("train")
    texts.update(
        p.normalized(x["text"]) for x in p.read_json(more / "references.json").values()
    )
    phones.update(p.fold(z) for z in p.read_json(more / "phones.json").values())
    pcm.update(p.pcm_digest(f) for f in (more / "wavs").glob("*.wav"))
    mp3.update(
        z["source_sha256"] for z in p.read_json(more / "references.json").values()
    )
    return texts, phones, pcm, mp3


p.previous = extended
p.STAGES = (("cv4", 72), ("cvdev", 24), ("cv5", 72))
p.main(
    Path("..").resolve(),
    Path("reserved"),
    (Path(sys.argv[1]) if len(sys.argv) > 1 else Path("../cv3").resolve().parent),
)
for k in ["cv4", "cvdev"]:
    for f in ["phones.json", "references.json"]:
        assert (Path("reserved", k, f)).read_bytes() == (
            Path("../accuracy4-fresh", k, f)
        ).read_bytes()
