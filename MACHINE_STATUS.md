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

- できること（2026-12-18 20:24:17 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 92.57 GiB（apfs） / node v22.21.1

- `kai-astra-j28-m6-00` run_live_script @d28269f OK: 2026-12-18 20:00:34 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[0.0071916,0.0046121,-0.0003009],"mode":"onset_drift","half_changed":[4,2],"worst_tenth":[0.0283155,0.0276445,0.0410314],"panel":14,"side":0,"n":20,"params":[[0.065,0.8,442,0],[0.065,0.8,442,1]],"worst_index":[19,19,6],"changed":[6],"delta":[[0.0021575,0.0013836,-9.03e-05]],"wins":[[2,3,3]],"losses":[[4,3,3]],"tail":[[0.0359908,0.0296022,0.0499387]]} — 全文: results/jobs/m6/kai-astra-j28-m6-00.jsonl
- `kai-astra-j27-m6-00` run_live_script @d28269f OK: 2026-12-18 19:42:49 JST — rc=0 / {"replay_delta":[-0.0589909,-0.0707274,-0.1668051],"replay_changed":true,"changed_mean":[-0.020949,-0.0178926,-0.0468177],"mode":"depth_recheck","half_changed":[10,9],"worst_tenth":[0.0007715,0.0169725,0.0439098],"panel":13,"side":0,"n":20,"params":[[0.065,0.8,262],[0.065,0.8,442]],"worst_index":[3,3,3],"changed":[19],"delta":[[-0.0199015,-0.016998,-0.0444769]],"wins":[[18,16,16]],"losses":[[1,3,3]],"tail":[[0.0015431,0.0267793,0.0596543]]} — 全文: results/jobs/m6/kai-astra-j27-m6-00.jsonl
- `kai-astra-j26-m6-00` run_live_script @d28269f OK: 2026-12-18 19:01:15 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.0713732,-0.0428918,-0.1072161],"mode":"first_example","half_changed":[10,10],"worst_tenth":[0.0102987,0.0213091,0.0401056],"panel":12,"side":0,"n":20,"params":[[0.065,0.8,242],[0.065,0.8,262]],"worst_index":[16,16,16],"changed":[20],"delta":[[-0.0713732,-0.0428918,-0.1072161]],"wins":[[19,19,19]],"losses":[[1,1,1]],"tail":[[0.0354405,0.0444981,0.0889363]]} — 全文: results/jobs/m6/kai-astra-j26-m6-00.jsonl
- `kai-astra-j25-m6-00` run_live_script @d28269f OK: 2026-12-18 18:56:44 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.0361153,-0.0370188,-0.0782225],"mode":"one_vs_ten","half_changed":[10,9],"worst_tenth":[-0.0022414,-0.0011874,-0.005393],"panel":11,"side":0,"n":20,"params":[[0.065,0.8,262],[0.065,0.8,442]],"worst_index":[13,13,13],"changed":[19],"delta":[[-0.0343095,-0.0351679,-0.0743114]],"wins":[[19,19,19]],"losses":[[0,0,0]],"tail":[[0.0,0.0,0.0]]} — 全文: results/jobs/m6/kai-astra-j25-m6-00.jsonl
- `path6-panel-m6-01` run_live_script @d28269f OK: 2026-12-18 18:41:58 JST — rc=0 / {"side":0,"n":96,"params":[[0.15,0],[0.08,0],[0.065,0],[0.1,0]],"changed":[84,88,78],"delta":[[-0.0015148,-0.0009689,-6.19e-05],[-0.0019179,-0.0011978,-0.0007949],[-0.0004469,-0.0004711,-8.35e-05]],"wins":[[52,52,48],[54,57,56],[46,49,42]],"losses":[[32,32,36],[34,31,32],[32,29,36]],"worst":[[57,77,78],[77,73,78],[19,57,21]],"peak":[[0.00355,0.00395,0.01222],[0.00319,0.00632,0.01222],[0.00356,0.00371,0.01186]]} / {"metal": 100000, "negative": [[1.0, 1.0, 0.564], [1.0, 1.0, 0.964], [0.997, 0.996, 0.617]], "all_negative": [0.564, 0.964, 0.616]} — 全文: results/jobs/m6/path6-panel-m6-01.jsonl
- `kai-astra-j24-m6-00` run_live_script @d28269f OK: 2026-12-18 18:35:13 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.1377886,-0.0956111,-0.1931116],"mode":"breadth_442","half_changed":[10,10],"worst_tenth":[-0.0644336,-0.0448075,-0.0461607],"panel":10,"side":0,"n":20,"params":[[0.065,0.8,242],[0.065,0.8,442]],"worst_index":[2,2,2],"changed":[20],"delta":[[-0.1377886,-0.0956111,-0.1931116]],"wins":[[20,20,20]],"losses":[[0,0,0]],"tail":[[-0.0464322,-0.0345887,-0.0283276]]} — 全文: results/jobs/m6/kai-astra-j24-m6-00.jsonl
- `kai-astra-j23-m6-00` run_live_script @d28269f OK: 2026-12-18 18:21:39 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.0074703,-0.0087691,-0.0169421],"mode":"depth_442","half_changed":[2,7],"worst_tenth":[0.0041048,0.0062762,0.0101631],"panel":9,"side":0,"n":20,"params":[[0.065,0.8,242],[0.065,0.8,442]],"worst_index":[13,13,10],"changed":[9],"delta":[[-0.0033616,-0.0039461,-0.007624]],"wins":[[6,6,7]],"losses":[[3,3,2]],"tail":[[0.0046889,0.0107866,0.0117613]]} — 全文: results/jobs/m6/kai-astra-j23-m6-00.jsonl
- `kai-astra-j22-m6-00` run_live_script @d28269f OK: 2026-12-18 18:01:06 JST — rc=0 / {"replay_delta":[-0.0378669,-0.0519204,-0.121083],"replay_changed":true,"changed_mean":[-0.0640947,-0.0557657,-0.1173886],"mode":"bulk_context","known_new_changed":[10,10],"worst_tenth":[-0.0069597,-0.0082849,0.007405],"panel":8,"side":0,"n":20,"params":[[0.065,0.8,42],[0.065,0.8,242]],"worst_index":[9,9,9],"changed":[20],"delta":[[-0.0640947,-0.0557657,-0.1173886]],"wins":[[20,19,19]],"losses":[[0,1,1]],"tail":[[-0.0014459,0.0032303,0.0218729]]} — 全文: results/jobs/m6/kai-astra-j22-m6-00.jsonl
- `kai-astra-j21-m6-00` run_live_script @d28269f OK: 2026-12-18 17:54:05 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":null,"mode":"min_copies","panel":7,"side":0,"n":10,"params":[[0.065,0.8,42,0],[0.065,0.8,42,1]],"worst_index":[0,0,0],"changed":[0],"delta":[[0.0,0.0,0.0]],"wins":[[0,0,0]],"losses":[[0,0,0]],"tail":[[0.0,0.0,0.0]]} — 全文: results/jobs/m6/kai-astra-j21-m6-00.jsonl
- `kai-astra-j20-m6-00` run_live_script @d28269f OK: 2026-12-18 17:03:01 JST — rc=0 / {"replay_delta":[0.00371,0.0152645,0.0330902],"replay_changed":true,"changed_mean":[-0.0114705,-0.0196058,-0.0536223],"mode":"extra_context_phase","panel":6,"side":0,"n":10,"params":[[0.065,0.8,32],[0.065,0.8,42]],"worst_index":[8,8,2],"changed":[5],"delta":[[-0.0057353,-0.0098029,-0.0268112]],"wins":[[3,3,4]],"losses":[[2,2,1]],"tail":[[0.0123286,0.0064841,0.0055928]]} — 全文: results/jobs/m6/kai-astra-j20-m6-00.jsonl
- 詳細: hosts/m6/status.json

