"""Stage just the station entry point. Keep the running bank and renderer."""
from pathlib import Path
import hashlib,os,struct,subprocess,sys,time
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
# The first station used a hardcoded 5. With the new optional keyword,
# old callers still use 5. Both versions of joins have the same defaults.
dep=root/'maxi2.py'
if dep.read_bytes()!=(src/dep.name).read_bytes():
    blob=(src/dep.name).read_bytes()
    compile(blob,dep.name,'exec')
    pending=root/'maxi2.py.path1'
    with pending.open('xb') as out:out.write(blob)
    os.replace(pending,dep)
stage=root/'station2_path1_probe.py'
def probe(script,line):
    start=time.monotonic()
    r=subprocess.run([sys.executable,'-B',str(script)],input=line.encode(),capture_output=True,
                     timeout=5,env=dict(os.environ,GENESIS_PROBE='1'))
    if r.returncode or b'JOIN ' not in r.stderr:sys.exit('render failed')
    n,=struct.unpack_from('<I',r.stdout)
    head=4+n*4
    if not n or n%2 or head>=len(r.stdout) or (len(r.stdout)-head)%960:sys.exit('packet')
    marks=struct.unpack_from('<'+'I'*n,r.stdout,4)
    if sorted(marks)!=list(marks) or marks[-1]>=(len(r.stdout)-head)//960:sys.exit('alignment')
    return r.stdout[:head],len(r.stdout),r.stdout[head:],round(time.monotonic()-start,2)
with stage.open('xb') as out:out.write(new)
try:
    changed=0
    for line in ['おはようございます。ぬくみです。','さて、おふたりとも、じゅんびはいいですか','つぎのらうんどにすすみましょう','おまたせしました。ここまでのおふたりのおはなしを、もういちどふりかえってみましょう。']:
        a=probe(active,line)
        b=probe(stage,line)
        if a[:2]!=b[:2]:sys.exit('timing changed')
        changed+=a[2]!=b[2]
        print('seconds',a[-1],b[-1],int(a[2]!=b[2]),flush=True)
    if active.read_bytes()!=old:sys.exit('conflict')
    os.replace(stage,active)
    print('PATH1 active',int(time.time()),'changed',changed,flush=True)
finally:
    if stage.exists():stage.unlink()
