# LIVE 0.2 Carbon 設計確定メモ & 最小一周実装（`LIVE` ブランチ統合版）

`concepts/live/HANDOFF_CARBON.md`（`1173233`）および先行実装 `concepts/live/lux_live.py`（`7c037a5`）に対する設計確定と、依存ゼロ Pure-JS で完走・検証できる最小一周実装です。

## 1. 確定させた 5 つの設計境界

1. **ネイティブ `48 kHz` 研究正本（バイナリ `KOE1` `.koe`）と `24 kHz` 放送送出の二層分離**
   - `LIVE` ブランチの `src/engines/carbon_koe.mjs`（`synthCarbonKoe` / `renderKoeCarbon`）により、送出前の声単独 PCM とバイナリ `KOE1`（`52 B / 10 ms`）`.koe` 譜面を **48 kHz 正本** で確定保存して SHA-256 を記録し、`mini_bunshinkyoku/src/air.rs`（24 kHz）向けには決定論的直線位相ハーフバンド FIR で 2:1 デシメーションした WAV を同時生成する。
   - `FS01` 往復および実効次元 $D(t) = (\sum \lambda)^2 / \sum \lambda^2$（150 Hz〜12 kHz 対数24帯域・20 ms Hann・5 ms 刻み・17時点中心化・20 ms 出力）では、85 ms（17 hop）非重複ブロックにのみ `independent: true` を立てて境界／母音中央の差を集計し、重複窓の二重カウントを防ぐ。

2. **任意コマンド実行ゼロの受付・貸出（`submit` / `worker`）**
   - 実験票からは登録済み `factor`（`"roundtrip"` / `"voice_trial"`）と固定マニフェストのみを受け付け、シェル・コマンド系キーを含む票は受付時に拒絶する。
   - `(canonical_input_sha256, factor)` を冪等キーとし、リース期限切れ再割当後に旧ワーカーが遅れて返した結果は `late_attempts` に隔離記録して本集計へ二重計上しない。
   - `PC` 独立検証ワーカーは指定条件を独立再計算して最大絶対誤差を報告する（計算機名と番組役名 `ぬくみ` / `Mac` / `PC` を分離）。

3. **生配信を止めない裏ビルドと発話境界切替（`show`）**
   - LLM 停止中も定型進行で完走し、LLM 用の `public_dialogue_facts.json` には公開可能な事実（CC BY 4.0 / ITA 出典・数値差分・公開用失敗理由）のみを含める。
   - ぬくみが現行安定版で確認文（`RECITATION324_035`「先生は、立ったままニュースを見ていました。」）を読む裏で候補を生成し、`queue_depth == 0` または `idle_wait_ms < 350` の高負荷時はビルド並列度を `1` に落とす。
   - 候補が有限値・ピーク上限内・非空をパスしたら旧先読みを破棄し、**次のぬくみの発話境界**から同じ確認文を候補版で読み結果を報告する。失敗時は安定版を維持し、棄却候補も `candidates_index.jsonl` から後日検索可能にする。

4. **再生確定駆動の右下版スタンプと `lux_live.py` 連携（`aired_ledger.jsonl`）**
   - 右下スタンプ（7桁版＋コミット日時＋予備経路フラグ）はキュー先頭ではなく、再生シンクが `AIR_START` を返した時点でのみ更新する。
   - `concepts/live/lux_live.py` が出力する `L001.prepared.jsonl`（`status: "prepared"`、それ自体は再生未確定）も `confirmLuxPreparedPlayback` を通して実再生時にのみ `AIR_START` / `AIR_END` 台帳へ昇格させる。

5. **時刻引きと保存音／`.koe` 再合成の二系統検証（`replay`）**
   - タイムゾーン付き ISO 時刻または `(program_id, elapsed_sec)` から該当発話を引き、P 指定回のピン留め保護（`pinProtect`）に対応する。
   - ① 保存済み送出前単独 48 kHz PCM の SHA-256 照合、② 保存済みバイナリ `.koe` からの直接再レンダリング（`renderKoeCarbon`）照合、③ 発声指示からの一貫再合成（`synthCarbonKoe`）照合を分離し、不一致時は最大サンプル差と最初の不一致サンプル位置を報告する。

## 2. 実行・セルフテスト

```bash
/usr/local/bin/node concepts/live/test_live_loop.mjs
```
