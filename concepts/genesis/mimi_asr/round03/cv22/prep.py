"""Reproduce the local, speaker-disjoint Japanese CV22 panels. No decoding predictions used."""
import csv, json, hashlib, wave, re, tarfile, io
from pathlib import Path
from collections import defaultdict,Counter
import pyopenjtalk
import av

phones = set("a i u e o N k g s sh z j t ch ts d n h f b p m y r w v cl ky gy ny hy by py my ry kw gw dy ty fy".split())
def key(s):
    return hashlib.sha256(('mimi-asr-03|'+s).encode()).hexdigest()
def read(name):
    with open(name,encoding='utf-8') as f:
        yield from csv.DictReader(f,delimiter='\t',quoting=csv.QUOTE_NONE)

def get_candidates(split,count,per_speaker):
    speakers=defaultdict(list)
    for row in read(f'cv{split}.tsv'):
        text=row['sentence']
        if not (7<=len(text)<=40 and re.fullmatch('[ぁ-んァ-ヶー一-龥、。？！々・]+',text)):
            continue
        if int(row['up_votes'])<2 or int(row['down_votes'])!=0:continue
        speakers[row['client_id']].append(row)
    panel=[]
    for spk in sorted(speakers,key=key):
        items=speakers[spk]
        if len(items)<per_speaker:continue
        selected=[]
        for row in sorted(items,key=lambda r:key(r['path'])):
            tokens=pyopenjtalk.g2p(row['sentence'],join=False,use_vanilla=True,run_marine=False,
                use_tsqyomi=False,use_sudachi_kanji_yomi=False,predict_nani=False)
            tokens=tuple(p.lower() if p in ('I','U') else p for p in tokens if p not in ('sil','pau'))
            if not tokens or set(tokens)-phones or row['sentence'] in seen_text or tokens in seen_phones: continue
            selected.append((row,tokens))
            seen_text.add(row['sentence']); seen_phones.add(tokens)
            if len(selected)>=per_speaker:break
        if len(selected)<per_speaker: continue
        assert spk not in seen_speakers
        seen_speakers.add(spk)
        panel.append(selected)
        if len(panel)==count:break
    assert len(panel)==count
    return {f'{sample*count+i:03}.wav':(p[sample][0]['path'], p[sample][0]['sentence'],p[sample][1], f'{split}-{i:03}') for sample in range(per_speaker) for i,p in enumerate(panel)}

def make(split, candidates):
    root=Path(split)
    folder=root/'wavs'
    folder.mkdir(parents=True,exist_ok=True)
    metadata={}; labels={}
    seconds=0
    with tarfile.open('cv_'+split+'.tar','r:') as archive:
        files={Path(m.name).name:m for m in archive if m.isfile() and m.name.endswith('.mp3')}
        for name,(clip,text,phon,speaker) in candidates.items():
            raw=archive.extractfile(files[clip]).read()
            with av.open(io.BytesIO(raw)) as source:
                stream=source.streams.audio[0]
                stream.thread_count=1
                resampler=av.AudioResampler(format='s16',layout='mono',rate=16000)
                chunks=[]
                for frame in source.decode(stream):
                    chunks.extend(p.to_ndarray().tobytes() for p in resampler.resample(frame))
                chunks.extend(p.to_ndarray().tobytes() for p in resampler.resample(None))
            audio=b''.join(chunks)
            dur=len(audio)/32000
            assert .1<=dur<=30
            digest=hashlib.sha256(audio).hexdigest()
            assert digest not in seen_audio
            seen_audio.add(digest)
            with wave.open(str(folder/name),'wb') as out:
                out.setparams((1,2,16000,0,'NONE','NONE'))
                out.writeframes(audio)
            labels[name]=phon
            seconds+=dur
            metadata[name]={'text':text,'speaker':speaker,'seconds':dur,'source_sha256':hashlib.sha256(raw).hexdigest(),
                'sha256':hashlib.sha256((folder/name).read_bytes()).hexdigest()}
    (root/'references.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n')
    (root/'phones.json').write_text(json.dumps(labels,indent=2)+'\n')
    print(split,len(labels),len(set(d['speaker'] for d in metadata.values())),sum(map(len,labels.values())),seconds,flush=True)

if __name__=='__main__':
    seen_speakers=set(); seen_text=set(); seen_phones=set();seen_audio=set()
    for split,n,m in [('test',12,2),('train',100,6)]:
        candidates=get_candidates(split,n,m)
        print(split,len(candidates),'selected',flush=True)
        make(split,candidates)
