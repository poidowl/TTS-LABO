import unittest
from paired import alignment, scores, words


class ReadbackTest(unittest.TestCase):
    def test_digits_are_not_dropped(self):
        self.assertEqual(words("WE’RE at gate 15!"), ["we're", "at", "gate", "15"])
        self.assertEqual(alignment(words("15 or fifty"), words("15 or 50")), (1, 0, 0))

    def test_alignment(self):
        self.assertEqual(alignment([], ["no"]), (0, 0, 1))
        self.assertEqual(alignment(["no"], []), (0, 1, 0))
        self.assertEqual(alignment(["yes", "please"], ["no", "please", "thanks"]), (1, 0, 1))

    def test_report_keeps_runaways(self):
        r = scores([dict(n=2, a=(0,0,11), b=(1,0,0)),
                    dict(n=4, a=(0,0,0), b=(1,0,0)), dict(n=4,a=(0,0,0),b=(0,0,0))])
        self.assertEqual(r["winDrawLoss"], [1,1,1])
        self.assertEqual(r["a"]["wer"], 110)
        self.assertEqual(r["a"]["capped"], 2)
        self.assertEqual(r["b"]["capped"], 2)
        self.assertEqual(r["deltaPP"], -90)


if __name__ == "__main__":
    unittest.main()
