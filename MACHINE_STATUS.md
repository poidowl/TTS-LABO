# MACHINE_STATUS（M1 の live-autodeploy が自動で書いています。手で編集しない）

- 更新: 2026-12-18 11:59:23 JST
- テストした LIVE の版: `d28269f9b2cf398301cc9ca68bb96037f2638941` — Test three join costs on 96 unseen host prompts per bank without changing station settings (2026-12-18 11:57:52 +0900)
- 結果: **promoted**
- 本番の版（current）: `d28269f`　直前の安定版（previous）: `fe844b3`
- 漫才への一言: ライブブランチの新版がテストを通って本番入りしたで
- 配信への接続（current の声が本当に鳴るか）: 同じブランチの ONAIR_HOOKUP.md を見る

## テスト（M1 実機、taskpolicy -b / nice 19、失敗時は1回だけ再実行）

### `concepts/live/test_live_loop.mjs` rc=0 (52.2s)

~~~
{
  "ok": true,
  "branch": "LIVE",
  "criteria_passed": 5,
  "lux_bridge_confirmed": 2,
  "l001_raw_roundtrip": {
    "alignedLagMs": 0,
    "independentValidCount": 29,
    "missingOrig": 75,
    "missingRt": 75,
    "boundaryMeanAbsDeltaD": 0.078289,
    "centerMeanAbsDeltaD": 0.111459,
    "counterexampleTriggered": true,
    "boundaryCriterion": "spectral_flux_tertiles_24band"
  },
  "replay_03am_sha256": "55c3224ef57b10c5",
  "koe_rerender_bit_exact": true,
  "rejected_searchable": "badcafe"
}
~~~

## machine_requests

- `repo:path6-panel-m6-01` OK: host=m6: M1 が ssh で実行させる（結果は下の「他ホストの実行結果」と hosts/m6/status.json）
- `repo:path6-panel-galleria-01` OK: host=galleria: M1 が ssh で実行させる（結果は下の「他ホストの実行結果」と hosts/galleria/status.json）

使える action（LIVE に `concepts/live/machine_requests.json` をコミット。形式: `{"requests":[{"id":"r1","action":"pip_install","args":{"packages":["scipy"]}}]}`。任意コマンドは不可）:

- `npm_install`: そのコミットの package.json で npm ci/install（--ignore-scripts、リポジトリ内のみ）
- `pip_install`: ~/ttslabo_live_deploy/venv に許可リストのパッケージを入れる: huggingface_hub, librosa, numpy, praat-parselmouth, pyworld, scipy, soundfile
- `fetch_hf_dataset`: Hugging Face のデータセットのファイルを ~/ttslabo_live_deploy/data/ に取る（許可: Lami/Lux-Japanese-Speech-Corpus）
- `run_live_script`: リポジトリ内の .mjs/.py を低優先度で実行し出力末尾を返す（script は concepts/live/ 直下の名前、または concepts/ 以下のパス。ref で AKINA など別ブランチの版を指定できる。最長180分）
- `rerun`: 指定 sha（省略時は LIVE 先頭）をもう一度テスト→昇格する
- `run_private_script`: M6 / GALLERIA の非公開パック（NUKUMI_PRIVATE_VOICE_DIR）の中の .py/.mjs/.cjs を、そのパックの場所で低優先度で実行する。args.stdout を付ければ標準出力を全部ファイルに保存し、M1 が LIVE_MACHINE の results/<stdout> に数値と試験 ID だけを載せる

## 直近の履歴

- 2026-12-18 11:59:23 JST `d28269f` promoted 
- 2026-12-18 11:04:38 JST `fe844b3` promoted 
- 2026-12-18 10:54:55 JST `99acedd` promoted 
- 2026-12-18 10:49:42 JST `1eb512d` promoted 
- 2026-12-18 10:46:03 JST `98a1bd0` promoted 
- 2026-12-18 10:42:54 JST `a593502` promoted 
- 2026-12-18 10:38:32 JST `928bfb2` promoted request repo:path2-air-01 (run_live_script) failed
- 2026-12-18 10:35:10 JST `08882c6` promoted 
- 2026-12-18 10:31:36 JST `e5c510b` promoted request repo:path1-air-01 (run_live_script) failed
- 2026-12-18 09:24:43 JST `ceaeff4` promoted 

