# SPECIFICATION FOR PROJECT GENESIS (`Genesis 02`) — 132-Byte Maxi-FS01 位相連続スプライス・子音アンカー伸縮・脱補助輪仕様書

- **対象ブランチ / 対象ファイル**: `origin/Genesis` (`concepts/live/maxi.py`, `concepts/genesis/say.py`, `concepts/genesis/check.py`)
- **策定元**: `core` (`v1.0.0-core` / Cinderella Glassbox Ear `v0.8` & 9-Gate Unified Gate)
- **目的**: 定型句の組み替え（連続スパン接続コスト `0` 中心の初期40文）から **「素材と文型を共有しない生放送の初見台詞」** へ移行した瞬間に発生する **① 非連続モーラ接続境界の位相断崖・ピッチ段差、② 子音の一様複製/圧縮による破裂二重鳴り・歯擦音潰れ、③ `10 ms` 線形振幅 L2 評価のスペックル誤爆とクリック見逃し、④ 外部クエリエンジン補助輪への実行時依存** を、既存の秘密バンク（`maxi-v1-0`, `maxi-v1-1` の `1,000` JSON シャード）を再収録せず後方互換のまま解決する。

## 1. 現行 `Genesis 01`（`93928d0` / `af12e4f`）のバイナリ前提（不変条件）

既存の秘密バンク資産と `spark.cjs` レンダラをそのまま活かすため、以下の **132-Byte Maxi-FS01** フォーマットと隔離原則は `Genesis 02` でも 1バイトも変更しない。

| 領域 | バイト範囲 | 型・量子化仕様 | 備考 |
| :--- | :---: | :--- | :--- |
| **Header** | `0..15` (`16 B`) | `b"FS01"` + `<u4 sr=48000` + `<u4 sampleCount` + `<u4 rowCount` | `10 ms` hop（分析 `24 kHz / 240 smp`、合成 `48 kHz / 480 smp`） |
| **24 Sinusoidal Atoms** | `0..95` (`96 B`/row) | `24` × `[freqQ: <u2 (0.25 Hz), magQ: u1, phQ: u1]` | `magQ = clip(round(40*log10(max(v,1e-9))+210), 0, 255)`、`phQ = round(rad*128/pi) mod 256` |
| **36 Residual Bands** | `96..131` (`36 B`/row) | `36` × `resQ: u1` (`edges = 400 * 30**(i/36) - 200 Hz`) | `20 ms` 周期 Hann 窓残差 RMS |
| **秘密隔離境界** | Git 外 (`0o077`) | `NUKUMI_PRIVATE_VOICE_DIR/maxi-v1-[01]/%04d.json` | リポジトリへはコード・数値統計のみ出力（音声・`.koe` コミット厳禁） |

## 2. 現行実装（`maxi.py` / `say.py`）に潜む 5つの構造欠陥（診断一覧）

| # | 該当箇所 | 現行コードの挙動 | 初見の生放送台本で起きる破綻 |
| :---: | :--- | :--- | :--- |
| **D1** | `maxi.py:41-52` `grid(line)` | `t += round(m[3]*93.75) + round(m[4]*93.75)` で子音尺 `m[3]` と母音尺 `m[4]` を合算して捨て、`[start, end)` のみ保存 | モーラ内の **CV 境界（子音終了フレーム `c_len`）が消失**し、後段で子音と母音を別々に保護・伸縮できない |
| **D2** | `maxi.py:98` `compile_line` | `rows[np.floor((np.arange(b-a)+.5)*len(rows)/(b-a)).astype(int)]` によるモーラ全体の最近傍フレーム丸コピー／間引き | ① 伸長時に無声破裂音 `/p, t, k/` のバーストフレームが2回複製され**二重クリック化**、② 短縮時に歯擦音 `/s, ɕ, tɕ, ts/` が `< 40 ms` に潰れて子音脱落（`core` 反証済みの `H13-v0a` と同一） |
| **D3** | `maxi.py:24-34, 78-99` `encode` & `compile_line` | 貪欲法（振幅順）で並んだ24アトムを周波数ソートせず、非連続スパン接続（コスト `+5`）やフレーム複製時も `freqQ`・`phQ` を無補正のまま代入 | ① アトム番号がフレーム毎に入れ替わり軌道追跡不能、② ドナー音高 $h_{\text{src}}$ と目標音高 $H_{\text{tgt}}$ の差（`0.5〜3.0 st`）が**階段状のピッチ段差**として露出、③ `phQ` が $\omega\Delta t$ と整合せず `10 ms` 境界で OLA 位相打ち消し＆クリック（`MIMI_01` / `H7-v1`）発火 |
| **D4** | `maxi.py:135-140` `experiment` | `10 ms`（`240 smp`）単フレーム線形振幅 STFT の発話全体正規化ユークリッド距離 `median_distance` のみで品質判定 | ① 同一包絡の確率的息シード差でレイリー揺らぎ誤差が水増し（`H4-v0a` 罠）、② 逆に発話中1箇所の鋭いスプライス異音は全体ノルムに埋もれて**見逃される** |
| **D5** | `maxi.py:95-99` & `say.py:35-36` | `compile_line` がバックトレース逆順のまま `trace` に `append` し、`say.py` 側だけが `trace.reverse()` を呼ぶ | `compile_line(bank, line, trace)` を直接呼ぶ外部呼び出しやテストで **`trace` の時系列が逆転**する API 非対称バグ |

