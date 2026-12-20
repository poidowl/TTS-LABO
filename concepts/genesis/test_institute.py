import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np

from institute import Context, run, derive
from research_data import corpus, write_wav
from studies import align, asr, probe, resonance


class ResearchTest(unittest.TestCase):
    def test_edits(self):
        self.assertEqual(align("あのね", "あね"), [(1, "del", "")])
        self.assertEqual(align("あのね", "あのに"), [(2, "sub", "に")])
        self.assertEqual(align("あの", "あのね"), [(2, "ins", "ね")])

    def test_new_meter_and_followup(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            rows = []
            for i, text in enumerate(["あのね", "あのさ", "あのひ"]):
                clip = root/str(i)
                clip.mkdir()
                write_wav(clip/"voice.wav", np.sin(np.arange(8000)*(i+1)*0.12)*0.2, 16000)
                rows.append(dict(split="train", reading=text, asr=text.replace("の","") if i<2 else text))
            (root/"corpus.json").write_text(json.dumps(rows))
            ctx = Context(corpus(root), None)
            follow = [dict(method="derive", sources=["r1-1","r1-2"], expr="probe+cer",
                           against="deleted", question="追試")]
            args = SimpleNamespace(jobs=2, waves=2, endpoint="", model="mock")
            with patch("institute.chat", return_value=follow):
                run(ctx, root, args, dict(probe=probe, asr=asr, derive=derive),
                    [dict(method="asr", context=0), dict(method="probe", expr="zcr+high"),
                     dict(method="probe", expr="open('x')")])
            self.assertEqual(ctx.complete["r1-1"]["hotspots"][0]["total"], 3)
            self.assertEqual(ctx.complete["r1-1"]["hotspots"][0]["errors"], 2)
            self.assertNotIn("r1-3", ctx.complete)
            self.assertEqual(ctx.complete["r2-1"]["summary"]["n"], 3)

    def test_resonance_reduces_known_tilt(self):
        class Renderer:
            @staticmethod
            def unpack(data):
                return np.frombuffer(data, "u1", offset=16).reshape(-1,132)

            @staticmethod
            def play(data):
                values = Renderer.unpack(data)[0, 2:12:4].astype(float)
                t = np.arange(12000)/48000
                return sum(0.05*10**((v-150)/40)*np.sin(2*np.pi*f*t)
                           for v, f in zip(values, (500, 1400, 3500)))

        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            rows = []
            frame = np.zeros(132, dtype="u1")
            frame[:12].reshape(3,4)[:,:2] = np.array([2000,5600,14000],"<u2").view("u1").reshape(3,2)
            frame[2:12:4] = 150
            base = bytes(16)+frame.tobytes()
            frame[2:12:4] = [144,150,156]
            teacher = bytes(16)+frame.tobytes()
            for i, split in enumerate(["train","test"]):
                clip = root/str(i)
                clip.mkdir()
                (clip/"voice.koe").write_bytes(b"FS01"+base[4:])
                write_wav(clip/"voice.wav", Renderer.play(base), 48000)
                write_wav(clip/"teacher.wav", Renderer.play(teacher), 48000)
                rows.append(dict(split=split, clip=clip))
            out = root/"trial"
            out.mkdir()
            with patch.dict("sys.modules", say=SimpleNamespace(mx=Renderer)):
                result = resonance(Context(rows, None), dict(bands=[200,800,2000,5000]), out)
            stats = result["summary"]
            self.assertLess(stats["test_after_db"], stats["test_before_db"])


if __name__ == "__main__":
    unittest.main()
