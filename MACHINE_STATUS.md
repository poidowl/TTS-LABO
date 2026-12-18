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

- できること（2026-12-18 12:49:47 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 92.73 GiB（apfs） / node v22.21.1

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

- できること（2026-12-18 12:49:48 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 13.48 GiB（tmpfs） / node v22.21.1

- `kai-astra-j8-galleria-00` run_live_script @d28269f 待ち:  — [ssh timeout 60s]
- `kai-astra-j8-galleria-01` run_live_script @d28269f 待ち:  — [ssh timeout 60s]
- `kai-astra-j8-galleria-02` run_live_script @d28269f 実行中: 2026-12-18 12:52:53 JST — 
- `kai-astra-j8-galleria-03` run_live_script @d28269f 待ち:  — [ssh timeout 60s]
- `kai-astra-j8-galleria-04` run_live_script @d28269f 待ち:  — [ssh timeout 60s]
- `kai-astra-j8-galleria-05` run_live_script @d28269f 実行中: 2026-12-18 12:55:57 JST — 
- `kai-astra-j8-galleria-06` run_live_script @d28269f 実行中: 2026-12-18 12:57:00 JST — 
- `kai-astra-j8-galleria-07` run_live_script @d28269f 待ち:  — [ssh timeout 60s]
- `kai-astra-j8-galleria-08` run_live_script @d28269f 実行中: 2026-12-18 12:59:06 JST — 
- `kai-astra-j8-galleria-09` run_live_script @d28269f 待ち:  — [ssh timeout 60s]
- 詳細: hosts/galleria/status.json

- `test-badhost-001`: rejected: host 'mars' not in ['m1', 'm6', 'galleria']
<!-- live-hosts:end -->
