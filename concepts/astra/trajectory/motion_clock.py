"""Repeat the Talk interpolation experiment on a generated schedule."""
import json,sys,subprocess
from pathlib import Path
from speed import calibrate,compile_speed
from motion import make,MODES

base,bridge,out=map(Path,sys.argv[1:])
out.mkdir()
raw=base.read_bytes()
cap=calibrate(raw)
blob=(bridge/'pool9.kwp').read_bytes()
scale=json.loads((bridge/'pool9.json').read_text())['scale']
original,t=compile_speed(blob,scale,cap)
for mode in MODES:
    data=make(blob,original,t,mode,cap)
    if mode=='linear':
        assert data==original
    (out/('talk_'+mode+'.koe')).write_bytes(data)
(out/'talk_ref.koe').write_bytes(raw)
subprocess.run(['node',Path(__file__).resolve().parents[1]/'flight/render.mjs','render',out],check=True)
from motion_score import inspect
scores=inspect(out,'talk')
print(scores)
(out/'scores.json').write_text(json.dumps(scores,indent=2))
