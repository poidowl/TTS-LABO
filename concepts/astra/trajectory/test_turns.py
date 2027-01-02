import unittest
import numpy as np
from turns import records
from motion import smooth


class Turns(unittest.TestCase):
    def test_single(self):
        t=np.arange(-8,9)
        x=np.column_stack([abs(t)*2,t*3,t,t,t])
        i,turn,straight,post,pre,at,cos=next(records(x,np.ones(len(t),bool)))
        j=int(np.where(i==8)[0][0])
        self.assertEqual(turn[j].tolist(),[True,False,False,False,False])
        self.assertGreater(cos[j],0)
        self.assertEqual(post[j,0],0)
        v=np.ones(len(t),bool)
        v[8]=False
        self.assertEqual(list(records(x,v)),[])

    def test_axis(self):
        x=np.zeros((3,52),'u1')
        x[:,1]=30
        x[:,4]=[15,120,80]
        x[:,5]=[15,120,230]
        modes={k:smooth(x,[0,8,16],k) for k in ('axis','halt','ahead')}
        np.testing.assert_array_equal(modes['axis'][:,4],modes['halt'][:,4])
        np.testing.assert_array_equal(modes['axis'][:,5],modes['ahead'][:,5])
        self.assertFalse(np.array_equal(modes['axis'],modes['halt']))


if __name__=='__main__':
    unittest.main()
