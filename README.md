# TTS-LABO · 声をファイルに、ファイルを声に

**声をどこまで削っても、同じひと言に聞こえる？**  
**How much of a voice can you leave out before the ear notices?**

**▶ まず手元で鳴らすなら / Try it locally in two commands: [poidowl/genesis](https://github.com/poidowl/genesis)** — `python3 quickstart.py fit` → `python3 quickstart.py say`

**▶ [Genesis — One voice, three languages / 一つの声で3言語を聴く](https://poidowl.github.io/TTS-LABO/concepts/genesis/three/)**

日本語33文・計135.73秒から発声規則を抽出し、同じ声で日本語・スペイン語・カタルーニャ語をニューラル推論なしで合成。 / One voice, distilled from 33 Japanese utterances (135.73 seconds in total), synthesizes Japanese, Spanish and Catalan without neural inference.

**▶ [ラインダンスをブラウザで聴く / Play Line Dance](https://poidowl.github.io/TTS-LABO/linedance/)**

声はふたつ、レンダラはひとつ。録音を流さず、同じ再生コードがふたりの `.koe` を鳴らします。 / Two voices, one renderer. The same playback code renders both voices from `.koe`, without recordings.

録音から拾った声も、かなから作った声も、同じ [`.koe`](concepts/koe/README.md) に。音の高さ・響き・息を書き換えて、もう一度声にする。ニューラル推論なしの、日本語の声の研究室です。

Record a voice or compose one from kana. Store it as editable [`.koe`](concepts/koe/README.md), change the pitch, resonance or breath, then render it back to audio. No neural inference.

- **[WTW 02](concepts/astra/wtw-duel/README.md)** · 自分の録音で、原音と再合成をブラインドで聴き比べる。 / Compare your own recording with resynthesized versions in a blind test.

[自由入力で試す / Summit Bake 02](https://poidowl.github.io/TTS-LABO/summit-bake.html) · [Astra Solo 02](https://poidowl.github.io/TTS-LABO/workbench.html) · [館内案内板 / MAP](MAP.md) · [研究案内 / Research map](concepts/astra/RESEARCH.md) · [CLI・計測の詳細 / CLI & meters](https://github.com/poidowl/TTS-LABO/blob/3f0d2aa4ab1e1e236c2d21105af400ed040f4b78/README.md) · [引用 / Citation](CITATION.cff) · [MIT License](LICENSE)
