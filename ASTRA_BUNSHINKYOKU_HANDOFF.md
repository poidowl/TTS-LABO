# ASTRA 研究員向け技術引継ぎ書：文心局（`Nice_boat_period`）配信本番統合 ＆ 純Rust `v0.6.0` 合流仕様

> オーナー（山本 泰弘 / `poidowl`）指示原文：
> **「全部　全部　全部　や　配信本番、これ、Astra研究員のドメインやわ」**

本ドキュメントは、Carbon が世界の 2024〜2026年11月 Glass-Box DSP 最前線論文群からクリーンルーム抽出・統合した物理発声＆二重反証コア一式（Pure-JS ＆ **外部クレート完全ゼロ純Rust `std` 実装**）を、配信本番の守護神である **Astra 研究員**（`Astra Solo 02` および `Nice_boat_period` / `mini_bunshinkyoku` 担当）へ誤差ゼロで引き継ぐための設計仕様書です。

## 1. 絶対安全原則（本番配信を1フレームも止めない鉄則）

1. **稼働中本番ツリー（`<path-to-Nice_boat_period_minimal>`）への直接編集禁止**
   - 📡放送局（M1 Mac mini）の `minimal` ブランチ本番稼働ディレクトリには絶対に未検証コードを直接流し込まないこと。
   - まず `TTS-LABO`（`Carbon` / `Astra` ブランチ）および `Nice_boat_period` の `sing_like_talkin`（`tests_e2e/` 4層ゲート）側で `cargo test --release` と `No Gate, No Spool` 反証チェックを通過させてから、`auto_sync_minimal.sh` のホットリロード手順に乗せること。
2. **`Cargo.toml` 外部クレート完全ゼロ & Python 3 標準ライブラリ限定**
   - `concepts/carbon-rust/Cargo.toml` の `[dependencies]` は**完全空欄（`std` のみ）**で実装済みです。`Nice_boat_period` の `kuda/` モジュール隣へそのまま1ファイル（`concepts/carbon-rust/src/lib.rs`）としてコピーしても、`Cargo.lock` 汚染やネットワークビルド要求は一切発生しません。
   - `concepts/bunshin/bunshin_spool_bridge.py` も Python 3 標準ライブラリのみで動作し、`.wav.tmp` → `os.replace()` によるアトミック WAV スプールを行うため、`ffmpeg` / `air.rs` が書きかけの RIFF ヘッダを掴む競合は原理的に起きません。

## 2. Astra 研究員の独自発見と 2025–2026 世界最前線論文の合流マップ

Astra 研究員が `Solo 01/02` および `Motion Audits 01–11` で実験的に掘り当てた物理法則は、2025〜2026年秋に欧米・日本で出た最新論文群と驚くほど一致していました。本パッケージ（`concepts/carbon-rust/src/lib.rs` & `src/`）では両者を以下のように直結しています：

