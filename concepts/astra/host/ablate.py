"""Turn off a single harmonic instruction or all vowel pulls in a scratch lab."""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
INPUTS = ('base.koe', 'guide.f32', 'pitch.f64', 'events.tsv')
MODES = ('full', 'no_h6', 'no_tone')


def instrument(source):
    """Keep the four mirror files intact. Refuse a missing or ambiguous edit."""
    start = '    let delta: [f64; 12] = std::array::from_fn(|k| {'
    call = '    vowels(rows, &sc.events, &h);'
    if source.count(start) != 1 or source.count(call) != 1:
        raise ValueError("pass 11 changed, check the intervention points")
    # The array is zero-based. Alter the change applied to H6 before smoothing.
    # Never mute the harmonic itself. Keep phrase() and pass 12 as supplied.
    source = source.replace(start, '''    let omit = std::env::var_os("LAB_NO_H6").is_some();
''' + start + '''
        if omit && k == 5 { return 0.; }''')
    return source.replace(call, '''    if std::env::var_os("LAB_NO_TONE").is_none() {
        vowels(rows, &sc.events, &h);
    }''')


@contextmanager
def runner():
    """Compile once for as many scores as needed."""
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder).resolve()
        for name in ('lab.rs', 'sweet09.rs', 'sweet10.rs', 'sweet12.rs'):
            shutil.copyfile(HERE / name, work / name)
        src = (HERE / 'sweet11.rs').read_text(encoding='utf-8')
        (work / 'sweet11.rs').write_text(instrument(src), encoding='utf-8')
        exe = work / ('probe.exe' if os.name == 'nt' else 'probe')
        subprocess.run(['rustc', '--edition=2021', '-O', 'lab.rs', '-o', exe],
                       cwd=work, check=True)
        yield exe


def difference(baseline, other):
    """Count edited voiced rows and reject changes outside their envelopes."""
    if (baseline[:16] != other[:16] or len(baseline) != len(other)
            or len(baseline) <= 16 or (len(baseline) - 16) % 52):
        raise ValueError("unaligned scores")
    count = 0
    for i in range(16, len(baseline), 52):
        a, b = baseline[i:i+52], other[i:i+52]
        if a == b:
            continue
        if a[:2] == b'\0\0' or a[:4] != b[:4] or a[32:] != b[32:]:
            raise ValueError(f"unexpected change in row {(i - 16) // 52}")
        count += 1
    return count


def compare(exe, inputs, output):
    env = {k: v for k, v in os.environ.items()
           if not k.startswith(('KOE_SWEET', 'LAB_NO_'))}
    scores = {}
    with tempfile.TemporaryDirectory() as folder:
        # Snapshot all four inputs once so even a concurrent edit cannot
        # give one variant different events or a different guide.
        temp = Path(folder)
        paths = [temp / name for name in INPUTS]
        for path in paths:
            shutil.copyfile(inputs / path.name, path)
        events = (temp / 'events.tsv').read_text(encoding='utf-8').splitlines()
        if {len(s.split()) for s in events if s.strip()} != {10}:
            raise ValueError("pass 11 requires ten-column events")
        for mode in MODES:
            flags = {} if mode == 'full' else {'LAB_' + mode.upper(): '1'}
            out = temp / (mode + '.koe')
            subprocess.run([exe, *paths, out], env=env | flags, check=True)
            scores[mode] = out.read_bytes()

    changed = {name: difference(scores['full'], scores[name]) for name in MODES[1:]}
    output.mkdir(exist_ok=False)
    for name, score in scores.items():
        with (output / (name + '.koe')).open('xb') as f:
            f.write(score)
    return changed


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('inputs', type=Path, help='folder with ' + ', '.join(INPUTS))
    p.add_argument('output', type=Path, help='new directory for three aligned scores')
    opts = p.parse_args()
    try:
        with runner() as exe:
            print(json.dumps(compare(exe, opts.inputs, opts.output), indent=2))
    except (OSError, ValueError, subprocess.CalledProcessError) as err:
        p.error(str(err))
