# Summit Formal 01 — Bake 02 WAV layout

「譜面の末尾まで、WAVの長さがずれない」を最初の題材にする。
対象は [Summit Bake 02](../summit-bake/) の固定48 kHz・モノラル16-bit PCM出力。
一般のWAVや、配信で使う音声エンジンの仕様ではない。

- **Leanで証明:** 10 msの1行は480サンプル、PCMで960バイト。
  長さの模型では各行が隙間なく続き、最後の行の終端がファイル終端になる。
  `data` の中身は `960 × 行数` バイト、RIFFサイズはファイル長−8。
  RIFFサイズ欄が32 bitに収まる行数の上限も証明する。
- **Nodeで照合:** 既存の `demo.mjs play` を実行し、複数の入力レート・行数で
  WAVヘッダと実ファイル長を比較する。プレイヤーは最後の行も丸ごと出すため、
  入力ヘッダの元サンプル数が1サンプル短いケースでも出力は切り詰めない。
  空・途中切れ・10 ms以外の入力はWAVを出さず拒否することも確認する。

```sh
# このディレクトリで実行（Lean 4.19.0、Node.js）
lean WavLayout.lean
node --test wav-layout.test.mjs
```

証明が扱うのは自然数上の**レイアウト模型**。JSが全入力でその模型に従うことは未証明で、
実装との接点は上記のテスト。32 bitに収まることはメモリ確保の成功を意味しない。
波形の値・丸め・クリップ・音質・知覚は対象外。レンダラーは変更していない。

The Lean theorems establish properties of the layout model. The Node tests exercise
the actual Bake 02 CLI on concrete fixtures; they do not prove JavaScript refinement
or anything about sample values or perceived quality.