## 3. `Genesis 02` 改修仕様（既存バンク無再収録・完全後方互換）

### 3.1 CV 分離アンカー付き非線形モーラ伸縮（D1・D2 の解決）

1. **既存 JSON シャード後方互換の CV 境界推定 `infer_cv_split(rows, target_c_frames)`**:
   - 新規バンク生成時は `units` に子音フレーム数 `c_src = round(m[3] * 100)` を併記可能としつつ、既存の `5` 要素タプル `[key, ctx, a, b, hexdata]` を読む場合は各フレームの低中域アトム電力（`freqHz < 2200`）と高域残差電力（`bytes 96..131`, `fc >= 2400 Hz`）の比から無声子音区間 `[0, c_src)` と有声母音核 `[c_src, L_src)` を自動分離する（母音単体モーラ `key[0] == ""` は `c_src = 0`）。
2. **子音 `1:1` 保護 ＋ 母音核連続補間（Gay/Klatt & `H13-v1` 則）**:
   - 目標モーラ長 $L_{\text{tgt}} = b - a$、目標子音長 $c_{\text{tgt}} = \operatorname{clip}(\text{round}(m_3 \cdot 100), c_{\min}, L_{\text{tgt}} - v_{\min})$ とする。
   - 無声歯擦音・破擦音（`s, sh, ch, ts`）は $c_{\min} = 4$ フレーム（`40 ms`）、破裂音・弾き音は $c_{\min} = \min(c_{\text{src}}, 2)$ フレーム、有声母音核は最低周期フロア $v_{\min} = \max(3, \lceil 6.5 \cdot 100 / F_{0,\text{Hz}} \rceil)$ フレームを保証する。
   - 子音部 `[0, c_src)` は**フレーム複製を禁止**し、バースト先端フレームを `1:1` で配置（閉鎖無音フレームのみ伸縮可）する。
   - 母音部 `[c_src, L_src)` のみを $v_{\text{tgt}} = L_{\text{tgt}} - c_{\text{tgt}}$ フレームへ連続時間座標 $u \in [0, L_{\text{src}} - c_{\text{src}} - 1]$ 上で線形 dB 補間（`magQ` と `resQ` は dB 空間＝量子化整数空間で線形補間）する。

### 3.2 24アトムの周波数昇順正規化とフォルマント不変ピッチワープ（D3 前半の解決）

1. **フレーム内アトムの周波数正規化**:
   - `encode()` の貪欲抽出順序は振幅順であるため、補間・接続の前に各フレーム内の有効アトム（`magQ > 0` かつ `freqQ > 0`）を **周波数昇順 $f_1 < f_2 < \dots < f_K$** に並べ替える（`decode` 側は加算順序に完全不変なため `spark.cjs` と 100% 互換）。
   - 隣接フレーム間のアトム対応付け（トラック接続）は $|f_k^{(t)} - f_j^{(t-1)}| < \max(55\text{ Hz}, 0.42 F_0)$ の最近傍単射マッチングで行う。
