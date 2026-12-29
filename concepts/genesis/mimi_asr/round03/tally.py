"""Score complete paired trials, separately from recognition. No text or speaker IDs exported."""
from pathlib import Path
import os, sys, tempfile, hashlib, csv
from collections import Counter
from score import load, fold, edits, phones, reading, normalize
from ime import Converter

MIMI=['stock','base120','base480','solopower','power','motion','mix-log','mix-power','mix-motion','mix-second']
def score_panel(part,convert):
    rows=[]
    root='j3' if part=='noise' else part
    wavs={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(Path(part,'wavs').glob('*.wav'))}
    assert len(wavs)==dict(v2=16,controls=4).get(part,24)
    tests=MIMI if part!='noise' else ['stock','base120','mix-log','mix-power','mix-motion']
    runs={k:load(f'{part}-{k}.json') for k in tests}
    seqs={k:{name:s['hyp'] for name,s in run.items()} for k,run in runs.items()}
    if part=='controls':
        refs={k:[] for k in wavs}
        texts={k:'' for k in wavs}
        groups={k:'' for k in wavs}
    else:
        refs=load(f'{root}/phones.json')
        if root in ['j2','j3']:
            text=dict(t.split(':',1) for t in Path('j3/transcript_utf8.txt').read_text().splitlines() if t)
            start=199 if root=='j3' else 175
            texts={f:text[f'BASIC5000_{start+int(Path(f).stem):04}'] for f in wavs}
            groups={f:'A' for f in wavs}
        else:
            meta=load(f'{root}/references.json')
            texts={k:s['text'] for k,s in meta.items()}
            speakers=list(dict.fromkeys(meta[f]['speaker'] for f in wavs))
            groups={f:chr(65+speakers.index(meta[f]['speaker'])) for f in wavs}
        whisper=load(part+'-whisper.json')
        assert {k:t['wav_sha256'] for k,t in load(part+'-whisper.meta.json')['files'].items()}==wavs
        seqs['HuBERT']=load(part+'-ctc.json')
        seqs['Whisper']={k:phones(x) for k,x in whisper.items()}
        seqs['reference']=refs
    assert set(texts)==set(refs)==set(wavs)
    for model,seq in seqs.items():
        assert set(seq)==set(wavs)
        before=len(rows)
        for f in wavs:
            x,y=fold(refs[f]),fold(seq[f])
            e,s,d,i=edits(x,y)
            a,b=reading(refs[f]),reading(seq[f])
            text=normalize(texts[f])
            pred=normalize(whisper[f] if model=='Whisper' else convert(b))
            low=int(runs[model][f]['low']) if model in runs else 0
            rows.append(dict(panel=part,clip=Path(f).stem,speaker=groups[f],method=model,ref=len(x),
                 errors=e,S=s,D=d,I=i,kana=len(a),kana_errors=edits(a,b)[0],chars=len(text),
                 char_errors=edits(text,pred)[0],rejected=low))
        totals=[sum(row[k] for row in rows[before:]) for k in list(rows[0])[4:]]
        print(part,model,*totals,flush=True)
    return rows

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as home:
        os.environ['HOME']=home
        convert=Converter(Path(sys.argv[1]).resolve())
        rows=[row for group in sys.argv[2:] for row in score_panel(group,convert)]
    with open('scores.csv','w') as f:
        w=csv.DictWriter(f,fieldnames=rows[0],lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
