"""Learn a Nukumi-specific soft constraint on Genesis FS01 magnitudes."""
import argparse
import json
from pathlib import Path
import struct

import numpy as np

from research_data import read_wav, write_wav
from studies import envelope

EDGES = [400, 750, 1200, 1800, 2700, 4000, 6500]
BANDS = len(EDGES) + 1
AIR_HZ = 400 * 30**((np.arange(36)+0.5)/36) - 200
COLUMNS = np.r_[2:96:4, 96:132]


def analyze(data):
    magic, sr, samples, count = struct.unpack_from("<4sIII", data)
    if (magic != b"FS01" or sr != 48000 or len(data) != 16+132*count
            or not (count-1)*480 < samples <= count*480 or samples == 0):
        raise ValueError("Expected 48 kHz Genesis FS01 with 132-byte frames")
    frames = np.frombuffer(data, "u1", offset=16).reshape(count, 132)
    hz = (frames[:, :96:4].astype(float)+256*frames[:, 1:96:4].astype(float))/4
    groups = np.column_stack((np.searchsorted(EDGES, hz),
                              np.tile(BANDS+np.searchsorted(EDGES, AIR_HZ), (count, 1))))
    mag = frames[:, COLUMNS].astype(float)
    power = np.where(mag > 0, 10**((mag-210)/20), 0)
    energy = np.zeros((count, 2*BANDS))
    np.add.at(energy, (np.arange(count)[:, None], groups), power)
    total = energy.sum(axis=1)
    level = 10*np.log10(np.maximum(total, 1e-12))
    shape = 10*np.log10(np.maximum(energy/np.maximum(total[:, None], 1e-12), 1e-6))
    # Quiet frames and noise-dominated fricatives are outside this model.
    active = (level > -60) & (energy[:, :BANDS].sum(axis=1) > total*0.5)
    return frames, groups, shape, level, active


def spans(active):
    edges = np.flatnonzero(np.diff(np.r_[False, active, False]))
    for start, end in edges.reshape(-1, 2):
        if end-start >= 8:
            yield slice(start, end)


def fit(clips, rank):
    shapes, contours = [], []
    for data in clips:
        _, _, shape, level, active = analyze(data)
        shapes.append(shape[active])
        for span in spans(active):
            values = level[span]
            contours.append(np.interp(np.linspace(0, 1, 16), np.linspace(0, 1, len(values)),
                                      values-values.mean()))
    if not shapes or sum(map(len, shapes)) < 32:
        raise ValueError("Need >=32 active training frames")
    x = np.concatenate(shapes)
    center = x.mean(axis=0)
    _, _, vt = np.linalg.svd(x-center, full_matrices=False)
    axes = vt[:rank]
    z = (x-center) @ axes.T
    bounds = np.percentile(z, [2, 98], axis=0)
    residual = x-center-z @ axes
    tolerance = np.maximum(1, np.percentile(abs(residual), 95, axis=0))
    contour = np.median(contours, axis=0) if contours else np.zeros(16)
    return dict(format="nukumi-sieve-1", frames=len(x), runs=len(contours), center=center.tolist(),
                axes=axes.tolist(), bounds=bounds.tolist(), tolerance=tolerance.tolist(),
                contour=contour.tolist())


def edit(data, frames, db):
    result = frames.copy()
    mag = frames[:, COLUMNS].astype(float)
    result[:, COLUMNS] = np.where(mag > 0, np.clip(np.rint(mag+2*db), 1, 255), 0)
    return data[:16]+result.tobytes()


def restore(data, model, strength=0.75):
    if model["format"] != "nukumi-sieve-1" or not 0 <= strength <= 1:
        raise ValueError("Check model and strength")
    frames, groups, shape, level, active = analyze(data)
    axes = np.asarray(model["axes"])
    tolerance = np.asarray(model["tolerance"])
    z = (shape-model["center"]) @ axes.T
    residual = shape-model["center"]-z @ axes
    # Retain deviations within the training envelope, including fine articulation.
    delta = (np.clip(z, *model["bounds"])-z) @ axes
    delta += np.clip(residual, -tolerance, tolerance)-residual
    contour = np.asarray(model["contour"])
    for span in spans(active):
        values = level[span]
        if np.ptp(values) < 1.5:
            arc = np.interp(np.linspace(0, 1, len(values)), np.linspace(0, 1, len(contour)), contour)
            delta[span] += np.clip(arc-arc.mean(), -4, 4)[:, None]
        else:
            # Suppress isolated gain spikes only within a continuous active run.
            middle = np.median(np.lib.stride_tricks.sliding_window_view(values, 3), axis=1)
            jump = middle-values[1:-1]
            delta[span][1:-1] += np.where(abs(jump) > 9, jump, 0)[:, None]
    delta[~active] = 0
    shift = np.take_along_axis(delta, groups, axis=1)
    if not np.isfinite(shift).all():
        raise ValueError("Non-finite correction")
    return edit(data, frames, strength*np.clip(shift, -8, 8))


