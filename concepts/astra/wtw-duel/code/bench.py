"""Run from the experiment root. All unblinded files stay in private/."""
from pathlib import Path
import os,sys,subprocess,resource,time,json,hashlib
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'astra'))
os.environ.update(OPENBLAS_NUM_THREADS='1',OMP_NUM_THREADS='1',MKL_NUM_THREADS='1')
cpu=min(os.sched_getaffinity(0))
os.sched_setaffinity(0,{cpu})
def run(*cmd):
    subprocess.run(cmd,check=True)
def bench():
    from analysis import encode
    from astra import decode
    ms=[]
    for i in range(6):
        start=time.perf_counter()
        buf=encode('ref.wav')
        enc=time.perf_counter()-start
        Path('Astra.koe').write_bytes(buf)
        start=time.perf_counter()
        rate,y=decode('Astra.koe')
        if i: ms.append([1000*enc,1000*(time.perf_counter()-start)])
    assert rate==24000
    stats=dict(ms=ms,bytes=len(buf),rss_kib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
    Path('Astra.json').write_text(json.dumps(stats))
    (y/32768.).tofile('Astra.f64')
    (decode('Carbon.koe')[1]/32768.).tofile('CA.f64')
if __name__=='__main__':
    if sys.argv[1]=='--worker':
        bench()
        sys.exit()
    src=Path(sys.argv[1]).resolve()
    os.chdir(root)
    Path('private').mkdir(exist_ok=True)
    run('g++','-O3','-std=c++17','-Iworld/src','code/world.cpp',*sorted(Path('world/src').glob('*.cpp')),'-o','private/world')
    os.chdir('private')
    import wave,numpy as np
    with wave.open(str(src),'rb') as f:
        assert f.getparams()[:3]==(1,2,24000) and 36<=f.getnframes()/24000<=300
        x=np.frombuffer(f.readframes(f.getnframes()),'<i2')
    (x/32768.).tofile('ref.f64')
    with wave.open('ref.wav','wb') as f:
        f.setparams((1,2,24000,len(x),'NONE','not compressed'))
        f.writeframes(x.tobytes())
    Path('source.json').write_text(json.dumps(dict(cpu=cpu,samples=len(x),sha256=hashlib.sha256(src.read_bytes()).hexdigest())))
    run('./world')
    run('node','../code/carbon.mjs')
    run(sys.executable,'../code/bench.py','--worker')
    run('node','../code/cross.mjs')
