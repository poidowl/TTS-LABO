"""No trained recognizers required for normalizer and bookkeeping checks."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import wave
from turns import segment, read_turns
from service_turns import spoken_lines, boundaries
from link_study import matched, report
from link_dialogues import evaluate as evaluate_openings
from dialogue_asr import evaluate, normalize
from default_dialogue import score as compare_defaults


class Readback(unittest.TestCase):
    def test_radio_baseline_scores_from_script_even_when_new_voice_is_first(self):
        selected = [dict(id="1", lines=[dict(text="Is it?"), dict(text="It is.")]),
                    dict(id="2", lines=[dict(text="Go!")])]
        recordings = [dict(file="default-pairs/"+ident+".wav", sha=ident, frames=3)
                      for ident in ["1-b", "1-a", "2-a", "2-b"]]
        heard = [dict(**r, text=t) for r, t in zip(recordings,
                 ["is it it is", "it is", "go", "no"], strict=True)]
        result = compare_defaults(selected, recordings, heard)
        self.assertEqual(result["all"]["words"], 5)
        self.assertEqual(result["all"]["a"]["edits"], 2)
        self.assertEqual(result["all"]["b"]["edits"], 1)
        self.assertEqual(result["omitOnePP"], [-50, 100])
        with self.assertRaises(ValueError):
            compare_defaults(selected, recordings, list(reversed(heard)))

    def test_service_reference(self):
        self.assertEqual(spoken_lines(["Dr. Smith, at 8:50 am, D&O #4."]),
                         ["doctor smith at eight fifty a m d and o number four".split()])
        trace = dict(lines=[dict(text=t) for t in "abcd"],
                     timing=[[["a", "cmu", [["EY1", 110*i, 110*i+90]]]] for i in range(4)])
        self.assertEqual(boundaries(trace)[2], dict(text="c", startMs=220, endMs=310))
        trace["lines"].pop()
        with self.assertRaises(ValueError):
            boundaries(trace)

    def test_word_localization(self):
        a = "find a table".split()
        self.assertEqual(matched(a, "find the table".split()),
                         (["find", "the", "table"], (1, 0, 0)))
        self.assertEqual(matched(a, ["table"]), ([None, None, "table"], (0, 2, 0)))
        self.assertEqual(matched(a, ["find", "a", "a", "table"]), (a, (0, 0, 1)))
        self.assertEqual(matched(["a", "a"], ["a"]), ([None, "a"], (0, 1, 0)))
        rows = [dict(n=3, a=[1,0,0], b=[1,0,0], left=[0,1], right=[1,0])]
        result = report(rows)
        self.assertEqual(result["right"], dict(a=1, b=0, fixed=1, broken=0))
        self.assertEqual(result["left"], dict(a=0, b=1, fixed=0, broken=1))
        self.assertEqual(result["deltaPP"], 0)

    def test_reuse_only_identical_scene_readbacks(self):
        cases = [dict(id="1", spoken="I had a key", moves=[]),
                 dict(id="2", spoken="I need a key", moves=[[3, 20]])]
        visits = [dict(file="link-scenes/"+x+".wav", sha=x) for x in ["1-a","2-b","2-a"]]
        heard = [dict(**v, text=t) for v,t in zip(visits, ["I had the key","I need a key","I need the key"])]
        stats = evaluate_openings(cases, visits, heard)
        self.assertEqual(stats["all"]["winDrawLoss"], [1,1,0])
        self.assertEqual(stats["changed"]["winDrawLoss"], [1,0,0])
        self.assertEqual(stats["all"]["words"], 8)
        self.assertEqual(stats["all"]["a"]["edits"], 2)
        self.assertEqual(stats["all"]["b"]["edits"], 1)
        with self.assertRaises(ValueError):
            evaluate_openings(cases, visits, heard[::-1])
        self.assertIsNone(evaluate_openings(cases[:1], visits[:1], heard[:1])["changed"])

    def test_digits(self):
        self.assertEqual(normalize(["Gate 15.", "7:05", "At 2%.", "$9.99", "25:70"]),
                         [["gate", "fifteen"], ["seven", "oh", "five"], ["at", "two", "percent"],
                          "nine dollars and ninety nine cents".split(), ["25", "70"]])

    def test_turn_split_preserves_every_sample(self):
        turns = [dict(text="Hello!", startMs=4, endMs=10),
                 dict(text="What?", startMs=30, endMs=70)]
        source = bytes(range(240))*32
        with TemporaryDirectory() as d:
            path = Path(d) / "speech.wav"
            with wave.open(str(path), "wb") as out:
                out.setparams((1, 2, 48000, 0, "NONE", "not compressed"))
                out.writeframes(source)
            parts = list(segment(path, turns))
            self.assertEqual(parts[0][1], 960)
            self.assertEqual(source, b"".join(pcm for _, _, pcm in parts))
            heard = []
            def inspect(f):
                with wave.open(str(f), "rb") as wav:
                    heard.append(wav.readframes(wav.getnframes()))
                return "yes"
            self.assertEqual(len(read_turns(path, turns, inspect)), 2)
            self.assertEqual(b"".join(heard), source)
            with self.assertRaises(ValueError):
                list(segment(path, turns[::-1]))

    def test_transcript(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            path = root / "manifest.json"
            item = dict(id="a", text="At 2%.", spoken="At two percent",
                        plain="a.wav", acted="b.wav")
            path.write_text(json.dumps([item]))
            for name in ("a.wav", "b.wav"):
                (root / name).touch()
            result = evaluate(path, lambda f: "At 2%." if f.name == "a.wav" else "At 3%.")
            self.assertEqual(result["aggregate"]["words"], 3)
            self.assertEqual(result["aggregate"]["plain"]["edits"], 2)
            self.assertEqual(result["expanded"]["plain"]["edits"], 0)
            self.assertEqual(result["expanded"]["acted"]["edits"], 1)
            path.write_text(json.dumps([item, item]))
            with self.assertRaises(ValueError):
                evaluate(path, lambda _: "no")


if __name__ == "__main__":
    unittest.main()
