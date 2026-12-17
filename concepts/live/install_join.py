from pathlib import Path
import os,sys,subprocess,time,shutil
os.umask(0o077)
base=Path.home()/'.local/share/nukumi-genesis/current'
if not (base/'units.json').is_file():sys.exit('bank missing')
src=Path(__file__).parent
for name in ['maxi2.py','joins.py','station2.py']:
    shutil.copyfile(src/name,base/name)
for line in ['おはようございます。ぬくみです。','さて、おふたりとも、じゅんびはいいですか','つぎのらうんどにすすみましょう']:
    t=time.monotonic()
    p=subprocess.run([sys.executable,'-B',str(base/'station2.py')],input=line.encode(),capture_output=True,timeout=15)
    if p.returncode:sys.exit('failed '+str(p.returncode)+' '+p.stderr.decode(errors='replace').splitlines()[-1].split(':')[0][:30])
    print(round(time.monotonic()-t,3),len(p.stdout),p.stderr.decode().strip().splitlines()[-1])
(base/'join.ready').touch()
