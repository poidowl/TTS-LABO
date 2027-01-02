import unittest
import numpy as np
from motion import smooth,MODES
from speed import travel


class Motion(unittest.TestCase):
    def test_future(self):
        x=np.zeros((3,52),'u1')
        x[:,1]=30
        x[:,4]=[15,120,230]
        y=x.copy()
        y[-1,4]=15
        t=[0,8,16]
        for mode in ['linear','stop','past']:
            np.testing.assert_array_equal(smooth(x,t,mode)[:9],smooth(y,t,mode)[:9])
        for mode in ['ahead','jerk']:
            self.assertTrue(np.any(smooth(x,t,mode)[:8]!=smooth(y,t,mode)[:8]))

    def test_random(self):
        rng=np.random.default_rng(11)
        cap=np.array([689,64,46])
        for n in [1,2,3,5,10]:
            x=rng.integers(0,256,(n,52),dtype='u1')
            x[:,1]=rng.integers(15,40,n)
            t=np.r_[0,np.cumsum(1+((travel(x)+cap-1)//cap).max(1))]
            for mode in (*MODES,'halt','axis'):
                out=smooth(x,t,mode,cap)
                np.testing.assert_array_equal(out[t],x)
                self.assertTrue(np.all(travel(out)<=cap))
                self.assertEqual(len(out),t[-1]+1)


if __name__=='__main__':
    unittest.main()
