"""Prepare independent JSUT references and withheld phone strings. Local research only."""
from pathlib import Path
import json, shutil, hashlib, wave
import sys
src=Path(sys.argv[1])
out=Path(sys.argv[2])
seen_wavs=set()
seen_sentences={}
for part,ids in (('training',[*range(13,37),*range(61,157)]),('dev', range(1,13)),('fresh', range(37,61)),('confirm',range(157,175))):
    folder=out/part
    folder.mkdir(exist_ok=True,parents=True)
    rows=[]
    refs={}
    if part!='training':
        (folder/'wavs').mkdir(exist_ok=True)
    for j,i in enumerate(ids):
        key=f'BASIC5000_{i:04d}'
        wav=src/(key+'.wav')
        sha=hashlib.sha256(wav.read_bytes()).hexdigest()
        assert sha not in seen_wavs
        seen_wavs.add(sha)
        with wave.open(str(wav)) as f:
            assert (f.getframerate(),f.getnchannels(),f.getsampwidth())==(48000,1,2)
            samples=f.getnframes()
        spans=[]
        for line in wav.with_suffix('.lab').read_text().splitlines():
            start,end,phone=line.split()
            symbol=phone.split('-',1)[1].split('+',1)[0]
            start,end=[int(t)*48000//10**7 for t in (start,end)]
            if symbol in ('sil','pau'):symbol='_'
            assert (not spans or start==spans[-1]['end_sample']) and 0<=start<end<=samples
            spans.append(dict(symbol=symbol,start_sample=start,end_sample=end))
        phones=[x['symbol'] for x in spans if x['symbol']!='_']
        assert seen_sentences.setdefault(tuple(phones),part)==part
        if part=='training':
            rows.append(json.dumps(dict(recording_id=key,source_recording_id=key,speaker_id='jsut',sentence_id=key,
                wav_path=str(wav.resolve()),label_source='jsut-label, Julius timings',phones=spans))+'\n')
        else:
            name=f'{j:03d}.wav'
            dest=folder/'wavs'/name
            if not dest.exists():shutil.copyfile(wav,dest)
            assert dest.read_bytes()==wav.read_bytes()
            refs[name]=phones
    if rows:
        for n in (24,120):
            (folder/f'{n}.jsonl').write_text(''.join(rows[:n]))
    else:(folder/'phones.json').write_text(json.dumps(refs))
