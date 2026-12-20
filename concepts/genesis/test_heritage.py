import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest

import numpy as np

from heritage import certain_deletions, study
from institute import Context, run
from research_data import write_wav
from studies import asr
from test_sieve import utterance


class HeritageTest(unittest.TestCase):
    def test_ambiguous_alignment(self):
        self.assertEqual(certain_deletions("ああね", "あね"), set())
        self.assertEqual(certain_deletions("あのね", "あね"), {1})
        self.assertEqual(certain_deletions("あのね", ""), {0,1,2})

    def test_parallel(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            code = utterance()
            (root/"voice.koe").write_bytes(code)
            write_wav(root/"voice.wav", .2*np.sin(np.arange(64*480)*.03), 48000)
            spans = [[0,20], [20,40], [40,64]]
            trace = dict(moras=3, fallback=0, selected=[dict(output=s) for s in spans])
            (root/"trace.json").write_text(json.dumps(trace))
            ctx = Context([dict(id=0, clip=root, reading="きょうね", asr="きょね", split="test")], None)
            args = SimpleNamespace(jobs=3, waves=1, model=None)
            methods = dict(ears=study, hikkoshi=study, kuda=study, asr=asr)
            records = run(ctx, root, args, methods, [dict(method=m) for m in methods])
            self.assertTrue(all("error" not in r for r in records), records)
            self.assertIn("F91", ctx.complete["r1-1"]["features"][0])
            for num, allowed in [(2, {2}), (3, {0,1})]:
                folder = root/f"r1-{num}"/"0"
                other = (folder/"candidate.koe").read_bytes()
                self.assertEqual(other[:16], code[:16])
                self.assertEqual(len(code), len(other))
                changes = [j%132 for j,(a,b) in enumerate(zip(code[16:],other[16:])) if a!=b]
                self.assertTrue(changes)
                self.assertTrue(all(j<96 and j%4 in allowed for j in changes))
            clip = ctx.complete["r1-4"]["excerpts"][0]
            self.assertEqual((clip["mora"],clip["frames"]), ("う",[20,40]))
            self.assertTrue((root/"r1-4"/clip["file"]).is_file())
            self.assertIn("drop-0-2.wav", (root/"index.html").read_text())
            self.assertEqual((root/"voice.koe").read_bytes(), code)
            (root/"zero").mkdir()
            result = study(ctx, dict(method="kuda",strength=0), root/"zero")
            self.assertEqual(result["summary"]["changed"],0)
            with self.assertRaises(ValueError):
                study(ctx, dict(method="kuda",strength=2), root)


if __name__ == "__main__":
    unittest.main()
