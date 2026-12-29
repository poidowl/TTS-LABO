from score import edits,reading,normalize,load
from pathlib import Path
from ime import Converter
import os,sys,csv,tempfile
from collections import Counter
def main(convert):
    rows=[]
    transcript=dict(line.split(':',1) for line in Path('fresh/transcript_utf8.txt').read_text().splitlines() if line)
    jv=load('new4/references.json')
    for part in ['new1','new4']:
        pred=load(part+'-trial.json')
        wh=load(part+'-whisper.json')
        ctc=load(part+'-ctc.json')
        gold=load(part+'/phones.json')
        errs=Counter()
        loss=0
        for k in sorted(pred):
            s=normalize(jv[k]['text'] if part=='new4' else transcript[f'BASIC5000_{175+int(k[:3]):04}'])
            loss+=len(s)
            sets={'oracle':gold[k],'HuBERT':ctc[k],**pred[k],'Whisper':None}
            for tag,seq in sets.items():
                y=normalize(wh[k] if seq is None else convert(reading(seq)))
                err=edits(s,y)[0]
                errs[tag]+=err
                rows.append([part,k[:3],tag,len(s),err])
        print(part,loss,dict(errs))
    with open('text.csv','w') as f:csv.writer(f,lineterminator='\n').writerows([['panel','clip','method','characters','edits']]+rows)
if __name__=='__main__':
    with tempfile.TemporaryDirectory() as home:
        os.environ['HOME']=home
        main(Converter(Path(sys.argv[1]).resolve()))
