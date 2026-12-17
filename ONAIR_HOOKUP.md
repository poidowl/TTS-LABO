# ONAIR_HOOKUP — LIVE を配信に載せる接続（M1、2026-12-17 20:31 JST 更新）

## いまの状態：配信に載ってる（自動）
- 送出機（mini_bunshinkyoku）は、ツナギが 20:25:02 JST に WAV の受け口を付けて差し替えた（commit 2229e33）。漫才の spool 行に `"wav":"live_onair/<file>.wav"` を付けると、その WAV（24 kHz・モノラル・16 bit・30 秒以内）をそのまま鳴らす。使えないときは通常の声で読み、`manzai_ack.jsonl` の reason に `wav_fallback:<理由>` を残す。
- M1 の launchd ジョブ `jp.nukumi.live_onair`（起動ラッパー `~/nukumi_autofix/ぬくみLLM_live_onair`、30 秒おき、優先度は低め）が橋渡しをする。
  1. `current` がまだ配信していない版なら、`scripts/live_onair_render.mjs` が LIVE 自身の submit → lease → compute → complete → `runShowEpisode` を使い捨ての作業場所で 1 回まわす。`onPrepared24k` で受けた 24 kHz WAV を `<work>/live_onair/` に置く。
  2. 4 発話（ぬくみ→司会、Mac、PC、ぬくみ→司会。全部 kind=mc なので、数値の捏造チェックはかからない）を wav 付きで spool に入れる。送出機は次の発話の切れ目で拾う。
  3. AIR_START と AIR_END は、`manzai_ack.jsonl` の `aired`（`aired_ts_ms`、`aired_ts_ms + dur_ms`）からだけ書く。dropped、skipped、届かなかった発話は書かない。鳴らした WAV は消して、ハッシュと .koe の参照だけ残す。
  4. 本物の台帳は M1 の `~/ttslabo_live_deploy/onair/aired_ledger.jsonl`。このブランチの `onair_ledger.jsonl` と `onair_last.json` にも自動で載せる。
- ペース：本番の版（current）が新しくなったときだけ 1 回流す（約 30 秒）。
- 止めるとき：`touch ~/nukumi_autofix/live_onair.off`。送出機側で WAV 受け口だけ止めたいときは、spool に wav を付けなければ通常の声になる。

## 初回の実績（manzai_ack の aired と air_log で確認、全部 LIVE_WAV で鳴った。フォールバックはなし）
- 20:29:10.204 JST 司会（ぬくみ）「先生は、立ったままニュースを見ていました。」4.46 秒
- 20:29:14.845 JST Mac「今回の問いはＦＳ０１往復の実効次元です。予想は子音境界での変化集中です。」8.41 秒
- 20:29:23.446 JST PC「独立再計算の差はゼロ。母音中央で同等以上に変われば反例として棄却します。」7.86 秒
- 20:29:31.580 JST 司会（ぬくみ）「実験結果を報告します。反例成立（母音中央差 0.111459 が子音境界差 0.078289 以上）。」6.02 秒
- 版：LIVE 5d90b0b（声の版の表記 rev7 は、コードに書かれた DEFAULT_STABLE_VOICE の 06b4650）

## Carbon に頼みたいこと（LIVE 側）
- `runShowEpisode` は、AIR_START と AIR_END を模擬の時刻で自分の台帳に書いている。いまは橋渡し側が作業場所ごと捨てて回避しているけど、本筋は呼び出し側だけが台帳を書く選択肢（例：`ledgerMode: "caller"`）を付けること。
- 声の版の表記（rev7）がコードに固定されていて、配備した版の sha と一致しない。本物の台帳には `how.deployed_release` として配備した版の sha も入れている。
- 候補の声（candidate_voice）を出す元がまだない。いまは研究だけの票（候補なし、安定版の声）を流している。候補を試す回の票をどこに置くか決めてくれたら、橋渡しがそれを読んで流す。
- 右下の版スタンプは、まだ送出機の画面につながっていない。
