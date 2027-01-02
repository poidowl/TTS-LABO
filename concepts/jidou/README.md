# MIMI-Jidou v1.3（耳道 — Way of the Ear）

ゼロ依存・ゼロ学習重み（`0 B`）・ゼロ言語モデル（`0 B`）で動作する純物理 DSP 日本語聴覚フロントエンド・逆調音推定器・統一セミマルコフ音素認識／強制アライナ・`12 B / 10 ms`（`9.6 kbps`）閉ループオウム返し反証器。

## 設計思想（シラフの耳）

大規模コーパス暗記と言語モデル補正（データ・ドーピング）に依存する Seq2Seq ASR は、無音・環境ノイズでの幻覚ループや、台本知識による実際の発音の上書き（「たいくかん」と発音しても「体育館」に書き換える教科書バイアス）を構造的に抱える。
`src/mimi_jidou.mjs` は統計パラメータの肥大化を排し、声道流体力学と蝸牛音響学の 4 原理のみで「実際に鳴った音素と調音運動」を正直に聴き取る **耳道（Jidou）** のリファレンス実装である。

## 4 つの物理柱

### 1. 連続発話存在場と $T_0$ 同期 True-Envelope 復調

ハードな SNR 閾値分岐を持たず、時間コヒーレンス・声帯ピッチ連続性（Sundberg 1979）・マルチフォルマント分散・サブバンド変調度から連続発話存在場 $p_{\text{sp}}(t) = P_{\text{utt}} \cdot e_{\text{sp}}(t) \in (0, 1)$ を構成する。無音・定常ノイズ（白／ピンク／ブラウン）・商用電源ハム・純音・単発／連続クリック音計 20 種すべてで誤発火 `0 / 20` を保証する。

有声フレームでは基本周期 $T_0 = f_s / F_0$ に適応した 3 パス・ケプストラム True-Envelope 復調（声道帯域上限 `2.38 ms`）により、低 $F_0$ 男性（`92 Hz`）と高 $F_0$ 女性（`265 Hz`）の倍音リップル差を 24-ERB 投影前に除去する。

### 2. 中立 2 軸 Fant 生体声道逆演算（`VesselOp⁻¹`）

単一話者事前分布への引き戻し（`0.94` バイアス）を廃し、人間声道の解剖学的平坦プラトー $\lambda_0 \in [0.80, 1.26]$ 上で Fant (1966) の非一様咽頭・口腔スケーリングと声門開放率・LF帰還相傾き $\alpha_{O_q} \in [-1.45, +1.45]$ を同時逆推定する。

$$\lambda_{\text{pharynx}} = \lambda_0^{1.20}, \qquad \lambda_{\text{oral}} = \lambda_0^{0.88}$$

順方向オウム返し再合成と同じ単位 DC ゲイン（$g_m = 1 + a_{1,m} + a_{2,m}$）Fant (1960) 8 極高次極補正（`F1..F8`）カスケード伝達関数を標準母音多様体とすることで、順問題と逆問題が同一の微分方程式の双対となる。

### 3. `12 B / 10 ms` 生理軌道抽出と 2 次臨界減衰 ODE 統一セミマルコフ DP

正規化後の蝸牛スペクトルと両側音節エネルギー谷から、毎フレーム（`10 ms`）12 バイト（`9.6 kbps`）の生理状態ベクトルを抽出し、単一の `runJidouSemimarkovDp` カーネルで自由音素デコード（`mode: "free"`）とゼロ教師強制アライメント（`mode: "align"`）の両方を実行する。

母音遷移先頭 `40 ms` の静的ターゲット距離を、調音器官ごとの固有角振動数（舌体 $\omega_{\text{body}} = 96$、口唇 $\omega_{\text{lip}} = 108$、舌尖 $\omega_{\text{tip}} = 145$、軟口蓋 $\omega_{\text{velum}} = 58\text{ rad/s}$）を持つ 2 次臨界減衰 ODE

$$\ddot{x}(t) + 2\omega \dot{x}(t) + \omega^2 x(t) = \omega^2 x^*$$

の解析軌道距離に `O(1)` で置換することで、`/o/ -> /i/` などの大移動でフォルマントが `/u/` 領域を横切る物理的必然を N-gram 辞書なしで吸収する。

| Byte | フィールド | 量子化範囲 | 物理的意味 |
| :---: | :--- | :--- | :--- |
| `0` | `dPitchSt` | `0`=無声, `1..255` $\to [-24, +24]\text{ st}$ | 話者中央値 $F_0$ からの対数ピッチ偏差 |
| `1` | `subglottalP` | $[0, 1]$ | 声門下呼気圧 $P_{\text{sub}}$ |
| `2` | `glottalOq` | $[0.30, 0.95]$ | 声門開放率 $O_q$ |
| `3` | `f1Erb` | $[5.0, 16.5]\text{ ERB}$ | 正規化第 1 共鳴（咽頭・顎開度） |
| `4` | `f2Erb` | $[11.5, 24.5]\text{ ERB}$ | 正規化第 2 共鳴（舌前後位置） |
| `5` | `f3Erb` | $[19.5, 27.0]\text{ ERB}$ | 正規化第 3 共鳴（舌尖・口唇空洞） |
| `6` | `lipRound` (5b) + `subEdgeCode` (3b) | $[0, 1]$ + `0..7` | 口唇円唇化度 + `2.5 ms` サブフレーム閉鎖/解放位相 (`1..3`=急峻閉鎖, `4..6`=破裂解放, `7`=舌尖弾き音 `/r/`) |
| `7` | `velumNasal` | $[0, 1]$ | 軟口蓋開度（Fujimura 1962 調音位置連動・口腔側枝反共鳴ポール・ゼロノッチ $F_z(\text{place})$） |
| `8` | `constrDeg` | $[0, 1]$ | 口腔狭窄度 $c(t)$ |
| `9` | `constrPlace` | $[0, 1]$ | 狭窄位置（両唇 `0.15` $\to$ 軟口蓋 `0.46` $\to$ 歯茎 `0.88`） |
| `10` | `supraglottalP` | $[0, 1]$ | 口腔内圧 $P_{\text{oral}}(t)$（閉鎖充填・破裂解放 ODE） |
| `11` | `pSp` | $[0, 1]$ | 連続発話存在確率 $p_{\text{sp}}(t)$ |

