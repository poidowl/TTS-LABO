# archive/2027-01 タグ台帳（未実行）

作成日: 2027-01-02。表の SHA は同日時点の記録。この台帳のコマンドは検証用の手順であり、この作業では実行していない。
タグ作成、ブランチ削除、force push はオーナー承認後に限る。

各行の確認:
1. 先端 SHA が下表と一致すること。
2. `git rev-list --count <canonical>..<sha>` が下表の未統合数と一致すること。
3. 未統合が 0 でも、タグを打つまで枝参照を消さないこと。
4. 未統合が 1 以上なら、そのコミットは正本に無い。タグなしで枝を消すと失われる。

区分 A の本数: **48**（TTS-LABO 42 + genesis 6）。
正本に全部含まれる A: **16**。正本に無いコミットが残る A: **32**。

| repo | branch | SHA | canonical | unmerged | tag |
|---|---|---|---|---:|---|
| TTS-LABO | `AKINA` | `b07413365fc7449cb9b460a843b41d5ecb6c7ead` | `main` | 95 | `archive/2027-01/AKINA` |
| TTS-LABO | `astra/akina-coherence` | `a48e7113a32146fa328d1ae10f274dd071e05624` | `main` | 87 | `archive/2027-01/astra/akina-coherence` |
| TTS-LABO | `astra/akina-score` | `972cb7ea77985966ded8bd5a2d9d5956ac8de44e` | `main` | 104 | `archive/2027-01/astra/akina-score` |
| TTS-LABO | `astra/akina-uap` | `427678a91eef5b85a2066f31152ec4e3c2f316c1` | `main` | 80 | `archive/2027-01/astra/akina-uap` |
| TTS-LABO | `astra/genesis-graduation` | `2426338f42283759c197052d993a0a599e1b01b6` | `main` | 72 | `archive/2027-01/astra/genesis-graduation` |
| TTS-LABO | `astra/genesis-heritage` | `1ad7571f8ac7f7e70556795620be4a59ee398d58` | `main` | 62 | `archive/2027-01/astra/genesis-heritage` |
| TTS-LABO | `astra/genesis-on-air` | `43ffe5148a36db81f64270ef1cc2ebd6e6b5c052` | `main` | 56 | `archive/2027-01/astra/genesis-on-air` |
| TTS-LABO | `astra/genesis-parallel` | `4d4c4a897828f38ef4899832158177f66a43a014` | `main` | 36 | `archive/2027-01/astra/genesis-parallel` |
| TTS-LABO | `astra/genesis-small-steps` | `4403c681756eb48e8911f3f16c234dbe7ddcf8c2` | `main` | 61 | `archive/2027-01/astra/genesis-small-steps` |
| TTS-LABO | `astra/genesis-solo02` | `6fe3041d809c0c50e3cf32370189490a7cecc220` | `main` | 77 | `archive/2027-01/astra/genesis-solo02` |
| TTS-LABO | `carbon/mimi-r20-neural-slayer` | `8960d9a01dd91cfa19178a8f6f7f0dcb174c3fe6` | `mimi` | 0 | `archive/2027-01/carbon/mimi-r20-neural-slayer` |
| TTS-LABO | `carbon/mimi-r21-fs01-slayer` | `85c731835f405ff27e22631f8abc9d7d01f627a8` | `mimi` | 0 | `archive/2027-01/carbon/mimi-r21-fs01-slayer` |
| TTS-LABO | `carbon/mimi-r22-heavyweight-slayer` | `212d1d75bdf708ae48fe3fb75da5d3c7c8165c97` | `mimi` | 0 | `archive/2027-01/carbon/mimi-r22-heavyweight-slayer` |
| TTS-LABO | `docs/lab-front-door` | `6909d14f3b2ffd0a60771b3322b9d46a577661e6` | `main` | 0 | `archive/2027-01/docs/lab-front-door` |
| TTS-LABO | `docs/paper-ears` | `5ae21f99ad1ee56902a2e10ce8908fe082114c79` | `docs/paper-ears-kansai-pitch` | 1 | `archive/2027-01/docs/paper-ears` |
| TTS-LABO | `docs/paper-ears-listening-notes` | `ee8d309f49f88c527c5796c7060f90338f69656a` | `docs/paper-ears-kansai-pitch` | 0 | `archive/2027-01/docs/paper-ears-listening-notes` |
| TTS-LABO | `docs/short-readme` | `02388db2ead89c43e84298e72ecf1c9cae8634ab` | `main` | 0 | `archive/2027-01/docs/short-readme` |
| TTS-LABO | `fix/a-neon-pairs-58a303d` | `cb494c84192f3ae547a53edfddd334945f6b8156` | `main` | 82 | `archive/2027-01/fix/a-neon-pairs-58a303d` |
| TTS-LABO | `fix/a-neon-rise-1f06f98` | `fb1a44e610ede2f976ae17cf777bdc2e9de73a29` | `main` | 89 | `archive/2027-01/fix/a-neon-rise-1f06f98` |
| TTS-LABO | `fix/akina-f0-isolation-95de50f` | `eac225f4affc5b5368cfa609a2cb81ccb4319363` | `main` | 108 | `archive/2027-01/fix/akina-f0-isolation-95de50f` |
| TTS-LABO | `fix/carbon-ci-and-eval-gate` | `c7bdd7ba80b79273fbba5e161d0fe13a16febeb5` | `main` | 34 | `archive/2027-01/fix/carbon-ci-and-eval-gate` |
| TTS-LABO | `fix/dm02-explicit-readings` | `8ace283f1fb8de5711ac9d2e18a84c20317d2a45` | `main` | 151 | `archive/2027-01/fix/dm02-explicit-readings` |
| TTS-LABO | `fix/dm02-independent-source` | `5cb2904d45589b77cec3c609be79f3fcd7e4d647` | `main` | 85 | `archive/2027-01/fix/dm02-independent-source` |
| TTS-LABO | `fix/dm02-symbolic-station` | `1241c86be761411dfc222dfc37caf9a448bbc4a1` | `main` | 110 | `archive/2027-01/fix/dm02-symbolic-station` |
| TTS-LABO | `fix/fs01-buzz-live` | `fb9d55b51c4360775c83735eb703baa11b92df0d` | `main` | 117 | `archive/2027-01/fix/fs01-buzz-live` |
| TTS-LABO | `fix/g-neon-pairs-7ba0c7a` | `cf2e0c9193d6f82c5ccc3656da23ee0094d2a45d` | `main` | 106 | `archive/2027-01/fix/g-neon-pairs-7ba0c7a` |
| TTS-LABO | `fix/g-neon-rise-d8ef1eb` | `1c9221850b02db63ed09679cd944cfce39f55421` | `main` | 114 | `archive/2027-01/fix/g-neon-rise-d8ef1eb` |
| TTS-LABO | `fix/guard-linedance-pages` | `df1eb739244f1822e48ffb46f04f71dc29d433e1` | `main` | 0 | `archive/2027-01/fix/guard-linedance-pages` |
| TTS-LABO | `fix/q-rise-akina` | `e2c760569c214eb1181cdc3a2dc0176a020de7b0` | `main` | 94 | `archive/2027-01/fix/q-rise-akina` |
| TTS-LABO | `fix/q-rise-genesis` | `9e1b29b78f47d5f51a2abf565c779f50b296b0ed` | `main` | 134 | `archive/2027-01/fix/q-rise-genesis` |
| TTS-LABO | `fix/summit-bake-parenthetical-kana` | `5a3b98fa4f0ddd081f54e69d2a441ee6403c340e` | `main` | 0 | `archive/2027-01/fix/summit-bake-parenthetical-kana` |
| TTS-LABO | `math/akina-joins` | `4aa59de31fc65ba3a3d98ddfd68f91454041177c` | `main` | 76 | `archive/2027-01/math/akina-joins` |
| TTS-LABO | `math/algebra` | `342e59e2ff4fe6a3ec79a6bf411dcdb27b008a11` | `main` | 157 | `archive/2027-01/math/algebra` |
| TTS-LABO | `math/lag` | `645500f94d10935cffcc13600c1c2280fe935040` | `main` | 149 | `archive/2027-01/math/lag` |
| TTS-LABO | `math/ports-03` | `d65c196edf38a3bc8c9fb641f53b69fbfb1595f9` | `main` | 156 | `archive/2027-01/math/ports-03` |
| TTS-LABO | `Neon-dm-restart` | `bc3b7289bb62d28d76d9ad9b539fda2060828164` | `Neon` | 0 | `archive/2027-01/Neon-dm-restart` |
| TTS-LABO | `Neon-dm02-dm08` | `92538892e4d7e332a48365b65de636cae015405d` | `Neon` | 0 | `archive/2027-01/Neon-dm02-dm08` |
| TTS-LABO | `Neon-dm02-m2wip` | `6c63e003f582168f9bc3864d6a355b1dfda4d615` | `Neon` | 0 | `archive/2027-01/Neon-dm02-m2wip` |
| TTS-LABO | `operators` | `d0adf75a5a276511db3f034052641336cd891948` | `Neon` | 155 | `archive/2027-01/operators` |
| TTS-LABO | `study/fs01-buzz-connected` | `f24c6001a01d0af31611f87600503fcbd2f98610` | `main` | 116 | `archive/2027-01/study/fs01-buzz-connected` |
| TTS-LABO | `study/fs01-same-plan` | `18f5067dff6db556658622828f2137a96223bb25` | `main` | 114 | `archive/2027-01/study/fs01-same-plan` |
| TTS-LABO | `study/mc-voice-residual` | `f4811462bd14eb6b2b0160e0be396b49fe9acf16` | `main` | 141 | `archive/2027-01/study/mc-voice-residual` |
| genesis | `astra/mimi-import` | `b7d4de9c94519667df904fa9fa76ee76a98790bb` | `main` | 0 | `archive/2027-01/astra/mimi-import` |
| genesis | `astra/pack-mimi` | `ebb086ee5a6310748ac9e441d8b6c9bb231cb43b` | `main` | 0 | `archive/2027-01/astra/pack-mimi` |
| genesis | `fix/q-rise-dist` | `0e2dc19f95dafe11b60d86e31c99807ce171fb61` | `main` | 0 | `archive/2027-01/fix/q-rise-dist` |
| genesis | `fix/q-rise-pages` | `4f5e2916cae5a71b690aca739518653de5ef47f4` | `main` | 11 | `archive/2027-01/fix/q-rise-pages` |
| genesis | `operators` | `42cb06df75036c0f2017ea7c514dcca5b7cd0df0` | `main` | 0 | `archive/2027-01/operators` |
| genesis | `refactor/slim-genesis` | `16d86f73bc7c942815537af2dc74862bfe350e90` | `main` | 0 | `archive/2027-01/refactor/slim-genesis` |

