"""Acoustic comparisons on the rendered PCM, using two experiments.

1. Place proposed phones on the observed clock to isolate A and P.
2. Give only the symbols for each run. No timing or trend inside is supplied.
"""

import numpy as np
from algebra import context
from articulation import stop_peak
from compose import control, proxy
from learn import duration
from synth import akina, fs01, play


def bands(x):
    """Hann power, centred on the 10 ms bins. 24 absolute 500 Hz bands."""
    from numpy.lib.stride_tricks import sliding_window_view

    y = np.pad(x, (240, 240))
    w = np.hanning(960)
    z = np.fft.rfft(sliding_window_view(y, 960)[::480] * w, axis=1)
    p = (abs(z[:, :240]) ** 2).reshape(-1, 24, 10).sum(2) * 2.0 / (960 * w.dot(w))
    return 10.0 * np.log10(np.maximum(p, 1.0e-10))


def rise(x):
    """Sharpest positive change of 1.5–8 kHz over adjacent 10 ms bins."""
    energy = 10 * np.log10((10 ** (0.1 * x[:, 3:16])).sum(1))
    d = np.diff(energy)
    index = int(np.argmax(d))
    return index + 1, float(d[index])


def layout(runs, model, options=None):
    """Each run starts after a fixed rest; earlier timing cannot select a later law."""
    parts = []
    plans = []
    now = 0
    for seq in runs:
        try:
            phone = [
                dict(
                    symbol=proxy(e["symbol"], model["A"]["targets"]),
                    requested=e["symbol"],
                    mode="pooled",
                    group=e["group"],
                )
                for e in seq
            ]
        except ValueError:
            continue
        group = list(context(phone))
        plans.append(dict(group=-1, lo=now, hi=now + 20))
        now += 20
        for ev, q in zip(group, seq, strict=True):
            n = (
                q["hi"] - q["lo"]
                if options is None
                else max(2, round(duration(model["U"], ev, "U" in options)[0]))
            )
            ev["lo"], ev["hi"] = now, now + n
            now += n
        plans.extend(group)
        parts.append((seq, group))
    if not parts:
        return [], []
    plans.append(dict(group=-1, lo=now, hi=now + 20))
    return plans, parts


def render(lanes, route, seed=108):
    if route == "dm02":
        return play(akina(lanes)[0], "render")
    if route != "fs01":
        raise ValueError("Unknown synthesis route")
    return play(fs01(lanes), "play", seed)


def fixed_clock(runs, d, model, true, route="fs01", seed=108):
    """Same phones and times. The reference threshold selects stops only for scoring."""
    plan, groups = layout(runs, model)
    if not groups:
        return []
    pred = {}
    for option, key in [("", "0"), ("A", "1"), ("P", "t"), ("AP", "p")]:
        pred[key] = bands(render(control(model, plan, option), route, seed))
    rec = []
    for orig, chosen in groups:
        for ev, e in zip(chosen, orig, strict=True):
            if ev["symbol"] != e["symbol"]:
                continue
            a, b = e["lo"], e["hi"]
            peak = stop_peak(e, d)
            ref = true[a:b]
            r = dict(group=e["group"], symbol=e["symbol"], at=a)
            if peak and peak["valid"] and ev.get("release"):
                at, steep = rise(ref)
                r.update(recorded_peak_ms=10 * at, recorded_step_db=steep)
            for key, out in pred.items():
                decoded = out[ev["lo"] : ev["hi"]]
                diff = decoded - ref
                r["spectrum" + key] = float(abs(diff).mean())
                r["shape" + key] = float(abs(diff - diff.mean(1, keepdims=True)).mean())
                if b - a > 1:
                    r["change" + key] = float(abs(np.diff(diff, axis=0)).mean())
                if "recorded_step_db" in r:
                    pos, y = rise(decoded)
                    r["peak" + key] = abs(r["recorded_peak_ms"] - 10 * pos)
                    r["rise" + key] = abs(r["recorded_step_db"] - y)
            rec.append(r)
    return rec


def run_errors(runs, model, true, route="fs01"):
    """No time warp. The reference is never used to size candidate segments.

    Compute two separate scores on each run. Absolute spectral difference
    over the common prefix and over the union, with absent bands at -100 dB.
    A third measure, end-of-run error, has no dependence on the acoustic floor.
    """
    records = {}
    for option, key in [("", "0"), ("U", "u"), ("AP", "p"), ("UAP", "all")]:
        plan, parts = layout(runs, model, option)
        if not parts:
            return []
        pred = bands(render(control(model, plan, option), route))
        for orig, chosen in parts:
            a, b = orig[0]["lo"], orig[-1]["hi"]
            ma, mb = chosen[0]["lo"], chosen[-1]["hi"]
            ref = true[a:b]
            x = pred[ma:mb]
            n = min(len(ref), len(x))
            t = max(len(ref), len(x))
            r = records.setdefault(
                a,
                dict(
                    at=a,
                    group=orig[0]["group"],
                    n=len(orig),
                    ms=len(ref) * 10,
                    proxy=sum(
                        e["symbol"] != q["symbol"] for e, q in zip(orig, chosen, strict=True)
                    ),
                ),
            )
            r["end" + key] = 10 * abs(len(ref) - len(x))
            r["ms" + key] = len(x) * 10
            r["prefix" + key] = float(abs(ref[:n] - x[:n]).mean())
            u, v = np.full((2, t, 24), -100.0)
            u[: len(ref)], v[: len(x)] = ref, x
            r["union" + key] = float(abs(u - v).mean())
    return list(records.values())


def score_audio(runs, d, model, pcm, comparison):
    true = bands(pcm)
    out = {}
    for route in ("fs01", "dm02"):
        data = fixed_clock(runs, d, model, true, route)
        by_key = {}
        for key, name in [("1", "A"), ("t", "P"), ("p", "AP")]:
            for m in ("spectrum", "shape", "change", "peak", "rise"):
                by_key[m + "_" + name] = comparison(data, m + "0", m + key)
        free = run_errors(runs, model, true, route)
        by_run = {}
        for key, name in [("u", "U"), ("p", "AP"), ("all", "UAP")]:
            for m in ("end", "prefix", "union"):
                by_run[m + "_" + name] = comparison(free, m + "0", m + key)
        out[route] = dict(fixed=by_key, unwarped=by_run, events=data, runs=free)
    # Re-draw the stochastic residual on both sides of each comparison.
    # Pitches, timing, amplitudes, code and reference stay fixed.
    out["seeds"] = {}
    for seed in (108, 137, 911):
        data = (
            out["fs01"]["events"]
            if seed == 108
            else fixed_clock(runs, d, model, true, "fs01", seed)
        )
        out["seeds"][seed] = {
            m: comparison(data, m + "0", m + "p")
            for m in ("spectrum", "shape", "change", "peak", "rise")
        }
    return out
