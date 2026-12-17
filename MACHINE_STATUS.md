# MACHINE_STATUS（M1 の live-autodeploy が自動で書いています。手で編集しない）

- 更新: 2026-12-17 21:45:07 JST
- テストした LIVE の版: `02d1f689d0581578200b9f02dc42da21d31fc1ab` — Measure three AKINA timings on two machines including one shared sentence (2026-12-17 21:43:43 +0900)
- 結果: **promoted**
- 本番の版（current）: `02d1f68`　直前の安定版（previous）: `4e5d69e`
- 漫才への一言: ライブブランチの新版がテストを通って本番入りしたで
- 配信への接続（current の声が本当に鳴るか）: 同じブランチの ONAIR_HOOKUP.md を見る

## テスト（M1 実機、taskpolicy -b / nice 19、失敗時は1回だけ再実行）

### `concepts/live/test_live_loop.mjs` rc=0 (48.4s)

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

- `repo:nuku-m6-01` OK: host=m6: M1 が ssh で実行させる（結果は下の「他ホストの実行結果」と hosts/m6/status.json）
- `repo:nuku-galleria-01` OK: host=galleria: M1 が ssh で実行させる（結果は下の「他ホストの実行結果」と hosts/galleria/status.json）

使える action（LIVE に `concepts/live/machine_requests.json` をコミット。形式: `{"requests":[{"id":"r1","action":"pip_install","args":{"packages":["scipy"]}}]}`。任意コマンドは不可）:

- `npm_install`: そのコミットの package.json で npm ci/install（--ignore-scripts、リポジトリ内のみ）
- `pip_install`: ~/ttslabo_live_deploy/venv に許可リストのパッケージを入れる: huggingface_hub, librosa, numpy, praat-parselmouth, pyworld, scipy, soundfile
- `fetch_hf_dataset`: Hugging Face のデータセットのファイルを ~/ttslabo_live_deploy/data/ に取る（許可: Lami/Lux-Japanese-Speech-Corpus）
- `run_live_script`: concepts/live/ 直下の .mjs/.py を低優先度で実行し出力末尾を返す（引数は英数記号のみ、最長60分）
- `rerun`: 指定 sha（省略時は LIVE 先頭）をもう一度テスト→昇格する

## 直近の履歴

- 2026-12-17 21:45:07 JST `02d1f68` promoted 
- 2026-12-17 21:38:09 JST `4e5d69e` promoted 
- 2026-12-17 21:35:00 JST `370ae62` promoted 
- 2026-12-17 21:32:03 JST `f77fbcf` promoted 
- 2026-12-17 21:18:56 JST `c727332` promoted 
- 2026-12-17 21:16:00 JST `a58fed0` promoted 
- 2026-12-17 21:09:00 JST `733e1ef` promoted 
- 2026-12-17 21:03:34 JST `1e30f33` promoted 
- 2026-12-17 20:58:36 JST `5f3ad85` promoted 
- 2026-12-17 20:51:38 JST `6ffc18e` promoted 

詰まり（2 回続けてテスト失敗・許可外の依頼・取得できない依存・昇格失敗・見張り番自体のエラー）は GitHub の commit status `live-autodeploy` = failure になり、Grok Bot が拾います。

<!-- live-hosts:begin -->
## 他ホストの実行結果（M6 / GALLERIA）

LIVE の concepts/live/machine_requests.json で host に m6 か galleria を付けた依頼を、M1 が ssh で各機に実行させて、ここへ書く。書き方は同じブランチの MACHINE_REQUESTS.md。

### M6 Mac mini（m6）— 到達: OK / 停止スイッチ: OFF

- `nuku-m6-01` run_live_script @02d1f68 実行中: 2026-12-17 21:46:05 JST — 
- `test-m6-scipy` pip_install @4e5d69e OK: 2026-12-17 21:43:26 JST — Collecting scipy /   Downloading scipy-1.13.1-cp39-cp39-macosx_12_0_arm64.whl (30.3 MB) / Requirement already satisfied: numpy<2.3,>=1.22.4 in ./venv/lib/python3.9/site-packages (from scipy) (2.0.2) / Installing collected packages: scipy / Successfully installed scipy-1.13.1
- `test-m6-offswitch2` run_live_script @4e5d69e OK: 2026-12-17 21:41:02 JST — rc=0
- `test-m6-pip` pip_install @4e5d69e OK: 2026-12-17 21:38:02 JST — Collecting numpy /   Downloading numpy-2.0.2-cp39-cp39-macosx_14_0_arm64.whl (5.3 MB) / Installing collected packages: numpy / Successfully installed numpy-2.0.2
- `test-m6-hf` fetch_hf_dataset @4e5d69e OK: 2026-12-17 21:37:52 JST — saved under /Users/p/nukumi_live_runner/data/Lami__Lux-Japanese-Speech-Corpus: data/raw/ita_recitation/RECITATION324_205.wav (504044 bytes)
- `test-m6-npm` npm_install @4e5d69e OK: 2026-12-17 21:37:35 JST — up to date in 1s
- `test-m6-001` run_live_script @f77fbcf OK: 2026-12-17 21:36:48 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / }
- `lux205-m6-01` run_live_script @370ae62 OK: 2026-12-17 21:36:02 JST — rc=0 / {"version":"205a61e003e2c95dca9febbef96c3d39961bdf6d1031ffef0fa6c7e2f184c0b6","role":"M6","results":[{"id":"075","sha256":"72b8247925f1bae1e257bbb76cedc4735273c0217e52bdfc59c8b09449c1380f","rows":[{"name":"slots10","bytes":20504,"activeLayoutBytes":20504,"highFlux":0.134791,"lowFlux":0.083988,"nHigh":7,"nLow":9},{"name":"slots3","bytes":20504,"activeLayoutBytes":9472,"highFlux":0.310378,"lowFlux":0.307239,"nHigh":7,"nLow":9},{"name":"slots1","bytes":20504,"activeLayoutBytes":6320,"highFlux":0.350665,"lowFlux":0.556723,"nHigh":7,"nLow":9}]},{"id":"205","sha256":"9dd61b483619a12b766102d784fb0eff768ed8eba8d608ea6003ab860350e45c","rows":[{"name":"slots10","bytes":13692,"activeLayoutBytes":13692,"highFlux":0.155318,"lowFlux":0.151069,"nHigh":6,"nLow":9},{"name":"slots3","bytes":13692,"activeLayoutBytes":6328,"highFlux":0.168337,"lowFlux":0.231254,"nHigh":6,"nLow":9},{"name":"slots1","bytes":13692,"activeLayoutBytes":4224,"highFlux":0.71104,"lowFlux":0.379642,"nHigh":6,"nLow":9}]}]}
- 詳細: hosts/m6/status.json

