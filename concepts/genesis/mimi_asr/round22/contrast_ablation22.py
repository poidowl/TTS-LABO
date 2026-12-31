"""Counterfactual R22 experiment on all 120 permutations of the five vowels.

No alternate recognizer or model files. Interventions are scoped to this
one process. Use --mode full, variation or fixed for independent CPU jobs.
"""
from __future__ import annotations

import argparse
import contextlib
import itertools
import json
import sys
from unittest.mock import patch

import numpy as np

import dsp22 as dsp
import model22 as model
from test_round22 import _synth_utterance
from train_eval21 import levenshtein_sdi


def utterance(order, scale, f0):
    x, segs = _synth_utterance(scale, f0)
    pieces = [x[round(s*dsp.SR):round(e*dsp.SR)] for s, e, _ in segs]
    labels = [(s, e, order[i-1] if phone != "sil" else phone)
              for i, (s, e, phone) in enumerate(segs)]
    chunks = [pieces[0], *(pieces[1 + "aiueo".index(p)] for p in order), pieces[-1]]
    return np.concatenate(chunks), labels


def experiment(mode):
    field = dsp.analyze_continuous_speech_field
    settings = dict(use_vessel=mode != "fixed", profile_static=mode == "variation")

    def tilted(*args, **kwargs):
        f = field(*args, **kwargs)
        f["mel_clean"] = f["mel_clean"] + shift * dsp.DCT_MAT[2]
        return f

    train = ["".join("aiueo"[(start + i * step) % 5] for i in range(5))
             for start in range(5) for step in range(1, 5)]
    test = ["".join(p) for p in itertools.permutations("aiueo") if "".join(p) not in train]
    assert len(set(train)) == 20 and len(test) == 100 and set(train).isdisjoint(test)
    data = [utterance(t, s, f) for t in train for s in (.92, 1.08) for f in (165., 225.)]
    results = {}
    with contextlib.redirect_stdout(sys.stderr):
        m = model.train_mimi22_small(data, epochs=6, seed=2201, **settings)
    for scale, f0 in ((.95, 175.), (1.05, 215.)):
        cells = {}
        for seq in test:
            x = utterance(seq, scale, f0)[0]
            for name, shift, tap in (("clean", 0, 0), ("mel+", 4, 0), ("mel-", -4, 0),
                                     ("fir+", 0, .45), ("fir-", 0, -.45)):
                y = x + tap * np.r_[0, x[:-1]]
                with patch.object(dsp, "analyze_continuous_speech_field", tilted):
                    out = model.decode_mimi22(m, y, **settings)
                if name == "clean":
                    clean = out
                counts = cells.setdefault(name, dict(edits=0, changed=0, retimed=0, warp=0, rejected=0))
                counts["edits"] += int(levenshtein_sdi(list(seq), out["phones"])[0])
                counts["changed"] += int(out["phones"] != clean["phones"])
                counts["retimed"] += int(out["segments"] != clean["segments"])
                counts["warp"] += int(out["vessel"]["lambda"] != clean["vessel"]["lambda"])
                counts["rejected"] += int(out["guard"] != "ok")
        results[str(int(f0))] = cells
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", choices=("full", "variation", "fixed"), required=True)
    print(json.dumps(experiment(parser.parse_args().mode), sort_keys=True))
