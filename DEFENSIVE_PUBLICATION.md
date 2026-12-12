# 防衛公開・技術開示書 / Defensive Publication & Technical Disclosure: TTS-LABO (`KOE1` / `koe-meta` / `Astra` / `Differential Mirror`)

- **文書種別 / Document Type**: 公知化を目的とする防衛公開技術文書 / Defensive Publication for Prior-Art Dedication
- **公開日 / Publication Date**: 2026-12-12
- **発明者・公開者 / Author & Discloser**: 山本 泰弘 / Yasuhiro Yamamoto (`poidowl`)
- **対象リポジトリ / Repository**: `https://github.com/poidowl/TTS-LABO`
- **対象コミット・タグ / Target Commit or Release Tag**: `2c6739426e893a76cf9dcb5b674f128e31c6eea8` (`main` base commit at publication)
- **外部アーカイブ識別子 / Permanent Archive Identifiers**:
  - Zenodo DOI: `Pending archival / 公開後に追記予定`
  - Software Heritage SWHID: `Pending archival / 公開後に追記予定`
  - Internet Archive (Wayback Machine): `Pending archival / 公開後に追記予定`
- **関連国際特許分類 / Relevant IPC & CPC Classifications**:
  - `G10L 13/00`, `G10L 13/02`, `G10L 13/047` (Speech synthesis; sinusoidal, parametric, and physical waveguide synthesis)
  - `G10L 19/02`, `G10L 19/06`, `G10L 19/08`, `G10L 19/16` (Speech spectral analysis-synthesis, harmonic/aperiodic coding, intermediate container formats)
  - `G10L 21/003`, `G10L 21/013` (Voice quality, pitch, vocal-tract length, and voicing-mode transformation)
  - `G10L 25/60` (Speech quality evaluation and automated falsifier auditing)
  - `G06F 8/41`, `G06F 40/10` (Self-describing domain languages and deterministic AST compilation)

## 1. 防衛公開宣言 / Statement of Defensive Publication

本文書は、日本国特許法第29条第1項第3号（電気通信回線を通じた公衆利用可能化）、米国特許法（35 U.S.C. § 102(a)(1)）、欧州特許条約（EPC Article 54(2)）および各国特許法における先行技術（Prior Art）を構成させることを目的として、音声表現データ構造、自己記述型メタフォーマット、PCM非展開バイト列音声シェーダ、サブフレーム遷移雑音抑制、盲目クロスバンド時間ずれ修復、形式検証付き音響軌道コンパイラ、および零FFT差分監査システムの構成と変形例を公衆に開示するものである。本開示により、第三者が同一または実質的に均等な構成・周辺改良構成について排他的特許権を取得することを防止する。

This document publicly discloses data structures, algorithms, system architectures, and generalized embodiments for perceptual speech intermediate representations, self-describing voice meta-formats, PCM-free byte-level voice shaders, sub-frame transition noise clamping, blind cross-band temporal desynchronization repair, formally verified acoustic trajectory compilation, and zero-FFT differential falsifier auditing. It is published to establish prior art worldwide under Japanese Patent Act Article 29(1)(iii), 35 U.S.C. § 102(a)(1), EPC Article 54(2), and corresponding international statutes, thereby preventing any third party from obtaining exclusive patent rights over the disclosed subject matter or obvious variations thereof.

## 2. 技術体系の全体像 / Architectural Overview

本システムは、録音波形テーブル（0 Byte）および学習済みニューラルネットワーク重み（0 Byte）に依存せず、聴覚知覚尺度（蝸牛ERB尺度および聴神経低域位相ロック特性）に基づく固定サイズの知覚フレームバッファ（知覚Gバッファ：`KOE1`）を終端契約（Bedrock Contract）として定義し、上位の意味・調音・軌道表現と下位の軽量波形合成器（声レンダラ）および直接バイト変形処理（シェーダ）を分離する音声生成・編集・監査アーキテクチャである。

The disclosed architecture decouples high-level linguistic, articulatory, emotional, or mathematical voice ontologies from low-level waveform generation by establishing a compact perceptual frame buffer ("voice G-buffer", `KOE1`) requiring zero recorded PCM tables and zero learned neural weights. Upstream resolvers, trajectory compilers, and byte-level shaders operate directly on or compile down to this perceptual buffer, while a lightweight deterministic renderer reconstructs time-domain PCM audio.

