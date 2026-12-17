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

## 実測サマリ（v1.5.x）

| 評価項目 | 結果 | 備考 |
|---|---|---|
| `npm run guard` | **PASS** (0 errors, 0 warnings) | 非公開音声 0 Byte、標準 `KOE1 v2` のみ |
| `test/demon_resolver.test.mjs` | **4/4 PASS** | 決定論性・KOE1 v2 互換・入力検証・安全ゲート |
| Unified Gate（標準・挨拶） | **6/8 PASS** | `MIMI=PASS (0)`, `Sobriety=SOBER_CRISP`, `CBL=0.351 COHERENT`, `AirCaress=94%`, `Mirror Core=0`, `Mirror Diag=PASS` |
| Unified Gate（4文通し） | **5/8 PASS** | `MIMI=PASS (0)`, `Sobriety=89.5%`, `CBL=0.361 COHERENT`, `AirCaress=91%`, `Mirror Diag=1` |
| 6種反例＋標準2文（8条件） | **MIMI 8/8 PASS**, **AirCaress 8/8 PASS** | 全条件でクリックゼロ（`72%〜94%`） |
| `voice-metrics-77`（4文通し） | **35 PASS** (ドメイン7 `.koe` 空間 **5/6 PASS**) | 既存の `angel.mjs` はドメイン7 `0/6`・Unified Gate `3/8` |

### 悪化・今後の課題（平均に埋めず明記）
- 4文通しや一部反例（`std_story`, `ce_high`, `ce_whisper`, `ce_plosives`, `ce_long_vowels`）で `C4_VOICED_SPAN_DECOUPLING`（`coreVeto=1`）と `YATA F80` が残存。
- `ce_low`（低音）や `ce_soft_tail`（語尾）では `CBL diffCos` が `0.244–0.307` と閾値（`0.342`）にわずかに届かない条件あり。
- `formant_contrast_detrended_dB`（約 `13 dB` vs target `21 dB`）と `syl_dip_dB_full`（約 `18 dB` vs target `10 dB`）は次章でのさらなる詰めどころ。