### GALLERIA（PC）（galleria）— 到達: OK / 停止スイッチ: OFF

- `nuku-galleria-01` run_live_script @02d1f68 待ち:  — [ssh timeout 60s]
- `test-pc-scipy` pip_install @4e5d69e 実行中: 2026-12-17 21:44:38 JST — [ssh timeout 60s]
- `test-pc-py` run_live_script @4e5d69e NG: 2026-12-17 21:41:03 JST — rc=1 / Traceback (most recent call last): /   File "/home/p/nukumi_live_runner/releases/4e5d69e8234603a754ac9b7229bfaa7984422df9/concepts/live/lux_live.py", line 14, in <module> /     import scipy / ModuleNotFoundError: No module named 'scipy'
- `test-pc-pip2` pip_install @4e5d69e OK: 2026-12-17 21:40:41 JST — Collecting numpy /   Downloading numpy-2.5.5-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl.metadata (6.6 kB) / Downloading numpy-2.5.5-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl (15.7 MB) /    ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 15.7/15.7 MB 1.8 MB/s  0:00:08 / Installing collected packages: numpy / Successfully installed numpy-2.5.5
- `test-pc-hf` fetch_hf_dataset @4e5d69e OK: 2026-12-17 21:37:53 JST — saved under /home/p/nukumi_live_runner/data/Lami__Lux-Japanese-Speech-Corpus: data/raw/ita_recitation/RECITATION324_205.wav (504044 bytes)
- `test-pc-pip` pip_install @4e5d69e NG: 2026-12-17 21:37:51 JST — The virtual environment was not created successfully because ensurepip is not / available.  On Debian/Ubuntu systems, you need to install the python3-venv / package using the following command. /  /     apt install python3.12-venv /  / You may need to use sudo with that command.  After installing the python3-venv / package, recreate your virtual environment. /  / Failing command: /home/p/nukumi_live_runner/venv/bin/python3
- `test-pc-npm` npm_install @4e5d69e OK: 2026-12-17 21:37:49 JST — up to date in 318ms
- `test-pc-001` run_live_script @f77fbcf OK: 2026-12-17 21:36:27 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / }
- `lux205-galleria-01` run_live_script @370ae62 OK: 2026-12-17 21:36:03 JST — rc=0 / {"version":"205a61e003e2c95dca9febbef96c3d39961bdf6d1031ffef0fa6c7e2f184c0b6","role":"PC","results":[{"id":"225","sha256":"043a18316e9a93e32513807e2d8df7cbea8727b49a46dcd2638651da4092f324","rows":[{"name":"slots10","bytes":13692,"activeLayoutBytes":13692,"highFlux":0.048852,"lowFlux":0.044358,"nHigh":4,"nLow":5},{"name":"slots3","bytes":13692,"activeLayoutBytes":6328,"highFlux":0.080699,"lowFlux":0.16745,"nHigh":4,"nLow":5},{"name":"slots1","bytes":13692,"activeLayoutBytes":4224,"highFlux":0.33139,"lowFlux":0.492234,"nHigh":4,"nLow":5}]},{"id":"205","sha256":"9dd61b483619a12b766102d784fb0eff768ed8eba8d608ea6003ab860350e45c","rows":[{"name":"slots10","bytes":13692,"activeLayoutBytes":13692,"highFlux":0.155318,"lowFlux":0.151069,"nHigh":6,"nLow":9},{"name":"slots3","bytes":13692,"activeLayoutBytes":6328,"highFlux":0.168337,"lowFlux":0.231254,"nHigh":6,"nLow":9},{"name":"slots1","bytes":13692,"activeLayoutBytes":4224,"highFlux":0.71104,"lowFlux":0.379642,"nHigh":6,"nLow":9}]}]}
- 詳細: hosts/galleria/status.json

- `test-badhost-001`: rejected: host 'mars' not in ['m1', 'm6', 'galleria']
<!-- live-hosts:end -->
