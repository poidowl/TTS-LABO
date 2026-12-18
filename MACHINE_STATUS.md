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

- できること（2026-12-19 05:39:44 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 91.98 GiB（apfs） / node v22.21.1

- `kai-astra-j42-m6-00` run_live_script @d28269f OK: 2026-12-19 04:54:40 JST — rc=0 / {"side": 0, "panel": 42, "n": 20, "params": [0.065, 5, 10], "comparisons": ["both-whole", "cap-whole", "skip-whole", "cap-both", "skip-both"], "changed": [20, 20, 20, 1, 1], "delta": [[-0.0018832200812254674, -0.00034668667063304516, -0.003331662340427448], [-0.002054209119273806, -0.0004661643887729439, -0.0032251811405176953], [-0.0022473888589503665, -0.0006914165337038647, -0.0033981488102904785], [-0.00017098903804833865, -0.00011947771813989871, 0.00010648119990975258], [-0.0003641687777248992, -0.00034472986307081956, -6.648646986303075e-05]], "tail": [[0.01115911261675645, 0.020276989057475964, 0.015679604970551708], [0.01115911261675645, 0.019082211876076977, 0.016744416969649234], [0.01115911261675645, 0.01682969042676777, 0.015301355084927942], [0.0, 0.0, 0.0010648119990975258], [0.0, 0.0, 0.0]], "wins": [[12, 10, 11], [12, 10, 11], [13, 10, 11], [1, 1, 0], [1, 1, 1]], "losses": [[8, 10, 9], [8, 10, 9], [7, 10, 9], [0, 0, 1], [0, 0, 0]]} — 全文: results/jobs/m6/kai-astra-j42-m6-00.jsonl
- `kai-astra-j41-m6-00` run_live_script @d28269f OK: 2026-12-19 03:53:40 JST — rc=0 / {"side": 0, "panel": 41, "n": 20, "params": [0.065, 5, 10], "comparisons": ["expand-whole", "shrink-whole", "both-whole", "shrink-expand"], "changed": [18, 19, 20, 20], "delta": [[-0.0015873435958915299, -0.0023684602658136517, -0.0017432509481186674], [-0.001216867703842564, -0.0002089203788217614, -0.006065009990565589], [-0.0028049078108122348, -0.002583642864191249, -0.007810637281938088], [0.00037047589204896594, 0.0021595398869918903, -0.004321759042446922]], "tail": [[0.004344932077593733, 0.0028137372258106863, 0.00912510918537593], [0.011088797507243009, 0.011953982324451495, 0.0033462229537429], [0.011018684370056903, 0.011976506881760579, 0.006103983869692853], [0.013712034864420714, 0.012742873458673781, 0.01839227992785425]], "wins": [[12, 14, 10], [12, 10, 14], [11, 14, 16], [11, 8, 12]], "losses": [[6, 4, 8], [7, 9, 5], [9, 6, 4], [9, 12, 8]]} — 全文: results/jobs/m6/kai-astra-j41-m6-00.jsonl
- `kai-astra-j40-m6-00` run_live_script @d28269f OK: 2026-12-19 03:05:07 JST — rc=0 / {"side": 0, "panel": 40, "n": 20, "params": [0.065, 5, 10], "comparisons": ["pool-whole", "source-whole", "query-whole", "source-pool"], "changed": [20, 20, 20, 20], "delta": [[0.014009430784230314, 0.01724777658527167, 0.009102724500742558], [-0.0032645545326704883, 0.0010586841953441964, -0.010423625926041234], [-0.01650069662414322, -0.011773409014193253, -0.019545037165678576], [-0.017273985316900803, -0.016189092389927474, -0.01952635042678379]], "tail": [[0.0400038706077972, 0.05099402495742669, 0.05246942327870632], [0.006956560981774329, 0.018373237656781838, 0.005103643106012551], [0.003558410850590249, 0.011082334793890494, 0.02693451165100995], [0.021768305046328484, 0.03227419439985191, 0.017056699701924333]], "wins": [[6, 4, 8], [12, 10, 13], [15, 16, 12], [16, 17, 16]], "losses": [[14, 16, 12], [8, 10, 7], [5, 4, 8], [4, 3, 4]]} — 全文: results/jobs/m6/kai-astra-j40-m6-00.jsonl
- `kai-astra-j39-m6-00` run_live_script @d28269f OK: 2026-12-19 02:58:16 JST — rc=0 / {"side": 0, "panel": 39, "n": 20, "params": [0.065, 5, 10], "comparisons": ["share-whole", "blend-whole", "query-whole", "blend-share"], "changed": [20, 20, 20, 20], "delta": [[0.01288613591306291, 0.01815637518002765, 0.011014201119535638], [0.010134640172147349, 0.01751469905949703, 0.007713496025935231], [-0.018567983092955688, -0.01072929917558045, -0.02351983972911834], [-0.0027514957409155603, -0.0006416761205306181, -0.0033007050936004075]], "tail": [[0.07128001553095073, 0.06290041177838882, 0.06439337907112705], [0.05099844950009508, 0.060765608352049416, 0.06361524126206174], [0.006608647155978586, 0.02212917917032385, 0.0005951157892562647], [0.020207441551987226, 0.029652678145386302, 0.062237972235245936]], "wins": [[7, 5, 6], [5, 5, 8], [17, 17, 19], [10, 12, 13]], "losses": [[13, 15, 14], [15, 15, 12], [3, 3, 1], [10, 8, 7]]} — 全文: results/jobs/m6/kai-astra-j39-m6-00.jsonl
- `kai-astra-j38-m6-12` run_live_script @d28269f OK: 2026-12-19 02:41:59 JST — rc=0 / {"side": 0, "panel": 12, "n": 20, "units": 515, "splits": 396} — 全文: results/jobs/m6/kai-astra-j38-m6-12.jsonl
- `kai-astra-j38-m6-11` run_live_script @d28269f OK: 2026-12-19 02:41:58 JST — rc=0 / {"side": 0, "panel": 11, "n": 40, "units": 945, "splits": 707} — 全文: results/jobs/m6/kai-astra-j38-m6-11.jsonl
- `kai-astra-j38-m6-09` run_live_script @d28269f OK: 2026-12-19 02:41:57 JST — rc=0 / {"side": 0, "panel": 9, "n": 40, "units": 975, "splits": 702} — 全文: results/jobs/m6/kai-astra-j38-m6-09.jsonl
- `kai-astra-j38-m6-10` run_live_script @d28269f OK: 2026-12-19 02:41:57 JST — rc=0 / {"side": 0, "panel": 10, "n": 40, "units": 870, "splits": 637} — 全文: results/jobs/m6/kai-astra-j38-m6-10.jsonl
- `kai-astra-j38-m6-08` run_live_script @d28269f OK: 2026-12-19 02:41:56 JST — rc=0 / {"side": 0, "panel": 8, "n": 40, "units": 1010, "splits": 742} — 全文: results/jobs/m6/kai-astra-j38-m6-08.jsonl
- `kai-astra-j38-m6-06` run_live_script @d28269f OK: 2026-12-19 02:41:55 JST — rc=0 / {"side": 0, "panel": 6, "n": 40, "units": 925, "splits": 717} — 全文: results/jobs/m6/kai-astra-j38-m6-06.jsonl
- 詳細: hosts/m6/status.json

