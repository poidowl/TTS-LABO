"""J59: paired J52 replay with the expanded J58 onset window. Aggregate only."""
import hashlib
import json
import sys
import numpy as np

PANEL = 'c404381075587796c64ff992f51bfe5d21367eb939d1ddedab7fb9cdb69387b8'


def summarize(scores):
    s = np.asarray(scores, dtype=float)
    if s.shape != (20, 3, 3) or not np.isfinite(s).all():
        raise ValueError("incomplete panel")
    diff = s[:, 1:] - s[:, :1]
    return dict(baseline=s[:, 0].mean(0).tolist(),
                absolute=s[:, 1:].mean(0).tolist(),
                delta=diff.mean(0).tolist(),
                tail=np.sort(diff, axis=0)[-2:].mean(0).tolist(),
                wins=(diff < -1e-7).sum(0).tolist(),
                losses=(diff > 1e-7).sum(0).tolist())


def main(side, panel):
    import onset_retest as prev
    d = prev.d
    assert side in (0, 1) and panel == 59
    assert hashlib.sha256('\n'.join(d.TEXTS).encode()).hexdigest() == PANEL
    assert not set(d.TEXTS).intersection((d.mx.pilot/'cases.txt').read_text().splitlines())
    engine = d.mx.ak.Engine()
    _, bank, _ = d.load(side)
    refs = hashlib.sha256()
    scores, changes = [], []
    for text in d.TEXTS:
        q = engine.create_audio_query(text, 69)
        line = d.mx.ak.rows(q.accent_phrases)
        starts = dict(d.boundaries(line))
        base = d.replay(bank, line, False)
        old = d.replay(bank, line, True)
        off = d.replay(bank, line, False, min_phase_q=65536)
        wide = prev.keep_onsets(base, off, [i for s in starts for i in (s-1, s, s+1)])
        assert prev.keep_onsets(base, wide, starts) == wide
        changes.append([old != base, wide != base])
        wave = d.mx.ak.audio(engine.synthesis(q, 69))
        refs.update(len(wave).to_bytes(8,'little'))
        refs.update(np.asarray(wave, dtype='<f8').tobytes())
        ref = d.features(wave, 24000)
        scores.append([d.measure(d.mx.play(p), ref, starts) for p in (base, old, wide)])
    print(json.dumps(dict(side=side, panel=panel, n=len(scores), params=[.065,5,10],
        fixed_panel=PANEL, reference_digest=refs.hexdigest(),
        metrics=['shape','motion','attack'], arms=['old_015','onset_plus_one_each_side'],
        changed=np.sum(changes, axis=0).tolist(), **summarize(scores)), allow_nan=False))


if __name__ == '__main__':
    main(*map(int,sys.argv[1:]))
