"""Paired, non-commercial R22 observation experiment. Reads local speech only.

Data: Livingstone & Russo, RAVDESS v1, https://zenodo.org/records/1188976
(CC BY-NC-SA 4.0). No download, weights, training, playback or individual outputs.
Run: python contrast_eval22.py /path/to/parent/of/Actor_01
"""
from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import math
from pathlib import Path

import numpy as np

import dsp22 as dsp
from contrast22 import first_warp_exit
from test_round22 import _synth_utterance


def template():
    # Same canonicalizer and fixtures as R22's public miniature trainer.
    data = []
    for factor, f0 in [(1., 180), (1.03, 195), (.97, 170), (1.01, 185)]:
        raw = dsp.extract_raw_frames(_synth_utterance(factor, f0)[0])
        data.append((raw["mel"], raw["log_rms"], raw["harm"], raw["harm"] >= .40))
    c = dsp.fit_canonical_vowel_template_iter2(data)
    return c["canon_mu"], c["canon_std"]


def summarize(differences):
    """Two paired replications per actor. Actor is the unit, not a frame."""
    a, b = differences[:, 0], differences[:, 1, ::-1]
    # A <-> B tests reverse only the phrase and take, never the actor.
    product = (a * b).sum(axis=(1, 2))
    n = int(np.count_nonzero(product))
    positives = int((product > 0).sum())
    tail = sum(math.comb(n, i) for i in range(min(positives, n - positives) + 1))
    target = (a * a + b * b).sum(axis=(1, 2))
    squared_error = 2 * ((a - b) ** 2).sum(axis=(1, 2))
    return {
        "positive": positives, "negative": n - positives, "ties": len(a) - n,
        "sign_p_two_sided": min(1., 2 * tail / (2 ** n)),
        "full_transfer_better": int((squared_error < target).sum()),
        "full_transfer_error_ratio": float(squared_error.sum() / target.sum()) if target.sum() else None,
    }


def repeated_contrast(d):
    """Between-take products separate stable effects from take noise.

    d[actor, phrase, take, band]. Include negative estimates: do not
    rectify noise into a spurious effect.
    """
    common, interaction = (d[:, 0] + d[:, 1]) / 2, (d[:, 1] - d[:, 0]) / 2
    def cross(a):
        return (a[:, 0] * a[:, 1]).sum(axis=-1)
    a, b = cross(common), cross(interaction)
    # The previous directional score equals 2 * (a - b) identically.
    np.testing.assert_allclose(
        2 * (a - b), (d[:, 0] * d[:, 1, ::-1]).sum(axis=(1, 2)), atol=1e-12,
    )
    return {"shared_sum": float(a.sum()), "interaction_sum": float(b.sum()),
            "positive_shared": int((a > 0).sum()), "positive_interaction": int((b > 0).sum())}


def choice_summary(references, clips, key):
    """Score first, then reveal which side was happy. No fitted threshold.

    references[i,q,r] is an actor's normal-intensity happy-minus-neutral
    direction. clips[j,q,r] is an unlabeled (right - left) difference from
    two previously unused high-intensity performances. Reverse *both* axes.
    """
    scores = np.einsum("iqrd,jqrd->ijqr", references[:, ::-1, ::-1], clips)
    guesses = np.sign(scores)
    signed = guesses * key[None, :, :, :]
    same = np.eye(len(references), dtype=bool)
    personal, other = signed[same], signed[~same]
    votes = personal.sum(axis=(1, 2))
    # Descriptive follow-up. Reassign whole actors (four pairs together)
    # by a uniform permutation. Moments are exact, no Monte Carlo draws.
    h = (signed > 0).sum(axis=(2, 3))
    centered = h - h.mean(axis=1, keepdims=True) - h.mean(axis=0) + h.mean()
    variance = float((centered ** 2).sum() / (len(h) - 1))
    return {
        "right": int((personal > 0).sum()), "wrong": int((personal < 0).sum()),
        "unresolved": int((personal == 0).sum()),
        "actors_winning_tying_losing": [int((np.sign(votes) == s).sum()) for s in (1, 0, -1)],
        "other_right": int((other > 0).sum()), "other_count": int(other.size),
        "random_matching_mean": float(h.sum() / len(h)),
        "random_matching_variance": variance,
    }