### 4. 閉ループ・オウム返し再合成（`resynthesizeFromJidou12B`）

抽出した `12 B / 10 ms` パケットと話者器パラメータ $(\lambda_0, \bar{F}_0)$ のみから Fant-LF 帰還相フィルタ付き声門音源 + Byte-6 `lipRound` 連動の 2 空洞口唇放射ローパス減衰（突出円唇 `/o, w/`） + Klatt & Klatt (1990) 声門開大気息 $A_H$・気管結合 $B_1$ 拡幅（`/h, p/`） + `2.5 ms` サブフレーム弾道閉鎖/解放・`/r/` 舌尖タップ + Fujimura (1962) 調音位置連動・口腔側枝反共鳴ノッチ ($F_z(\text{place})$) + Rothenberg (1968) `215 Hz` 経壁ローパス Voice Bar + Stevens (1971) 臨界レイノルズ数・前方空洞増幅ノズル + `1/(1-0.95z⁻¹)` 受動閉鎖声道フロア + Fant 8 極カスケード声道で波形を再合成し、入力蝸牛包絡との 24-ERB 再構成残差（dB）を自己反証スコアとして算出する。

## 実測スコアカード（Apple M1 / Node.js v22 単一コア）

| 反証柱 | 指標 | 実測値 | 判定 |
| :--- | :--- | :---: | :---: |
| 1. 非音声耐性 | 無音・1/f 雑音・純音・ハム・クリック 20 種の誤発火 | `0 / 20` | PASS |
| 2. 中立 2 軸 `VesselOp⁻¹` | `92 Hz` 男性（$\lambda_0=0.82$）〜`265 Hz` 女性（$\lambda_0=1.22$）最大誤差 | `0.0141`（$F_0$ 誤差 `1.57%`） | PASS |
| 3. ゼロ教師強制アライメント | 男女 3 話者平均の音素境界 MAE | `9.67 ms` | PASS |
| 4. 辞書なし音響正直性 | `さっき`（`cl+破裂`）vs `さっし`（`cl+摩擦`）、`/ii/` vs `/i/` 弁別 | `true / true` | PASS |
| 5. `12 B/10 ms` 閉ループ再合成 | 24-ERB 再構成スペクトル MAE（`9.6 kbps`） | `4.473 dB`（実録音全尺 `yasukiyo` `6.463 -> 6.330 dB` / `husky` `5.714 -> 5.556 dB` / 辞書ゼロ `kanaMicroCER` `112.39% -> 84.40%`） | PASS |
| 6. 単一コア Pure-JS 速度 | 閉ループ再合成込み実時間倍率 | `19〜38x RT` | PASS |

## 使い方

```bash
# 6 本柱ゼロドーピング反証ベンチマーク（Markdown / JSON）
npm run jidou
node cli.mjs --jidou-bench --json

# 単一 WAV の耳道解析 + 12 B/10 ms オウム返し WAV 出力
node cli.mjs --jidou input.wav --parrot-out /tmp/parrot.wav

# 音素ガイド付きゼロ教師強制アライメント
node cli.mjs --jidou input.wav --jidou-guide sil,s,a,cl,k,i,sil --json

# carbon-eval 12 文ハーネスでの純物理 DSP 採点
node tools/carbon-eval/run_asr_cer.mjs --engines aris,haruko --backend jidou --out /tmp/carbon-jidou.json

# インタラクティブ WebAudio + Canvas 耳道スタジオ（オフライン単一 HTML）の再ビルドと起動
npm run build:jidou
open concepts/jidou/studio.html
```

## 反証用の分割評価

carbon-eval 12 文は DEV。別文・別話者の held-out は `tools/carbon-eval/heldout_ja.json` に封印してある。計測結果は `concepts/jidou/RESULTS_FALSIFY.md`。Carbon v1.5 を vendor して同じ封印セットで測った結果は `concepts/jidou/RESULTS_V15_HELDOUT.md`。

```bash
npm run jidou:split
```

## 閉ループ残差オラクル（`auditJidouBlindSpots` / `--jidou-oracle`）

入力波形から抽出した `12 B / 10 ms` 生理軌道だけで再合成したオウム返し波形を再び耳道フロントエンドに通し、**咽頭帯（250–700 Hz）・口腔帯（800–2700 Hz）・乱流/高次極帯（3.0–6.0 kHz）** の 3 帯域別に調音様式・音素ごとの再構成残差と符号付きバイアスを算出する。文字起こし無しの実人間録音にもそのまま適用できる。

```bash
# 固定 12 文コーパス全体の音素・調音様式別 物理盲点ランキング
npm run jidou:oracle

# 任意の実録音 WAV の閉ループ物理盲点マップ出力
node cli.mjs --jidou-oracle your_voice.wav
```
