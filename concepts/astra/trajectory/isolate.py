"""Exchange only voiced clocks, holding the stored path and run durations fixed."""
from pathlib import Path
import sys
import struct
from arc import join
from path2 import frames,pitch
import numpy as np

root=Path(sys.argv[1])
shape=(root/'voice.arc').read_bytes()


def blocks(name):
    data=(root/(name+'.clock')).read_bytes()
    p=0
    while p<len(data):
        n,m=struct.unpack_from('<HH',data,p)
        yield data[p:p+4+m*4]
        p+=4+m*4


p=0
clock=bytearray()
for a,b in zip(blocks('original'),blocks('uniform'),strict=True):
    k,=struct.unpack_from('<H',shape,p)
    clock.extend(b if any(shape[p+2:p+4]) else a)
    p+=2+52*k
assert p==len(shape)
(root/'voiced.clock').write_bytes(clock)
raw,_=join(shape,clock)
x=frames(raw)
for condition,mask in [('original',pitch(x)==0),('uniform',pitch(x)>0)]:
    y=frames((root/(condition+'.koe')).read_bytes())
    assert np.array_equal(x[mask],y[mask])
(root/'voiced.koe').write_bytes(raw)