2. **声道フォルマント固定ピッチワープ（話者恒等性 `0.00 ERB` 維持・`H14-v1` 準拠）**:
   - ドナー音高 $h_{\text{src}}$（対数周波数 `m[5]`）と目標音高 $H_{\text{tgt}}$ の差 $\Delta_{\log} = H_{\text{tgt}} - h_{\text{src}}$ に対し、ピッチ倍率 $\rho = \operatorname{clip}(e^{\Delta_{\log}}, 2^{-3.5/12}, 2^{+3.5/12})$ を計算する（`rank()` で既に `10 * |h - H|` 選別されているため通常 $|\Delta| \le 1.5\text{ st}$ に収まる）。
   - **厳禁事項**: `freqQ` だけを $\rho$ 倍して `magQ` をそのまま残すと、声道フォルマント共鳴峰まで $\rho$ 倍にシフトして声道長が変わった別人声（チップマンク化）になる。
   - **正しい変換**: ドナーフレームの有効アトム点列 $\{(f_k, M_k)\}$ から区分線形スペクトル包絡 $\hat{E}_{\text{src}}(f)$（`magQ` 単位）を張り、周波数を $f_k' = \rho f_k$ へ移したうえで **元の声道包絡上の振幅 $M_k' = \hat{E}_{\text{src}}(f_k')$ を再サンプル**する。これにより基本周波数だけが目標抑揚にピタリと合い、声道長と母音色はドナー本人（`deltaFormantErb < 0.15 ERB`）に固定される。

### 3.3 非連続モーラ境界の C0 位相再積分と 20 ms 残差クロスフェード（D3 後半・D5 の解決）

1. **位相アキュムレータの再積分（`phQ` 連続回転）**:
   - 同一ドナー文の連続フレームを無伸縮・無ピッチ変更でそのまま置く区間（$u_{\text{prev}}.\text{src} == u.\text{src}$ かつ $u_{\text{prev}}.b == u.a$ かつ $L_{\text{tgt}} == L_{\text{src}}$ かつ $|\rho - 1| < 0.003$）は、録音本来の微細位相を保つため元のバイト列を **bit-exact に無改変透過**させる。
   - 時間伸縮・ピッチワープ・または非連続スプライスが発生したフレーム $t$ では、前フレーム $t-1$ の対応トラック $(f_{\text{prev}}, \phi_{\text{prev}})$ から台形則で位相を前進させる：
     $$\phi_k^{(t)} = \left(\phi_{\text{prev}} + 2\pi \cdot \frac{f_{\text{prev}} + f_k^{(t)}}{2} \cdot \Delta t\right) \bmod 2\pi, \quad \Delta t = 0.010\text{ s}$$
   - 新規出現トラック（前フレームに対応アトムが無い場合）は初期位相を滑らかに立ち上げる（先頭フレーム `magQ` を `-6 dB`＝`-12` カウント減衰）。
2. **非連続スプライス境界の `2` フレーム（`20 ms`）等電力クロスフェード**:
   - 非連続接続点 $t = a$（前モーラが別音源）かつ前後とも有声の場合、ドナー末尾余白 1フレーム（バンク内に隣接フレームが存在する場合）または前モーラ末尾フレームのスペクトル包絡と $w \in \{0.35, 0.75\}$ で電力保存ブレンド（$A = \sqrt{(1-w)A_{\text{prev}}^2 + w A_{\text{cur}}^2}$）を行い、36残差帯域 `bytes 96..131` の段差クリックを根絶する。
3. **`trace` 時系列順の正規化（D5 修正）**:
   - `compile_line()` 内部の `return` 直前で `if trace is not None: trace.reverse()` を実行して常に発話頭から時系列昇順で返し、`say.py` 側の重複 `trace.reverse()` を削除する。

### 3.4 接続コスト関数 `rank` & Viterbi 遷移コストの改良

現行の定数ジャンプ罰則（連続 `0` vs 非連続 `+5`）を、実際に耳に聞こえる物理接続コストへ精緻化する：
$$C_{\text{trans}}(v \to u) = \begin{cases} 0 & (v.\text{src} = u.\text{src} \land v.b = u.a) \\ 1.8 & (u\text{ が無声閉鎖 } \texttt{/p, t, k, Q/}\text{ 始まり：無音閉鎖が天然のスプライス隠蔽窓になるため低コスト！}) \\ 4.0 + 6.0\,|h_{u,\text{start}} - h_{v,\text{end}}| + 0.08\,\|R_{u,0} - R_{v,-1}\|_1 & (\text{有声連続境界：ピッチ差と36帯域残差段差を直接罰する}) \end{cases}$$

この「**無声破裂閉鎖を優先スプライス点に選ぶ**」一手で、人間の耳に最もバレやすい母音間（VV）の非連続スプライス回数が激減する。

### 3.5 出荷ゲート・評価指標の差し替え（D4 の解決）

`experiment()` の単フレーム `10 ms` 線形 STFT 距離だけで合格判定するのをやめ、出力 `voice.wav` に対して `core` のゼロ依存監査コマンドを必須ゲートとして通す：

```bash
# 1. 単体スプライス異音・バーコード真空・母音ワーブル・紙筒飢餓監査
/usr/local/bin/node cli.mjs --cinderella /path/to/private/genesis-run/voice.wav --json

# 2. MIMI 0.1 (>3 kHz 5ms 境界クリック監査: SOLO events === 0 必須)
/usr/local/bin/node cli.mjs --mimi /path/to/private/genesis-run/voice.wav --json

# 3. 参照合成音がある場合の Glassbox ペア監査 (H7-v1 スプライス傷 & H14-v1 声道恒等性 < 0.30 ERB)
/usr/local/bin/node cli.mjs --cinderella /path/to/private/genesis-run/voice.wav --ref /path/to/ref.wav --json
```

**`Genesis 02` 合格基準（初見・非定型台本 20文ベンチマーク）**:
1. **`MIMI_01` SOLO `events === 0`**（非連続モーラ接続境界での >3 kHz 5ms 突発クリック 0件）。
2. **`Glassbox Ear v0.8` `likely_noticed === []` かつ `stream_segregation_risk === []`**（`retroactive_splice_discontinuity`・`periodic_warble_distortion`・`consonant_landmark_pudding_collapse` すべて 0件）。
3. **話者恒等性商 `|deltaFormantErb| < 0.30 ERB`**（ピッチワープ時に声道フォルマントが別人へズレていないこと）。
4. **促音「っ」閉鎖減衰 `>= 35 dB` ＆ 無声歯擦音持続 `>= 40 ms`**（早口台本でも「ちょっと」が「ちょど」に溶けないこと）。

## 4. `Genesis 03`（`kawaii` プロソディ自力習得仕様 — 既存 `maxi-v1` シャードからのゼロ再収録・脱 `audio_query` 蒸留）

> **旧案の撤回と方針転換**: 旧第4節では「汎用ルールエンジン（固定アクセント山型・定数モーラ尺）で `line` を代替する」と記していたが、**プロソディ（`72〜88 ms` のおっとりした破裂閉鎖の溜め、句頭バウンス、アクセント滝の落差、語尾2モーラの着地と `INVITE` 浮き上がり、ポーズ後のピッチリセット）こそが `kawaii` 本人性の中核成分** であるため、手書き定規への退行を撤回し、**`Genesis` 自身が手元の `maxi-v1-[01]`（1,000文・23,200モーラ）からプロソディ生成モデルを直接習得する仕様（`H26-v1`、参照実装 [`ear/genesis_prosody_learner.mjs`](./ear/genesis_prosody_learner.mjs)）** に刷新する。

### 4.1 既存 `maxi-v1-[01]/%04d.json` からの時系列プロソディ完全復元（再収録ゼロ・`Engine()` 起動ゼロ）

`maxi.py` の `experiment()` は `units` を `key` ごとに束ねて JSON 保存しているが、各要素 `[key, ctx, a, b, hexdata]` には **発話先頭からの絶対 `10 ms` フレーム区間 `[a, b)`** と **`ctx = [prev, nxt, h_log_f0, is_start, is_end]`** が欠落なく残っている。したがって `sorted(record["units"], key=lambda u: u[2])` と `a` 昇順ソートするだけで、1,000文すべての時系列プロソディが 100% 復元できる：

1. **息継ぎポーズ尺**: 隣接ユニット間に $a_i > b_{i-1}$ があれば $(a_i - b_{i-1}) \times 10\text{ ms}$ が本人の正確な読点・句間ポーズ尺。
2. **アクセント句境界とモーラ座標**: `ctx[3]`（`m[6] == 0`）から `ctx[4]`（`m[6] == m[7] - 1`）までを1アクセント句として括ることで、句長 $M$ と句内位置 $k \in [0, M-1]$ が厳密に復元される。
3. **子音尺 `c_dur` と母音尺 `v_dur` の分離**: §3.1 の `infer_cv_split(rows)` を `hexdata`（`132 B` × $(b-a)$ 行）に適用することで、各モーラの子音閉鎖フレーム数 $c$ と有声母音フレーム数 $v = (b-a) - c$ が全 23,200 モーラで分離復元される。
4. **潜在アクセント滝位置 $a^*$ と句末境界音調 `BPM` の教師なし抽出**:
   - 句末ステップ $\Delta_{\text{tail}} = h_{M-1} - h_{M-2}$ から句末表情を `RISE_INVITE`（$\ge +0.042$）、`SETTLE_DROP`（$\le -0.062$）、`FLOAT_HOLD`（それ以外）に分類する。
   - 句内の最大急落点 $\min_k (h_{k+1} - h_k) \le -0.068$（約 $-1.2\text{ st}$）から語彙アクセント核 $a^* \in \{0\text{ (平板)}, 1\text{ (頭高)}, 2..M-1\text{ (中高)}\}$ を自動同定する。

### 4.2 反証された2つの素朴学習法（`H26-v0a`, `H26-v0b`）と構造加法学習モデル（`H26-v1`）

- **禁止手法① `H26-v0a`（アクセント核・語尾表情を無視した位置平均ドーム $h(k/M)$）**: 平板・頭高・中高と疑問上昇が平均化されてアクセント滝が消滅し、語尾の愛嬌バウンスも潰れる（未見文 RMSE `> 1.9 st`）。
- **禁止手法② `H26-v0b`（単語・音素3連グラム `(prev, c:v, next, k/M)` の丸暗記辞書引き）**: 学習1,000文と同じ定型句しか当たらず、初見の生放送台本では 8割以上が未登録セルに落ちて平坦なフォールバック値へ崩壊する。
- **採用モデル `H26-v1`（Empirical-Bayes 縮小推定付き構造加法プロソディモデル）**:
  外部の純アカデミック辞書（OpenJTalk / UniDic 等のキャラ性ゼロ形態素解析、または記号付きカナ `ちょ＼っと`）からは **離散骨格 `(カナ列, アクセント句境界, 標準核位置 a, 疑問/終助詞種別)` のみ** を受け取り、連続的な「尺」と「対数ピッチ $h$」はすべて `Genesis` が `23,200` モーラから自力学習した以下の加法モデル（JSON 約 `12 KB`）で生成する：
  $$\hat{h}(p, k) = \mu_0 + \delta_{\text{decl}}(\min(p, 3)) + \mathbb{I}_{\text{post\_pau}}\delta_{\text{reset}} + A_{\text{class}(a)}\!\left(\text{bin}(k, M, a)\right) + \mathbb{I}_{k=M-1}\tau_{\text{BPM}} + \mathbb{I}_{k<M-1}\gamma_{\text{cons}}(C_k)$$
  $$\hat{d}_c(C_k) = \bar{d}_c(C_k), \qquad \hat{d}_v(V_k, k, M, a) = \bar{d}_v(V_k)\cdot \rho_{\text{pos}}(\text{devoiced} \mid \text{final} \mid \text{peak} \mid \text{initial})$$

### 4.3 `origin/Genesis` への導入手順（`concepts/genesis/prosody.py` ＋ `say.py` 脱 `Engine()`）

1. **学習ステップ（ホスト上で1回実行、秘密バンクから `prosody_model.json` を蒸留）**:
   - `maxi-v1-0` と `maxi-v1-1` の全 `1,000` JSON を走査し、`a` 昇順ソート → `infer_cv_split` → `inferPhraseAccentAndBoundary` → `trainGenesisProsodyModel`（[`ear/genesis_prosody_learner.mjs`](./ear/genesis_prosody_learner.mjs) と同一アルゴリズム）で係数 JSON（音声断片ゼロ、統計代表値のみ）を書き出す。
2. **推論ステップ（`say.py` から `engine.create_audio_query(text, 69)` を完全撤去）**:
   - 入力テキストを軽量オープン形態素解析（またはアクセント記号付きカナパーサ `parseTextToAccentSkeleton`）で離散モーラ骨格へ変換し、`predict_line(prosody_model, skeleton)` で `[idx, c, v, c_dur_s, v_dur_s, h_pred, k, M]` の `line` タプル列を直接生成して `mx.compile_line(bank, line)` に渡す。
3. **出荷検証基準（`Genesis 03` 合格ゲート）**:
   - ホールドアウト未見文において、`H26-v1` 予測ピッチと実測ピッチの RMSE が **`<= 0.65 st`**（`H26-v0a/v0b` 比で誤差半分以下）、無声破裂閉鎖尺 MAE が **`<= 8 ms`**、かつ合成波形が `core` の **無改竄 10関門（`cli.mjs --gate <voice.wav> --expect "<台詞>"`）** を通過すること。
