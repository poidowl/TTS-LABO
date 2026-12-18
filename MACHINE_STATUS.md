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

- できること（2026-12-18 14:20:42 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 92.72 GiB（apfs） / node v22.21.1

- `kai-astra-j12-m6-00` run_live_script @d28269f OK: 2026-12-18 14:19:26 JST — rc=0 / {"panel":0,"side":0,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","opening_only","opening_locked"],"regions":["whole","suffix"],"selected_before_join":[0,34,74],"changed":[9,10,9],"delta":[[-0.0138805,-0.0037228,-0.0098866,-0.0149317,-0.0046037,-0.0064011],[-0.1146661,-0.076087,-0.0832152,-0.0393209,-0.0154296,-0.0112303],[-0.0965883,-0.0700208,-0.0785668,0.0,0.0,0.0]],"wins":[[8,6,8,6,6,6],[9,10,10,8,8,10],[9,9,9,5,6,4]],"losses":[[1,3,1,3,3,3],[1,0,0,2,2,0],[0,0,0,4,3,5]],"tail":[[0.0066308,0.0111943,0.0367764,0.007783,0.0232652,0.0576879],[0.0057701,-0.0085998,-0.0205206,0.0067337,0.0201424,-0.0],[0.0,0.0,0.0,0.0,0.0,0.0]]} — 全文: results/jobs/m6/kai-astra-j12-m6-00.jsonl
- `kai-astra-j11-m6-00` run_live_script @d28269f OK: 2026-12-18 13:58:39 JST — rc=0 / {"panel":0,"side":0,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","opening_only"],"regions":["whole","suffix"],"selected_before_join":[0,43,98],"changed":[10,10],"delta":[[-0.0095422,-0.0056296,-0.0126724,-0.0177127,-0.0044492,-0.0150573],[-0.0969356,-0.0770145,-0.0709611,-0.029601,-0.0088475,-0.0135373]],"wins":[[4,6,7,3,4,6],[10,10,9,6,5,7]],"losses":[[6,4,3,7,6,4],[0,0,1,4,5,3]],"tail":[[0.0257835,0.0064181,0.0040078,0.033991,0.0131487,0.0097881],[-0.0043394,-0.0019693,0.0025856,0.023167,0.0276414,0.0330101]]} — 全文: results/jobs/m6/kai-astra-j11-m6-00.jsonl
- `kai-astra-j10-m6-00` run_live_script @d28269f OK: 2026-12-18 13:53:44 JST — rc=0 / {"panel":0,"side":0,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","shared_clause"],"selected_before_join":[0,31,161],"changed":[10,10],"delta":[[-0.0013289,-0.0001667,0.0021691],[-0.1905919,-0.1286846,-0.1374038]],"wins":[[6,5,3],[10,10,10]],"losses":[[4,5,7],[0,0,0]],"tail":[[0.0176437,0.0222119,0.0235488],[-0.1184927,-0.092673,-0.0748579]]} — 全文: results/jobs/m6/kai-astra-j10-m6-00.jsonl
- `kai-astra-j9-m6-11` run_live_script @d28269f NG: 2026-12-18 13:46:28 JST — rc=124 / [timeout 840s] — 全文: results/jobs/m6/kai-astra-j9-m6-11.txt
- `kai-astra-j9-m6-09` run_live_script @d28269f NG: 2026-12-18 13:46:27 JST — rc=124 / [timeout 840s] — 全文: results/jobs/m6/kai-astra-j9-m6-09.txt
- `kai-astra-j9-m6-10` run_live_script @d28269f NG: 2026-12-18 13:46:27 JST — rc=124 / [timeout 840s] — 全文: results/jobs/m6/kai-astra-j9-m6-10.txt
- `kai-astra-j9-m6-08` run_live_script @d28269f NG: 2026-12-18 13:46:26 JST — rc=124 / [timeout 840s] — 全文: results/jobs/m6/kai-astra-j9-m6-08.txt
- `kai-astra-j9-m6-07` run_live_script @d28269f NG: 2026-12-18 13:46:25 JST — rc=124 / [timeout 840s] — 全文: results/jobs/m6/kai-astra-j9-m6-07.txt
- `kai-astra-j9-m6-05` run_live_script @d28269f NG: 2026-12-18 13:46:24 JST — rc=124 / [timeout 840s] — 全文: results/jobs/m6/kai-astra-j9-m6-05.txt
- `kai-astra-j9-m6-06` run_live_script @d28269f NG: 2026-12-18 13:46:24 JST — rc=124 / [timeout 840s] — 全文: results/jobs/m6/kai-astra-j9-m6-06.txt
- 詳細: hosts/m6/status.json

### GALLERIA（PC）（galleria）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-18 14:20:44 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 13.48 GiB（tmpfs） / node v22.21.1

- `kai-astra-j12-galleria-00` run_live_script @d28269f OK: 2026-12-18 14:18:35 JST — rc=0 / {"panel":0,"side":1,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","opening_only","opening_locked"],"regions":["whole","suffix"],"selected_before_join":[0,33,75],"changed":[8,10,9],"delta":[[-0.0142292,-0.004747,-0.0095741,-0.0163361,-0.0059266,-0.0070435],[-0.1141526,-0.0753751,-0.0833279,-0.0416209,-0.0175355,-0.0150355],[-0.0949634,-0.0682288,-0.0758267,-0.0,0.0,-0.0]],"wins":[[7,5,7,8,6,7],[9,10,10,9,7,9],[9,9,9,5,3,6]],"losses":[[1,3,1,0,2,1],[1,0,0,1,3,1],[0,0,0,4,6,3]],"tail":[[0.0020969,0.0112818,0.0327489,0.0,0.0251527,0.0551196],[0.0008502,-0.0096664,-0.016053,0.0,0.0107986,0.0],[0.0,0.0,0.0,0.0,0.0,0.0]]} — 全文: results/jobs/galleria/kai-astra-j12-galleria-00.jsonl
- `kai-astra-j11-galleria-00` run_live_script @d28269f OK: 2026-12-18 13:57:56 JST — rc=0 / {"panel":0,"side":1,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","opening_only"],"regions":["whole","suffix"],"selected_before_join":[0,42,99],"changed":[10,10],"delta":[[-0.0129484,-0.0069585,-0.0146408,-0.0204716,-0.0041558,-0.0139373],[-0.0977615,-0.076953,-0.0734901,-0.0281477,-0.0071198,-0.0114196]],"wins":[[5,6,6,3,3,6],[9,9,9,7,5,5]],"losses":[[5,4,4,7,7,4],[1,1,1,3,5,5]],"tail":[[0.02633,0.0059913,0.003965,0.0316064,0.014427,0.0104821],[0.0015392,0.0002894,0.020371,0.021515,0.0334834,0.0535183]]} — 全文: results/jobs/galleria/kai-astra-j11-galleria-00.jsonl
- `kai-astra-j10-galleria-00` run_live_script @d28269f OK: 2026-12-18 13:53:01 JST — rc=0 / {"panel":0,"side":1,"n":10,"params":[[0.065,0],[0.065,0],[0.065,0]],"groups":["base","unrelated","shared_clause"],"selected_before_join":[0,30,164],"changed":[10,10],"delta":[[-0.0036423,-0.000545,-0.0014402],[-0.1924622,-0.1269939,-0.1374605]],"wins":[[5,4,4],[10,10,10]],"losses":[[5,6,6],[0,0,0]],"tail":[[0.0192139,0.0215183,0.0266851],[-0.1217796,-0.0830729,-0.0715684]]} — 全文: results/jobs/galleria/kai-astra-j10-galleria-00.jsonl
- `kai-astra-j9-galleria-11` run_live_script @d28269f OK: 2026-12-18 13:34:26 JST — rc=0 / {"edits":[206,70,139,121],"links":1198,"panel":11,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.15],[0.095,0.05]],"changed":[40,40,37],"delta":[[-0.0008479,-0.000324,0.0012536],[-0.0012914,-0.0005263,0.0007417],[-0.0008842,-0.0003013,0.0017049]],"wins":[[27,26,23],[34,33,29],[33,27,15]],"losses":[[13,14,17],[6,7,11],[4,10,22]],"tail":[[0.003932,0.001836,0.012145],[0.001287,0.000908,0.011442],[0.000757,0.001497,0.011996]],"worst":[[0,1,32],[32,31,32],[32,16,32]],"peak":[[0.00519,0.00224,0.01714],[0.0026,0.00162,0.01656],[0.00168,0.00233,0.01737]]} — 全文: results/jobs/galleria/kai-astra-j9-galleria-11.jsonl
- `kai-astra-j9-galleria-10` run_live_script @d28269f OK: 2026-12-18 13:34:24 JST — rc=0 / {"edits":[293,202,272,241],"links":1398,"panel":10,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.15],[0.095,0.05]],"changed":[37,19,28],"delta":[[0.0002035,8.82e-05,0.000204],[-2.22e-05,-3.76e-05,0.0007354],[0.0003754,0.0003503,0.0017962]],"wins":[[12,16,17],[6,9,8],[6,7,2]],"losses":[[25,21,20],[13,10,11],[22,21,26]],"tail":[[0.004024,0.001197,0.00653],[0.001799,0.001028,0.006963],[0.002406,0.001553,0.007406]],"worst":[[0,26,37],[31,31,2],[37,37,37]],"peak":[[0.00435,0.00137,0.00778],[0.00261,0.00139,0.0089],[0.00427,0.00199,0.00952]]} — 全文: results/jobs/galleria/kai-astra-j9-galleria-10.jsonl
- `kai-astra-j9-galleria-09` run_live_script @d28269f OK: 2026-12-18 13:34:04 JST — rc=0 / {"edits":[282,137,243,214],"links":1478,"panel":9,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.15],[0.095,0.05]],"changed":[40,28,29],"delta":[[0.0005334,0.0011235,-0.0016386],[-0.000271,-2.47e-05,-0.0023301],[-4.33e-05,0.0003655,-0.001571]],"wins":[[10,3,20],[12,12,17],[11,4,13]],"losses":[[30,37,20],[16,16,11],[18,25,16]],"tail":[[0.003753,0.002796,0.007485],[0.002524,0.001712,0.005542],[0.002029,0.001652,0.005964]],"worst":[[1,31,32],[34,31,12],[34,31,12]],"peak":[[0.00416,0.00343,0.00821],[0.00277,0.00198,0.00738],[0.00249,0.00222,0.00718]]} — 全文: results/jobs/galleria/kai-astra-j9-galleria-09.jsonl
- `kai-astra-j9-galleria-08` run_live_script @d28269f OK: 2026-12-18 13:33:15 JST — rc=0 / {"edits":[211,123,184,157],"links":1518,"panel":8,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.15],[0.095,0.05]],"changed":[35,21,27],"delta":[[0.0002608,-0.0001614,0.0001479],[0.0004122,4.66e-05,0.000548],[0.0004578,0.0001334,0.001117]],"wins":[[11,23,19],[5,9,12],[10,10,7]],"losses":[[24,12,16],[16,12,9],[17,17,20]],"tail":[[0.003394,0.001397,0.006738],[0.002923,0.001714,0.00605],[0.003493,0.00111,0.006395]],"worst":[[5,22,12],[5,31,12],[5,32,12]],"peak":[[0.00428,0.00178,0.00806],[0.00309,0.002,0.00725],[0.00428,0.00117,0.00725]]} — 全文: results/jobs/galleria/kai-astra-j9-galleria-08.jsonl
- `kai-astra-j9-galleria-07` run_live_script @d28269f OK: 2026-12-18 13:30:52 JST — rc=0 / {"edits":[225,105,187,161],"links":1398,"panel":7,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.15],[0.095,0.05]],"changed":[40,34,33],"delta":[[0.0004084,-0.0003082,-0.0003252],[0.0006288,0.0002304,0.0010398],[0.0007118,0.0005464,0.0018147]],"wins":[[14,22,21],[9,11,15],[7,5,9]],"losses":[[26,18,19],[25,23,19],[26,28,24]],"tail":[[0.004093,0.001259,0.006385],[0.003109,0.00185,0.006534],[0.003239,0.001385,0.006854]],"worst":[[0,24,20],[5,34,12],[9,15,12]],"peak":[[0.00421,0.00129,0.00767],[0.0033,0.00219,0.00857],[0.00365,0.00157,0.00789]]} — 全文: results/jobs/galleria/kai-astra-j9-galleria-07.jsonl
- `kai-astra-j9-galleria-06` run_live_script @d28269f OK: 2026-12-18 13:29:52 JST — rc=0 / {"edits":[251,80,196,124],"links":1478,"panel":6,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.15],[0.095,0.05]],"changed":[40,29,40],"delta":[[0.0020471,0.0012189,0.0013651],[0.0005703,-6.4e-06,0.001169],[0.0021622,0.0015945,0.002313]],"wins":[[6,6,11],[5,11,8],[5,2,1]],"losses":[[34,34,29],[24,18,21],[35,38,39]],"tail":[[0.005695,0.003096,0.008444],[0.003249,0.001188,0.008486],[0.005163,0.002978,0.010084]],"worst":[[37,24,32],[5,31,32],[7,22,32]],"peak":[[0.00701,0.00382,0.01159],[0.0034,0.00158,0.01148],[0.00557,0.00327,0.01237]]} — 全文: results/jobs/galleria/kai-astra-j9-galleria-06.jsonl
- `kai-astra-j9-galleria-05` run_live_script @d28269f OK: 2026-12-18 13:29:05 JST — rc=0 / {"edits":[202,76,140,114],"links":1318,"panel":5,"side":1,"n":40,"params":[[0.065,0],[0.15,0],[0.065,0.15],[0.095,0.05]],"changed":[40,40,40],"delta":[[6.99e-05,-0.0007075,-0.0003658],[0.0003239,-0.0006054,-0.0002615],[0.0004016,-0.0003508,0.0006848]],"wins":[[11,36,22],[7,35,25],[9,31,15]],"losses":[[29,4,18],[33,5,15],[31,9,25]],"tail":[[0.003711,0.000505,0.004794],[0.003134,0.00064,0.004099],[0.003343,0.000949,0.004823]],"worst":[[5,32,31],[5,31,27],[5,16,27]],"peak":[[0.00415,0.00119,0.00623],[0.00344,0.00121,0.00599],[0.00374,0.00132,0.00652]]} — 全文: results/jobs/galleria/kai-astra-j9-galleria-05.jsonl
- 詳細: hosts/galleria/status.json

<!-- live-hosts:end -->
