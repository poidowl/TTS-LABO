# `koe-script v0.6.1` — `.koe` 空間の縦横分解 × 藤崎韻律 × 声のCSS × 声レンダラ

外部音声データ **0 KB**・学習済み重み **0 KB**・依存パッケージ **ゼロ** の完全クリーンルーム純 JavaScript 実装です。
波形を一切保持しない 52 B / 10 ms（5.2 KB/s）の聴覚参照声空間 **`KOE1`** の上で、人間らしい自然な声の軌跡を描き起こします。

## v0.6.0 の主な進化（脱チップチューン）

1. **`.koe` 空間の縦横分解（`src/koe_resolver.mjs`）**
   - **縦方向（9次 ERB-DCT 声道多様体＋自然な高域ロールオフ）**: 28 帯域 ERB エンベロープを滑らかな低次 DCT-II 基底（`K = 9` モード）へ射影し、声道長シフト（`tract`）を共鳴帯域（3.8 kHz 以下）に限定。LF 声帯音源の自然な高域傾斜を組み込むことで、4〜6 kHz 帯域をピーク比 `-14〜-20 dB` の自然な艶に収めました。
   - **有機的 LF 声帯位相（`lowPhase[8]`）**: Liljencrants-Fant（LF）声帯流微分パルスの解析フーリエ位相を声門開放率 $O_q \in [0.46, 0.84]$ に応じて動的生成し、固定位相特有の電子ブザー感を解消しました。
   - **横方向（2〜12 Hz 調音変調フィルタ＋調音結合）**: DCT モード軌跡を人間の顎・舌の運動帯域（遮断周波数 6.2〜8.6 Hz、変調電力の 93% 以上が 12 Hz 以下）でゼロ位相平滑化し、音素ごとの 12 帯域子音エンベロープと滑らかな調音結合を実現しました。
2. **藤崎モデル（Fujisaki Command-Response Model）による日本語 F0 生成（`src/koe_script.mjs`）**
   - フレーズ指令 $G_p(t) = \alpha^2 t e^{-\alpha t}$ とアクセント指令 $G_a(t) = \min(\gamma, 1 - (1 + \beta t)e^{-\beta t})$ の 2 次臨界減衰フィルタで $\ln F_0(t)$ を連続生成。アクセント核 `'`・疑問上昇 `？`・声の CSS（`swing` / `tail`）が藤崎指令へ直結します。
3. **日本語フロントエンド強化**
   - 日常漢字かな変換（「いい天気ですね」→「いいてんきですね」）、定型挨拶・助詞の読み正規化（「こんにちは」→「こんにちわ」、「私は未来へ」→「わたしわみらいえ」）、母音の無声化（無声子音間の `い/う`・「です/ます/した」、連続無声化回避付き）、語頭・句末伸長を含む自然なモーラ長制御を搭載。
4. **プロダクション品質の堅牢化**
   - `KOE1` ヘッダ厳格検証（`version`、`sampleRate` 4000〜192000、`hopSamples`、30分上限、切り詰め検出、0フレーム無音安全出力）、最終段 $C^1$ 連続ソフトリミッタ、`extract-css` の無音・異常入力ガードを完備。

## クイックスタート

```bash
# 全14テスト＋クリーンルーム監査を実行
node --test test/koescript.test.mjs

# 基準文の音声合成 (.koes / セリフ -> .wav)
node cli.mjs say "おはよう、きょうもいいてんきやね。こんにちは、いい天気ですね。" hello_v06.wav

# スクリプトのレンダリング & キーフレーム検査
node cli.mjs render examples/00_natural_japanese_v06.koes sample_v06.wav
node cli.mjs inspect-kf examples/00_natural_japanese_v06.koes

# WAV <-> KOE1 (52B/10ms) 変換と @voice CSS エキス抽出
node cli.mjs encode sample_v06.wav sample_v06.koe
node cli.mjs decode sample_v06.koe roundtrip.wav
node cli.mjs extract-css sample_v06.wav extracted.css --name sample_voice
```

ブラウザで `studio.html` を開くと、ネットワーク接続不要（完全オフライン）のままリアルタイム編集・再生・スペクトログラム＆藤崎 F0 軌跡確認・`.wav → @voice CSS` エキス抽出を利用できます。
