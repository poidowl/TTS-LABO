# MACHINE_STATUS（M1 の live-autodeploy が自動で書いています。手で編集しない）

- 更新: 2026-12-18 06:04:13 JST
- テストした LIVE の版: `0b0e4ac8e3d177f439eb2cc66b7f608fb5442b49` — Dispatch two local 500-line evaluation shards and report numeric outliers only (2026-12-18 06:03:48 +0900)
- 結果: **promoted**
- 本番の版（current）: `0b0e4ac`　直前の安定版（previous）: `dc74492`
- 漫才への一言: ライブブランチの新版がテストを通って本番入りしたで
- 配信への接続（current の声が本当に鳴るか）: 同じブランチの ONAIR_HOOKUP.md を見る

## テスト（M1 実機、taskpolicy -b / nice 19、失敗時は1回だけ再実行）

### `concepts/live/test_live_loop.mjs` rc=0 (48.0s)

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

- `repo:nuku1000-m6-01` OK: host=m6: M1 が ssh で実行させる（結果は下の「他ホストの実行結果」と hosts/m6/status.json）
- `repo:nuku1000-galleria-01` OK: host=galleria: M1 が ssh で実行させる（結果は下の「他ホストの実行結果」と hosts/galleria/status.json）

使える action（LIVE に `concepts/live/machine_requests.json` をコミット。形式: `{"requests":[{"id":"r1","action":"pip_install","args":{"packages":["scipy"]}}]}`。任意コマンドは不可）:

- `npm_install`: そのコミットの package.json で npm ci/install（--ignore-scripts、リポジトリ内のみ）
- `pip_install`: ~/ttslabo_live_deploy/venv に許可リストのパッケージを入れる: huggingface_hub, librosa, numpy, praat-parselmouth, pyworld, scipy, soundfile
- `fetch_hf_dataset`: Hugging Face のデータセットのファイルを ~/ttslabo_live_deploy/data/ に取る（許可: Lami/Lux-Japanese-Speech-Corpus）
- `run_live_script`: リポジトリ内の .mjs/.py を低優先度で実行し出力末尾を返す（script は concepts/live/ 直下の名前、または concepts/ 以下のパス。ref で AKINA など別ブランチの版を指定できる。最長180分）
- `rerun`: 指定 sha（省略時は LIVE 先頭）をもう一度テスト→昇格する
- `run_private_script`: M6 / GALLERIA の非公開パック（NUKUMI_PRIVATE_VOICE_DIR）の中の .py/.mjs/.cjs を、そのパックの場所で低優先度で実行する。args.stdout を付ければ標準出力を全部ファイルに保存し、M1 が LIVE_MACHINE の results/<stdout> に数値と試験 ID だけを載せる

## 直近の履歴

- 2026-12-18 06:04:13 JST `0b0e4ac` promoted 
- 2026-12-18 03:37:07 JST `dc74492` promoted 
- 2026-12-17 21:57:05 JST `07798c7` promoted 
- 2026-12-17 21:51:46 JST `1d39367` promoted 
- 2026-12-17 21:45:07 JST `02d1f68` promoted 
- 2026-12-17 21:38:09 JST `4e5d69e` promoted 
- 2026-12-17 21:35:00 JST `370ae62` promoted 
- 2026-12-17 21:32:03 JST `f77fbcf` promoted 
- 2026-12-17 21:18:56 JST `c727332` promoted 
- 2026-12-17 21:16:00 JST `a58fed0` promoted 

詰まり（2 回続けてテスト失敗・許可外の依頼・取得できない依存・昇格失敗・見張り番自体のエラー）は GitHub の commit status `live-autodeploy` = failure になり、Grok Bot が拾います。

<!-- live-hosts:begin -->
## 他ホストの実行結果（M6 / GALLERIA）

LIVE の concepts/live/machine_requests.json で host に m6 か galleria を付けた依頼を、M1 が ssh で各機に実行させて、ここへ書く。書き方は同じブランチの MACHINE_REQUESTS.md。

### M6 Mac mini（m6）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-18 06:03:24 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE dc74492, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 94.26 GiB（apfs） / node v22.21.1