def stress(data, case, seed):
    frames, groups, _, level, active = analyze(data)
    if case == "clean":
        return data
    if case == "tilt":
        db = ((groups % BANDS)-3.5)*2
    elif case == "flat":
        db = np.zeros((len(level), 1))
        for span in spans(active):
            db[span, 0] = level[span].mean()-level[span]
    elif case == "chaos":
        noise = np.random.default_rng(seed).uniform(-10, 10, (len(level), 2*BANDS))
        db = np.take_along_axis(noise, groups, axis=1)
    else:
        raise ValueError("Unknown stress")
    return edit(data, frames, np.where(active[:, None], db, 0))


def distance(reference, sample):
    # Compare realized audio in aligned 10 ms frames, independently of the PCA fit.
    if len(reference) != len(sample):
        raise ValueError("Duration changed")
    def spectrum(x):
        frames = np.pad(x, (0, -len(x) % 480)).reshape(-1, 480)
        power = abs(np.fft.rfft(frames*np.hanning(480)))**2
        return 10*np.log10(np.maximum(power[:, :120].reshape(len(frames), 12, 10).sum(axis=2), 1e-6))
    return float(abs(spectrum(reference)-spectrum(sample)).mean())


def study(ctx, spec, out):
    import say
    rank = spec.get("rank", 5)
    strength = spec.get("strength", 0.75)
    if type(rank) is not int or not 1 <= rank <= 12:
        raise ValueError("rank must be 1..12")
    test = [r for r in ctx.rows if r["split"] == "test"]
    if not test:
        raise ValueError("Need held-out clips")
    model = fit(((r["clip"]/"voice.koe").read_bytes() for r in ctx.rows if r["split"] == "train"), rank)
    (out/"model.json").write_text(json.dumps(model, allow_nan=False))
    features = []
    cases = ["clean", "tilt", "flat", "chaos"]
    source = spec.get("source")
    if source is not None:
        if source not in ctx.complete or "test_after_db" not in ctx.complete[source]["summary"]:
            raise ValueError("source must be a completed resonance study")
        edges = np.asarray(ctx.complete[source]["summary"]["bands"])
        cases.append("candidate")
    for row in test:
        i = row["id"]
        original = (row["clip"]/"voice.koe").read_bytes()
        target = say.mx.play(original)
        write_wav(out/f"{i}-target.wav", target, 48000)
        scores = dict(id=i)
        for case in cases:
            if case == "candidate":
                damaged = (out.parent/source/f"{i}.koe").read_bytes()
                if damaged[:16] != original[:16]:
                    raise ValueError("Mismatched candidate")
            else:
                damaged = stress(original, case, i)
            repaired = restore(damaged, model, strength)
            before = say.mx.play(damaged) if case != "clean" else target
            after = say.mx.play(repaired)
            if case == "candidate":
                teacher = envelope(*read_wav(row["clip"]/"teacher.wav"), edges)
                for key, pcm in (("before", before), ("after", after)):
                    scores["teacher_"+key] = float(abs(envelope(pcm, 48000, edges)-teacher).mean())
            scores[case+"_before"] = distance(target, before)
            scores[case+"_after"] = distance(target, after)
            scores[case+"_gain"] = scores[case+"_before"]-scores[case+"_after"]
            prefix = out/f"{i}-{case}"
            prefix.with_suffix(".koe").write_bytes(repaired)
            write_wav(out/f"{prefix.name}-before.wav", before, 48000)
            write_wav(prefix.with_suffix(".wav"), after, 48000)
        features.append(scores)
    summary = dict(rank=rank, strength=strength, training_frames=model["frames"],
                   training_runs=model["runs"], test_clips=len(test))
    for case in cases:
        summary[case] = {k: float(np.mean([f[case+"_"+k] for f in features]))
                         for k in ("before", "after", "gain")}
    if source is not None:
        summary["source"] = source
        summary["teacher_envelope_db"] = {
            k: float(np.mean([f["teacher_"+k] for f in features])) for k in ("before", "after")
        }
    return dict(summary=summary, features=features)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--strength", type=float, default=0.75)
    args = parser.parse_args()
    blob = restore(args.input.read_bytes(), json.loads(args.model.read_text()), args.strength)
    with args.output.open("xb") as output:
        output.write(blob)
