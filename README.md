# TTS-LABO · 声をファイルに、ファイルを声に

**声をどこまで削っても、同じひと言に聞こえる？**  
**How much of a voice can you leave out before the ear notices?**

**▶ [ラインダンスをブラウザで聴く / Play Line Dance](https://poidowl.github.io/TTS-LABO/linedance/)**

声はふたつ、レンダラはひとつ。録音を流さず、同じ再生コードがふたりの `.koe` を鳴らします。 / Two voices, one renderer. The same playback code renders both voices from `.koe`, without recordings.

録音から拾った声も、かなから作った声も、同じ [`.koe`](concepts/koe/README.md) に。音の高さ・響き・息を書き換えて、もう一度声にする。合成・再生はニューラル推論を使わず、Genesis の録音分析では音素の候補出しにニューラル認識を使います。

Record a voice or compose one from kana. Store it as editable [`.koe`](concepts/koe/README.md), change the pitch, resonance or breath, then render it back to audio. Synthesis and playback run without neural inference. Genesis uses neural phoneme recognition during recording analysis.

- **[Genesis · 日本語 / English / Español / Català](concepts/genesis/README.md#languages)** · 各言語の読み方と、声を出すのに必要な規則表。 / Choose a language and check which voice rules you need.
- **[AKINAの発話・発音・韻律](concepts/akina/neon/UAP.md)** · かなと演技指定を一つの譜面に書いて DM02 で鳴らす。
- **[発話の心理モデル](concepts/genesis/kokoro/README.md)** · 相手の返事、言い直す場所、発声の負荷を次の一声と間に反映する。 / Try one exchange with different listener responses and compare the next utterance or silence.
- **[Genesis × AKINA · 発話・発音・韻律の三つの代数](concepts/genesis/algebra/README.md)** · 自分の録音で規則を調べ、別のかなを二つの譜面で鳴らす。 / Fit timing, articulation and prosody on a local recording and render new readings through FS01 and AKINA.

- **[WTW 02](concepts/astra/wtw-duel/README.md)** · 自分の録音で、原音と再合成をブラインドで聴き比べる。 / Compare your own recording with resynthesized versions in a blind test.

[自由入力で試す / Summit Bake 02](https://poidowl.github.io/TTS-LABO/summit-bake.html) · [Astra Solo 02](https://poidowl.github.io/TTS-LABO/workbench.html) · [研究案内 / Research map](concepts/astra/RESEARCH.md) · [CLI・計測の詳細 / CLI & meters](https://github.com/poidowl/TTS-LABO/blob/3f0d2aa4ab1e1e236c2d21105af400ed040f4b78/README.md) · [引用 / Citation](CITATION.cff) · [MIT License](LICENSE)
