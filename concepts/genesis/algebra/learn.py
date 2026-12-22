"""Fit event laws. There are no frame or phrase lookups at synthesis time."""

from collections import defaultdict
from itertools import groupby

import numpy as np
from algebra import (
    AP,
    AP_INDEX,
    DM_KEYS,
    ENV,
    LEVEL,
    PHASES,
    UNVOICED,
    VOWELS,
    Affine,
    context,
    family,
)

SPLITS = np.linspace(0.0, 1.0, 13)
MODES = ("pooled", "fall", "rise", "level")


def phrases(events):
    return [list(context(list(g))) for _, g in groupby(events, key=lambda x: x["group"])]


def average(x, w):
    return np.average(np.array(x), axis=0, weights=np.maximum(1.0e-12, w))


def median(x, w):
    """Weighted median on the observation axis, also for trajectories."""
    x = np.asarray(x)
    o = np.argsort(x, axis=0, kind="stable")
    cum = np.cumsum(np.asarray(w)[o], axis=0)
    k = (cum >= cum[-1] * 0.5).argmax(axis=0)
    v = np.take_along_axis(x, o, axis=0)
    return np.take_along_axis(v, np.expand_dims(k, 0), axis=0)[0]


def interp(values, x, knots=PHASES):
    y = np.asarray(values)
    if y.ndim == 1:
        return np.interp(x, knots, y)
    lo = np.clip(np.searchsorted(knots, x) - 1, 0, len(knots) - 2)
    f = np.clip((x - knots[lo]) / (knots[lo + 1] - knots[lo]), 0, 1)
    return y[lo] + f[..., None] * (y[lo + 1] - y[lo])


def samples(event, obs):
    """Resample only the training observations at normalised phone phase."""
    lo, hi = event["lo"], event["hi"]
    t = lo + PHASES * (hi - lo)
    j = np.arange(lo, hi)
    w = np.exp(-0.5 * ((t[:, None] - (j + 0.5)) / np.clip((hi - lo) * 0.09, 0.52, 1.25)) ** 2)
    w /= w.sum(1, keepdims=True)
    # Silent DM02 placeholders do not count as measured resonances.
    active = obs["active"][j]
    dm = obs["dm"][j].copy()
    if active.any() and not active.all():
        for k in range(len(DM_KEYS)):
            dm[:, k] = np.interp(j, j[active], dm[active, k])
    # Do not let the silent part of a stop drown out the short release.
    level = 10 * np.log10(w @ np.power(10.0, obs["db"][j] * 0.1))
    salience = w * np.power(10.0, np.clip((obs["db"][j] + 50) / 20, -1.0, 1.0))
    salience /= salience.sum(1, keepdims=True)
    return np.column_stack(
        (salience @ obs["spec"][j], w @ obs["ap"][j][:, AP_INDEX], w @ dm, level)
    )


def observed_events(obs):
    runs = phrases(obs["events"])
    for events in runs:
        for e in events:
            e["law"] = samples(e, obs)
            e["length"] = e["hi"] - e["lo"]
    return runs


def pool(events, key):
    out = defaultdict(list)
    for e in events:
        out[key(e)].append(e)
    return out


def context_keys(e):
    """Separate the edge effect, neighbouring manner and a specific transition."""
    s, p, n = e["symbol"], e["prev"], e["post"]
    return [
        ("zone", family(s), e["zone"]),
        ("left", family(s), family(p)),
        ("right", family(s), family(n)),
        ("after", s, p),
        ("before", s, n),
    ]


def keystr(key):
    return "|".join(key)


def fit_time(events, runs):
    w = [e["trust"] for e in events]
    lengths = [e["length"] for e in events]
    base = float(median(lengths, w))

    def estimate(g):
        ws = [e["trust"] for e in g]
        return float(median([e["length"] for e in g], ws))

    centres = {s: estimate(g) for s, g in pool(events, lambda e: e["symbol"]).items()}
    delta = {}
    errors = np.array([np.log(e["length"] / centres[e["symbol"]]) for e in events])
    # Stage-wise partial pooling. All effects are offsets on log duration.
    for k, prior in enumerate([3.0, 8.0, 8.0, 7.0, 7.0]):
        by = defaultdict(list)
        for i, e in enumerate(events):
            by[keystr(context_keys(e)[k])].append(i)
        for key, idx in by.items():
            if len(idx) < 2:
                continue
            m = np.array(w)[idx].sum()
            val = float(median(errors[idx], np.array(w)[idx]) * m / (m + prior))
            errors[idx] -= val
            delta[key] = dict(offset=val, n=len(idx), mass=float(m))
    gaps = [b[0]["lo"] - a[-1]["hi"] for a, b in zip(runs[:-1], runs[1:], strict=True)]
    # Positive gaps may be non-speech, not verified silent audio or punctuation.
    short = [x for x in gaps if 5 <= x <= 65]
    long = [x for x in gaps if 65 < x <= 120]
    return dict(
        base=base,
        centres=centres,
        effects=delta,
        short=float(np.median(short)) if short else 20.0,
        long=float(np.median(long)) if long else 65.0,
        evidence=[len(short), len(long)],
        unassigned=len(gaps) - len(short) - len(long),
    )


