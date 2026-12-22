"""New reading -> event clock -> articulation and prosody -> two existing scores."""

from itertools import groupby

import numpy as np
from algebra import AP, LEVEL, Prosody, Span, Utterance, context, family, reading
from articulation import apply_edge, apply_stop, inflect
from learn import SPLITS, contact, duration, interp
from voicing import decide

# No invented examples for missing phones. Report every proxy on the trace.
PROXIES = {
    "z": "j",
    "j": "z",
    "f": "h",
    "v": "b",
    "ts": "ch",
    "ch": "sh",
    "b": "d",
    "p": "t",
    "g": "d",
    "d": "g",
    "w": "u",
    "y": "i",
    "N": "n",
    "r": "d",
    "h": "s",
    "m": "n",
    "n": "m",
    "cl": "k",
    "I": "i",
    "U": "u",
    "kw": "k",
    "gw": "g",
}
OPTIONS = ("U", "A", "P")


def proxy(s, targets):
    candidates = [s]
    if s.endswith("y") and len(s) > 1:
        candidates.append(s[:-1])
    if candidates[-1] in PROXIES:
        candidates.append(PROXIES[candidates[-1]])
    for choice in candidates:
        if choice in targets:
            return choice
    raise ValueError("Missing phone and no evidence for a proxy: " + s)


def parse_mode(options):
    if any(c not in OPTIONS for c in options) or len(set(options)) != len(options):
        raise ValueError("Use each of U A P at most once")
    return "".join(c for c in OPTIONS if c in options)


def plan(parts, model, options="UAP", speed=1.0, direction="auto", variants=False):
    options = parse_mode(options)
    if not 0.5 <= speed <= 2 or direction not in ("auto", "pooled", "level", "rise", "fall"):
        raise ValueError("Expected 0.5–2x and a known contour")
    if variants and "A" not in options:
        raise ValueError("Variants require A")
    targets = model["A"]["targets"]
    spans = Utterance((Span("_", 8),))
    trace = [dict(group=-1)]
    for j, (r, bound) in enumerate(parts):
        mode = ("rise" if bound == "?" else "pooled") if direction == "auto" else direction
        if "P" not in options:
            mode = "level"
        if mode not in model["P"]["modes"]:
            if direction != "auto":
                raise ValueError("Not enough examples for " + mode)
            mode = "pooled"
        r = decide(r, model["A"].get("variants", {}), variants)
        events = [dict(e, requested=e["symbol"], symbol=proxy(e["symbol"], targets)) for e in r]
        body = []
        for e in context(events):
            t, keys = duration(model["U"], e, "U" in options)
            long = e.get("long", 0)
            t += long * model["U"]["centres"][e["symbol"]]
            frames = max(2, round(t / speed))
            pairs = model["A"]["pairs"]
            prev_req = events[len(body) - 1]["requested"] if body else "#"
            next_req = events[len(body) + 1]["requested"] if len(body) + 1 < len(events) else "#"
            trace.append(
                dict(
                    e,
                    group=j,
                    mode=mode,
                    duration_keys=keys,
                    pair=pairs.get(prev_req + "|" + e["requested"], 0),
                    nextPair=pairs.get(e["requested"] + "|" + next_req, 0),
                    support=model["A"]["counts"][e["symbol"]],
                )
            )
            body.append(Span(e["symbol"], frames))
        spans = spans.then(Utterance(tuple(body)))
        if j < len(parts) - 1:
            gap = "long" if bound in "。.!?" else "short"
            pause = model["U"][gap] if "U" in options else (55 if gap == "long" else 20)
            spans = spans.then(Utterance((Span("_", max(1, round(pause / speed))),)))
            trace.append(dict(group=-1, gap=gap))
    spans = spans.then(Utterance((Span("_", 12),)))
    trace.append(dict(group=-1))
    if spans.length > 3000:
        raise ValueError("Max duration 30 seconds")
    return [dict(a, **e) for a, e in zip(spans.timeline(), trace, strict=True)]


def control(model, events, options="UAP", offset=0.0, contrast=1.0, gain=0.0, link=False):
    """A single dry pass. No pitch detection or waveform inputs."""
    if not (-12 <= offset <= 12 and 0 <= contrast <= 2 and -30 <= gain <= 6):
        raise ValueError("Pitch, contrast or gain outside limits")
    x = np.zeros((events[-1]["hi"], LEVEL + 1))
    x[:, AP] = 1.0
    x[:, LEVEL] = -160
    pitch = np.zeros(len(x))
    rest = np.ones(len(x), bool)
    from coupling import apply_link

    linked = model["P"].get("link") if link else None
    if link and not linked:
        raise ValueError("No paired variation")
    if link and not all(x in options for x in "AP"):
        raise ValueError("Link requires A and P")
    if linked:
        gain += offset * linked["slope"]
    op = Prosody.scale(contrast, contrast, model["P"]["base"]).then(Prosody.shift(offset, gain))
    for g, run in groupby(events, lambda e: e["group"]):
        if g < 0:
            continue
        run = list(run)
        a, b = run[0]["lo"], run[-1]["hi"]
        pos = (np.arange(b - a) + 0.5) / (b - a)
        previous = None
        mode = run[0]["mode"] if "P" in options else "level"
        contour = interp(model["P"]["modes"][mode]["knots"], pos, SPLITS)
        for e in run:
            lo, hi = e["lo"], e["hi"]
            law, keys = contact(model["A"], e, previous, "full" if "A" in options else "phone")
            previous = law[-1]
            e["contact_keys"] = keys
            e.pop("release", None)
            e["retention"] = (
                model["A"]["memory"][family(e["symbol"])]["k"]
                if "A" in options and e["prev"] != "#"
                else []
            )
            frames = (np.arange(hi - lo) + 0.5) / (hi - lo)
            if "A" in options:
                apply_edge(law, e, model["A"].get("edges", {}))
            x[lo:hi] = interp(law, frames)
            if "A" in options:
                e["release"] = apply_stop(x[lo:hi], e, model["A"].get("stops", {}))
            if "P" in options:
                contour[lo - a : hi - a, 0] += inflect(e, model["P"].get("inflections", {}), frames)
            if e.get("acc") and "P" in options:
                # Explicit score mark. User instruction, not an inferred accent nucleus.
                contour[lo - a : hi - a, 0] += 2.0 * np.sin(np.pi * frames)
        st, db = op(contour[:, 0], contour[:, 1])
        pitch[a:b] = 220.0 * np.exp2(st / 12.0)
        x[a:b, LEVEL] += db
        for e in run:
            e["linked"] = apply_link(x[e["lo"] : e["hi"]], st[e["lo"] - a : e["hi"] - a], e, linked)
        rest[a:b] = False
    return dict(rows=x, pitch=pitch, rest=rest)


def compile_reading(
    text, model, options="UAP", speed=1.0, direction="auto", variants=False, **kwargs
):
    if model["version"] != 1 or model["hop_ms"] != 10:
        raise ValueError("Unsupported analysis")
    events = plan(reading(text), model, options, speed, direction, variants)
    lanes = control(model, events, options, **kwargs)
    return events, lanes
