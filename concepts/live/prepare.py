"""Assemble the private presenter bank on the station. No audio in logs."""
import os, subprocess, sys, tarfile, io, hashlib, tempfile, shutil, json
from pathlib import Path
os.umask(0o077)
home = Path.home()/'.local'/'share'/'nukumi-genesis'
home.mkdir(parents=True,exist_ok=True)
pins = {'pilot/speak.cjs':'536f74ea36dd804c2b021d1241bb5708c0954285400458cb874eff9ca2abccf0',
        'pilot/dsp.cjs':'025cbab4b919c8991e7616de8499a76066028a2e700b20080afc1d66e66ab360',
        'pilot/rules.json':'610f7600511dee4f98c4737359495fa5499eceab11ee19dd51b8cb9d4ec2f0cb'}
def collect(root,host,remote,part):
    folder='maxi-v1-'+str(part)
    wanted={f'{folder}/{i:04d}.json' for i in range(1000) if (i//100+i//10%10+i%10)%2==part}
    other=['pilot/local.py','pilot/spark.cjs','pilot/cases.txt','profile.json',*pins] if part==0 else []
    wanted.update(other)
    raw=subprocess.check_output(['/usr/bin/ssh','-o','BatchMode=yes','-o','ConnectTimeout=8',host,
        'cd '+remote+' && COPYFILE_DISABLE=1 tar -czf - '+folder+'/????.json '+' '.join(other)],timeout=100,stderr=subprocess.DEVNULL)
    with tarfile.open(fileobj=io.BytesIO(raw),mode='r:gz') as tar:
        for entry in tar:
            if entry.name not in wanted:continue
            if not entry.isfile() or entry.size>4000000:raise ValueError('invalid record')
            p=root/entry.name
            p.parent.mkdir(exist_ok=True)
            p.write_bytes(tar.extractfile(entry).read())
            wanted.remove(entry.name)
    if wanted:raise ValueError('incomplete bank')
    print('received',part,500,flush=True)

def setup():
    root=Path(tempfile.mkdtemp(dir=home,prefix='bank-'))
    collect(root,'m6-builder','~/nukumi-private',0)
    collect(root,'galleria','/dev/shm/nukumi-private',1)
    for name,digest in pins.items():
        if hashlib.sha256((root/name).read_bytes()).hexdigest()!=digest:raise ValueError('pilot version')
    for name in ('maxi.py','station.py'):
        shutil.copyfile(Path(__file__).with_name(name),root/name)
    os.environ['NUKUMI_PRIVATE_VOICE_DIR']=str(root)
    sys.path.insert(0,str(root))
    import station
    station.prepare()
    link=home/('next-'+str(os.getpid()))
    link.symlink_to(root)
    link.replace(home/'current')
    print('station bank ready',flush=True)

if __name__=='__main__':
    try:setup()
    except Exception as exc:
        print('setup failed',type(exc).__name__,getattr(exc,'lineno',0))
        import traceback
        print([(Path(t.filename).name,t.lineno) for t in traceback.extract_tb(exc.__traceback__)][-5:])
        sys.exit(1)