def duration(model, e, use=True):
    centre = model["centres"].get(e["symbol"], model["base"])
    keys = [keystr(k) for k in context_keys(e) if keystr(k) in model["effects"]] if use else []
    t = centre * np.exp(sum(model["effects"][k]["offset"] for k in keys))
    return float(np.clip(t, 2, 40)), keys


def prototype(g):
    x = [e["law"] for e in g]
    w = [e["trust"] for e in g]
    # Robust centre and a bounded effect for atypical but supported variants.
    mid = median(x, w)
    delta = np.array(x) - mid
    scale = np.maximum(median(abs(delta), w) * 3, 1.0e-8)
    out = mid + average(np.clip(delta, -scale, scale), w)
    return out


def retention(events, targets):
    """Fit contact from preceding phone. A weighted least-squares coefficient
    per phase and manner. x is the previous phone's neutral endpoint.
    Only dB shape participates; level and pitch never enter this regression.
    """
    out = {}
    for kind, g in pool(events, lambda e: family(e["symbol"])).items():
        top = np.zeros(len(PHASES))
        bot = np.zeros(len(PHASES))
        n = 0
        for e in g:
            if e["prev"] not in targets:
                continue
            cur = targets[e["symbol"]][:, ENV]
            prev = targets[e["prev"]][-1, ENV]
            u = prev - cur
            # Relative spectral shape in the common 0.19–7.97 kHz support.
            u = u[:, 2:86]
            v = (e["law"][:, ENV] - cur)[:, 2:86]
            bot += e["trust"] * (u**2).sum(1)
            top += e["trust"] * (u * v).sum(1)
            n += 1
        slope = top / np.maximum(bot, 1.0e-12)
        # Positive memory only. Save negative and >1 slopes for audit.
        k = np.clip(slope, 0, 1) * n / (n + 6)
        out[kind] = dict(k=k.tolist(), slope=slope.tolist(), n=n)
    return out


def carry(law, e, memory, previous):
    if previous is None:
        return law.copy()
    out = law.copy()
    for i, k in enumerate(memory[family(e["symbol"])]["k"]):
        if k:
            out[i, ENV] = Affine.toward(law[i, ENV], k)(previous[ENV])
    return out


def fit_a(events):
    by = pool(events, lambda e: e["symbol"])
    targets = {s: prototype(g) for s, g in by.items()}
    mass = {
        s: dict(
            n=len(g), mass=sum(e["trust"] for e in g), agreed=sum(e["mate"] is not None for e in g)
        )
        for s, g in by.items()
    }
    memory = retention(events, targets)
    effects = {}
    errors = []
    for e in events:
        previous = None if e["prev"] == "#" else targets[e["prev"]][-1]
        errors.append(e["law"] - carry(targets[e["symbol"]], e, memory, previous))
    errors = np.stack(errors)
    # Keep phone energy and aperiodicity lanes separate from spectral context.
    errors[:, :, AP] = 0
    errors[:, :, LEVEL] = 0
    bounds = np.r_[np.full(129, 15.0), np.zeros(5), [220.0, 450.0, 360.0, 0.5, 0.45, 0.45], 0.0]
    for j, prior in [(1, 12.0), (2, 12.0), (3, 5.0), (4, 5.0)]:
        by = defaultdict(list)
        for i, e in enumerate(events):
            key = context_keys(e)[j]
            if key[-1] != "#" and key[-1] != "edge":
                by[keystr(key)].append(i)
        for key, idx in by.items():
            if len(idx) < 2:
                continue
            w = np.array([events[i]["trust"] for i in idx])
            if w.sum() < 1.0:
                continue
            effect = average(np.clip(errors[idx], -bounds, bounds), w) * w.sum() / (w.sum() + prior)
            errors[idx] -= effect
            effects[key] = dict(n=len(idx), mass=float(w.sum()), delta=effect.tolist())
    return dict(
        targets={k: v.tolist() for k, v in targets.items()},
        counts=mass,
        memory=memory,
        effects=effects,
    )


