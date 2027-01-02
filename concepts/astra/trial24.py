"""Run H24A on a compact.py output directory and its original input."""
import sys
from pathlib import Path

from scipy.io.wavfile import write

from astra import decode
from harmonic import encode_h24
from measure24 import measure


def run(src, directory):
    root = Path(directory)
    path = root / 'voice.h24'
    path.write_bytes(encode_h24(src, (root / 'compact.k22').read_bytes()))
    for name in ('mag', 'phase'):
        write(root / (name + '.wav'), *decode(path, magnitude_only=name == 'mag'))
    measure(src, directory)


if __name__ == '__main__':
    run(*sys.argv[1:])
