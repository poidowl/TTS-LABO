"""Replay J57 with raw PCM and a shared level reference. Aggregate output only."""
import sys
import json


def inspect(base, trial, ref, starts, energy):
    import numpy as np
    if len(base) != len(trial):
        raise ValueError("duration changed")
    a, b = [energy(x, 48000) for x in (base, trial)]
    n = min(len(a), len(ref))
    if abs(len(a)-len(ref)) > 2:
        raise ValueError("reference length mismatch")
    edges = [i for s in starts for i in range(s-1, s+3) if 0 <= i < n-1]
    if not edges:
        raise ValueError("no attack to measure")
    frames = sorted(set(edges).union(i+1 for i in edges))
    changed = (base != trial)[:n*480].reshape(n, 480).any(axis=1)
    def scale(x):
        return np.sqrt(len(x))/max(np.linalg.norm(x), 1e-12)
    def errors(x, gain):
        diff = x[:n]*gain - ref[:n]
        motion = np.linalg.norm(np.diff(diff, axis=0), axis=1)
        return np.array([np.linalg.norm(diff, axis=1).mean(),
                         motion.mean(), motion[edges].mean()])
    fixed = scale(a)
    delta = errors(b, fixed) - errors(a, fixed)
    level = errors(b, scale(b)) - errors(b, fixed)
    return len(frames), int(changed[frames].sum()), delta, level


def main(side, panel):
    import onset_retest as prev
    from unit_repeat import band_energy
    import numpy as np
    d = prev.d
    assert panel == 58 and side in (0, 1)
    engine = d.mx.ak.Engine()
    _, bank, _ = d.load(side)
    data, changed, legacy = [], [], []
    for text in prev.LINES:
        q = engine.create_audio_query(text, 69)
        line = d.mx.ak.rows(q.accent_phrases)
        starts = dict(d.boundaries(line))
        base = d.replay(bank, line, False)
        off = d.replay(bank, line, False, min_phase_q=65536)
        paths = [prev.keep_onsets(base, off, starts),
                 prev.keep_onsets(base, off, [i for s in starts for i in (s-1,s,s+1)])]
        for path in paths:
            assert prev.keep_onsets(base, path, starts) == path
        changed.append([path != base for path in paths])
        ref = d.features(np.asarray(d.mx.ak.audio(engine.synthesis(q, 69)), float), 24000)
        audio = [d.mx.play(p, normalize=False) for p in [base]+paths]
        data.append([inspect(audio[0], x, ref, starts, band_energy) for x in audio[1:]])
        scores = np.array([d.measure(x, ref, starts) for x in audio])
        legacy.append(scores[1:] - scores[0])
    counts = np.array([[r[:2] for r in pair] for pair in data])
    fixed, level = [np.array([[r[k] for r in pair] for pair in data]) for k in (2,3)]
    assert fixed.shape == (20,2,3) and np.isfinite(fixed).all()
    np.testing.assert_allclose(fixed+level, legacy, atol=1e-10)
    print(json.dumps(dict(side=side, panel=panel, n=len(data), params=[.065,5,10],
        phase=['onset_only','onset_plus_one_each_side'], metrics=['shape','motion','attack'],
        changed=np.sum(changed, axis=0).tolist(), attack_frames=counts[:,:,0].sum(0).tolist(),
        raw_changed_frames=counts[:,:,1].sum(0).tolist(),
        raw_changed_lines=(counts[:,:,1]>0).sum(0).tolist(),
        delta=fixed.mean(0).tolist(), level_delta=level.mean(0).tolist(),
        independent_delta=np.mean(legacy,0).tolist(), tail=np.sort(fixed,axis=0)[-2:].mean(0).tolist(),
        wins=(fixed < -1e-7).sum(0).tolist(), losses=(fixed > 1e-7).sum(0).tolist()),
        allow_nan=False))


if __name__ == '__main__':
    main(*map(int, sys.argv[1:]))