def unseen_pairs(root, mu, sd, details, prior_hashes):
    """New takes only. Neither the key nor an emotion ID is a feature."""
    rng = np.random.default_rng(2201)
    key = rng.choice([-1, 1], size=(24, 2, 2))  # +1: happy is right
    seen, manifest = set(), hashlib.sha256()
    items = []
    low = 0
    for i, q, r in itertools.product(range(24), range(2), range(2)):
        order = (2, 3) if key[i, q, r] == 1 else (3, 2)
        for emotion in order:
            path = root / f"Actor_{i+1:02d}" / f"03-01-{emotion:02d}-02-{q+1:02d}-{r+1:02d}-{i+1:02d}.wav"
            digest = hashlib.sha256(path.read_bytes()).digest()
            if digest in prior_hashes:
                raise ValueError("test recording also present in references")
            seen.add(digest)
            manifest.update(path.name.encode("ascii") + digest)
            fe = dsp.extract_r22_frontend(dsp.read_wav_16k(path), mu, sd,
                                          keep_contrast=True, allow_low_putt=True)
            low += int(not fe["has_speech"])
            p, c = fe["p_sp"], fe["contrast"]
            _, w = dsp.active_weights(p, len(p))
            moving = c.recover(fe["feats_44"], p) - c.invisible(p)
            items.append({"static_shape": c.mean - c.mean.mean(),
                          "static_level": np.array([c.mean.mean()]),
                          "visible_change_rms": np.sqrt(w @ (moving ** 2))})
    metrics = {}
    def no_tilt(a):
        return a - (a @ dsp._TILT_BASIS)[..., None] * dsp._TILT_BASIS / dsp._TILT_NORM2
    for name in items[0]:
        ref = np.array([r[name] for r in details.values()]).reshape(24, 2, 2, 2, -1)
        pair = np.array([r[name] for r in items]).reshape(24, 2, 2, 2, -1)
        d, query = ref[:, 1] - ref[:, 0], pair[:, :, :, 1] - pair[:, :, :, 0]
        metrics[name] = choice_summary(d, query, key)
        if name == "static_shape":
            metrics["shape_without_tilt"] = choice_summary(no_tilt(d), no_tilt(query), key)
    return {"recordings": len(items), "unique_wav_sha256": len(seen), "low_speech": low,
            "manifest_sha256": manifest.hexdigest(), "metrics": metrics}


