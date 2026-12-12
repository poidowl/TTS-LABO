import unittest,struct
import numpy as np
from link_trial import alter,frames,LOW,HIGH,spans


class Link(unittest.TestCase):
    def test_crossed(self):
        x=np.random.default_rng(88).integers(0,256,(64,52),'u1')
        x[:,1]=22
        x[16:25,:2]=0
        raw=struct.pack('<4sHIIH',b'KOE1',2,24000,64*240,240)+x.tobytes()
        self.assertEqual(list(spans(x)),[(0,16),(25,64)])
        for d in (1,3):
            for q in (True,False):
                a,b,c,e=[frames(alter(raw,d,q,split,sign)) for split in (False,True) for sign in (1,-1)]
                for y in (a,b,c,e):
                    np.testing.assert_array_equal(x[:,np.r_[0:4,32:40]],y[:,np.r_[0:4,32:40]])
                    np.testing.assert_array_equal(x[np.r_[0,15:26,63]],y[np.r_[0,15:26,63]])
                for same,split,other in [(a,c,e),(b,e,c)]:
                    np.testing.assert_array_equal(same[:,LOW],split[:,LOW])
                    np.testing.assert_array_equal(same[:,HIGH],other[:,HIGH])
                self.assertFalse(np.array_equal(a,c))


if __name__=='__main__':
    unittest.main()
