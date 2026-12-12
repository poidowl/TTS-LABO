import struct
import unittest

import numpy as np
from path2 import frames,encode,decode,pitch
from global_path import shared


class Paths(unittest.TestCase):
    def test_lengths(self):
        for n in (1,2,17,100,1000):
            x=np.random.default_rng(n).integers(0,256,(n,52),'u1')
            x[::7,:2]=0
            raw=struct.pack('<4sHIIH',b'KOE1',2,24000,n*240,240)+x.tobytes()
            self.assertEqual(decode(encode(raw,1)),raw)
            self.assertEqual(decode(shared(raw,1)),raw)
            for step in (2,3,5):
                a,b,c=encode(raw,step),encode(raw,step,False),shared(raw,step)
                for data in (a,b,c):
                    self.assertEqual(len(data),len(a))
                    np.testing.assert_array_equal(pitch(frames(decode(data)))>0,pitch(x)>0)

    def test_wrap(self):
        x=np.zeros((3,52),'u1')
        x[:,32]=[254,0,2]
        raw=struct.pack('<4sHIIH',b'KOE1',2,24000,720,240)+x.tobytes()
        self.assertEqual(decode(encode(raw,2)),raw)
        self.assertEqual(len(frames(decode(encode(raw,2),2))),6)
        with self.assertRaises(ValueError):
            decode(b'bad')


if __name__=='__main__':
    unittest.main()