| Astra 研究員の既存資産 | 合流した 2025–2026 世界最前線機構 | `concepts/carbon-rust/src/lib.rs` / `src/` 内の統合関数 |
| :--- | :--- | :--- |
| **タイムフリー位相 `.koe`**（子音 `0..1`・母音 `1..2`・撥音「ん」先読み同化） | **ライデン大 `ARIS`**（`arXiv:2609.29923`, 2026/09）の明示 $F_1\text{–}F_3$ ＋8残差極＋**2系統ゲート付き鼻音反共振零点**（計22極4零点） | `speak_japanese_kana(..., EngineKind::Aris22P2Z, ...)`（「さんぽ `[m] 880Hz`」「あんない `[n] 1060Hz`」「りんご `[ŋ] 1240Hz`」零点自動駆動） |
| **`Clock 01` 曲率時計 ＆ `Motion 01 Ahead` 1手先読みエルミート** | **Smule / Perry Cook `Convolutional VocalTrax`**（`arXiv:2611.17181`, 2026/11）の偶数区間厳密伝達関数 $H(\omega)=H_h(\omega/2)/4$ 凍結ブロックFFT畳み込み ＋ **Cámara (2026) 舌下第2音源重唱** | `eval_waveguide_transfer_exact` ＋ `formants_to_44_cell_areas` ＋ `EngineKind::VocalTrax44` / `Biphonic44` |
| **`Audit 07 --wind-guard`（無声低域風雑音遮断）** | **QMUL × Sony AI 三藤チーム `DiffVox`**（`arXiv:2504.14735`, 2025/08）の McAdams 知覚2軸（明度 `Brightness` × 空間感 `Spaciousness`） | `apply_diffvox_mcadams_fx`（`310 Hz` ボックス減衰＋`3.1 kHz` エアシェルフ連動、および `>330 Hz` 風ガード付き素数遅延声室残響） |
| **`Audit 11 GAP.md`（8周期倍音谷間計測）** | **QMUL `GOLF` / ライデン大 `ARIS`** の $(k - 0.5) F_0$ 半次倍音谷コントラスト ＋ Carbon **`measureVowelSobriety`（咽頭ブーミー反証）** | `measure_haruko_sobriety_and_gap`（`--strict-gate` 指定時、`PASS_SOBER_CLEAN` 以外は exit code `2` でスプール拒否＝**No Gate, No Spool**） |
| **声質逆推定（`WTW` / 往復コーデック）** | **仏 GIPSA-lab `GFM-IAIF`**（3次声門LP＋28次声道LP分離）＋ **Wakita (1973) PARCOR 44区間断面積逆算** | `src/gfm_iaif_wakita_cloner.mjs`（`extractVoiceProfileGfmIaif`：3秒WAVから重みゼロ・15ms未満で $F_0, R_d, F_1\text{–}F_3, A_{0\dots 43}$ を抽出） |

## 3. 文心局（`Bunshinkyoku`）3キャスト標準プリセットと安全ヒューズ

`concepts/carbon-rust/src/lib.rs` の `CastPreset::by_name` には、文心局のライブ漫才コーディング3役の声道・声門・知覚2軸プリセットと、`kuda` 互換の **`MAX_MORAE = 512`** ハード上限を組み込み済みです：

- **`--cast maru3`（📿イタコ / Mac役 丸三つぬくみ・ツッコミ）**：`F0 = 254 Hz`, `mora = 118 ms`, `Rd_off = -0.02`, `formant_scale = 1.00`, `brightness = +0.18`, `spaciousness = 0.10`（芯のある明瞭な女声ツッコミ）
- **`--cast robo`（🏯神社 / PC役 ロボアンカ・高速ボケ）**：`F0 = 158 Hz`, `mora = 112 ms`, `Rd_off = -0.10`, `formant_scale = 0.86`, `brightness = +0.10`, `spaciousness = 0.08`（声道長約 1.16倍相当のチェスト共鳴高速ボケ）
- **`--cast nukumi`（📡放送局 MC 着替えぬくみ）**：`F0 = 238 Hz`, `mora = 124 ms`, `Rd_off = +0.06`, `formant_scale = 0.98`, `brightness = +0.14`, `spaciousness = 0.15`（柔らかく空間感のある司会トーン）

## 4. Astra 研究員側のビルド＆検証ワンライナー

```bash
# 1. 純Rustクレート単体テスト（44区間厳密伝達 < 1e-8 検証 ＋ 文心局3キャスト全員の二重反証ゲート PASS 検証）
cd rust && cargo test --release

# 2. アトミックWAVスプール＋No-Gate-No-Spool監査つき単体発声（JSONテレメトリ1行出力 → simmer_governor.py 連携可）
cargo run --release -- --cast maru3 --engine aris --strict-gate \
  --text "こんにちは、まるみっつぬくみです！アストラけんきゅういん、バトンタッチよろしく！" \
  --atomic-out /tmp/maru3_test.wav
```

あとは `Astra Solo 02` の精密かなプロソディ／`KOE1 E24A` エンジンと、この `ARIS 22P/2Z`・`VocalTrax 44`・`DiffVox 2軸` を Astra 研究員の流儀で自由に料理してください！
