"""Open phone loop for reading Japanese, independent of the voice-law fitter.

Semi-Markov Viterbi decoding with three Gaussian phases per phone.
All scores are additive costs. They are not calibrated confidences.
"""
from dataclasses import dataclass
import wave

import numpy as np
from scipy.fft import dct

from . import PHONES, SILENCE_LABELS
from .bank import _phone_boundaries
from .dsp import _regression_delta, measure_wav
from .kana import reading

# Tuned on development speech only. See mimi/ASR.md for the selection rule.
N_PHASES = 3
SHRINKAGE = 10.0
RIDGE = 0.015
TRANSITION_PSEUDOCOUNT = 0.025
ACOUSTIC_DIVISOR = 6.0
MAX_FRAMES = 45
MIN_SPREAD_DB = 6.0
PAUSE = "_"


@dataclass
class Model:
    labels: tuple[str, ...]
    scale: np.ndarray
    means: np.ndarray
    precision: np.ndarray
    logdet: np.ndarray
    transitions: np.ndarray
    durations: np.ndarray
    provenance: dict
    covariance: str
    divisor: float


def measure(path):
    with wave.open(str(path)) as wav:
        if wav.getframerate() <= 0 or not 0.1 <= wav.getnframes() / wav.getframerate() <= 30:
            raise ValueError("Expected 0.1–30 seconds of mono PCM16 per WAV")
    return measure_wav(path)


def observations(f):
    """19 acoustic measurements, their slopes and changes in slope per 10 ms."""
    envelope = dct(f["shape"], norm="ortho", axis=1)[:, 1:16]
    x = np.column_stack([envelope, f["rel_db"], f["periodicity"]])
    active = f["rel_db"] > -26
    if active.any():
        x -= x[active].mean(axis=0)
    slope = _regression_delta(x)
    return np.column_stack([x, slope, _regression_delta(slope)])


def train(records, *, covariance="full"):
    """Fit using reference annotations only. Retain provenance for overlap checks."""
    pool, durations, pairs, data = {}, {}, [], []
    provenance = dict(recording_ids=[], source_recording_ids=[], wav_sha256s=[],
                      whole_envelopes=[], window_envelopes=[])
    for record in records:
        f = measure(record["resolved_wav_path"])
        bounds = _phone_boundaries(record, f, set())
        for key in ("recording_id", "source_recording_id"):
            provenance[key + "s"].append(str(record[key]))
        provenance["wav_sha256s"].append(f["wav_sha256"])
        sig = f["leakage_signature"]
        if sig["whole_env"] is not None:
            provenance["whole_envelopes"].append(sig["whole_env"])
        provenance["window_envelopes"].extend(sig["windows"])
        frames = observations(f)
        data.append(frames)
        previous, stop = None, 0
        for item in record["phones"]:
            symbol = item["symbol"]
            if symbol in SILENCE_LABELS:
                symbol = PAUSE
            elif symbol not in PHONES:
                raise ValueError(f"Unsupported phone {symbol}")
            begin, end = item["start_sample"], item["end_sample"]
            if begin > stop:
                previous = None
            stop = end
            lo, hi = bounds[begin], bounds[end]
            if hi == lo:
                continue
            if previous is not None:
                pairs.append((previous, symbol))
            previous = symbol
            durations.setdefault(symbol, []).append(hi - lo)
            for q, part in enumerate(np.array_split(frames[lo:hi], N_PHASES)):
                if len(part):
                    pool.setdefault((symbol, q), []).append(part)
    if PAUSE not in durations or len(durations) < 2:
        raise ValueError("References must include both speech and annotated pauses")
    labels = tuple(sorted(durations))
    counts = np.full((len(labels), len(labels)), TRANSITION_PSEUDOCOUNT)
    for left, right in pairs:
        counts[labels.index(left), labels.index(right)] += 1
    transitions = -np.log(counts / counts.sum(axis=1, keepdims=True))

    all_frames = np.vstack(data)
    scale = all_frames.std(axis=0).clip(1e-4)
    prior = np.cov((all_frames / scale).T)
    means, covariances = [], []
    for p in labels:
        for q in range(N_PHASES):
            # An extremely short phone can lack middle or final observations.
            x = np.vstack(pool.get((p, q), pool[p, 0])) / scale
            mu = x.mean(axis=0)
            scatter = (x - mu).T @ (x - mu)
            means.append(mu)
            covariances.append((scatter + SHRINKAGE * prior) / (len(x) + SHRINKAGE))
    cov = np.stack(covariances) + RIDGE * np.eye(len(scale))
    divisor = ACOUSTIC_DIVISOR
    if covariance == "shared":
        # Synthetic vowels and near-identical trajectories can make rare
        # consonants dominate real speech. Tie dispersions across all phases.
        variance = np.diagonal(cov, axis1=1, axis2=2).mean(axis=0)
        cov[:] = np.diag(variance)
        divisor = 15.0
    elif covariance == "diagonal":
        cov *= np.eye(len(scale))
    elif covariance != "full":
        raise ValueError("unknown covariance structure")
    lengths = [np.log(durations[p]) for p in labels]
    centre = np.array([a.mean() for a in lengths])
    spread = np.array([a.std() for a in lengths]).clip(0.32, 0.75)
    d = np.arange(1, MAX_FRAMES + 1)[:, None]
    penalties = 0.75 * ((np.log(d) - centre) / spread) ** 2 - 1
    penalties[:2] = np.inf
    penalties[:, labels.index(PAUSE)] = 0.5
    return Model(labels, scale, np.stack(means), np.linalg.inv(cov),
                 np.linalg.slogdet(cov)[1], transitions, penalties, provenance, covariance, divisor)


