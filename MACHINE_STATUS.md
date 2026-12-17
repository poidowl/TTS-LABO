# MACHINE_STATUS（M1 の live-autodeploy が自動で書いています。手で編集しない）

- 更新: 2026-12-17 21:35:00 JST
- テストした LIVE の版: `370ae6263c2e38c64e45b17698b8849f7239c095` — Split Lux FS01 measurements across M6 and GALLERIA with independent reading 205 (2026-12-17 21:34:29 +0900)
- 結果: **promoted**
- 本番の版（current）: `370ae62`　直前の安定版（previous）: `f77fbcf`
- 漫才への一言: ライブブランチの新版がテストを通って本番入りしたで
- 配信への接続（current の声が本当に鳴るか）: 同じブランチの ONAIR_HOOKUP.md を見る

## テスト（M1 実機、taskpolicy -b / nice 19、失敗時は1回だけ再実行）

### `concepts/live/test_live_loop.mjs` rc=0 (48.3s)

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

- `repo:lux205-m6-01` OK: host=m6: M1 が ssh で実行させる（結果は下の「他ホストの実行結果」と hosts/m6/status.json）
- `repo:lux205-galleria-01` OK: host=galleria: M1 が ssh で実行させる（結果は下の「他ホストの実行結果」と hosts/galleria/status.json）

使える action（LIVE に `concepts/live/machine_requests.json` をコミット。形式: `{"requests":[{"id":"r1","action":"pip_install","args":{"packages":["scipy"]}}]}`。任意コマンドは不可）:

- `npm_install`: そのコミットの package.json で npm ci/install（--ignore-scripts、リポジトリ内のみ）
- `pip_install`: ~/ttslabo_live_deploy/venv に許可リストのパッケージを入れる: huggingface_hub, librosa, numpy, praat-parselmouth, pyworld, scipy, soundfile
- `fetch_hf_dataset`: Hugging Face のデータセットのファイルを ~/ttslabo_live_deploy/data/ に取る（許可: Lami/Lux-Japanese-Speech-Corpus）
- `run_live_script`: concepts/live/ 直下の .mjs/.py を低優先度で実行し出力末尾を返す（引数は英数記号のみ、最長60分）
- `rerun`: 指定 sha（省略時は LIVE 先頭）をもう一度テスト→昇格する

## 直近の履歴

- 2026-12-17 21:35:00 JST `370ae62` promoted 
- 2026-12-17 21:32:03 JST `f77fbcf` promoted 
- 2026-12-17 21:18:56 JST `c727332` promoted 
- 2026-12-17 21:16:00 JST `a58fed0` promoted 
- 2026-12-17 21:09:00 JST `733e1ef` promoted 
- 2026-12-17 21:03:34 JST `1e30f33` promoted 
- 2026-12-17 20:58:36 JST `5f3ad85` promoted 
- 2026-12-17 20:51:38 JST `6ffc18e` promoted 
- 2026-12-17 20:44:41 JST `9e4c611` promoted 
- 2026-12-17 20:14:52 JST `5d90b0b` promoted 

詰まり（2 回続けてテスト失敗・許可外の依頼・取得できない依存・昇格失敗・見張り番自体のエラー）は GitHub の commit status `live-autodeploy` = failure になり、Grok Bot が拾います。

<!-- live-hosts:begin -->
## 他ホストの実行結果（M6 / GALLERIA）

LIVE の concepts/live/machine_requests.json で host に m6 か galleria を付けた依頼を、M1 が ssh で各機に実行させて、ここへ書く。書き方は同じブランチの MACHINE_REQUESTS.md。

### M6 Mac mini（m6）— 到達: OK / 停止スイッチ: OFF

- `lux205-m6-01` run_live_script @370ae62 実行中: 2026-12-17 21:35:56 JST — 
- `test-m6-001` run_live_script @f77fbcf 待ち: 2026-12-17 21:32:58 JST — job died without result (retry 1): ls/Library/Frameworks/Python3.framework/Versions/3.9/lib/python3.9/json/encoder.py", line 438, in _iterencode /     o = _default(o) /   File "/Library/Developer/CommandLineTools/Library/Frameworks/Python3.framework/Versions/3.9/lib/python3.9/json/encoder.py", line 179, in default /     raise TypeError(f'Object of type {o.__class__.__name__} ' / TypeError: Object of type PosixPath is not JSON serializable
- 詳細: hosts/m6/status.json

### GALLERIA（PC）（galleria）— 到達: OK / 停止スイッチ: OFF

- `lux205-galleria-01` run_live_script @370ae62 実行中: 2026-12-17 21:36:03 JST — 
- `test-pc-001` run_live_script @f77fbcf 待ち: 2026-12-17 21:33:32 JST — job died without result (retry 1):  /   File "/usr/lib/python3.12/json/encoder.py", line 406, in _iterencode_dict /     yield from chunks /   File "/usr/lib/python3.12/json/encoder.py", line 439, in _iterencode /     o = _default(o) /         ^^^^^^^^^^^ /   File "/usr/lib/python3.12/json/encoder.py", line 180, in default /     raise TypeError(f'Object of type {o.__class__.__name__} ' / TypeError: Object of type PosixPath is not JSON serializable
- 詳細: hosts/galleria/status.json

- `test-badhost-001`: rejected: host 'mars' not in ['m1', 'm6', 'galleria']
<!-- live-hosts:end -->
