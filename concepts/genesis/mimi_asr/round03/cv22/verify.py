"""Check the generated panel data and compare against other selected prompt lists."""
import json,sys,wave,hashlib
from pathlib import Path
from collections import Counter
def read(path):return json.loads(Path(path).read_text())
seen=set()
seqset=set()
for split,n,spks in [('test',24,12),('train',600,100)]:
    d=Path(split)
    phones=read(d/'phones.json')
    metadata=read(d/'references.json')
    assert len(phones)==len(metadata)==len(list((d/'wavs').glob('*.wav')))==n
    assert len({item['speaker'] for item in metadata.values()})==spks
    for j in range(n):
        key=f'{j:03d}.wav';path=d/'wavs'/key;meta=metadata[key]
        assert hashlib.sha256(path.read_bytes()).hexdigest()==meta['sha256']
        seq=tuple(phones[key])
        assert seq not in seqset
        seqset.add(seq)
        assert meta['sha256'] not in seen
        seen.add(meta['sha256'])
        assert meta['speaker']==f'{split}-{j%spks:03}'
        with wave.open(str(path)) as w:
            assert w.getsampwidth()==2 and w.getnchannels()==1 and w.getframerate()==16000
            assert .1<w.getnframes()/16000<30 and w.getnframes()/16000==meta['seconds']
    print(split,'n',n,'speakers',spks,'phones',sum(map(len,phones.values())),'seconds',sum(x['seconds'] for x in metadata.values()))
def fold(phones):return tuple(p.lower() if p in ('I','U') else p for p in phones if p not in ('_','pau','sil'))
for file in sys.argv[1:]:
    if file.endswith('.jsonl'):
        existing={fold(p['symbol'] for p in json.loads(line)['phones']) for line in Path(file).read_text().splitlines()}
    else:existing={fold(x) for x in read(file).values()}
    print('Overlap vs',file,len(existing & seqset))
    assert not existing & seqset