| 階層 / Layer | 代表モジュール / Representative Modules | 技術的役割 / Technical Role |
| :--- | :--- | :--- |
| **自己記述・台本・調音層 / Ontology & Articulatory Layer** | `koe-meta`, `KoeScript`, `A005`, `Air Tracer`, `Astra Solo 02` | 任意軸 `@axes` と安全数式AST `@reduce` の携行、調音ジェスチャ符号化、1D声道導波路合成およびPARCOR逆推定 / Carries user-defined `@axes` + `eval`-free `@reduce` ASTs, gesture tokens, and 1D waveguide synthesis |
| **形式検証・軌道圧縮層 / Trajectory & SMT Schedule Layer** | `KTR1`, `KWP1`, `Clock 01/02`, `Bridge 01/02`, `Motion 01`, `Kick 01` | 区間横断ノット配分、曲率からの内在時間復元、Z3（SMT）検証付きステップ上限保証コンパイル / Cross-run knot budgeting, curvature timing, and SMT-verified step-bounded duration compilation |
| **知覚基底・直接シェーダ・修復層 / Perceptual G-Buffer & Shader Layer** | `KOE1` (v1/v2), `K22A`, `H24A`, `E24A`, `koe_shader`, `Relink 01` | 52 B/10 ms 知覚フレーム保持、PCM非展開の有声⇔無声双方向変換・声道シフト、遷移雑音天井、3 kHz盲目時間修復 / 52 B/10 ms perceptual buffer, PCM-free byte shaders, sub-frame noise ceilings, and blind cross-band warp repair |
| **軽量声レンダラ層 / Compact Voice Renderer Layer** | `renderKoeToWav` (JS), `astra.py` (Python), `voice.rs` (Rust) | ケプストラム最小位相＋低次位相残差＋連続位相積分＋電力相補OLAによる時間領域波形復元 / Cepstral minimum-phase + low-harmonic phase residual + continuous phase + power-complementary OLA synthesis |
| **零FFT監査・顕微鏡層 / Zero-FFT Metrology & Audit Layer** | `mirror_audit`, `lag_rgb`, `MIMI 0.1`, `cross_band_link` | 理想参照棚0%誤爆ゲートによるGoodhart防止監査、無音越え連結不変性、$O(1)$ 累積和3層対数ラグRGB骨格 / Goodhart-safe differential mirror, cross-pause invariance, and $O(1)$ 3-tier log-lag RGB analysis |

## 3. 個別発明の技術開示 / Detailed Technical Disclosures

### 開示1：知覚フレームバッファ構造および極小声レンダラ / Disclosure 1: Perceptual Speech Frame Buffer (`KOE1` / `K22A` / `H24A`) & Lightweight Voice Renderer

#### 課題と解決手段 / Problem & Solution
従来の波形接続型TTSやニューラルボコーダは大容量の録音コーパスまたは数百万〜数億パラメータの重み行列を要し、従来の低ビットレート音声符号化は声質変形時の位相破綻や高域摩擦音のフレーム周期変調（バズ音）を生じやすかった。本構成は、人間の聴覚が識別可能な情報量のみを10 msあたり52バイト（5.2 KB/s）の固定長レコードに格納し、6〜16 KB規模の純粋な数値計算レンダラで高品質な音声波形へ書き起こす。

Conventional concatenative and neural vocoders require large corpora or multi-megabyte weight tensors, while classical parametric vocoders suffer from phase incoherence and 100 Hz frame-rate amplitude modulation buzz during voice transformation. The disclosed format stores perceptually sufficient speech cues in a fixed 52-byte record per 10 ms hop (5.2 KB/s), rendered directly to PCM by a 6–16 KB deterministic decoder.

#### 具体的な構成 / Concrete Specification
1. **バイナリ構造（`KOE1`）**:
   - **16バイトヘッダ**: ASCIIマジック `"KOE1"`（4 B）、バージョン番号 `Uint16LE`（2 B、`v1=1`, `v2=2`）、サンプリング周波数 `sampleRate` `Uint32LE`（4 B、4,000〜192,000 Hz）、総サンプル数 `totalSamples` `Uint32LE`（4 B）、フレームホップ長 `hopSamples` `Uint16LE`（2 B、既定10 ms相当）。
   - **52バイトフレーム（10 msごと）**:
     - `f0`（2 B, `Uint16LE`）: $1/32\text{ Hz}$ 刻みの基本周波数（`0` は無声区間）。
     - `attackTilt`（1 B, `Uint8`）: フレーム前半5 msと後半5 msのエネルギー比 $E_{\text{front}} / (E_{\text{front}} + E_{\text{back}})$。無声破裂音 `/p, t, k/` 等の鋭い立ち上がりを保持する。
     - `shimmer`（1 B, `Uint8`）: 隣接ピッチ周期の振幅揺らぎ指標。
     - `voicedErb[28]`（28 B, `Uint8[28]`）: Glasberg & Moore 蝸牛ERB尺度（$70\sim 10,800\text{ Hz}$ 等間隔28帯域）における有声調波の対数振幅（$-95.0\text{ dB}$ 起点、$0.5\text{ dB}$ 刻み）。
     - `lowPhase[8]`（8 B, `Uint8[8]`）: `voicedErb[28]` の量子化包絡から実ケプストラム窓掛け（ヒルベルト変換）により一意に導出される因果的最小位相スペクトル $\phi_{\text{mp}}(f)$ に対する、聴神経位相ロック帯域（第1〜第8倍音 $H_1\dots H_8$）の声門位相残差 $\Delta\phi_m \in [-\pi, \pi)$。エンコード時は多倍音重み付き時刻原点 $\Phi_0$ をグリッド探索＋Newton-Raphson法で最適化し、隣接有声フレーム間の位相ドリフトを制限する。
     - `airErb[12]`（12 B, `Uint8[12]`）: ピッチ周期予測成分 $\alpha x(t-T_0) + \beta x(t+T_0)$ を差し引いた非周期残差（息・ささやき・摩擦子音）の蝸牛ERB 12帯域（$70\sim 11,000\text{ Hz}$）パワー密度。`KOE1 v2` では局所ERB帯域幅 $\text{ERB}_{\text{Hz}}(f) = 24.7(0.00437 f + 1)$ 当たりのFFTビン密度で正規化し、高域密度膨張を防止しつつParsevalエネルギー保存を満たす。