## 検証済みコマンド（実行しない）

TTS-LABO:

```sh
# 実行前に先端が動いていないか確認する
test "$(git rev-parse origin/AKINA)" = b07413365fc7449cb9b460a843b41d5ecb6c7ead
test "$(git rev-list --count origin/main..b07413365fc7449cb9b460a843b41d5ecb6c7ead)" = 95
git tag archive/2027-01/AKINA b07413365fc7449cb9b460a843b41d5ecb6c7ead
test "$(git rev-parse archive/2027-01/AKINA)" = b07413365fc7449cb9b460a843b41d5ecb6c7ead
test "$(git rev-parse origin/astra/akina-coherence)" = a48e7113a32146fa328d1ae10f274dd071e05624
test "$(git rev-list --count origin/main..a48e7113a32146fa328d1ae10f274dd071e05624)" = 87
git tag archive/2027-01/astra/akina-coherence a48e7113a32146fa328d1ae10f274dd071e05624
test "$(git rev-parse archive/2027-01/astra/akina-coherence)" = a48e7113a32146fa328d1ae10f274dd071e05624
test "$(git rev-parse origin/astra/akina-score)" = 972cb7ea77985966ded8bd5a2d9d5956ac8de44e
test "$(git rev-list --count origin/main..972cb7ea77985966ded8bd5a2d9d5956ac8de44e)" = 104
git tag archive/2027-01/astra/akina-score 972cb7ea77985966ded8bd5a2d9d5956ac8de44e
test "$(git rev-parse archive/2027-01/astra/akina-score)" = 972cb7ea77985966ded8bd5a2d9d5956ac8de44e
test "$(git rev-parse origin/astra/akina-uap)" = 427678a91eef5b85a2066f31152ec4e3c2f316c1
test "$(git rev-list --count origin/main..427678a91eef5b85a2066f31152ec4e3c2f316c1)" = 80
git tag archive/2027-01/astra/akina-uap 427678a91eef5b85a2066f31152ec4e3c2f316c1
test "$(git rev-parse archive/2027-01/astra/akina-uap)" = 427678a91eef5b85a2066f31152ec4e3c2f316c1
test "$(git rev-parse origin/astra/genesis-graduation)" = 2426338f42283759c197052d993a0a599e1b01b6
test "$(git rev-list --count origin/main..2426338f42283759c197052d993a0a599e1b01b6)" = 72
git tag archive/2027-01/astra/genesis-graduation 2426338f42283759c197052d993a0a599e1b01b6
test "$(git rev-parse archive/2027-01/astra/genesis-graduation)" = 2426338f42283759c197052d993a0a599e1b01b6
test "$(git rev-parse origin/astra/genesis-heritage)" = 1ad7571f8ac7f7e70556795620be4a59ee398d58
test "$(git rev-list --count origin/main..1ad7571f8ac7f7e70556795620be4a59ee398d58)" = 62
git tag archive/2027-01/astra/genesis-heritage 1ad7571f8ac7f7e70556795620be4a59ee398d58
test "$(git rev-parse archive/2027-01/astra/genesis-heritage)" = 1ad7571f8ac7f7e70556795620be4a59ee398d58
test "$(git rev-parse origin/astra/genesis-on-air)" = 43ffe5148a36db81f64270ef1cc2ebd6e6b5c052
test "$(git rev-list --count origin/main..43ffe5148a36db81f64270ef1cc2ebd6e6b5c052)" = 56
git tag archive/2027-01/astra/genesis-on-air 43ffe5148a36db81f64270ef1cc2ebd6e6b5c052
test "$(git rev-parse archive/2027-01/astra/genesis-on-air)" = 43ffe5148a36db81f64270ef1cc2ebd6e6b5c052
test "$(git rev-parse origin/astra/genesis-parallel)" = 4d4c4a897828f38ef4899832158177f66a43a014
test "$(git rev-list --count origin/main..4d4c4a897828f38ef4899832158177f66a43a014)" = 36
git tag archive/2027-01/astra/genesis-parallel 4d4c4a897828f38ef4899832158177f66a43a014
test "$(git rev-parse archive/2027-01/astra/genesis-parallel)" = 4d4c4a897828f38ef4899832158177f66a43a014
test "$(git rev-parse origin/astra/genesis-small-steps)" = 4403c681756eb48e8911f3f16c234dbe7ddcf8c2
test "$(git rev-list --count origin/main..4403c681756eb48e8911f3f16c234dbe7ddcf8c2)" = 61
git tag archive/2027-01/astra/genesis-small-steps 4403c681756eb48e8911f3f16c234dbe7ddcf8c2
test "$(git rev-parse archive/2027-01/astra/genesis-small-steps)" = 4403c681756eb48e8911f3f16c234dbe7ddcf8c2
test "$(git rev-parse origin/astra/genesis-solo02)" = 6fe3041d809c0c50e3cf32370189490a7cecc220
test "$(git rev-list --count origin/main..6fe3041d809c0c50e3cf32370189490a7cecc220)" = 77
git tag archive/2027-01/astra/genesis-solo02 6fe3041d809c0c50e3cf32370189490a7cecc220
test "$(git rev-parse archive/2027-01/astra/genesis-solo02)" = 6fe3041d809c0c50e3cf32370189490a7cecc220
test "$(git rev-parse origin/carbon/mimi-r20-neural-slayer)" = 8960d9a01dd91cfa19178a8f6f7f0dcb174c3fe6
test "$(git rev-list --count origin/mimi..8960d9a01dd91cfa19178a8f6f7f0dcb174c3fe6)" = 0
git tag archive/2027-01/carbon/mimi-r20-neural-slayer 8960d9a01dd91cfa19178a8f6f7f0dcb174c3fe6
test "$(git rev-parse archive/2027-01/carbon/mimi-r20-neural-slayer)" = 8960d9a01dd91cfa19178a8f6f7f0dcb174c3fe6
test "$(git rev-parse origin/carbon/mimi-r21-fs01-slayer)" = 85c731835f405ff27e22631f8abc9d7d01f627a8
test "$(git rev-list --count origin/mimi..85c731835f405ff27e22631f8abc9d7d01f627a8)" = 0
git tag archive/2027-01/carbon/mimi-r21-fs01-slayer 85c731835f405ff27e22631f8abc9d7d01f627a8
test "$(git rev-parse archive/2027-01/carbon/mimi-r21-fs01-slayer)" = 85c731835f405ff27e22631f8abc9d7d01f627a8
test "$(git rev-parse origin/carbon/mimi-r22-heavyweight-slayer)" = 212d1d75bdf708ae48fe3fb75da5d3c7c8165c97
test "$(git rev-list --count origin/mimi..212d1d75bdf708ae48fe3fb75da5d3c7c8165c97)" = 0
git tag archive/2027-01/carbon/mimi-r22-heavyweight-slayer 212d1d75bdf708ae48fe3fb75da5d3c7c8165c97
test "$(git rev-parse archive/2027-01/carbon/mimi-r22-heavyweight-slayer)" = 212d1d75bdf708ae48fe3fb75da5d3c7c8165c97
test "$(git rev-parse origin/docs/lab-front-door)" = 6909d14f3b2ffd0a60771b3322b9d46a577661e6
test "$(git rev-list --count origin/main..6909d14f3b2ffd0a60771b3322b9d46a577661e6)" = 0
git tag archive/2027-01/docs/lab-front-door 6909d14f3b2ffd0a60771b3322b9d46a577661e6
test "$(git rev-parse archive/2027-01/docs/lab-front-door)" = 6909d14f3b2ffd0a60771b3322b9d46a577661e6
test "$(git rev-parse origin/docs/paper-ears)" = 5ae21f99ad1ee56902a2e10ce8908fe082114c79
test "$(git rev-list --count origin/docs/paper-ears-kansai-pitch..5ae21f99ad1ee56902a2e10ce8908fe082114c79)" = 1
git tag archive/2027-01/docs/paper-ears 5ae21f99ad1ee56902a2e10ce8908fe082114c79
test "$(git rev-parse archive/2027-01/docs/paper-ears)" = 5ae21f99ad1ee56902a2e10ce8908fe082114c79
test "$(git rev-parse origin/docs/paper-ears-listening-notes)" = ee8d309f49f88c527c5796c7060f90338f69656a
test "$(git rev-list --count origin/docs/paper-ears-kansai-pitch..ee8d309f49f88c527c5796c7060f90338f69656a)" = 0
git tag archive/2027-01/docs/paper-ears-listening-notes ee8d309f49f88c527c5796c7060f90338f69656a
test "$(git rev-parse archive/2027-01/docs/paper-ears-listening-notes)" = ee8d309f49f88c527c5796c7060f90338f69656a
test "$(git rev-parse origin/docs/short-readme)" = 02388db2ead89c43e84298e72ecf1c9cae8634ab
test "$(git rev-list --count origin/main..02388db2ead89c43e84298e72ecf1c9cae8634ab)" = 0
git tag archive/2027-01/docs/short-readme 02388db2ead89c43e84298e72ecf1c9cae8634ab
test "$(git rev-parse archive/2027-01/docs/short-readme)" = 02388db2ead89c43e84298e72ecf1c9cae8634ab
test "$(git rev-parse origin/fix/a-neon-pairs-58a303d)" = cb494c84192f3ae547a53edfddd334945f6b8156
test "$(git rev-list --count origin/main..cb494c84192f3ae547a53edfddd334945f6b8156)" = 82
git tag archive/2027-01/fix/a-neon-pairs-58a303d cb494c84192f3ae547a53edfddd334945f6b8156
test "$(git rev-parse archive/2027-01/fix/a-neon-pairs-58a303d)" = cb494c84192f3ae547a53edfddd334945f6b8156
test "$(git rev-parse origin/fix/a-neon-rise-1f06f98)" = fb1a44e610ede2f976ae17cf777bdc2e9de73a29
test "$(git rev-list --count origin/main..fb1a44e610ede2f976ae17cf777bdc2e9de73a29)" = 89
git tag archive/2027-01/fix/a-neon-rise-1f06f98 fb1a44e610ede2f976ae17cf777bdc2e9de73a29
test "$(git rev-parse archive/2027-01/fix/a-neon-rise-1f06f98)" = fb1a44e610ede2f976ae17cf777bdc2e9de73a29
test "$(git rev-parse origin/fix/akina-f0-isolation-95de50f)" = eac225f4affc5b5368cfa609a2cb81ccb4319363
test "$(git rev-list --count origin/main..eac225f4affc5b5368cfa609a2cb81ccb4319363)" = 108
git tag archive/2027-01/fix/akina-f0-isolation-95de50f eac225f4affc5b5368cfa609a2cb81ccb4319363
test "$(git rev-parse archive/2027-01/fix/akina-f0-isolation-95de50f)" = eac225f4affc5b5368cfa609a2cb81ccb4319363
test "$(git rev-parse origin/fix/carbon-ci-and-eval-gate)" = c7bdd7ba80b79273fbba5e161d0fe13a16febeb5
test "$(git rev-list --count origin/main..c7bdd7ba80b79273fbba5e161d0fe13a16febeb5)" = 34
git tag archive/2027-01/fix/carbon-ci-and-eval-gate c7bdd7ba80b79273fbba5e161d0fe13a16febeb5
test "$(git rev-parse archive/2027-01/fix/carbon-ci-and-eval-gate)" = c7bdd7ba80b79273fbba5e161d0fe13a16febeb5
test "$(git rev-parse origin/fix/dm02-explicit-readings)" = 8ace283f1fb8de5711ac9d2e18a84c20317d2a45
test "$(git rev-list --count origin/main..8ace283f1fb8de5711ac9d2e18a84c20317d2a45)" = 151
git tag archive/2027-01/fix/dm02-explicit-readings 8ace283f1fb8de5711ac9d2e18a84c20317d2a45
test "$(git rev-parse archive/2027-01/fix/dm02-explicit-readings)" = 8ace283f1fb8de5711ac9d2e18a84c20317d2a45
test "$(git rev-parse origin/fix/dm02-independent-source)" = 5cb2904d45589b77cec3c609be79f3fcd7e4d647
test "$(git rev-list --count origin/main..5cb2904d45589b77cec3c609be79f3fcd7e4d647)" = 85
git tag archive/2027-01/fix/dm02-independent-source 5cb2904d45589b77cec3c609be79f3fcd7e4d647
test "$(git rev-parse archive/2027-01/fix/dm02-independent-source)" = 5cb2904d45589b77cec3c609be79f3fcd7e4d647
test "$(git rev-parse origin/fix/dm02-symbolic-station)" = 1241c86be761411dfc222dfc37caf9a448bbc4a1
test "$(git rev-list --count origin/main..1241c86be761411dfc222dfc37caf9a448bbc4a1)" = 110
git tag archive/2027-01/fix/dm02-symbolic-station 1241c86be761411dfc222dfc37caf9a448bbc4a1
test "$(git rev-parse archive/2027-01/fix/dm02-symbolic-station)" = 1241c86be761411dfc222dfc37caf9a448bbc4a1
test "$(git rev-parse origin/fix/fs01-buzz-live)" = fb9d55b51c4360775c83735eb703baa11b92df0d
test "$(git rev-list --count origin/main..fb9d55b51c4360775c83735eb703baa11b92df0d)" = 117
git tag archive/2027-01/fix/fs01-buzz-live fb9d55b51c4360775c83735eb703baa11b92df0d
test "$(git rev-parse archive/2027-01/fix/fs01-buzz-live)" = fb9d55b51c4360775c83735eb703baa11b92df0d
test "$(git rev-parse origin/fix/g-neon-pairs-7ba0c7a)" = cf2e0c9193d6f82c5ccc3656da23ee0094d2a45d
test "$(git rev-list --count origin/main..cf2e0c9193d6f82c5ccc3656da23ee0094d2a45d)" = 106
git tag archive/2027-01/fix/g-neon-pairs-7ba0c7a cf2e0c9193d6f82c5ccc3656da23ee0094d2a45d
test "$(git rev-parse archive/2027-01/fix/g-neon-pairs-7ba0c7a)" = cf2e0c9193d6f82c5ccc3656da23ee0094d2a45d
test "$(git rev-parse origin/fix/g-neon-rise-d8ef1eb)" = 1c9221850b02db63ed09679cd944cfce39f55421
test "$(git rev-list --count origin/main..1c9221850b02db63ed09679cd944cfce39f55421)" = 114
git tag archive/2027-01/fix/g-neon-rise-d8ef1eb 1c9221850b02db63ed09679cd944cfce39f55421
test "$(git rev-parse archive/2027-01/fix/g-neon-rise-d8ef1eb)" = 1c9221850b02db63ed09679cd944cfce39f55421
test "$(git rev-parse origin/fix/guard-linedance-pages)" = df1eb739244f1822e48ffb46f04f71dc29d433e1
test "$(git rev-list --count origin/main..df1eb739244f1822e48ffb46f04f71dc29d433e1)" = 0
git tag archive/2027-01/fix/guard-linedance-pages df1eb739244f1822e48ffb46f04f71dc29d433e1
test "$(git rev-parse archive/2027-01/fix/guard-linedance-pages)" = df1eb739244f1822e48ffb46f04f71dc29d433e1
test "$(git rev-parse origin/fix/q-rise-akina)" = e2c760569c214eb1181cdc3a2dc0176a020de7b0
test "$(git rev-list --count origin/main..e2c760569c214eb1181cdc3a2dc0176a020de7b0)" = 94
git tag archive/2027-01/fix/q-rise-akina e2c760569c214eb1181cdc3a2dc0176a020de7b0
test "$(git rev-parse archive/2027-01/fix/q-rise-akina)" = e2c760569c214eb1181cdc3a2dc0176a020de7b0
test "$(git rev-parse origin/fix/q-rise-genesis)" = 9e1b29b78f47d5f51a2abf565c779f50b296b0ed
test "$(git rev-list --count origin/main..9e1b29b78f47d5f51a2abf565c779f50b296b0ed)" = 134
git tag archive/2027-01/fix/q-rise-genesis 9e1b29b78f47d5f51a2abf565c779f50b296b0ed
test "$(git rev-parse archive/2027-01/fix/q-rise-genesis)" = 9e1b29b78f47d5f51a2abf565c779f50b296b0ed
test "$(git rev-parse origin/fix/summit-bake-parenthetical-kana)" = 5a3b98fa4f0ddd081f54e69d2a441ee6403c340e
test "$(git rev-list --count origin/main..5a3b98fa4f0ddd081f54e69d2a441ee6403c340e)" = 0
git tag archive/2027-01/fix/summit-bake-parenthetical-kana 5a3b98fa4f0ddd081f54e69d2a441ee6403c340e
test "$(git rev-parse archive/2027-01/fix/summit-bake-parenthetical-kana)" = 5a3b98fa4f0ddd081f54e69d2a441ee6403c340e
test "$(git rev-parse origin/math/akina-joins)" = 4aa59de31fc65ba3a3d98ddfd68f91454041177c
test "$(git rev-list --count origin/main..4aa59de31fc65ba3a3d98ddfd68f91454041177c)" = 76
git tag archive/2027-01/math/akina-joins 4aa59de31fc65ba3a3d98ddfd68f91454041177c
test "$(git rev-parse archive/2027-01/math/akina-joins)" = 4aa59de31fc65ba3a3d98ddfd68f91454041177c
test "$(git rev-parse origin/math/algebra)" = 342e59e2ff4fe6a3ec79a6bf411dcdb27b008a11
test "$(git rev-list --count origin/main..342e59e2ff4fe6a3ec79a6bf411dcdb27b008a11)" = 157
git tag archive/2027-01/math/algebra 342e59e2ff4fe6a3ec79a6bf411dcdb27b008a11
test "$(git rev-parse archive/2027-01/math/algebra)" = 342e59e2ff4fe6a3ec79a6bf411dcdb27b008a11
test "$(git rev-parse origin/math/lag)" = 645500f94d10935cffcc13600c1c2280fe935040
test "$(git rev-list --count origin/main..645500f94d10935cffcc13600c1c2280fe935040)" = 149
git tag archive/2027-01/math/lag 645500f94d10935cffcc13600c1c2280fe935040
test "$(git rev-parse archive/2027-01/math/lag)" = 645500f94d10935cffcc13600c1c2280fe935040
test "$(git rev-parse origin/math/ports-03)" = d65c196edf38a3bc8c9fb641f53b69fbfb1595f9
test "$(git rev-list --count origin/main..d65c196edf38a3bc8c9fb641f53b69fbfb1595f9)" = 156
git tag archive/2027-01/math/ports-03 d65c196edf38a3bc8c9fb641f53b69fbfb1595f9
test "$(git rev-parse archive/2027-01/math/ports-03)" = d65c196edf38a3bc8c9fb641f53b69fbfb1595f9
test "$(git rev-parse origin/Neon-dm-restart)" = bc3b7289bb62d28d76d9ad9b539fda2060828164
test "$(git rev-list --count origin/Neon..bc3b7289bb62d28d76d9ad9b539fda2060828164)" = 0
git tag archive/2027-01/Neon-dm-restart bc3b7289bb62d28d76d9ad9b539fda2060828164
test "$(git rev-parse archive/2027-01/Neon-dm-restart)" = bc3b7289bb62d28d76d9ad9b539fda2060828164
test "$(git rev-parse origin/Neon-dm02-dm08)" = 92538892e4d7e332a48365b65de636cae015405d
test "$(git rev-list --count origin/Neon..92538892e4d7e332a48365b65de636cae015405d)" = 0
git tag archive/2027-01/Neon-dm02-dm08 92538892e4d7e332a48365b65de636cae015405d
test "$(git rev-parse archive/2027-01/Neon-dm02-dm08)" = 92538892e4d7e332a48365b65de636cae015405d
test "$(git rev-parse origin/Neon-dm02-m2wip)" = 6c63e003f582168f9bc3864d6a355b1dfda4d615
test "$(git rev-list --count origin/Neon..6c63e003f582168f9bc3864d6a355b1dfda4d615)" = 0
git tag archive/2027-01/Neon-dm02-m2wip 6c63e003f582168f9bc3864d6a355b1dfda4d615
test "$(git rev-parse archive/2027-01/Neon-dm02-m2wip)" = 6c63e003f582168f9bc3864d6a355b1dfda4d615
test "$(git rev-parse origin/operators)" = d0adf75a5a276511db3f034052641336cd891948
test "$(git rev-list --count origin/Neon..d0adf75a5a276511db3f034052641336cd891948)" = 155
git tag archive/2027-01/operators d0adf75a5a276511db3f034052641336cd891948
test "$(git rev-parse archive/2027-01/operators)" = d0adf75a5a276511db3f034052641336cd891948
test "$(git rev-parse origin/study/fs01-buzz-connected)" = f24c6001a01d0af31611f87600503fcbd2f98610
test "$(git rev-list --count origin/main..f24c6001a01d0af31611f87600503fcbd2f98610)" = 116
git tag archive/2027-01/study/fs01-buzz-connected f24c6001a01d0af31611f87600503fcbd2f98610
test "$(git rev-parse archive/2027-01/study/fs01-buzz-connected)" = f24c6001a01d0af31611f87600503fcbd2f98610
test "$(git rev-parse origin/study/fs01-same-plan)" = 18f5067dff6db556658622828f2137a96223bb25
test "$(git rev-list --count origin/main..18f5067dff6db556658622828f2137a96223bb25)" = 114
git tag archive/2027-01/study/fs01-same-plan 18f5067dff6db556658622828f2137a96223bb25
test "$(git rev-parse archive/2027-01/study/fs01-same-plan)" = 18f5067dff6db556658622828f2137a96223bb25
test "$(git rev-parse origin/study/mc-voice-residual)" = f4811462bd14eb6b2b0160e0be396b49fe9acf16
test "$(git rev-list --count origin/main..f4811462bd14eb6b2b0160e0be396b49fe9acf16)" = 141
git tag archive/2027-01/study/mc-voice-residual f4811462bd14eb6b2b0160e0be396b49fe9acf16
test "$(git rev-parse archive/2027-01/study/mc-voice-residual)" = f4811462bd14eb6b2b0160e0be396b49fe9acf16
```

