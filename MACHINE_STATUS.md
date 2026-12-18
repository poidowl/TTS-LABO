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

- できること（2026-12-19 01:58:58 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 92.01 GiB（apfs） / node v22.21.1

- `kai-astra-j34-m6-00` run_live_script @d28269f OK: 2026-12-19 01:57:19 JST — rc=0 / {"side": 0, "panel": 20, "n": 20, "params": [[0.065, 0], [0.065, 0.05]], "stable": [[64, 22, 3], [57, 24, 3], [115, 41, 3]], "changed": 9, "delta": [-0.0006518532379506004, 0.0001588253443767701, -0.00010159042909805016, 0.006313385730226616], "worst_tenth": [0.004846737772165599, 0.0039257502997776805, 0.012645719069289046, 0.05440122995716591], "wins": [5, 4, 5, 2], "losses": [4, 5, 4, 6], "conflict": 0} — 全文: results/jobs/m6/kai-astra-j34-m6-00.jsonl
- `kai-astra-j33-m6-00` run_live_script @d28269f OK: 2026-12-19 01:29:29 JST — rc=0 / {"panel": 19, "side": 0, "n": 20, "mode": "single_peak", "params": [[0.065, 0.8, 3000, 0], [0.065, 0.8, 3000, 6]], "repeats_after_join": 29, "level_changed_frames": 27, "single_ref": 23, "multiple": [0, 1], "missing": [0, 0], "changed": [14], "delta": [[-2.97e-05, 7.11e-05, 0.0001305]], "worst_tenth": [0.0003118, 0.0005835, 0.0010314], "wins": [[6, 3, 4]], "losses": [[8, 11, 10]]} — 全文: results/jobs/m6/kai-astra-j33-m6-00.jsonl
- `kai-astra-j32-m6-00` run_live_script @d28269f OK: 2026-12-19 00:49:40 JST — rc=0 / {"panel": 18, "side": 0, "n": 20, "mode": "phase_vs_phase_level", "params": [[0.065, 0.8, 3000, 0], [0.065, 0.8, 3000, 6]], "repeats_after_join": 30, "level_changed_frames": 28, "changed": [15], "delta": [[-7.31e-05, -3.15e-05, 0.0001804]], "worst_tenth": [0.0004601, 0.0006031, 0.0013149], "wins": [[7, 5, 2]], "losses": [[8, 10, 12]]} — 全文: results/jobs/m6/kai-astra-j32-m6-00.jsonl
- `kai-astra-j31-m6-00` run_live_script @d28269f OK: 2026-12-18 23:57:17 JST — rc=0 / {"panel": 17, "side": 0, "n": 20, "mode": "phase_only", "params": [[0.065, 0.8, 0], [0.065, 0.8, 3000]], "repeats_after_join": 35, "phase_changed_frames": 33, "changed": [16], "delta": [[3.06e-05, 8.87e-05, -3.88e-05]], "worst_tenth": [0.0002398, 0.0008851, 0.0005334], "wins": [[7, 5, 9]], "losses": [[8, 11, 6]]} — 全文: results/jobs/m6/kai-astra-j31-m6-00.jsonl
- `kai-astra-j30-m6-00` run_live_script @d28269f OK: 2026-12-18 22:58:37 JST — rc=0 / {"panel": 16, "side": 0, "n": 20, "mode": "unit_copy", "params": [[0.065, 0.8, 0], [0.065, 0.8, 1.6]], "copies_before_join": [100, 59], "changed": [14], "delta": [[0.0068418, 0.0045398, 0.0089665]], "worst_tenth": [0.0434271, 0.0354712, 0.0663849], "wins": [[5, 5, 6]], "losses": [[9, 9, 8]]} — 全文: results/jobs/m6/kai-astra-j30-m6-00.jsonl
- `kai-astra-j29-m6-00` run_live_script @d28269f OK: 2026-12-18 22:03:34 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":null,"mode":"burst_copy","half_changed":[0,0],"worst_tenth":[0.0,0.0,0.0],"panel":15,"side":0,"n":20,"params":[[0.065,0.8,442,0],[0.065,0.8,442,1.6]],"worst_index":[0,0,0],"changed":[0],"delta":[[0.0,0.0,0.0]],"wins":[[0,0,0]],"losses":[[0,0,0]],"tail":[[0.0,0.0,0.0]]} — 全文: results/jobs/m6/kai-astra-j29-m6-00.jsonl
- `kai-astra-j28-m6-00` run_live_script @d28269f OK: 2026-12-18 20:00:34 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[0.0071916,0.0046121,-0.0003009],"mode":"onset_drift","half_changed":[4,2],"worst_tenth":[0.0283155,0.0276445,0.0410314],"panel":14,"side":0,"n":20,"params":[[0.065,0.8,442,0],[0.065,0.8,442,1]],"worst_index":[19,19,6],"changed":[6],"delta":[[0.0021575,0.0013836,-9.03e-05]],"wins":[[2,3,3]],"losses":[[4,3,3]],"tail":[[0.0359908,0.0296022,0.0499387]]} — 全文: results/jobs/m6/kai-astra-j28-m6-00.jsonl
- `kai-astra-j27-m6-00` run_live_script @d28269f OK: 2026-12-18 19:42:49 JST — rc=0 / {"replay_delta":[-0.0589909,-0.0707274,-0.1668051],"replay_changed":true,"changed_mean":[-0.020949,-0.0178926,-0.0468177],"mode":"depth_recheck","half_changed":[10,9],"worst_tenth":[0.0007715,0.0169725,0.0439098],"panel":13,"side":0,"n":20,"params":[[0.065,0.8,262],[0.065,0.8,442]],"worst_index":[3,3,3],"changed":[19],"delta":[[-0.0199015,-0.016998,-0.0444769]],"wins":[[18,16,16]],"losses":[[1,3,3]],"tail":[[0.0015431,0.0267793,0.0596543]]} — 全文: results/jobs/m6/kai-astra-j27-m6-00.jsonl
- `kai-astra-j26-m6-00` run_live_script @d28269f OK: 2026-12-18 19:01:15 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.0713732,-0.0428918,-0.1072161],"mode":"first_example","half_changed":[10,10],"worst_tenth":[0.0102987,0.0213091,0.0401056],"panel":12,"side":0,"n":20,"params":[[0.065,0.8,242],[0.065,0.8,262]],"worst_index":[16,16,16],"changed":[20],"delta":[[-0.0713732,-0.0428918,-0.1072161]],"wins":[[19,19,19]],"losses":[[1,1,1]],"tail":[[0.0354405,0.0444981,0.0889363]]} — 全文: results/jobs/m6/kai-astra-j26-m6-00.jsonl
- `kai-astra-j25-m6-00` run_live_script @d28269f OK: 2026-12-18 18:56:44 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.0361153,-0.0370188,-0.0782225],"mode":"one_vs_ten","half_changed":[10,9],"worst_tenth":[-0.0022414,-0.0011874,-0.005393],"panel":11,"side":0,"n":20,"params":[[0.065,0.8,262],[0.065,0.8,442]],"worst_index":[13,13,13],"changed":[19],"delta":[[-0.0343095,-0.0351679,-0.0743114]],"wins":[[19,19,19]],"losses":[[0,0,0]],"tail":[[0.0,0.0,0.0]]} — 全文: results/jobs/m6/kai-astra-j25-m6-00.jsonl
- 詳細: hosts/m6/status.json

