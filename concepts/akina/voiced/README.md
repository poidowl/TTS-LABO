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
