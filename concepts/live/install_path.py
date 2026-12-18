"""Return to the exact pre-trial entry point without rendering on the broadcast host."""
from pathlib import Path
import hashlib,os,tempfile,time
base=Path.home()/'.local/share/nukumi-genesis'
active=base/'current/station2.py'
new=Path(__file__).with_name('station2.py').read_bytes()
old=active.read_bytes()
if hashlib.sha256(new).hexdigest()!='7cf0615b81fd7dd16b9fa6a3b277dd3a9b0c161b7c45800000bff5866e10d494':
    raise SystemExit('unexpected target')
if old!=new:
    if hashlib.sha256(old).hexdigest()!='e70fb4ec9664efabaf7f9856b5eb361c8fc227d481955ebe10cf096615a1f369':raise SystemExit('station changed')
    with tempfile.NamedTemporaryFile(dir=active.parent,delete=False) as f:
        f.write(new)
    if active.read_bytes()!=old:raise SystemExit('conflict')
    os.replace(f.name,active)
print('baseline',active.read_bytes()==new,int(time.time()),flush=True)
for k in ('path1','render','fallback'):
    p=base/(k+'.stamp')
    if p.exists():print(k,p.stat().st_mtime)
