"""Build transcript-derived reference phonemes locally, independently of the decoder."""

import json
from pathlib import Path

import pyopenjtalk

root = Path.cwd()
labels = json.loads((root / "references.json").read_text(encoding="utf-8"))
phones = {}
for name, item in labels.items():
    symbols = pyopenjtalk.g2p(
        item["text"],
        join=False,
        use_vanilla=True,
        run_marine=False,
        use_tsqyomi=False,
        use_sudachi_kanji_yomi=False,
        predict_nani=False,
    )
    phones[name] = [
        {"I": "i", "U": "u"}.get(s, s) for s in symbols if s not in {"pau", "sil"}
    ]
(root / "phones.json").write_text(
    json.dumps(phones, ensure_ascii=False) + "\n", encoding="utf-8"
)
