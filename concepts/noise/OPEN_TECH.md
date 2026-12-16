# 公開技術・オープンソース実装カタログ

研究コードからそのまま本番・ブラウザ・組込みで動かせるものまで、主要な公開実装を比較整理したカタログ。

## 1. 一覧比較表

| プロジェクト / 技術 | 方式 | 対応 SR | ライセンス | 特徴・計算量 | リポジトリ / 公式 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **SpeexDSP** | 純 DSP（MMSE-LSA 系 + AEC + AGC + VAD） | 8–48 kHz | BSD-3 | 超軽量・学習重み 0 Byte。マイコン（ESP32 等）や WebAudio でも動く古典基準 | [xiph/speexdsp](https://github.com/xiph/speexdsp) / [GitLab](https://gitlab.xiph.org/xiph/speexdsp) |
| **RNNoise** | DSP × 小型 GRU（22 Bark 帯域 + Pitch Filter） | 48 kHz | BSD-3 | C 実装・依存ゼロ・Wasm 移植多数。低負荷リアルタイム通話の定番 | [xiph/rnnoise](https://github.com/xiph/rnnoise) |
| **WebRTC Audio Processing (NS / AEC3)** | 統計 DSP + 軽量 NN + 3段 AEC3 | 16–48 kHz | BSD-3 | Chrome / Zoom 系通話の事実上の標準。NS と AEC3・AGC が一体 | [OHF-voice/webrtc-noise-gain](https://github.com/OHF-voice/webrtc-noise-gain) |
| **DeepFilterNet3** | 2段（ERB ゲイン + 複素 Deep Filtering） | 48 kHz | MIT / Apache-2.0 | Rust 実装（`libdf`）・PipeWire/LADSPA プラグインあり。CPU 単スレッド RTF ≈ 0.19 | [Rikorose/DeepFilterNet](https://github.com/rikorose/deepfilternet) |
| **DPDFNet** | DeepFilterNet2 + 因果 DPRNN | 8 / 16 / 48 kHz | Open Source | 2025–2026 最新ストリーミング系。TFLite / ONNX / `sherpa-onnx` 対応で低 SNR に強い | [ceva-ip/DPDFNet](https://github.com/ceva-ip/DPDFNet) / [sherpa-onnx docs](https://k2-fsa.github.io/sherpa/onnx/speech-enhancement/dpdfnet.html) |
| **GTCRN / H-GTCRN** | ERB 圧縮 + Grouped TCN + GRNN | 16 kHz | MIT | **23.7K パラメータ / 39.6 MMACs/s** の超極小モデル。デュアルマイク版 H-GTCRN あり | [Xiaobin-Rong/gtcrn](https://github.com/Xiaobin-Rong/gtcrn) / [Max1Wz/H-GTCRN](https://github.com/max1wz/h-gtcrn) |
| **Demucs Denoiser** | 波形領域 U-Net + LSTM | 16 kHz | MIT | Meta 製。波形直接処理の基準実装。PyTorch で扱いやすい | [facebookresearch/denoiser](https://github.com/facebookresearch/denoiser) |
| **MP-SENet** | 振幅・位相並列 Conformer | 16 kHz | MIT | 振幅と折り返し位相を並列復元。高精度ベンチマーク参照用 | [yxlu-0102/MP-SENet](https://github.com/yxlu-0102/MP-SENet) |
| **ClearerVoice-Studio** | MossFormer2 / FRCRN ほか | 16 / 48 kHz | Apache-2.0 | 48 kHz 音声強調・話者分離・超解像・ターゲット話者抽出の統合スイート | [modelscope/ClearerVoice-Studio](https://github.com/modelscope/ClearerVoice-Studio) |
| **Microsoft DNS Challenge & DNSMOS** | データセット + 評価器（DNSMOS P.835） | 16 / 48 kHz | MIT / CC-BY 等 | 48 kHz 雑音・残響合成スクリプトと P.835 非参照評価パイプライン | [microsoft/DNS-Challenge](https://github.com/microsoft/DNS-Challenge) |

---

## 2. ブラウザ（WebAudio / WebAssembly）で動かす公開技術

TTS-LABO のようなブラウザ動作（ゼロサーバー・ローカル完結）と相性が良い実装系：

- **[sapphi-red/web-noise-suppressor](https://github.com/sapphi-red/web-noise-suppressor)** — Web Audio API の `AudioWorkletNode` として `NoiseGate`・`RNNoise (Wasm)`・`SpeexDSP (Wasm)` の3種を差し替え可能に提供。
- **[miroslavpejic85/rnnoise-poc](https://github.com/miroslavpejic85/rnnoise-poc)** — `xiph/rnnoise` を WebAssembly + AudioWorklet でリアルタイム実行する最小構成例。
- **DeepFilterNet3 Rust → Wasm / ONNX Runtime Web** — `Rikorose/DeepFilterNet` は Rust コア（`libDF`）で書かれているため、ネイティブ CLI / PipeWire だけでなく Wasm・エッジ展開のベースとしても参照価値が高い。
- **DPDFNet + sherpa-onnx / TFLite** — ONNX / TFLite 形式で公式重みが配布されており、ストリーミングチャンク処理（例：100 ms 単位）でエッジ・デスクトップ双方に組み込みやすい。

---

## 3. デスクトップ・配信パイプライン向けプラグイン

- **[werman/noise-suppression-for-voice](https://github.com/werman/noise-suppression-for-voice)** — RNNoise ベースの LV2 / VST / AU / LADSPA プラグイン（OBS や Linux PipeWire / PulseAudio の定番）。
- **DeepFilterNet LADSPA / PipeWire 統合** — `Rikorose/DeepFilterNet` 公式の仮想マイクノイズ抑制フィルタ。48 kHz 音楽・声の質感を RNNoise より保ちやすい。

---

## 4. シーン別おすすめ組み合わせ

1. **「音声素材の前処理で雑音だけ綺麗に抜いてから分析したい」**
   - まず **DeepFilterNet3（48 kHz）** または **DPDFNet（48 kHz）** で定常・放送ノイズを落とす。
   - 複数人の被り（インタビューで司会とゲストが重なる等）がある場合は **ClearerVoice-Studio（MossFormer2）** の話者分離／ターゲット話者抽出を前段に置く。
2. **「ブラウザ単体・軽量リアルタイムで動かしたい」**
   - 学習重みゼロ必須なら **SpeexDSP**（または純 JS の IMCRA + MMSE-LSA）。
   - 数百 KB〜数 MB の Wasm/ONNX を許せるなら **RNNoise**（最軽量）→ **GTCRN / DPDFNet / DeepFilterNet3**（高音質）。
3. **「スピーカー出力とマイク入力が同時に動く通話・対話システム」**
   - 必ず **AEC（WebRTC AEC3 / SpeexDSP AEC）を NS の前段**に置く。AEC の前に非線形な NN ノイズ抑制を入れると、線形適応フィルタのエコー推定が壊れる。
