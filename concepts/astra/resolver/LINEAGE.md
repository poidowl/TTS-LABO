# Where the controls came from / リゾルバの材料帳

[Run the probe](README.md) · [Pinned files](sources.tsv) · [Measurements](study.json)

**Working rule** — For every idea, name the part of the voice it can change and a sound that should survive the change. Only the first table feeds the direct resolver. The other experiments are available for controlled comparisons.

## Implemented paths / 今回つないだもの

| Source | Use here | Check |
|---|---|---|
| [草薙 / Hitofude](https://github.com/poidowl/tsukinami/blob/da8717310599c260a6c4ccd02331b1333f7075cf/hitofude.mjs) · [local port](../../../src/engines/hitofude.mjs) | Reuse mora times, devoicing, formant tracks, friction bands and phrase F0. | 「あした」の無声のシに音程を生やさない。 |
| [tokiko / KUDA](https://github.com/poidowl/tokiko/blob/324154ee0dfcb0a7df1f6b106ccd77cc9e2a720b/kuda.mjs) · [local port](../../../src/engines/kuda.mjs) | Project vowel areas onto the voiced grid with a new lossy tube approximation. | tract で動くのは有声28帯域だけ。 |
| [引越 main](https://github.com/poidowl/hikkoshiTTS/blob/8db024f2d9ac9b10cb6a23d492996bda78ec8837/src/hikkoshi.mjs) · [local port](../../../src/engines/hikkoshi.mjs) | Reuse the four weights for 5 ms release slots. Closure duration is a pressure proxy. | 母音列で破裂しない。促音で閉鎖が延びる。 |
| [引越 jet-attention experiment](https://github.com/poidowl/hikkoshiTTS/blob/51de402682ebfa825da53581ced051c8b0dcc907/src/hikkoshi.mjs) | Adapt phase-distance softmax to time for the optional single route. The key and time mapping are new. | move と single は同じ /p t k/ の配分量を使う。/ts ch/ の短い成分を残す。 |
| [春子 / 小春](../../../src/engines/haruko.mjs) | Reuse the small reading lexicon. Try a new signed pitch transient over 24 ms after selected consonants. | onset を切っても空気と母音の帯域値は不変。 |
| [Astra Solo 02](../talk-mc/solo02/README.md) | Adapt spectral lobes to moving targets. Spend breath during a phrase, recover at a pause. | 息の消費で音圧と音程が落ち、休止で回復。自動の息継ぎ挿入は未実装。 |
| [KOE1](../../koe/README.md) · [Carbon](../../../src/engines/carbon_koe.mjs) · [Astra](../astra.py) | Same score, three independent playback checks. | 10 ms・52 B の枠と長さを確認。Carbon の末尾には余韻がある。 |

## Experiments to preserve / 引き出しに残すもの

| Family | Transferable idea | Next controlled comparison |
|---|---|---|
| [tokiko variants](https://github.com/poidowl/tokiko/tree/42486fd7618886e281fee29be464e2b2d5146a3a) · [nama](https://github.com/poidowl/tokiko/tree/34bc0821224be9b918984c305414bc3276242d5f) · [Rust](https://github.com/poidowl/tokiko/tree/c4cd863137dec7b94d2509135a3baf5bb9022cba/src) | Carbon, Neon, Astra, clear, resonance, hibiki, hybrid and turbo branches separate voice presets, dispersion and cost. | 「さしすせそ」の芯と高域を別に比較。読みと音程は固定し、Rust 移植前に帯域値を保存。 |
| [月並 / 天邪鬼](https://github.com/poidowl/tsukinami/tree/f216340a3315d6d3a94fe19602a935ed49623bab) | kotoba, accent and carve separate articulation from subtractive noise shaping. | 「まんべつはな」で、空気を足す場合と削る場合を同じ破裂時刻で比較。 |
| [Pause and breath](https://github.com/poidowl/tsukinami/tree/9cc0865a45557775700546bb45d7cf94f0072964) · [Hibiki](https://github.com/poidowl/tsukinami/tree/30d893851f9903669142c9a77f3c1b4fe65aadb6) | Separate rest timing, vowel motion, noise and consonant onset. Choir and singing variants give long-vowel controls. | 長母音、連続する無声子音、句読点なしの長文を別々に評価。 |
| [Hodoki](https://github.com/poidowl/tsukinami/tree/8948f69f817337bd87a5da8be0efae10da36fa9d) · [Kiku](https://github.com/poidowl/tsukinami/tree/473cb64219c934aff975428fb8dd31b32cf8a0b6) · [Axis](https://github.com/poidowl/tsukinami/tree/b7c9190b9999eb1dfff52bb431301b53bedbab18) | Use inverse measurements, Itako and recognition probes offline. The local MIMI burst test has a separate purpose. | 「何と言ったか」と「どこが耳に刺さったか」を別々に採点。 |
| [Yata](https://github.com/poidowl/yata/tree/e5dc4ce15a829ac16768fc7ffc7fbd854375e2b8/src) · [local mirror bridge](../../../src/yata_ear_bridge.mjs) | Keep counterexamples and unobserved tests. F79–F93 here are proposed LABO labels for T11–T25. | 合成の警報数だけで採否を決めない。無音化や過剰な丸めも確認。 |
| [Chimera](../../../src/engines/chimera01.mjs) · [Trajectory](../trajectory/README.md) · [Meta](../../koe-meta/README.md) · [Script](../../koe-script/README.md) | Keep hybrid synthesis, motion, user axes and inverse air tracing as independent baselines. | 動作の開始と終端を固定して、途中の配分と時間だけを交換。 |
| [Live Rust integration](https://github.com/poidowl/Nice_boat_period/tree/ce468d17605772c88cbc9936ac57218d70f40972/mini_bunshinkyoku/src/kuda) | Link only. Role selection, special utterances and breath are integration concerns. | 司会、漫才、伏せ声を混同しない。配信への変更は含まない。 |

## Source boundaries / 収集範囲

The catalog selects source and probe files across public branch tips in four MIT repositories. It retains one location per distinct Git blob within each repository, preferring main. A branch missing from the list may share those files. Group labels are search hints. Some snapshots contain only a file changed on that branch. They are reading material, with no guarantee of standalone execution.

The optional collector verifies the selected files and each MIT notice by Git blob ID. It never imports the collected files. The resolver runs with this lab's own modules. Recordings, model weights, large dictionaries, services, web demos, most test infrastructure and generated assets are outside the collector. No permission to redistribute unrelated assets is inferred from a source license. Retain each source's notice if reusing it.

各ファイルの当時の場所は GitHub の poidowl / repo / blob / commit / path で引ける。ブランチ名は収集時のメモ。発声実装、認識器、診断器を別々に数えること。220点はファイルの版数で、声やエンジンの数を表さない。