- `prep-pair-m6-01` run_live_script @dc74492 待ち: 2026-12-18 03:37:55 JST — job died without result (retry 1): ib/python3.9/subprocess.py", line 951, in __init__ /     self._execute_child(args, executable, preexec_fn, close_fds, /   File "/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework/Versions/3.9/lib/python3.9/subprocess.py", line 1821, in _execute_child /     raise child_exception_type(errno_num, err_msg, err_filename) / FileNotFoundError: [Errno 2] No such file or directory: 'findmnt'
- `nuku-m6-20-5` run_live_script @1d39367 OK: 2026-12-17 21:53:01 JST — rc=0 / {"part":"A","pin":"e30e5d73756c10029b0cc248a7565d34ffd3a90b","times":[20,15,25],"result":[[[0.12414,0.22669,3.06594,1.0532],[0.12413,0.22389,3.10571,1.0528],[0.12416,0.22885,3.03066,1.05254]],[[0.08762,0.18481,2.65626,0.89173],[0.08763,0.18399,2.676,0.89337],[0.08797,0.18527,2.63475,0.88907]],[[0.07894,0.17348,2.79231,0.87578],[0.08253,0.17404,2.81925,0.87778],[0.07706,0.1734,2.76516,0.87408]],[[0.18629,0.16924,2.74303,0.77972],[0.18911,0.17047,2.77092,0.78221],[0.18148,0.17041,2.70881,0.77719]],[[0.16747,0.25012,2.9811,1.06752],[0.16747,0.24776,3.01473,1.07089],[0.16746,0.25204,2.94484,1.06431]]]}
- `test-m6-luxhelp` run_live_script @02d1f68 NG: 2026-12-17 21:48:53 JST — rc=1 / Traceback (most recent call last): /   File "/Users/p/nukumi_live_runner/releases/02d1f689d0581578200b9f02dc42da21d31fc1ab/concepts/live/lux_live.py", line 16, in <module> /     from fetch import fetch, rows, src / ModuleNotFoundError: No module named 'fetch'
- `nuku-m6-01` run_live_script @02d1f68 OK: 2026-12-17 21:46:21 JST — rc=0 / {"part":"A","pin":"e30e5d73756c10029b0cc248a7565d34ffd3a90b","times":[30,20,40],"result":[[[0.12558,0.22861,2.99631,1.0519],[0.12414,0.22669,3.06594,1.05333],[0.13637,0.22752,2.92278,1.04905]],[[0.08834,0.1852,2.61917,0.89618],[0.08762,0.18481,2.65626,0.90092],[0.08814,0.1862,2.5856,0.89315]],[[0.07528,0.17428,2.73909,0.88292],[0.07894,0.17348,2.79231,0.88605],[0.06355,0.1738,2.68709,0.87899]],[[0.17334,0.17154,2.68011,0.77982],[0.18629,0.16924,2.74303,0.7852],[0.12921,0.16924,2.62133,0.77525]],[[0.16672,0.25242,2.91469,1.06055],[0.16747,0.25012,2.9811,1.06807],[0.15487,0.25097,2.85833,1.05196]]]}
- `test-m6-scipy` pip_install @4e5d69e OK: 2026-12-17 21:43:26 JST — Collecting scipy /   Downloading scipy-1.13.1-cp39-cp39-macosx_12_0_arm64.whl (30.3 MB) / Requirement already satisfied: numpy<2.3,>=1.22.4 in ./venv/lib/python3.9/site-packages (from scipy) (2.0.2) / Installing collected packages: scipy / Successfully installed scipy-1.13.1
- `test-m6-offswitch2` run_live_script @4e5d69e OK: 2026-12-17 21:41:02 JST — rc=0
- `test-m6-pip` pip_install @4e5d69e OK: 2026-12-17 21:38:02 JST — Collecting numpy /   Downloading numpy-2.0.2-cp39-cp39-macosx_14_0_arm64.whl (5.3 MB) / Installing collected packages: numpy / Successfully installed numpy-2.0.2
- `test-m6-hf` fetch_hf_dataset @4e5d69e OK: 2026-12-17 21:37:52 JST — saved under /Users/p/nukumi_live_runner/data/Lami__Lux-Japanese-Speech-Corpus: data/raw/ita_recitation/RECITATION324_205.wav (504044 bytes)
- `test-m6-npm` npm_install @4e5d69e OK: 2026-12-17 21:37:35 JST — up to date in 1s
- `test-m6-001` run_live_script @f77fbcf OK: 2026-12-17 21:36:48 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / }
- 詳細: hosts/m6/status.json

### GALLERIA（PC）（galleria）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-18 06:03:26 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE dc74492, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 13.52 GiB（tmpfs） / node v22.21.1

