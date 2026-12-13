"""Measure KOE1 byte use and rendered response separately. No audio leaves this process."""
import argparse
import importlib.util
import json
from pathlib import Path
import tempfile

import numpy as np

from guard import read, HEADER


def lab_decoder():
    """Load only the neighbouring repository renderer, without changing sys.path."""
    path = Path(__file__).resolve().parents[1] / 'astra.py'
    spec = importlib.util.spec_from_file_location('_lane_lab', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.decode


def probe(path, render):
    """A deterministic render(path) returns (24000, untrimmed mono samples)."""
    def run():
        rate, samples = render(score)
        pcm = np.asarray(samples)
        if (rate != 24000 or pcm.shape != (n,) or pcm.dtype.kind not in 'iuf'
                or not np.isfinite(pcm).all()):
            raise ValueError("expected finite, aligned 24 kHz mono PCM")
        return pcm.copy()

    def compare(a, b):
        if a.dtype != b.dtype:
            raise ValueError("renderer changed sample format")
        return int(np.count_nonzero(a != b))

    with tempfile.TemporaryDirectory() as folder:
        score = Path(folder) / 'input.koe'
        original = Path(path).read_bytes()
        score.write_bytes(original)
        n, rows = read(score)
        reference = run()
        if compare(reference, run()):
            raise ValueError("unstable baseline, fix seeds and renderer state")
        report = dict(rows=len(rows), samples=n, fields={})
        for lane, default in ((2, 128), (3, 18)):
            # Include the entire original row sequence and only replace one
            # column. The same filename goes to every renderer invocation.
            def at(value):
                data = bytearray(original)
                data[HEADER.size + lane::52] = bytes([value]) * len(rows)
                score.write_bytes(data)
                result = run()
                if compare(result, run()):
                    raise ValueError("unstable intervention")
                return result

            low, high, fixed = at(0), at(255), at(default)
            values = np.unique(rows[:, lane])
            reset_mask = rows[:, lane] != default
            used = int(reset_mask.sum())
            # These are score-side masks only. Neighbouring rows can overlap.
            support = np.any(rows[:, 40:] if lane == 2 else rows[:, :2], axis=1)
            restored = compare(reference, fixed)
            extreme = compare(low, high)
            if not used and restored:
                raise ValueError("same input gave different output")
            report['fields'][str(lane)] = dict(
                distinct=int(values.size),
                constant=int(values[0]) if values.size == 1 else None,
                reset_to=default,
                rows_changed_by_reset=used,
                rows_with_component_code=int(support.sum()),
                reset_rows_with_component_code=int((support & reset_mask).sum()),
                samples_changed_by_reset=restored,
                samples_changed_0_vs_255=extreme,
                samples_changed_original_vs_0=compare(reference, low),
                samples_changed_original_vs_255=compare(reference, high),
            )
        score.write_bytes(original)
        if compare(reference, run()):
            raise ValueError("baseline drifted during the probe")
        return report


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('score', type=Path)
    args = p.parse_args()
    try:
        print(json.dumps(probe(args.score, lab_decoder()), indent=2))
    except (OSError, ValueError) as err:
        p.error(str(err))