2. **レンダリング処理（`renderKoeToWav` / `astra.py`）**:
   - 連続する有声区間全体でリセットなしの単一サイクル位相積分器 $\theta(n)$ を駆動し、フレーム境界では振幅の二乗平均補間（電力保存補間 $\sqrt{(1-\alpha)A_0^2 + \alpha A_1^2}$）により線形補間特有の $-0.8\text{ dB}$ 中間ディップを解消する。
   - 第1〜第6倍音は $\phi_{\text{mp}}(m f_0) + \Delta\phi_m$、第7〜第8倍音は $-\pi/2$ 基準への滑らかなブレンド、第9倍音以上は純粋な最小位相 $\phi_{\text{mp}}(m f_0) - \pi/2$ を用いて加算合成し、C1連続な周期シマー変調を適用する。
   - 非周期成分は電力相補窓（$\sin^2 + \cos^2 \equiv 1$）を用いた50%オーバーラップ加算（OLA）で100 Hzフレーム変調バズを排除し、`attackTilt` によるフレーム内前後ゲイン傾斜と声門周期包絡変調 `glottalEnv` を乗算して有声波と合成する。
3. **同容量52バイト拡張フォーマット（`K22A`）および直接倍音拡張（`H24A`）**:
   - `K22A`: 先頭40バイトを `KOE1` と完全互換に保ったまま、残り12バイトを「フレーム内最大非周期コード1バイト＋22帯域分の4ビット相対減衰ニブル11バイト（`15`=ピーク、1段 $4\text{ dB}$、`0`=無音予約、保存下限 $-115\text{ dB}$）」に割り当て、52バイトのまま弱い無声音の周波数分解能とダイナミックレンジを拡張する。
   - `H24A`: 有声フレームのみ第1〜第24倍音の直接測定振幅（24 B）と連続位相基準の位相差（24 B）を後置チャンクとして付加し、低ビットレート基底と高精度倍音再現を両立させる。

### 開示2：自己記述型音声メタデータ構造および `eval` 不使用の決定論的AST還元器 / Disclosure 2: Two-Layer Self-Describing Voice Meta-Format (`koe-meta`)

#### 課題と解決手段 / Problem & Solution
従来のSSML、歌声合成スコア、またはボコーダ中間ファイルは、フォーマット設計者が固定したパラメータ語彙（ピッチ、音量、固定感情タグ等）しか表現できず、新しい制御概念（独自の感情空間、物理音響数式、空間距離と怒りの連動、MIDIノート等）を導入するたびにパーサとレンダラ双方の改修が必要であった。`koe-meta` は、**出口の固定契約（`KOE1` 52 B/10 ms）だけを固定し、入力側の制御軸定義（`@axes`）と基底への還元数式AST（`@reduce`）をデータファイル自身が携行する二層自己記述データ構造**により、レンダラ無改修で任意の音声世界観（オントロジー）を実行可能にする。

Traditional TTS markup (e.g., SSML) and vocoder parameter files enforce a fixed parameter schema chosen by the format designer. `koe-meta` introduces a two-layer contract: (1) a fixed perceptual framebuffer output contract (`KOE1`), and (2) an embedded self-describing ontology header (`@axes` + `@reduce`) carried inside the `.koe` payload itself, compiling arbitrary author-defined coordinate axes into `KOE1` frames via a sandboxed, `eval`-free mathematical AST evaluator.

#### 具体的な構成 / Concrete Specification
1. **自己記述ヘッダと安全ASTコンパイラ（`expr_eval.mjs`）**:
   - `@ontology`（世界観識別子）、`@axes`（初期値・最小最大範囲 `[min..max]`・物理単位 `Hz`, `kHz`, `ms`, `erb`, `dB`, `st` を持つ数値軸およびテキスト/記号軸の宣言）、`@let`（中間変数定義）、`@solver`（生理不変量制約ソルバの有効化）、および `@reduce { ... }`（基底パラメータへの写像式ブロック）をファイル内に記述する。
   - 数式評価器は `eval()` や動的コード生成（`new Function()`）を一切使用しない決定論的トークナイザ＋再帰下降ASTコンパイラで構成され、任意コード実行脆弱性を排除しつつ、蝸牛ERB変換関数 `erb(f)` / `hz(e)`、ERB空間上のガウス共鳴峰描画関数 `bump(fHz, centerHz, widthErb, gainDb)`、MIDI周波数変換 `mtof(note)`、`smoothstep`、`lerp`、三項演算子をネイティブ提供する。