genesis:

```sh
test "$(git rev-parse origin/astra/mimi-import)" = b7d4de9c94519667df904fa9fa76ee76a98790bb
test "$(git rev-list --count origin/main..b7d4de9c94519667df904fa9fa76ee76a98790bb)" = 0
git tag archive/2027-01/astra/mimi-import b7d4de9c94519667df904fa9fa76ee76a98790bb
test "$(git rev-parse archive/2027-01/astra/mimi-import)" = b7d4de9c94519667df904fa9fa76ee76a98790bb
test "$(git rev-parse origin/astra/pack-mimi)" = ebb086ee5a6310748ac9e441d8b6c9bb231cb43b
test "$(git rev-list --count origin/main..ebb086ee5a6310748ac9e441d8b6c9bb231cb43b)" = 0
git tag archive/2027-01/astra/pack-mimi ebb086ee5a6310748ac9e441d8b6c9bb231cb43b
test "$(git rev-parse archive/2027-01/astra/pack-mimi)" = ebb086ee5a6310748ac9e441d8b6c9bb231cb43b
test "$(git rev-parse origin/fix/q-rise-dist)" = 0e2dc19f95dafe11b60d86e31c99807ce171fb61
test "$(git rev-list --count origin/main..0e2dc19f95dafe11b60d86e31c99807ce171fb61)" = 0
git tag archive/2027-01/fix/q-rise-dist 0e2dc19f95dafe11b60d86e31c99807ce171fb61
test "$(git rev-parse archive/2027-01/fix/q-rise-dist)" = 0e2dc19f95dafe11b60d86e31c99807ce171fb61
test "$(git rev-parse origin/fix/q-rise-pages)" = 4f5e2916cae5a71b690aca739518653de5ef47f4
test "$(git rev-list --count origin/main..4f5e2916cae5a71b690aca739518653de5ef47f4)" = 11
git tag archive/2027-01/fix/q-rise-pages 4f5e2916cae5a71b690aca739518653de5ef47f4
test "$(git rev-parse archive/2027-01/fix/q-rise-pages)" = 4f5e2916cae5a71b690aca739518653de5ef47f4
test "$(git rev-parse origin/operators)" = 42cb06df75036c0f2017ea7c514dcca5b7cd0df0
test "$(git rev-list --count origin/main..42cb06df75036c0f2017ea7c514dcca5b7cd0df0)" = 0
git tag archive/2027-01/operators 42cb06df75036c0f2017ea7c514dcca5b7cd0df0
test "$(git rev-parse archive/2027-01/operators)" = 42cb06df75036c0f2017ea7c514dcca5b7cd0df0
test "$(git rev-parse origin/refactor/slim-genesis)" = 16d86f73bc7c942815537af2dc74862bfe350e90
test "$(git rev-list --count origin/main..16d86f73bc7c942815537af2dc74862bfe350e90)" = 0
git tag archive/2027-01/refactor/slim-genesis 16d86f73bc7c942815537af2dc74862bfe350e90
test "$(git rev-parse archive/2027-01/refactor/slim-genesis)" = 16d86f73bc7c942815537af2dc74862bfe350e90
```

タグを push するコマンドも、承認前は実行しない。