def emissions(model, frames):
    """Bound working memory by evaluating at most 128 frames per block."""
    blocks = []
    for start in range(0, len(frames), 128):
        x = frames[start:start + 128] / model.scale
        delta = x[None, :, :] - model.means[:, None, :]
        quadratic = ((delta @ model.precision) * delta).sum(axis=2)
        cost = (model.logdet[:, None] + quadratic) * 0.5
        # Each complete path uses each frame once, so this offset cancels.
        cost -= cost.min(axis=0)
        blocks.append(cost.T.reshape(len(x), len(model.labels), N_PHASES))
    return np.concatenate(blocks) / model.divisor


def decode(model, costs):
    """Jointly choose boundaries and phone identities. Bookend with virtual pauses."""
    n, m, k = costs.shape
    pause = model.labels.index(PAUSE)
    cumulative = np.concatenate([np.zeros((1, m, k)), costs.cumsum(axis=0)])
    enter = np.zeros((n + 1, m))
    enter[0] = model.transitions[pause]
    predecessor = np.full((n + 1, m), pause, dtype=int)
    starts = np.zeros((n + 1, m), dtype=int)
    for end in range(1, n + 1):
        begin = np.arange(max(0, end - MAX_FRAMES), end)
        lengths = end - begin
        width, extra = divmod(lengths, k)
        segment = np.zeros((len(begin), m))
        left = begin
        for q in range(k):
            # Same partition as np.array_split in training.
            right = left + width + (q < extra)
            segment += cumulative[right, :, q] - cumulative[left, :, q]
            left = right
        paths = enter[begin] + segment + model.durations[lengths - 1]
        starts[end] = begin[paths.argmin(axis=0)]
        through = paths.min(axis=0)[:, None] + model.transitions
        predecessor[end] = through.argmin(axis=0)
        enter[end] = through.min(axis=0)

    end, following = n, pause
    final_phone = predecessor[n, pause]
    path = []
    while end:
        p = int(predecessor[end, following])
        start = int(starts[end, p])
        prev = int(predecessor[start, p])
        phases = [float(costs[idx, p, q].sum())
                  for q, idx in enumerate(np.array_split(np.arange(start, end), k))]
        path.append(dict(symbol=model.labels[p], lo=start, hi=end, phases=phases,
                         duration=float(model.durations[end - start - 1, p]),
                         transition=float(model.transitions[prev, p])))
        end, following = start, p
    return dict(segments=path[::-1], exit_cost=float(model.transitions[final_phone, pause]),
                total=float(enter[n, pause]))


def recognize(model, features):
    low, high = np.quantile(features["db"], [0.10, 0.90])
    spread = float(high - low)
    if spread < MIN_SPREAD_DB:
        return dict(status="low_contrast", spread_db=spread, segments=[], phones=[], reading="")
    path = decode(model, emissions(model, observations(features)))
    tokens = [s["symbol"] for s in path["segments"]]
    phones = [p for p in tokens if p != PAUSE]
    return dict(status="decoded" if phones else "pause_only", spread_db=spread,
                phones=phones, reading=reading(tokens), **path)