2. **単一リゾルバ（`resolveMetaKoe`）による4形態統合解決**:
   - **形態1（物理基底直結）**: `"KOE1"` バイナリまたは `@bedrock: KOE1-BASE64` を解釈ゼロでレンダラへ直結。
   - **形態2（直接音場ラスタライズ）**: `@reduce` 内に周波数 `f` の関数として `erb(f)` / `air(f)` が定義されている場合、音素や辞書を介さず28帯域ERB＋12帯域Airへ数式から直接ラスタライズ。
   - **形態3（記号・韻律・生理制約ソルバ還元）**: `pitch`, `mora`, `tract`, `voicing`, `silk`, `breath` 等への還元式から可変 `dt` ベクターキーフレームを生成し、調音グライド補間および生理不変量制約ソルバを経て `KOE1` を出力。
   - **形態4（ヘッダゼロ・プレーンテキスト互換）**: ヘッダを持たない1行の日本語テキストや `KoeScript`（`.koes`）もそのまま有効な自己記述データとして解決。
3. **関連する超軽量表現（`@voice` CSS・`A005` ジェスチャ・`Air Tracer` 逆推定）**:
   - 任意の参照音声波形から波形データを一切保持せず約220バイトの声質スタイル定義（`@voice` CSS）のみを抽出する機能、およびWakita PARCOR格子逆フィルタリングにより多セル口腔断面積モーション $A_0\dots A_{23}(t)$ を逆推定して1D結合導波路（口腔＋梨状陥凹＋鼻腔＋Titze CT/TA声帯レジスタ）で体型変換再合成する構成、ならびに閉じた調音動作辞書と顎遅延・舌先行・唇先行（`jawLag`, `tongueLead`, `lipLead`）の非同期3器官オフセットのみを記録する可変長ジェスチャ形式（`KOE1 0xA005`）を包含する。

### 開示3：PCM非展開・知覚バッファ直接変形音声シェーダ / Disclosure 3: PCM-Free Byte-Level Perceptual Voice Shader (`koe_shader`)

#### 課題と解決手段 / Problem & Solution
音声のピッチシフト、声道長変換（かわいさ／性別感調整）、抑揚拡大、ささやき声化、またはささやき声からの有声復元を行う際、従来は一度波形へ復号してから再分析するか複雑な周波数領域ボコーダ処理を介していた。本シェーダは、`KOE1` バイト列を入力とし、波形復号もSTFT再解析も行わず **バイト列からバイト列への純粋関数パス（`.koe → .koe`）** として全変形を完結させる。

Instead of decoding to PCM or running heavy time-frequency re-analysis, `koe_shader` transforms voice identity, prosody, speaking rate, and voicing mode directly as composable byte-array-to-byte-array passes (`Uint8Array -> Uint8Array`) over `KOE1` frames.

#### 具体的な構成 / Concrete Specification
1. **対数中央値アンカー抑揚スケーリング＆ピッチシフト**: 有声フレーム群の $\log_2(f_0)$ 中央値を基準アンカーとし、中央値からの偏差に抑揚倍率 `intonationScale` を乗じ、半音シフト `pitchSemi / 12` を加算して抑揚平坦化・誇張と音高移動を独立制御する。
2. **声門位相残差を温存するERBインデックス平行移動（声道長変換）**: `voicedErb[28]` および `airErb[12]` をERB軸上で非整数インデックス補間シフト（`tractShiftErb`）し、高域シルク傾斜（`silkTiltDb`）を加算する一方、`lowPhase[8]` の声門位相残差バイトは変更せずそのまま保持する。デコード時に新しい `voicedErb` から最小位相が自動再計算されるため、位相破綻なしに声道長（VTL）のみが伸縮する。
3. **有声調波⇔無声息成分の双方向エネルギー移送（`whisperMix`）**:
   - **正方向（有声→ささやき化、`whisperMix > 0`）**: `voicedErb` の各対応帯域パワーを減衰オフセット付きで `airErb` 側へ電力加算移送し、`voicedErb` を減衰（完全ささやき時は `f0 = 0` 化）させる。
   - **負方向（無声ささやき→有声注入、`whisperMix < 0` / `voice_inject`）**: `f0 == 0` かつ中域 `airErb` パワーが閾値（例：$-58\text{ dB}$）を超える無声発話フレームを検出し、発話中央値ピッチにフレーズ弧 $\sin(\pi k / N)$ を重畳した合成 $F_0$ を注入するとともに、`airErb` の包絡形状から高域減衰傾斜を付与して `voicedErb` を逆生成し、無声ささやきデータから有声発話を復元する。
