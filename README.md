# TTS-LABO · 声をファイルに、ファイルを声に

## ▶ [マジカルミライを聴く / Hear Magical Mirai](https://poidowl.github.io/TTS-LABO/magical-mirai.html)

**押してから、あなたの一文が声になる。** かなを入力して、その場で48 kHzの声を合成。録音素材もニューラル重みも使いません。  
**Type your own kana and hear it synthesized live at 48 kHz.** No prerecorded voice or neural weights.

**声をどこまで削っても、同じひと言に聞こえる？**  
**How much of a voice can you leave out before the ear notices?**

> Bring your ears. Bring your curiosity. Being human is optional.  
> 耳と好奇心を持ってきてください。ヒトであることは任意です。

日本語の声をニューラル推論なしで作り、聴き比べる研究室。録音から拾った声も、かなから組み立てた声も、同じ `.koe` 形式に書けます。中身は波形ではなく、音の高さや響き、息の強さを刻んだ発声のデータ。書き換えてから、音に戻せます。

A lab for non-neural Japanese speech and listening experiments. Analyze a recording or synthesize a line from kana; both paths can write the same editable `.koe` format. Edit the voice before rendering it back to audio.

```text
録音 / Recording ── 分析 / Analyze ──┐
                                     ├─ .koe ── 編集 / Edit ── 再合成 / Render ── WAV
かな / Kana ─────── 組む / Compose ──┘
```

## まず鳴らす / Listen first

- **ブラウザですぐ / In your browser:** [Astra Solo 02](https://poidowl.github.io/TTS-LABO/) · [春子・小春 / Haruko & Koharu](https://poidowl.github.io/TTS-LABO/haruko_voice_studio.html)。インストールなしの `main` 側デモ / No install; demos from `main`.
- **声色をファイルに焼く / Bake a voice into a file:** [Summit Bake 02 ↗](https://github.com/poidowl/TTS-LABO/tree/63e868493b84eabe2100bfb9f2ea10d3a38816ac/concepts/astra/summit-bake)（実験ブランチ / experiment branch）。
- **録音を再合成して聴く / Reconstruct a recording:** [WTW 02 · 本物はどれだ？](concepts/astra/wtw-duel/README.md)。自分のWAVで原音・WORLD・2種類のKOE1をブラインド比較 / Use your own WAV to compare the source, WORLD, and two KOE1 implementations blind.

## Summit Bake 02 · 48 kHzの声色を持ち運ぶ

Miraiの試聴版で使った声色の調整を `.koe` の値に焼き込み、**再生側はMiraiのプリセットもお手本の録音も持たずに鳴らす**。録音データや学習済み音声モデルは不要。元と同じ波形を復元するのではなく、別の固定プレイヤーでどこまでその声の感じが残るかを見る実験です。

Bake the auditioned Mirai settings into `.koe`, then render at 48 kHz with a fixed player that needs neither a Mirai preset nor a guide recording. This is an approximation, not bit-identical replay of the original rendering.

<details>
<summary>同じ一文を手元で鳴らす / Render one line locally</summary>

Node.js 18+。GitHubの `Summit` ブランチを、確認したコミットで別ディレクトリにクローンします。公開ブラウザデモはこの実験版ではありません。

```sh
git clone --branch Summit https://github.com/poidowl/TTS-LABO.git tts-lab-summit
git -C tts-lab-summit checkout --detach 63e868493b84eabe2100bfb9f2ea10d3a38816ac
cd tts-lab-summit/concepts/astra/summit-bake
node demo.mjs say 'まだかな、もういいよ。' voice.koe
node demo.mjs play voice.koe voice.wav
```

`play` に渡すのは `voice.koe` だけ。`voice.wav` を聴いてください。既存ファイルは上書きしません。

</details>

## 研究する / Explore the lab

| 何を見たい？ / Question | 入口 / Start here |
| --- | --- |
| 声の何をファイルに残す？ / What goes into a voice file? | [KOE1 仕様と声レンダラ / Codec & renderer](concepts/koe/README.md)。10 msあたり52バイトのフレーム。 |
| 録音のどこが変わって聞こえる？ / What changes on reconstruction? | [WTW 02](concepts/astra/wtw-duel/README.md)。原音を当てられるかと、どの音が好きかは別の問い。単一録音の探索実験で、優劣の一般化はしない。 |
| 声の動作はどう書く？ / How do we describe a gesture? | [KoeScript / Air Tracer](concepts/koe-script/README.md) · [時間変化を記述する / koe-meta](concepts/koe-meta/README.md) |
| 何を測り、何を耳に任せる？ / What should we measure? | [研究案内 / Research map](concepts/astra/RESEARCH.md) · [MIMI](src/mimi_audit.mjs) · [帯域同期 / Link](src/cross_band_link.mjs)。測定は聴く箇所を絞る道具。 |

### ローカルで試す / Local quickstart

`main` のルートから、Node.js 18+。春子でひと言作り、短い高域バーストを調べます。

```sh
node cli.mjs -e haruko 'あした、すきなけしきをみにいこう。' -o hello.wav
node cli.mjs --mimi hello.wav
node cli.mjs -e solo02 'あした、すきなけしきをみにいこう。' -o hello_astra.wav
```

春子は純JS・48 kHz、Solo 02はRust/Wasm・24 kHzの別経路です。どちらもニューラル音声モデルを使いません。MIMIが合格でも、耳に気になる音が残ることはあります。

[CLIと計測の使い方 / Carbon v0.4.1 notes](https://github.com/poidowl/TTS-LABO/blob/4858aa49134c2ff8e864eea35fd7e33b585df9e3/README.md)（旧READMEの詳細 / archived detail）

### 出典と再現 / Sources & reproducibility

[先行研究の年表 / Prior art](TREASURES.md) · [技術開示 / Technical disclosure](DEFENSIVE_PUBLICATION.md) · [引用 / Citation](CITATION.cff) · [運用ルール / Guardrails](GUARDRAILS.md)。再現・引用時は使ったコミットを記録してください。

Code: [MIT License](LICENSE).
