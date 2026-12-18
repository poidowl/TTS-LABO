# MACHINE_STATUS（M1 の live-autodeploy が自動で書いています。手で編集しない）

- 更新: 2026-12-18 10:38:32 JST
- テストした LIVE の版: `928bfb27c3c3e78a0315d043234339298049c5c7` — Restore continuity 5 after 3 losses in 4 changed lines and isolate context cost at joins (2026-12-18 10:38:03 +0900)
- 結果: **promoted**（理由: request repo:path2-air-01 (run_live_script) failed）
- 本番の版（current）: `928bfb2`　直前の安定版（previous）: `08882c6`
- 漫才への一言: ライブブランチの新版がテストを通って本番入りしたで
- 配信への接続（current の声が本当に鳴るか）: 同じブランチの ONAIR_HOOKUP.md を見る

## テスト（M1 実機、taskpolicy -b / nice 19、失敗時は1回だけ再実行）

### `concepts/live/test_live_loop.mjs` rc=0 (64.3s)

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

- `repo:path2-air-01` NG: rc=1 / seconds 3.17 3.08 0 / seconds 2.82 2.38 0 / seconds 1.87 2.23 0 / Traceback (most recent call last): /   File "/Users/yy/ttslabo_live_deploy/releases/928bfb27c3c3e78a0315d043234339298049c5c7/concepts/live/install_path.py", line 45, in <module> /     b=probe(stage,line) /   File "/Users/yy/ttslabo_live_deploy/releases/928bfb27c3c3e78a0315d043234339298049c5c7/concepts/live/install_path.py", line 31, in probe /     r=subprocess.run([sys.executable,'-B',str(script)],input=line.encode(),capture_output=True, /   File "/usr/local/Python3.framework/Versions/3.9/lib/python3.9/subprocess.py", line 507, in run /     stdout, stderr = process.communicate(input, timeout=timeout) /   File "/usr/local/Python3.framework/Versions/3.9/lib/python3.9/subprocess.py", line 1134, in communicate /     stdout, stderr = self._communicate(input, endtime, timeout) /   File "/usr/local/Python3.framework/Versions/3.9/lib/python3.9/subprocess.py", line 1980, in _communicate /     self._check_timeout(endtime, orig_timeout, stdout, stderr) /   File "/usr/local/Python3.framework/Versions/3.9/lib/python3.9/subprocess.py", line 1178, in _check_timeout /     raise TimeoutExpired( / subprocess.TimeoutExpired: Command '['/Users/yy/ttslabo_live_deploy/venv/bin/python', '-B', '/Users/yy/.local/share/nukumi-genesis/current/station2_probe.py']' timed out after 5 seconds
- `repo:path2-panel-m6-01` OK: host=m6: M1 が ssh で実行させる（結果は下の「他ホストの実行結果」と hosts/m6/status.json）
- `repo:path2-panel-galleria-01` OK: host=galleria: M1 が ssh で実行させる（結果は下の「他ホストの実行結果」と hosts/galleria/status.json）

使える action（LIVE に `concepts/live/machine_requests.json` をコミット。形式: `{"requests":[{"id":"r1","action":"pip_install","args":{"packages":["scipy"]}}]}`。任意コマンドは不可）:

- `npm_install`: そのコミットの package.json で npm ci/install（--ignore-scripts、リポジトリ内のみ）
- `pip_install`: ~/ttslabo_live_deploy/venv に許可リストのパッケージを入れる: huggingface_hub, librosa, numpy, praat-parselmouth, pyworld, scipy, soundfile
- `fetch_hf_dataset`: Hugging Face のデータセットのファイルを ~/ttslabo_live_deploy/data/ に取る（許可: Lami/Lux-Japanese-Speech-Corpus）
- `run_live_script`: リポジトリ内の .mjs/.py を低優先度で実行し出力末尾を返す（script は concepts/live/ 直下の名前、または concepts/ 以下のパス。ref で AKINA など別ブランチの版を指定できる。最長180分）
- `rerun`: 指定 sha（省略時は LIVE 先頭）をもう一度テスト→昇格する
- `run_private_script`: M6 / GALLERIA の非公開パック（NUKUMI_PRIVATE_VOICE_DIR）の中の .py/.mjs/.cjs を、そのパックの場所で低優先度で実行する。args.stdout を付ければ標準出力を全部ファイルに保存し、M1 が LIVE_MACHINE の results/<stdout> に数値と試験 ID だけを載せる

## 直近の履歴

- 2026-12-18 10:38:32 JST `928bfb2` promoted request repo:path2-air-01 (run_live_script) failed
- 2026-12-18 10:35:10 JST `08882c6` promoted 
- 2026-12-18 10:31:36 JST `e5c510b` promoted request repo:path1-air-01 (run_live_script) failed
- 2026-12-18 09:24:43 JST `ceaeff4` promoted 
- 2026-12-18 07:45:14 JST `ffad588` promoted 
- 2026-12-18 07:26:12 JST `1590431` promoted 
- 2026-12-18 07:19:51 JST `173066b` promoted 
- 2026-12-18 07:05:29 JST `8e74183` promoted 
- 2026-12-18 07:02:22 JST `b34570f` promoted 
- 2026-12-18 06:59:21 JST `500f185` promoted 

詰まり（2 回続けてテスト失敗・許可外の依頼・取得できない依存・昇格失敗・見張り番自体のエラー）は GitHub の commit status `live-autodeploy` = failure になり、Grok Bot が拾います。

<!-- live-hosts:begin -->
## 他ホストの実行結果（M6 / GALLERIA）

LIVE の concepts/live/machine_requests.json で host に m6 か galleria を付けた依頼を、M1 が ssh で各機に実行させて、ここへ書く。書き方は同じブランチの MACHINE_REQUESTS.md。

### M6 Mac mini（m6）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-18 10:36:21 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE 08882c6, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 92.87 GiB（apfs） / node v22.21.1

- `path1-panel-m6-01` run_live_script @e5c510b OK: 2026-12-18 10:33:14 JST — rc=0 / {"side": 0, "n": 20, "params": [[5, 10], [1, 10], [0, 10], [2, 10]], "changed": [2, 20, 0], "delta": [[-0.000209, -7.6e-05, -0.002553], [0.001499, 0.002894, 0.007172], [0.0, 0.0, 0.0]], "wins": [[1, 1, 1], [8, 7, 10], [0, 0, 0]], "losses": [[1, 1, 1], [12, 13, 10], [0, 0, 0]]} — 全文: results/jobs/m6/path1-panel-m6-01.jsonl
- `kai-kai-relay-test-job-1015` run_live_script @ceaeff4 OK: 2026-12-18 10:17:24 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / } — 全文: results/jobs/m6/kai-kai-relay-test-job-1015.txt
- `mcp-e2e-m6-0852` run_live_script @ffad588 OK: 2026-12-18 08:57:27 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / } — 全文: results/jobs/m6/mcp-e2e-m6-0852.txt
- `test-fullout-m6-0838` run_live_script @ffad588 OK: 2026-12-18 08:38:57 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / } — 全文: results/jobs/m6/test-fullout-m6-0838.txt
- `voice-path-m6-02-11` run_live_script @ffad588 OK: 2026-12-18 08:02:16 JST — 5707,0.017605,0.037902],[0.032027,0.050093,0.058547],[0.027128,0.03787,0.058547],[0.029222,0.016335,0.010245],[0.053529,0.059963,0.070523],[0.0,0.00186,0.0]]} / {"side":0,"first":2,"through":4,"train":72,"hold":48,"params":[[5,10],[1,10],[5,28],[1,28],[10,6],[0,40]],"path":[0,1,1],"distinct":[13,27,29,9,48,8],"base":[0.100519,0.106882,0.082143],"delta":[[-0.0047012,-0.0051145,-0.0037369],[0.0049367,0.0076298,0.0084333],[-0.0007985,0.0002483,0.0015691],[-0.0004008,-0.0013328,-0.0022173],[0.014009,0.0202475,0.0256214],[-0.0033032,-0.003866,-0.0030889]],"wins":[[12,10,10],[5,4,6],[13,11,14],[6,6,5],[11,8,8],[8,7,7]],"losses":[[1,3,3],[22,23,21],[16,18,15],[3,3,4],[37,40,40],[0,1,1]],"worst":[[0.005707,0.017605,0.037902],[0.041649,0.050093,0.058547],[0.041649,0.03787,0.058547],[0.029222,0.016335,0.010245],[0.053529,0.072165,0.096647],[0.0,0.00186,0.004692]]} / {"side":0,"first":2,"through":5,"train":96,"hold":64,"params":[[5,10],[1,10],[5,28],[1,28],[10,6],[0,40]],"path":[0,1,1,1],"distinct":[15,36,37,12,64,10],"base":[0.098748,0.10508,0.080613],"delta":[[-0.0041022,-0.0040987,-0.0031658],[0.004351,0.0074397,0.0078673],[-0.0015618,-0.0002416,0.0008216],[-0.0003338,-0.001102,-0.0018991],[0.
- `voice-panel-m6-1-r1` run_live_script @1590431 OK: 2026-12-18 07:28:33 JST — rc=0 / {"epoch": 1, "side": 0, "search": 24, "hold": 16, "path": [[0.35, 0.5], [0.35, 0.5], [0.035, 0.0]], "distinct": [2, 0], "mean": [[0.094395, 0.09934, 0.080349], [0.094395, 0.09934, 0.080349]], "wins": [0, 0, 0], "losses": [0, 0, 0], "worst": [0.0, 0.0, 0.0]}
- `voice-panel-m6-0-r1` run_live_script @173066b OK: 2026-12-18 07:21:59 JST — rc=0 / {"epoch": 0, "side": 0, "search": 24, "hold": 16, "path": [[0.035, 0.0], [0.035, 0.0], [0.035, 0.0]], "mean": [[0.093677, 0.102474, 0.089925], [0.093677, 0.102474, 0.089925]], "wins": [0, 0, 0], "losses": [0, 0, 0], "worst": [0.0, 0.0, 0.0]}
- `maxi-m6-01` run_live_script @cec867a OK: 2026-12-18 06:30:04 JST — rc=0 / {"train": 500, "units": 11600, "types": 59, "tested": 20, "hits": 358, "moras": 358, "median_distance": 0.26613, "worst_id": 201}
- `nukumi-m6-0-500` run_private_script @dba0475 NG: 2026-12-18 06:08:21 JST — already running on this host: pilot/local.py (pid 51159); not started twice
- `nuku1000-m6-01` run_live_script @0b0e4ac NG: 2026-12-18 06:05:11 JST — rc=1 / external_run_detected
- 詳細: hosts/m6/status.json

### GALLERIA（PC）（galleria）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-18 10:36:23 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE 08882c6, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 13.48 GiB（tmpfs） / node v22.21.1

- `path1-panel-galleria-01` run_live_script @e5c510b OK: 2026-12-18 10:33:03 JST — rc=0 / {"side": 1, "n": 20, "params": [[5, 10], [1, 10], [0, 10], [2, 10]], "changed": [2, 20, 0], "delta": [[0.000659, 0.000642, 0.000491], [0.004673, 0.006894, 0.010905], [0.0, 0.0, 0.0]], "wins": [[0, 0, 0], [7, 7, 7], [0, 0, 0]], "losses": [[2, 2, 2], [13, 13, 13], [0, 0, 0]]} — 全文: results/jobs/galleria/path1-panel-galleria-01.jsonl
- `test-fullout-galleria-0838` run_live_script @ffad588 OK: 2026-12-18 08:38:41 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / } — 全文: results/jobs/galleria/test-fullout-galleria-0838.txt
- `voice-path-galleria-02-11` run_live_script @ffad588 OK: 2026-12-18 07:57:58 JST — ,1]],"worst":[[0.00763,0.006993,0.019714],[0.047007,0.058326,0.060764],[0.021525,0.020764,0.029374],[0.00938,0.003177,0.005643],[0.032377,0.04366,0.062482],[0.00763,0.006993,0.019714]]} / {"side":1,"first":2,"through":4,"train":72,"hold":48,"params":[[5,10],[1,10],[5,28],[1,28],[10,6],[0,40]],"path":[1,1,1],"distinct":[3,21,27,9,48,3],"base":[0.09482,0.103312,0.079733],"delta":[[-0.0001656,-0.0005061,-0.0002874],[0.0032829,0.004823,0.0047013],[0.0004502,0.0012356,0.0023502],[-0.0002885,-0.0013556,-0.0014819],[0.0163759,0.0201906,0.0285916],[-0.0001656,-0.0005061,-0.0002874]],"wins":[[2,2,2],[8,4,5],[15,9,10],[6,7,6],[5,3,6],[2,2,2]],"losses":[[1,1,1],[13,17,16],[12,18,17],[3,2,3],[43,45,42],[1,1,1]],"worst":[[0.00763,0.006993,0.019714],[0.047007,0.058326,0.060764],[0.021525,0.024253,0.029374],[0.010964,0.011472,0.008835],[0.039536,0.052443,0.070379],[0.00763,0.006993,0.019714]]} / {"side":1,"first":2,"through":5,"train":96,"hold":64,"params":[[5,10],[1,10],[5,28],[1,28],[10,6],[0,40]],"path":[1,1,1,1],"distinct":[4,31,35,15,64,4],"base":[0.093822,0.101764,0.078608],"delta":[[-0.0004803,-0.000426,-0.000101],[0.0032879,0.0054192,0.0053616],[0.0002254,0.0016487,0.0027772],[-0.0006611,-0.0
- `voice-panel-galleria-1-r1` run_live_script @1590431 OK: 2026-12-18 07:28:23 JST — rc=0 / {"epoch": 1, "side": 1, "search": 24, "hold": 16, "path": [[0.035, 0.0], [0.035, 0.0], [0.035, 0.0]], "distinct": [0, 0], "mean": [[0.098388, 0.101727, 0.081603], [0.098388, 0.101727, 0.081603]], "wins": [0, 0, 0], "losses": [0, 0, 0], "worst": [0.0, 0.0, 0.0]}
- `voice-panel-galleria-0-r1` run_live_script @173066b OK: 2026-12-18 07:21:52 JST — rc=0 / {"epoch": 0, "side": 1, "search": 24, "hold": 16, "path": [[0.035, 0.0], [0.035, 0.0], [0.035, 0.0]], "mean": [[0.098207, 0.103984, 0.081697], [0.098207, 0.103984, 0.081697]], "wins": [0, 0, 0], "losses": [0, 0, 0], "worst": [0.0, 0.0, 0.0]}
- `maxi-galleria-01` run_live_script @cec867a OK: 2026-12-18 06:30:37 JST — rc=0 / {"train": 500, "units": 11600, "types": 59, "tested": 20, "hits": 358, "moras": 358, "median_distance": 0.29224, "worst_id": 200}
- `nukumi-pc-500-1000` run_private_script @dba0475 NG: 2026-12-18 06:08:22 JST — already running on this host: pilot/local.py (pid 538146); not started twice
- `nuku1000-galleria-01` run_live_script @0b0e4ac NG: 2026-12-18 06:05:14 JST — rc=1 / external_run_detected
- `prep-pair-galleria-01` run_live_script @dc74492 OK: 2026-12-18 03:38:09 JST — rc=0 / {"pin":"e9690fb9e2c75db8ee3269b3e65316976d31d16b","role":"PC","rows":[["205",[19,1.8619,450,2.1738,-0.5671,-0.3351],[21,1.6602,950,2.3683,0.1745,0.5032]],["011",[15,1.6979,1950,2.1056,0.0457,0.1588],[20,1.3833,1950,2.4436,0.2912,0.6775]],["026",[22,1.455,2650,4.0308,-0.5994,-0.1257],[29,1.503,1050,4.1595,-1.5215,-0.6812]],["035",[23,1.719,3050,2.7786,0.2924,0.8839],[29,1.5178,3050,4.6085,-1.0605,-0.2602]],["225",[14,1.6939,1350,1.6226,0.0886,0.1609],[20,1.3998,1150,1.4013,0.1935,0.3267]]]}
- `test-galleria-tmpfs-1` run_live_script @07798c7 OK: 2026-12-17 22:06:35 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / }
- 詳細: hosts/galleria/status.json

- `test-badhost-001`: rejected: host 'mars' not in ['m1', 'm6', 'galleria']
<!-- live-hosts:end -->
