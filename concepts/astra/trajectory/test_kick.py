from pathlib import Path
import struct,unittest
import numpy as np
from kick import frames,encode,decode,unpack,pitch


def replay(blob):
    # Independent scalar recurrence, no time-indexed states or cumulative sums.
    a,order,q,phase=unpack(blob)
    assert order==2
    state=a[0].tolist()
    velocity=a[1].tolist()
    out=bytearray()
    for i in range(len(a)):
        if i>=2:
            for j in np.flatnonzero(a[i]):
                velocity[j]+=int(a[i,j])
        if i:
            for j in range(51):
                state[j]+=velocity[j]
        out.extend(struct.pack('<H',state[0]))
        for j in range(1,51):
            out.append(state[j]*phase%256 if 31<=j<39 else min(255,max(0,state[j]*q)))
    return bytes(out)


class Kicks(unittest.TestCase):
    def test_walls(self):
        from wall import replay as walk,to_walls
        x=np.zeros((12,52),"u1")
        x[:,4]=[10,10,10,10,12,14,16,14,12,12,12,10]
        raw=struct.pack("<4sHIIH",b"KOE1",2,24000,2880,240)+x.tobytes()
        tape,m,w=to_walls(encode(raw))
        self.assertEqual((m,w),(2,2))
        self.assertEqual(walk(tape),raw)

    def test_random(self):
        rng=np.random.default_rng(98)
        for n in [2,3,9,12,101]:
            v=rng.integers(0,256,(n,52),dtype='u1')
            raw=struct.pack('<4sHIIH',b'KOE1',2,24000,240*n,240)+v.tobytes()
            self.assertEqual(decode(encode(raw)),raw)
            for d in [0,1,-1,-2]:
                blob=encode(raw,4,8,d)
                y=decode(blob)
                self.assertEqual(y[16:],replay(blob))
                np.testing.assert_array_equal(pitch(frames(y)),pitch(v))
                for order in (0,1):
                    self.assertEqual(decode(encode(raw,4,8,d,order)),y)
                with self.assertRaises(ValueError):
                    decode(blob[:-1])

    def test_wall(self):
        x=np.zeros((6,52),'u1')
        x[:,32]=[254,255,0,1,2,3]
        x[:,4]=[1,2,3,4,3,2]
        raw=struct.pack('<4sHIIH',b'KOE1',2,24000,1440,240)+x.tobytes()
        a=unpack(encode(raw))[0]
        self.assertEqual(np.count_nonzero(a[2:]),1)
        self.assertEqual(a[4,3],-2)
        self.assertEqual(decode(encode(raw)),raw)


if __name__=='__main__':
    unittest.main()
