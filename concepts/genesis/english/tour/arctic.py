"""Local CMU ARCTIC experiment. Keep the corpus and derived files outside Git."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent))


def matching(phones, symbols):
    """Unit edit distance. Only diagonal matches supply a stress or a target."""
    rows = [list(range(len(symbols) + 1))]
    for i, phone in enumerate(phones, 1):
        rows.append([i])
        for j, sym in enumerate(symbols, 1):
            rows[i].append(min(rows[i-1][j-1] + (phone != sym),
                               rows[i-1][j] + 1, rows[i][j-1] + 1))
    i, j = len(phones), len(symbols)
    while i and j:
        same = phones[i-1] == symbols[j-1]
        if rows[i][j] == rows[i-1][j-1] + (not same):
            i, j = i-1, j-1
            if same:
                yield i, j
        elif rows[i][j] == rows[i-1][j] + 1:
            i -= 1
        else:
            j -= 1


def labels(path):
    result = []
    start = 0
    for row in path.read_text().split('#\n', 1)[1].splitlines():
        end, _, sym = row.split()
        end = round(float(end) * 24000)
        if end < start:
            raise ValueError(path)
        if sym != "pau" and end > start:
            result.append(("AH" if sym == "ax" else sym.upper(), start, end))
        start = end
    return result


def spans(corpus, name, phones):
    lab = labels(corpus / 'lab' / (name + '.lab'))
    base = [p.rstrip('012') for p in phones]
    pairs = sorted(matching(base, [p for p, _, _ in lab]))
    return [(i, *lab[j][1:]) for i, j in pairs], len(lab)


def prepare(corpus, name, phones, path):
    from scipy.io import wavfile
    from scipy.signal import resample_poly
    import numpy as np
    rate, x = wavfile.read(corpus / 'wav' / (name + '.wav'))
    if rate != 16000 or x.ndim != 1 or x.dtype != np.int16:
        raise ValueError(name)
    y = resample_poly(x.astype(float), 3, 2).round().clip(-32768, 32767).astype('<i2')
    rows, cursor = [], 0
    for i, start, end in spans(corpus, name, phones)[0]:
        if end > len(y):
            raise ValueError(f"Speech label past audio end: {name}")
        if start > cursor:
            rows.append(['SIL', start-cursor])
        rows.append([phones[i], end-start])
        cursor = end
    if cursor < len(y):
        rows.append(['SIL', len(y)-cursor])
    wavfile.write(path / (name + '.wav'), 24000, y)
    (path / (name + '.json')).write_text(json.dumps({'sample_rows': rows}))


def texts(folder):
    return dict(re.findall(r'\( (arctic_[ab]\d+) "(.*)" \)',
                           (folder / "etc/txt.done.data").read_text(encoding="latin1")))


def report(scores, corpus):
    result = {"reference": 0, "matched": 0, "planned": 0, "guesses": 0}
    systems = ['plain', 'uniform', 'rhythm', 'relative']
    absolute = {k: [] for k in systems}
    relative = {k: [] for k in systems}
    wins = {k: 0 for k in systems[:2]}
    for name, rec in scores.items():
        aligned, count = spans(corpus, name, rec["phones"])
        result["reference"] += count
        result["matched"] += len(aligned)
        result["planned"] += len(rec["phones"])
        result["guesses"] += rec["guesses"]
        target = [(end-start)/24 for _, start, end in aligned]
        errors = {}
        for key in systems:
            prediction = [rec[key][i] for i, _, _ in aligned]
            # Scoring only. Equal total duration per sentence tests relative timing.
            scale = sum(target) / sum(prediction)
            errors[key] = sum(abs(v-t) for v, t in zip(prediction, target))
            absolute[key].extend(abs(v-t) for v, t in zip(prediction, target))
            relative[key].extend(abs(scale*v-t) for v, t in zip(prediction, target))
        for k in wins:
            wins[k] += int(errors["rhythm"] < errors[k])
    for tag, values in [("mae_ms", absolute), ("tempo_matched_mae_ms", relative)]:
        result[tag] = {k: round(sum(v)/len(v), 3) for k, v in values.items()}
    result['rhythm_wins_over'] = wins
    print(corpus.name, json.dumps(result))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('phase', choices=['train', 'dev', 'test'])
    p.add_argument('directory', type=Path, help='contains slt, bdl and cmudict.dict')
    args = p.parse_args()
    root = args.directory.resolve()
    if any((d / '.git').is_file() or (d / '.git/HEAD').exists() or
           ((d / 'HEAD').is_file() and (d / 'objects').is_dir())
           for d in [root, *root.parents]):
        p.error('Use a directory outside Git')
    path = root / args.phase
    path.mkdir(mode=0o700)
    ids = {'train': ('a', 1, 96), 'dev': ('a', 97, 112), 'test': ('b', 1, 40)}
    data = texts(root / 'slt')
    batches = {k: {f'arctic_{letter}{i:04}': data[f'arctic_{letter}{i:04}']
                   for i in range(lo, hi+1)} for k, (letter, lo, hi) in ids.items()}
    norm = [re.sub('[^a-z]', '', v.lower()) for s in batches.values() for v in s.values()]
    if len(set(norm)) != len(norm):
        raise ValueError("Repeated prompt")
    test = batches[args.phase]
    if args.phase == 'test':
        other = texts(root / 'bdl')
        if not all(other[k] == v for k, v in test.items()):
            raise ValueError("Different BDL prompt")
    scores = json.loads(subprocess.check_output(
        ['node', str(ROOT / 'score.mjs'), str(path)], input=json.dumps(test).encode()))
    if args.phase == 'train':
        from fit import write_laws
        for key, rec in scores.items():
            prepare(root / 'slt', key, rec['phones'], path)
        write_laws(path, root / 'slt.laws.json', rhythm=True)
    else:
        for speaker in (['slt', 'bdl'] if args.phase == 'test' else ['slt']):
            report(scores, root / speaker)


if __name__ == '__main__':
    main()
