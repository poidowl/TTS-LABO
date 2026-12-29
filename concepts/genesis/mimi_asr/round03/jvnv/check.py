"""Check this new JVNV split against the original JVNV and JSUT sets, locally."""
import json, wave, hashlib,sys
from pathlib import Path
def load(p):return json.loads(Path(p).read_text())
prev=Path(sys.argv[1])
refs=load("references.json")
old=load(prev/"multi/references.json")
prior2=Path(sys.argv[2])
old.update({"2-"+k:v for k,v in load(prior2/"references.json").items()})
phones=load('phones.json')
def unique(ds,k):
    return {d[k] for d in ds.values()}
for name in ['source','source_sha256','output_sha256','text','original']:
    assert not (unique(refs,name)&unique(old,name)),name
assert len(unique(refs,'source_sha256'))==len(unique(refs,'output_sha256'))==24
assert len(unique(refs,'text'))==6
assert len(unique(refs,'speaker'))==4
for idx in range(6):
    names=[f'{i:03}.wav' for i in range(idx,24,6)]
    assert len({tuple(phones[n]) for n in names})==1
    assert len({refs[n]['speaker'] for n in names})==4
    assert len({refs[n]['text'] for n in names})==1
for n,d in refs.items():
    p=Path('wavs')/n
    assert d['output_sha256']==hashlib.sha256(p.read_bytes()).hexdigest()
    assert 0.1<d['seconds']<30
    assert not d['remaining_annotated_nv']
    assert d['cut_frame'] == round(d['nv_interval_s'][1]*48000)
    assert d['nv_interval_s'][1]>d['nv_interval_s'][0]>=0
    with wave.open(str(p),'rb') as w:
        assert w.getframerate()==48000 and w.getnchannels()==1 and w.getsampwidth()==2
new_phones={tuple(v) for v in phones.values()}
assert len(new_phones)==6
assert not (new_phones & {tuple(v) for v in load(prior2/"phones.json").values()})
for split in ['multi','dev','fresh','confirm']:
    prior_phones={tuple(v) for v in load(prev/split/'phones.json').values()}
    assert not (new_phones & prior_phones)
for line in (Path(sys.argv[3]) if len(sys.argv)>3 else prev/'training/120.jsonl').read_text().splitlines():
    oldrow=json.loads(line)
    assert tuple(x['symbol'].lower() if x['symbol'] in ('I','U') else x['symbol'] for x in oldrow['phones'] if x['symbol']!='_') not in new_phones
    assert hashlib.sha256(((Path(sys.argv[3]).parent if len(sys.argv)>3 else prev/'training')/oldrow['wav_path']).read_bytes()).hexdigest() not in unique(refs,'output_sha256')
print("OK",len(refs),"utterances",sum(map(len,phones.values())),"phones",round(sum(d['seconds'] for d in refs.values()),4),"s", [len(phones[f'{i:03}.wav']) for i in range(6)])
