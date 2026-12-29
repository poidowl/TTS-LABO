"""Post-decode scoring only. No reference enters any recognizer."""
from pathlib import Path
import csv,hashlib,json,unicodedata
from collections import Counter
import pyopenjtalk
from mimi_phones.kana import reading


def load(path):
    return json.loads(Path(path).read_text(encoding="utf8"))


def edits(ref, hyp):
    row=[(i,0,0,i) for i in range(len(hyp)+1)]
    for i,x in enumerate(ref,1):
        nxt=[(i,0,i,0)]
        for j,y in enumerate(hyp,1):
            e,s,d,a=row[j-1]
            sub=e+(x!=y),s+(x!=y),d,a
            e,s,d,a=row[j]
            delete=e+1,s,d+1,a
            e,s,d,a=nxt[-1]
            insert=e+1,s,d,a+1
            nxt.append(min(sub,delete,insert,key=lambda item:item[0]))
        row=nxt
    return row[-1]


def phones(text):
    if not text.strip():
        return []
    return pyopenjtalk.g2p(text,join=False,use_vanilla=True,run_marine=False,
                           use_tsqyomi=False,use_sudachi_kanji_yomi=False,predict_nani=False)


def fold(seq):
    return [p.lower() if p in ('I','U') else p for p in seq if p not in ('_','pau','sil')]


def normalize(text):
    return ''.join(c for c in unicodedata.normalize('NFKC',text).casefold()
                   if not c.isspace() and not unicodedata.category(c).startswith('P'))


def outputs(part, files):
    if part!='dev':
        evidence=load(f'prev-{part}/evidence.json')
        for key in ['symbol','top_candidate']:
            previous={}
            for i,(filename,item) in enumerate(zip(files,evidence,strict=True)):
                assert item['index']==i
                previous[filename]=[s[key] if s.get(key) else '_' for s in item['segments']]
            yield 'R3-24-'+key,previous
    for tag in ('synth','shared','24','120','120-diag'):
        data=load(f'{part}-{tag}.json')
        assert set(data)==set(files)
        for f,info in data.items():
            assert info['wav_sha256']==files[f]
            assert info['reading']==reading([s['symbol'] for s in info['segments']])
        yield 'MIMI-'+tag,{f:[s['symbol'] for s in d['segments']] for f,d in data.items()}
    yield 'HuBERT-CTC',load(f'{part}-ctc.json')
    meta=load(f'rival/{part}.meta.json')['files']
    assert {f:x['wav_sha256'] for f,x in meta.items()}==files
    whisper=load(f'rival/{part}.json')
    yield 'Whisper-tiny+G2P',{f:phones(text) for f,text in whisper.items()}


def report(part,rows):
    files={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(Path(part,'wavs').glob('*.wav'))}
    if part=='controls':
        ref={f:[] for f in files}
    else:
        ref=load(f'{part}/phones.json')
    assert set(ref)==set(files) and len(files)=={'fresh':24,'confirm':18,'multi':8,'dev':12,'controls':4}[part]
    if part=='multi':
        texts={f:x['text'] for f,x in load('multi/references.json').items()}
    elif part in ('dev','fresh','confirm'):
        transcript=dict(line.split(':',1) for line in Path('fresh/transcript_utf8.txt').read_text().splitlines() if line)
        start={'dev':1,'fresh':37,'confirm':157}[part]
        texts={name:transcript[f'BASIC5000_{start+i:04}'] for i,name in enumerate(files)}
    else:texts={f:'' for f in files}
    for tag,preds in outputs(part,files):
        assert set(files)==set(preds)
        for name in files:
            a,b=fold(ref[name]),fold(preds[name])
            e,s,d,i=edits(a,b)
            chars=reading(ref[name])
            guess=reading(preds[name])
            k=edits(chars,guess)[0]
            rows.append(dict(group=part,file=name,model=tag,phones=len(a),edits=e,S=s,D=d,I=i,
                             emitted=len(b),kana=len(chars),kana_edits=k,entire_reading=int(k==0)))
    whisper=load(f'rival/{part}.json')
    for name,text in texts.items():
        a,b=normalize(text),normalize(whisper[name])
        yield dict(group=part,file=name,chars=len(a),errors=edits(a,b)[0],nonempty=int(bool(b)))


def write(path,rows):
    with open(path,'w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=rows[0])
        w.writeheader()
        w.writerows(rows)


def main():
    rows=[]
    chars=[x for part in ('dev','fresh','confirm','multi','controls') for x in report(part,rows)]
    write('scores.csv',rows)
    write('text.csv',chars)
    totals={}
    for row in rows:
        totals.setdefault((row['group'],row['model']),Counter()).update(
            {k:v for k,v in row.items() if isinstance(v,int)})
    for (group,name),t in totals.items():
        print(group,name,t['edits'],t['phones'],t['S'],t['D'],t['I'],'kana',t['kana_edits'],t['kana'],'exact',t['entire_reading'])
    for part in ('dev','fresh','confirm','multi','controls'):
        print('Whisper text',part,*[sum(r[k] for r in chars if r['group']==part) for k in ('errors','chars','nonempty')])

if __name__=='__main__':
    main()
