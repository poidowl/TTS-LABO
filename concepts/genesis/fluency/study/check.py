"""Check calculus, gaps, gain invariance, JS equivalence, and pairing units."""
import json
import subprocess
import unittest
from pathlib import Path
import numpy as np
from measure import motion,series
from evaluate import speed_matched
from coupling import correlations


class TestStudy(unittest.TestCase):
    def test_cubic_and_gap(self):
        t = np.arange(-15,16,dtype=float)
        path = t**3
        v,a,j = motion(path,3)
        self.assertEqual((v[15],a[15],j[15]),(27,0,162))
        path[14] = np.nan
        self.assertTrue(all(np.isnan(z[15]) for z in motion(path,3)))

    def test_match_js(self):
        # A deterministic numerical fixture, without external samples.
        raw = subprocess.check_output(['node','--input-type=module','-e',"""
          import {witness} from './witness.mjs';
          const x=Float32Array.from({length:480*63},(_,i)=>i<480*12?0:((17*i*i+53*i)%1009-504)/512);
          console.log(JSON.stringify(witness(x,[],{kinematics:true}).trajectory));
        """],cwd=Path(__file__).resolve().parents[1])
        rows = json.loads(raw)
        t = np.arange(480*63)
        x = ((17*t*t+53*t)%1009-504)/512.
        x[:480*12] = 0.
        _,_,d = series(x,48000)
        for name,actual in zip("dvaj",(d,*motion(d,3))):
            expected = np.array([row[name] for row in rows],dtype=float)
            np.testing.assert_allclose(actual,expected,atol=1e-9,equal_nan=True)
        np.testing.assert_allclose(d,series(x/2,48000)[2],equal_nan=True)
        self.assertTrue(np.isnan(series(np.zeros(16000),16000)[2]).all())

    def test_lag_sign(self):
        x = np.random.default_rng(0).normal(size=128)
        self.assertAlmostEqual(correlations(np.roll(x,3),x)[0],1)
        self.assertAlmostEqual(correlations(np.roll(x,-3),x)[2],1)

    def test_speed_pairs(self):
        report = speed_matched(np.array([1,1.1,1.5,1.1]),np.arange(4.),
                               np.array([7,6,5,4.]),np.array([0,0,0,1]),.1)
        self.assertEqual(report['pairs'],1)
        self.assertEqual(report['smallerWins'],1)


if __name__ == '__main__':
    unittest.main()