- `prep-pair-galleria-01` run_live_script @dc74492 OK: 2026-12-18 03:38:09 JST — rc=0 / {"pin":"e9690fb9e2c75db8ee3269b3e65316976d31d16b","role":"PC","rows":[["205",[19,1.8619,450,2.1738,-0.5671,-0.3351],[21,1.6602,950,2.3683,0.1745,0.5032]],["011",[15,1.6979,1950,2.1056,0.0457,0.1588],[20,1.3833,1950,2.4436,0.2912,0.6775]],["026",[22,1.455,2650,4.0308,-0.5994,-0.1257],[29,1.503,1050,4.1595,-1.5215,-0.6812]],["035",[23,1.719,3050,2.7786,0.2924,0.8839],[29,1.5178,3050,4.6085,-1.0605,-0.2602]],["225",[14,1.6939,1350,1.6226,0.0886,0.1609],[20,1.3998,1150,1.4013,0.1935,0.3267]]]}
- `test-galleria-tmpfs-1` run_live_script @07798c7 OK: 2026-12-17 22:06:35 JST — rc=0 / { /   "ok": true, /   "branch": "LIVE", /   "criteria_passed": 5, /   "lux_bridge_confirmed": 2, /   "l001_raw_roundtrip": { /     "alignedLagMs": 0, /     "independentValidCount": 29, /     "missingOrig": 75, /     "missingRt": 75, /     "boundaryMeanAbsDeltaD": 0.078289, /     "centerMeanAbsDeltaD": 0.111459, /     "counterexampleTriggered": true, /     "boundaryCriterion": "spectral_flux_tertiles_24band" /   }, /   "replay_03am_sha256": "55c3224ef57b10c5", /   "koe_rerender_bit_exact": true, /   "rejected_searchable": "badcafe" / }
- `nuku-galleria-20-5` run_live_script @1d39367 OK: 2026-12-17 21:52:51 JST — rc=0 / {"part":"B","pin":"e30e5d73756c10029b0cc248a7565d34ffd3a90b","times":[20,15,25],"result":[[[0.12414,0.22669,3.06594,1.0532],[0.12413,0.22389,3.10571,1.0528],[0.12416,0.22885,3.03066,1.05254]],[[0.11503,0.18986,2.68867,0.80275],[0.11503,0.18982,2.71421,0.80343],[0.11504,0.18936,2.65704,0.80079]],[[0.08638,0.15247,2.53938,1.22162],[0.08638,0.15346,2.55864,1.22271],[0.08639,0.15267,2.5209,1.22059]],[[0.14851,0.1873,2.58659,1.10572],[0.1485,0.18848,2.61371,1.10785],[0.1485,0.18648,2.55671,1.10314]],[[0.11173,0.20057,2.42639,0.94712],[0.11328,0.20114,2.44359,0.94664],[0.1053,0.19952,2.4074,0.94478]]]}
- `test-pc-scipy` pip_install @4e5d69e OK: 2026-12-17 21:49:23 JST — Collecting scipy /   Downloading scipy-1.18.1-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl.metadata (62 kB) / Requirement already satisfied: numpy<2.8,>=2.0.0 in ./venv/lib/python3.12/site-packages (from scipy) (2.5.5) / Downloading scipy-1.18.1-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl (35.3 MB) /    ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 35.3/35.3 MB ?  0:03:47 / Installing collected packages: scipy / Successfully installed scipy-1.18.1
- `test-pc-luxhelp` run_live_script @02d1f68 NG: 2026-12-17 21:49:33 JST — test cancelled: lux_live.py is meant to run inside the extracted Lux kit (imports fetch/restore from cwd); GALLERIA disk I/O stall left it in D state, killed 21:55
- `nuku-galleria-01` run_live_script @02d1f68 OK: 2026-12-17 21:46:47 JST — rc=0 / {"part":"B","pin":"e30e5d73756c10029b0cc248a7565d34ffd3a90b","times":[30,20,40],"result":[[[0.12558,0.22861,2.99631,1.0519],[0.12414,0.22669,3.06594,1.05333],[0.13637,0.22752,2.92278,1.04905]],[[0.11697,0.18826,2.62972,0.80334],[0.11503,0.18986,2.68867,0.80815],[0.11485,0.18614,2.57476,0.79924]],[[0.08642,0.15234,2.50124,1.22663],[0.08638,0.15247,2.53938,1.22856],[0.08628,0.15177,2.46749,1.22522]],[[0.14799,0.18636,2.5324,1.10218],[0.14851,0.1873,2.58659,1.10559],[0.13998,0.18485,2.47616,1.09762]],[[0.09981,0.19862,2.38471,0.94541],[0.11173,0.20057,2.42639,0.9487],[0.09972,0.19845,2.3837,0.94483]]]}
- `test-pc-py` run_live_script @4e5d69e NG: 2026-12-17 21:41:03 JST — rc=1 / Traceback (most recent call last): /   File "/home/p/nukumi_live_runner/releases/4e5d69e8234603a754ac9b7229bfaa7984422df9/concepts/live/lux_live.py", line 14, in <module> /     import scipy / ModuleNotFoundError: No module named 'scipy'
- `test-pc-pip2` pip_install @4e5d69e OK: 2026-12-17 21:40:41 JST — Collecting numpy /   Downloading numpy-2.5.5-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl.metadata (6.6 kB) / Downloading numpy-2.5.5-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl (15.7 MB) /    ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ 15.7/15.7 MB 1.8 MB/s  0:00:08 / Installing collected packages: numpy / Successfully installed numpy-2.5.5
- `test-pc-hf` fetch_hf_dataset @4e5d69e OK: 2026-12-17 21:37:53 JST — saved under /home/p/nukumi_live_runner/data/Lami__Lux-Japanese-Speech-Corpus: data/raw/ita_recitation/RECITATION324_205.wav (504044 bytes)
- `test-pc-pip` pip_install @4e5d69e NG: 2026-12-17 21:37:51 JST — The virtual environment was not created successfully because ensurepip is not / available.  On Debian/Ubuntu systems, you need to install the python3-venv / package using the following command. /  /     apt install python3.12-venv /  / You may need to use sudo with that command.  After installing the python3-venv / package, recreate your virtual environment. /  / Failing command: /home/p/nukumi_live_runner/venv/bin/python3
- 詳細: hosts/galleria/status.json

- `test-badhost-001`: rejected: host 'mars' not in ['m1', 'm6', 'galleria']
<!-- live-hosts:end -->
