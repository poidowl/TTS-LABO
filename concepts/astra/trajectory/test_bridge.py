import unittest
import numpy as np
from bridge import pack,compile_ir,verify,parse,expand


class Contract(unittest.TestCase):
    def test_roundtrip(self):
        rng=np.random.default_rng(12)
        for n in [1,2,3,8,21,60]:
            x=rng.integers(0,256,(n,52),dtype='u1')
            x[:,1]=rng.integers(1,125,n)
            u=x.copy()
            u[:,:2]=0
            blob=pack([x,u,x])
            for scale in [.0001,.2,1.1]:
                raw,trace=compile_ir(blob,scale)
                verify(blob,raw,trace)
                with self.assertRaises(ValueError):
                    verify(blob,raw[:-1]+bytes([raw[-1]^1]),trace)
                trace[0][0]=1
                with self.assertRaises(ValueError):
                    verify(blob,raw,trace)

    def test_edges(self):
        x=np.zeros((2,52),'u1')
        x[:,1]=1
        x[:,32]=[255,1]
        x[:,33]=[0,128]
        y=expand(x,np.array([0,2]))
        self.assertEqual(y[1,32],0)
        self.assertEqual(y[1,33],192)
        blob=pack([x])
        for bad in (b'',blob[:-1],blob+b'!',blob[:4]+bytes([0])+blob[5:],pack([x,x])):
            with self.assertRaises(ValueError):
                list(parse(bad))


if __name__=='__main__':
    unittest.main()
