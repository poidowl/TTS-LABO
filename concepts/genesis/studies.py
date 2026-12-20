"""Built-in independent labs. Each returns a JSON summary and per-utterance features."""
from collections import Counter

import numpy as np
from shutil import copyfile

from research_data import read_wav, write_wav


def align(ref, got):
    # Minimum edit alignment; a deletion late in a line must not shift all later labels.
    dist = [list(range(len(got)+1))]
    for i, a in enumerate(ref, 1):
        row = [i]
        for j, b in enumerate(got, 1):
            row.append(min(dist[-1][j]+1, row[-1]+1, dist[-1][j-1]+(a != b)))
        dist.append(row)
    i, j = len(ref), len(got)
    edits = []
    while i or j:
        if i and j and dist[i][j] == dist[i-1][j-1] + (ref[i-1] != got[j-1]):
            i, j = i-1, j-1
            if ref[i] != got[j]:
                edits.append((i, "sub", got[j]))
        elif i and dist[i][j] == dist[i-1][j]+1:
            i -= 1
            edits.append((i, "del", ""))
        else:
            j -= 1
            edits.append((i, "ins", got[j]))
    return edits[::-1]


def asr(ctx, spec, out):
    totals, errors, kinds = Counter(), Counter(), Counter()
    features, skipped = [], []
    width = spec.get("context", 1)
    if width not in (0, 1, 2):
        raise ValueError("context must be 0..2")
    for row in ctx.rows:
        ref = row["reading"]
        try:
            raw, got = ctx.decode(row)
        except (ValueError, OSError) as exc:
            skipped.append([row["id"], str(exc)])
            continue
        edits = align(ref, got)
        counts = Counter(kind for _, kind, _ in edits)
        kinds.update(counts)
        padded = "^"*width + ref + "$"*width
        contexts = [padded[i:i+2*width+1] for i in range(len(ref))]
        totals.update(contexts)
        errors.update(contexts[i] for i, kind, _ in edits if kind != "ins")
        features.append(dict(id=row["id"], raw=raw, decoded=got, reading=ref, edits=edits,
                             cer=len(edits)/len(ref), deleted=counts["del"], length=len(ref)))
    if not features:
        raise ValueError("No decoded clips: " + str(skipped[:1]))
    hotspots = [dict(context=k, errors=v, total=totals[k], rate=v/totals[k])
                for k, v in errors.items() if totals[k] >= spec.get("min_count", 2)]
    hotspots.sort(key=lambda r: (-r["rate"], -r["total"]))
    return dict(summary=dict(cer=sum(kinds.values())/sum(totals.values()), counts=dict(kinds),
                             hotspots=hotspots[:10], skipped=len(skipped)),
                features=features, hotspots=hotspots, skipped=skipped)


