# LIVE 0.2 Carbon 設計確定メモ & 最小一周実装（`concepts/live/`）

`origin/LIVE:concepts/live/HANDOFF_CARBON.md`（`1173233`）に対する Carbon 側の設計回答および、単体で完走・検証できる依存ゼロ Pure-JS 最小実装です。

## 1. 揉んで確定させた 5 つの設計境界

1. **`48 kHz` 研究正本と `24 kHz` 放送送出の二層分離**
   - `FS01` 往復および実効次元 $D(t) = (\sum \lambda)^2 / \sum \lambda^2$（150 Hz〜12 kHz 対数24帯域・20 ms Hann・5 ms 刻み・17時点中心化・20 ms 出力）は **48 kHz mono PCM16** を正本とする。
   - 送出前の声単独 PCM と `.koe` 譜面は 48 kHz 正本で SHA-256 を記録し、`mini_bunshinkyoku/src/air.rs`（24 kHz / 800 samples per frame）へ渡す直前に決定論的直線位相ハーフバンド FIR で 2:1 デシメーションする。
   - 重なる 17フレーム窓を独立標本に数えないため、85 ms（17 hop）非重複ブロックにのみ `independent: true` を立てて境界／母音中央の差を集計する。

2. **任意コマンド実行ゼロの受付・貸出（`submit` / `worker`）**
   - 実験票からは登録済み `factor`（`"roundtrip"` / `"voice_trial"`）と固定マニフェストのみを受け付け、シェル文字列や任意コマンドフィールドを含む票は受付時に即時拒絶する。
   - `(canonical_input_sha256, factor)` を冪等キーとし、リース期限切れで再割当した後に旧ワーカーが遅れて返した結果は `late_attempts` に隔離記録して本集計へ二重計上しない。
   - `PC` 独立検証ワーカーは指定された 1 条件を別シード／独立経路で再計算し、`maxAbsDeltaD` を報告する（計算機名 `m6-node` / `pc-node` と番組役名 `ぬくみ` / `Mac` / `PC` は分離）。

3. **生配信を止めない裏ビルドと発話境界切替（`show`）**
   - LLM 停止中も定型テンプレート進行で完走し、LLM へ渡す `dialogue_facts.json` には公開可能な事実（出典・CC BY 4.0 / ITA ライセンス・数値差分・公開用失敗理由）のみを含める。
   - 発声候補を試す回では、ぬくみが現行安定版で確認文（`RECITATION324_035`「先生は、立ったままニュースを見ていました。」）を読んでいる裏で隔離ディレクトリに候補を生成する。`SimmerGovernor` 相当の余裕指標（`queue_depth == 0` または `idle_wait_ms < 350`）ではビルド並列度を `1`（または待機）に落とす。
   - 候補が有限値・ピーク上限内・非空をパスしたら旧先読みを破棄し、**次のぬくみの発話境界**から同じ確認文を候補版で読み、そのまま結果を報告する。失敗（非有限値・過大出力・ビルドエラー）時は現行安定版を維持し、棄却候補も `candidates_index.jsonl` から後日検索できる。

4. **再生側が確定させる右下版スタンプと 2段階実績台帳（`aired_ledger.jsonl`）**
   - 右下スタンプ（7桁版＋コミット日時＋タイムゾーン＋予備経路フラグ）は予約キュー先頭からは更新せず、再生シンクが `AIR_START` を返した時点でのみ切り替える。
   - 発話ごとに `AIR_START` → `AIR_END`（途中切断時は実再生サンプル数 `played_samples`）を記録し、予約のみ（`QUEUED`）の発話は再生済みにしない。P が時刻指定ピン留めした回は `pinned_protect: true` で保護する。

5. **時刻引きと保存音／再合成の二系統検証（`replay`）**
   - `(program_id, elapsed_sec)` またはタイムゾーン付き ISO 時刻（例: `"2026-12-18T03:00:00+09:00"`）から該当発話を引く。
   - ① 保存済み送出前単独 PCM の SHA-256 照合再生 と、② 保存済み `.koe` 譜面＋コミット設定＋乱数種からの独立再合成照合 を分離し、不一致時は最大サンプル差と不一致位置を報告する。

## 2. 既存 `Nice_boat_period_minimal/mini_bunshinkyoku` への接続箇所

- **左上ノート＋$D(t)$ 表示**: `work/tts_live.jsonl`（本実装の `show` が互換行を同時出力）→ `src/tts_live.rs`
- **右下実再生スタンプ**: `src/air.rs` の再生開始通知 → `src/build_stamp.rs` の声エンジン版スロット
- **発話スプール注入**: アトミック `.wav.tmp` → `.wav`（`concepts/bunshin/bunshin_spool_bridge.py` と同一規約、比較枠では相槌・食い気味 OFF）

## 3. 単体実行と納品条件 5項目セルフテスト

```bash
/usr/local/bin/node concepts/live/test_live_loop.mjs
```