def analyze(root: Path, unseen: bool = False):
    mu, sd = template()
    details = {}
    clips, extras, total, rejects = 0, 0, 0, 0
    max_error = max_offset = 0.
    hashes = {}
    repeated_actors = set()
    manifest = hashlib.sha256()
    profile_exits = []
    switched = 0
    for actor in range(1, 25):
        examples = {}
        for e, phrase, take in itertools.product((1, 3), (1, 2), (1, 2)):
            path = root / f"Actor_{actor:02d}" / f"03-01-{e:02d}-01-{phrase:02d}-{take:02d}-{actor:02d}.wav"
            key = (actor, e, phrase, take)
            digest = hashlib.sha256(path.read_bytes()).digest()
            manifest.update(path.name.encode("ascii") + digest)
            if digest in hashes:
                repeated_actors.update((actor, hashes[digest]))
            hashes[digest] = actor
            wave = dsp.read_wav_16k(path)
            fe = dsp.extract_r22_frontend(wave, mu, sd, keep_contrast=True, allow_low_putt=True)
            rejects += int(not fe["has_speech"])
            raw = dsp.extract_raw_frames(wave)
            field = dsp.analyze_continuous_speech_field(*(
                raw[k] for k in ("mel", "mel_comb", "log_rms", "harm", "zcr", "burst")
            ))
            x = field["mel_clean"]
            p, f, c = fe["p_sp"], fe["feats_44"], fe["contrast"]
            _, w = dsp.active_weights(p, len(x))
            recovered = c.recover(f, p)
            max_error = max(max_error, float(np.max(np.abs(x - recovered))))
            bare = dsp.assemble_frame_channels_44(
                dsp.warp_mel_spectrum(x, c.lam),
                *(raw[k] for k in ("log_rms", "harm", "zcr", "flux", "burst")), p_sp=p,
            )
            max_offset = max(max_offset, float(np.max(np.abs(bare - f))))
            total += len(x)
            clips += int(np.count_nonzero(abs(f[:, :32]) >= 5))
            extras += sum(map(len, c.ambiguity))
            hidden = c.invisible(p)
            fine = hidden - c.mean
            fine -= fine.mean(axis=1, keepdims=True)
            details[key] = {
                "static_shape": c.mean - c.mean.mean(),
                "static_level": np.array([c.mean.mean()]),
                "hidden_detail_rms": np.sqrt(w @ (fine ** 2)),
                "visible_change_rms": np.sqrt(w @ ((recovered - hidden) ** 2)),
                "motion_rms": np.sqrt(w @ (f[:, 16:32] ** 2)),
            }
            if e == 1:
                examples[phrase, take] = (field, c.lam)

        # Transfer the other sentence's other take. No target happy example
        # enters the computed shift or the first-warp-exit calculation.
        for (phrase, take), (field, lam) in examples.items():
            q, r = 3 - phrase, 3 - take
            shift = (details[actor, 3, q, r]["static_shape"]
                     - details[actor, 1, q, r]["static_shape"])
            x, v = field["mel_clean"], field["v_core"]
            edge = first_warp_exit(x, v, mu, sd, shift)
            def select(t):
                return dsp.apply_continuous_vessel_inv(x + t * shift, v, field["p_sp"], mu, sd)[1]["lambda"]
            if edge is not None:
                profile_exits.append(edge)
                if select(edge - 1e-6) != lam or select(edge + 1e-6) == lam:
                    raise AssertionError("warp crossing did not bracket a transition")
            if select(1.0) != lam:
                switched += 1
                if edge is None:
                    raise AssertionError("missed a warp transition")
    results = {}
    for name in next(iter(details.values())):
        z = np.array([r[name] for r in details.values()]).reshape(24, 2, 2, 2, -1)
        results[name] = {
            "expression": summarize(z[:, 1] - z[:, 0]),
            "text": summarize(z[:, :, 1] - z[:, :, 0]),
            "take": summarize(z[:, :, :, 1] - z[:, :, :, 0]),
        }
    shape = np.array([r["static_shape"] for r in details.values()]).reshape(24, 2, 2, 2, -1)
    unique = shape[[a not in repeated_actors for a in range(1, 25)]]
    return {
        "sensitivity_excluding_repeated_actors": summarize(unique[:, 1] - unique[:, 0]),
        "manifest_sha256": manifest.hexdigest(), "recordings": len(details),
        "unique_wav_sha256": len(hashes), "frames": total, "low_speech": rejects,
        "max_logmel_error": max_error, "max_offset_effect_44": max_offset,
        "clipped_spectral_entries": clips, "extra_witness_scalars": extras,
        "warp": {"trials": 96, "any_exit": len(profile_exits), "different_at_end": switched,
                 "median_first_exit_among_switches": float(np.median(profile_exits)) if profile_exits else None},
        "paired": results,
        "repeated_shape": repeated_contrast(unique[:, 1] - unique[:, 0]),
        **({"unseen": unseen_pairs(root, mu, sd, details, hashes)} if unseen else {}),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--unseen", action="store_true", help="add separate strong calm/happy pairs")
    args = parser.parse_args()
    print(json.dumps(analyze(args.directory, args.unseen), indent=2, allow_nan=False))
