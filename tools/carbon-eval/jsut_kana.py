#!/usr/bin/env python3
"""Convert JSUT transcripts to hiragana for Ear-SINDy research use.

JSUT audio is not committed. This helper is runtime-only.
"""
from __future__ import annotations

import json
import sys

try:
    import pykakasi
except ImportError as exc:
    raise SystemExit("pykakasi is required at runtime: pip install pykakasi") from exc


DIGIT = str.maketrans("0123456789０１２３４５６７８９", "01234567890123456789")


def to_hira(text: str) -> str:
    kks = pykakasi.kakasi()
    hira = "".join(item["hira"] for item in kks.convert(text))
    return hira.translate(DIGIT)


def main() -> None:
    src = sys.argv[1]
    dst = sys.argv[2]
    rows = []
    with open(src, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line or ":" not in line:
                continue
            utt_id, text = line.split(":", 1)
            rows.append({"id": utt_id, "text": text, "kana": to_hira(text)})
    with open(dst, "w", encoding="utf-8") as out:
        json.dump(rows, out, ensure_ascii=False, indent=2)
        out.write("\n")
    print(f"wrote {len(rows)} rows to {dst}")


if __name__ == "__main__":
    main()
