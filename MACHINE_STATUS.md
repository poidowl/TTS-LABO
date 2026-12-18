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

- できること（2026-12-18 16:35:56 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 92.64 GiB（apfs） / node v22.21.1

- `kai-astra-j19-m6-00` run_live_script @d28269f OK: 2026-12-18 16:24:14 JST — rc=0 / {"replay_delta":[-0.0027294,-0.0123523,-0.0063811],"replay_changed":true,"changed_mean":[-0.0071721,-0.0103383,-0.039447],"mode":"extra_context","panel":5,"side":0,"n":10,"params":[[0.065,0.8,32],[0.065,0.8,42]],"worst_index":[8,9,9],"changed":[8],"delta":[[-0.0057377,-0.0082706,-0.0315576]],"wins":[[5,6,6]],"losses":[[3,2,2]],"tail":[[0.0103935,0.0150087,0.0330915]]} — 全文: results/jobs/m6/kai-astra-j19-m6-00.jsonl
- `kai-astra-j18-m6-00` run_live_script @d28269f OK: 2026-12-18 16:14:34 JST — rc=0 / {"replay_delta":[0.0021291,0.00217,0.0543635],"replay_changed":true,"changed_mean":[0.0002063,0.0001666,0.0065538],"mode":"split_cv","panel":4,"side":0,"n":10,"params":[[0.065,0.8,32,0],[0.065,0.8,32,1]],"worst_index":[3,3,0],"changed":[10],"delta":[[0.0002063,0.0001666,0.0065538]],"wins":[[4,4,6]],"losses":[[6,6,4]],"tail":[[0.0067616,0.0101077,0.0610958]]} — 全文: results/jobs/m6/kai-astra-j18-m6-00.jsonl
- `kai-astra-j17-m6-00` run_live_script @d28269f OK: 2026-12-18 15:54:31 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":null,"mode":"skip_only","panel":3,"side":0,"n":10,"params":[[0.065,0.8,32,0],[0.065,0.8,32,4]],"worst_index":[0,0,0],"changed":[0],"delta":[[0.0,0.0,0.0]],"wins":[[0,0,0]],"losses":[[0,0,0]],"tail":[[0.0,0.0,0.0]]} — 全文: results/jobs/m6/kai-astra-j17-m6-00.jsonl
- `kai-astra-j16-m6-00` run_live_script @d28269f OK: 2026-12-18 15:26:09 JST — rc=0 / {"replay_delta":[0.0025783,0.0023906,0.000606],"replay_changed":true,"panel":2,"side":0,"n":10,"params":[[0.065,0.8,32,0],[0.065,0.8,32,4]],"worst_index":[0,0,7],"changed":[10],"delta":[[0.0011206,0.0008037,-0.0010881]],"wins":[[5,4,2]],"losses":[[5,6,8]],"tail":[[0.0063735,0.0054528,0.0027244]]} — 全文: results/jobs/m6/kai-astra-j16-m6-00.jsonl
- `kai-astra-j15-m6-00` run_live_script @d28269f OK: 2026-12-18 14:58:32 JST — rc=0 / {"panel":1,"side":0,"n":10,"params":[[0.065,0.8,0],[0.065,0.8,32]],"worst_index":[2,2,2],"changed":[10],"delta":[[-0.0856962,-0.0543679,-0.1398969]],"wins":[[10,10,9]],"losses":[[0,0,1]],"tail":[[-0.0233728,-0.0043795,0.0292074]]} — 全文: results/jobs/m6/kai-astra-j15-m6-00.jsonl
- `kai-astra-j14-m6-00` run_live_script @d28269f OK: 2026-12-18 14:50:29 JST — rc=0 / {"panel":0,"side":0,"n":10,"params":[[0.065,0.8,0],[0.065,0.8,32]],"changed":[10],"delta":[[-0.0840048,-0.0559186,-0.0658116]],"wins":[[9,9,9]],"losses":[[1,1,1]],"tail":[[0.032937,0.0429368,0.0200195]]} — 全文: results/jobs/m6/kai-astra-j14-m6-00.jsonl
- `kai-astra-j13-m6-00` run_live_script @d28269f OK: 2026-12-18 14:23:49 JST — rc=0 / {"panel":0,"side":0,"n":20,"params":[[0.065,0.32],[0.065,0.8]],"changed":[15],"delta":[[-0.0003112,0.0009077,-0.0001135]],"wins":[[9,8,6]],"losses":[[6,7,9]],"tail":[[0.0207126,0.0198216,0.0204917]]} — 全文: results/jobs/m6/kai-astra-j13-m6-00.jsonl
- `kai-astra-j12-m6-00` run_live_script @d28269f OK: 2026-12-18 14:19:26 JST — rc=0 / {"panel":0,"side":0,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","opening_only","opening_locked"],"regions":["whole","suffix"],"selected_before_join":[0,34,74],"changed":[9,10,9],"delta":[[-0.0138805,-0.0037228,-0.0098866,-0.0149317,-0.0046037,-0.0064011],[-0.1146661,-0.076087,-0.0832152,-0.0393209,-0.0154296,-0.0112303],[-0.0965883,-0.0700208,-0.0785668,0.0,0.0,0.0]],"wins":[[8,6,8,6,6,6],[9,10,10,8,8,10],[9,9,9,5,6,4]],"losses":[[1,3,1,3,3,3],[1,0,0,2,2,0],[0,0,0,4,3,5]],"tail":[[0.0066308,0.0111943,0.0367764,0.007783,0.0232652,0.0576879],[0.0057701,-0.0085998,-0.0205206,0.0067337,0.0201424,-0.0],[0.0,0.0,0.0,0.0,0.0,0.0]]} — 全文: results/jobs/m6/kai-astra-j12-m6-00.jsonl
- `kai-astra-j11-m6-00` run_live_script @d28269f OK: 2026-12-18 13:58:39 JST — rc=0 / {"panel":0,"side":0,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","opening_only"],"regions":["whole","suffix"],"selected_before_join":[0,43,98],"changed":[10,10],"delta":[[-0.0095422,-0.0056296,-0.0126724,-0.0177127,-0.0044492,-0.0150573],[-0.0969356,-0.0770145,-0.0709611,-0.029601,-0.0088475,-0.0135373]],"wins":[[4,6,7,3,4,6],[10,10,9,6,5,7]],"losses":[[6,4,3,7,6,4],[0,0,1,4,5,3]],"tail":[[0.0257835,0.0064181,0.0040078,0.033991,0.0131487,0.0097881],[-0.0043394,-0.0019693,0.0025856,0.023167,0.0276414,0.0330101]]} — 全文: results/jobs/m6/kai-astra-j11-m6-00.jsonl
- `kai-astra-j10-m6-00` run_live_script @d28269f OK: 2026-12-18 13:53:44 JST — rc=0 / {"panel":0,"side":0,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","shared_clause"],"selected_before_join":[0,31,161],"changed":[10,10],"delta":[[-0.0013289,-0.0001667,0.0021691],[-0.1905919,-0.1286846,-0.1374038]],"wins":[[6,5,3],[10,10,10]],"losses":[[4,5,7],[0,0,0]],"tail":[[0.0176437,0.0222119,0.0235488],[-0.1184927,-0.092673,-0.0748579]]} — 全文: results/jobs/m6/kai-astra-j10-m6-00.jsonl
- 詳細: hosts/m6/status.json

### GALLERIA（PC）（galleria）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-18 16:35:57 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 13.48 GiB（tmpfs） / node v22.21.1

- `kai-astra-j19-galleria-00` run_live_script @d28269f OK: 2026-12-18 16:23:09 JST — rc=0 / {"replay_delta":[-0.0027997,-0.0123778,-0.0060519],"replay_changed":true,"changed_mean":[-0.007214,-0.0103094,-0.0391871],"mode":"extra_context","panel":5,"side":1,"n":10,"params":[[0.065,0.8,32],[0.065,0.8,42]],"worst_index":[8,9,9],"changed":[8],"delta":[[-0.0057712,-0.0082475,-0.0313497]],"wins":[[5,6,6]],"losses":[[3,2,2]],"tail":[[0.0111166,0.015371,0.0330203]]} — 全文: results/jobs/galleria/kai-astra-j19-galleria-00.jsonl
- `kai-astra-j18-galleria-00` run_live_script @d28269f OK: 2026-12-18 16:13:42 JST — rc=0 / {"replay_delta":[0.0021514,0.0021879,0.0547476],"replay_changed":true,"changed_mean":[0.0001116,0.0001521,0.0066845],"mode":"split_cv","panel":4,"side":1,"n":10,"params":[[0.065,0.8,32,0],[0.065,0.8,32,1]],"worst_index":[3,3,0],"changed":[10],"delta":[[0.0001116,0.0001521,0.0066845]],"wins":[[4,4,6]],"losses":[[6,6,4]],"tail":[[0.0065875,0.0100403,0.0610353]]} — 全文: results/jobs/galleria/kai-astra-j18-galleria-00.jsonl
- `kai-astra-j17-galleria-00` run_live_script @d28269f OK: 2026-12-18 15:53:30 JST — rc=0 / {"replay_delta":[0.0,0.0,0.0],"replay_changed":false,"changed_mean":null,"mode":"skip_only","panel":3,"side":1,"n":10,"params":[[0.065,0.8,32,0],[0.065,0.8,32,4]],"worst_index":[0,0,0],"changed":[0],"delta":[[0.0,0.0,0.0]],"wins":[[0,0,0]],"losses":[[0,0,0]],"tail":[[0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j17-galleria-00.jsonl
- `kai-astra-j16-galleria-00` run_live_script @d28269f OK: 2026-12-18 15:25:13 JST — rc=0 / {"replay_delta":[0.0025349,0.0024031,0.0006264],"replay_changed":true,"panel":2,"side":1,"n":10,"params":[[0.065,0.8,32,0],[0.065,0.8,32,4]],"worst_index":[0,0,7],"changed":[10],"delta":[[0.0010852,0.0007895,-0.0011227]],"wins":[[5,4,2]],"losses":[[5,6,8]],"tail":[[0.0063521,0.0054579,0.0026744]]} — 全文: results/jobs/galleria/kai-astra-j16-galleria-00.jsonl
- `kai-astra-j15-galleria-00` run_live_script @d28269f OK: 2026-12-18 14:57:37 JST — rc=0 / {"panel":1,"side":1,"n":10,"params":[[0.065,0.8,0],[0.065,0.8,32]],"worst_index":[2,2,2],"changed":[10],"delta":[[-0.086746,-0.0553165,-0.1204733]],"wins":[[10,10,9]],"losses":[[0,0,1]],"tail":[[-0.0326224,-0.0045574,0.0211306]]} — 全文: results/jobs/galleria/kai-astra-j15-galleria-00.jsonl
- `kai-astra-j14-galleria-00` run_live_script @d28269f OK: 2026-12-18 14:49:38 JST — rc=0 / {"panel":0,"side":1,"n":10,"params":[[0.065,0.8,0],[0.065,0.8,32]],"changed":[10],"delta":[[-0.0847651,-0.0566713,-0.0660263]],"wins":[[9,9,10]],"losses":[[1,1,0]],"tail":[[0.0278967,0.0287818,-0.0045123]]} — 全文: results/jobs/galleria/kai-astra-j14-galleria-00.jsonl
- `kai-astra-j13-galleria-00` run_live_script @d28269f OK: 2026-12-18 14:23:17 JST — rc=0 / {"panel":0,"side":1,"n":20,"params":[[0.065,0.32],[0.065,0.8]],"changed":[15],"delta":[[-0.0008106,-0.0006458,-0.0005353]],"wins":[[6,6,8]],"losses":[[9,9,7]],"tail":[[0.0191016,0.0159179,0.0301376]]} — 全文: results/jobs/galleria/kai-astra-j13-galleria-00.jsonl
- `kai-astra-j12-galleria-00` run_live_script @d28269f OK: 2026-12-18 14:18:35 JST — rc=0 / {"panel":0,"side":1,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","opening_only","opening_locked"],"regions":["whole","suffix"],"selected_before_join":[0,33,75],"changed":[8,10,9],"delta":[[-0.0142292,-0.004747,-0.0095741,-0.0163361,-0.0059266,-0.0070435],[-0.1141526,-0.0753751,-0.0833279,-0.0416209,-0.0175355,-0.0150355],[-0.0949634,-0.0682288,-0.0758267,-0.0,0.0,-0.0]],"wins":[[7,5,7,8,6,7],[9,10,10,9,7,9],[9,9,9,5,3,6]],"losses":[[1,3,1,0,2,1],[1,0,0,1,3,1],[0,0,0,4,6,3]],"tail":[[0.0020969,0.0112818,0.0327489,0.0,0.0251527,0.0551196],[0.0008502,-0.0096664,-0.016053,0.0,0.0107986,0.0],[0.0,0.0,0.0,0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j12-galleria-00.jsonl
- `kai-astra-j11-galleria-00` run_live_script @d28269f OK: 2026-12-18 13:57:56 JST — rc=0 / {"panel":0,"side":1,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","opening_only"],"regions":["whole","suffix"],"selected_before_join":[0,42,99],"changed":[10,10],"delta":[[-0.0129484,-0.0069585,-0.0146408,-0.0204716,-0.0041558,-0.0139373],[-0.0977615,-0.076953,-0.0734901,-0.0281477,-0.0071198,-0.0114196]],"wins":[[5,6,6,3,3,6],[9,9,9,7,5,5]],"losses":[[5,4,4,7,7,4],[1,1,1,3,5,5]],"tail":[[0.02633,0.0059913,0.003965,0.0316064,0.014427,0.0104821],[0.0015392,0.0002894,0.020371,0.021515,0.0334834,0.0535183]]} — 全文: results/jobs/galleria/kai-astra-j11-galleria-00.jsonl
- `kai-astra-j10-galleria-00` run_live_script @d28269f OK: 2026-12-18 13:53:01 JST — rc=0 / {"panel":0,"side":1,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","shared_clause"],"selected_before_join":[0,30,164],"changed":[10,10],"delta":[[-0.0036423,-0.000545,-0.0014402],[-0.1924622,-0.1269939,-0.1374605]],"wins":[[5,4,4],[10,10,10]],"losses":[[5,6,6],[0,0,0]],"tail":[[0.0192139,0.0215183,0.0266851],[-0.1217796,-0.0830729,-0.0715684]]} — 全文: results/jobs/galleria/kai-astra-j10-galleria-00.jsonl
- 詳細: hosts/galleria/status.json

<!-- live-hosts:end -->
