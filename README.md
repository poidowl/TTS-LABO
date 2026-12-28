# TTS · Thinking Theory Synthesis

**声の Genesis が録音から発声規則を探すように、開発履歴から、次の一手を選ぶ規則を探せるか。**

このブランチでは、開発中の判断を変える一手を仮に「考素」 *Noeme* と呼びます。
コミットや実験記録から追えるのは、何を試し、何が変わったか。判断の理由が記録にないときは、仮説として扱います。

たとえば「発声器をひとつにする」という依頼で、全ての声が鳴っても、ある声だけ別の発声計画を通ることがあります。
ここで試したい規則は「共通化を確かめるときは、入力ごとに実行経路を比べる」。
この規則を入れたときと外したときで、初めて見る別の課題でも分岐の見落としが減るか、余計な指摘が増えないかを調べます。

*Can a rule learned from one debugging history help a coding agent catch a mistake in an unfamiliar task?*

**[ホシ　ノ　ウミ　ヘ](concepts/genesis/cognition/HOSHI_NO_UMI.md)**　用意した問いに二つの世界が同じ答えを返すとき、何を問えば違いが見えるか。その問いの作り方を、次の世界へ持っていけるか。

**[ヒビキの温室　情報のカビ](concepts/genesis/cognition/HIBIKI.md)**　小さなニューラル二株が、どれだけ待ってもつついても同じ返事をする。その規則を3行で書く。途中で記憶を一つ替えて、二株の違いを見る。

**[モノナス　モノナシ　ナレリ](concepts/genesis/cognition/NARERI.md)**　同じ七音しか返さないナレリ壱号と、問いを作る TTS。固定順から増えた一勝と、無作為に届かなかった初航海。

**[ツゲル](concepts/genesis/cognition/TSUGERU.md)**　道に迷って受け取った「ミチ」の二文字だけを、次の場面の LLM に手渡す。

**[ウタガウ](concepts/genesis/cognition/UTAGAU.md)**　ワカッタをハンパに戻す。四つの記録を残したまま別の説明を作り、次に何を聞けばよいかを決める。

**[ソクラテスと「ウタガウ」](concepts/genesis/cognition/SOCRATES.md)**　ρ のある動詞に動きは多いか。『クラテュロス』の例を外し、古代ギリシャ語の語彙表で試す。

---

## TTS-LABO · 声をファイルに、ファイルを声に

**声をどこまで削っても、同じひと言に聞こえる？**  
**How much of a voice can you leave out before the ear notices?**

**▶ [ラインダンスをブラウザで聴く / Play Line Dance](https://poidowl.github.io/TTS-LABO/linedance/)**

声はふたつ、レンダラはひとつ。録音を流さず、同じ再生コードがふたりの `.koe` を鳴らします。 / Two voices, one renderer. The same playback code renders both voices from `.koe`, without recordings.

録音から拾った声も、かなから作った声も、同じ [`.koe`](concepts/koe/README.md) に。音の高さ・響き・息を書き換えて、もう一度声にする。合成・再生はニューラル推論を使わず、Genesis の録音分析では音素の候補出しにニューラル認識を使います。

Record a voice or compose one from kana. Store it as editable [`.koe`](concepts/koe/README.md), change the pitch, resonance or breath, then render it back to audio. Synthesis and playback run without neural inference. Genesis uses neural phoneme recognition during recording analysis.

- **[AKINAの発話・発音・韻律](concepts/akina/neon/UAP.md)** · かなと演技指定を一つの譜面に書いて DM02 で鳴らす。
- **[発話の心理モデル](concepts/genesis/kokoro/README.md)** · 相手の返事、言い直す場所、発声の負荷を次の一声と間に反映する。 / Try one exchange with different listener responses and compare the next utterance or silence.
- **[Genesis × AKINA · 発話・発音・韻律の三つの代数](concepts/genesis/algebra/README.md)** · 自分の録音で規則を調べ、別のかなを二つの譜面で鳴らす。 / Fit timing, articulation and prosody on a local recording and render new readings through FS01 and AKINA.

- **[WTW 02](concepts/astra/wtw-duel/README.md)** · 自分の録音で、原音と再合成をブラインドで聴き比べる。 / Compare your own recording with resynthesized versions in a blind test.

[自由入力で試す / Summit Bake 02](https://poidowl.github.io/TTS-LABO/summit-bake.html) · [Astra Solo 02](https://poidowl.github.io/TTS-LABO/workbench.html) · [研究案内 / Research map](concepts/astra/RESEARCH.md) · [CLI・計測の詳細 / CLI & meters](https://github.com/poidowl/TTS-LABO/blob/3f0d2aa4ab1e1e236c2d21105af400ed040f4b78/README.md) · [引用 / Citation](CITATION.cff) · [MIT License](LICENSE)
