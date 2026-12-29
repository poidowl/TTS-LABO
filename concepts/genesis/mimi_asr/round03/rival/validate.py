"""Validate a hypothesis JSON against the associated WAVs and run metadata."""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
from stat import S_IMODE

parser = ArgumentParser(description=__doc__)
parser.add_argument("wavs", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()
meta = json.loads(args.output.with_suffix('.meta.json').read_text(encoding='utf-8'))
hypotheses = json.loads(args.output.read_text(encoding='utf-8'))
wavs = sorted(args.wavs.glob('*.wav'))
assert [p.name for p in wavs] == list(hypotheses) == list(meta['files'])
for p in wavs:
    assert type(hypotheses[p.name]) is str
    assert sha256(p.read_bytes()).hexdigest() == meta['files'][p.name]['wav_sha256']
for entry in Path(__file__).with_name('tiny.sha256').read_text().splitlines():
    digest, model_file = entry.split()
    assert digest == meta['model_sha256'][Path(model_file).name]
assert meta['compute_type'] == 'float32'
assert S_IMODE(args.output.stat().st_mode) == 0o600
print(args.output.name, 'n', len(wavs), 'nonempty', sum(bool(value) for value in hypotheses.values()),
      'wall_s', round(meta['wall_s'], 3), 'audio_s', round(meta['audio_s'], 3))
