"""Aggregate only score counts. Groups are local to each panel."""
import csv
from collections import Counter
from pathlib import Path

def summarize(rows):
    for panel in ['j3','cv3','v3','all72','noise','j2','v2','controls']:
        parts={'j3','cv3','v3'} if panel=='all72' else {panel}
        run={}
        for r in rows:
            if r['panel'] in parts:
                key=(r['panel'],r['clip'])
                assert key not in run.setdefault(r['method'],{})
                run[r['method']][key]=r
        for tag,current in run.items():
            assert current.keys()==run['base120'].keys()
            for v in current.values():
                assert int(v['errors'])==sum(int(v[k]) for k in ('S','D','I'))
            result={k:sum(int(v[k]) for v in current.values()) for k in list(rows[0])[4:]}
            for col in ['errors','char_errors']:
                for other in ('base120','Whisper','mix-motion'):
                    if other not in run: continue
                    d=[int(v[col])-int(run[other][k][col]) for k,v in current.items()]
                    for name,c in zip('WTL',[sum(x<0 for x in d),d.count(0),sum(x>0 for x in d)]):
                        result[col+'_'+other+'_'+name]=c
            yield dict(panel=panel,method=tag,n=len(current),**result)
if __name__=='__main__':
    rows=list(csv.DictReader(Path('scores.csv').open()))
    totals=list(summarize(rows))
    with open('totals.csv','w') as f:
        w=csv.DictWriter(f,fieldnames=totals[0],lineterminator='\n')
        w.writeheader()
        w.writerows(totals)
