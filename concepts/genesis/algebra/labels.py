"""Local, optional CTC hints. Hits are anchors, not phoneme boundaries."""

import hashlib
import json
from pathlib import Path

import numpy as np

# prj-beatrice/japanese-hubert-base-phoneme-ctc-v4, mikasa0231 ONNX export.
CHECKSUM = {
    "phoneme_ctc.onnx": "bd1e2e2459528f1c33be0e8fef98754334dbbad9c4403322667e2feca3b8c177",
    "vocab.json": "79aee312b56ec71c4b6a040be0ea5b80750b042445238336674fe931b15e420e",
}
VOCALS = frozenset("aiueoN")
QUIET = frozenset(("pau", "sil", "PAD", "SOS", "EOS", "UNK"))
PHONES = set(
    "a i u e o N I U k g s sh z j t ch ts d n h f b p m y r w v cl ky gy ny hy by py my ry kw gw dy ty fy".split()
)


def anchors(scores, names):
    """20 ms steps, HuBERT receptive-field centre at 12.5 ms. Keep all alternatives."""
    if not len(scores):
        return []
    path = scores.argmax(axis=1)
    points = []
    cuts = np.r_[0, np.flatnonzero(path[1:] != path[:-1]) + 1, len(path)]
    for a, b in zip(cuts[:-1], cuts[1:], strict=True):
        col = path[a]
        name = names[col]
        if name in QUIET:
            continue
        i = a + np.argmax(scores[a:b, col])
        points.append(
            dict(
                symbol=name,
                frame=int(2 * i + 1),
                start=int(2 * a),
                stop=int(2 * b),
                prob=float(np.exp(scores[i, col])),
            )
        )
    return points


def correspond(a, b):
    """One-to-one local matches. Preserve disagreements and unmatched hits."""
    possible = [
        (abs(u["frame"] - v["frame"]), i, j)
        for i, u in enumerate(a)
        for j, v in enumerate(b)
        if abs(u["frame"] - v["frame"]) <= 5 and u["symbol"] == v["symbol"]
    ]
    pairs, used = {}, set()
    for _, i, j in sorted(possible):
        if i not in pairs and j not in used:
            pairs[i] = j
            used.add(j)
    return pairs


class Annotator:
    def __init__(self, root):
        import onnxruntime as ort

        ort.disable_telemetry_events()
        root = Path(root)
        for filename, want in CHECKSUM.items():
            if hashlib.sha256((root / filename).read_bytes()).hexdigest() != want:
                raise ValueError("Unexpected CTC asset: " + filename)
        self.names = {i: p for p, i in json.loads((root / "vocab.json").read_text()).items()}
        so = ort.SessionOptions()
        so.log_severity_level = 3
        so.intra_op_num_threads = 2
        so.inter_op_num_threads = 1
        self.net = ort.InferenceSession(
            str(root / "phoneme_ctc.onnx"), so, providers=["CPUExecutionProvider"]
        )

    def logits(self, signal, normalize=False):
        # Split before normalizing. No context from outside the supplied split.
        blocks = []
        step = 8 * 16000
        margin = 2 * 16000
        for i in range(0, len(signal), step):
            start = max(i - margin, 0)
            end = min(i + step + margin, len(signal))
            x = signal[start:end]
            if normalize:
                x = (x - x.mean()) / np.sqrt(x.var() + 1e-7)
            x = np.pad(x, (0, 80 + (-len(x)) % 320))
            (z,) = self.net.run(None, {"input_values": x[None].astype("f")})
            j = (i - start) // 320
            blocks.append(z[0, j : j + step // 320])
        return np.concatenate(blocks)

    def estimate(self, signal):
        raw = self.logits(signal)
        norm = self.logits(signal, True)
        a, b = anchors(raw, self.names), anchors(norm, self.names)
        # A final partial stride can put a receptive-field centre outside
        # the excerpt. Preserve it as padding, never as real CTC evidence.
        n = len(signal) // 160
        removed = [[e for e in seq if e["frame"] >= n] for seq in (a, b)]
        a, b = ([e for e in seq if e["frame"] < n] for seq in (a, b))
        match = correspond(a, b)
        for i, hit in enumerate(a):
            hit["mate"] = match.get(i)
            hit["weight"] = (
                min(hit["prob"], b[match[i]]["prob"]) if i in match else 0.25 * hit["prob"]
            )
        return dict(hits=a, normalized=b, vocab=self.names, padded=removed), raw, norm
