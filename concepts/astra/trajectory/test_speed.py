import unittest
import numpy as np
from speed import allocate,compile_speed,timed,steps
from bridge import pack


class Budget(unittest.TestCase):
    def test_minimum(self):
        x=np.zeros((2,52),'u1')
        x[:,1]=1
        x[1,0]=101
        x[1,40]=64
        blob=pack([x])
        with self.assertRaises(ValueError):
            timed(blob,.1,[10,8,8],11)
        for total in (12,13,40):
            raw,t=timed(blob,.1,[10,8,8],total)
            self.assertEqual(t[0][-1],total-1)
            self.assertTrue(np.all(steps(raw)<=[10,8,8]))
        for mode in ('extend','reuse'):
            raw,_=compile_speed(blob,.1,[10,8,8],mode)
            self.assertTrue(np.all(steps(raw)<=[10,8,8]))

    def test_allocation(self):
        rng=np.random.default_rng(0)
        for k in range(1,100):
            lower=rng.integers(1,25,k)
            total=int(lower.sum()+k)
            z=allocate(rng.integers(1,50,k),lower,total)
            self.assertEqual(z.sum(),total)
            self.assertTrue(np.all(z>=lower))


if __name__=='__main__':
    unittest.main()