def contact(model, e, previous=None, mode="full"):
    law = np.array(model["targets"][e["symbol"]])
    if mode == "centre":
        return np.repeat(law[len(PHASES) // 2 : len(PHASES) // 2 + 1], len(PHASES), axis=0), []
    if mode == "phone":
        return law, []
    out = carry(law, e, model["memory"], previous)
    keys = []
    for key in context_keys(e)[1:] if mode == "full" else []:
        k = keystr(key)
        if k in model["effects"]:
            out += np.asarray(model["effects"][k]["delta"])
            keys.append(k)
    return out, keys


def trend(run, obs):
    """Descriptive mode for fitting. Never called with a test run for inference."""
    a, b = run[0]["lo"], run[-1]["hi"]
    vals = obs["pitch"][a:b]
    vals = vals[np.isfinite(vals)]
    if b - a <= 50 or len(vals) <= 18:
        return None
    tail = int(np.ceil(len(vals) / 4))
    return float(np.median(vals[-tail:]) - np.median(vals[:tail]))


def contour_points(run, obs, targets):
    """Separate position-dependent gain from each phone's own energy envelope."""
    pos, pitch, level, trust = [], [], [], []
    a, b = run[0]["lo"], run[-1]["hi"]
    for e in run:
        s = e["symbol"]
        if s not in targets or s in UNVOICED:
            continue
        j = np.arange(e["lo"], e["hi"])
        phase = (j + 0.5 - e["lo"]) / len(j)
        baseline = interp(np.asarray(targets[s])[:, LEVEL], phase)
        pos.extend((j + 0.5 - a) / (b - a))
        pitch.extend(obs["pitch"][j])
        level.extend(np.where(obs["db"][j] > -55, obs["db"][j] - baseline, np.nan))
        trust.extend(np.full(len(j), e["trust"]))
    return (np.asarray(pos), np.asarray(pitch), np.asarray(level), np.asarray(trust))


def smooth_run(points):
    position, *lanes, weight = points
    out = []
    for lane in lanes:
        valid = np.isfinite(lane)
        if not valid.any():
            return None
        values = lane[valid]
        # Local medians protect the curve from sharp octave errors.
        w = weight[valid] * np.exp(-0.5 * ((position[valid] - SPLITS[:, None]) / 0.085) ** 2)
        out.append([median(values, row) for row in w])
    return np.array(out).T


def fit_p(runs, obs, model):
    groups = defaultdict(list)
    trends = []
    for r in runs:
        diff = trend(r, obs)
        curve = smooth_run(contour_points(r, obs, model["targets"]))
        if curve is None or diff is None:
            continue
        trends.append(diff)
        groups["pooled"].append(curve)
        groups["rise" if diff > 0 else "fall"].append(curve)
    if not trends:
        raise ValueError("Insufficient voiced phrases for prosody")
    pooled = np.stack(groups["pooled"])
    # Each run votes once regardless of duration.
    base = [float(np.median(pooled[:, :, 0])), 0.0]
    modes = {"level": dict(n=len(pooled), knots=[base] * len(SPLITS))}
    for mode, items in groups.items():
        # An additional voice direction is only available given independent runs.
        if len(items) < 2 and mode != "pooled":
            continue
        curve = np.median(np.stack(items), axis=0)
        modes[mode] = dict(n=len(items), knots=curve.tolist())
    return dict(
        modes=modes,
        base=base,
        unclassified=len(runs) - len(trends),
        trend_quantiles=np.quantile(trends, [0.1, 0.25, 0.5, 0.75, 0.9]).tolist(),
    )


def fit(obs):
    runs = observed_events(obs)
    events = [e for r in runs for e in r]
    for s in VOWELS:
        if sum(e["trust"] for e in events if e["symbol"] == s) < 1.0:
            raise ValueError("Insufficient vowel evidence for " + s)
    time = fit_time(events, runs)
    articulation = fit_a(events)
    from voicing import fit_variants

    articulation["variants"] = fit_variants(events, obs)
    from articulation import learn_edges, learn_inflections, learn_stops

    articulation["edges"] = learn_edges(events)
    articulation["stops"] = learn_stops(events, obs)
    prosody = fit_p(runs, obs, articulation)
    prosody["inflections"] = learn_inflections(events, obs)
    from coupling import learn_link

    prosody["link"] = learn_link(events, obs)
    from collections import Counter

    articulation["pairs"] = dict(Counter(e["prev"] + "|" + e["symbol"] for e in events))
    return dict(
        version=1,
        hop_ms=10,
        U=time,
        A=articulation,
        P=prosody,
        support=dict(
            runs=len(runs),
            events=len(events),
            moved=sum(e["adjusted"] for e in events),
            agreed=sum(e["mate"] is not None for e in events),
            pitch_frames=int(np.isfinite(obs["pitch"]).sum()),
        ),
    )
