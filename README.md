# TTS研究所 (`tts-lab`) — キメラ初号機 & FFTゼロ1次元10軸フィルター

> **ラボの基本方針：まず道具をつくり、その道具で声を見る**
> ラボで集めるのは「声の数値化」と「そのための道具」。
>
> 1. 声をいじる前に、見たいものを測る道具をつくる（依存ゼロ・純JS）。
> 2. 新しい道具は、まず理想に近いサンプルにかけて、物差しとして効くか確かめる。
> 3. それから試験中のTTSにかけ、理想に近いサンプルの幅からはみ出た所を「至らん所の候補」として挙げる。
> 4. 道具の癖や測れへんもの（例：粗い音程の刻み、サンプリングレートの影響）は一緒に書いておく。
> 5. 数字は候補を絞るだけ。最後に決めるのは P の耳。

> **FFTの20ミリ秒紙芝居（スペクトログラム）に逃げず、たった1次元の時間波形から「微細幾何」と「収支・履歴」を直接測り、異種パーツ交配と耳で声を鍛えるゼロ依存・純JavaScript音声合成ラボ。**

外部 npm 依存 **ゼロ**・学習済み重み **ゼロ**・録音波形 **ゼロ**・声門正弦波／LUT **ゼロ**。Node.js (v18+) とブラウザ（GitHub Pages 単一 `index.html`）の両方でそのまま動きます。

## すぐ鳴らす・試す

### ブラウザ試聴ベンチ（インストール不要・単一HTML）
リポジトリ直下の [`index.html`](./index.html) をブラウザで開く（または GitHub Pages を有効化する）と、**キメラ初号機（Unit-01）** と親エンジン3種（`tokiko Astra`・`引越 kawaii`・`草薙 toiki`）のリアルタイム合成・1タップ聴き比べ・ブラインド耳ジャッジ・1次元10軸スコープがそのまま動きます。

### CLI（Node.js 18+ / `npm install` 不要）

```bash
# 1) キメラ初号機で合成＋10軸合致度プロファイル表示＋WAV書き出し
node cli.mjs "わたし、にほんご、ちょっとしゃべれます" -o out/chimera01.wav

# 2) キメラ初号機 vs 親3エンジンの4系統ベンチマーク一斉比較
npm run bench

# 3) 手持ちの任意WAVファイルをFFTゼロ1次元10軸フィルターで検査
node cli.mjs --inspect out/chimera01.wav

# 4) テストスイート実行 & GitHub Pages用 index.html 再ビルド
npm test
npm run build:studio
```

## キメラ初号機（Chimera Unit-01）の88.2 kHz直結構造

内部散乱クロックがともに `88.2 kHz`（調音フレーム `5 ms`）で一致している `hikkoshi` と `tokiko-Astra` に `kusanagi` の整音・息床を融合しています。

1. **心臓（`hikkoshi` 単一ノイズ QKV転置アテンション ＋ 二層口腔リザーバ $Q_o$）**: 出力波形テーブルを一切持たず、1本のホワイトノイズ流から質量保存移送（$\sum_m a_{n\to m} = 1$）で声門流と閉鎖蓄圧バースト・レイノルズ歯擦乱流を創発。138 Hz 胸郭共鳴と 3段粘膜分散（480 / 1750 / 3600 Hz）を声道入口手前に配置。
2. **身体（`tokiko-Astra` 4分岐ケリー・ロックバウム声道管）**: 主声道 `M=31`・鼻道 `MN=23`・鼻道接続閉端副鼻腔 `MS=10`（`sinOnNasal`）・梨状窩 `MP=5`・喉頭管カラー `epiLen=5`・受動RC軟組織壁と、50/92 ms の流麗グライド＆ `softHandoff`。
3. **呼吸と記憶（`kusanagi` 脱・後段AGC ＋ 有限肺ドローダウン ＋ 78 ms 粘弾性慣性遅れ ＋ 読点息床 `pau_iki`）**: 後段スライディングAGCを撤廃し、声帯ピッチ張力に対して共鳴音圧が遅れて膨らむ生身のヒステリシスループと自然な一息の減衰を再現。

## FFTゼロ・1次元時間波形「10軸フィルター」と実音スイートスポット窓

単一の100点満点スコアによる Goodhart 崩壊を防ぐため、PD/CC0 日本語実音（小倉百人一首・ごん狐・赤い蝋燭と人魚・眼鏡、24 kHz）の実測パーセンタイル `[P15, P50, P85]` を半値幅ガウス窓（`P50 = 100%`、`P15/P85 = 50%`）とした合致度ベクトルで評価します。

