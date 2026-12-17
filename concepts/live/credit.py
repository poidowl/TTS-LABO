import json, time, os, subprocess, sys
from pathlib import Path
from urllib.request import build_opener, ProxyHandler
os.umask(0o077)
home=Path.home()/'.local/share/nukumi-genesis'
p=home/'current'
if not (p/'units.json').exists():
    sys.exit('bank unavailable')
speakers=json.loads(build_opener(ProxyHandler({})).open('http://127.0.0.1:50021/speakers',timeout=5).read())
name=next(v['name'] for v in speakers if any(x['id']==69 for x in v['styles']))
(p/'credit.txt').write_text('VOICEVOX:'+name,encoding='utf8')
for text in ('おはようございます','きょうも、よろしくおねがいします'):
    start=time.monotonic()
    res=subprocess.run([sys.executable,'-B',str(p/'station.py')],input=text.encode(),capture_output=True,timeout=12)
    print('probe',res.returncode,len(res.stdout),round(time.monotonic()-start,3),flush=True)
    if res.returncode:sys.exit('probe error')
from pathlib import Path
import time
home=Path.home()/'.local/share/nukumi-genesis'
for key in ['render','air','fallback']:
    p=home/(key+'.stamp')
    print(key,int(p.stat().st_mtime) if p.exists() else 0)
print('now',int(time.time()))
