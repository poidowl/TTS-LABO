from koe_p import *
count=0
for i in range(12):
    a,b=[Path(f'{i}_{j}.koe').read_bytes() for j in [69,72]]
    assert a[:16]==b[:16]
    x=rows(a)
    for mode in ['rank','sample']:
        for rate in [20,60,136]:
            p=project(b,grid(len(x),rate),C,mode)
            audit(json.loads(pack(p)),b)
            out=rows(restore(p,a))
            assert all(r[:4]==t[:4] and r[32:40]==t[32:40] and (any(r[:2]) or r==t) for r,t in zip(x,out))
            if mode=='rank':assert all(sorted(r[j] for r in x)==sorted(t[j] for t in out) for j in C)
            if rate==136:assert restore(project(a,p['ids'],C,mode),a)==a
            p['data'][0][0]+=1
            try:audit(p,b)
            except ValueError:pass
            else:raise AssertionError
            count+=1
print(count,'cases OK')
