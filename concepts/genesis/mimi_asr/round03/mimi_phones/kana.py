"""Render MIMI phones as a phonetic hiragana reading for character scoring.

No lexicon or spelling recovery is attempted. For example, o o stays おお,
a pronounced wa is わ even for the particle は, and j i is always じ.
Several sounds share a spelling (h u and f u both give ふ). A two-kana
syllable like きゃ counts as two characters in ordinary edit distance.
"""

# Columns are a, i, u, e, o. Use loanword kana for distinct phones such
# as t i vs ch i. A dash leaves an unsupported glide unpaired so the
# consonant is scored as a replacement and the vowel remains readable.
_ROWS = {
    "k":  "か き く け こ",
    "g":  "が ぎ ぐ げ ご",
    "s":  "さ すぃ す せ そ",
    "sh": "しゃ し しゅ しぇ しょ",
    "z":  "ざ ずぃ ず ぜ ぞ",
    "j":  "じゃ じ じゅ じぇ じょ",
    "t":  "た てぃ とぅ て と",
    "ch": "ちゃ ち ちゅ ちぇ ちょ",
    "ts": "つぁ つぃ つ つぇ つぉ",
    "d":  "だ でぃ どぅ で ど",
    "n":  "な に ぬ ね の",
    "h":  "は ひ ふ へ ほ",
    "f":  "ふぁ ふぃ ふ ふぇ ふぉ",
    "b":  "ば び ぶ べ ぼ",
    "p":  "ぱ ぴ ぷ ぺ ぽ",
    "m":  "ま み む め も",
    "y":  "や - ゆ いぇ よ",
    "r":  "ら り る れ ろ",
    "w":  "わ うぃ - うぇ うぉ",
    "v":  "ゔぁ ゔぃ ゔ ゔぇ ゔぉ",
    "ky": "きゃ - きゅ きぇ きょ",
    "gy": "ぎゃ - ぎゅ ぎぇ ぎょ",
    "ny": "にゃ - にゅ にぇ にょ",
    "hy": "ひゃ - ひゅ ひぇ ひょ",
    "by": "びゃ - びゅ びぇ びょ",
    "py": "ぴゃ - ぴゅ ぴぇ ぴょ",
    "my": "みゃ - みゅ みぇ みょ",
    "ry": "りゃ - りゅ りぇ りょ",
    "kw": "くぁ くぃ - くぇ くぉ",
    "gw": "ぐぁ ぐぃ - ぐぇ ぐぉ",
    "dy": "でゃ - でゅ - でょ",
    "ty": "てゃ - てゅ - てょ",
    "fy": "ふゃ - ふゅ - ふょ",
}
_PAIRS = {
    (onset, vowel): kana
    for onset, row in _ROWS.items()
    for vowel, kana in zip("aiueo", row.split())
    if kana != "-"
}
_SINGLE = {
    "a": "あ", "i": "い", "u": "う", "e": "え", "o": "お",
    "I": "い", "U": "う", "N": "ん", "cl": "っ",
    "_": "", "sil": "", "pau": "", "sp": "",
}


def reading(phones: list[str]) -> str:
    """Join adjacent consonant-vowel pairs and retain each unpaired onset as �.

    Silence emits nothing and prevents pairing across a pause. Devoiced
    vowels I/U have ordinary i/u spellings. Each unknown token emits one �.
    """
    out = []
    i = 0
    while i < len(phones):
        phone = phones[i]
        i += 1
        if phone in _ROWS and i < len(phones):
            vowel = phones[i]
            if vowel in ("I", "U"):
                vowel = vowel.lower()
            kana = _PAIRS.get((phone, vowel))
            if kana is not None:
                out.append(kana)
                i += 1
                continue
        out.append(_SINGLE.get(phone, "�"))
    return "".join(out)
