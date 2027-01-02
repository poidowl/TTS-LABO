# ブランチ棚卸し / Branch inventory（2027-01-02）

読み取り専用の監査。削除・改名・タグ作成はしていない。
対象は `poidowl/TTS-LABO` と `poidowl/genesis` のリモート先端。日時は JST。表の SHA は 2027-01-02 時点の記録で、その後に動いた枝の現在先端ではない。
棚卸し時点の作業枝は既存棟ではないので表から外した。その後 `cursor/update-research-map-cd0f` は `main` に、`cursor/dm-langs-ja-cd0f` は `Neon` に合流済み。

## 数え方

- TTS-LABO: **102** 本（指示書の 101 本ではない）
- genesis: **13** 本（指示書の 13 本と一致）
- 合計: **115** 本（指示書の 114 本ではない）
- 仮区分 TTS-LABO: S 6 / A 42 / B 28 / 指示書未記載 U 26
- 仮区分 genesis: S 2 / A 6 / B 1 / 指示書未記載 U 4
- 「未統合」は、仮の正本に含まれないコミット数（`git rev-list --count <canonical>..<branch>`）。
- `main` は正面パンフレットなので、実験枝の大半は `main` に対して未統合になる。A 判定の正本は棟ごとに置いた。

## 仮の正本

| 枝の系統 | 正本 |
|---|---|
| 区分 S | その枝自身 |
| `Neon*` / `Neon-dm-restart` / TTS-LABO `operators` | `Neon` |
| `mimi` と `carbon/mimi-r*` | `mimi` |
| `docs/paper-ears*` | `docs/paper-ears-kansai-pitch` |
| その他の TTS-LABO | `main` |
| genesis の非 S | genesis `main` |

`Neon-dm-restart` は `Neon` の祖先で、未統合 0。指示書はこちらを DM 本流としたが、実測の本流先端は `Neon` `48dc2b0`。
`docs/paper-ears` には現行図書館に無いコミットが 1 本ある（`5ae21f9` Serra and Smith 1990）。
`core` `23c63af` の `src/unified_gate.mjs` は `main` / `Neon` / `mimi` の blob と一致しない。

## TTS-LABO

