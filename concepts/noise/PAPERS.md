# ノイズキャンセル・音声強調 主要論文カタログ (1979–2026)

原典リンク・発表年・狙いと仕組み・限界（言えないこと）を分野別に整理した索引。

---

## 1. 古典的統計・信号処理（ゼロ学習・純 DSP の基礎）

現代のニューラル方式でも、前処理・特徴量設計・損失関数・ノイズ床推定の基盤として使われ続けている古典群。

- **Boll (1979)**, *Suppression of Acoustic Noise in Speech Using Spectral Subtraction*, IEEE Trans. ASSP 27(2), pp. 113–120. ([解説/書誌](https://scispace.com/papers/suppression-of-acoustic-noise-in-speech-using-spectral-20o9yedrcl))
  - **仕組み**：非発話区間で推定した定常雑音の振幅スペクトルを、各フレームの短時間フーリエ変換（STFT）振幅から差し引き、半波整流＋残差雑音抑制で再合成する最初の実用的周波数領域ノイズ抑制。
  - **限界**：推定誤差によりスペクトル上に孤立ピークが残り、金属的な「ミュージカルノイズ（musical noise）」が発生しやすい。非定常ノイズには追従できない。
- **Ephraim & Malah (1984)**, *Speech Enhancement Using a Minimum Mean-Square Error Short-Time Spectral Amplitude Estimator* (**MMSE-STSA**), IEEE Trans. ASSP 32(6), pp. 1109–1121. ([PDF](https://malah.net.technion.ac.il/files/2017/08/Ephraim_Speech_Enhancement_ASSP84.pdf))
  - **仕組み**：音声と雑音の複素スペクトルを独立ガウス分布と仮定し、振幅スペクトルの最小平均二乗誤差（MMSE）推定ゲインを解析導出。併せて導入された **Decision-Directed（DD）法**による事前 SNR 推定が、ミュージカルノイズを劇的に減らす鍵となった（Cappé 1994 で機構が解析された）。
  - **限界**：ガウス仮定と定常雑音モデルに依存するため、突発音や他話者の声（バブルノイズ）は分離できない。
- **Ephraim & Malah (1985)**, *Speech Enhancement Using a Minimum Mean-Square Error Log-Spectral Amplitude Estimator* (**MMSE-LSA**), IEEE Trans. ASSP 33(2), pp. 443–445. ([引用書誌](https://www.jucs.org/jucs_24_9/machine_learning_optimization_of/jucs_24_09_1271_1281_jeon.pdf))
  - **仕組み**：人間の聴覚が対数振幅（dB）に近いことから、振幅そのものではなく**対数振幅**の二乗誤差を最小化。STSA より残留雑音の聴感歪みが少なく、多くの商用・OSS 純 DSP ノイズサプレッサ（SpeexDSP 等）の基準ゲイン則になった。
  - **限界**：位相は観測信号のものをそのまま使う（低 SNR では位相劣化が残る）。
- **Martin (2001)**, *Noise Power Spectral Density Estimation Based on Optimal Smoothing and Minimum Statistics* (**Minimum Statistics**), IEEE Trans. SAP 9(5), pp. 504–512. ([解説](https://hal.science/hal-01292179v1/document))
  - **仕組み**：音声区間検出（VAD）に頼らず、各周波数帯域の平滑化パワースペクトルの「一定時間窓内の最小値」を追跡し、最小値バイアスを補正して雑音 PSD を推定する。
  - **限界**：雑音が急に増えたとき最小値窓長（1〜3秒程度）の追従遅れが生じる。
- **Cohen (2003)**, *Noise Spectrum Estimation in Adverse Environments: Improved Minima Controlled Recursive Averaging* (**IMCRA**), IEEE Trans. SAP 11(5), pp. 466–475. ([PDF](https://israelcohen.com/wp-content/uploads/2018/05/SAP_Sep2003.pdf))
  - **仕組み**：2パスの平滑化と音声存在確率（Speech Presence Probability: SPP）を用いて再帰平均の平滑化係数を動的に制御し、Minimum Statistics の追従遅れを大幅に短縮。
  - **限界**：弱音の息や囁き声は SPP が低く見積もられやすく、背景雑音としてノイズ床に吸い込まれるリスクがある。

---

## 2. 軽量・リアルタイム DSP × NN ハイブリッド（48 kHz 実用・エッジ向け）

「音響心理（ERB/Bark 帯域）＋調波構造」というドメイン知識を DSP に任せ、ニューラルネットの仕事を小さく絞ることで、ノート PC やマイコン・ブラウザでリアルタイム動作を実現した系譜。

- **Valin (2018)**, *A Hybrid DSP/Deep Learning Approach to Real-Time Full-Band Speech Enhancement* (**RNNoise**), IEEE MMSP 2018. ([公式デモ](https://jmvalin.ca/demo/rnnoise/) / [GitHub](https://github.com/xiph/rnnoise))
  - **仕組み**：48 kHz フルバンド音声を 22 の Bark 帯域に圧縮し、小型 GRU ネットワークで帯域ごとの理想ゲインと VAD 確率だけを推定。ピッチ相関を用いた櫛形フィルタ（pitch filter）で倍音間の雑音を落とす。
  - **限界**：22 帯域の粗い実数ゲインのみのため、帯域内部の細かい非定常雑音や位相劣化は取り切れず、低 SNR ではややこもる。
- **Valin, Isik, Phansalkar, Giri, Helwani & Krishnaswamy (2020)**, *A Perceptually-Motivated Approach for Low-Complexity, Real-Time Enhancement of Fullband Speech* (**PercepNet**), Interspeech 2020. ([arXiv:2008.04259](https://arxiv.org/abs/2008.04259))
  - **仕組み**：34 の ERB 帯域エンベロープゲインに加え、帯域ごとの「櫛形フィルタ強度（周期成分比率）」を同時に推定。声の調波構造を保ったまま 48 kHz リアルタイム処理を達成。
  - **限界**：ピッチ推定が外れる極低 SNR や無声・強いハスキー区間では櫛形フィルタの恩恵が落ちる。
- **Schröter, Escalante-B., Rosenkranz & Maier (2022–2023)**, *DeepFilterNet / DeepFilterNet2 / DeepFilterNet3: Perceptually Motivated Real-Time Speech Enhancement*, ICASSP 2022 / IWAENC 2022 / Interspeech 2023. ([v1 arXiv:2110.05588](https://arxiv.org/abs/2110.05588) / [v2 arXiv:2205.05474](https://arxiv.org/pdf/2205.05474) / [v3 arXiv:2305.08227](https://arxiv.org/abs/2305.08227) / [GitHub](https://github.com/rikorose/deepfilternet))
  - **仕組み**：2段構成。第1段で ERB 帯域の実数ゲインにより粗いスペクトル包絡を回復し、第2段で低〜中域（5 kHz 以下）の周期成分に対して複素時間-周波数多フレームフィルタ（**Deep Filtering**）を適用する。単一スレッド CPU で RTF ≈ 0.19（48 kHz）。
  - **限界**：48 kHz フルバンドでも Deep Filtering 自体は低〜中域に限定しており、超高域の位相復元は包絡ゲインに委ねている。
- **Rong, Sun, Zhang, Hu, Zhu & Lu (2024)**, *GTCRN: A Speech Enhancement Model Requiring Ultralow Computational Resources*, IEEE ICASSP 2024. ([GitHub](https://github.com/Xiaobin-Rong/gtcrn))
  - **仕組み**：ERB フィルタバンクによる高域圧縮、Grouped Temporal Convolution、Grouped Dual-Path RNN（GRNN）、Temporal Recurrent Attention を組み合わせ、**わずか 23.7K パラメータ・39.6 MMACs/s** という超軽量計算量で競争力ある音声強調を実現。後続に **UL-UNAS (2025)** やデュアルチャネル版 **H-GTCRN (Interspeech 2025)** ([GitHub](https://github.com/max1wz/h-gtcrn)) がある。
  - **限界**：標準モデルは 16 kHz 帯域での設計が中心（48 kHz フルバンドは別途拡張が必要）。
- **Pei et al. (2024)**, *Real-time Speech Enhancement on Raw Signals with Deep State-Space Autoencoders* (**aTENNuate**). ([arXiv:2409.03377](https://arxiv.org/html/2409.03377v3))
  - **仕組み**：STFT を使わず生波形を直接処理する軽量な深層状態空間モデル（SSM / Temporal Neural Network）。訓練時は FFT 畳み込みで並列化し、推論時は線形 RNN として低遅延オンライン実行する。ノイズ除去だけでなく超解像・量子化復元にも対応。
  - **限界**：大規模ベンチマーク・多様な実録音環境での広範な採用はこれから。
- **Ceva-IP (2025–2026)**, *DPDFNet: Boosting DeepFilterNet2 via Dual-Path RNN*. ([arXiv:2512.16420](https://arxiv.org/html/2512.16420v3) / [GitHub](https://github.com/ceva-ip/DPDFNet))
  - **仕組み**：DeepFilterNet2 の2段構造を維持しつつ、エンコーダ内に因果型 Dual-Path RNN（DPRNN）ブロックを挿入し、低 SNR・多言語環境での時間・帯域横断モデリングを大幅に強化。TFLite / ONNX で 8/16/48 kHz ストリーミング実行可能。
  - **限界**：DPRNN 段数（2 / 4 / 8）を増やすほど精度は上がるがエッジ CPU 負荷も比例して増える。

---

## 3. 位相復元・波形領域・話者分離・生成系（高音質・オフライン〜準リアルタイム）

- **Défossez, Synnaeve & Adi (2020)**, *Real Time Speech Enhancement in the Waveform Domain* (**Demucs Denoiser**), Interspeech 2020. ([arXiv:2006.12847](https://arxiv.org/abs/2006.12847) / [GitHub](https://github.com/facebookresearch/denoiser))
  - **仕組み**：生波形に対するエンコーダ-デコーダ＋LSTM＋スキップ結合で、時間領域 L1 損失とマルチ解像度 STFT 損失を併用。単一話者ノイズ除去の強力な基準線となった。
  - **限界**：複数話者が混ざると最も大きい声を通しやすく（ターゲット話者選択機能がない）、軽量系より計算量が大きい。
- **Lu, Ai & Ling (2023)**, *MP-SENet: A Speech Enhancement Model with Parallel Denoising of Magnitude and Phase Spectra*, Interspeech 2023. ([arXiv:2305.13686](https://arxiv.org/abs/2305.13686) / [GitHub](https://github.com/yxlu-0102/MP-SENet))
  - **仕組み**：Conformer を介して**振幅スペクトルと折り返し位相スペクトル（wrapped phase）を並列に明示復元**する構造。複素マスクの位相劣化を抑え、VoiceBank+DEMAND で PESQ 3.50 を達成。2024–2026 の高精度 SE モデルの標準レシピの一つになった。
  - **限界**：非因果・高計算量構成が基本で、超低遅延ストリーミングやエッジ端末にはそのまま載りにくい。
- **Richter, Welker, Lemercier, Lay & Gerkmann (2022–2023)**, *Speech Enhancement and Dereverberation with Diffusion-based Generative Models* (**SGMSE+**), IEEE/ACM TASLP. ([arXiv:2208.05830](https://arxiv.org/html/2208.05830v3))
  - **仕組み**：複素 STFT 空間上のスコアベース拡散モデル（SDE）により、劣化音声からクリーン音声を生成的に復元。判別型モデル特有の「過剰平滑化・こもり」が少なく、残響除去（dereverberation）や極低 SNR で自然な質感を保ちやすい。
  - **限界**：反復サンプリングによる計算コストが大きく、低 SNR では存在しない音素を生成する**ハルシネーション（幻覚）**リスクがある。2025–2026 年は Flow Matching / Diffusion Bridge による少数ステップ化（例：AAAI 2026 [Rethinking Flow and Diffusion Bridge Models for SE](https://github.com/Dahan-Wang/Rethinking-Flow-and-Diffusion-Bridge-Models-for-Speech-Enhancement)）が活発。
- **Zhao et al. (2024–2025)**, *MossFormer2* (ICASSP 2024) & *ClearerVoice-Studio* (Interspeech 2025). ([MossFormer2 arXiv:2312.11825](https://arxiv.org/abs/2312.11825) / [ClearerVoice-Studio arXiv:2506.19398](https://arxiv.org/html/2506.19398v1) / [GitHub](https://github.com/modelscope/ClearerVoice-Studio))
  - **仕組み**：Transformer の大域注意と RNN-Free 再帰モジュールを並列統合し、音声強調（48 kHz 含む）・話者分離・超解像・ターゲット話者抽出を統合ツールキットとして提供。2026 年には時間-周波数領域へ拡張した **TF-MossFormer** も提案されている。
  - **限界**：GPU あるいはオフライン処理向きであり、ブラウザ軽量リアルタイム用途とは棲み分ける。
- **Universal Speech Enhancement (2026)**, *Universal Speech Enhancement for Diverse Real-Time Applications*. ([arXiv:2606.25621](https://arxiv.org/html/2606.25621v1))
  - **仕組み**：雑音・残響・帯域制限・クリッピング・パケットロスなど複合劣化（URGENT Challenge 設定）を1つのモデルで扱い、可変ルックアヘッドと Early-Exit によりアルゴリズム遅延・計算遅延を実行時に制御する。
  - **限界**：実運用ライブラリとしての成熟はこれからの研究段階。

---

## 4. アクティブノイズコントロール（ANC：逆位相音波による物理消音）

マイク信号から雑音を消す SE と異なり、**二次経路（スピーカー→耳元の空間伝達関数 $S(z)$）**と**因果律・物理遅延**が最大の壁になる領域。

- **Kuo & Morgan (1999)**, *Active Noise Control: A Tutorial Review*, Proc. IEEE 87(6), pp. 943–973.
  - **仕組み**：フィードフォワード／フィードバック ANC と、二次経路推定 $\hat{S}(z)$ を参照信号に通して勾配方向を保つ **Filtered-x LMS（FxLMS）** の決定版チュートリアル。現在でもイヤホン・車載 ANC の基礎理論。
  - **限界**：線形フィルタ前提のためスピーカー歪み等の非線形劣化に弱く、収束速度と物理遅延の制約から実効消音帯域は主に低域（〜1 kHz 程度）に限られる。
- **Zhang & Wang (2021)**, *Deep ANC: A Deep Learning Approach to Active Noise Control*, Neural Networks 141, pp. 1–10. ([PMC8328877](https://pmc.ncbi.nlm.nih.gov/articles/PMC8328877/))
  - **仕組み**：ANC を教師あり学習として定式化し、CRN（Convolutional Recurrent Network）で参照信号の複素スペクトルから逆位相制御信号の複素スペクトルを直接推定。遅延補償学習戦略を導入し、非線形歪み下や広帯域騒音でも従来 FxLMS を上回る消音を確認。
  - **限界**：事前学習と大きく異なる二次経路変化へのオンライン適応は単体では弱く、後続研究では古典 FxNLMS とのハイブリッド化が進んだ。
- **Hybrid SFANC-FxNLMS (2022)** & **Latent FxLMS (2025)**. ([SFANC-FxNLMS arXiv:2208.08082](https://arxiv.org/html/2208.08082v1) / [Latent FxLMS arXiv:2507.03854](https://arxiv.org/html/2507.03854v1))
  - **仕組み**：ニューラルネットが最適な固定フィルタ選択や潜在表現の初期値を与え、実際の環境変化・二次経路変動は FxNLMS / 潜在空間での適応更新（LFxLMS）で高速収束させるハイブリッド ANC。
  - **限界**：実際のハードウェア DSP（サブミリ秒遅延制約）への実装コストが常にボトルネック。

---

## 5. 音響エコーキャンセル（AEC）と空間フィルタリング（ビームフォーミング）

- **WebRTC AEC3 アーキテクチャ（TDC + 線形適応フィルタ + NLP）** ([概要解説](https://switchboard.audio/hub/acoustic-echo-cancellation-how-webrtc-aec3-works/) / [関連論文 arXiv:2102.08551](https://arxiv.org/pdf/2102.08551))
  - **仕組み**：再生信号とマイク入力の遅延推定（Time Delay Compensation）→ 分割ブロック周波数領域適応フィルタによる線形エコー消去 → 残留非線形エコーのスペクトル抑圧（NLP）の3段で全二重通話のダブルトークを捌く。
- **Joint Control of AEC, MVDR Beamformer & Postfilter (2022–2024)** ([arXiv:2203.01793](https://arxiv.org/abs/2203.01793) / [Interspeech 2024](https://www.isca-archive.org/interspeech_2024/schwartz24_interspeech.pdf))
  - **仕組み**：多マイク環境では、歪みの少ない線形空間フィルタ（**MVDR: Minimum Variance Distortionless Response**）と広帯域 AEC を組み合わせ、その制御パラメータ（音声存在確率や共分散更新）を軽量 DNN に任せる構成が「声の歪みを最小化しつつ雑音・エコーを落とす」王道になっている。

---

## 6. 評価指標・ベンチマーク（測り方の注意点）

ノイズキャンセルは「雑音が消えた（BAK）」と「声が生きてる（SIG）」がトレードオフになりやすいため、単一スコアで判断すると失敗する。

- **Microsoft DNS Challenge (2020–2023+)** ([GitHub](https://github.com/microsoft/DNS-Challenge))
  - 48 kHz フルバンド対応の大規模公開データセットとブラインド評価基盤（ヘッドセット／非ヘッドセット／パーソナライズド NS トラック）。
- **Reddy, Gopal & Cutler (2022)**, *DNSMOS P.835: A Non-Intrusive Perceptual Objective Speech Quality Metric to Evaluate Noise Suppressors*, ICASSP 2022. ([arXiv:2110.01763](https://arxiv.org/abs/2110.01763))
  - クリーン参照音なしで、ITU-T P.835 主観評価の 3 軸 — **SIG（音声品質）**・**BAK（背景雑音品質）**・**OVRL（総合品質）** — を推定（人間評定との相関 PCC = 0.94 / 0.98 / 0.98）。
  - **注意点**：一般的な明瞭発話のクラウドソーシング評定で学習されているため、意図的なハスキー・囁き・芸術的ブレスを「劣化・雑音」と誤減点する可能性がある（聴感確認の代替にはならない）。
- **VQScore (2024)**, *Self-Supervised Speech Quality Estimation and Enhancement Using Vector Quantization*. ([arXiv:2402.16321](https://arxiv.org/html/2402.16321v1))
  - 人間の MOS ラベルを使わず、クリーン音声のみで学習した量子化誤差で品質評価・強調を行う自己教師ありアプローチ。
- **参照あり定番指標**：`PESQ`（聴覚劣化）、`STOI` / `ESTOI`（明瞭度）、`SI-SDR`（波形忠実度）。ただし波形一致指標（SI-SDR）は生成系 SE や位相シフトに過敏で、人間の聴感とズレることがある。