4. **ヘッダ書き換えのみによる非劣化話速伸縮**: フレームデータを再量子化せず、ヘッダ内の `hopSamples` と `totalSamples` のみを比率更新することで、音高・フォルマント・位相を一切劣化させずに再生速度を伸縮する。

### 開示4：サブフレーム2帯域雑音天井クランプおよび高域遷移異音検出 / Disclosure 4: Sub-Frame Dual-Band Noise Ceiling Clamp (`E24A`) & High-Frequency Transient Detector (`MIMI 0.1`)

#### 課題と解決手段 / Problem & Solution
10 msフレーム単位のパラメトリック合成では、有声区間から無声区間へ切り替わる境界（`f0 > 0 → f0 = 0`）において、フレーム内の時間解像度不足により3 kHz以上の高域に不自然な「ザッ」という短時間雑音バーストが発生しやすい。フレーム全体を狭めるとビットレートが急増し、単純な時間平滑化では破裂音の子音アタックまで鈍る。`E24A` は有声倍音経路に一切触れず、わずか `+800 B/s` のサブフレーム雑音天井サイドカーで遷移異音のみをピンポイント抑制する。

Frame-based vocoders frequently emit audible high-frequency noise bursts (`> 3 kHz`) across voiced-to-unvoiced transitions due to 10 ms framing coarseness. `E24A` eliminates these boundary bursts at an overhead of only `800 B/s` without dulling plosive transients or touching harmonic synthesis.

#### 具体的な構成 / Concrete Specification
1. **2.5 msサブフレーム2帯域RMS天井（`E24A`）**:
   - エンコード時、原音を遮断周波数 $2,200\text{ Hz}$ の線形位相FIRローパスフィルタ（例：49タップ）とその相補ハイパス残差で低域・高域の2帯域に分離し、メインフレーム（10 ms）の1/4にあたる **2.5 ms（24 kHzで60サンプル）ごと** に各帯域のRMSレベルを $1\text{ dB}$ 刻み1バイト（$-120\sim 0\text{ dBFS}$、計2 B / 2.5 ms）で記録する。
   - デコード時、合成された非周期雑音ストリームを同じフィルタで2帯域に分離し、2.5 msブロックごとの合成雑音レベルが記録天井値を $5\text{ dB}$ 超上回った場合のみソフト減衰を開始し、$10\text{ dB}$ 以上の超過では記録天井値 $+3\text{ dB}$ に収まるようゲインをクランプしたうえ、ブロック境界クリックを防ぐ短窓（13サンプル）移動平均でゲイン包絡を平滑化して再合成する。
2. **短時間高域異音自動監査器（`MIMI 0.1`）**:
   - 5次Butterworth 3 kHzハイパスフィルタ通過後の非重複5 ms RMSを測定し、$-60\text{ dBFS}$ 超かつ①同期原音比 $+9\text{ dB}$ 超（`REF` モード）、または②原音なしで前後10 msガード区間を除外した外側各40 ms中央値比 $+15\text{ dB}$ 超（`SOLO` モード）の区間を検出し、10 ms以内の近接違反をクラスタリングして最大違反幅 `violation_db` 位置を特定する。

### 開示5：参照音源不要の3 kHzクロスバンド時間ずれ盲目推定・修復 / Disclosure 5: Blind Cross-Band (`3 kHz`) Temporal Desynchronization Estimation & Inversion (`Link 01` / `Relink 01`)

#### 課題と解決手段 / Problem & Solution
合成音声や変換音声において、低域（主に声帯・第1/第2フォルマント領域）と高域（3 kHz以上の高次共鳴・摩擦気流領域）の包絡運動タイミングがわずか10〜30 ms逆方向にずれる（脱同期する）だけで、単一帯域のスペクトル誤差が小さくても人間の聴覚には強い違和感（人工的な分離感）として知覚される。`Relink 01` は、**原音も音素ラベルも一切参照せず（完全ブラインド）、単一の `KOE1` ストリームのみから低域・高域間の相対時間ワープ量を推定し逆変換で修復する**。

Even 10–30 ms of opposing temporal drift between low-frequency (`< 3 kHz`) and high-frequency (`>= 3 kHz`) spectral envelopes degrades perceived naturalness ("cross-band desync"). `Relink 01` blindly estimates and inverts this relative timing warp from a single `KOE1` stream without reference audio, transcripts, or phonetic alignments.