def envelope(samples, sr, edges):
    # Level-normalized long-term spectral envelope in broad bands, active frames only.
    n = round(sr*0.04)
    frames = np.lib.stride_tricks.sliding_window_view(samples, n)[::n//2]
    energy = np.mean(frames**2, axis=1)
    frames = frames[energy > energy.max()*0.001]
    power = abs(np.fft.rfft(frames*np.hanning(n)))**2
    hz = np.fft.rfftfreq(n, 1/sr)
    bands = np.stack([power[:, (hz >= a) & (hz < b)].sum(axis=1)
                      for a, b in zip(edges, edges[1:])], axis=1)
    level = 10*np.log10(np.maximum(bands / np.maximum(bands.sum(axis=1, keepdims=True), 1e-15), 1e-7))
    profile = np.median(level, axis=0)
    return profile - profile.mean()


def resonance(ctx, spec, out):
    import say
    mx = say.mx
    edges = np.array(spec.get("bands", [250, 500, 900, 1400, 2100, 3100, 4500, 6200, 7800]), float)
    if (edges.ndim != 1 or not 4 <= len(edges) <= 24 or not np.isfinite(edges).all()
            or edges[0] < 100 or edges[-1] > 8000 or min(np.diff(edges)) < 100):
        raise ValueError("Invalid band edges")
    train = [i for i, r in enumerate(ctx.rows) if r["split"] == "train"]
    test = [i for i, r in enumerate(ctx.rows) if r["split"] == "test"]
    if not train or not test:
        raise ValueError("Resonance needs both train and test")
    sources, targets = [], []
    for row in ctx.rows:
        data = (row["clip"]/"voice.koe").read_bytes()
        if data[:4] != b"FS01":
            raise ValueError("Genesis FS01 required")
        sources.append(data)
        targets.append(envelope(*read_wav(row["clip"]/"teacher.wav"), edges))
    centers = (edges[1:] + edges[:-1])/2

    def trial(gain, indices, save=False):
        differences = []
        for i in indices:
            data = sources[i]
            frames = mx.unpack(data).copy()
            freq = (frames[:, :96:4].astype(float)+256*frames[:, 1:96:4].astype(float))/4
            mag = frames[:, 2:96:4]
            shift = np.interp(freq, centers, gain, left=0, right=0)
            mag[:] = np.where(mag, np.clip(np.rint(mag+2*shift), 1, 255), 0)
            code = data[:16]+frames.tobytes()
            pcm = mx.play(code)
            differences.append(targets[i]-envelope(pcm, 48000, edges))
            if save:
                clip = ctx.rows[i]["clip"]
                copyfile(clip/"voice.wav", out/f"base-{i}.wav")
                copyfile(clip/"teacher.wav", out/f"target-{i}.wav")
                (out/f"{i}.koe").write_bytes(code)
                write_wav(out/f"{i}.wav", pcm, 48000)
        return np.array(differences)

    gain = np.zeros(len(centers))
    diff = trial(gain, train)
    curve = [float(abs(diff).mean())]
    step = 0.65
    for _ in range(min(20, int(spec.get("steps", 5)))):
        if abs(diff).mean() <= spec.get("target_db", 0.5):
            break
        proposal = np.clip(gain+step*np.median(diff, axis=0), -5, 5)
        candidate = trial(proposal, train)
        value = float(abs(candidate).mean())
        curve.append(value)
        if value < float(abs(diff).mean())-0.001:
            gain, diff = proposal, candidate
        else:
            step *= 0.5
        if step < 0.05:
            break
    before = trial(np.zeros_like(gain), test)
    after = trial(gain, test, save=True)
    features = [dict(id=i, distance=float(abs(a).mean()), baseline=float(abs(b).mean()),
                     high=float(abs(a[-2:]).mean()), low=float(abs(a[:2]).mean()))
                for i, a, b in zip(test, after, before)]
    return dict(summary=dict(train_trials_db=curve, test_before_db=float(abs(before).mean()),
                             test_after_db=float(abs(after).mean()), gain_db=gain.tolist(),
                             bands=edges.tolist()), features=features)


def probe(ctx, spec, out):
    """Design a frame statistic on original speech; return a number per sentence."""
    from lab_rules import formula
    measure = formula(spec["expr"], "rms rise zcr low mid high", -1e6, 1e6)
    window = spec.get("ms", 30)
    percentile = spec.get("percentile", 90)
    if not 10 <= window <= 80 or not 0 <= percentile <= 100:
        raise ValueError("Check window or percentile")
    features = []
    for row in ctx.rows:
        x, sr = read_wav(row["clip"]/"voice.wav")
        size = round(window*sr/1000)
        frames = np.lib.stride_tricks.sliding_window_view(x, size)[::size//2]
        rms = np.sqrt(np.mean(frames**2, axis=1))
        rise = np.diff(rms, prepend=rms[0])
        zcr = np.mean(np.diff(np.signbit(frames), axis=1), axis=1)
        freqs = np.fft.rfftfreq(size, 1/sr)
        power = abs(np.fft.rfft(frames*np.hanning(size)))**2
        power /= np.maximum(power.sum(axis=1, keepdims=True), 1e-12)
        bands = [power[:, (freqs >= a) & (freqs < b)].sum(axis=1)
                 for a, b in [(80, 600), (600, 3000), (3000, 8000)]]
        with np.errstate(divide="raise", invalid="raise", over="raise"):
            values = measure(rms=rms, rise=rise, zcr=zcr, low=bands[0], mid=bands[1], high=bands[2])
        active = np.broadcast_to(values, rms.shape)[rms >= rms.max()*0.03]
        features.append(dict(id=row["id"], probe=float(np.percentile(active, percentile))))
    return dict(summary=dict(n=len(features), mean=float(np.mean([r["probe"] for r in features]))),
                features=features)
