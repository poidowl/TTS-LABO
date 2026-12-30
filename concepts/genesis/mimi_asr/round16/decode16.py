"""Evaluate the gate before decoding. Keep the original R13 path for comparisons."""

import background7 as bg
import bed13
from listen12 import evaluate
from voice16 import abstain, measure


def decode(reader, path, *, trace=False, audit=False):
    f, x = bg.read_input(path)
    evidence = measure(x)
    if not audit and abstain(evidence):
        return [], "no_speech_evidence", "raw", False, evidence
    h, guard, mode, bed = bed13.route(f, x)
    z, mode = bed13.revise(h, mode, bed, len(x), "R13")
    result = [] if z is None else evaluate(reader, z, ("R12",), trace, mode)["R12"]
    return result, guard, mode, z is not h, evidence
