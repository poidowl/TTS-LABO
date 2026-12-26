# 発声を完全に包含する作用素代数（`concepts/genesis/operators`）

**音そのもの（波形や色付きノイズの名前）ではなく「変換（作用素）」を主役にした、ゼロ依存・録音 0 KB・ニューラル重み 0 KB の発声代数です。**

## 構造

```text
真空状態 Ω₀（平坦スペクトル・100% 確率的残差・均一 17.5 cm 声道管）
  ├── Tilt(α)          : α=0 ホワイト / α=1 ピンク (-3.01 dB/oct) / α=2 ブラウン (-6.02 dB/oct)
  ├── Dilate(λ)        : 周波数/声道長スケール変換（Tilt とは Gauge を除いて可換 → 雑音はスケール不変）
  ├── Tract / Pole / Zero / TurbulenceShelf : 対称性を破って話者の共鳴地形・鼻音ゼロ・摩擦を固定
  ├── Condense(s, f₀, d) : 1 フレーム総電力を保存したまま残差 → 倍音格子へ連続相転移（声に「おちる」）
  ├── Whisper / Devoice  : 有声調波 → 息・無声化への連続逆移送
  └── TrajectoryOp       : 時間連結 (then) ・垂直作用 (pipe) ・右端アンカー破裂 (stopLandmark)
                           │
        ┌──────────────────┼──────────────────┐
        ▼                  ▼                  ▼
  FS01 / 132 B       FS01 / 52 B        AKINA DM02 / 8 B
  (Sparkless v2)     (Astra/Neon)       (Neon S14 7成分)
```

## 構成ファイル

- `algebra.mjs` — `VACUUM` (`Ω₀`)・`FrameOp` 半直積代数（`then`・`inverse`・`normalForm`）・全基本生成元
- `utterance.mjs` — `TrajectoryOp` 2圏モノイド・`fromKana()`（テーブル 0 KB の第一原理日本語発声）・`fromVoiceLaws()`（既存 `voice.laws.json` の厳密埋め込み）
- `projections.mjs` — `FS01/132`・`FS01/52`・`AKINA DM02/8` への商準同型射影、電力保存監査、Sparkless 周期変調 L² ノルム検証、純 JS Welch PSD 傾き回帰、核 (`ker`) 比較
- `inverse.mjs` — 生波形 PCM から `VACUUM` 上の `FrameOp` / `TrajectoryOp` を盲目逆同定する `invertWaveformToOperators()`、話者定常不変量を単一の可逆 `FrameOp` として抽出する `extractSpeakerProfile()` / `speakerOperator()`、および相対話者変換亜群 $\mathcal{S}_{A\to B} = \mathcal{S}_A^{-1} \triangleright \mathcal{S}_B$ (`relativeSpeakerOperator()`)
- `vessel.mjs` — 空間 (`S`)・韻律 (`P`)・時間伸縮 (`U`)・調音粘膜 (`A`) の 4 室を 30 自由度の連結リー群で統一した「個性のうつわ」`VesselOp`（`genesis.vessel.v1` JSON 約 500–700 B、非生体プライバシー監査 `auditVesselPrivacy()`、録音 0 KB の組み込み 6 器 `BUILT_IN_VESSELS`、測地線ブレンド `morph()`、WAV からの盲目抽出 `extractPersonaVessel()`）
- `cli.mjs` — 依存ゼロのスタンドアロン CLI（`list` / `inspect` / `export` / `say` / `extract` / `relative`）
- `index.mjs` — 公開エクスポート
- `operators.py` / `test_operators.py` — `numpy` のみ（`pyworld` / `onnxruntime` 不使用）の Python 対応実装（順方向・盲目逆同定・相対話者変換・`VesselOp` リー群）とテスト

## 個性のうつわ（`VesselOp` 4 室構造）

```text
TrajectoryOp (0 KB かな / 逆同定波形)  ──.through(V)──▶  U · A · P · S
  ├── S (Spatial Body & Glottis)  : λ, Δα, c₀ (Heisenberg gauge), 4 複素 log-Fourier 共鳴モード, σ[5], depth
  ├── P (Prosodic Contour)        : pitchRangeScale, pitchMeanSt, slopeSt, bowSt, endingSt, level/feather dB
  ├── U (Temporal Elasticity)     : logSpeed, vowelTilt (V/C比), pauseScale, finalLengthening
  └── A (Articulatory Dynamics)   : coarticulationLogit, releaseGainDb, endingBreathLogit
```

## CLI クイックスタート

```sh
node concepts/genesis/operators/cli.mjs list
node concepts/genesis/operators/cli.mjs say "あきなのこえ、きこえる？" --vessel hidamari:0.6+yorukaze:0.4 --out /tmp/out.wav
node concepts/genesis/operators/cli.mjs extract /path/to/voice.wav --name my_vessel --out /tmp/my.vessel.json
node concepts/genesis/operators/cli.mjs inspect /tmp/my.vessel.json
```

## 検証コマンド

```sh
node --test test/vocal_operator_algebra.test.mjs
python3 -B -m unittest discover -v -s concepts/genesis/operators -p 'test_*.py'
```

`concepts/akina/neon/**` や `concepts/genesis/on_air/**`・`src/**` は一切変更せず、既存の `encode132`・`encode8`・`sparkless` へ射影します。