### GALLERIA（PC）（galleria）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-18 20:24:18 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 13.48 GiB（tmpfs） / node v22.21.1

- `kai-astra-j28-galleria-00` run_live_script @d28269f OK: 2026-12-18 19:59:49 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[0.0071635,0.0045252,-0.0002778],"mode":"onset_drift","half_changed":[4,2],"worst_tenth":[0.0285917,0.0277867,0.0409236],"panel":14,"side":1,"n":20,"params":[[0.065,0.8,442,0],[0.065,0.8,442,1]],"worst_index":[19,19,6],"changed":[6],"delta":[[0.0021491,0.0013575,-8.33e-05]],"wins":[[2,3,3]],"losses":[[4,3,3]],"tail":[[0.0362226,0.029537,0.0499295]]} — 全文: results/jobs/galleria/kai-astra-j28-galleria-00.jsonl
- `kai-astra-j27-galleria-00` run_live_script @d28269f OK: 2026-12-18 19:41:32 JST — rc=0 / {"replay_delta":[-0.0593722,-0.070379,-0.1652941],"replay_changed":true,"changed_mean":[-0.0207963,-0.017897,-0.0466345],"mode":"depth_recheck","half_changed":[10,9],"worst_tenth":[0.0008439,0.0168796,0.0436103],"panel":13,"side":1,"n":20,"params":[[0.065,0.8,262],[0.065,0.8,442]],"worst_index":[7,3,3],"changed":[19],"delta":[[-0.0197565,-0.0170022,-0.0443028]],"wins":[[17,16,16]],"losses":[[2,3,3]],"tail":[[0.0014689,0.0263085,0.0591488]]} — 全文: results/jobs/galleria/kai-astra-j27-galleria-00.jsonl
- `kai-astra-j26-galleria-00` run_live_script @d28269f OK: 2026-12-18 19:00:10 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.0718656,-0.0431718,-0.1099307],"mode":"first_example","half_changed":[10,10],"worst_tenth":[-0.0008723,0.0171588,0.0488435],"panel":12,"side":1,"n":20,"params":[[0.065,0.8,242],[0.065,0.8,262]],"worst_index":[16,16,16],"changed":[20],"delta":[[-0.0718656,-0.0431718,-0.1099307]],"wins":[[19,19,19]],"losses":[[1,1,1]],"tail":[[0.0286244,0.0365285,0.1058556]]} — 全文: results/jobs/galleria/kai-astra-j26-galleria-00.jsonl
- `kai-astra-j25-galleria-00` run_live_script @d28269f OK: 2026-12-18 18:56:04 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.0361144,-0.0369569,-0.0782893],"mode":"one_vs_ten","half_changed":[10,9],"worst_tenth":[-0.0022912,-0.0010992,-0.0056641],"panel":11,"side":1,"n":20,"params":[[0.065,0.8,262],[0.065,0.8,442]],"worst_index":[13,13,13],"changed":[19],"delta":[[-0.0343087,-0.035109,-0.0743748]],"wins":[[19,19,19]],"losses":[[0,0,0]],"tail":[[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j25-galleria-00.jsonl
- `path6-panel-galleria-01` run_live_script @d28269f OK: 2026-12-18 18:40:59 JST — rc=0 / {"side":1,"n":96,"params":[[0.15,0],[0.08,0],[0.065,0],[0.1,0]],"changed":[78,81,71],"delta":[[-0.0008876,-0.000559,-0.002277],[-0.0005583,-0.0009352,-0.0025478],[-0.0009316,-0.000381,-0.0019096]],"wins":[[43,50,49],[41,53,49],[43,44,44]],"losses":[[35,28,29],[40,28,32],[28,27,27]],"worst":[[31,31,26],[31,31,26],[67,26,26]],"peak":[[0.00896,0.00604,0.00572],[0.00896,0.00604,0.00572],[0.00459,0.00525,0.00572]]} / GPU unavailable RuntimeError free MiB 454 / {"cpu": 100000, "negative": [[0.997, 0.971, 1.0], [0.931, 0.998, 1.0], [1.0, 0.93, 1.0]], "all_negative": [0.97, 0.93, 0.93]} — 全文: results/jobs/galleria/path6-panel-galleria-01.txt
- `kai-astra-j24-galleria-00` run_live_script @d28269f OK: 2026-12-18 18:34:28 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.1408149,-0.098906,-0.200135],"mode":"breadth_442","half_changed":[10,10],"worst_tenth":[-0.063048,-0.0461005,-0.0500391],"panel":10,"side":1,"n":20,"params":[[0.065,0.8,242],[0.065,0.8,442]],"worst_index":[2,2,2],"changed":[20],"delta":[[-0.1408149,-0.098906,-0.200135]],"wins":[[20,20,20]],"losses":[[0,0,0]],"tail":[[-0.0463893,-0.0330257,-0.0285309]]} — 全文: results/jobs/galleria/kai-astra-j24-galleria-00.jsonl
- `kai-astra-j23-galleria-00` run_live_script @d28269f OK: 2026-12-18 18:20:47 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":[-0.0073892,-0.0088228,-0.0167569],"mode":"depth_442","half_changed":[2,7],"worst_tenth":[0.0042892,0.0063513,0.0109572],"panel":9,"side":1,"n":20,"params":[[0.065,0.8,242],[0.065,0.8,442]],"worst_index":[13,13,10],"changed":[9],"delta":[[-0.0033251,-0.0039703,-0.0075406]],"wins":[[5,6,7]],"losses":[[4,3,2]],"tail":[[0.0044159,0.0107319,0.0126899]]} — 全文: results/jobs/galleria/kai-astra-j23-galleria-00.jsonl
- `kai-astra-j22-galleria-00` run_live_script @d28269f OK: 2026-12-18 17:59:39 JST — rc=0 / {"replay_delta":[-0.038224,-0.0518428,-0.1202777],"replay_changed":true,"changed_mean":[-0.065692,-0.0551801,-0.1123377],"mode":"bulk_context","known_new_changed":[10,10],"worst_tenth":[-0.0067312,-0.0079813,0.0074274],"panel":8,"side":1,"n":20,"params":[[0.065,0.8,42],[0.065,0.8,242]],"worst_index":[9,9,9],"changed":[20],"delta":[[-0.065692,-0.0551801,-0.1123377]],"wins":[[20,19,19]],"losses":[[0,1,1]],"tail":[[-0.0009314,0.0034681,0.0220378]]} — 全文: results/jobs/galleria/kai-astra-j22-galleria-00.jsonl
- `kai-astra-j21-galleria-00` run_live_script @d28269f OK: 2026-12-18 17:52:59 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":null,"mode":"min_copies","panel":7,"side":1,"n":10,"params":[[0.065,0.8,42,0],[0.065,0.8,42,1]],"worst_index":[0,0,0],"changed":[0],"delta":[[0.0,0.0,0.0]],"wins":[[0,0,0]],"losses":[[0,0,0]],"tail":[[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j21-galleria-00.jsonl
- `kai-astra-j20-galleria-00` run_live_script @d28269f OK: 2026-12-18 17:01:59 JST — rc=0 / {"replay_delta":[0.0036317,0.0156195,0.0330191],"replay_changed":true,"changed_mean":[-0.0117227,-0.0196647,-0.0533131],"mode":"extra_context_phase","panel":6,"side":1,"n":10,"params":[[0.065,0.8,32],[0.065,0.8,42]],"worst_index":[8,8,2],"changed":[5],"delta":[[-0.0058613,-0.0098324,-0.0266565]],"wins":[[3,3,4]],"losses":[[2,2,1]],"tail":[[0.0122336,0.0064831,0.0054252]]} — 全文: results/jobs/galleria/kai-astra-j20-galleria-00.jsonl
- 詳細: hosts/galleria/status.json

<!-- live-hosts:end -->
