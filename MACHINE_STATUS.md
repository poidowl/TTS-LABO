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

- できること（2026-12-18 12:47:38 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 92.73 GiB（apfs） / node v22.21.1

- `kai-astra-long7-m6-01` run_live_script @d28269f 実行中: 2026-12-18 12:45:22 JST — 
- `path6-panel-m6-01` run_live_script @d28269f OK: 2026-12-18 12:04:10 JST — rc=0 / {"side":0,"n":96,"params":[[0.15,0],[0.08,0],[0.065,0],[0.1,0]],"changed":[84,88,78],"delta":[[-0.0015148,-0.0009689,-6.19e-05],[-0.0019179,-0.0011978,-0.0007949],[-0.0004469,-0.0004711,-8.35e-05]],"wins":[[52,52,48],[54,57,56],[46,49,42]],"losses":[[32,32,36],[34,31,32],[32,29,36]],"worst":[[57,77,78],[77,73,78],[19,57,21]],"peak":[[0.00355,0.00395,0.01222],[0.00319,0.00632,0.01222],[0.00356,0.00371,0.01186]]} / {"metal": 100000, "negative": [[1.0, 1.0, 0.564], [1.0, 1.0, 0.964], [0.997, 0.996, 0.617]], "all_negative": [0.564, 0.964, 0.616]} — 全文: results/jobs/m6/path6-panel-m6-01.jsonl
- `path5-panel-m6-01` run_live_script @fe844b3 OK: 2026-12-18 11:09:05 JST — rc=0 / {"side":0,"n":48,"params":[[0.15,0],[0.035,0],[0.08,0],[0.15,0.25]],"changed":[48,36,15],"delta":[[-0.0023154,-0.0018865,-0.0044308],[-0.0006856,-0.0009249,-0.0022988],[-0.0001222,0.0001106,-0.0002821]],"wins":[[40,33,36],[23,26,27],[5,7,6]],"losses":[[8,15,12],[13,10,9],[10,8,9]],"worst":[[11,41,13],[10,42,42],[0,44,44]],"peak":[[0.00496,0.00287,0.00382],[0.00263,0.00247,0.0034],[0.00181,0.01045,0.0077]]} / {"metal": 100000, "negative": [[1.0, 1.0, 1.0], [0.998, 1.0, 1.0], [0.779, 0.364, 0.586]], "all_negative": [1.0, 0.998, 0.304]} — 全文: results/jobs/m6/path5-panel-m6-01.jsonl
- `path4-panel-m6-01` run_live_script @99acedd OK: 2026-12-18 10:57:50 JST — rc=0 / {"side":0,"n":48,"params":[[0.15,0],[0.035,0],[0.08,0],[0.15,0.25]],"changed":[48,36,15],"delta":[[-0.0023154,-0.0018865,-0.0044308],[-0.0006856,-0.0009249,-0.0022988],[-0.0001222,0.0001106,-0.0002821]],"wins":[[40,33,36],[23,26,27],[5,7,6]],"losses":[[8,15,12],[13,10,9],[10,8,9]],"worst":[[11,41,13],[10,42,42],[0,44,44]],"peak":[[0.00496,0.00287,0.00382],[0.00263,0.00247,0.0034],[0.00181,0.01045,0.0077]]} — 全文: results/jobs/m6/path4-panel-m6-01.jsonl
- `path2-panel-m6-01` run_live_script @928bfb2 OK: 2026-12-18 10:41:04 JST — rc=0 / {"side": 0, "n": 20, "params": [[0.035, 0], [0.035, 0.25], [0.035, 1], [0.15, 0], [0, 0]], "changed": [14, 16, 17, 15], "delta": [[-3.4e-05, -0.000464, -0.000889], [-0.000305, -0.00072, -0.002416], [-4.4e-05, -0.000515, -0.001543], [-0.000205, 1.2e-05, 0.000443]], "wins": [[8, 8, 8], [8, 9, 9], [7, 8, 9], [12, 9, 6]], "losses": [[6, 6, 6], [8, 7, 7], [10, 9, 8], [3, 6, 9]]} — 全文: results/jobs/m6/path2-panel-m6-01.jsonl
- `path1-panel-m6-01` run_live_script @e5c510b OK: 2026-12-18 10:33:14 JST — rc=0 / {"side": 0, "n": 20, "params": [[5, 10], [1, 10], [0, 10], [2, 10]], "changed": [2, 20, 0], "delta": [[-0.000209, -7.6e-05, -0.002553], [0.001499, 0.002894, 0.007172], [0.0, 0.0, 0.0]], "wins": [[1, 1, 1], [8, 7, 10], [0, 0, 0]], "losses": [[1, 1, 1], [12, 13, 10], [0, 0, 0]]} — 全文: results/jobs/m6/path1-panel-m6-01.jsonl
- `kai-kai-relay-test-job-1015` run_live_script @ceaeff4 OK: 2026-12-18 10:17:24 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / } — 全文: results/jobs/m6/kai-kai-relay-test-job-1015.txt
- `mcp-e2e-m6-0852` run_live_script @ffad588 OK: 2026-12-18 08:57:27 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / } — 全文: results/jobs/m6/mcp-e2e-m6-0852.txt
- `test-fullout-m6-0838` run_live_script @ffad588 OK: 2026-12-18 08:38:57 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / } — 全文: results/jobs/m6/test-fullout-m6-0838.txt
- `voice-path-m6-02-11` run_live_script @ffad588 OK: 2026-12-18 08:02:16 JST — 5707,0.017605,0.037902],[0.032027,0.050093,0.058547],[0.027128,0.03787,0.058547],[0.029222,0.016335,0.010245],[0.053529,0.059963,0.070523],[0.0,0.00186,0.0]]} / {"side":0,"first":2,"through":4,"train":72,"hold":48,"params":[[5,10],[1,10],[5,28],[1,28],[10,6],[0,40]],"path":[0,1,1],"distinct":[13,27,29,9,48,8],"base":[0.100519,0.106882,0.082143],"delta":[[-0.0047012,-0.0051145,-0.0037369],[0.0049367,0.0076298,0.0084333],[-0.0007985,0.0002483,0.0015691],[-0.0004008,-0.0013328,-0.0022173],[0.014009,0.0202475,0.0256214],[-0.0033032,-0.003866,-0.0030889]],"wins":[[12,10,10],[5,4,6],[13,11,14],[6,6,5],[11,8,8],[8,7,7]],"losses":[[1,3,3],[22,23,21],[16,18,15],[3,3,4],[37,40,40],[0,1,1]],"worst":[[0.005707,0.017605,0.037902],[0.041649,0.050093,0.058547],[0.041649,0.03787,0.058547],[0.029222,0.016335,0.010245],[0.053529,0.072165,0.096647],[0.0,0.00186,0.004692]]} / {"side":0,"first":2,"through":5,"train":96,"hold":64,"params":[[5,10],[1,10],[5,28],[1,28],[10,6],[0,40]],"path":[0,1,1,1],"distinct":[15,36,37,12,64,10],"base":[0.098748,0.10508,0.080613],"delta":[[-0.0041022,-0.0040987,-0.0031658],[0.004351,0.0074397,0.0078673],[-0.0015618,-0.0002416,0.0008216],[-0.0003338,-0.001102,-0.0018991],[0.
- 詳細: hosts/m6/status.json

### GALLERIA（PC）（galleria）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-18 12:47:39 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 13.48 GiB（tmpfs） / node v22.21.1

- `kai-astra-long7-galleria-01` run_live_script @d28269f OK: 2026-12-18 12:46:26 JST — rc=0 / {"side":1,"n":36,"params":[[0.15,0],[0.08,0],[0.065,0],[0.1,0]],"changed":[33,35,30],"delta":[[0.0001527,-0.0005729,-0.0012713],[0.0001714,-0.0009428,-0.0013029],[0.0001676,-0.0002072,-0.0003503]],"wins":[[17,21,25],[19,27,26],[17,21,20]],"losses":[[16,12,8],[16,8,9],[13,9,10]],"tail":[[0.002702,0.000885,0.00117],[0.003961,0.000894,0.001166],[0.002588,0.000943,0.00099]],"worst":[[19,19,19],[19,19,19],[19,19,7]],"peak":[[0.00376,0.00145,0.00197],[0.00518,0.00181,0.00189],[0.00336,0.00128,0.00167]]} / GPU unavailable RuntimeError free MiB 454 / {"cpu": 100000, "negative": [[0.231, 1.0, 1.0], [0.287, 1.0, 1.0], [0.185, 0.978, 0.993]], "all_negative": [0.23, 0.287, 0.183]} — 全文: results/jobs/galleria/kai-astra-long7-galleria-01.txt
- `path6-panel-galleria-01` run_live_script @d28269f OK: 2026-12-18 12:03:07 JST — rc=0 / {"side":1,"n":96,"params":[[0.15,0],[0.08,0],[0.065,0],[0.1,0]],"changed":[78,81,71],"delta":[[-0.0008876,-0.000559,-0.002277],[-0.0005583,-0.0009352,-0.0025478],[-0.0009316,-0.000381,-0.0019096]],"wins":[[43,50,49],[41,53,49],[43,44,44]],"losses":[[35,28,29],[40,28,32],[28,27,27]],"worst":[[31,31,26],[31,31,26],[67,26,26]],"peak":[[0.00896,0.00604,0.00572],[0.00896,0.00604,0.00572],[0.00459,0.00525,0.00572]]} / GPU unavailable RuntimeError free MiB 454 / {"cpu": 100000, "negative": [[0.997, 0.971, 1.0], [0.931, 0.998, 1.0], [1.0, 0.93, 1.0]], "all_negative": [0.97, 0.93, 0.93]} — 全文: results/jobs/galleria/path6-panel-galleria-01.txt
- `path5-panel-galleria-01` run_live_script @fe844b3 OK: 2026-12-18 11:07:18 JST — rc=0 / {"side":1,"n":48,"params":[[0.15,0],[0.035,0],[0.08,0],[0.15,0.25]],"changed":[42,26,21],"delta":[[-0.0004522,0.0007365,0.0005315],[3.78e-05,-0.0002866,-0.0006109],[8.06e-05,-0.0002991,-0.0006531]],"wins":[[26,19,17],[11,15,14],[8,12,9]],"losses":[[16,23,25],[15,11,12],[13,9,12]],"worst":[[46,46,11],[17,2,26],[27,24,24]],"peak":[[0.00666,0.01132,0.00935],[0.00461,0.00143,0.00483],[0.00273,0.00199,0.00713]]} / GPU unavailable RuntimeError free MiB 454 / {"cpu": 100000, "negative": [[0.832, 0.026, 0.239], [0.423, 0.988, 0.848], [0.295, 0.946, 0.9]], "all_negative": [0.017, 0.403, 0.272]} — 全文: results/jobs/galleria/path5-panel-galleria-01.txt
- `path4-panel-galleria-01` run_live_script @99acedd OK: 2026-12-18 10:57:19 JST — rc=0 / {"side":1,"n":48,"params":[[0.15,0],[0.035,0],[0.08,0],[0.15,0.25]],"changed":[42,26,21],"delta":[[-0.0004522,0.0007365,0.0005315],[3.78e-05,-0.0002866,-0.0006109],[8.06e-05,-0.0002991,-0.0006531]],"wins":[[26,19,17],[11,15,14],[8,12,9]],"losses":[[16,23,25],[15,11,12],[13,9,12]],"worst":[[46,46,11],[17,2,26],[27,24,24]],"peak":[[0.00666,0.01132,0.00935],[0.00461,0.00143,0.00483],[0.00273,0.00199,0.00713]]} / GPU unavailable RuntimeError insufficient free VRAM — 全文: results/jobs/galleria/path4-panel-galleria-01.txt
- `path2-panel-galleria-01` run_live_script @928bfb2 OK: 2026-12-18 10:40:46 JST — rc=0 / {"side": 1, "n": 20, "params": [[0.035, 0], [0.035, 0.25], [0.035, 1], [0.15, 0], [0, 0]], "changed": [12, 17, 16, 14], "delta": [[-0.000716, 1.8e-05, 0.000287], [-0.001095, -6.9e-05, 3.3e-05], [-0.001564, -0.000706, -0.002369], [0.001117, -0.000439, 0.000478]], "wins": [[9, 8, 8], [11, 7, 7], [9, 6, 10], [3, 8, 6]], "losses": [[3, 4, 4], [6, 10, 10], [7, 10, 6], [11, 6, 8]]} — 全文: results/jobs/galleria/path2-panel-galleria-01.jsonl
- `path1-panel-galleria-01` run_live_script @e5c510b OK: 2026-12-18 10:33:03 JST — rc=0 / {"side": 1, "n": 20, "params": [[5, 10], [1, 10], [0, 10], [2, 10]], "changed": [2, 20, 0], "delta": [[0.000659, 0.000642, 0.000491], [0.004673, 0.006894, 0.010905], [0.0, 0.0, 0.0]], "wins": [[0, 0, 0], [7, 7, 7], [0, 0, 0]], "losses": [[2, 2, 2], [13, 13, 13], [0, 0, 0]]} — 全文: results/jobs/galleria/path1-panel-galleria-01.jsonl
- `test-fullout-galleria-0838` run_live_script @ffad588 OK: 2026-12-18 08:38:41 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / } — 全文: results/jobs/galleria/test-fullout-galleria-0838.txt
- `voice-path-galleria-02-11` run_live_script @ffad588 OK: 2026-12-18 07:57:58 JST — ,1]],"worst":[[0.00763,0.006993,0.019714],[0.047007,0.058326,0.060764],[0.021525,0.020764,0.029374],[0.00938,0.003177,0.005643],[0.032377,0.04366,0.062482],[0.00763,0.006993,0.019714]]} / {"side":1,"first":2,"through":4,"train":72,"hold":48,"params":[[5,10],[1,10],[5,28],[1,28],[10,6],[0,40]],"path":[1,1,1],"distinct":[3,21,27,9,48,3],"base":[0.09482,0.103312,0.079733],"delta":[[-0.0001656,-0.0005061,-0.0002874],[0.0032829,0.004823,0.0047013],[0.0004502,0.0012356,0.0023502],[-0.0002885,-0.0013556,-0.0014819],[0.0163759,0.0201906,0.0285916],[-0.0001656,-0.0005061,-0.0002874]],"wins":[[2,2,2],[8,4,5],[15,9,10],[6,7,6],[5,3,6],[2,2,2]],"losses":[[1,1,1],[13,17,16],[12,18,17],[3,2,3],[43,45,42],[1,1,1]],"worst":[[0.00763,0.006993,0.019714],[0.047007,0.058326,0.060764],[0.021525,0.024253,0.029374],[0.010964,0.011472,0.008835],[0.039536,0.052443,0.070379],[0.00763,0.006993,0.019714]]} / {"side":1,"first":2,"through":5,"train":96,"hold":64,"params":[[5,10],[1,10],[5,28],[1,28],[10,6],[0,40]],"path":[1,1,1,1],"distinct":[4,31,35,15,64,4],"base":[0.093822,0.101764,0.078608],"delta":[[-0.0004803,-0.000426,-0.000101],[0.0032879,0.0054192,0.0053616],[0.0002254,0.0016487,0.0027772],[-0.0006611,-0.0
- `voice-panel-galleria-1-r1` run_live_script @1590431 OK: 2026-12-18 07:28:23 JST — rc=0 / {"epoch": 1, "side": 1, "search": 24, "hold": 16, "path": [[0.035, 0.0], [0.035, 0.0], [0.035, 0.0]], "distinct": [0, 0], "mean": [[0.098388, 0.101727, 0.081603], [0.098388, 0.101727, 0.081603]], "wins": [0, 0, 0], "losses": [0, 0, 0], "worst": [0.0, 0.0, 0.0]}
- `voice-panel-galleria-0-r1` run_live_script @173066b OK: 2026-12-18 07:21:52 JST — rc=0 / {"epoch": 0, "side": 1, "search": 24, "hold": 16, "path": [[0.035, 0.0], [0.035, 0.0], [0.035, 0.0]], "mean": [[0.098207, 0.103984, 0.081697], [0.098207, 0.103984, 0.081697]], "wins": [0, 0, 0], "losses": [0, 0, 0], "worst": [0.0, 0.0, 0.0]}
- 詳細: hosts/galleria/status.json

- `test-badhost-001`: rejected: host 'mars' not in ['m1', 'm6', 'galleria']
<!-- live-hosts:end -->
