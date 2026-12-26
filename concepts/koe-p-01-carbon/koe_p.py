"""KOE-P 0.1. Experimental projection records for KOE1. Standard library only."""
import hashlib,json,struct,sys
from pathlib import Path
H=struct.Struct('<4sHIIH')
C=list(range(4,32))+list(range(40,52))
def check(ok):
    if not ok: raise ValueError("invalid KOE-P or mismatched input")
def rows(d):
    check(len(d)>=16)
    magic,v,s,n,h=H.unpack_from(d)
    check((magic,v,s,h)==(b'KOE1',1,24000,240) and 0<n<=7200000 and len(d)==16+52*((n+239)//240))
    return [bytearray(d[i:i+52]) for i in range(16,len(d),52)]
def valid(seq,n):
    return isinstance(seq,list) and all(type(x)==int and 0<=x<n for x in seq)
def digest(d):return hashlib.sha256(d).hexdigest()
def grid(n,rate=60):
    k=min(n,max(2,(n*rate+68)//136))
    return [0] if k==1 else [(2*i*(n-1)+k-1)//(2*(k-1)) for i in range(k)]
def project(d,ids,cols,mode):
    x=rows(d)
    check(mode in ('rank','sample') and valid(ids,len(x)) and ids==sorted(set(ids)) and ids)
    check(valid(cols,52) and cols==sorted(set(cols)) and cols and set(cols)<=set(C))
    data=[]
    for j in cols:
        v=[x[t][j] for t in ids]
        if mode=='rank':
            lookup={b:i for i,b in enumerate(sorted(set(v)))}
            v=[lookup[b] for b in v]
        data.append(v)
    return dict(version='KOE-P/0.1',source=digest(d),frames=len(x),mode=mode,ids=ids,cols=cols,data=data)
def pack(p):return (json.dumps(p,sort_keys=True,separators=(',',':'))+'\n').encode()
def audit(p,d):
    check(pack(p)==pack(project(d,p['ids'],p['cols'],p['mode'])))
def restore(p,base):
    # Never read the source or its hash to reconstruct a signal.
    x=rows(base); ids=p['ids'];cols=p['cols']
    check(len(x)==p['frames'] and p['version']=='KOE-P/0.1' and p['mode'] in ('rank','sample'))
    check(valid(ids,len(x)) and ids and ids==sorted(set(ids)))
    check(valid(cols,52) and cols and cols==sorted(set(cols)) and set(cols)<=set(C) and len(cols)==len(p['data']))
    k=0;near=[]
    for i in range(len(x)):
        if k+1<len(ids) and i-ids[k]>ids[k+1]-i:k+=1
        near.append(k)
    g=[i for i,m in enumerate(x) if m[0] or m[1]]
    for j,v in zip(cols,p['data']):
        check(valid(v,256) and len(v)==len(ids))
        if p['mode']=='rank':
            check(set(v)==set(range(max(v)+1)))
            order=sorted(g,key=lambda i:(v[near[i]],x[i][j],i))
            for i,b in zip(order,sorted(x[i][j] for i in g)):x[i][j]=b
        else:
            for i in g:x[i][j]=v[near[i]]
    return base[:16]+b''.join(x)
if __name__=='__main__':
    _,cmd,*args=sys.argv
    if cmd=='make':
        src,mode,rate,out=args;d=Path(src).read_bytes()
        Path(out).write_bytes(pack(project(d,grid(len(rows(d)),int(rate)),C,mode)))
    elif cmd=='restore':
        src,base,out=args
        Path(out).write_bytes(restore(json.loads(Path(src).read_bytes()),Path(base).read_bytes()))
    elif cmd=='audit':
        src,d=args;audit(json.loads(Path(src).read_bytes()),Path(d).read_bytes());print('OK')
    else:raise SystemExit('make | restore | audit')
