# MACHINE_STATUS（M1 の live-autodeploy が自動で書いています。手で編集しない）

- 更新: 2026-12-17 20:07:23 JST
- テストした LIVE の版: `b6984fb42c1c39b692ca6d5db07a70568ab9ee15` — feat(live): wire LIVE 0.2 loop to native 48kHz carbon_koe KOE1 & lux_live prepared-playback bridge (2026-12-17 20:01:49 +0900)
- 結果: **promoted**
- 本番の版（current）: `b6984fb`　直前の安定版（previous）: `-`
- 漫才への一言: LIVEの新しい版がテストを通って、いまから本番の版になったで

## テスト（M1 実機、taskpolicy -b / nice 19、失敗時は1回だけ再実行）

### `concepts/live/test_live_loop.mjs` rc=0 (68.0s)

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

- なし

使える action（LIVE に `concepts/live/machine_requests.json` をコミット。形式: `{"requests":[{"id":"r1","action":"pip_install","args":{"packages":["scipy"]}}]}`。任意コマンドは不可）:

- `npm_install`: そのコミットの package.json で npm ci/install（--ignore-scripts、リポジトリ内のみ）
- `pip_install`: ~/ttslabo_live_deploy/venv に許可リストのパッケージを入れる: huggingface_hub, librosa, numpy, praat-parselmouth, pyworld, scipy, soundfile
- `fetch_hf_dataset`: Hugging Face のデータセットのファイルを ~/ttslabo_live_deploy/data/ に取る（許可: Lami/Lux-Japanese-Speech-Corpus）
- `run_live_script`: concepts/live/ 直下の .mjs/.py を低優先度で実行し出力末尾を返す（引数は英数記号のみ、最長60分）
- `rerun`: 指定 sha（省略時は LIVE 先頭）をもう一度テスト→昇格する

## 直近の履歴

- 2026-12-17 20:07:23 JST `b6984fb` promoted 

詰まり（2 回続けてテスト失敗・許可外の依頼・取得できない依存・昇格失敗・見張り番自体のエラー）は GitHub の commit status `live-autodeploy` = failure になり、Grok Bot が拾います。
