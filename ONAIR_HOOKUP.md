# ONAIR_HOOKUP — LIVE を配信に載せる接続の状況（M1、2026-12-17 20:18 JST 時点）

## 結論：今の送出機（mini_bunshinkyoku、Rust）のままでは LIVE の 24 kHz WAV を配信で鳴らせない
- 送出機が音にするのは自分の中で合成した声だけ。外から入れられるのは文字（`manzai_spool/<seq>.json` の `text` と `manzai_inject/` のコメント）だけで、WAV を受け取る口はない。
- `mimi_spool/slot_*.wav` は送出機が書き出す出力（字幕の聞き取り用）で、入力ではない。
- 音声の出口は FIFO `/tmp/mini_bunshinkyoku_<pid>_0.pcm`（24 kHz s16le、ffmpeg への唯一の音声入力）。外から書き込むと送出機のミックスと混ざって配信が壊れるので使わない。
- whisper 経路の node 呼び出しも、送出機に埋め込まれた akina.cjs を動かすだけで、外から差し替えられない。
- そのため、今 `current` が配信に出しているのは自動配備の一言（文字を司会が読む）だけ。

## 必要な送出機の変更（最小、1 回だけ再起動が要る）
1. `src/manzai.rs` の `ManzaiLine` に、任意項目 `wav` を足す。中身は `<work>/live_onair/` の下のパスに限り、24 kHz・モノラル・16 bit・30 秒以内。
2. `src/main.rs` の漫才の合成箇所（`synth_start`/`synth_end` の辺り）で、`wav` があれば `audio::decode_wav_mono16` で読む。24 kHz・空でない・有限値・ピーク上限内なら、それをそのまま発話の PCM にする（口パクは振幅から作る）。条件を満たさなければ、いつもの声で `text` を合成し、ack の reason を `wav_fallback:<理由>` にする（失敗しても安定版の声で番組は続く）。
3. 今ある `manzai_ack.jsonl` の `aired`（`aired_ts_ms`、`dur_ms`）は変えない。これが本当に鳴った時刻になる。
4. 新しいビルドに差し替えるとき、送出機の再起動が 1 回要る（12/16 の実績では YouTube と X が約 8 秒途切れる）。再起動は送出機の担当が決める。

## LIVE 側（Carbon）に要る変更
- `runShowEpisode` は、AIR_START/AIR_END を台帳に自分で書いている（模擬の時刻）。配信に載せるときは、呼び出し側だけが台帳を書けるようにする選択肢が要る（例：`ledgerMode: "caller"`）。今のまま使うと、鳴っていない発話まで再生済みになり、設計（予約だけの発話は再生済みにしない）に反する。

## 送出機が変わった後に M1 側で入れるもの（未実装）
- 起動ラッパー `ぬくみLLM_live_onair`。`current` の `runShowEpisode` を作業用ディレクトリで実行し、`onPrepared24k` で受けた WAV を `live_onair/` に置いて、`wav` 付きの spool 行を出す。
- `manzai_ack` の `aired` を受けて、AIR_START を `aired_ts_ms`、AIR_END を `aired_ts_ms + dur_ms` として、本番の `aired_ledger.jsonl` に書く。`dropped` のときは AIR_* を書かない。
- 止めるとき：`~/nukumi_autofix/live_onair.off`