詰まり（2 回続けてテスト失敗・許可外の依頼・取得できない依存・昇格失敗・見張り番自体のエラー）は GitHub の commit status `live-autodeploy` = failure になり、Grok Bot が拾います。

<!-- live-hosts:begin -->
## 他ホストの実行結果（M6 / GALLERIA）

LIVE の concepts/live/machine_requests.json で host に m6 か galleria を付けた依頼を、M1 が ssh で各機に実行させて、ここへ書く。書き方は同じブランチの MACHINE_REQUESTS.md。

### M6 Mac mini（m6）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-18 13:06:54 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 92.73 GiB（apfs） / node v22.21.1

- `kai-astra-j8-m6-00` run_live_script @d28269f 実行中: 2026-12-18 13:02:07 JST — 
- `kai-astra-j8-m6-01` run_live_script @d28269f 実行中: 2026-12-18 13:02:08 JST — 
- `kai-astra-j8-m6-02` run_live_script @d28269f 実行中: 2026-12-18 13:02:08 JST — 
- `kai-astra-j8-m6-03` run_live_script @d28269f 実行中: 2026-12-18 13:02:09 JST — 
- `kai-astra-j8-m6-04` run_live_script @d28269f 実行中: 2026-12-18 13:02:12 JST — 
- `kai-astra-j8-m6-05` run_live_script @d28269f 実行中: 2026-12-18 13:02:13 JST — 
- `kai-astra-j8-m6-06` run_live_script @d28269f 実行中: 2026-12-18 13:02:13 JST — 
- `kai-astra-j8-m6-07` run_live_script @d28269f 実行中: 2026-12-18 13:02:14 JST — 
- `kai-astra-j8-m6-08` run_live_script @d28269f 実行中: 2026-12-18 13:02:14 JST — 
- `kai-astra-j8-m6-09` run_live_script @d28269f 実行中: 2026-12-18 13:02:16 JST — 
- 詳細: hosts/m6/status.json

### GALLERIA（PC）（galleria）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-18 13:06:56 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 13.48 GiB（tmpfs） / node v22.21.1

