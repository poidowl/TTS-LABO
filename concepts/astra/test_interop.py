"""Exercise both KOE1 v1 directions with a synthetic fixture and no user recordings."""

import subprocess
import tempfile
import unittest
from pathlib import Path

import numpy as np
from scipy.io.wavfile import write

from analysis import encode
from astra import decode


ROOT = Path(__file__).resolve().parent
JS = """
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {encodeWavToKoe, renderKoeToWav} from '../koe/src/koe_codec.mjs'
import {decodeRiffWav, encodeRiffWav16} from '../koe/src/wav_io.mjs'

const [wav, pyKoe, jsKoe, jsWav] = process.argv.slice(1)
const {pcm, sr} = decodeRiffWav(fs.readFileSync(wav))
fs.writeFileSync(jsKoe, encodeWavToKoe(pcm, sr))
const out = renderKoeToWav(fs.readFileSync(pyKoe))
assert.equal(out.meta.version, 1)
assert.equal(out.sr, sr)
assert.equal(out.pcm.length, pcm.length)
assert.ok(out.pcm.every(Number.isFinite))
fs.writeFileSync(jsWav, encodeRiffWav16(out.pcm, sr))
"""


class Interop(unittest.TestCase):
    def test_v1_both_directions(self):
        from scipy.io.wavfile import read

        with tempfile.TemporaryDirectory() as tmp:
            source, py_koe, js_koe, js_wav = [
                Path(tmp) / name for name in ("tone.wav", "py.koe", "js.koe", "js.wav")
            ]
            # A partial final frame catches silent truncation and extra padding.
            rate = 24000
            t = np.arange(24037) / rate
            x = 5500 * np.sin(2 * np.pi * 250 * t)
            x[:2400] = 0
            x[-4800:] = np.random.default_rng(12).normal(size=4800) * 900
            write(source, rate, x.astype("<i2"))
            py_koe.write_bytes(encode(source))
            subprocess.run(
                [
                    "node",
                    "--input-type=module",
                    "-e",
                    JS,
                    source,
                    py_koe,
                    js_koe,
                    js_wav,
                ],
                cwd=ROOT,
                check=True,
                timeout=30,
            )
            for p in (py_koe, js_koe):
                self.assertEqual(p.read_bytes()[:6], b"KOE1\x01\x00")
                self.assertEqual(p.stat().st_size, 16 + 52 * 101)
            for label, (sr, audio) in (
                ("JS to Python", decode(js_koe)),
                ("Python to JS", read(js_wav)),
            ):
                with self.subTest(direction=label):
                    self.assertEqual((sr, audio.shape), (rate, x.shape))
                    middle = audio[4800:16800].astype(float)
                    self.assertGreater(middle.std(), 500)
                    peak = np.abs(
                        np.fft.rfft(middle * np.hanning(len(middle)))
                    ).argmax()
                    self.assertAlmostEqual(peak * rate / len(middle), 250, delta=5)
                    self.assertGreater(audio[-3600:].astype(float).std(), 50)


if __name__ == "__main__":
    unittest.main()
