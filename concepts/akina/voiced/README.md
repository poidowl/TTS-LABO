# Voiced phrase endings / ぬくみの語尾

Experimental single-phrase dialect, separate from the 0.14 whisper grammar.
Use Node 22+ with a local copy of Nice_boat_period at 108a3a6.
The adapter checks the SHA-256 before executing the pinned host code in memory.
It uses the built-in voice and writes fresh FS01 and WAV files.

```sh
node --test turn.test.mjs
node run.mjs /path/to/mini_bunshinkyoku/src/kuda/akina.cjs invite.akina /tmp/invite
```

SETTLE はいったん着地、INVITE は相手の返事を待つ語尾を狙う。
最後の二モーラの有声部分で音高を動かす。意味の聞こえ方は未検証。
各命令は一度、強さは 0〜1（省略時は 1）。短すぎる区間はそのまま。

To isolate the dip, replace both instructions with INTENT INVITE 0.896.
Both paths finish at +4.48 semitones relative to the original final
voiced row. Compare with no instructions for the original contour.
These are authored hypotheses. No reference recording or learned profile
is used. The demonstration uses the lab WAV writer with no per-line gain.

## AKINA VOICED 2 · High-band motion / 高域のたなびき

Use the built-in voice in Nice_boat_period at bd06fe1 (R8b).
The adapter pins the exact host file by SHA-256. It retains the host decoder,
level control and room floor. Use the R8b decoder for these private
132-byte rows (24 atoms and 36 residual bands). The standard 52-byte
FS01 player cannot read them even though the magic is identical.

```sh
export AKINA_R8_HOST=/path/to/mini_bunshinkyoku/src/kuda/akina.cjs
node --test turn.test.mjs wisp.test.mjs
node run.mjs "$AKINA_R8_HOST" wisp.akina /tmp/wisp
```

Write one kana phrase. SETTLE and INVITE remain available.
Each WISP multiplier ranges from 0 to 2 and defaults to 1.
Optional AT 6 or AT 6-8 selects inclusive one-based mora indices.
Ranges for the same axis must be disjoint.

| Axis | Controls within the voiced non-nasal high-band contribution |
|---|---|
| RISE | Upward sweep with vowel progress |
| SWAY | Oscillatory motion and spectral ripples |
| COUPLE | Jaw opening and tongue frontness contributions estimated from F1 and F2 |
| PRESENCE | Amplitude of the entire added component |

WISP PRESENCE 0 removes this contribution while preserving the underlying
tract calculation. Controls act before per-row normalization and atom
selection. Output gain and renderer state can affect other frequencies
and surrounding samples. Tail attenuation stays active.

無指定で配信版の内蔵音声。AT はモーラ番号を指定する。
同じ譜面のまま各行を外して比較できる。比較音源の聴感評価は未実施。
