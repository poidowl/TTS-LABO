import unittest

from small_steps import shift, settings
from test_sieve import utterance


class SmallSteps(unittest.TestCase):
    def setUp(self):
        x = bytearray(utterance())
        for j in range(8):
            x[16+132*20+4*j+2] += 12
        self.data = bytes(x)
        self.trace = {"selected":[dict(output=[a,b], frames=[a,b], source=i)
                                  for i,(a,b) in enumerate([(0,20),(20,21),(21,64)])]}

    def test_one_loud_frame_two_joins(self):
        y, info = shift(self.data, self.trace, dict(mode="seam"))
        self.assertEqual(info["frames"],[20])
        self.assertEqual(info["bytes"],8)
        self.assertEqual(len(info["joins"]),2)
        for j in info["joins"]:
            self.assertLess(abs(j["after_db"]),abs(j["jump_db"]))
        self.assertTrue(all(a-b in (0,1) for a,b in zip(self.data,y)))

    def test_no_intervention(self):
        for unit in self.trace["selected"]:
            unit["source"] = 1
        self.assertEqual(shift(self.data,self.trace,dict(mode="seam"))[0],self.data)
        self.assertEqual(shift(self.data,self.trace,dict(mode="control"))[0],self.data)
        del self.trace["selected"][1]["source"]
        y, info = shift(self.data,self.trace,dict(mode="seam"))
        self.assertEqual(y,self.data)
        self.assertEqual(info["unverified"],2)

    def test_band_and_rest(self):
        data = self.data[:16]+bytes(132)+self.data[148:]
        for db in [-0.5,0.5]:
            y, info = shift(data,{},dict(mode="band",db=db,hz=[3300,6500]))
            self.assertEqual(info["frames"],list(range(1,64)))
            for p,(a,b) in enumerate(zip(data,y)):
                if a!=b:
                    self.assertIn((p-16)%132,(22,26))
                    self.assertEqual(b-a,db*2)

    def test_bad_plan(self):
        for cfg in [dict(mode="band",db=1),dict(mode="seam",min_jump_db=0),
                    dict(mode="control",hz=[1,2]),dict(mode="unknown")]:
            with self.assertRaises(ValueError):
                settings(cfg)
