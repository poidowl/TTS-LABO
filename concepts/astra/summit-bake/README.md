# Summit Bake 02

Bake the auditioned Mirai settings from Summit f8d1290 into KOE1 at rate 1.00.
The current magical_mirai preset remains independent. No recorded audio or external weights are needed.

Run from this folder with Node.js. Use fresh output paths.

```sh
node demo.mjs say 'まだかな、もういいよ。' voice.koe
node demo.mjs play voice.koe voice.wav
node --test bake.test.mjs
```

For an existing unprocessed 10 ms KOE1 file, use `node demo.mjs bake input.koe voice.koe` instead of the first command.
Apply once. The player reads only the baked bytes and uses a fixed 48 kHz oscillator and air bank.
Playing through a styled Summit preset again will apply the styling twice.

## 試聴②

F0・有声28帯域・非周期12帯域を編集する。1行52バイトと長さを維持し、有声区間ごとの補正を各時点の倍音位置に合わせて近似する。
位相8欄、attackTilt、shimmer は保持するが、このプレイヤーは参照しない。
発話全体を使うオフライン実験。原版と同じ位相や聴感を保証するものではない。
試聴③用の発振情報は不要。既存のプリセットや配信設定は変更しない。
