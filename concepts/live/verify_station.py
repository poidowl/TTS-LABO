import json, time
from pathlib import Path
base=Path.home()/'.local/share/nukumi-genesis'
for _ in range(45):
    if (base/'join.stamp').is_file():break
    time.sleep(4)
p=Path('/tmp/nice_boat_sync_status.json')
if p.exists():
    st=json.loads(p.read_text())
    print('deployed',st.get('deployed_sha','')[:7],st.get('state',''))
print('credit',int((base/'current/credit.txt').is_file()))
from pathlib import Path
import time
home=Path.home()/'.local/share/nukumi-genesis'
for key in ['render','air','fallback']:
    p=home/(key+'.stamp')
    print(key,int(p.stat().st_mtime) if p.exists() else 0)
print('now',int(time.time()))

stamp=base/'join.stamp'
if stamp.exists():print('JOIN',*map(int,stamp.read_text().split()))
