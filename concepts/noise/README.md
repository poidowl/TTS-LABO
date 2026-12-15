# Noise Cancellation & Speech Enhancement Survey (`noise` branch)

ノイズキャンセル（Active Noise Control: ANC）および音声ノイズ抑制・強調（Noise Suppression / Speech Enhancement: SE）、音響エコーキャンセル（AEC）、マルチマイク空間処理に関する主要論文・公開技術・オープンソース実装の調査まとめ。初版 2026-12-15。

> **方針**：[PAPER-EARS.md](../astra/PAPER-EARS.md) と同じく、**論文で検証された事実**・**公開実装の仕様**・**TTS-LABO（`.koe` / 声レンダラ）への応用仮説**を分けて記録する。私的な録音素材や未許諾音源は一切含めない。

## 全体マップ（4つの「ノイズキャンセル」を分ける）

日常ではすべて「ノイズキャンセル」と呼ばれるが、音響工学では目的と物理構造が異なる 4 系統に分かれる。

| 系統 | 英語名 | 何をどう消すか | 代表技術 | 主な適用先 |
| :--- | :--- | :--- | :--- | :--- |
| **1. 単一マイク音声強調（ノイズ抑制）** | Speech Enhancement (SE) / Noise Suppression (NS) | 録音済み／通話中の信号から背景雑音を分離・抑圧し、人の声を残す | Spectral Subtraction, MMSE-LSA, IMCRA, RNNoise, DeepFilterNet3, DPDFNet, GTCRN, MP-SENet, MossFormer2 | 通話・配信・音声前処理・**`.koe` 抽出前処理** |
| **2. アクティブノイズコントロール** | Active Noise Control (ANC) | 参照マイクで拾った騒音に対し、**逆位相の音波（アンチノイズ）**をスピーカーから出して空間で打ち消す | FxLMS, FxNLMS, 周波数領域 FxLMS, Deep ANC, Latent FxLMS | イヤホン・ヘッドホン・車室・ダクト騒音 |
| **3. 音響エコーキャンセル** | Acoustic Echo Cancellation (AEC) | スピーカーから出た既知の再生音（遠端音声）がマイクへ回り込む成分を適応フィルタで差し引く | WebRTC AEC3, SpeexDSP AEC, Joint Neural AEC | ハンズフリー通話・Web会議 |
| **4. 空間フィルタリング** | Beamforming / Spatial Filtering | 複数マイクの到達時間差・位相差から特定方向の声だけを通し、他方向の雑音を落とす | MVDR Beamformer, GCC-PHAT, Joint AEC+MVDR | スマートスピーカー・会議端末・補聴器 |

## 収録ドキュメント

- **[PAPERS.md](PAPERS.md)** — 主要論文カタログ（1979–2026）：古典的統計手法、軽量 DSP×NN ハイブリッド、位相・波形・生成系 SE、ANC（FxLMS〜Deep ANC）、空間・AEC、評価指標（DNSMOS P.835 等）までを原典リンク付きで整理。
- **[OPEN_TECH.md](OPEN_TECH.md)** — 公開技術・オープンソース実装カタログ：Xiph（SpeexDSP / RNNoise）、WebRTC、DeepFilterNet3、DPDFNet、GTCRN、Demucs Denoiser、ClearerVoice-Studio、MP-SENet、Microsoft DNS Challenge、WebAssembly / AudioWorklet 実装を一覧化。
- **[KOE_BRIDGE.md](KOE_BRIDGE.md)** — TTS-LABO（`.koe` / 声レンダラ）視点の接続メモ：「背景ノイズとハスキーの息の分離」「ノイズ除去後の音圧差し引き問題」「ANC 逆位相発想の偽音声彫刻への転用」を整理。
- **[anti_artifact.mjs](anti_artifact.mjs)** / **[anti_artifact.test.mjs](anti_artifact.test.mjs)** — ゼロ依存純 JS の ANC 逆位相・声彫刻プロトタイプ（4帯域 NLMS 予測消去率ミラー・適応逆位相デ・ロボットフィルタ・逆位相干渉反共振ノッチ）とユニットテスト。

## 用途別の最短選定ガイド

```mermaid
flowchart TD
    A["何をしたいか？"] --> B["物理空間・耳元の騒音を逆位相で消したい"]
    A --> C["録音・マイク音声から雑音を落として声を残したい"]
    A --> D["スピーカーの回り込みを消したい"]

    B --> B1["古典安定: FxLMS / FxNLMS<br/>非線形・広帯域研究: Deep ANC / Latent FxLMS"]
    D --> D1["実用標準: WebRTC AEC3 / SpeexDSP AEC"]

    C --> C1{"実行環境・制約は？"}
    C1 -->|"ゼロ依存・純DSP・超軽量"| C2["IMCRA + MMSE-LSA / SpeexDSP"]
    C1 -->|"ブラウザ(Wasm) / 低CPU 48kHz"| C3["RNNoise / DeepFilterNet3 / DPDFNet / GTCRN"]
    C1 -->|"オフライン最高品質・話者分離込み"| C4["ClearerVoice-Studio (MossFormer2) / MP-SENet / SGMSE+"]
```

## TTS-LABO にとっての 3 つの重要知見

1. **「声の周期成分」と「非周期（息・子音）成分」を分けて扱う流れが主流**
   - `RNNoise` (2018) → `PercepNet` (2020) → `DeepFilterNet` (2021–2023) → `DPDFNet` (2025–2026) は一貫して、**ERB 帯域ゲイン（包絡）**と**周期成分フィルタ（ピッチ櫛形／Deep Filtering）**の2段構成を採る。これは `.koe` の「28帯域有声 ERB + 12帯域息 ERB」構造と極めて相性が良い。
2. **「ノイズを消すほど声の艶・息まで削れる」トレードオフの評価軸**
   - ITU-T P.835 / `DNSMOS P.835` は **SIG（声の自然さ）**・**BAK（背景の静かさ）**・**OVRL（総合）** を分離して測る。ハスキー声や囁き声では BAK を稼ぐために SIG（息のニュアンス）を殺しやすく、両者を分けて測ることが必須。
3. **「ノイズを落としたあとの音圧差し引き」と「定常雑音床の分離」**
   - 雑音込みの録音から声のエンベロープ（音圧）を写す際、全帯域エネルギーではなく**推定ノイズ床を差し引いた正味の声エネルギー（事後/事前 SNR に基づくゲイン）**を使わないと、静かな区間の雑音が「大声」として誤転写される。詳細は [KOE_BRIDGE.md](KOE_BRIDGE.md) を参照。
