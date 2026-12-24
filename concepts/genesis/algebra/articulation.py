"""Within-phone landmarks. A stop release is a short event, not a raised shelf."""

from collections import defaultdict

import numpy as np
from algebra import AP_INDEX, LANES, LEVEL, PHASES, STOPS, VOWELS, family
from learn import interp, median, prototype


def stop_peak(e, d):
    if e["symbol"] not in STOPS:
        return None
    a, b = e["lo"], e["hi"]
    if b - a < 3:
        return None
    # Detect the sharpest positive 10 ms change in 1.59–7.97 kHz power.
    high = d["db"][a:b] + 10 * np.log10(np.mean(10 ** (0.1 * d["spec"][a:b, 17:86]), axis=1))
    jump = np.diff(high)
    ix = int(np.argmax(jump)) + 1
    return dict(
        at=a + ix, from_end=b - a - ix, step=float(jump[ix - 1]), valid=bool(jump[ix - 1] > 9.0)
    )


def learn_stops(events, d):
    buckets = defaultdict(list)
    for e in events:
        peak = stop_peak(e, d)
        if not peak or not peak["valid"]:
            continue
        a, b = e["lo"], e["hi"]
        i = peak["at"]
        # Keep two frames of closure, the release itself and the following two.
        # Parameterise the remaining aspiration by phase.
        j = np.clip([i - 2, i - 1, i, i + 1, i + 2, (i + 2 + b) // 2, b - 1], a, b - 1)
        # A silent tract code is not evidence for its resonance.
        active = np.arange(a, b)[d["active"][a:b]]
        if not len(active):
            continue
        closest = active[np.abs(j[:, None] - active).argmin(axis=1)]
        x = np.column_stack((d["spec"][j], d["ap"][j][:, AP_INDEX], d["dm"][closest], d["db"][j]))
        o = dict(law=x, trust=e["trust"], to=peak["from_end"])
        buckets[e["symbol"]].append(o)
        buckets[e["symbol"] + "|" + e["post"]].append(o)
    result = {}
    for k, items in buckets.items():
        if len(items) < 2:
            continue
        w = [e["trust"] for e in items]
        t = int(median([e["to"] for e in items], w))
        result[k] = dict(n=len(w), mass=sum(w), to=t, law=prototype(items).tolist())
    return result


def add_stop_context(base, extra, key):
    """Fill one absent release law. Keep the base speaker's clock and general stop."""
    s, _, vowel = key.partition("|")
    if s not in STOPS or vowel not in VOWELS:
        raise ValueError("Expected a stop and a vowel, e.g. p|e")
    for table in (base, extra):
        if table.get("version") != 1 or table.get("hop_ms") != 10:
            raise ValueError("Expected a Genesis v1 table on a 10 ms clock")
    stops = base["A"]["stops"]
    if key in stops:
        raise ValueError("Refusing to replace an existing stop context")
    if s not in stops or vowel not in base["A"]["targets"] or s not in base["A"]["targets"]:
        raise ValueError("Base table lacks the general stop or the speaker targets")
    law = extra["A"]["stops"].get(key)
    if not law or type(law.get("n")) is not int or law["n"] < 2:
        raise ValueError("Missing repeated observations of the requested release")
    mass = law.get("mass")
    if type(mass) not in (int, float) or not 0 < mass <= law["n"]:
        raise ValueError("Invalid stop evidence mass")
    grid = np.asarray(law.get("law"))
    if (grid.shape != (len(PHASES), LANES) or grid.dtype.kind not in "iuf"
            or not np.isfinite(grid).all()):
        raise ValueError("Expected a finite stop law on the Genesis phase grid")
    if type(law.get("to")) is not int or law["to"] < 1:
        raise ValueError("Invalid stop release position")
    entry = {k: law[k] for k in ("n", "mass", "to", "law")}
    return {**base, "A": {**base["A"], "stops": {**stops, key: entry}}}


def apply_stop(ctrl, e, stops):
    """Warp a learned trajectory around the release. Never mix two waveforms."""
    s = e["symbol"]
    if s not in stops:
        return None
    base = stops[s]
    local = stops.get(s + "|" + e["post"])
    law = np.asarray(base["law"])
    if local:
        w = local["mass"] / (local["mass"] + 4.0)
        law = (1.0 - w) * law + w * np.asarray(local["law"])
    # Anchor the peak relative to the vowel. Do not stretch the release on a long stop.
    n = len(ctrl)
    release = max(1, n - base["to"])
    end = max(release + 4, n - 1)
    knots = np.array(
        [
            release - 2,
            release - 1,
            release,
            release + 1,
            release + 2,
            0.5 * (release + 2 + end),
            end,
        ],
        float,
    )
    wave = interp(law, np.arange(n), knots)
    # The closing section keeps its learned contact except for the last 20 ms.
    first = max(0, release - 2)
    ctrl[first:] = wave[first:]
    if first:
        ctrl[:first, LEVEL] = np.minimum(ctrl[:first, LEVEL], law[0, LEVEL])
    return dict(offset=release, n=base["n"], pair=local["n"] if local else 0)


def learn_edges(events):
    """Shape within an event relative to its own centre, independent of pitch."""
    groups = defaultdict(list)
    for e in events:
        if e["symbol"] in STOPS:
            continue
        for k in (
            e["symbol"] + "|" + family(e["post"]),
            family(e["symbol"]) + "|" + family(e["post"]),
        ):
            groups[k].append(e)
    data = {}
    for key, items in groups.items():
        if len(items) < 3:
            continue
        w = [i["trust"] for i in items]
        if sum(w) < 2.0:
            continue
        x = np.stack([i["law"][:, LEVEL] for i in items])
        x = x - x[:, [len(PHASES) // 2]]
        data[key] = dict(n=len(w), mass=sum(w), shape=median(x, w).tolist())
    return data


def apply_edge(law, e, edges):
    s = e["symbol"]
    key = family(e["post"])
    m = len(PHASES) // 2
    old = law[m, LEVEL]
    for prefix, prior in ((family(s), 12.0), (s, 5.0)):
        p = edges.get(prefix + "|" + key)
        if p:
            w = p["mass"] / (p["mass"] + prior)
            law[:, LEVEL] = (1.0 - w) * law[:, LEVEL] + w * (old + np.asarray(p["shape"]))


def learn_inflections(events, d):
    # Semitone departures from the phone median. Fit only short, coherent
    # segments that cross both halves, with no octave repairs.
    groups = defaultdict(list)
    for e in events:
        if e["symbol"] not in VOWELS:
            continue
        a, b = e["lo"], e["hi"]
        x = d["pitch"][a:b]
        ids = np.flatnonzero(np.isfinite(x))
        if len(ids) < 3 or ids[0] > len(x) * 0.4 or ids[-1] < len(x) * 0.55:
            continue
        x = x[ids]
        curve = np.interp(PHASES, (ids + 0.5) / (b - a), x - np.median(x))
        groups[family(e["prev"])].append((curve, e["trust"]))
    return {
        s: dict(n=len(g), st=median([x for x, _ in g], [w for _, w in g]).tolist())
        for s, g in groups.items()
        if len(g) >= 4
    }


def inflect(e, model, phase):
    s = family(e["prev"])
    if e["symbol"] not in VOWELS or s not in model:
        return 0.0
    val = interp(model[s]["st"], phase)
    return val
