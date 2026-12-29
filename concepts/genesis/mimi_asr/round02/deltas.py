import json,csv
from pathlib import Path
from collections import Counter
from tune import norm
def align(a,b):
    D=[[(j,'I') for j in range(len(b)+1)]]
    for i,x in enumerate(a,1):
        row=[(i,'D')]
        for j,y in enumerate(b,1):
            row.append(min((D[-1][j-1][0]+int(x!=y),'S' if x!=y else '='),(D[-1][j][0]+1,'D'),(row[j-1][0]+1,'I'),key=lambda x:x[0]))
        D.append(row)
    out=[];i,j=len(a),len(b)
    while i or j:
        _,op=D[i][j]
        if op!='I':i-=1
        if op!='D':j-=1
        out.append((op,i,j,a[i] if op!='I' else '',b[j] if op!='D' else ''))
    return out[::-1]
rows=[]
for part in ['new1','new4','fresh','confirm','multi']:
    ref=json.loads(Path(part,'phones.json').read_text())
    pred=json.loads(Path(part+'-trial.json').read_text())
    for model in ['base','base-t-pause']:
        errs=Counter()
        for fname,y in ref.items():
            diff=align(norm(y),norm(pred[fname][model]))
            errs.update((op,x,z) for op,_,_,x,z in diff if op!='=')
        rows.extend([[part,model,op,x,z,num] for (op,x,z),num in errs.most_common()])
        print(part,model,'V>V',sum(n for (op,x,y),n in errs.items() if op=='S' and x in 'aiueo' and y in 'aiueo'),'D',[(x,n) for (op,x,y),n in errs.most_common() if op=='D'][:8], 'I',[(y,n) for (op,x,y),n in errs.most_common() if op=='I'][:5])
with open('confusions.csv','w') as f:csv.writer(f,lineterminator='\n').writerows([['panel','method','edit','source','predicted','count']]+rows)
