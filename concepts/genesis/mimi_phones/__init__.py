"""MIMI Japanese diagnostic phoneme ear (pure DSP + semi-Markov search).

No pyworld, onnxruntime, neural weights or network calls are used here.
"""

import numpy as np

VERSION = "1.0.0"
HOP_MS = 10
ANALYSIS_SR = 16000
ANALYSIS_HOP = 160
SUPPORTED_SRS = (16000, 24000, 48000)

PHASES = np.linspace(0.05, 0.95, 7)

PHONES = frozenset(
    "a i u e o N I U k g s sh z j t ch ts d n h f b p m y r w v cl "
    "ky gy ny hy by py my ry kw gw dy ty fy".split()
)

SILENCE_LABELS = frozenset(("sil", "pau", "_", "sp"))

VOWELS = frozenset(("a", "i", "u", "e", "o"))
DEVOICED_VOWELS = frozenset(("I", "U"))
NASALS = frozenset(("m", "n", "N", "my", "ny"))
UNVOICED_STOPS = frozenset(("k", "p", "t", "ky", "py", "ty", "kw"))
VOICED_STOPS = frozenset(("g", "b", "d", "gy", "by", "dy", "gw"))
UNVOICED_FRICS = frozenset(("s", "sh", "h", "hy", "f", "fy", "ch", "ts"))
VOICED_FRICS = frozenset(("z", "j", "v"))
GLIDES = frozenset(("r", "y", "w", "ry"))


def family(symbol: str) -> str:
    if symbol in VOWELS:
        return "vowel"
    if symbol in DEVOICED_VOWELS or symbol == "cl":
        return "silent_core"
    if symbol in NASALS:
        return "nasal"
    if symbol in UNVOICED_STOPS:
        return "unvoiced_stop"
    if symbol in VOICED_STOPS:
        return "voiced_stop"
    if symbol in UNVOICED_FRICS:
        return "unvoiced_fric"
    if symbol in VOICED_FRICS:
        return "voiced_fric"
    if symbol in GLIDES:
        return "glide"
    if symbol == "#":
        return "boundary"
    return "other"
