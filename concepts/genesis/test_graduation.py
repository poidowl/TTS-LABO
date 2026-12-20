from pathlib import Path
import tempfile
import unittest

from graduation import build, run
from independent import synth, manual


class Fixture:
    @staticmethod
    def grid(line):
        yield ("n", "e"), 8, 23, None

    @staticmethod
    def pilot_guide(line):
        return synth(manual("ね"),31*480)

    @staticmethod
    def compile_line(bank,line,trace,guide):
        if not bank:
            return guide,0,1
        trace.append(dict(source=42,frames=[0,15],output=[8,23]))
        a,b = 16+8*132,16+23*132
        return guide[:a]+bank[a:b]+guide[b:],1,1


def prepare(_):
    return Fixture,synth(manual("な"),31*480),[["ね","n","e",.04,.11,5.1,0,1]],Fixture.pilot_guide(None)


class GraduationTest(unittest.TestCase):
    def test_manual(self):
        self.assertEqual(manual("きょーっ")[0][0],("ky","o"))
        with self.assertRaises(ValueError):
            manual("漢字")
        with self.assertRaises(ValueError):
            synth(manual("ね"),480)
        self.assertEqual(build("solo","ね",None)[0],build("solo","ね",prepare(None))[0])

    def test_parallel(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)
            report=run([("test","<x>","ね")],path,3,prepare,lambda _: ("",""))
            self.assertEqual(report["errors"],0)
            t=report["rows"][0]["trials"]
            self.assertEqual(len(t),7)
            self.assertEqual(t["base"]["bank_frames"],15)
            self.assertEqual(t["no_bank"]["bank_frames"],0)
            self.assertFalse(t["no_bank"]["same_score"])
            self.assertTrue(t["no_fill"]["same_score"])
            self.assertEqual(t["solo"]["asr"]["cer"],1)
            self.assertNotIn("<x>",(path/"index.html").read_text())

    def test_isolation(self):
        with tempfile.TemporaryDirectory() as tmp:
            def fail(_):
                raise RuntimeError("unavailable")
            report=run([("test","ね","ね")],Path(tmp),2,fail,fail)
            t=report["rows"][0]["trials"]
            self.assertEqual(report["errors"],2)
            self.assertIn("asr_error",t["solo"])
            self.assertNotIn("asr",t["solo"])
            self.assertTrue((Path(tmp)/"0/solo.wav").exists())

    def test_pitch_and_clock_do_not_mutate_query(self):
        ctx=prepare(None)
        for mode in ("flat","clock"):
            build(mode,"ね",ctx)
        self.assertEqual(ctx[2],prepare(None)[2])
