"""Genesis 01. Read two private banks, compile arbitrary stdin and keep provenance local."""
from pathlib import Path
import hashlib
import json
import sys
import wave

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'live'))
import maxi as mx


def load_bank(root, cases):
    bank = {}
    if len(cases) != 1000 or len(set(cases)) != 1000:
        raise ValueError('case list')
    for i, text in enumerate(cases):
        shard = (i // 100 + i // 10 % 10 + i % 10) % 2
        path = root / f'maxi-v1-{shard}' / f'{i:04d}.json'
        record = json.loads(path.read_text())
        if record['hash'] != hashlib.sha256(text.encode()).hexdigest() or not record['units']:
            raise ValueError(f'bad record {i}')
        for key, ctx, a, b, raw in record['units']:
            frames = mx.np.frombuffer(bytes.fromhex(raw), 'u1').reshape(-1, 132)
            if not (0 <= a < b and b - a == len(frames)):
                raise ValueError(f'bad interval {i}')
            bank.setdefault(tuple(key), []).append((ctx, i, a, b, frames))
    return bank


def speak(engine, bank, text, target):
    if not text.strip():
        raise ValueError('empty input')
    line = mx.ak.rows(engine.create_audio_query(text, 69).accent_phrases)
    trace = []
    data, hits, total = mx.compile_line(bank, line, trace)
    trace.reverse()
    pcm = mx.play(data)
    target.mkdir(mode=0o700)
    (target / 'voice.koe').write_bytes(data)
    with wave.open(str(target / 'voice.wav'), 'wb') as out:
        out.setparams((1, 2, 48000, 0, 'NONE', 'NONE'))
        out.writeframes(mx.np.rint(pcm * 32767).astype('<i2').tobytes())
    report = dict(hits=hits, moras=total, fallback=total-hits)
    (target / 'trace.json').write_text(json.dumps(dict(**report, selected=trace)))
    return report


if __name__ == '__main__':
    cases = (mx.pilot / 'cases.txt').read_text().splitlines()
    bank = load_bank(mx.root, cases)
    print(json.dumps(speak(mx.ak.Engine(), bank, sys.stdin.read().strip(),
                           mx.root / ('genesis-' + str(mx.time.time_ns())))))