| 枝 | 先端 | 最終コミット (JST) | 仮区分 | 正本 | 未統合 | メモ |
|---|---|---|---|---|---:|---|
| `AKINA` | `b074133` | 2026-12-28 00:10 JST | A | `main` | 95 | Merge pull request #59 from poidowl/fix/q-rise-akina |
| `Astra` | `6b35960` | 2026-12-24 12:47 JST | U | `main` | 34 | not named in directive S/A/B lists |
| `Astra-ear-stability` | `7f79fc5` | 2026-12-19 16:42 JST | U | `main` | 47 | not named in directive S/A/B lists |
| `Astra-long-panel-07` | `ef61dea` | 2026-12-22 14:08 JST | U | `main` | 149 | not named in directive S/A/B lists |
| `Astra-resolver` | `dcb220f` | 2026-12-13 01:45 JST | U | `main` | 1 | not named in directive S/A/B lists |
| `astra/akina-coherence` | `a48e711` | 2026-12-23 12:28 JST | A | `main` | 87 | 音高から雑音を独立させた #45 に重ね合わせの補正を統合し、司会の5成分の独立性を検証 |
| `astra/akina-mora-clock` | `a3243cb` | 2026-12-23 17:45 JST | B | `main` | 91 | directive lists as both fix/* A and Phase 2 B; classed B pending extraction |
| `astra/akina-score` | `972cb7e` | 2026-12-23 08:13 JST | A | `main` | 104 | 比較実験もAKINAの指示で有声・無声と範囲を決定し、Python側の重複規則を取り除く |
| `astra/akina-uap` | `427678a` | 2026-12-23 08:03 JST | A | `main` | 80 | AKINAの範囲制限後、量子化前の指示を研究側から直接参照できるようにする |
| `astra/announcer-coherence` | `4b92b91` | 2026-12-23 12:28 JST | U | `main` | 112 | not named in directive S/A/B lists |
| `astra/de-fs01-mc` | `1a2254d` | 2026-12-29 14:26 JST | B | `main` | 166 | Genesis: add rule-only German compound reading and speech through shared FS01 |
| `astra/english` | `6c43e38` | 2026-12-31 21:04 JST | B | `main` | 211 | Measure English coarticulation gains, regressions and separate contributions ... |
| `astra/fs01-onset-context` | `ca2733d` | 2026-12-23 16:25 JST | U | `main` | 119 | not named in directive S/A/B lists |
| `astra/genesis-graduation` | `2426338` | 2026-12-20 19:04 JST | A | `main` | 72 | Genesis · GRADUATION.md |
| `astra/genesis-heritage` | `1ad7571` | 2026-12-20 14:55 JST | A | `main` | 62 | Explain historical studies, local ASR and experimental limits |
| `astra/genesis-on-air` | `43ffe51` | 2026-12-20 14:44 JST | A | `main` | 56 | Check station PCM and reject malformed inputs |
| `astra/genesis-parallel` | `4d4c4a8` | 2026-12-20 14:12 JST | A | `main` | 36 | Genesis parallel lab: genesis/README.md |
| `astra/genesis-small-steps` | `4403c68` | 2026-12-20 15:23 JST | A | `main` | 61 | Trace independent 0.5 dB Genesis trials · SMALL_STEPS.md |
| `astra/genesis-solo02` | `6fe3041` | 2026-12-20 21:06 JST | A | `main` | 77 | Genesis Solo 02 · SOLO02.md |
| `astra/mc-accent-plan` | `696ad2f` | 2026-12-23 17:46 JST | B | `main` | 122 | AKINA本体の拍指定を固定リビジョンから同期 |
| `astra/night-lab` | `2853e29` | 2026-12-20 14:00 JST | U | `main` | 0 | not named in directive S/A/B lists |
| `astra/nukumi-institute` | `321bc8c` | 2026-12-20 14:23 JST | B | `main` | 45 | Nukumi independent studies: README.md |
| `astra/nukumi-sieve` | `8ccc542` | 2026-12-20 14:34 JST | B | `main` | 50 | Nukumi voice sieve: README.md |
| `astra/whisperx-koe-ja` | `4187f0c` | 2026-12-20 13:49 JST | U | `main` | 0 | not named in directive S/A/B lists |
| `Carbon` | `b4f05e5` | 2026-12-31 17:00 JST | U | `main` | 35 | not named in directive S/A/B lists |
| `carbon/aierutan-continuous-physics` | `9d4195d` | 2026-12-31 19:53 JST | B | `main` | 151 | Add continuous upstream vocal-tract physics to live annotated Genesis FS01 |
| `carbon/manzai-duo-genesis` | `481c980` | 2026-12-29 15:23 JST | B | `main` | 174 | feat(manzai): Genesis duo FS01 throat upgrade and blind 5-noeme discovery |
| `carbon/mimi-r20-neural-slayer` | `8960d9a` | 2026-12-31 12:51 JST | A | `mimi` | 0 | feat(mimi_asr): add Segment-level Boosted-MMI discriminative training to R20 ... |
| `carbon/mimi-r21-fs01-slayer` | `85c7318` | 2026-12-31 16:12 JST | A | `mimi` | 0 | feat(mimi-r21.2): full-corpus 13.6h pure-DSP multi-speaker scaling, forced al... |
| `carbon/mimi-r22-heavyweight-slayer` | `212d1d7` | 2026-12-31 18:35 JST | A | `mimi` | 0 | feat(mimi): MIMI R22 heavyweight unified continuous pure-DSP recognizer (1.40... |
| `carbon/second-expedition` | `2058232` | 2026-12-29 12:58 JST | U | `main` | 173 | not named in directive S/A/B lists |
| `core` | `23c63af` | 2026-12-20 16:58 JST | S | `core` | 0 | feat(ear): add H30-v1 1D spectral apparition / haunted-voice ear & 13th 24kHz... |
| `demo/genesis-eval` | `bac221e` | 2026-12-24 16:40 JST | B | `main` | 0 | Use pinned public tokiko Neon synthesis as the Genesis FS01 listening example |
| `demo/genesis-three` | `0acf1b1` | 2026-12-24 17:33 JST | B | `main` | 0 | Publish the reviewed three-language Genesis listening example only |
| `demo/linedance-x-card-polish` | `782eea1` | 2026-12-16 18:30 JST | B | `main` | 0 | Polish Line Dance Player Card for first-time listeners |
| `demo/linedance-x-player-card` | `30d5229` | 2026-12-16 18:12 JST | B | `main` | 0 | Add a compact Player Card for Line Dance |
| `docs/lab-front-door` | `6909d14` | 2026-12-14 20:31 JST | A | `main` | 0 | docs: put KOE1, Summit and listening experiments at the front door |
| `docs/line-dance-front-demo` | `a4f10fa` | 2026-12-16 15:32 JST | U | `main` | 0 | not named in directive S/A/B lists |
| `docs/paper-ears` | `5ae21f9` | 2026-12-17 07:22 JST | A | `docs/paper-ears-kansai-pitch` | 1 | older Paper Ears tip; current library is docs/paper-ears-kansai-pitch |
| `docs/paper-ears-kansai-pitch` | `4a8a266` | 2027-01-02 10:15 JST | S | `docs/paper-ears-kansai-pitch` | 0 | docs: add HNM listening study, speaking-style F0 and multilingual tiny recogn... |
| `docs/paper-ears-listening-notes` | `ee8d309` | 2026-12-16 08:23 JST | A | `docs/paper-ears-kansai-pitch` | 0 | docs: add six title-first Paper Ears references |
| `docs/research-neighboring-fields` | `d13ac5b` | 2026-12-14 17:54 JST | U | `main` | 1 | not named in directive S/A/B lists |
| `docs/short-readme` | `02388db` | 2026-12-14 20:57 JST | A | `main` | 0 | docs: shorten the TTS-LABO landing page to voice files and listening |
| `feat/english-uap` | `c856ae9` | 2026-12-24 17:37 JST | B | `main` | 146 | Prototype English FS01 with shared U/A/P voice cues and existing English prosody |
| `feat/magical-mirai-front-stage` | `731fe52` | 2026-12-14 20:37 JST | B | `main` | 1 | Put live Summit Magical Mirai synthesis on the TTS-LABO front page |
| `feat/summit-bake-front-stage` | `d206109` | 2026-12-14 21:01 JST | B | `main` | 0 | Put the exact Summit Bake 02 engine behind the README’s first listen |
| `feat/summit-bake-kanji-demo` | `f6cf392` | 2026-12-14 21:43 JST | B | `main` | 0 | Display the resolved reading and play long pasted text in Summit Bake |
| `feat/summit-bake-pages-home` | `305d887` | 2026-12-14 21:09 JST | B | `main` | 0 | Serve Summit Bake 02 on the Pages homepage and preserve the old workbench |
| `fix/a-neon-pairs-58a303d` | `cb494c8` | 2026-12-23 10:44 JST | A | `main` | 82 | Neonのかな表に局の埋め込み版と同じ22組を追加 |
| `fix/a-neon-rise-1f06f98` | `fb1a44e` | 2026-12-23 14:48 JST | A | `main` | 89 | ぬくみの「！？」で疑問の抑揚が消えないようにする |
| `fix/akina-f0-isolation-95de50f` | `eac225f` | 2026-12-23 11:27 JST | A | `main` | 108 | Remove utterance-wide DM02 retuning and its fixed contour |
| `fix/carbon-ci-and-eval-gate` | `c7bdd7b` | 2026-12-27 08:02 JST | A | `main` | 34 | Carbon: add GitHub Actions CI workflow (kai #1197) |
| `fix/dm02-explicit-readings` | `8ace283` | 2026-12-22 13:07 JST | A | `main` | 151 | Keep DM02 resolver within the existing 250-line contract |
| `fix/dm02-independent-source` | `5cb2904` | 2026-12-23 12:16 JST | A | `main` | 85 | Keep fitted AKINA instructions and isolate only DM02 rendering |
| `fix/dm02-symbolic-station` | `1241c86` | 2026-12-23 12:18 JST | A | `main` | 110 | Use the fitted DM02 rules with the isolated renderer from AKINA 5cb2904 |
| `fix/fs01-buzz-live` | `fb9d55b` | 2026-12-23 15:35 JST | A | `main` | 117 | Route station FS01 and its clock probe through the connected renderer, keepin... |
| `fix/g-neon-pairs-7ba0c7a` | `cf2e0c9` | 2026-12-23 10:45 JST | A | `main` | 106 | ぬくみ AKINA/DM02で小書きかな22組の発話拒否を解消 |
| `fix/g-neon-rise-d8ef1eb` | `1c92218` | 2026-12-23 14:49 JST | A | `main` | 114 | 局のDM02・FS01で「！？」の疑問抑揚を保つ |
| `fix/guard-linedance-pages` | `df1eb73` | 2026-12-16 15:08 JST | A | `main` | 0 | ci: allow only the two published Line Dance page files |
| `fix/mc-english-lexicon` | `c6d75d9` | 2026-12-31 15:22 JST | B | `main` | 147 | directive lists as both fix/* A and Phase 2 B; classed B pending extraction |
| `fix/q-rise-akina` | `e2c7605` | 2026-12-28 00:07 JST | A | `main` | 94 | Honor interrogative boundaries after learned mora pitch |
| `fix/q-rise-genesis` | `9e1b29b` | 2026-12-28 00:07 JST | A | `main` | 134 | Sync question contours from AKINA e2c7605 |
| `fix/summit-bake-parenthetical-kana` | `5a3b98f` | 2026-12-14 22:49 JST | A | `main` | 0 | Allow spoken parentheticals in the Summit Bake browser demo |
| `Genesis` | `7ca1e50` | 2026-12-31 19:59 JST | U | `main` | 153 | not named in directive S/A/B lists |
| `Genesis-ca` | `71e9f02` | 2026-12-25 08:33 JST | B | `main` | 160 | genesis/catalan v9.8: memScale 0.20 on br/n+ll and -10.5 dB tap on b/d/f/g/k+... |
| `Genesis-es` | `ad3432d` | 2026-12-24 09:11 JST | B | `main` | 126 | Add Spanish (Latin American seseo) G2P front end and CLI for Genesis |
| `global` | `95a094b` | 2026-12-25 08:33 JST | U | `main` | 165 | not named in directive S/A/B lists |
| `grok` | `2ed021d` | 2026-12-13 21:56 JST | U | `main` | 2 | not named in directive S/A/B lists |
| `hanabi` | `3b06e46` | 2026-12-16 10:47 JST | U | `main` | 33 | not named in directive S/A/B lists |
| `Helium` | `0b1a58b` | 2026-12-20 17:28 JST | U | `main` | 43 | not named in directive S/A/B lists |
| `ideas` | `bc07239` | 2026-12-17 12:00 JST | U | `main` | 21 | not named in directive S/A/B lists |
| `LIVE` | `d28269f` | 2026-12-18 11:57 JST | B | `LIVE` | 0 | directive omitted LIVE; live code, distinct from LIVE_MACHINE |
| `LIVE_MACHINE` | `9f79e63` | 2027-01-02 11:07 JST | S | `LIVE_MACHINE` | 0 | [machine-status][automated] host results (m6/galleria) |
| `main` | `03c4477` | 2026-12-25 12:33 JST | S | `main` | 0 | docs: point newcomers to poidowl/genesis two-command quickstart |
| `math/akina-joins` | `4aa59de` | 2026-12-20 18:02 JST | A | `main` | 76 | AKINA · akina_algebra.test.mjs |
| `math/algebra` | `342e59e` | 2026-12-21 00:15 JST | A | `main` | 157 | Merge pull request #37 from poidowl/math/ports-03 |
| `math/lag` | `645500f` | 2026-12-20 18:18 JST | A | `main` | 149 | Keep vocal algebra lag experiment under concepts |
| `math/ports-03` | `d65c196` | 2026-12-21 00:15 JST | A | `main` | 156 | Move ports research under concepts/vocal-algebra |
| `mimi` | `212d1d7` | 2026-12-31 18:35 JST | S | `mimi` | 0 | feat(mimi): MIMI R22 heavyweight unified continuous pure-DSP recognizer (1.40... |
| `Neon` | `48dc2b0` | 2027-01-02 11:43 JST | S | `Neon` | 0 | Merge pull request #70 from poidowl/cursor/dm-langs-ja-cd0f |
| `Neon-dm-restart` | `bc3b728` | 2026-12-31 21:01 JST | A | `Neon` | 0 | fully contained in Neon; directive treated bc3b728 as DM mainline |
| `Neon-dm02-dm08` | `9253889` | 2026-12-21 16:18 JST | A | `Neon` | 0 | Eliminate DM02 detached HF noise and restore acoustic cohesion |
| `Neon-dm02-m2wip` | `6c63e00` | 2026-12-21 02:05 JST | A | `Neon` | 0 | Complete DM02 M2 causal/sobriety fixes and M3 zero-EQ Tokyo resolver |
| `noise` | `7bd5e2c` | 2026-12-15 19:28 JST | U | `main` | 2 | not named in directive S/A/B lists |
| `operators` | `d0adf75` | 2026-12-27 15:30 JST | A | `Neon` | 155 | feat(genesis): ship 2.8.2-operators — multivariable interval-dual chain rule,... |
| `proof` | `99cbff7` | 2026-12-23 08:51 JST | U | `main` | 6 | not named in directive S/A/B lists |
| `research/astra-ca-clarity` | `2614f95` | 2026-12-25 03:12 JST | B | `main` | 158 | Catalan: isolate opt-in FS01 sibilant placement and short tap closure |
| `research/astra-catalan-dialects` | `905a9e3` | 2026-12-25 03:47 JST | B | `main` | 160 | Genesis: audit Catalan proxy contacts and fill one missing stop law offline |
| `research/gate-physical` | `db08b9d` | 2027-01-02 00:02 JST | U | `main` | 173 | not named in directive S/A/B lists |
| `research/shared-voice-01` | `af5a1b2` | 2026-12-24 18:04 JST | U | `main` | 147 | not named in directive S/A/B lists |
| `station/de-kerstin` | `445b0b7` | 2026-12-29 15:50 JST | B | `main` | 143 | Learn German phone timing and dynamics from aligned CC0 Kerstin originals |
| `station/en-de-resonance` | `25695d1` | 2026-12-29 15:31 JST | B | `main` | 141 | Carry vowel resonance into FS01 English and German MC titles |
| `station/en-dictionary` | `2fe0379` | 2026-12-29 18:26 JST | B | `main` | 145 | Plan exact English lexicon hits in ordinary Japanese MC speech |
| `station/title-fs01` | `60d3d1c` | 2026-12-29 14:31 JST | U | `main` | 139 | not named in directive S/A/B lists |
| `station/yamato-contours` | `de6b1bc` | 2026-12-31 17:17 JST | B | `main` | 149 | Let YAMATO distinguish handoffs, suspended thoughts and final ellipses in liv... |
| `study/fs01-buzz-connected` | `f24c600` | 2026-12-23 15:33 JST | A | `main` | 116 | Add opt-in FS01 harmonic interpolation renderer and synthetic regression checks |
| `study/fs01-same-plan` | `18f5067` | 2026-12-23 13:36 JST | A | `main` | 114 | Genesis: 同一発声計画のDM02・FS01比較とH1検出の対照実験を記録 |
| `study/mc-voice-residual` | `f481146` | 2026-12-29 15:25 JST | A | `main` | 141 | Study vowel resonance independently of EN/DE station title planning |
| `Summit` | `1cc8532` | 2026-12-15 14:56 JST | U | `main` | 0 | not named in directive S/A/B lists |
| `summit-formal` | `87f0ea5` | 2026-12-14 20:15 JST | U | `main` | 0 | not named in directive S/A/B lists |
| `tool` | `4a5e1ba` | 2026-12-23 15:58 JST | U | `main` | 2 | not named in directive S/A/B lists |
| `TTS` | `ba9c270` | 2026-12-28 15:08 JST | B | `main` | 172 | feat(tts): read the first beat after 100,000 taps and show why two rests eras... |

## genesis

| 枝 | 先端 | 最終コミット (JST) | 仮区分 | 正本 | 未統合 | メモ |
|---|---|---|---|---|---:|---|
| `astra/bloody-voice-controls` | `0c7f422` | 2026-12-27 03:10 JST | U | `main` | 4 | not named in directive S/A/B lists |
| `astra/independent-english-g2p` | `fd7eed2` | 2026-12-29 08:39 JST | B | `main` | 0 | Ship the reader with the MIT notice and test the CLI and packed entry points |
| `astra/mimi-asr` | `b984fba` | 2026-12-29 18:29 JST | U | `main` | 6 | not named in directive S/A/B lists |
| `astra/mimi-import` | `b7d4de9` | 2026-12-29 09:31 JST | A | `main` | 0 | Adapt editable voice laws offline from unlabeled Japanese WAVs via MIMI |
| `astra/mora-contours` | `f6bfeb2` | 2026-12-29 21:52 JST | U | `main` | 1 | not named in directive S/A/B lists |
| `astra/pack-mimi` | `ebb086e` | 2026-12-29 14:27 JST | A | `main` | 0 | Include optional Japanese MIMI in standalone packs and exercise importer in n... |
| `astra/standalone-bilingual` | `1835eed` | 2026-12-29 09:18 JST | U | `main` | 0 | not named in directive S/A/B lists |
| `fix/q-rise-dist` | `0e2dc19` | 2026-12-28 00:08 JST | A | `main` | 0 | Use AKINA e2c7605 for voiced question endings |
| `fix/q-rise-pages` | `4f5e291` | 2026-12-28 00:09 JST | A | `main` | 11 | Use AKINA e2c7605 question control in the shared demo planner |
| `gh-pages` | `93c7533` | 2026-12-28 00:10 JST | S | `gh-pages` | 0 | Merge pull request #2 from poidowl/fix/q-rise-pages |
| `main` | `ae57c5b` | 2026-12-31 16:56 JST | S | `main` | 0 | Merge pull request #7 from poidowl/refactor/slim-genesis |
| `operators` | `42cb06d` | 2026-12-27 15:31 JST | A | `main` | 0 | feat: Genesis 2.8.2-operators — multivariable interval-dual chain rule, Tarja... |
| `refactor/slim-genesis` | `16d86f7` | 2026-12-31 16:49 JST | A | `main` | 0 | merged into genesis main as ae57c5b; tip 16d86f7 is ancestor of main |

## 指示書との主な食い違い

- 枝数は 102 + 13 = 115。
- DM 本流の先端は `Neon-dm-restart` `bc3b728` ではなく `Neon` `48dc2b0`。コードの `DM_RANK` は今も `DM06`。再開ゲート名は `DM10 → DM06`、入口コメントは `DM01` カウントダウン。後続は Crystal-H1 `DM12`、hiss 修正、日本語 `langs` 受け皿。
- `PAPER-EARS.md` はリポジトリ直下ではなく `concepts/astra/PAPER-EARS.md`。先端のリンク付き文献行 692、ラボフック 635。
- genesis の slim SHA `16d86f7` は実在し、`main` `ae57c5b` の祖先。`main` 先端そのものではない。差分は 35 files, +2959 / −8986（純減 6027 行）。現行 `main` の `npm test` は 28/28。
- MIMI R22 の JSUT held-out 13.30% と FLEURS FEMALE 21.81% は R22 README にある。FLEURS 全体は 34.64%。整列誤差 0.46 ms は R22 README から見つからなかった。
- Unified Gate の現行 blob は `main` にあり、`core` の版とは違う。

