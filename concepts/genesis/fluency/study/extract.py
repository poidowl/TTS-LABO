"""Read the official SLR101 archive in memory; do not unpack or publish voices."""
import argparse
import io
import json
from pathlib import Path
import tarfile
import numpy as np
from measure import summary, wav


def load(path):
    audio, meta = {}, {}
    with tarfile.open(path,'r|gz') as source:
        for member in source:
            name = Path(member.name)
            if not member.isfile():
                continue
            if name.suffix.lower()=='.wav':
                if name.stem in audio:
                    raise ValueError('duplicate audio')
                signal, rate = wav(io.BytesIO(source.extractfile(member).read()))
                audio[name.stem] = summary(signal, rate, int(name.stem))
                if len(audio)%1000 == 0:
                    print('recordings',len(audio),flush=True)
            if name.name == 'scores.json':
                meta['scores'] = json.load(source.extractfile(member))
            if name.name in ['text','utt2spk']:
                key = name.parent.name + '_' + name.name
                lines = source.extractfile(member).read().decode().splitlines()
                meta[key] = dict(line.split(maxsplit=1) for line in lines if line.strip())
    # Use only prompt text and speaker grouping, never other human targets.
    data = []
    for part in ['train','test']:
        for uid,speaker in sorted(meta[part+'_utt2spk'].items()):
            text = meta[part+'_text'][uid]
            row = dict(audio[uid])
            span, active = row['clock'][:2]
            count = len(text.split())
            letters = sum(c.isalpha() for c in text)
            row['rate'] = [count,letters,count/span,count/active,letters/span,letters/active]
            row.update(split=part, speaker=speaker, prompt=text, target=meta['scores'][uid]['fluency'])
            data.append(row)
    ids = set(meta['train_utt2spk']) | set(meta['test_utt2spk'])
    if len(data)!=5000 or len(ids)!=5000 or not ids <= audio.keys():
        raise ValueError('expected 5000 unique split members')
    print('WAV files outside the official splits excluded:', len(audio)-len(ids))
    return {k:np.array([r[k] for r in data]) for k in data[0]}


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive')
    parser.add_argument('output')
    args=parser.parse_args()
    values=load(args.archive)
    with open(args.output,'xb') as fp:
        np.savez_compressed(fp,**values)
