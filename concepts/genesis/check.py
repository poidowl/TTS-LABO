"""Smoke test with synthetic records. Run with the pilot installed."""
import hashlib
import json
from unittest.mock import patch
import say

mx = say.mx
cases = list(map(str, range(1000)))
line = json.loads((mx.pilot / 'smoke.json').read_text())
for m in line: m[3:5] = [0.05 if m[1] else 0, 0.09]
key, a, b, ctx = next(mx.grid(line))


def read(path):
    i = int(path.stem)
    assert path.parent.name == 'maxi-v1-' + str((i//100+i//10%10+i%10)%2)
    return json.dumps(dict(hash=hashlib.sha256(str(i).encode()).hexdigest(),
                           units=[[key, ctx, a, b, '00' * (132*(b-a))]]))


with patch.object(say.Path, 'read_text', read):
    bank = say.load_bank(mx.root, cases)
assert len(bank[key]) == 1000
trace = []
data, hits, total = mx.compile_line(bank, line, trace)
assert len(trace) == hits > 0 and total > hits
assert data == mx.compile_line(bank, line)[0]
assert len(mx.play(data)) > 0
print('OK', hits, total)
