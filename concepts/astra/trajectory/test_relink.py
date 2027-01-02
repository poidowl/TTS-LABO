import unittest,struct
import numpy as np
from relink import repair,frames
from link_trial import alter


class Relink(unittest.TestCase):
    def test_shift(self):
        x=np.zeros((80,52),'u1')
        x[10:70,1]=22
        x[:,4:32]=np.random.default_rng(18).integers(35,165,(80,1))
        x[:,40:]=x[:,4:5]
        raw=struct.pack('<4sHIIH',b'KOE1',2,24000,len(x)*240,240)+x.tobytes()
        self.assertEqual(repair(raw)[0],raw)
        for sign in [-1,1]:
            warped=alter(raw,3,False,True,sign)
            result,log=repair(warped)
            self.assertEqual(log[0][2],3*sign)
            y=frames(result)
            np.testing.assert_array_equal(y[:,np.r_[0:4,32:40]],x[:,np.r_[0:4,32:40]])
            np.testing.assert_array_equal(x[np.r_[0:11,69:80]],y[np.r_[0:11,69:80]])
            self.assertLess(abs(y.astype(float)-x).mean(),abs(frames(warped).astype(float)-x).mean())


if __name__=='__main__':
    unittest.main()
