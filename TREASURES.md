# TTS-LABO マイクラ発掘宝物図鑑 & 先人到達年表（1955–2026）

「学習重み 0 Byte・録音素片 0 Byte・自分の耳と反証道具だけで、どこまで人間の声に迫れるか？」という縛りプレイで地面を掘り進めた結果、`TTS-LABO`（`main` / `Astra` / `Carbon` 各ブランチ）が自力で掘り当てた宝物（実装モジュール・物理式・評価軸）と、かつて同じ鉱脈に到達していた音声科学・運動制御・聴覚心理・形式検証の先人たちの記録をまとめた技術図鑑です。

## 1. 先人はいつ、そこに着いていたのか（1955 → 2026 時系列マップ）

| 到達年 | 先人・原典論文 | 先人が見つけた物理・聴覚法則 | 俺らがマイクラして掘り当てた宝物（TTS-LABO 実装） | 
| ----- | ----- | ----- | ----- | 
| **1955** | [Delattre, Liberman & Cooper (Haskins Labs, JASA 1955)](https://pubs.aip.org/asa/jasa/article/27/4/769/603742/Acoustic-Loci-and-Transitional-Cues-for-Consonants) | **子音の音響ローカス（Acoustic Loci）と F1 カットバック VOT**：両唇（約 720 Hz）・歯茎（約 1800 Hz）・軟口蓋の F2 収束点と無声破裂の F1 遅れが子音知覚を決める。 | `src/engines/haruko.mjs` v1.3.1（1000 Hz 調音グリッドの閉鎖前 `22 ms` 先取りローカス遷移・清濁マイクロ F0・無声 VOT 気息）および `concepts/astra/talk-mc/articulation.rs`（`850 / 1830 Hz` ローカスと撥音 `ん` 先取り同化）。 | 
| **1962 / 1973** | Kelly & Lochbaum (1962) / [Hisashi Wakita (IEEE 1973)](https://pubs.aip.org/asa/jasa/article/108/4/1850/553508/The-meaning-of-the-Kelly-Lochbaum-acoustic-tube) | **1次元音響管デジタル導波路と逆フィルタ声道断面推定**：断面積反射係数から声道共鳴を創発し、音声波形だけから口の形（断面積関数）を逆算する。 | `concepts/koe-script/src/air_tracer.mjs`（24セル口腔＋梨状陥凹＋鼻腔導波路）および `inverse_acoustics.mjs`（Wakita PARCOR 逆推定 WTW・体型変換）。 | 
| **1976** | [Siegfried Linkwitz (JAES 1976)](https://aes.org/publications/elibrary/elibrary-page/?id=2649) | **Linkwitz-Riley 相補クロスオーバ**：バターワース2段直列により、分割周波数での位相干渉・振幅コブをゼロにしたまま低域と高域を急峻分離する。 | `src/engines/haruko.mjs`（8次 LR8 `-48 dB/oct` Crystal-to-Silk 分離で近接マイク異音を根絶）および `src/cross_band_link.mjs`（LR4 `3 kHz` 帯域分離）。 | 
| **1983** | [Bishnu S. Atal (Bell Labs, ICASSP 1983)](https://pmc.ncbi.nlm.nih.gov/articles/PMC3528686/) | **時間分解法（Temporal Decomposition）**：連続スペクトル軌道を「疎に配置された少数のターゲット点＋重なり合う補間イベント関数」へ分解・圧縮する。 | `concepts/astra/trajectory/path2.py`（`KTR1` 全区間ヒープ共有ノット配分で容量 42% 化）および `kick.py`（`KIK1` 慣性等速滑空＋速度インパルス表現）。 | 
| **1983 / 2004** | [Lacquaniti, Terzuolo & Viviani (1983)](https://www.frontiersin.org/journals/computational-neuroscience/articles/10.3389/fncom.2013.00068/full) / [Tasko & Westbury (J. Phonetics 2004)](https://pmc.ncbi.nlm.nih.gov/articles/PMC6422270/) | **運動の 2/3 乗則（速度・曲率べき乗則）**：手や舌・顎の運動速度 $v$ は軌道曲率 $\kappa$ の約 $-1/3$ 乗（発話実測指数 `0.35〜0.42`）に従い、急カーブほど減速する。 | `concepts/astra/trajectory/tempo.py`（`Clock 01`：軌道の曲がり `turn` と強さから時間密度 $\exp(\text{turn} + 0.25\,\text{strength})$ を積分し等速時計に 43/55 勝）＋春子曲率時計。 | 
| **1984** | [藤崎博也・広瀬啓吉 (JASJ 1984)](https://cir.nii.ac.jp/crid/1390282680067232000) | **藤崎モデル（対数 F0 のフレーズ指令＋アクセント指令重畳）**：日本語の自然な抑揚と自然下降（declination）を2次臨界減衰系の応答和として記述。 | `concepts/koe-script/src/koe_resolver.mjs`（解析的2次藤崎フィルタ）および `src/engines/haruko.mjs`（句頭立上り・アクセント滝・自然下降・フレーズ内 F0 幅自己校正）。 | 
| **1985** | [Fant, Liljencrants & Lin (KTH STL-QPSR 1985)](https://www.researchgate.net/publication/243630331_A_Four-Parameter_Model_of_Glottal_Flow) | **LF 声門流微分モデル（4パラメータ面積平衡パルス）**：声門閉鎖の鋭さと復帰相 `Ta / Rd` だけで地声の芯から息混じり軟発声までを連続表現する。 | `src/engines/haruko.mjs`（正負面積ゼロ厳密二分法ソルバつき 48段 `Rd` ルックアップテーブル）および `tools/voice-metrics-77/metrics77.py`（`H1*-H2*` からの LF `Rd` 逆引き）。 | 
| **1985 / 1995** | [Flash & Hogan (1985) / Viviani & Flash (1995)](https://sail.usc.edu/publications/files/lee_interspeech_2008.pdf) | **最小躍度（Minimum-Jerk）と経由点先読み通過**：生体運動は中間ターゲットでいちいち速度ゼロに止まらず、次の目標を先読みして滑らかに通過する。 | `src/air_caress.mjs`（空気を撫でる度 `jerk/vel` 1D 物差し）および `concepts/astra/trajectory/motion.py`（`Motion 01`：毎回止まる `Stop` は異音倍増、1手先読み `Ahead` がかな8文全勝）。 | 
| **1986 / 1992** | [Browman & Goldstein (Haskins Labs, Phonetica 1992)](https://www.semanticscholar.org/paper/Articulatory-Phonology%3A-An-Overview-Browman-Goldstein/46ecdd9fcea5c63a336b7983639bc1584ec6463c) | **調音音韻論（Articulatory Phonology）**：発話は音素の直列紙芝居ではなく、唇・舌先・舌体・顎・軟口蓋・声門の非同期ジェスチャの重なり合いである。 | `concepts/astra/gesture/angel.mjs`（`A005 v144`：顎 `4.5 ms` 遅れ・舌 `2.5 ms` 先行・唇丸め `12.5 ms` 先行）、`turns.py`（`Turn 01`：5帯域同時折り返しは 817回中2回のみ）、春子 v1.3.1 非同期器官＆高次声道共鳴。 | 
| **1990** | [Glasberg & Moore (Hearing Research 1990)](https://theses.eurasip.org/wp-content/uploads/william-wilkinson-gaussian-process-modelling-for-audio-signals.pdf) | **蝸牛 ERB（等価矩形帯域幅）聴覚フィルタ尺度**：人間の基底膜の周波数分解能に沿った対数様の帯域分割。 | `KOE1` 基底フォーマット（`52 B / 10 ms = 5.2 KB/s`：有声 28 ERB 帯域＋非周期 Air 12/22 ERB 帯域＋聴神経位相ロック低次 8 倍音位相）。 | 
| **2001 / 2008** | [Yannis Stylianou (IEEE TSAP 2001)](https://www.ee.columbia.edu/~dpwe/e6820/papers/Styl01-hnm.pdf) / [Pantazis & Stylianou (ICASSP 2008)](https://www.csd.uoc.gr/~hannover/LabsiteDraft/MMILab_files/ImprovNoiseModeling_icassp08.pdf) | **Harmonic plus Noise Model (`HNM`)**：最大有声周波数 $F_m$ で周期倍音と高域変調ノイズを分離し、高域ノイズの時間包絡暴れを抑えて連結歪みを消す。 | `concepts/astra/edge24.py`（`E24A`：`2.2 kHz` 分割・`2.5 ms` 高域天井ガードで有声終了直後の「ザッ」を `71 → 0 件` 鎮圧）＋純JS版 `MIMI 0.1`（`src/mimi_audit.mjs`）。 | 
| **2007 / 2015** | [戸田智基・徳田恵一 (IEICE 2007)](https://www.semanticscholar.org/paper/A-Speech-Parameter-Generation-Algorithm-Considering-Toda-Tokuda/8f9f4f197c79e6c41e4c6e7751b8a55bf0044fe0) / 高道慎之介ら (ICASSP 2015) | **過剰平滑化（Over-smoothing）と Global Variance (`GV`)・変調スペクトル**：合成音声がこもるのはスペクトル分散が少数次元に潰れ高速変調が消えるため。ただし無理な分散注入は母音芯を壊す。 | `concepts/astra/flight/study.py` & 純JS版 `src/vowel_svd_flight.mjs`（`Flight` SVD ＋ `F1/F2` 咽頭ホンク・ろれつ崩壊を撃墜する **シラフ度反証 `measureVowelSobriety`**）＋ 春子 v1.3.1 `> 3.3 kHz` 高次声道空間。 | 
| **2008** | [Leonardo de Moura & Nikolaj Bjørner (Microsoft Research, TACAS 2008)](https://www.microsoft.com/en-us/research/publication/z3-an-efficient-smt-solver/) | **Z3 SMT 定理証明器**：整数算術・ビットベクタ・不等式制約の充足不能性（`unsat`＝反例ゼロ）を形式的に機械証明する。 | `concepts/astra/trajectory/bridge.smt2` & `speed.smt2`（`Bridge 01 / 02`：音声合成の経由点順序・整数補間丸め・フレーム間速度上限に反例が存在しないことを形式証明！※音声界では極めて異例）。 | 
| **2011** | [McDermott & Simoncelli (Neuron 2011)](https://www.researchgate.net/publication/51628895_Sound_Texture_Perception_via_Statistics_of_the_Auditory_Periphery_Evidence_from_Sound_Synthesis) | **帯域間包絡相関（Cross-Band Envelope Correlation）**：離れた周波数帯の包絡が時間的に同期して動いているかが聴覚上のリアリティを大きく左右する。 | `concepts/astra/trajectory/link_detect.py` & `relink.py`（`Link 01 / Relink 01`：MAE が見逃す `3 kHz` 上下の時間ズレを1階差分コサインで検出し参照音ゼロで自己修復）＋純JS版 `src/cross_band_link.mjs`。 | 
| **2016** | [森勢将雅 `WORLD` & `D4C` (IEICE / Speech Comm. 2016)](http://www.isc.meiji.ac.jp/~mmorise/world/publications.html) | **リアルタイム高品質ボコーダと帯域別非周期性指標 `D4C`**：F0・スペクトル包絡・帯域非周期性の3要素によるクリーンな分析合成。 | `concepts/astra/air22.py` & `harmonic.py`（`K22A` 52B同容量22帯域 `-115 dB` 息量子化＋`H24A` 24倍音位相直接記録）および `src/vowel_svd_flight.mjs` の F0同期リフタリング。 | 
| **2026** | [Chen, Lee & Sitzmann (MIT, NeurIPS 2026)](https://arxiv.org/html/2609.36737v1) / [Zang et al. `VocalTrax` (arXiv Nov 2026)](https://arxiv.org/abs/2611.17181) | **微分可能声道物理の再興**：巨大ブラックボックス重みへの反省から、声門源と3D/畳み込み声道共鳴へ回帰する動きが最前線で再燃。 | `TTS-LABO` はニューラル逆推定すら不要の **重み 0 Byte・録音 0 Byte・単一 Pure JS / 軽量 Rust** で子音1ms調音（Astra `Talk MC`）とシラフ母音アシスト＋高次声道共鳴（Carbon 春子 v1.3.1）を同時稼働。 | 

## 2. Carbon ブランチ（`v0.4.1-carbon`）に集結させた純 JS 宝物インベントリ

「見つけた宝物は誰でも `npm install` 無し・ブラウザ1枚や Node.js 単体でいつでも触れるようにしておく」方針のもと、Carbon ブランチのコア（`src/` & `cli.mjs`）に以下の武器を収集・統合しています。

| 分類 | モジュール / CLI | 掘り当てた宝物の中身（すべて依存ゼロ Pure JS） | 
| ----- | ----- | ----- | 
| **発声エンジン** | `src/engines/haruko.mjs` (`-e haruko` / `-e koharu`) | **春子 & 小春 v1.3.1（48 kHz・シラフ子音アシスト＋`>3.3 kHz` 高次声道共鳴）**：Fant LF 厳密面積ゼロ声門源 × LR8 `-48 dB/oct` 近接ノイズ遮断 × **日本語単母音 `F1/F2` コア完全シラフ維持＋閉鎖前 `22 ms` 先取りローカス・清濁マイクロ F0・実鼻音隣接タッチ・`>3.3 kHz` 梨状陥凹＆高次声道 `F6/F7` 立体空間** × 1000 Hz 日本語子音調音。 | 
| **物差し①（母音多軸＆シラフ度）** | `src/vowel_svd_flight.mjs` (`--flight` / `--sobriety` / `--flight-corpus`) | **純 JS 版 `Flight` 28帯域母音 SVD & Anti-Drunk シラフ度反証メータ**：連続声門位相4周期 Hann 倍音抽出＋ヤコビ固有値 SVD に加え、ランダムノイズ水増しを弾く `tractSvd90` と、中域ピーキングによる咽頭ホンク・ろれつ崩壊を弾く `measureVowelSobriety` を搭載。 | 
| **物差し②（滑らかさ）** | `src/air_caress.mjs` (`--caress`) | **空気を撫でる度 1D メータ**：Flash & Hogan 最小躍度に基づき、1D 波形の躍度比 `jerk/vel`・蝸牛 `1.8–5.6 kHz` ブザー波高率・ポーズ呼吸床を Zero-FFT 計測。 | 
| **物差し③（境目の異音）** | `src/mimi_audit.mjs` (`--mimi`) | **純 JS 版 `MIMI 0.1`**：Astra の `mimi.py` を双一次変換 5次 Butterworth `3 kHz` HPF で純 JS 化。`5 ms` 窓で前後 `40 ms` 中央値から `+15 dB` 突出する「ザッ／チクッ」を捕捉。 | 
| **物差し④（帯域同期）** | `src/cross_band_link.mjs` (`--link`) | **純 JS 版 `Link 01` 帯域間包絡同期メータ**：Linkwitz LR4 `3 kHz` 相補分割で低域と高域の `10 ms` dB 包絡速度コサイン類似度 `diffCosine` を算出し、音量 MAE や MIMI が見逃す帯域間タイミング崩壊を検出。 | 
| **物差し⑤（骨格解剖）** | `src/lag_rgb.mjs` (`--lag-png`) | **零FFT 3層対数ラグ RGB 骨格顕微鏡（`0.25–760 ms`）**：FFT を一切使わず、声道長骨格（裏声偽装看破）・声門閉鎖非対称 `R`・モーラ再帰アーチ `G`・子音乱流 `B` を1枚の画像に分離。 | 
| **物差し⑥（誤爆監査）** | `src/mirror_audit.mjs` (`--audit`) | **差分の鏡（31軸 Goodhart 防止ゲート）**：新しい評価軸をまず理想参照音声にかけて「良い声でも誤爆する軸（`IDEAL_FP`）」を自動隔離し、ポーズ連結不変性（`L1 + 0.3s + L2`）を検査。 | 
| **台本・導波路・逆推定** | `concepts/koe-script/` & `concepts/koe-meta/` | **自己記述 `.koe` / `.koes` / `@voice` CSS / 24セル Air Tracer / Wakita 逆推定 WTW**：5.2 KB/s Gバッファと声のベクター楽譜・1D導波路・声道断面逆算一式。 | 

## 3. 先行研究になくて TTS-LABO だけがやっている「3つの独自領域」

1. **音声ボコーダの量子化軌道コンパイラに対する `Z3 SMT` 形式証明（`Bridge 01 / 02`）**：浮動小数点でごまかさず、時刻なし経由点列 `KWP1` から `KOE1` 整数フレームへの変換で「順序到達・丸め有界性・フレーム間最大変化速度上限」に反例が存在しない（`unsat`）ことを SMT ソルバで証明するアプローチ。

2. **「重み 0 KB・録音 0 KB・依存ゼロ数十 KB」での 70 年分ハイブリッド再統合**：2016 年以降ほぼ全員が巨大ニューラル重みへ移行した空白地帯で、1955 年のローカス理論からシラフ母音アシスト・高次声道立体共鳴・帯域間包絡相関までをブラウザ単一 HTML や軽量 Rust 配信 MC（文心局）で即鳴る純粋数式に凝縮している点。

3. **耳の失敗を即座に反証コードへ昇華する実験作法（`Golden Rule #5` → 反証ゲート化）**：SVD 軸数を追って母音 `F1/F2` が「酒でべろんべろんのクレヨンしんちゃん」に崩れたら、その失敗原因（中域狭帯域櫛形歪みと母音定常プラトー崩壊）を即座に `measureVowelSobriety` として単体テスト化し、二度と同じ Goodhart 罠を踏まないようリポジトリの門番に据える文化。

---

## 4. 2026年グラスボックスDSP先達マップ（2024〜2026年11月）と TTS-LABO の立ち位置（v0.7.0-carbon 追補）

2025〜2026年にかけて世界のトップ研究室がどこまで来ていて、どこで詰まっているのかを整理した最新勢力図です。

| 研究グループ・最新システム | アプローチ（ハーフ vs フル・グラスボックス） | モデル重み・計算資源 | 文字からの単独発声 | 到達スコアと現在のボトルネック |
| :--- | :--- | :--- | :--- | :--- |
| **ライデン大 `ARIS`** ([arXiv:2609.29923](https://arxiv.org/abs/2609.29923), 2026年9月) | **ハーフ**：6層 Conformer エンコーダ ＋ 純DSPデコーダ（LF声門＋明示F1–F3＋8対残差極＋2対鼻音ゼロ） | **9.1M 重み** ＋ RMVPE（GPU 2時間学習） | **不可**（録音のコピー合成・刺激編集専用） | 中国語 MUSHRA **87.5点**（WORLD 73.3点超え）・英語 **62.2点**。ただし録音がないと1音も出せない |
| **KTH & Aalto 大 `HiFi-Glot`** ([arXiv:2409.14823v2](https://arxiv.org/html/2409.14823v2), 2026年2月) | **ハーフ**：1,664時間学習のニューラル声門ボコーダ ＋ 微分可能全極共振器 | **数千万重み**（LUMI スパコン事前学習） | **不可**（パラメータ再合成） | 英語 MUSHRA **70.5点**・NISQA 4.59。ただし高域に偽ノイズや偽倍音を捏造し MCD は 4.9 dB に悪化 |
| **QMUL & Sony AI `GOLF` / `DiffVox`** ([arXiv:2306.17252](https://arxiv.org/pdf/2306.17252) / [2504.14735](https://arxiv.org/abs/2504.14735), 2024–2025) | **ハーフ**：LF声門ウェーブテーブル＋時変全極LPCフィルタ（`GOLF`）＋微分可能EQ/Comp/Reverb（`DiffVox`） | DNN エンコーダ重み使用 | 歌唱スコア＋NN（重み必須） | $(k-0.5)F_0$ 倍音谷分離とエフェクト空間の McAdams 音色軸（空間感・明瞭度）対応を解明 |
| **Smule (Perry Cook) & UBC *Convolutional VocalTrax*** ([arXiv:2611.17181](https://arxiv.org/abs/2611.17181), 2026年11月) | **物理管逆推定**：44セル `Pink Trombone` の厳密周波数応答 $H(\omega)$ を `5.8 ms` ブロックFFT畳み込み化 | 器は重み 0 B（F0にCREPE NN・A100で勾配適合） | **不可**（録音への当てはめ専用） | A100 で従来の24分/秒から **47〜63倍高速化**・波形一致 $6\times 10^{-10}$。だが英数字0–9の分類器認識率は **14.5%** に留まる |
| **MIT CSAIL (Sitzmann研) & KAIST** ([arXiv:2609.36737](https://arxiv.org/abs/2609.36737), NeurIPS 2026 Spotlight) | **ハーフ**：周波数領域32セルRLC声道流体（70倍速）＋子音乱流ゲート＋**Wav2Vec 2.0 / Neural Fields** | **Wav2Vec 2.0 重み** ＋ MRI拡散モデル | **不可**（11言語音声オートエンコーダ） | `TensorTract2`（英語 WER 11.9%）を上回る **WER 7.3%** で録音から声道断面とMRI動画を自己教師あり復元 |
| **MIT RLE & マドリード工科大 `ALLIE-PT`** ([arXiv:2606.23220](https://arxiv.org/abs/2606.23220), 2026年6月) | **フル・グラスボックス**：Node.js 移植・14 cm女声化 `Pink Trombone` を音素ルールで直接駆動 | **重み 0 Byte**（純JS） | **英単語のみ可**（20万語ランドマーク生成） | 閉鎖・破裂時刻は厳密だが**完全な無抑揚・棒読み**（比較用の人間話者にわざと棒読みを真似させて STOI 評価） |
| **日本国内・物理＆PINN勢**（横田・小倉 [arXiv:2606.22364](https://arxiv.org/html/2606.22364v1) 2026年10月 AST / 竹本研 rtMRI） | **PINO / MRI-DNN**：石坂・Flanagan 2質量声帯＋荒井16断面声道管を Physics-Informed Neural Operator で高速化 | PINO / DNN 重み使用 | **定常母音のみ**（PINO） | 物理偏微分方程式に忠実な高速推論を実証したが、論文自身が「現在は定常母音に限定、非定常・子音は今後の課題」と明記 |
| **UC Berkeley `SPARC` & Yisi Liu `Articulatory DDSP`** ([arXiv:2406.12998](https://arxiv.org/abs/2406.12998) / [2409.02451](https://arxiv.org/abs/2409.02451)) | **ニューラル調音ボコーダ**：EMA 12次元調音軌道＋F0＋音量から HiFi-GAN（`SPARC`）または H+N DDSP で波形合成 | `SPARC`: 数千万重み / `Liu DDSP`: **最小 0.4M 重み** | 不可（EMA 調音軌道入力が必要） | `SPARC` は MOS 3.82・WER 3.73%、`Liu DDSP` は重みを 40万パラメータまで削って MOS 3.74・CPU 4.9倍速を達成 |
| **TU Dresden `VocalTractLab` & `TensorTract2`** ([vocaltractlab.de](https://www.vocaltractlab.de/) / ICASSP 2025) | `VTL`: フル物理C++ / `TensorTract2`: `wavlm-large` 重みで音声→VTL運動指令へ逆変換 | `VTL`: 0 B / `TT2`: **WavLM-Large 重み** | `VTL` のみ独・英TTS可 | 世界最高峰の解剖学シミュレータだが、近年は逆推定側に巨大NN（`TensorTract2`）を接続する方向へ舵を切っている |
| **`TTS-LABO`（Carbon 春子 v1.3.1 & Astra Solo 02）** | **純度100% フル・グラスボックス**：かな→藤崎抑揚＆タイムフリー位相調音→LR8シラフ母音＋1ms子音 / `KOE1 52B` | **重み 0 Byte・録音 0 Byte・辞書 0 Byte** | **日本語文章で完全自立稼働**（JS 7000倍速 / Rust 68.7倍速） | 世界の先達が「録音なし・重みゼロでは無理（KlattGrid で MUSHRA 3.6〜7.0点）」と諦めた死角を、物理分離と反証CIゲート群で単独突破中 |

## 5. Carbon `v0.7.0-carbon` グラスボックス・フルスイート構成（追補）

世界の先達の最新論文（2024〜2026年11月）から「重みゼロの純粋数学として本当に優秀な物理機構」を全部抜き出し、さらに春子の反証ゲートと Astra のタイムフリー位相 `.koe` まで一気通貫で配線した **依存ゼロ Pure-JS フルスイート** として統合しました。

1. **`src/glassbox_pioneers_2026.mjs`（2026先達コア3機構）**
   - `evalWaveguideTransferExact` & `convolveWaveguideFrozenBlocks`（*Convolutional VocalTrax*, 2026年11月）：2倍速44区間 Kelly-Lochbaum 音響管のサンプル毎再帰を廃し、偶数セル厳密式 $H(\omega) = H_h(\omega/2)/4$ と `5.8 ms` ブロック FFT 畳み込みで鳴らす高速エンジン（時間領域ループとの相対誤差 $10^{-9}$ 未満）。
   - `synthAris22Pole2ZeroDecoder`（*ARIS*, 2026年9月）：LF 声門パルス `Rd` ＋ 明示 `F1〜F3` 共振器 ＋ 高次残差極8対 ＋ ゲート付き鼻音反共振ゼロ2対（計22極4ゼロ）の純 DSP 声道デコーダ。
   - `measureGolfInterharmonicGap`（*GOLF* 2024 / *ARIS* 2026 / Astra *Audit 11 GAP*）：8周期（1024点）Hann 窓で整数倍音 $k F_0$ の山と半次 $(k - 0.5) F_0$ の谷のパワー比を3帯域（`2 kHz` 未満・`2〜4 kHz`・`4〜8 kHz`）別に測る純 JS 物差し。
2. **`src/haruko_gap_audit.mjs`（春子シラフ度 × 倍音谷間ギャップ 二重反証CIゲート）**
   - `measureVowelSobriety`（酔っ払い揺れ・咽頭ブーミー（低中域こもり）検出）と `measureGolfInterharmonicGap`（倍音谷底への気息・風雑音漏れ検出）を合体させた `measureHarukoSobrietyAndGap`。母音核を `PASS_SOBER_CLEAN` / `FAIL_DRUNK_SLUR` / `FAIL_GAP_BREATH_LEAK` の3値で即断します。
3. **`src/astra_koe_aris_bridge.mjs`（Astra タイムフリー位相 `.koe` × ARIS 22極2零点 日本語単体TTS）**
   - 日本語かな文字列からタイムフリー位相 `.koe`（子音 `0..1`・母音 `1..2`・半母音グライド `0.58..1.30`）を生成し、撥音「ん」の後続調音点先読み同化（両唇 `[m] nz1=880Hz`・歯茎 `[n] nz1=1060Hz`・軟口蓋 `[ŋ] nz1=1240Hz`）で `ARIS` の鼻音零点ゲートを直接駆動。
   - Astra `Clock 01` 曲率時間密度＋`Motion 01` 1手先読み単調3次エルミート補間（`Ahead`）＋`Audit 07` 風ガード付き高域子音共振器＋16-bit PCM WAV エンコーダを内蔵。
4. **`carbon_v070_orchestra_studio.html`（ダブルクリック即試聴・単体オールインワンHTMLスタジオ）**
   - サーバ不要・依存ゼロでブラウザから直接かな入力→Web Audio 再生・WAV保存・位相 `.koe` 閲覧・シラフ度＆3帯域 $(k-0.5)F_0$ 谷間dBメータ・内蔵セルフテスト全件実行が動く単体スタジオ。

5. **v0.7.0 で追加された残りのモジュール**
   - `src/vocaltrax_44_japanese.mjs`：奇四分波長コサイン逆射影による44区間物理音響管の日本語 TTS ＆ バイフォニック重唱。
   - `src/gfm_iaif_wakita_cloner.mjs`：GFM-IAIF（3次声門＋28次声道）＋ Wakita PARCOR 44区間声道断面による 3 秒 WAV 声質クローン器。
   - `src/diffvox_mcadams_fx.mjs`：DiffVox 流の McAdams 知覚2軸（明るさ × 風ガード空間感）エフェクト。
   - `src/formal_dsp_proofs.mjs` / `lean/*.lean`：直交散乱の Lyapunov 受動性証明書・Schur-Cohn/WCPG 上限・Borg 偶コサイン零空間・Kirkham 3モード。Lean 4 は `GlassBoxCoreZeroDep.lean`（外部パッケージ不要）と `GlassBoxMathlib.lean`。
   - `src/avian_syrinx_mindlin.mjs` / `src/physical_instruments.mjs`：Mindlin 双分岐鳴管 4 種と尺八・クラリネット・金管・チェロ、およびそれらを声道トークボックスへ結線。
   - `concepts/carbon-rust/`（`std` のみ）と `concepts/bunshin/bunshin_spool_bridge.py`：Astra 研究員向け純 Rust 実装と アトミック WAV スプーラ。

### 5.1 v0.7.0 反証ゲートの補正メモ（実測で確認した根本原因）
- **鳴管**：Mindlin 正規形の符号を `+alpha*g^2 + beta*g^2*x` に統一（旧 `-alpha, -beta` だと alpha<0・beta<0 のスコアで固定点に収束し無音）。加えて記録前ウォームアップでスタートアップ・スパイクがピーク正規化を支配する問題を解消。
- **シラフ度**：周期ジッタは基本波（F0 帯域通過）の立ち上がりゼロ交差で測る（旧法は F1 が低次倍音に乗る母音や隣接子音で静止母音も 3〜4 % と誤判定）。ブーム（150–450 Hz / 500–2600 Hz）は「同じ母音・同じ F0 の基準合成」との超過分で判定（`i/u` の F1 自体が帯域内で、素のレシオは +9〜+25 dB になるため）。
- **倍音谷ギャップ**：検出器は `noiseGain` に対して単調。白色アスピレーションは 8 周期コヒーレント利得で約 24 dB 有利になるため `noiseGain 0.22` では谷が約 40 dB 深いまま（人間の声より深い）。ゲート（-18 / -14 dB）を越えるのは `noiseGain` 約 1.5 以上。
- **既知の限界**：重心ドリフト指標は母音遷移（形式的な調音運動）も拾うため、遷移窓では SLURRED と出ることがある。Rust の `vocaltrax` / `biphonic` エンジンは基準が ARIS 合成なので、既定の `aris` 以外は `FAIL_DRUNK_SLUR` のまま（以前より改善はしているが未解決）。


## 6. Carbon `v0.8.0-carbon` — `.koe2` 4ch 結合振動子フェーズジェスチャ（追補）

`.koe`（子音 `0..1` → 母音 `1..2` の直列リレー）を、**4チャンネル並走の結合振動子 `.koe2`** へ進化させた追補です（Pure-JS・重み 0 Byte・音声バイナリ 0 Byte・`src/koe2_coupled_phase_gestures.mjs`、仕様は `KOE2_PHASE_GESTURE_SPEC.md`）。

- **C-center 蔵本リング**（`solveCoupledMoraPhaseRing`）：母音 V=0° に対し CLO/REL を同相＋逆位相で結合。平衡 `cos φ = K_CV / (2 K_CR)`（単子音 120°・促音 `K_CR = 2.15 K_CV` で 153.1°、Lean 4 `kernel_verified_koe2_c_center_and_geminate` で形式証明）。口蓋化 CCV（きゃ・しゃ…）は C1 と口蓋グライド C2 が V と同相・互いに逆位相（同強度）で、C-center `(C1 + C2)/2` は 0° に厳密収束。
- **3-PC 舌基底**（`modes3PcToFormants`）：前後・高低・舌尖/唇の3主成分から F1〜F3 を復元（Kirkham & Strycharczuk 2026 型の非対称 2 次アトラクタで時間積分）。
- **`.koe` 楽器パッド**（`koe_instrument_pad.html` / `koe_instrument_synth.pl`）：時間フリー位相 `.koe` をそのまま楽器にするブラウザ版と純 Perl 48 kHz ステレオレンダラ（出力先は Git 無視の `out/`）。
- **スタジオ**：`carbon_v080_phase_gesture_studio.html`（ダブルクリックで試聴。独立実装のため、ライブラリ側の補正 3〜5 は未反映）。

### 6.1 v0.8.0 の補正メモ（実測で確認した根本原因）
- **`ん`・単独 `っ` でクラッシュ**：`oral` チャンネルだけ `kind` を持たず、2.5 ms 動力学ループの `oral.kind.startsWith(...)` が `undefined` を踏んでいた。全モーラ種別の `oral` に `kind`（`nasal` / `glottal_stop` / `none`）を付与し、声門閉鎖が F1 ピンチ（口腔閉鎖専用）を起こさないことも明示。
- **口蓋化 CCV の C-center −37.6°**：旧モデルは C-C 結合を `0.75·0.45` に減衰（逆位相平衡の必要条件 `K_CC ≥ K_CV/2` を満たせない）し、さらに CLO だけが REL からの反発を受けるため鏡映対称が崩れていた。`{C1=CLO, C2=グライド}` を同形の 2 振動子系（V 引力＋相互逆位相、解放＝グライド開始）に改め、非対称な初期値からでも C-center は `K_CC` に依らず 0° に緩和（RK4 実測 |C-center| < 0.02°）。
- **`vocaltrax44` が `areaTrajectoryFn is not a function`**：`runPowerNormalizedVocalTraxWithProof(source, areaTrajectoryFn(n), opts)` に「フレーム配列＋hop」を渡し、存在しない `.output` を読んでいた。サンプル毎コールバック（フレーム保持）に直し、戻り値 `{ samples, certificate }` から受動性証明を取得、鼻音ゲートも 44 区間断面へ伝達。
- **`FAIL_DRUNK_SLUR`（重心ドリフト ~1019 Hz/100 ms）**：原因は3つ。(1) 窓が「最初の長いモーラの 55 %」固定で CV 遷移・次モーラ重なりを跨いでいた→ F0/F1/F2/F3 が最も静止した無声化・鼻音・子音のない母音核（最大3モーラ・中央値判定、遷移窓しか無ければ `INCONCLUSIVE_NO_STEADY_NUCLEUS`）へ。(2) `referenceVowel` 未指定で /i, u/ の F1 を咽頭ブームと誤判定→ ARIS は同母音・同 F0 基準、VocalTrax44 は同エンジンで基準を再合成した超過分で判定。(3) メーターの重心推定は固定 80 Hz グリッドで読むため、F0 倍音列とエイリアスして**完全に静止した /u/ でも窓を 4 ms ずらすだけで 4〜3100 Hz/100 ms と暴れる**→ 倍音 `k·F0` 上で読む重心ドリフトを `.koe2` 側で計算（旧値は `legacyGridCentroidDriftHzPer100ms` に残置、v0.7.0 の `haruko_gap_audit.mjs` は無改変）。閾値（ブーム 6.5 dB・ドリフト 320 Hz/100 ms・ジッタ 2.5 %・ギャップ -18/-14 dB）は据え置きで、フォルマント掃引・低域ブーム・非静止窓は PASS しない（テスト 8）。
- **子音開放のタイミングとコアーティキュレーション計測**：単子音の開放膝が `22° + 0.46·span`（約 77°）で、リングの REL 位相（`θ_local = span`）と不整合だった（促音側は既に `≈ span`）→ 全モーラで `span` に統一。先行母音は次モーラのトリガ角（Kröger）で譲るように変更。`progressAtRelease` は「V1→V2 軸への射影（V1→V2 遷移の完了率）」で測る（旧式は直前子音の舌位置引力と慣性で 0 に張り付いた）。`/fu/` で 0.40（要件 > 0.35）。
- **既知の限界**：極端に速い発話では 48 ms 以上の静止母音核が無く `INCONCLUSIVE_NO_STEADY_NUCLEUS`（PASS ではない）になる短文がある。スタジオ HTML は独立実装で、上記 3〜5 のライブラリ修正は未反映。
