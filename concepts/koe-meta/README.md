# `koe-meta v0.6.0` — 自己記述型 `.koe` メタリゾルバ & 声レンダラ

**「`.wav 👉️ .koe (KOE1) 👉️ .wav` の出口だけ決め打ちにして、何をもって声（`.koe`）とするかは `.koe` 自身に書いて持ち歩く」**

純 JavaScript・依存ゼロ・外部録音データ 0 KB の完全クリーンルーム実装です。

## クイックスタート

```bash
# 全10スイートのテスト＋クリーンルーム監査を実行
node --test test/meta_koe.test.mjs

# 1. 感情2軸 (nemuke, tere) の自己記述 .koe を .wav へレンダリング
node cli.mjs render examples/01_sleepy_shy_ontology.koe sleepy.wav

# CLI から独自軸をライブ上書きしてレンダリング (--set)
node cli.mjs render examples/01_sleepy_shy_ontology.koe very_shy.wav --set tere=0.95 --override-all

# 2. 音声学者の直接フォルマント音場 (erb(f) / air(f)) を .wav へレンダリング
node cli.mjs render examples/02_formant_phonetician.koe vowels.wav

# 3. 自己記述スキーマと基底還元トレースを JSON で検査
node cli.mjs inspect examples/04_spatial_anger_game.koe

# 4. 固定基底契約: .wav <=> KOE1 (52 Bytes / 10 ms) <=> .wav
node cli.mjs encode vowels.wav vowels_bedrock.koe
node cli.mjs decode vowels_bedrock.koe vowels_roundtrip.wav

# 5. 任意の .wav から「声のCSS (@voice)」約220Bだけをエキス抽出 (波形保持 0 B)
node cli.mjs extract-css vowels.wav my_voice.css --name formant_voice
```

ブラウザで `studio.html` を直接開くと、オフラインのまま `@axes` 編集に応じた自動スライダ生成・基底 `KOE1` スペクトログラム・`.wav ⇔ KOE1 ⇔ .wav` 往復検証・`@voice CSS` エキス抽出をすべて操作できます。
