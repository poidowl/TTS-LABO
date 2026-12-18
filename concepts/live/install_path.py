"""Install compatible join options before the station entry point. Keep the running bank and renderer."""
from pathlib import Path
import hashlib,os,sys,time
os.umask(0o077)
src=Path(__file__).resolve().parent
root=Path.home()/'.local/share/nukumi-genesis/current'
active=root/'station2.py'
if not (root/'join.ready').exists() or any((root.parent/f).exists() for f in ('join.off','off','path.off')):
    sys.exit('station disabled')
known={'maxi2.py':'f75375c7d76913b04cf7a19217a63684ce143342cf465b8250396150658b7ec7',
       'joins.py':'33c448bd22cf66b7befe838b66bf7a0f50dcd3ae311e24a04704b45f5517c179'}
for f,digest in known.items():
    data=(root/f).read_bytes()
    if data!=(src/f).read_bytes() and hashlib.sha256(data).hexdigest()!=digest:
        sys.exit('dependency changed '+f)
old=active.read_bytes()
new=(src/active.name).read_bytes()
if old!=new and hashlib.sha256(old).hexdigest()!='7cf0615b81fd7dd16b9fa6a3b277dd3a9b0c161b7c45800000bff5866e10d494':sys.exit('station changed')
import tempfile
def install(path):
    blob=(src/path.name).read_bytes()
    compile(blob,path.name,'exec')
    if blob==path.read_bytes():return
    with tempfile.NamedTemporaryFile(dir=root,delete=False) as f:
        f.write(blob)
    os.replace(f.name,path)

# Existing callers keep the same .035 default until the station switches.
install(root/'joins.py')
if active.read_bytes()!=old:sys.exit('conflict')
install(active)
print('join15 active',int(time.time()),flush=True)
for _ in range(60):
    def ns(k):
        try:return (root.parent/(k+'.stamp')).stat().st_mtime_ns
        except FileNotFoundError:return 0
    a,b,c=map(ns,['join15','render','fallback'])
    if a>c and a<=b<=a+2_000_000_000:break
    time.sleep(1)
print('join15 render fallback',a,b,c,flush=True)
