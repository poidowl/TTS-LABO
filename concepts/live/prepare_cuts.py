"""Offline sidecar only. Rows are source id, start, end, absolute vowel onset
in 10 ms FS01 frames. Missing entries mean leave the unit unsplit.
"""
import hashlib, json, os, sys, tempfile
import maxi2 as mx
from mora_clock import boundaries

def collect(i,line,record=None):
    grid={(a,b):tuple(key) for key,a,b,_ in mx.grid(line) if b>a}
    if record is not None:
        found={}
        for key,_,a,b,data in record['units']:
            if len(bytes.fromhex(data))!=132*(b-a) or (a,b) in found:
                raise ValueError('invalid unit')
            found[a,b]=tuple(key)
        if found!=grid:
            raise ValueError('source grid mismatch')
    rows=[]
    for a,(k,n) in boundaries(line):
        if not grid[a,a+n][0] or not 0<k<n:
            raise ValueError('invalid split')
        rows.append((i,a,a+n,a+k))
    return rows,len(grid)

def save(path,rows):
    path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(mode='w',dir=path.parent,delete=False) as f:
        for row in sorted(rows):
            print(*row,sep='\t',file=f)
    os.replace(f.name,path)

def run(engine,side,panel):
    cases=(mx.pilot/'cases.txt').read_text().splitlines()
    ids=[i for i in range(len(cases)) if sum(map(int,str(i)))%2==side]
    part=ids[40*panel:40*(panel+1)]
    rows=[]
    total=0
    for i in part:
        text=cases[i]
        record=json.loads((mx.root/f'maxi-v1-{side}'/f'{i:04d}.json').read_text())
        if record['hash']!=hashlib.sha256(text.encode()).hexdigest():
            raise ValueError('source version')
        q=engine.create_audio_query(text,69)
        cuts,n=collect(i,mx.ak.rows(q.accent_phrases),record)
        rows.extend(cuts)
        total+=n
    if not rows or len(ids)!=500:
        raise ValueError('coverage')
    save(mx.root/'research-cuts-v1'/f'{side}-{panel:02d}.tsv',rows)
    print(json.dumps(dict(side=side,panel=panel,n=len(part),units=total,splits=len(rows))))

if __name__=='__main__':
    side,panel=map(int,sys.argv[1:])
    if side not in (0,1) or not 0<=panel<=12:
        raise ValueError('args')
    run(mx.ak.Engine(),side,panel)
