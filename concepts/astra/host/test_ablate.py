"""Synthetic controls for the pass 11 interventions."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import ablate
from example import example


class Controls(unittest.TestCase):
    def test_drift_fails_closed(self):
        source = (ablate.HERE / 'sweet11.rs').read_text(encoding='utf-8')
        for bad in ('', source * 2, source.replace('vowels(rows,', 'changed(rows,')):
            with self.assertRaises(ValueError):
                ablate.instrument(bad)

    def test_scoring_contract(self):
        before = bytearray(16 + 52 * 2)
        before[16] = 1
        for i in range(len(before)):
            after = before.copy()
            after[i] ^= 1
            if 20 <= i < 48:
                self.assertEqual(ablate.difference(before, after), 1)
            else:
                with self.assertRaises(ValueError):
                    ablate.difference(before, after)

    def test_reject_legacy_or_empty_score_events(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'score'
            example(path)
            for s in ('', '0.1 0.1 0.45 Cv None a false true\n'):
                (path / 'events.tsv').write_text(s, encoding='utf-8')
                with self.assertRaisesRegex(ValueError, 'ten-column'):
                    ablate.compare(None, path, path / 'out')
                self.assertFalse((path / 'out').exists())

    @unittest.skipUnless(shutil.which('rustc'), 'Rust required for integration test')
    def test_baseline_and_isolation(self):
        with tempfile.TemporaryDirectory() as folder, ablate.runner() as runner:
            work = Path(folder)
            source = work / 'input'
            example(source)
            orig = work / ('reference.exe' if os.name == 'nt' else 'reference')
            subprocess.run(['rustc', '--edition=2021', '-O', 'lab.rs', '-o', orig],
                           cwd=ablate.HERE, check=True)
            env = {k: v for k, v in os.environ.items() if not k.startswith('KOE_SWEET')}
            paths = [source / k for k in ablate.INPUTS]
            expected = work / 'expected.koe'
            subprocess.run([orig, *paths, expected], env=env, check=True)
            dest = work / 'out'
            with patch.dict(os.environ, {'KOE_SWEET11': '0', 'LAB_NO_TONE': '1'}):
                counts = ablate.compare(runner, source, dest)
            self.assertEqual((dest / 'full.koe').read_bytes(), expected.read_bytes())
            self.assertTrue(all(0 < n <= 70 for n in counts.values()))
            self.assertNotEqual((dest / 'no_h6.koe').read_bytes(),
                                (dest / 'no_tone.koe').read_bytes())
            with self.assertRaises(FileExistsError):
                ablate.compare(runner, source, dest)
            self.assertEqual((dest / 'full.koe').read_bytes(), expected.read_bytes())


if __name__ == '__main__':
    unittest.main()
