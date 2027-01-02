# Neon Demon Voice Resolver (`neon/demon/`)

Neon ブランチ新章：`demon` リファレンス（116.80 s, 48 kHz）の音響指紋から構築した、**0 KB ニューラル重み・0 KB 録音素片・依存ゼロ Pure JS** の日本語音声リゾルバです。

標準 **KOE1 v2（52 B / 10 ms, 24 kHz 互換）** をネイティブ出力するため、リポジトリ内のどの KOE1 レンダラ（`concepts/koe-script/src/koe_codec.mjs` 等）でもそのまま再生でき、さらに 48 kHz ダイレクト出力（`renderDemon` / `synthesizeDemon`）にも対応します。

## ファイル構成

| ファイル | 役割 |
|---|---|
| `demon_resolver.mjs` | コアリゾルバ（`resolveDemon`, `renderDemon`, `synthesizeDemon`, `DEMON_DEFAULTS`） |
| `demon_profile.json` | `demon` リファレンスから実測した純粋数値プロファイル（音声データ 0 Byte） |
| `cli.mjs` | テキスト / `.koes` / `.koe` から `.koe`・`.wav` を書き出す CLI |
| `audit_demon.mjs` | 標準 2 文＋ガードレール 6 種反例（高音・低音・囁き・破裂音・長母音・語尾）の一括監査 |

## クイックスタート

```bash
# テキストから demon の .koe と 48 kHz WAV を生成（リポジトリ外のパス推奨）
node neon/demon/cli.mjs "おはよう、きょうもいいてんきだね。ねえ、わたしのこえ、ちゃんととどいてる？" --out /tmp/demon_sample

# 既存 .koe を再レンダリング
node neon/demon/cli.mjs /tmp/demon_sample.koe --out /tmp/demon_rerender --sr 48000

# 8条件（標準2文＋6種反例）の同時監査
node neon/demon/audit_demon.mjs

# ユニットテスト
node --test test/demon_resolver.test.mjs
```

## 物理設計の柱（Neon 流アプローチ）

1. **`demon` 声源・声道モデル（28-ERB）**
   - 実測の丸く澄んだ基本波（`H1−H2 ≈ 12.2 dB`, `LF Rd ≈ 0.91`, 全体傾斜 `≈ −10.4 dB/oct`）、5 フォルマント共鳴（`VTL ≈ 18 cm`）、梨状陥凹ノッチ（`~2.75 kHz`）、`3.5–5.5 kHz` シルクリング棚、CV/VC 子音調音ローカスを数式合成。
   - 12 本の直交 DCT 様空間テクスチャ・モードを滑らかな AR(1) で駆動し、`.koe` 空間の縦 SVD 90% モード数（9–10 モード）と高次 DCT（`q14–27 ≈ 1.3%`）を自然に再現。
2. **「同じ口から鳴る息」モデル（12-ERB）**
   - 有声時の息成分を固定バンドパスにせず、そのフレームの有声 28-ERB 包絡（口の形）とダイナミクスにゼロ遅延で連動。
   - 低域（`< 1.5 kHz`）は `HNR ≈ 19 dB` の澄んだ芯を保ち、`~1.9 kHz` でシルク境界を跨いで高域の絹の息へ滑らかに移行。
3. **気流慣性スルーガード（クリックゼロ保証）**
   - 高域（`>= 2.5 kHz`）の急激な立ち上がりを物理的な気流慣性上限（`5.8 dB / 10 ms`）と有声オンセット勾配同期で制御し、`MIMI_01 = PASS (0 events)` と `Cross-Band Link = COHERENT` を両立。
4. **生きている声門位相（`H1..H8`）とレガート韻律**
   - 黄金角分散＋緩やかな OU ドリフトで `koe_phase_circvar ≈ 0.54`・`koe_dphase ≈ 0.17 rad` を維持しつつ、`F0 ≈ 292 Hz` の自然なフレーズ下降・語中閉鎖ボイスバー連結でゆったりレガートを実現。
5. **無重力・最小位相インパルス破裂（`光の柱` / `1.8 ms, Crest 16 dB`）**
   - 実録 `demon` の無声破裂音（`/k, t, p/`）から実測した物理特性（`FWHM ≈ 1.7–2.3 ms`, `Crest ≈ 15.6–16.9 dB`, 母音より `-3〜-7 dB` 小さい RMS）を再現。
   - 広帯域ノイズ塊で空気を叩かず、`36 ms` の漆黒閉鎖直後に KOE1 駆動の **最小位相声道インパルス（`0–3.0 kHz` 黄金コア ＋ `0.22 ms` 極細スパーク）** を母音 RMS 連動で収束させ、スペクトログラム上で明るく細い光の柱を描きつつ「空気を叩く感じゼロ」を両立。

## 実測サマリ（v3.16）

| 評価項目 | 結果 | 備考 |
|---|---|---|
| `npm run guard` | **PASS** (0 errors, 0 warnings) | 非公開音声 0 Byte、標準 `KOE1 v2` のみ |
| `test/demon_resolver.test.mjs` | **4/4 PASS** | 決定論性・KOE1 v2 互換・入力検証・安全ゲート |
| 標準・挨拶 (`std_greeting`) | **MIMI=PASS (0)**, **CBL=0.377**, **AirCaress=93%**, **coreVeto=0** | 5/8 Unified Gate、無重力レーザー両立 |
| 6種反例＋標準2文（8条件） | **CBL 8/8 COHERENT**, **AirCaress 78–100%**, **coreVeto=0 (7/8)** | `ce_plosives` も `AirCaress=78%`・`coreVeto=0` |

### 悪化・今後の課題（平均に埋めず明記）
- `std_story` に `coreVeto=1`、および `std_story` / `ce_high` / `ce_low` / `ce_whisper` / `ce_plosives` に単発の `MIMI_01 REVIEW`（1 event）が残存（実録本家 `demon` も鋭い `/k/` で単発 `+1.49 dB` が検出される領域）。
- `formant_contrast_detrended_dB` と `syl_dip_dB_full` は次章でのさらなる詰めどころ。