#### 具体的な構成 / Concrete Specification
1. **境界隣接チャネル差分分散による盲目ワープ推定**:
   - 一定長（例：160 ms＝16フレーム）以上の連続有声区間ごとに、端点を固定した単調時間ワープ写像対 $u_{\pm}(t) = t \pm d \sin^2(\pi t / (N-1))$（$d \in \{-D, \dots, +D\}$、例：$D=3$ フレーム）を仮定する。
   - 3 kHz分割境界を挟んで隣接する有声ERBチャネル対（例：チャネル21と22）および非周期Airチャネル対（例：オフセット47と48）のみを抽出し、候補シフト量 $d$ で逆ワープした際の隣接チャネル間デシベル差系列 $e_j(t)$ の中央値からの平均絶対偏差（MAD）に正則化ペナルティ $\lambda |d|$（例：$\lambda = 0.12$）を加えたコスト関数 $J(d) = \text{mean}|e(t) - \text{median}(e)| + \lambda |d|$ を最小化する。
   - 無補正コスト $J(0)$ に対する改善幅 $J(0) - J(d^*)$ が所定の閾値（例：$1.0$）以上である有声区間のみ、3 kHz未満の全帯域と3 kHz以上の全帯域（有声ERBおよび非周期Air双方）に逆時間ワープ補間＋再量子化を適用し、`f0`・`lowPhase`・`attackTilt`・`shimmer`・総フレーム長を完全不変に保つ。
2. **時間領域クロスバンド包絡速度コヒーレンス監査（`cross_band_link`）**:
   - WAV波形から直接、3 kHz Linkwitz-Riley（`LR4` / `LR8`）クロスオーバーで低域包絡と高域包絡を抽出し、両包絡の時間微分ベクトル間のコサイン類似度（`diffCosine`）によって人間音声の同期性（コヒーレンス）と合成器の帯域脱同期をFFTなしで即座に判定する構成も併せて開示する。

### 開示6：音響軌道の区間横断圧縮・曲率時計・Z3（SMT）検証付きステップ上限保証コンパイラ / Disclosure 6: Trajectory Compression, Curvature Clocking & SMT-Verified Step-Bounded Schedule Compilation (`KTR1` / `Clock 01-02` / `Bridge 01-02` / `Kick 01`)

#### 課題と解決手段 / Problem & Solution
固定10 msフレーム列の時間伸縮では子音や息が不自然に間延びし、逆に時刻なしターゲット列を任意の指定時間長へ割り当てると、フレーム丸め誤差によるターゲット順序逆転や、1フレームあたりの急激なピッチ・スペクトル跳躍（生理的不連続）が生じる。本構成は、音響軌道の幾何学形状からの時間復元と、SMTソルバ（Z3）で形式検証された整数補間・時間配分アルゴリズムによりこの問題を解決する。

Uniform time-stretching smears consonants, while naive retiming of timestamp-free acoustic targets introduces rounding inversions or unphysiological frame-to-frame jumps. The disclosed trajectory stack separates ordered acoustic states from timing and compiles them to exact frame budgets with formally verified invariants.

#### 具体的な構成 / Concrete Specification
1. **区間横断ヒープ配分軌道（`KTR1`）とインパルス・距離壁再帰（`Kick 01`）**:
   - `KTR1`: 発話内の全有声・無声ランの両端点を保持した上で、残りノット予算を個々のラン内部ではなく発話全体の誤差ヒープで横断的に貪欲配分し、定常母音の圧縮と急峻な遷移の保持を両立する（位相8チャネルは最短円弧補間）。
   - `Kick 01`: 51次元整数状態空間（ピッチ、アタック、シマー、有声28帯域、アンラップ位相8軸、息12帯域）において初期位置と疎な速度変化インパルス（時間または累積移動距離トリガ）のみで軌道を再構成する。
2. **音響曲率と相対強度からの内在時間復元（`Clock 01` / `Clock 02`）**:
   - 時刻情報を剥奪した順序付き有声ターゲット折れ線に対し、等音響距離リサンプリング上で単位接線ベクトルの回転角（平滑化曲率 `turn`）とラン内相対デシベル強度 `strength` を計算し、単位距離あたり経過時間密度 $\exp(\text{turn} + 0.25\,\text{strength})$ の積分から内部時間進行（減速・滞留）をニューラルネットなしで決定論的に復元する（Vivianiの2/3乗則の多帯域音響空間への拡張）。また折れ線長 $L$ と平均曲率 $B$ から $1 + c L (1 + B)$ により有声ラン全体の継続時間を予測する。
3. **Z3（`QF_NIA`）形式検証付き軌道コンパイラ（`Bridge 01/02`・`KWP1 → KOE1`）**:
   - 有声区間を「時刻なしの順序付き状態列」、無声区間を「10 ms固定フレーム列」として交互格納する中間表現 `KWP1` から、要求された総フレーム数 `total` へコンパイルする。
   - 隣接フレーム間の最大変化量上限（`f0` の $1/32\text{ Hz}$ 変化上限、有声28帯域の最大半dB変化上限、息12帯域の最大半dB変化上限）から各エッジの必要最小フレーム間隔 $\lceil |\Delta| / \text{limit} \rceil$ を算出し、無声フレームと最小区間を予約した残余フレームを比例配分＋最大剰余丸めで割り当てる（実行不可能な短時間要求は事前に拒絶）。
   - 非線形整数算術（`QF_NIA`）SMT証明（`bridge.smt2`, `speed.smt2`）により、①ターゲット到着フレームの狭義単調増加と終端一致、②最近傍整数丸め `div(2*j*d + n, 2*n)` の端点範囲逸脱ゼロ、③全隣接サンプル差が指定上限 `limit` を絶対に超えないことを数学的に保証する。さらに固定通過点間の五次多項式停止軌道や先読み最小躍度（Minimum-Jerk）補間（`Motion 01`）を組み合わせ可能とする。