### GALLERIA（PC）（galleria）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-19 01:58:59 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 13.48 GiB（tmpfs） / node v22.21.1

- `kai-astra-j34-galleria-00` run_live_script @d28269f OK: 2026-12-19 01:56:52 JST — rc=0 / {"side": 1, "panel": 20, "n": 20, "params": [[0.065, 0], [0.065, 0.05]], "stable": [[64, 22, 3], [57, 24, 3], [115, 41, 3]], "changed": 6, "delta": [-5.271931237494643e-05, -0.00012638260023025428, 1.1526365360989277e-05, 0.0008047893664808487], "worst_tenth": [0.0020642943401806835, 0.0018268345853213186, 0.0016617060600901956, 0.0330679557389543], "wins": [4, 4, 3, 3], "losses": [2, 2, 3, 3], "conflict": 2} — 全文: results/jobs/galleria/kai-astra-j34-galleria-00.jsonl
- `kai-astra-j33-galleria-00` run_live_script @d28269f OK: 2026-12-19 01:29:06 JST — rc=0 / {"panel": 19, "side": 1, "n": 20, "mode": "single_peak", "params": [[0.065, 0.8, 3000, 0], [0.065, 0.8, 3000, 6]], "repeats_after_join": 30, "level_changed_frames": 26, "single_ref": 22, "multiple": [1, 3], "missing": [1, 1], "changed": [13], "delta": [[-2.58e-05, 9.78e-05, 0.0001379]], "worst_tenth": [0.0003712, 0.0007111, 0.00106], "wins": [[5, 2, 3]], "losses": [[8, 11, 10]]} — 全文: results/jobs/galleria/kai-astra-j33-galleria-00.jsonl
- `kai-astra-j32-galleria-00` run_live_script @d28269f OK: 2026-12-19 00:49:14 JST — rc=0 / {"panel": 18, "side": 1, "n": 20, "mode": "phase_vs_phase_level", "params": [[0.065, 0.8, 3000, 0], [0.065, 0.8, 3000, 6]], "repeats_after_join": 29, "level_changed_frames": 26, "changed": [15], "delta": [[-7.02e-05, -0.0001186, 0.0001089]], "worst_tenth": [0.0004183, 0.0004734, 0.0007285], "wins": [[7, 7, 2]], "losses": [[8, 8, 13]]} — 全文: results/jobs/galleria/kai-astra-j32-galleria-00.jsonl
- `kai-astra-j31-galleria-00` run_live_script @d28269f OK: 2026-12-18 23:56:50 JST — rc=0 / {"panel": 17, "side": 1, "n": 20, "mode": "phase_only", "params": [[0.065, 0.8, 0], [0.065, 0.8, 3000]], "repeats_after_join": 36, "phase_changed_frames": 32, "changed": [16], "delta": [[5.84e-05, 0.0001256, 8.58e-05]], "worst_tenth": [0.0007261, 0.0011688, 0.0006942], "wins": [[8, 8, 8]], "losses": [[8, 8, 7]]} — 全文: results/jobs/galleria/kai-astra-j31-galleria-00.jsonl
- `kai-astra-j30-galleria-00` run_live_script @d28269f OK: 2026-12-18 22:58:05 JST — rc=0 / {"panel": 16, "side": 1, "n": 20, "mode": "unit_copy", "params": [[0.065, 0.8, 0], [0.065, 0.8, 1.6]], "copies_before_join": [99, 62], "changed": [15], "delta": [[0.0028066, 0.0017348, 0.0063366]], "worst_tenth": [0.0328374, 0.0239774, 0.0499163], "wins": [[7, 6, 5]], "losses": [[8, 9, 10]]} — 全文: results/jobs/galleria/kai-astra-j30-galleria-00.jsonl
- `kai-astra-j29-galleria-00` run_live_script @d28269f OK: 2026-12-18 22:01:34 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":null,"mode":"burst_copy","half_changed":[0,0],"worst_tenth":[0.0,0.0,0.0],"panel":15,"side":1,"n":20,"params":[[0.065,0.8,442,0],[0.065,0.8,442,1.6]],"worst_index":[0,0,0],"changed":[0],"delta":[[0.0,0.0,0.0]],"wins":[[0,0,0]],"losses":[[0,0,0]],"tail":[[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j29-galleria-00.jsonl
- `kai-astra-j28-galleria-00` run_live_script @d28269f OK: 2026-12-18 19:59:49 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[0.0071635,0.0045252,-0.0002778],"mode":"onset_drift","half_changed":[4,2],"worst_tenth":[0.0285917,0.0277867,0.0409236],"panel":14,"side":1,"n":20,"params":[[0.065,0.8,442,0],[0.065,0.8,442,1]],"worst_index":[19,19,6],"changed":[6],"delta":[[0.0021491,0.0013575,-8.33e-05]],"wins":[[2,3,3]],"losses":[[4,3,3]],"tail":[[0.0362226,0.029537,0.0499295]]} — 全文: results/jobs/galleria/kai-astra-j28-galleria-00.jsonl
- `kai-astra-j27-galleria-00` run_live_script @d28269f OK: 2026-12-18 19:41:32 JST — rc=0 / {"replay_delta":[-0.0593722,-0.070379,-0.1652941],"replay_changed":true,"changed_mean":[-0.0207963,-0.017897,-0.0466345],"mode":"depth_recheck","half_changed":[10,9],"worst_tenth":[0.0008439,0.0168796,0.0436103],"panel":13,"side":1,"n":20,"params":[[0.065,0.8,262],[0.065,0.8,442]],"worst_index":[7,3,3],"changed":[19],"delta":[[-0.0197565,-0.0170022,-0.0443028]],"wins":[[17,16,16]],"losses":[[2,3,3]],"tail":[[0.0014689,0.0263085,0.0591488]]} — 全文: results/jobs/galleria/kai-astra-j27-galleria-00.jsonl
- `kai-astra-j26-galleria-00` run_live_script @d28269f OK: 2026-12-18 19:00:10 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.0718656,-0.0431718,-0.1099307],"mode":"first_example","half_changed":[10,10],"worst_tenth":[-0.0008723,0.0171588,0.0488435],"panel":12,"side":1,"n":20,"params":[[0.065,0.8,242],[0.065,0.8,262]],"worst_index":[16,16,16],"changed":[20],"delta":[[-0.0718656,-0.0431718,-0.1099307]],"wins":[[19,19,19]],"losses":[[1,1,1]],"tail":[[0.0286244,0.0365285,0.1058556]]} — 全文: results/jobs/galleria/kai-astra-j26-galleria-00.jsonl
- `kai-astra-j25-galleria-00` run_live_script @d28269f OK: 2026-12-18 18:56:04 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.0361144,-0.0369569,-0.0782893],"mode":"one_vs_ten","half_changed":[10,9],"worst_tenth":[-0.0022912,-0.0010992,-0.0056641],"panel":11,"side":1,"n":20,"params":[[0.065,0.8,262],[0.065,0.8,442]],"worst_index":[13,13,13],"changed":[19],"delta":[[-0.0343087,-0.035109,-0.0743748]],"wins":[[19,19,19]],"losses":[[0,0,0]],"tail":[[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j25-galleria-00.jsonl
- 詳細: hosts/galleria/status.json

<!-- live-hosts:end -->
