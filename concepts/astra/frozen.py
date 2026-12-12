"""Control only. Keep the same extension mask, freeze added F0 at the last voiced hop."""
from pathlib import Path
import sys

import analysis
import carry

original = carry.extend


def freeze(x, f):
    out = original(x, f)
    for i in range(1, len(f)):
        if out[i] and not f[i]:
            out[i] = out[i-1]
    return out


if __name__ == '__main__':
    carry.extend = freeze
    Path(sys.argv[2]).write_bytes(analysis.encode(sys.argv[1], carry=True))
