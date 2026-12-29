"""Run in the pinned CC0 dataset root, with audio/*.webm and verified/*.flac.
Python 3, numpy, ffmpeg. Only aggregate phone timing and relative energy leave here.
"""
import json, subprocess
from collections import defaultdict
from pathlib import Path
import numpy as np

def read(path):
    data = subprocess.check_output(["ffmpeg","-v","error","-threads","1","-i",str(path),
        "-ac","1","-ar","8000","-f","f32le","-"])
    return np.frombuffer(data,dtype="<f4").astype(float)

def align(x,y):
    n=1<<(len(x)+len(y)-1).bit_length()
    corr=np.fft.irfft(np.fft.rfft(x,n)*np.fft.rfft(y,n).conj(),n)[:len(x)-len(y)+1]
    i=int(np.argmax(corr))
    return i,corr[i]/np.sqrt(np.sum(x[i:i+len(y)]**2)*np.sum(y**2))

def fit():
    meta=Path("metadata.csv").read_text().splitlines()[:48]
    alignments={a["id"]:a for a in map(json.loads,open("kerstin_align.jsonl"))}
    samples=defaultdict(list)
    quality=[]
    for line in meta:
        key,text=line.split("|",1)
        assert text and "kosmosinsel" not in text.lower()
        x=read(Path("audio")/(key+".webm"))
        y=read(Path("verified")/(key+".flac"))
        offset,score=align(x,y)
        quality.append(score)
        if score<.8: continue
        for w in alignments[key]["words"]:
            for p in w["phones"]:
                name=p["phone"].replace("̯","")
                if name in ("SIL","SPN") or p["duration"]<.03: continue
                i=offset+round(p["start"]*8000)
                n=round(p["duration"]*8000)
                if i+n>len(x): continue
                # Three within-phone RMS samples. Remove the recording level.
                db=np.array([10*np.log10(1e-12+np.mean(z*z)) for z in np.array_split(x[i:i+n],3)])
                samples[name].append([100*p["duration"],*(db-db[1])])
    import sys
    print("aligned",sum(x>=.8 for x in quality),"median",np.median(quality),file=sys.stderr)
    result={}
    for name,rows in sorted(samples.items()):
        if len(rows)<8 or name not in "a aː ɛ ɛː eː ɪ iː ɔ oː ʊ uː œ øː ʏ yː ə ɐ aɪ aʊ ɔʏ s z ʃ ç x h f v n m l ŋ ʁ".split(): continue
        duration,left,_,right=np.median(rows,axis=0)
        result[name]=[len(rows),round(float(duration),2),round(float(left),2),round(float(right),2)]
    print("export const timing = "+json.dumps(result,ensure_ascii=False,indent=2).replace("[\n    ","[").replace(",\n    ",", ").replace("\n  ]","]")+";")

if __name__=="__main__":
    fit()
