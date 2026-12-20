import dataclasses
import tempfile
import unittest
from pathlib import Path
import numpy as np
from graduation import run, play
from solo02 import Event, body, resolve, score


class Solo02(unittest.TestCase):
    def test_boundary(self):
        self.assertEqual([f.name for f in dataclasses.fields(Event)],
                         ["symbol","hops","start_hz","end_hz"])
        self.assertEqual([x.symbol for x in resolve("しちつ")],["sh","i","ch","i","ts","u"])
        self.assertEqual([x.symbol for x in resolve("きょ")],["k","y","o"])
        self.assertGreater(resolve("いっしょ")[1].hops,resolve("いしょ")[1].hops)
        with self.assertRaises(ValueError):
            resolve("漢字")

    def test_jet_and_closure(self):
        def rows(s):
            return np.frombuffer(score(s),dtype="u1",offset=16).reshape(-1,132)
        self.assertGreater(rows("す")[12,96:].argmax(),rows("し")[12,96:].argmax())
        self.assertEqual(rows("た")[8:12].max(),0)
        self.assertGreater(rows("た")[12,96:].max(),0)
        self.assertGreater(rows("ら")[8,:96].max(),0)

    def test_full_path(self):
        for s in ("めが","めがくりくりのこ","おしゃべり","こんにちは"):
            b = score(s)
            self.assertEqual(b,body(resolve(s)))
            x = play(b)
            self.assertTrue(np.isfinite(x).all())
            self.assertGreater(np.std(x),.01)
            self.assertEqual(len(x),480*(len(b[16:])//132))

    def test_paired_denominator(self):
        def decode(path):
            if path.parent.name=="0" and path.stem=="solo":
                raise ValueError("unknown")
            return "あ","あ"
        with tempfile.TemporaryDirectory() as d:
            r=run([("train","い","い"),("test","あ","あ")],Path(d),2,
                  decoder=decode,solo02=True)
            self.assertEqual(r["paired"]["all"],dict(scored=1,excluded=1,letters=1,
                                                      edits={"solo":0,"solo02":0}))