### GALLERIA（PC）（galleria）— 到達: OK / 停止スイッチ: OFF

- できること（2026-12-19 05:39:46 JST 時点）: VOICEVOX あり 0.25.2 / 非公開の声 あり / ブランチ LIVE d28269f, AKINA bb4e14a, Astra 124bfba / 作業場所の空き 13.48 GiB（tmpfs） / node v22.21.1

- `kai-astra-j42-galleria-00` run_live_script @d28269f OK: 2026-12-19 04:53:56 JST — rc=0 / {"side": 1, "panel": 42, "n": 20, "params": [0.065, 5, 10], "comparisons": ["both-whole", "cap-whole", "skip-whole", "cap-both", "skip-both"], "changed": [20, 20, 20, 1, 1], "delta": [[-0.0020332152092998627, -0.000376348758854067, -0.0037156981874678697], [-0.002172173865804794, -0.0004663577291284998, -0.0036025761142591734], [-0.0023377832170979303, -0.0007202360900399274, -0.003725047788331148], [-0.0001389586565049311, -9.000897027443278e-05, 0.00011312207320869627], [-0.0003045680077980673, -0.00034388733118586033, -9.34960086327874e-06]], "tail": [[0.011320874171722894, 0.01919446440597697, 0.014154136725031144], [0.011320874171722894, 0.01829437470323264, 0.014154136725031144], [0.011320874171722894, 0.015755591094118365, 0.014154136725031144], [0.0, 0.0, 0.0011312207320869627], [0.0, 0.0, 0.0]], "wins": [[12, 9, 11], [12, 9, 11], [12, 9, 11], [1, 1, 0], [1, 1, 1]], "losses": [[8, 11, 9], [8, 11, 9], [8, 11, 9], [0, 0, 1], [0, 0, 0]]} — 全文: results/jobs/galleria/kai-astra-j42-galleria-00.jsonl
- `kai-astra-j41-galleria-00` run_live_script @d28269f OK: 2026-12-19 03:52:57 JST — rc=0 / {"side": 1, "panel": 41, "n": 20, "params": [0.065, 5, 10], "comparisons": ["expand-whole", "shrink-whole", "both-whole", "shrink-expand"], "changed": [18, 19, 20, 20], "delta": [[-0.0014852810181212762, -0.0028425880120903193, -0.001306145372838452], [-0.002157739441643186, -0.0007157684685661803, -0.00645526712986598], [-0.0036574741107786106, -0.0035698607825091627, -0.007770798986063793], [-0.0006724584235219099, 0.0021268195435241387, -0.005149121757027528]], "tail": [[0.006883718792331267, 0.004925531596373267, 0.010831203926848498], [0.009083766431874668, 0.011669738574419247, 0.0023067637432874766], [0.008334615770334036, 0.008857597807877565, 0.005394248818682723], [0.013787898063900544, 0.017353010482594272, 0.015514794838314014]], "wins": [[12, 13, 8], [15, 13, 15], [12, 15, 14], [13, 7, 12]], "losses": [[6, 5, 10], [4, 6, 4], [8, 5, 6], [7, 13, 8]]} — 全文: results/jobs/galleria/kai-astra-j41-galleria-00.jsonl
- `kai-astra-j40-galleria-00` run_live_script @d28269f OK: 2026-12-19 03:04:24 JST — rc=0 / {"side": 1, "panel": 40, "n": 20, "params": [0.065, 5, 10], "comparisons": ["pool-whole", "source-whole", "query-whole", "source-pool"], "changed": [20, 20, 20, 20], "delta": [[0.01537817812533133, 0.01830507438535896, 0.00751589473367804], [-0.001812267885401364, 0.0030889547906717734, -0.006628343276897965], [-0.015090037794258115, -0.010018860102916506, -0.018118672683620232], [-0.017190446010732694, -0.015216119594687183, -0.014144238010576005]], "tail": [[0.04331233625467784, 0.04602979534102271, 0.03804274639966919], [0.009867874081377126, 0.01928865935540941, 0.015937812074368618], [0.00963354331297711, 0.0137590448043583, 0.02809432024259799], [0.02132854638336043, 0.028135279271219893, 0.03804931174503168]], "wins": [[4, 4, 6], [10, 8, 12], [17, 15, 15], [16, 15, 13]], "losses": [[16, 16, 14], [10, 12, 8], [3, 5, 5], [4, 5, 7]]} — 全文: results/jobs/galleria/kai-astra-j40-galleria-00.jsonl
- `kai-astra-j39-galleria-00` run_live_script @d28269f OK: 2026-12-19 02:57:33 JST — rc=0 / {"side": 1, "panel": 39, "n": 20, "params": [0.065, 5, 10], "comparisons": ["share-whole", "blend-whole", "query-whole", "blend-share"], "changed": [20, 20, 20, 20], "delta": [[0.013770658991499976, 0.01611036162105276, 0.008941759318392771], [0.01138941326925579, 0.01699470414446813, 0.008569030310194879], [-0.0180908114738876, -0.011948486934216677, -0.022929477557799255], [-0.002381245722244185, 0.0008843425234153713, -0.0003727290081978932]], "tail": [[0.06263195511675348, 0.052854164064130904, 0.07537274784663092], [0.050451862381696744, 0.051956604884080354, 0.06499720439397251], [0.005070992756487397, 0.025718743797829985, 0.018802017647754493], [0.022484151845955647, 0.033746585204091906, 0.061583799051136257]], "wins": [[4, 5, 9], [5, 5, 9], [18, 15, 17], [11, 10, 11]], "losses": [[16, 15, 11], [15, 15, 11], [2, 5, 3], [9, 10, 9]]} — 全文: results/jobs/galleria/kai-astra-j39-galleria-00.jsonl
- `kai-astra-j38-galleria-12` run_live_script @d28269f OK: 2026-12-19 02:41:50 JST — rc=0 / {"side": 1, "panel": 12, "n": 20, "units": 515, "splits": 396} — 全文: results/jobs/galleria/kai-astra-j38-galleria-12.jsonl
- `kai-astra-j38-galleria-11` run_live_script @d28269f OK: 2026-12-19 02:41:48 JST — rc=0 / {"side": 1, "panel": 11, "n": 40, "units": 945, "splits": 707} — 全文: results/jobs/galleria/kai-astra-j38-galleria-11.jsonl
- `kai-astra-j38-galleria-10` run_live_script @d28269f OK: 2026-12-19 02:41:47 JST — rc=0 / {"side": 1, "panel": 10, "n": 40, "units": 870, "splits": 637} — 全文: results/jobs/galleria/kai-astra-j38-galleria-10.jsonl
- `kai-astra-j38-galleria-09` run_live_script @d28269f OK: 2026-12-19 02:41:45 JST — rc=0 / {"side": 1, "panel": 9, "n": 40, "units": 975, "splits": 702} — 全文: results/jobs/galleria/kai-astra-j38-galleria-09.jsonl
- `kai-astra-j38-galleria-08` run_live_script @d28269f OK: 2026-12-19 02:41:43 JST — rc=0 / {"side": 1, "panel": 8, "n": 40, "units": 1010, "splits": 742} — 全文: results/jobs/galleria/kai-astra-j38-galleria-08.jsonl
- `kai-astra-j38-galleria-07` run_live_script @d28269f OK: 2026-12-19 02:41:41 JST — rc=0 / {"side": 1, "panel": 7, "n": 40, "units": 940, "splits": 742} — 全文: results/jobs/galleria/kai-astra-j38-galleria-07.jsonl
- 詳細: hosts/galleria/status.json

<!-- live-hosts:end -->
