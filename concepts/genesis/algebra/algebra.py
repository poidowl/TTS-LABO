"""Three operators on one 10 ms clock. No audio or learned state at import."""

import json
import unicodedata
from dataclasses import dataclass
from itertools import accumulate
from numbers import Integral

import numpy as np
from io_local import bridge
from labels import PHONES

VOWELS = frozenset("aiueo")
NUCLEI = VOWELS | frozenset("NIU")
STOPS = frozenset("k p t ky py ty kw".split())
FRICATION = frozenset("s sh h hy f fy ch ts".split())
UNVOICED = STOPS | FRICATION | {"cl", "I", "U"}
PHASES = np.linspace(0.05, 0.95, 7)
REAL_HZ = np.linspace(0, 12000, 129)
AP_INDEX = np.array([0, 32, 64, 96, 128])
ENV, AP, BODY, LEVEL = slice(0, 129), slice(129, 134), slice(134, 140), 140
LANES = 141
DM_KEYS = ("f1", "f2", "f3", "nasal", "constr", "place")


@dataclass(frozen=True)
class Span:
    symbol: str
    hops: int

    def __post_init__(self):
        if (
            self.symbol not in PHONES | {"_"}
            or isinstance(self.hops, bool)
            or not isinstance(self.hops, Integral)
            or self.hops < 1
        ):
            raise ValueError("Invalid phone or span")


@dataclass(frozen=True)
class Utterance:
    """U. Concatenation shifts every right-hand offset by the left duration."""

    spans: tuple = ()

    def __post_init__(self):
        if not isinstance(self.spans, tuple) or not all(isinstance(v, Span) for v in self.spans):
            raise ValueError("Expected timed phone tuple")

    @property
    def length(self):
        return sum(x.hops for x in self.spans)

    def then(self, other):
        return Utterance(self.spans + other.spans)

    def timeline(self):
        boundaries = list(accumulate((e.hops for e in self.spans), initial=0))
        return [
            dict(symbol=e.symbol, lo=lo, hi=hi)
            for e, lo, hi in zip(self.spans, boundaries[:-1], boundaries[1:], strict=True)
        ]


@dataclass(frozen=True)
class Affine:
    """A. An articulation acting on a previous acoustic state, in dB or coordinates."""

    k: float = 1.0
    d: object = 0.0

    @classmethod
    def toward(cls, target, retention):
        if not 0 <= retention <= 1:
            raise ValueError("retention must lie in [0,1]")
        return cls(retention, (1 - retention) * target)

    def __call__(self, x):
        return self.k * x + self.d

    def then(self, right):
        return Affine(right.k * self.k, right.k * self.d + right.d)


@dataclass(frozen=True)
class Prosody:
    """P. Two commuting lanes. Each lane composes its own scale and translation."""

    st: Affine = Affine()
    db: Affine = Affine()

    def __call__(self, st, db):
        return self.st(st), self.db(db)

    def then(self, right):
        return Prosody(self.st.then(right.st), self.db.then(right.db))

    @classmethod
    def shift(cls, st=0.0, db=0.0):
        return cls(Affine(1.0, st), Affine(1.0, db))

    @classmethod
    def scale(cls, pitch, energy, around):
        return cls(Affine(pitch, (1 - pitch) * around[0]), Affine(energy, (1 - energy) * around[1]))


def family(s):
    for name, members in [
        ("vow", VOWELS),
        ("nasal", {"m", "n", "N", "my", "ny"}),
        ("stop", STOPS),
        ("fric", FRICATION),
        ("silent", {"I", "U", "cl"}),
        ("glide", {"r", "y", "w", "ry"}),
        ("edge", {"#"}),
    ]:
        if s in members:
            return name
    return "other"


def context(phrase):
    """Treat supplied gaps as boundaries. No punctuation prediction."""
    n = len(phrase)
    for k, e in enumerate(phrase):
        prev = phrase[k - 1]["symbol"] if k else "#"
        post = phrase[k + 1]["symbol"] if k + 1 < n else "#"
        yield dict(
            e,
            prev=prev,
            post=post,
            zone="solo" if n == 1 else ("start" if not k else "end" if k == n - 1 else "middle"),
        )


def reading(text):
    """Kana only. Preserve gemination, each long mark and explicit accent."""
    text = unicodedata.normalize("NFKC", text).strip()
    text = "".join(chr(ord(c) - 96) if "ァ" <= c <= "ヶ" else c for c in text)
    if not text or len(text) > 360:
        raise ValueError("Expected 1–360 kana and punctuation")
    normalized = "".join(" " if c.isspace() else c for c in text)
    moras = json.loads(bridge("moras", normalized))
    # Rewalk the original to reject anything skipped by the permissive legacy resolver.
    parts = []
    current = []
    i = 0
    for c in normalized:
        if i > 0:
            i -= 1
            continue
        if c in "ー'’":
            if not current or current[-1]["symbol"] not in NUCLEI:
                raise ValueError("Misplaced length or accent mark")
            if c == "ー":
                current[-1]["long"] += 1
            else:
                current[-1]["acc"] = True
            continue
        if not moras:
            raise ValueError("Unknown reading " + c)
        m = moras.pop(0)
        if c in " ,、.。!?・":
            if m["type"] not in ("bound", "pause"):
                raise ValueError("Unrecognized punctuation")
            if current:
                if current[-1]["symbol"] == "cl":
                    raise ValueError("Trailing っ")
                parts.append((current, c))
                current = []
            elif parts and c in "!?。." and parts[-1][1] not in "!?":
                parts[-1] = (parts[-1][0], c)
            continue
        if c == "っ":
            if m["type"] != "sokuon" or not current or current[-1]["symbol"] == "cl":
                raise ValueError("Misplaced っ")
            syms = ["cl"]
        elif m.get("k", "")[:1] != c:
            raise ValueError("Unknown kana " + c)
        else:
            i = len(m["k"]) - 1
            syms = m["syms"]
            if len(syms) == 3 and syms[1] == "y":
                syms = [syms[0] + "y", syms[2]]
        for s in syms:
            if s not in PHONES:
                raise ValueError("Unknown phone " + s)
            current.append(dict(symbol=s, kana=m.get("k", c), long=0, acc=False))
    if current:
        if current[-1]["symbol"] == "cl":
            raise ValueError("Trailing っ")
        parts.append((current, ""))
    if not parts or moras:
        raise ValueError("Expected kana")
    return parts