- `kai-astra-j8-galleria-11` run_live_script @d28269f OK: 2026-12-18 13:02:08 JST — rc=0 / {"panel":11,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.05],[0.065,0.15],[0.095,0.05],[0.045,0.05]],"changed":[0,0,0,0,0],"delta":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"wins":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"losses":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"tail":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"worst":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"peak":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j8-galleria-11.jsonl
- `kai-astra-j8-galleria-10` run_live_script @d28269f OK: 2026-12-18 13:01:11 JST — rc=0 / {"panel":10,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.05],[0.065,0.15],[0.095,0.05],[0.045,0.05]],"changed":[1,0,1,1,0],"delta":[[0.0002826,0.000239,0.0003882],[0.0,0.0,0.0],[0.0001646,4.49e-05,2.1e-05],[0.0002826,0.000239,0.0003882],[0.0,0.0,0.0]],"wins":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"losses":[[1,1,1],[0,0,0],[1,1,1],[1,1,1],[0,0,0]],"tail":[[0.002826,0.00239,0.003882],[0.0,0.0,0.0],[0.001646,0.000449,0.00021],[0.002826,0.00239,0.003882],[0.0,0.0,0.0]],"worst":[[38,38,38],[0,0,0],[38,38,38],[38,38,38],[0,0,0]],"peak":[[0.0113,0.00956,0.01553],[0.0,0.0,0.0],[0.00659,0.0018,0.00084],[0.0113,0.00956,0.01553],[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j8-galleria-10.jsonl
- `kai-astra-j8-galleria-09` run_live_script @d28269f OK: 2026-12-18 13:00:11 JST — rc=0 / {"panel":9,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.05],[0.065,0.15],[0.095,0.05],[0.045,0.05]],"changed":[0,0,0,0,0],"delta":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"wins":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"losses":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"tail":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"worst":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"peak":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j8-galleria-09.jsonl
- `kai-astra-j8-galleria-08` run_live_script @d28269f OK: 2026-12-18 12:59:08 JST — rc=0 / {"panel":8,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.05],[0.065,0.15],[0.095,0.05],[0.045,0.05]],"changed":[0,0,0,0,0],"delta":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"wins":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"losses":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"tail":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"worst":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"peak":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j8-galleria-08.jsonl
- `kai-astra-j8-galleria-07` run_live_script @d28269f OK: 2026-12-18 12:58:05 JST — rc=0 / {"panel":7,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.05],[0.065,0.15],[0.095,0.05],[0.045,0.05]],"changed":[0,0,0,0,0],"delta":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"wins":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"losses":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"tail":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"worst":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"peak":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j8-galleria-07.jsonl
- `kai-astra-j8-galleria-06` run_live_script @d28269f OK: 2026-12-18 12:57:00 JST — rc=0 / {"panel":6,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.05],[0.065,0.15],[0.095,0.05],[0.045,0.05]],"changed":[0,0,0,0,0],"delta":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"wins":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"losses":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"tail":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"worst":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"peak":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j8-galleria-06.jsonl
- `kai-astra-j8-galleria-05` run_live_script @d28269f OK: 2026-12-18 12:55:59 JST — rc=0 / {"panel":5,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.05],[0.065,0.15],[0.095,0.05],[0.045,0.05]],"changed":[1,0,0,1,0],"delta":[[-8.3e-06,-8.9e-06,3.92e-05],[0.0,0.0,0.0],[0.0,0.0,0.0],[-8.3e-06,-8.9e-06,3.92e-05],[0.0,0.0,0.0]],"wins":[[1,1,0],[0,0,0],[0,0,0],[1,1,0],[0,0,0]],"losses":[[0,0,1],[0,0,0],[0,0,0],[0,0,1],[0,0,0]],"tail":[[0.0,0.0,0.000392],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.000392],[0.0,0.0,0.0]],"worst":[[0,0,10],[0,0,0],[0,0,0],[0,0,10],[0,0,0]],"peak":[[0.0,0.0,0.00157],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.00157],[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j8-galleria-05.jsonl
- `kai-astra-j8-galleria-04` run_live_script @d28269f OK: 2026-12-18 12:54:56 JST — rc=0 / {"panel":4,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.05],[0.065,0.15],[0.095,0.05],[0.045,0.05]],"changed":[0,0,0,0,1],"delta":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[-8.14e-05,-8.88e-05,-3.91e-05]],"wins":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[1,1,1]],"losses":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"tail":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"worst":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"peak":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j8-galleria-04.jsonl
- `kai-astra-j8-galleria-03` run_live_script @d28269f OK: 2026-12-18 12:53:57 JST — rc=0 / {"panel":3,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.05],[0.065,0.15],[0.095,0.05],[0.045,0.05]],"changed":[0,0,0,0,0],"delta":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"wins":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"losses":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"tail":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]],"worst":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"peak":[[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j8-galleria-03.jsonl
- `kai-astra-j8-galleria-02` run_live_script @d28269f OK: 2026-12-18 12:52:55 JST — rc=0 / {"panel":2,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.05],[0.065,0.15],[0.095,0.05],[0.045,0.05]],"changed":[1,0,0,1,0],"delta":[[6.7e-06,1.08e-05,5.29e-05],[0.0,0.0,0.0],[0.0,0.0,0.0],[6.7e-06,1.08e-05,5.29e-05],[0.0,0.0,0.0]],"wins":[[0,0,0],[0,0,0],[0,0,0],[0,0,0],[0,0,0]],"losses":[[1,1,1],[0,0,0],[0,0,0],[1,1,1],[0,0,0]],"tail":[[6.7e-05,0.000108,0.000529],[0.0,0.0,0.0],[0.0,0.0,0.0],[6.7e-05,0.000108,0.000529],[0.0,0.0,0.0]],"worst":[[21,21,21],[0,0,0],[0,0,0],[21,21,21],[0,0,0]],"peak":[[0.00027,0.00043,0.00212],[0.0,0.0,0.0],[0.0,0.0,0.0],[0.00027,0.00043,0.00212],[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j8-galleria-02.jsonl
- 詳細: hosts/galleria/status.json

- `test-badhost-001`: rejected: host 'mars' not in ['m1', 'm6', 'galleria']
<!-- live-hosts:end -->