| 群 | 軸ID | 1次元時間領域での計測（FFTゼロ） | PD実音 `[P15, P50, P85]` |
| :--- | :--- | :--- | :--- |
| **第1群：微細幾何** | `dSkew` | 1階差分 $\Delta x$ の時間反転歪度 $\lvert\mathbb{E}[\Delta x^3]\rvert / \sigma_{\Delta x}^3$ | `[0.101, 0.414, 0.713]` |
| | `cavityDecayDb` | 1周期内の励振ピーク直後28%と閉鎖静穏期（`u=0.70〜0.98`）のRMS比 | `[2.43, 4.99, 7.34] dB` |
| | `ripplesPerMs` | 1ミリ秒あたりの波形局所極値密度 | `[4.71, 7.75, 10.95] /ms` |
| | `cycleDrift` | 位相整列後の隣接周期 L2 変形量 $\lVert\hat{c}_{k+1}-\hat{c}_k\rVert_2$ | `[0.110, 0.187, 0.362]` |
| | `curvRatio` | 粘膜の微細曲率比 $\sigma_{\Delta^2 x} / \sigma_{\Delta x}$ | `[0.697, 1.052, 1.315]` |
| **第2群：収支・履歴** | `burstSurgeDb` | `2.5ms` セルでの閉鎖明け加速度 $\text{RMS}(\Delta^2 x)$ と後続母音の比 | `[-0.19, +4.24, +8.25] dB` |
| | `effortSlope` | 1次元自己相関ピッチ（半音）に対する相対音圧（dB）の傾き | `[+0.50, +0.60, +1.10] dB/st` |
| | `lagHystDb` | 有声閉ループ非保存仕事積分 $-\oint \text{Effort}\,d(\text{Pitch}) / \int \lvert d\text{Pitch}\rvert$ | `[+0.70, +3.23, +4.95] dB` |
| | `lungDropDb` | 1息フレーズ前半35%から終盤30%への肺気量減衰 | `[+0.40, +3.43, +7.91] dB` |
| | `exhaleTailMs` | 句末の最終有声ピーク（`-6 dB`）から `-23 dB` までの呼気余韻時間 | `[12.9, 31.3, 47.4] ms` |

### ベンチマーク実測比較（`seed=2024`）

| エンジン | 10軸総合合致 | 微細幾何5軸 | 収支・履歴5軸 | `yata` v0.13 Core-6 / 可視74軸クリア |
| :--- | :---: | :---: | :---: | :---: |
| **キメラ初号機 (`chimera`)** | **`89%`** | **`91%`** | **`87%`** | **生存 (`0 veto` / `72/74` clear, `SAN=0.00`)** |
| `tokiko Astra` (`astra`) | `55%` | `73%` | `41%` | 生存 (`0 veto` / `67/74` clear) |
| `引越 kawaii` (`hikkoshi`) | `48%` | `81%` | `29%` | 拒否 (`2 veto`) |
| `草薙 toiki` (`kusanagi`) | `25%` | `27%` | `23%` | 生存 (`0 veto` / `69/74` clear) |

## ファイル構成

```text
tts-lab/
├── index.html              # GitHub Pages対応・全4エンジン＆10軸スコープ内蔵スタジオ
├── cli.mjs                 # Node.js CLI (合成 / --bench / --inspect WAV検査)
├── package.json            # 外部依存ゼロ ("dependencies": 未定義)
├── src/
│   ├── index.mjs           # ESM エントリポイント
│   ├── filter1d.mjs        # FFTゼロ1次元10軸フィルター＆実音窓プロファイラ
│   ├── wav.mjs             # 純JS RIFF/WAV エンコーダ・デコーダ
│   └── engines/
│       ├── chimera01.mjs   # キメラ初号機 (88.2kHz 融合エンジン)
│       ├── kuda.mjs        # poidowl/tokiko (Astra branch, MIT)
│       ├── hikkoshi.mjs    # poidowl/hikkoshiTTS (v0.2.0, MIT)
│       └── hitofude.mjs    # poidowl/tsukinami (kusanagi branch, MIT)
├── tools/
│   ├── build_studio.mjs    # src/ から単一 index.html を再生成
│   └── studio_template.html
└── test/
    └── tts_lab.test.mjs    # node --test 自動検証スイート
```

## License

[MIT License](./LICENSE)