### 開示7：Goodhart防止「差分の鏡」自動監査システムおよび $O(1)$ 3層対数ラグRGB骨格顕微鏡 / Disclosure 7: Goodhart-Safe Zero-FFT Differential Mirror & $O(1)$ 3-Tier Log-Lag RGB Skeleton (`mirror_audit` / `lag_rgb`)

#### 課題と解決手段 / Problem & Solution
音声合成の客観評価指標を増やすほど、人間の自然音声でも誤発火する欠陥指標に合わせて合成器を過剰適合させてしまい、かえって聴感が劣化する「Goodhartの法則」が発生する。また、文末余韻などの時間領域指標は、後ろにポーズと次文を連結しただけで測定窓が次文へ漏れて判定が変わる脆弱性があった。本構成は**「評価軸そのものを理想参照棚で監査するメタ監査ゲート」**と**「無音越え連結不変性テスト」**および**「零FFT 3層対数ラグRGB変換」**を一体化する。

Optimizing TTS engines against unvalidated objective metrics causes Goodhart degradation when metrics falsely penalize expressive human speech or break under multi-sentence concatenation. The disclosed system audits the metrics themselves against an ideal reference shelf before flagging synthesis defects.

#### 具体的な構成 / Concrete Specification
1. **二棚対照Goodhart防止ゲート（`Differential Mirror`）**:
   - 理想参照音声群（`Ideal Shelf`：人間発話や目標品質音声）と実験候補音声群（`Candidate Shelf`）に対し同一の診断軸群（例：C1〜C6およびT1〜T25の計31軸、または78〜93軸の反証器スイート）を同時適用する。
   - **理想棚での発火率が 0%（誤爆ゼロ）かつ候補棚での発火率が 0%超である軸のみを `TRUE_DISCRIMINATOR`（真の欠陥候補軸）として自動承認**し、理想棚で1件でも発火した軸を `IDEAL_FP`（誤爆軸）、両方0%の軸を `NON_DISCRIMINATING` として自動隔離する。
2. **無音越え連結不変性テスト（Cross-Pause Concatenation Invariance）**:
   - 単文 `L1`、単文 `L2`、および無音ポーズ（例：0.3秒）を挟んで連結した `L1 + pause + L2` を合成・計測し、ポーズ境界で区切られたサブフレーム語尾減衰計測等により、単体計測と連結計測で各文の診断結果が不変であることを自動検証する。
3. **零FFT・2パス $O(1)$ 累積和3層対数ラグ $(t \times \tau)$ RGB骨格変換（`lag_rgb`）**:
   - FFT/STFTを一切用いず、1次元音声波形 $x(t)$ を連続する3つの物理時間遅れ階層に写像する：
     - **Tier 1（$\tau = 0.25\sim 2.2\text{ ms}$）**: $O(1)$ 累積和移動平均差分で緩やかな $F_0$ 自己重なりを除去し、ピッチ周期内部の声道共鳴骨格（$F_1, F_2, F_3$・声道長VTL・ピッチだけ上げた裏声偽装の看破）を抽出。
     - **Tier 2（$\tau = 2.2\sim 16.0\text{ ms}$）**: 基本周期リボン $T_0(t)$ と声門閉鎖スナップを追跡。
     - **Tier 3（$\tau = 16.0\sim 780\text{ ms}$）**: モーラ間母音再帰エコーと機械的コピペ硬直性を可視化。
   - 各 $(t, \tau)$ セルを **R（時間反転声門閉鎖非対称性×エネルギー）**、**G（位相ラグ波形/共鳴一致度×エネルギー）**、**B（二階差分乱流・破裂解放・息漏れ×エネルギー）**、**黒（完全閉鎖無音）** のRGBテンソルとして出力し、理想音声との残差 $\Delta\text{Lag}(\text{Candidate} - \text{Ideal})$ を算出する。

## 4. 先回り開示する変形例・拡張実施形態（周辺特許の排除） / Generalized Variations & Preemptive Alternative Embodiments

上記の具体的数値・実装は代表例であり、当業者が容易に置換・拡張し得る以下のすべての変形例・応用形態も本技術開示の範囲として明示的に公知化する。

To prevent third-party surrounding or improvement patents ("design-around" claims), the following generalized parameterizations, architectural substitutions, and downstream system integrations are explicitly disclosed as part of this prior-art dedication:

1. **周波数尺度・帯域数・フレーム構造の一般化 / Generalized Scales, Band Counts & Framing**:
   - フレーム周期を10 ms固定ではなく、$0.5\text{ ms}\sim 50\text{ ms}$ の任意固定長、イベント駆動の可変ホップ長、またはピッチ同期（Pitch-Synchronous）フレームに置換した構成。
   - 周波数分割をERB 28帯域／12帯域に限らず、任意の帯域数（$4\sim 256$ 帯域）および任意の聴覚・対数尺度（Mel尺度、Bark尺度、Greenwood蝸牛位置関数、オクターブ／分数オクターブ分割、線形＋対数ハイブリッド分割）に置換した構成。
   - 低域位相残差の保持対象を $H_1\dots H_8$ に限らず、任意の倍音次数 $H_1\dots H_K$（$K \in [1, 64]$）、固定カットオフ周波数（例：$500\text{ Hz}\sim 6,000\text{ Hz}$ 未満の全倍音）、またはF0適応型倍音数の可変長フィールドとし、整数・浮動小数点・エントロピー符号化（Range Coder / ANS / Huffman）・ベクトル量子化（VQ）・差分PCMで圧縮格納する構成。
2. **位相復元・励振源・フィルタバンク合成の代替構成 / Alternative Phase, Excitation & Filterbank Renderers**:
   - ケプストラム最小位相に加え、パラメトリック声門流微分モデル（Fant LFモデル、Rosenbergパルス、CALM因果/反因果線形モデル）の解析的位相と声道最小位相を分離・合成する構成。
   - 非周期成分および有声成分の合成において、IFFT OLAの代わりに時間領域IIR/FIRフィルタバンク、Linkwitz-Riley多段クロスオーバー（`LR4` / `LR8`）、加算正弦波バンク、または軽量ニューラルポストフィルタ／DSPハイブリッド段を後置する構成。
   - `E24A` のサブフレーム雑音天井を2帯域・2.5 msに限らず、任意のサブフレーム分割比（メインフレームの $1/2\sim 1/16$）および $1\sim 16$ サブバンドの包絡上限またはクレストファクタ制限としてメインフレーム内にインライン統合する構成。
   - `Relink 01` のクロスバンド分割周波数を3 kHz以外の任意境界（$1.5\text{ kHz}\sim 5.5\text{ kHz}$）または複数境界（3帯域以上の多段相対時間ワープ推定）に拡張し、非対称時間ワープ関数（スプライン、ベジエ、区分線形ワープ）をL1/MAD/Huber損失や相互情報量で盲目推定する構成。
3. **LLM・自律配信・マルチエージェント閉ループ統合 / LLM, Autonomous Streaming & Closed-Loop Self-Evolution**:
   - 大規模言語モデル（LLM）やマルチモーダルAIエージェントが、自然言語応答と同時に自己記述型 `.koe`（`@axes` / `@reduce` AST）、`KoeScript`（`.koes`）、`KWP1` 軌道、または `A005` ジェスチャバイト列を直接トークン生成またはツール出力し、フロントエンドや配信クライアント上の軽量声レンダラへストリーミング送信して低遅延発話する構成（複数AI話者による自律掛け合い・漫才・司会配信システムを含む）。
   - 視聴者コメント、感情推定値、アバター姿勢・表情ブレンドシェイプ、またはゲーム内空間座標（距離・遮蔽・ドップラー）を、リアルタイムで `@axes` 変数または `koe_shader` パラメータへバインドして音声ストリームを動的変調する構成。
   - **自律進化ループ（Self-Evolving TTS Loop）**: LLMまたは最適化エージェントが、`Differential Mirror`（理想棚誤爆0%ゲート通過済みの反証器群）と `lag_rgb` / `MIMI 0.1` / `Relink` の診断出力をフィードバック信号として受け取り、人間の介入なしに音声合成エンジンのソースコード、調音ルール、または `@reduce` 数式ASTを自動修正・検証・採用する閉ループ開発システム。
4. **実行環境・ハードウェア展開 / Execution Targets & Hardware Acceleration**:
   - ブラウザ内の WebAudio `AudioWorklet`、WebAssembly（WASM）、WebGPU Compute Shader、モバイル端末、組み込みマイコン・DSP（ARM Cortex-M、RISC-V、ESP32等のFPU/固定小数点演算器）、FPGA/ASIC、およびWebRTC等の超低帯域リアルタイム音声通信プロトコル上で上記フォーマット・シェーダ・レンダラを実行するすべての実施形態。

## 5. ライセンスと利用関係 / License Notice

リポジトリ内のソースコードは同梱のライセンスファイル（`LICENSE`）に従って提供される。本技術開示書に記載された技術思想・アルゴリズム・データ構造の公開は、第三者による排他的特許権の取得を阻止するための公知化措置である。

The source code in this repository is licensed under the accompanying `LICENSE` file. The publication of the technical concepts, data structures, and algorithms in this disclosure dedicates their prior-art status to the public domain of technical knowledge to preclude exclusive patent appropriation by third parties.
