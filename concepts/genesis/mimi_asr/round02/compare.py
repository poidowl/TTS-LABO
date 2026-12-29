"""Score after decoding. Requires benchmark's scripts directory on PYTHONPATH."""
import csv,sys,json
from pathlib import Path
from score import fold,edits,phones,reading
import numpy as np

def load(path):
    return json.loads(Path(path).read_text())

def compare(parts):
    rows=[]
    for part in parts:
        pred=load(part+'-trial.json')
        ref=load(part+'/phones.json') if part!='controls' else {k:[] for k in pred}
        assert set(ref)==set(pred)
        if part in ['new1','new4']:
            ctc=load(part+'-ctc.json')
            wh=load(part+'-whisper.json')
            assert set(ctc)==set(wh)==set(ref)
            for k in pred:
                pred[k]['HuBERT']=ctc[k]
                pred[k]['Whisper+G2P']=phones(wh[k])
        for k in sorted(ref):
            for model,y in pred[k].items():
                a,b=fold(ref[k]),fold(y)
                e,s,d,i=edits(a,b)
                ka=reading(ref[k])
                kb=reading(y)
                rows.append(dict(panel=part,clip=k[:3],method=model,ref=len(a),errors=e,S=s,D=d,I=i,kana=len(ka),kana_errors=edits(ka,kb)[0]))
        print(part)
        def arr(tag):
            return np.asarray([[v[key] for key in ('ref','errors','S','D','I','kana','kana_errors')] for v in rows if v['panel']==part and v['method']==tag])
        for tag in list(pred.values())[0]:
            z=arr(tag)
            diff=z[:,1]-arr('base')[:,1]
            print('   ',tag,*z.sum(axis=0),'W/T/L',int((diff<0).sum()),int((diff==0).sum()),int((diff>0).sum()))
            if part=='new4':print('      speakers',z[:,1].reshape(4,4).sum(axis=1).tolist(),'prompts',z[:,1].reshape(4,4).sum(axis=0).tolist())
    with open('scores.csv','w') as f:
        w=csv.DictWriter(f,fieldnames=rows[0],lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
if __name__=='__main__':compare(sys.argv[1:])
