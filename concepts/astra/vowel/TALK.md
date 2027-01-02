# Talk 02 · 「あ」の音色と息

Only sample_all_talk.wav was used as a recording. The existing A005 resolver
and renderer keep their historical API names. The new opt-in preset needs no
recording, weights or format change at runtime.

```js
import {resolveTalkA, renderAngel} from './parrot-a.mjs'
const koe = resolveTalkA('あした、またあおう。') // soft, KOE1 v2
const wav = renderAngel(koe)
```

Only voiced steady a-to-a vowel events change. The half-strength Vowel 01
curve plus a 9 dB air shelf is the conservative preset. Pass {}, 'bright'
as arguments two and three for 0.75 strength, a 14 dB peak at 4100 Hz
(sigma 900 Hz) and a 15 dB air shelf. The shelf ramps from 2500 to 5500 Hz.
These are parameter gains before quantization. The renderer is unchanged.

## Reproduce from this directory

Use Node 24, Python with NumPy and SciPy, and the original local recording.
Start with an unused directory. Keep the listening page and audio private.

```sh
node test.mjs
src=/path/to/sample_all_talk.wav
python talk.py "$src" private-talk
python context.py "$src" private-talk
python sweep.py "$src" private-talk
python listen_talk.py "$src" private-talk
node build.mjs private-talk
```

For synthesis alone, create the output directory and run only the build.
Open talk.html for shuffled kana trials or listen.html for the private comparison.
The latter pads the edges with silence where needed and plays at original gain.

## Full-context results

Twelve LPC-selected /a/-like candidates from Vowel 01 have no verified phonetic
labels. For each 100 ms core, replace the 28 voiced bands and 12 air bands with
the middle of synthesized あ, matching voiced band power. Keep pitch, phase
and surrounding frames. Render the entire KOE file. Compare five band levels
from 150 to 10500 Hz in 10 ms frames, removing each frame's mean dB difference
and excluding reference bands at or below −80 dBFS. Average absolute error
within each core, then average cores. REF counts high-frequency excess peaks
from MIMI within [−20, +120) ms of each start across all twelve sites.

| Condition | First six dB | Last six dB | REF |
| --- | ---: | ---: | ---: |
| Unedited round trip | 1.29 | 1.06 | 5 |
| Stock vowel and air | 5.61 | 4.64 | 5 |
| Vowel 01 half and stock air | 6.08 | 4.89 | 5 |
| Bright vowel and stock air | 4.76 | 4.28 | 9 |
| Bright with shelf | 3.57 | 3.02 | 9 |
| Soft with shelf | 4.85 | 3.72 | 5 |

The initial shape and shelf scans used the first six. Soft was chosen after
examining all twelve in the follow-up sweep. Both groups are exploratory.
Soft improved 11/12 against stock with the same five REF peak times.
At 41.80 s stock scored 2.03, soft 2.14 and bright 4.46 dB. Check the vowel
identity and transition there before generalizing. REF peaks are flags for
listening. These tests cannot establish preference or full-sentence quality.

録音のうち計1.2秒の音色と息だけを交換した実験。控えめ版は従来と同じ位置で
高域の突出が5件。明るめ版は平均誤差が小さい一方で9件。41.80秒は両方とも
悪化した。12区間すべてを調整に使ったので、別の発話での再現性は未確認。
