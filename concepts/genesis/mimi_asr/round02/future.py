from pathlib import Path
import hashlib,json,sys,shutil
from collections import Counter
src=Path(sys.argv[1])
dest=Path('new1')
(dest/'wavs').mkdir(parents=True)
seen=set(); mentioned=set(); refs={}
for i in range(1,199):
    key='BASIC5000_%04d'%i
    wav=src/(key+'.wav')
    if not wav.exists():wav=Path('next/source')/(key+'.wav')
    d=hashlib.sha256(wav.read_bytes()).digest()
    assert d not in seen
    seen.add(d)
    syms=[line.split()[2].split('-',1)[1].split('+',1)[0] for line in wav.with_suffix('.lab').read_text().splitlines()]
    syms=[p.lower() if p in ('I','U') else p for p in syms if p not in ('pau','sil','_')]
    assert tuple(syms) not in mentioned
    mentioned.add(tuple(syms))
    if i>=175:
        name='%03d.wav'%(i-175)
        shutil.copyfile(wav,dest/'wavs'/name)
        refs[name]=syms
(dest/'phones.json').write_text(json.dumps(refs))
print(len(refs),sum(map(len,refs.values())))
