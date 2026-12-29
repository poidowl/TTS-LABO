"""Rebuild the complete 480-example JSUT reference bank and held-out 24 WAVs.
Use only for local, noncommercial research with JSUT and jsut-label permissions.
No downloads. Requires scipy, numpy, Genesis/mimi. Run without python -O.
"""
from pathlib import Path
from hashlib import sha256
import json, sys, unicodedata, os, shutil
import numpy as np
if not __debug__:raise RuntimeError("Run with Python assertions enabled")
from scipy.spatial import cKDTree
from mimi_phones.bank import load_manifest, _phone_boundaries
from mimi_phones import PHONES
from mimi_phones.dsp import read_wav_pcm16

def normalize(text):
    return ''.join(c for c in unicodedata.normalize('NFKC',text).casefold() if not c.isspace() and not unicodedata.category(c).startswith('P'))

def main():
    src=Path(sys.argv[1]).resolve()
    out=Path(sys.argv[2])
    ids=[*range(13,37),*range(61,157),*range(223,583)]
    test=list(range(199,223))
    others=[i for i in range(1,223) if i not in ids]
    assert not set(ids)&set(others) and len(ids)==480 and len(others)==102
    transcript=src/'transcript_utf8.txt'
    text=dict(line.split(':',1) for line in transcript.read_text().splitlines() if line)
    seen_bytes=set()
    seen_text=set()
    seen_phones=set()
    centroids=[[],[]]
    windows=[[],[]]
    spans=[]
    total_seconds=0
    nphones=0
    testdur=0
    refs={}
    manifest=[]
    for i in ids+others:
        training=i in ids
        key=f'BASIC5000_{i:04d}'
        wav=src/(key+'.wav')
        rec=read_wav_pcm16(wav)
        assert rec['sr']==48000
        label=normalize(text[key])
        assert label not in seen_text and rec['wav_sha256'] not in seen_bytes,key
        seen_text.add(label)
        seen_bytes.add(rec['wav_sha256'])
        sig=rec['leakage_signature']
        centroids[int(training)].append(sig['whole_env'])
        windows[int(training)].extend(sig['windows'])
        spans=[]
        for line in wav.with_suffix('.lab').read_text().splitlines():
            start,end,phone=line.split()
            sym=phone.split('-',1)[1].split('+',1)[0]
            if sym in ('sil','pau'):sym='_'
            assert sym=='_' or sym in PHONES,(key,sym)
            begin,stop=[int(t)*48000//10**7 for t in (start,end)]
            assert (not spans or begin==spans[-1]['end_sample']) and 0<=begin<stop<=rec['total_wav_samples'],key
            spans.append(dict(symbol=sym,start_sample=begin,end_sample=stop))
        phones=[x['symbol'] for x in spans if x['symbol']!='_']
        canonical=tuple(x.lower() if x in ('I','U') else x for x in phones)
        assert canonical not in seen_phones,key
        seen_phones.add(canonical)
        row=dict(recording_id=key,source_recording_id=key,speaker_id='jsut',sentence_id=key,
                 wav_path=str(wav.resolve()),label_source='jsut-label, Julius timings',phones=spans)
        rec.update(n_frames=rec['full_frames'])
        _phone_boundaries(row,rec,set())
        if training:
            manifest.append(json.dumps(row)+'\n')
            total_seconds+=rec['total_wav_samples']/rec['sr']
            nphones+=len(phones)
        elif i in test:
            name=f'{i-199:03d}.wav'
            path=out/'test/wavs'/name
            path.parent.mkdir(parents=True,exist_ok=True)
            if not path.exists():shutil.copyfile(wav,path)
            assert rec['wav_sha256']==sha256(path.read_bytes()).hexdigest()
            refs[name]=phones
            testdur+=rec['total_wav_samples']/rec['sr']
    print('Unique normalized prompts, phones and waveforms',len(seen_bytes),flush=True)
    tree=cKDTree(centroids[1])
    assert min(tree.query(centroids[0],p=np.inf)[0])>=.025
    pool=np.asarray(windows[1])
    tree=cKDTree(pool)
    for x in windows[0]:
        for j in tree.query_ball_point(x,r=.035,p=np.inf):
            d=np.abs(x-pool[j])
            assert not (d.mean()<.015 and d.max()<.035)
    print('No whole-clip or active-window overlap detected',len(others),'held out',len(windows[0]),len(windows[1]))
    p=out/'test/phones.json'
    if not p.exists():p.write_text(json.dumps(refs))
    assert refs==json.loads(p.read_text())
    p=out/'test/transcript_utf8.txt'
    if not p.exists():shutil.copyfile(transcript,p)
    assert p.read_bytes()==transcript.read_bytes()
    print('Test',len(refs),sum(map(len,refs.values())),round(testdur,2))
    p=out/'training/480.jsonl'
    p.parent.mkdir(exist_ok=True)
    tmp=p.with_suffix('.temp')
    tmp.write_text(''.join(manifest))
    rows=load_manifest(tmp)
    if len(sys.argv)>3: assert rows[:120]==load_manifest(sys.argv[3])
    print('Training',len(rows),nphones,round(total_seconds,2))
    if p.exists():assert tmp.read_bytes()==p.read_bytes()
    else:os.replace(tmp,p)

if __name__=='__main__':main()
