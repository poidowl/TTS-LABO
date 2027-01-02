# 論文の耳 / Paper Ears

TTS-LABOで**何を写すか、何を写さずに済むか**を考える公開資料集。論文で測ったことと、ラボで試す仮説は分けて記す。古典も含む。初版 2026-12-15。**タイトルを入口に、太字が結論、次の1行がラボで試せること。** 論文本文は気になったときだけ。

A reading list for deciding what a voice score must store, what a renderer should supply, and what a listener might infer. The findings below are not listening results for TTS-LABO. See the [research map](RESEARCH.md) for lab procedures and [TREASURES](../../TREASURES.md) for the history of synthesis and related implementations.

## 耳が補う / Auditory completion

- **[Lexical prosody resolves phonetic ambiguity](https://pubmed.ncbi.nlm.nih.gov/43130712/)（有賀・広瀬、2026）**｜**「ダンス」と「たんす」は声の上下で聞こえが変わる。** 東京式のアクセントに合わせて、曖昧な子音・長音・促音の判断が実在する単語側へ寄った。[大学の図つき解説](https://www.c.u-tokyo.ac.jp/info/news/topics/20261207140000.html)と論文要旨を確認。
  - **ラボで試す:** 尺や子音の設定を固定し、高さの並びだけ変えて、聞こえた単語を答えてもらう。関西弁では普段の発音に合う単語ペアを選ぶ。
- **[Sandhi-based predictability of pitch accent facilitates word recognition in Kansai Japanese speakers](https://journals.sagepub.com/doi/10.1177/17470218241237219)（Ito・Hirose、2025）**｜**「しましまの」の「の」の高さが、次の名詞の手掛かりになることがある。** 関西話者は特定の高く始まる名詞で、手掛かりがあると絵を早く選べた。ゆっくりした実験音声で、早口の漫才は未検証。[視線を測った追試](https://www.tandfonline.com/doi/full/10.1080/23273798.2025.2595193)では東京話者にも一部の効果が出た。
  - **ラボで試す:** 「しましまの」の「の」の高さだけ変え、そこで音を止めて「ひつじ／ひこうき、どっちが来そう？」。名詞まで鳴らす別の比較では、名詞部分の音を同一にして、聞き取りと発音の自然さを分けて聞く。
- **[現代大阪市方言における低起式アクセントの特徴](https://www.jstage.jst.go.jp/article/onseikenkyu/16/3/16_KJ00008519702/_article/-char/ja/)（郡、2012）**｜**大阪の低起式は文の中でも低く始まりやすいが、そこからいつも上り坂になるとは限らない。** 26人・15組の文の音響分析。傾きも高起式との区別に関わり、出だしと傾きのどちらが上とはいえない（論文要旨を確認）。
  - **ラボで試す:** 同じかな・声・尺・下がり目で出だしだけ高い／低い譜面を作る。まず読み変換から合成直前まで区別が残るか確認し、その後で大阪らしさを聞く。早口の漫才を測った研究ではない。
- **[Acoustic cues in Japanese pitch-accent identification: Perception of sine-wave and noise-vocoded sine-wave speech](https://doi.org/10.1016/j.specom.2026.103431)（篠原、2026）**｜**声の高さがなくても、母音の長さと強さが単語の手掛かりになった。** 東京式の2モーラ語を加工した実験。ノイズ化で「どの単語か」の正答率は上がったが、「2つの音が違うか」は改善しなかった。自然なささやきの実験ではない。
  - **ラボで何を一つ試す：** AKINAの無周期な「雨／飴」で、かな・各モーラの長さ・全体の音量をそろえ、2つの母音の強さの配分だけ入れ替える。「違って聞こえる」と「どっちの単語か」を別々に聞く。

- [Warren (1970), *Perceptual restoration of missing speech sounds*](https://pubmed.ncbi.nlm.nih.gov/5409744/) — 文中の音素を別の音で置き換えても、欠けた言語音を聞いたように感じることがある。音素の補完であり、声色の補完を測った研究ではない。
- [Riecke, van Opstal & Formisano (2008), *The auditory continuity illusion*](https://pubmed.ncbi.nlm.nih.gov/18306956/) — トーンを遮る雑音の長さ・強さ・周波数の切り欠きを変えて、どの条件で「続いて聞こえる」かを測った。無音で切った条件と、雑音に隠した条件を分ける理由になる。
- [Houtsma & Smurzynski (1990), *Pitch identification and discrimination for complex tones with many harmonics*](https://pubs.aip.org/asa/jasa/article-abstract/87/1/304/680373/Pitch-identification-and-discrimination-for) — 残す倍音の範囲と音高の識別を調べた。基音だけを抜く対照と、奇数倍音を全部抜く対照は別。後者は残る倍音の間隔が元の2倍になる。
- [Renken et al. (2004), *Dominance of missing fundamental versus spectrally cued pitch*](https://pubmed.ncbi.nlm.nih.gov/15139636/) — 実際に鳴る周波数の上下と、欠落基音から予想される音高の上下を逆にした。どちらを聞くかは倍音の条件や聞き手に依存する。
- [Sanchez, Sanders & Steffman (2026), *A Test of the Ganong Effect*（プレプリント）](https://arxiv.org/html/2612.11353v1#S3) — 英語話者80人を対象とした二つの実験。従来法では語尾を差し替え、同じ曖昧な語頭音が実在する単語を作る方向に聞かれやすかった。ニューラルTTSで作った別の比較でも同様の傾向。借りたいのは文脈だけを変える対照。[著者が案内する音源・データ](https://zenodo.org/records/24716734)（ファイル未確認）。
- [Deutsch, *Speech-to-Song Illusion*（著者の試聴）](https://deutsch.ucsd.edu/psychology/pages.php?i=212) と [Kagotani et al. (2026), 日本語短句での反復実験](https://www.isca-archive.org/interspeech_2026/kagotani26_interspeech.html) — 同じ録音も繰り返しで歌のように聞こえることがある。日本語の実験では音素の分布と、「歌／ラップ」として聞く指示が評定に影響した。音色や色気の補完が示されたわけではない。

**ラボで試す:** 同じ再合成音の短区間から倍音群を一つだけ抜く。比較する2本ではその区間のPCMを息も含めてバイト単位で同一にし、前後の倍音群のつながりだけ変える。欠落なしの参照も残す。中心の声色、音高、つなぎ目の検出を別々に記録する。もし中心の聞こえが変われば、中心に足した音ではなく前後の影響を調べられる。

## ひとつの声に聞こえる / Grouping and texture

- **[Inharmonic speech reveals the role of harmonicity in the cocktail party problem](https://doi.org/10.1038/s41467-018-04551-8)**（Popham et al., 2018）
  - **何がわかった:** 英語の音声で響きの包絡を保ち、振動の周波数だけを倍音の並びからずらすと、単独語は聞き取れたが、声が重なると目当ての人を追いづらくなった。[著者の試聴](https://mcdermottlab.mit.edu/inharmonic_speech_examples/)。
  - **ラボで何を一つ試す:** 同じ漫才素材・音量・間で、同じレンダラの部分音を倍音にそろえる／そろえないだけを変え、単独と重なりでどの台詞が聞こえたかを分ける。譜面に基音欄が要るかを直接測った研究ではない。

- **[Modern speech recognition systems exhibit human-like word recognition but superhuman use of statistical dependencies between words](https://pmc.ncbi.nlm.nih.gov/articles/PMC13803544/)**（Magaro et al., 2026、プレプリント）
  - **何がわかった:** 周波数のずれも含む英語の音声加工で、文脈のある文では商用認識器が人より多くの語を当てたが、無関係な語の列や単語単独では差が大きく縮んだ。人と機械の書き取り比較で、声色の評価ではない。
  - **ラボで何を一つ試す:** 同じ合成台詞の認識率を、つながった文と、同じ音から切り出した対象語単独で分けて測る。前者だけの高得点を滑舌の証拠にしない。

- **[Perception of synthetic two-formant vowel transitions](https://www.sciencedirect.com/science/article/abs/pii/S0167639397000101)（1997）**｜**「ア→イ」の二つの響きは、同時に動かなくても違いに気づきにくい場合がある。** この二共鳴の合成音では、同じ長さの動きを約30 msずらすと安定して聞き分けられる境目だった。どんな声でも同じ閾値ではない。
  - **ラボで試す:** Hanabiで低い響きだけを0/30/60 ms遅らせ、まず「違いが聞こえるか」を聞く。耳に届く強さは別に確認する。
- **[The Effect of Change in Spectral Slope and Formant Frequencies on the Perception of Loudness](https://pubmed.ncbi.nlm.nih.gov/24075910/)（Duvvuru・Erickson、2013）**｜**波形の平均的な強さが同じでも、響きが違うと大きさの聞こえ方は変わる。** 要旨を確認。合成した歌声の「ア」では、実効レベル（RMS）をそろえても、高い倍音が強めに残るほうが大きく聞こえやすかった。共鳴の位置の効果は音程にもよった。話し声やHanabiを測った研究ではない。
  - **ラボで試す:** Hanabiの「ア→イ」を同じ再生ゲインで比べ、「響きの切り替わりが分かったか」と「切り替わる瞬間に音が大きく感じたか」を別々に聞く。
- **[Speaking rate effects on Japanese vowel and consonant length contrasts](https://doi.org/10.1016/j.wocn.2026.101473)（Katsuda・Kang、2026）**｜**早口でも、母音・「タ」のような破裂音と、「サ」のような摩擦音・鼻音を同じ割合で縮めるとは限らない。** 日本語の発話実験では前者の長さが話速に応じて変わりやすかった。聞き分けの実験にも似た傾向があったが、差は小さかった。
  - **ラボで試す:** 同じ早口の台詞で全体の秒数を揃え、「ッタ」の無音部分の長さだけ変えた2本で、「タ／ッタ」の聞き分けを比べる。摩擦音の実験は別にする。
- **[Perception boundary between /s/ and /ts/ in Japanese at various speaking rates](https://www.internationalphoneticassociation.org/icphs-proceedings/ICPhS2015/Papers/ICPHS0376.pdf)**（Amano・Yamakawa、2015）
  - **何がわかった:** 日本語話者33人に、摩擦音の立ち上がりと持続＋減衰を独立に変えた音を聞かせると、/s/ と /ts/ の聞き分けの境目が話速によって変わった。
  - **ラボで何を一つ試す:** 同じ早口の台詞で「つ」の立ち上がりと全体尺を固定し、摩擦の持続だけ短くしたときも「つ」に聞こえるか比べる。「ちょ」は別の子音なので別実験にする。
- **[Durational Variations of Japanese Long / Short Vowels in Different Speaking Rates](https://www.internationalphoneticassociation.org/icphs-proceedings/ICPhS2003/p15_2127.html)（Minagawa・Kagomiya・Maekawa、2003）**｜**長音・短音は、拍数が同じならいつも同じ秒数、とはいかない。** 東京周辺の話し言葉では句末の母音が伸びやすかった。長音と短音の長さの比に明確な差が出たのは、最も遅い群とそれ以外の比較。言いよどみで語尾を伸ばした例は対象外。
  - **ラボで試す:** 表記違いの「ねぇ／ねー」が同じ合成になることと、「ね／ねー」の差が普通・早口のどちらでも聞こえることを別々に確認する。
- **[On the role of spectral transition for speech perception](https://pubmed.ncbi.nlm.nih.gov/3771921/)（Furui、1986）**｜**日本語の音節では、響きが急に変わる約10 msに聞き分けの手掛かりが集まった。** 録音を途中で切った聴取実験の要旨を確認。10 msは音の区間で、.koeの最適フレーム長を測ったのではない。
  - **ラボで試す:** 同じ早口の台詞で、子音から母音に変わる付近だけ時間刻みを細かくし、単語の聞き取りを比較する。

- [Darwin (1984), *Perceiving vowels in the presence of another sound*](https://pubmed.ncbi.nlm.nih.gov/6520301/) — 母音の倍音と同じ周波数の成分でも、鳴り始めや終わりをずらすと、母音の一部として聞かれにくくなった。成分が波形にあることと、どの音の一部に聞こえるかは別。
- [Darwin, Pattison & Gardner (1989), *Vowel quality changes produced by surrounding tone sequences*](https://pubmed.ncbi.nlm.nih.gov/2710634/) — 母音の前後のトーン列が、母音の中に実在する500 Hzの成分を別の音の一部として聞かせ、母音の分類境界までずらした。前後だけを変える実験の直接の先例。上昇するトーン列では同じ効果が出なかった。母音分類の結果で、声の魅力を測ったわけではない。
- [Darwin (1995), *Onset asynchrony in pitch matching and vowel identification*](https://pubmed.ncbi.nlm.nih.gov/7885817/) — 同じ倍音が母音の聞き分けに効かなくなる時間差は、音高判断に効かなくなる時間差より小さかった。どの程度ずらすと「声から離れる」かは、何を聞く課題かで違う。
- [Gardner & Darwin (1986), *Grouping of vowel harmonics by frequency modulation*](https://pubmed.ncbi.nlm.nih.gov/3774502/) — 周波数変調では母音の音素分類に効果が出なかったという対照。揺れ方をいじれば必ず母音が変わるわけではない。
- [Elhilali et al. (2009), *Temporal coherence in the perceptual organization and cortical representation of auditory scenes*](https://www.sciencedirect.com/science/article/pii/S0896627308010532) — 離れた周波数でも、同時か交互かで一つ／別々の音へのまとまりやすさが変わった。耳が「情報量の次元数」を数えることを示した実験ではない。
- [McDermott & Simoncelli (2011), *Sound texture perception via statistics of the auditory periphery*](https://pmc.ncbi.nlm.nih.gov/articles/PMC4143345/) — 定常的な環境音を合成すると、帯域ごとの平均だけでなく、変動や帯域間の関係も質感の再現に効いた。[著者の試聴](https://mcdermottlab.mit.edu/textint.html)。短い発声の遷移にも効くかは別の問い。
- [McWalter & McDermott (2019), *Illusory sound texture reveals multi-second statistical completion*](https://www.nature.com/articles/s41467-019-12893-0) — 定常的な背景音が別の音で覆われると、実際には欠けていても数秒にわたり続いて聞こえることがある。[著者の試聴](https://mcdermottlab.mit.edu/textcont.html)。短い息や声の艶への一般化は未検証。
- [Hect et al. (2026), *Voice perception reflects graded sensitivity to acoustic cues along the auditory hierarchy*](https://pmc.ncbi.nlm.nih.gov/articles/PMC13595310/) — 自然音・合成音の「声らしさ」の評定と脳活動を調べ、調波構造やスペクトル安定性、共鳴らしい形などの特徴パターンとの関係を示した。「声らしい」と「同じ話者だ」は別の判断。

**ラボで試す:** 音程・音量・各帯域の揺れの大きさを固定し、高域と低域が一緒に揺れる時刻だけずらす。「声と息が二つに分かれて聞こえる」と「まとまりは同じだが質感が違う」を分ける。

- **[Responses of auditory nerve fibers to harmonic and mistuned complex tones](https://doi.org/10.1016/S0378-5955(03)00189-8)** — Sinex, Guzik, Li & Henderson Sabes（2003、要旨を確認）
  - **何がわかった：** 倍音のうち1本をずらすとヒトには別の音が聞こえうるが、チンチラの聴神経では、ずらした成分だけを特別扱いする応答は示されなかった。同種の刺激に対する中脳の応答とは大きく異なった。ヒトの発話や声の二重感を直接測った実験ではない。
  - **ラボで何を一つ試す：** 同じ合成母音で、倍音1本の周波数だけを少しずらす。フィルタ前後のベーンの反応と、耳で別の音に聞こえたかを別々に記録し、耳モデルの出力だけで「離人」と判定しない。

## 声色・かわいさ・息 / Voice quality

- **[A relation between voice quality and acoustic features](https://www.isca-archive.org/maveba_2001/kuwabara01_maveba.html)（桑原、2001）**｜**声の似かたには、平均の高さより、響きの山がどう動くかのほうがよく対応した。** 男性15人（うち放送アナウンサー10人）が読んだ同じ「あおいそら」を6人が声の類似度で評定。4指標の相関は共鳴の軌跡 0.52、音高の軌跡 0.40、平均スペクトル包絡 0.32、平均音高 0.24。聞き取りの正答率や、合成で軌跡を変えた効果を測った実験ではない。
  - **ラボで試す:** ぬくみの同じ一言で、母音間の第2共鳴（F2）の移り方だけを変える。母音中央の響き、音高、尺、息、音量は固定し、「同じぬくみに聞こえるか」と「言葉がはっきり聞こえるか」を分けて聞く。

- **[Voice mapping reveals pitch- and level-dependent voice quality cues in text-to-speech systems](https://doi.org/10.1121/10.0047509)**（Cai・Dai・Lu、2026、要旨確認）
  - **何がわかった：** 同じ100文を10種のTTSと人の録音で比べ、50人が自然さを評定。声ごとに一つの平均値にすると見えにくかった差が、発声中の音程やレベル別に分けると見えた。特にレベル別で見た振幅の揺れと第1・第2倍音の強さの差が、この10種では自然さの評定と相関した。合成声のパラメータを振った因果実験でも、日本語の聴取実験でもない。
  - **ラボで何を一つ試す：** 同じぬくみの台詞と音程で、有声部の第1・第2倍音の比だけを、弱く発声する箇所に限って変える。再生時の全体音量を揃え、まず標準版と比べて小声部分が同じ話者らしく聞こえるかを確かめる。

- **[Detection of high-frequency energy level changes in speech and singing](https://pmc.ncbi.nlm.nih.gov/articles/PMC3985959/)** — Brian B. Monson・Andrew J. Lotto・Brad H. Story（2014、DOI 10.1121/1.4829525）
  - **何がわかった：** 23人が録音の話し声と歌声を聞き、5.6〜11.3 kHzだけを弱めた音を聞き分けるのに必要な変化は、条件ごとの平均で約5 dBだった。艶や好みを測った実験ではなく、Demonでの聞き分けの閾値でもない。
  - **ラボで何を一つ試す：** Demonの同じ台詞で、いちばん高い息の帯域だけを変え、全体の音量を揃えて条件を隠す。まず「違うか」、次に「艶か、サーッという音か」を別に聞く。

- **[Perception of vocal effort and distance from the speaker on the basis of vowel utterances](https://pubmed.ncbi.nlm.nih.gov/11916296/)**（Eriksson・Traunmüller、2002）
  - **何がわかった：** 録音時の声の張り方と再生時の音量を別々に変えると、スウェーデン語の単独母音では、有声なら聞き手が両者をある程度区別した。ささやきでは同じようには区別できなかった。日本語の合成歌声は未検証。
  - **ラボで何を一つ試す：** 同じ「あー」で発声の力みの設定だけを変え、完成波形に一定倍率をかけてRMSを揃える。「どちらが声を張っているか」と「どちらが大きく聞こえるか」は別々に聞く。

- **[The effects of noise vocoding on speech quality perception](https://pubmed.ncbi.nlm.nih.gov/24333929/)（Anderson・Arehart・Kates、2014）**｜**1.5 kHzより上の細かな波形を雑音で置き換えると、静かな環境では声の品質評定が下がった。** 20人による聴取実験。周囲に話し声がある条件では影響が小さかった（論文要旨を確認）。同じ雑音方式で乱数の種だけを変えた実験ではない。
  - **ラボで試す:** 同じFS01譜面・尺・音量で乱数の種だけを変え、実効次元の判定が逆になる組と同じままの組を各々用意。どちらが自然かと、そもそも差が聞こえるかを別々に記録する。

- **[Identifiability of vowels and speakers from whispered syllables](https://doi.org/10.3758/BF03205994)（Tartter、1991・要旨確認）**｜**普通の声と同じ人か、ささやきでも偶然以上に当てられた。** 英語の音節で、普通の声を手本に同じ性別のささやき3候補から選ぶ実験。母音の聞き取りは別の試験で平均82%。日本語や合成声、個性を運ぶ成分の因果までは未検証。
  - **ラボで何を一つ試す：** AKINAの話者入れ替え比較を、同じ台詞・音量で順番を伏せて出し、「声は違うか」と「誰に聞こえたか」を別々に聞く。

- **[Synthesis of breathy vowels: Some research methods](https://research.tue.nl/en/publications/synthesis-of-breathy-vowels-some-research-methods/)（Hermes、1991）**｜**息のザラつきは、声と鳴るタイミングをそろえると、別の音より母音の一部に聞こえやすかった。** 合成母音の長い目で見た周波数の分布はほぼ同じ。変えたのは、基音の1周期（125 Hzで8 ms）の中で息を鳴らす位置。連続発話や色気は測っていない。
  - **ラボで試す:** Summitの同じ母音で、倍音と息の量はそのまま、息が強くなる位置だけ基音の周期の半分ずらす。「別のサー音に聞こえるか」を先に比べる。

- **[Perceived vocal attractiveness of breathiness in Danish](https://www.sciencedirect.com/science/article/pii/S0095447026000252)（Šturm・Hejná・Tylečková、2026）**｜**息っぽさを足せば魅力が増す、とは限らない。** デンマーク語の聴取実験で、息っぽい発声の評定が上がったのは女性話者3人中1人、下がったのは男性話者3人中2人。測ったのは声から判断した身体的魅力で、日本語の「色気」「かわいさ」とは別。
  - **ラボで試す:** 同じ声・音程で、非周期成分の量は揃えたまま、配置だけ変えた2本を聴く。「息っぽい」と「色気がある」は別々に答える。

- **[AnimeScore: A Preference-Based Dataset and Framework for Evaluating Anime-Like Speech Style](https://www.isca-archive.org/interspeech_2026/park26h_interspeech.html)（Park & Li、2026）**｜**絶対点ではなく「どちらがアニメ声に聞こえるか」を集めた。** 日本語音声の比較で、平均の声の高さだけでは判定しにくかった。アニメらしさは、かわいさや好みと同じではない。[実装とデータの案内](https://github.com/sizigi/animescore)。
  - **ラボで試す:** 同じ台詞を名前を隠して2本出し、「アニメらしい」と「自分は好き」を別に答えてもらう。

- [Mandai et al. (CHI 2025), *Super Kawaii Vocalics*](https://arxiv.org/abs/2507.06235) — 合成音声・ゲームキャラクター声で、音高と共鳴の調整がかわいさに効く範囲は声によって違った。高い・幼い・かわいいを同じ尺度にしない。
  - [Table 1・Phase 1の設計](https://arxiv.org/html/2507.06235v1#S4.T1)：基準・F0とF1–F3を同時に±3半音・F1–F3だけ±3半音。F0だけを動かす条件はこの表にない。Phase 1は日本語の5声を日本で募集した各50人が評価、全フェーズ512人を英語話者の結果とは扱わない。最初の実験ではオリジナル声でF0のみ／共鳴のみを別比較し、良かった規則は別の声・未知文へ固定したまま転用して一般性を確認する。

- **[Kawaii Game Vocalics: How Audio and Visual Stimuli Influence Kawaii, Gender, and Age Perceptions of Game Characters](https://doi.org/10.1080/10447318.2026.2725398)**（Wang・Seaborn・Nam・Kato、2026）
  - **何がわかった:** 日本のゲームキャラ18体を使った調査で、声のみのときより静止画を添えたときのほうが、選ばれた3体の声がかわいいと評定された（§6.6.1）。別々の回答者群の比較で、絵なら何でも効く、配信でも同じ、とは言えない。
  - **ラボで何を一つ試す:** 同じぬくみの音を、絵なし／本人の静止画ありで出し分ける。音を変えず、声そのものの印象とキャラ全体の印象を別々に聞く。レンダラを比べるときは逆に絵を固定する。

- [Ishi et al. (Speech Prosody 2026), *Local Non-Modal Voice Quality Dynamics in Japanese Anime Speech*](https://www.isca-archive.org/speechprosody_2026/ishi26_speechprosody.html) — 日本のアニメ6場面で、句末の息を含む発声を分類。声が消えたあと息が残る型と、声から息へ徐々に移る型を区別した。著者の録音例：[声のあとに息](https://github.com/sigroup-official/localnonmodalvoicequality/blob/main/audio/ar-a-list.wav)／[声から息へ移行](https://github.com/sigroup-official/localnonmodalvoicequality/blob/main/audio/ar-av-list.wav)。好ましい息の長さや色気は測っていない。
- [Bestelmeyer et al. (2010), *Auditory adaptation in vocal affect perception*](https://pubmed.ncbi.nlm.nih.gov/20804977/) — 先に聞いた感情表現が、その後に聞く声の感情判断をずらした。比較の順番や、前に聞いたお手本の影響も分けて扱う。倍音の補完を示したわけではない。
- [Dang & Honda (1997), *Acoustic characteristics of the piriform fossa in models and humans*](https://pubmed.ncbi.nlm.nih.gov/9000736/) — 梨状陥凹が声道スペクトルに谷を作る音響の資料。ある帯域に谷を作れば艶が出るという聴取実験ではない。
- [*Validation of Novel Clinical Scales for Perceptual Evaluation of Vocal Breathiness and Roughness* (2026)](https://pmc.ncbi.nlm.nih.gov/articles/PMC12908131/) — 息っぽさとざらつきを別々に評定する臨床研究。尺度を分ける手掛かり。臨床上の重症度を声の好みや演出の尺度にしない。

**ラボで試す:** 同一台詞・音高・声色で、息を声に重ね始める時刻だけ変える。息の余韻の長さは別の試験に回す。「息っぽい」と「艶がある」を混ぜない。

- **[ゲームエンジン上で動作するシンセサイザーによるリアルタイム非言語発話生成システムの開発](https://doi.org/10.57518/digrajprocsummer.2026.0_100)**（石川・伊藤・三上、2026）
  - **何がわかった:** 言葉を話さないロボット声の音程の動きだけで感情と態度を表現。学生14人のゲーム内4択では「喜び＋肯定」は14人が当て、「怒り＋肯定」は2人。かわいさや音声単独での判定は測っていない。
  - **ラボで何を一つ試す:** 言葉のない同じ合成声で、最後の音程だけ「上げる／下げる」。姿やラベルを見せず、肯定・疑問の聞こえ方と、かわいさを別々に記録する。

- **[Effects of signal bandwidth and noise on individual speaker identification](https://doi.org/10.1121/1.5078770)**（Schwartz ら、2018、[要旨](https://pubmed.ncbi.nlm.nih.gov/30522302/)を確認）
  - **何がわかった:** 雑音下の英語で、上限を3 kHzから10 kHzに広げると、母音を含む短い音と文章の両方で話者を当てやすくなった。配信圧縮、16 kHz付近の差、かわいさは検証していない。
  - **ラボで何を一つ試す:** 同じ台詞・音量・背景音のまま、声の高域の上限だけを変える。「同じ話者に聞こえるか」と「どちらを聴き続けたいか」を別々に問う。

- **[Studying vocal annoyance with self-steered sound synthesis](https://doi.org/10.1037/xge0001906)**（Anikin・Reby、2026）
  - **耳でわかったこと**：[実験3–4（著者稿）](https://cogsci.se/publications/pdf/anikin_2025_S4_preprint.pdf)では、参加者が合成のつまみで作った声を別の聞き手が評価。声の不規則な成分は、何回出るかよりも、どのくらい長く、深くかかるかのほうが、煩わしさの評定と強く結びついた。発話のクリアさやかわいさを測った研究ではない。
  - **LABOで試すなら**：同じぬくみの一言で、音程・総尺・聴取音量を揃え、同じ深さの周期の乱れを同じ箇所で短く／長くかける。加工の有無が分かるか、声が曇るかは別々に聞く。機械の警告に使う前に、持続時間だけで判断が動くかを見る。

- **[Sweet voice: The role of voice quality in a Japanese feminine style](https://doi.org/10.1017/S0047404514000724)**（Starr、2015）
  - **わかったこと**：声優4人のアニメでの演技を同じ声優の別の演技と比較。「sweet voice」では2 kHz付近に対して3–4 kHzの成分が目立つ傾向があり、平均音程が上がったのは4人中2人。この話し方の観察であって、かわいさや好みの因果試験ではない。
  - **LABOで試すなら**：ぬくみの同じ司会台詞で、音程・息の指示・尺を固定し、有声部の3–4 kHz付近だけ少し持ち上げる。息や摩擦も変えるプリセットは使わず、実際に鳴った音量と息を確認してから「司会として聞き取りやすいか」「ぬくみらしいか」を別々に聞く。

**Training listeners to report the acoustic correlate of formant-frequency scaling using synthetic voices** — Barreda & Nearey (2013), [原著](https://doi.org/10.1121/1.4773858)（要旨確認）

- **何がわかった：** 合成母音で訓練した71人は、共鳴周波数を全体にずらした違いを手がかりに声を識別できた。基本周波数の影響は比較的小さかった。未訓練の聞き手や日本語の台詞では未検証。
- **ラボで何を一つ試す：** ラインダンスで音程・長さ・レンダラの息の混合を固定し、共鳴の周波数だけを同じ比率でずらす。「みぎ、ひだり」で覚えた声を別の台詞「ラインダンス！」でも選べるか、音量を揃えて比べる。


- **[Comparison of performance with voiced and whispered speech in word recognition and mean-formant-frequency discrimination](https://doi.org/10.1016/j.specom.2012.04.002)**（Irino、Aoki、Kawahara、Patterson、2012・要旨と序論を確認）
  - **何がわかった：** 録音から作った英語の比較音では、声帯パルスを用いた声でもノイズで鳴らした声でも、共鳴周波数を全体にずらしたときの弁別閾は約5%。単語の正答率は別で、有声側の音程を低くすると優劣が入れ替わった。話者の同一性や自然なささやきの閾値ではない。
  - **ラボで何を一つ試す：** 同じ短い台詞のタイミングと共鳴を固定し、周期的な音源をノイズ音源に置き換える。高域EQを足さず、再生音量を揃えて、単語の聴き取りと声の面影を別々に記録する。

- **[Human brains implicitly and rapidly distinguish AI from human voices](https://doi.org/10.1016/j.neuroimage.2026.122377)**（Chen・Pell・Jiang、2026、[要旨を確認](https://pubmed.ncbi.nlm.nih.gov/43112987/)）
  - **何がわかった：** 40人が12話者の北京語の原音と同じ話者のAIクローンを聞いた。脳波の分類は発話開始後92〜136 msから両者を区別でき、脳波パターンの違いは8 kHzより上のエネルギーや長時間平均スペクトルと関連した。このクローン方式での結果で、聞き手が意識的に気づく速さや、8 kHz帯を変えれば自然になるという因果は示していない。
  - **ラボで何を一つ試す：** 同じFS01の台詞・音程・息のタイミングを固定し、8 kHzより上のレベルだけを変えた2版を聴き比べる。「艶が増えた」と「別のノイズが乗った」は別々に記録する。

- **[Interactions Between Breathy and Rough Voice Qualities and Their Contributions to Overall Dysphonia Severity](https://doi.org/10.1044/2022_JSLHR-22-00012)** — Park ほか（2022）
  - **何がわかった：** 合成母音の息っぽさとざらつきは、参照音と同じ強さに合わせる課題では干渉が小さい一方、強さを評定する課題ではざらつきが息っぽさの評定に影響した。日本語の歌声や息の位相を調べた実験ではない。
  - **ラボで何を一つ試す：** ラインダンスの D の同じ「ラー」で、息の一成分が強まるタイミングだけを声帯振動のモデル上で半周期ずらす。音程と尺を固定し、その成分の実効値を揃え、条件名を伏せて息っぽさとざらつきを別々に聴く。

- **[On the acoustical features of vowel nasality in English and French](https://doi.org/10.1121/1.5008854)** — Will Styler（2017）
  - **何がわかった：** 英仏語の母音4,778例では、鼻音化に反応する音響指標にも、母音と話者で基準値の差があった。耳で感じる「鼻づまり」や LABO の T25 を検証したものではない。
  - **ラボで何を一つ試す：** 鼻への経路なしで「あ・い・う」相当の響きだけを切り替え、音程・尺・音量を揃えて T25 を測る。母音だけで警告が動くかを記録し、聴感の判定とは分ける。

- **[Speaker characteristics that appear in vowel nasalisation and their change over time](https://doi.org/10.1250/ast.33.96)** — Kanae Amino・Takashi Osanai（2012）
  - **何がわかった：** 男性50人を2〜5か月あけて録音すると、鼻音のない音環境の母音では、第一共鳴と鼻音化に関連づけられたピークの強さの差（A1–P1）が、同じ話者内で比較的安定していた。
  - **ラボで何を一つ試す：** 同じ声・同じ「イ」で、鼻の共鳴経路だけを切り替えた二つを作る。T25 の値は対で比べ、どちらが「鼻づまり」に聞こえるかは条件名を伏せて別に聞く。

## 方式と評価の対照 / Synthesis and evaluation controls

- **[Reducing over-smoothness in HMM-based speech synthesis using exemplar-based voice conversion](https://doi.org/10.1186/s13636-017-0113-5)** — Gia-Nhu Nguyen・Trung-Nghia Phung（2017）
  - **何がわかった：** 15文の合成音で、響きの数値誤差などで優位だった方式も、10人が「お手本に近い滑らかさ」を選ぶ対比較では、別の補正方式に53.3%と明確な差が出なかった（表1・2）。声の好みや聞き取りの評価ではない。
  - **ラボで何を一つ試す：** 同じ台詞で「手本→FS01→再生」と「Genesis→FS01→再生」を分け、響きの誤差を記録する。誤差が縮んでも継ぎ目が滑らかに聞こえない例を残し、採点の癖を調べる。

- **[Ultra-Lightweight Neural Differential DSP Vocoder for High Quality Speech Synthesis](https://arxiv.org/html/2401.10460v1)**（Agrawal et al., 2024）
  - **何がわかった:** 高さ・12帯域ごとの周期音と雑音の比・響きの形をニューラルで予測し、波形は学習重みのないDSPで生成した。英語2話者の聴取評価は高さと発音の長さを参照音声にそろえた比較。TTS全体がゼロニューラルという意味ではない。
  - **ラボで何を一つ試す:** 同じ「シ」で高さ・尺・息の総量・再生レベルを固定し、息を配る帯域だけ変えて、母音へのつながりと「シ」の聞き取りを別々に比べる。

- **[Physical Modeling Voice Codec](https://github.com/takuma104/physical-modeling-voice-codec/blob/9ec5f1147f9bcbffb36a9cd936723d476776a05b/docs/report/physical_modeling_voice_codec_report_ja.pdf)**（takuma104、2026、技術報告）
  - **何がわかった:** 10 msごとの発声動作をCHIMERAで鳴らす実験で、自動音質点だけを頼りに調整すると余分なクリックが増えたと作者が報告。譜面作りはニューラル、譜面から音への復号は物理モデル。 [実験記録](https://github.com/takuma104/physical-modeling-voice-codec/blob/9ec5f1147f9bcbffb36a9cd936723d476776a05b/docs/experiments.md)・[検出コード](https://github.com/takuma104/physical-modeling-voice-codec/blob/9ec5f1147f9bcbffb36a9cd936723d476776a05b/pmvc/clicks.py#L148-L190)・[作者の日本語デモ](https://huggingface.co/spaces/takuma104/pmvc-tts?ja)
  - **ラボで何を一つ試す:** 同じ素材の原音と再合成を位置合わせし、原音にもある破裂と再合成でだけ増えた粒を別々に印す。時間差を許す場合と許さない場合を両方残し、まだ音は消さない。

- **[Perceptual adaptation to human-likeness in voices](https://doi.org/10.1016/j.chbr.2026.101447)**（Nussbaum et al., 2026）
  - **何がわかった:** 同じ「人の声とも合成音とも取れる」音声でも、直前に合成音を繰り返し聞くと人声寄りに、その逆では合成音寄りに判定が動いた。かわいさは測っていない（公開要旨を確認）。
  - **ラボで何を一つ試す:** 粗い順に並べず、同じ音を前後の違う位置にもう一度だけ隠して入れ、評価が順番で動くか確かめる。

- **[The effect of spectral manipulations on the identification of affective and linguistic prosody](https://pubmed.ncbi.nlm.nih.gov/12590914/)**（Lakshminarayanan et al., 2003）
  - **何がわかった:** アメリカ英語1話者の録音を36人が聴いた実験では、声の情報を削っても感情や文の種類はしばしば聞き分けられたが、低い帯域だけ・高さの動きを中心に作った条件では成績が下がった（要旨を確認）。
  - **ラボで何を一つ試す:** 同じ譜面で高さの線だけ粗くし、「かわいいが残ったか」と「問いかけに聞こえるか」を別々に聞く。

- **[Speech Reduction and Perceived Clarity: Just a Matter of Rate?](https://www.isca-archive.org/speechprosody_2026/mixdorff26_speechprosody.html)**（Mixdorff et al., 2026）
  - **何がわかった:** ドイツ語2話者の短い録音では、早口を通常の長さに引き伸ばしても、崩れた母音の響きは戻らず、自然な通常速の方が明瞭に聞こえた。日本語・漫才を測ったわけではない。
  - **ラボで何を一つ試す:** 同じ早口の台詞を同じ尺・音量に揃え、版Bだけ一箇所の弱くなった母音の響きを通常速の値に戻す。テンポを落とさず、その語が聞き取りやすくなるか比べる。

- **[The CHANT Project](https://www.ee.columbia.edu/~dpwe/papers/RodetPB84-CHANT.pdf#page=8)（Rodetら、1984）**｜**新しい響きが鳴っても古い響きを残す方式と、一つの響きを滑らせる方式は別。** 図10〜12で二つの作り方を比較。重なっても強くならないことの証明ではない。[Csoundでの切り替え](https://csound.com/docs/manual/fof.html)。
  - **ラボで試す:** 同じ「ア→イ」で、古い響きを残す／一つの響きを動かすだけを切り替え、レベル測定とは別に一人の声に聞こえるかを確かめる。

- **[Detrending the Waveforms of Steady-State Vowels](https://pmc.ncbi.nlm.nih.gov/articles/PMC7516789/)**（Van Soom・de Boer、2020）
  - **何がわかった:** 同じ母音を伸ばした波形を、声帯の振動1回ごとに区切り、声帯由来のゆっくりした波と減衰する共鳴に分けた。合成した母音では、基音が高くなると前の振動の余韻が次に持ち越され、この分け方の精度が落ちた。論文の条件での結果で、女性声一般が分析できないという意味ではない（本文 §4.1）。
  - **ラボで何を一つ試す:** 同じ「あ」で、声帯が振動する時刻と一発の強さを固定し、前回の共鳴を次の振動まで持ち越す版と、そこで短く減衰させる版を作る。低い音と高い音でそれぞれ音量を揃え、ビュイーンが出る条件を切り分ける。

- **[Can Text-LLMs Directly Read and Write Audio?](https://arxiv.org/html/2612.22854v1#S5.SS1)（Panら、AudioGram、2026年12月プレプリント）**｜**音質の自動点と聞き取りの指標が逆に動いた。** Csoundを使う比較では自然さの自動指標が改善した一方、英語の単語誤り率は比較可能な22モデル中21で悪化。人の聴感評価や日本語での結果ではない。[著者の試聴（Writing）](https://david-pigeon.github.io/audiogram_proj_page/)。
  - **ラボで試す:** 同じ .koe でSummitとHanabiを比較し、聞き取った台詞と声の好みを別々に記録する。

- [McAulay & Quatieri (1986), *Speech Analysis/Synthesis Based on a Sinusoidal Representation*](https://ieeexplore.ieee.org/document/1164910/) — 正弦波の振幅・周波数・位相の軌跡で音声を再合成する先例。何を記録するかの方式比較であり、声の自然さの保証ではない。
- [*The identification of vowel-like harmonic complexes: effects of component phase, level, and fundamental frequency* (1995)](https://pubmed.ncbi.nlm.nih.gov/7790659/) — 倍音の位相・レベル・基音を変えた母音様刺激で、識別への影響を調査。位相誤差が小さいほど声が良くなる、とは言えない。
- [Degottex & Stylianou (2014), *A uniform phase representation for the harmonic model in speech synthesis applications*](https://doi.org/10.1186/s13636-014-0038-1) — HMPDは調波の位相関係と変動を扱う分析合成の先例。KOE1の位相欄とは定義・保存方法を照合してから比べる。
- **[Usefulness of phase spectrum in human speech perception](https://doi.org/10.21437/Eurospeech.2003-611)** — Paliwal & Alsteris（2003）
  - **何がわかった：** 豪英語母語話者12人が16種の子音を聞き分けた。32 msの分析で、振幅を平らにして元の位相を残す再合成の正答率は、ハミング窓で59.8%、矩形窓で79.9%。位相の寄与は分析条件で変わる。これは短時間フーリエ変換による子音識別で、FS01の倍音位相や「一人の声に聞こえるか」の試験ではない。
  - **ラボで何を一つ試す：** 同じFS01の台詞・再生器・残差を使い、フレーム間の位相のつなぎ方だけ変える。子音が何に聞こえたかと、響きが二重に聞こえたかを別々に記録する。
- [Morise et al. (2016), *WORLD*](https://www.jstage.jst.go.jp/article/transinf/E99.D/7/E99.D_2015EDP7457/_article) — 音高・スペクトル包絡・非周期性を分けて再合成。録音を分析して鳴らす能力と、文字から新しい声の指示を書く能力は別。
- [Ren et al. (2020), *FastSpeech 2*](https://arxiv.org/abs/2006.04558) — 音高・長さ・強さを条件にするニューラル方式。「ニューラルでは制御できない」という断定への反例。ゼロニューラルTTSの候補には含めない。
- [*Evaluating the Intelligibility–Articulatory Fidelity Trade-Off* (2026、プレプリント)](https://arxiv.org/html/2612.07208v1#S5) — ニューラルで調音を推定する再合成。音への学習を足すとWhisperの単語誤り率は77.6% → 43.9%、実測の調音運動との一致度は8人中7人で低下。認識器、人の耳、実測した舌や唇の動きは別の評価軸。
- [IRCAMの歌声合成資料](https://ressources.ircam.fr/fr/media/xd989f0) — 楽譜や歌詞の指定と表現の操作を分ける参照資料。漫才なら台詞と声色を保ち、ツッコミ前の間だけ動かす。
- [Zimmerman, Forlizzi & Evenson (CHI 2007), *Research Through Design*](https://doi.org/10.1145/1240624.1240704) と [Fiebrink, Cook & Trueman (CHI 2011), *Human Model Evaluation in Interactive Supervised Learning*](https://ualresearchonline.arts.ac.uk/id/eprint/16686/) — 作る過程や作り手の判断を研究材料にする先例。「聴感 → 一変更 → 聴き比べ → 指標が見落とした反例」を残す。音声方式の比較ではない。

- **[Difference in Task Performance on Sparse Speech Representations](https://aclanthology.org/2026.acl-long.1303/)**（Peng, Chen & Hain, ACL 2026）
  - **何がわかった:** 学習済みの音声特徴を何個残すか変えると、機械による発音・単語の認識と、話者・感情の分類で、成績が最も良い残し方は同じではなかった。人の聴感や合成音は測っていない。
  - **ラボで何を一つ試す:** 同じ .koe の響きだけを段階的に粗くして、同じレンダラで鳴らす。「同じ言葉に聞こえる」と「同じ声に聞こえる」がどの段階で崩れるかを別々に記録する。

- **[Source-filter comparison of measurements of fundamental frequency perturbation and amplitude perturbation for synthesized voice signals](https://pubmed.ncbi.nlm.nih.gov/17147983/)**（Murphy, 2008、要旨を確認）
  - **何がわかった:** 合成音を使った比較では、波形から声の高さの微細な揺れを測る一部の方法が、振幅の揺れや息のノイズにも反応した。声道フィルタを通す前後で誤差も変わる。YINは検証対象外。
  - **ラボで何を一つ試す:** 同じ母音で声帯パルスが閉じる時刻を固定し、振幅の揺れだけを変える。レンダラが記録した閉じ時刻の間隔と、出力波形から推定した音程の揺れを別に比べる。

- **[Subjective Evaluation of Join Cost and Smoothing Methods for Unit Selection Speech Synthesis](https://publications.idiap.ch/publications/show/314)**（Vepa・King、2006）
  - **耳でわかったこと**：英語の録音断片を選んでつなぐTTSで、つなぎ目を数値化する方式3種と、境界を滑らかにする処理3種を比較した。[聴取試験の結果](https://www.cstr.ed.ac.uk/downloads/publications/2005/vepa_king_ieee2005.pdf#page=7)では、選び方によって好みは変わったが、どの方式同士にも明確な差が出たわけではない。Genesisの指標を検証した研究ではない。
  - **LABOで試すなら**：同じ台詞・候補集合・レンダラ・聴取音量で、元の選択とJOIN LOSSで選び直した版を比較。「段差が聞こえるか」と「台詞としてどちらがいいか」を別に聞き、平均値が下がったのに一箇所だけ悪化した例も残す。

- **[Do GMM Phoneme Classifiers Perceive Synthetic Sibilants as Humans Do?](https://www.isca-archive.org/interspeech_2016/pinter16_interspeech.html)** — Gábor Pintér・Hiroki Watanabe（2016、DOI 10.21437/Interspeech.2016-325）
  - **何がわかった：** 日本語話者42人が聞いた合成摩擦音7段階と、別の日本語コーパスで訓練した音素分類器を比較。コーパス上で約87〜90%正解した方式でも、合成音に対する人の回答との相関は設定によって0.35〜0.98。人の回答に近い方式でも、コーパスの正答率は低い例があった。Whisperや文章の聞き取りを測った研究ではない。
  - **ラボで何を一つ試す：** ラインダンスDの「みぎ、ひだり。いっしょに、おどろう。」で、「し」の摩擦音の響きだけを動かし、長さと母音・息の量を保つ。人が「いっしょに」を聞き取れたかと、ASRが文をどう書き起こしたかを別欄に残す。

- **[Automatic recognition of second language speech-in-noise](https://doi.org/10.1121/10.0024877)** — Seung-Eun Kimほか（2024）
  - **何がわかった：** 中国語母語話者14人の英語を、雑音なしを含む8条件で、英語母語の聞き手とASR4種が書き取った。Whisperは人と同等以上の正答率だったが、特に雑音が強い条件で言い間違いの中身は人とずれ、音源にない単語も出した。日本語の合成音声を測った研究ではない。
  - **ラボで何を一つ試す：** ぬくみの同じ音声を認識器3種に渡し、意図した読みと各出力の「抜け・置き換え・勝手に足した語」を別々に表示する。全員が同じ箇所で違えた台詞だけを、人が字幕を見ずに聞く候補にする。多数決を人の耳の代わりにはしない。

- **[Effects of phase on the perception of intervocalic stop consonants](https://doi.org/10.1016/S0167-6393(97)00054-X)** — Liu, He & Palm（1997、要旨を確認）
  - **何がわかった：** 母音に挟まれた破裂音の聞き取り実験では、スペクトルの強さと位相のどちらが効くかが分析窓の長さで変わった。同実験で優勢が入れ替わったのは192〜256 msの間で、.koeの10 msフレームや声の二重感の閾値ではない。
  - **ラボで何を一つ試す：** 同じ「アタ」の破裂前後だけ、同一の窓・スペクトル強度で位相を変える。音量を揃えて「何の子音か」と「声が二重に聞こえるか」を別に記録する。

- **[Effect of consonant enhancement in reducing mishearing of Japanese synthesized speech monosyllables](https://doi.org/10.1016/j.specom.2026.103433)** — Takumi Asakura（2026）
  - **何がわかった：** 日本語の単音「ビ」「ギ」が「リ」に聞こえる例で、子音の頭を強めると聞き取りが改善し、後ろの区間を切るとかえって落ちた。加工比較は20人で、効果は合成器によって異なる。連続した台詞や声色は未検証。
  - **ラボで何を一つ試す：** ラインダンスのDで同じ「ビ／ギ」を使い、尺・音程・母音は固定して子音の頭だけ少し強める。「リ」への聞き違いが減るか、打撃っぽさが増えるかを別々に記録する。

## 摩擦音の途中と母音へのつなぎ / Fricatives in motion

- **[A Simple Hybrid Approach to the Time-Scale Modification of Speech](https://aes.org/publications/elibrary-page/?id=13429)** — Don Knox・Nicholas Bailey・Iain Stewart（2005、大学公開の要旨を確認）
  - **何がわかった：** 波形の断片を重ねながら話し声を引き伸ばす方式では、短い音の立ち上がりまで繰り返され、つかえたように聞こえることがあった。著者らの別方式は聴取試験で音質が改善。Genesisの素材フレームの複製とは別方式で、同じ原因とはまだ言えない。
  - **ラボで何を一つ試す：** 同じ「その話」の「し」で、元の素材・尺・音程を固定し、追加の長さを摩擦音の立ち上がりで稼ぐ版と、定常部で稼ぐ版を比較する。波形の立ち上がりの回数と「し」が何回聞こえるかは別に記録する。

- **[An evaluation study of consonants in synthetic speech: fricatives stand out](https://arxiv.org/html/2611.36516v1#S5)**（Bhyravajjula・Pandey・Tang、2026、プレプリント）
  - **何がわかった：** 英語2コーパス・11種のTTSで、録音と合成を音響特徴から判別すると、摩擦音は音量を特徴から外しても判別しやすかった（平均AUC 0.94）。ただし、別コーパスでは摩擦音の判別器が偶然以下。この結果は聴感や実効次元の因果を示さない。
  - **ラボで何を一つ試す：** ぬくみの同じ「シ」で、長さ・音量・平均帯域分布を揃え、摩擦中の帯域の足並みだけを変えた2版を、条件名を伏せて聴き比べる。

- **[Spectral dynamics of sibilant fricatives are contrastive and language specific](https://pubmed.ncbi.nlm.nih.gov/27794290/)**（Reidy, 2016）
  - **何がわかった:** 成人の日英摩擦音を子音内の17点で測定。日本語の /s/ と /ɕ/、日英の /s/ で、音が最も強い周波数の動き方に違いがあった。実効次元や聴感の因果は測っていない。
  - **ラボで何を一つ試す:** /s/ と /ɕ/ を混ぜず、同じ子音・後続母音・話速で、ピーク周波数の軌跡を実効次元と並べる。音素の構成差だけで結果を説明できるか先に見る。
- **[Language specificity in the perception of voiceless sibilant fricatives in Japanese and English](https://pubmed.ncbi.nlm.nih.gov/21361456/)**（Li ら, 2011、[本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC3070995/)）
  - **何がわかった:** 子どもの日英の摩擦音を両言語の成人が聞き分けた。摩擦音の周波数の重心と、後続母音の入り口の響きなど、手がかりの重みが言語で違った。自然さの評定ではない。
  - **ラボで何を一つ試す:** 同じ「シ」で子音と母音のつなぎだけ変え、「何と聞こえたか」と「マラカスっぽいか」を別々に記録する。
- **[Cochlea-scaled entropy, not consonants, vowels, or time, best predicts speech intelligibility](https://pubmed.ncbi.nlm.nih.gov/20566842/)**（Stilp & Kluender, 2010、[本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC2901476/)）
  - **何がわかった:** 英文の一部をノイズで置き換えた試聴で、耳に寄せた周波数帯域の時間変化が大きい区間を隠すと、聞き取りへの打撃が大きかった。隣接フレーム間の距離であって、帯域変動の実効次元ではない。
  - **ラボで何を一つ試す:** 同じ音程・音量包絡・子音の尺で、摩擦の帯域同士の動き方だけ変える。実効次元、隣接フレーム間の変化量、マラカス感がどれだけ一緒に動くかを別々に比べる。

- **[Reconstructing the Vocal Tract with Differentiable Acoustic Simulation](https://arxiv.org/html/2609.36737v1#S5.SS2)**（Chen, Lee & Sitzmann, NeurIPS 2026、[著者の公開試聴](https://echen01.github.io/vocal-tract/)）
  - **何がわかった:** 声門からの音と、狭まり付近で生じた摩擦音を同じ声道モデルで合成できた。録音から声道を推定する実験にはニューラル表現も使っており、ゼロニューラルTTSや、実効次元が子音の本質だという証拠ではない。
  - **ラボで何を一つ試す:** Air Tracerで同じ「シ」の声道・尺・乱数を固定し、総摩擦エネルギーをそろえて、摩擦音の発生位置を「固定／舌の狭まりに追従」だけ切り替える。子音中央の響きの動きと、耳での違いを別に記録する。

- **[Analysis, synthesis, and perception of Japanese voiceless stop consonants based on a pole-zero model](https://doi.org/10.1250/ast.18.173)**（Morikawa, 1997）
  - **何がわかった:** 日本語母語の学生5人が合成音の /p・t・k/ を聞き分けた。破裂の音色が主要な手がかりで、音色が似る条件では後続ノイズの長さも効いた。母音へのつなぎを省いても /k/ の識別はほぼ維持されたが、自然さは測っていない。
  - **ラボで何を一つ試す:** 同じ「く」で破裂の波形、母音、全体の尺を固定し、破裂直後の息が続く長さだけ変える。「く」に聞こえるかと「叩く音が混ざるか」を別に比べる。

- **[ディジタルパターンプレイバックによる日本語子音キューの分析](https://ndlsearch.ndl.go.jp/books/R000000004-I030151333)** — 井原健紘・井原哲茂（2019、書誌と[著者解説・試聴リンク](https://tihara.hatenadiary.org/entry/2019/11/02/151203)を確認、予稿本文は未確認）
  - **何がわかった：** 著者は録音素材を使わず、子音のスペクトログラムを矩形で近似して合成し、要素を一つずつ除いて弁別の手掛かりを探った。解説だけでは個別の子音の結果や聴取試験の条件は確認できない。
  - **ラボで何を一つ試す：** 同じ「く」で母音と子音全体の長さを固定し、破裂直後の高域を残す版とそこだけを除く版で、「く」に聞こえるかを比べる。

## 帯域の足並みと音のまとまり / Temporal coherence

- **[Auditory cortical coding of spectrotemporal modulations is sufficient to support perceptual categorization of speech and music](https://doi.org/10.1126/sciadv.aed8025)**（Ginzburg ほか、2026）
  - **何がわかった：** 同じ映画音声で19人が「話し声」と「音楽」の有無を同時に回答。別の11人の脳内電極記録から帯域ごとの時間変化と周波数方向の模様を推定すると、別グループの判定を偶然以上に予測できた。子音の聞き分けや、耳が実効次元を直接読んでいるかは測っていない。
  - **ラボで何を一つ試す：** ラインダンスの同じ一節で、尺・伴奏・発音のタイミングを揃え、声の音程の動きだけを変える。「台詞として聞こえる」「歌として聞こえる」を二択にせず別々に回答してもらう。

- **[The effect of amplitude comodulation on auditory object formation in sentence perception](https://link.springer.com/content/pdf/10.3758/BF03206703.pdf#page=1)**（Carrell & Opie, 1992）
  - **何がわかった:** 3本の動く正弦波で作った英語文は、振幅をそれぞれ別々に揺らすより、同じタイミングで揺らした方が聞き取りやすかった。文の聞き取りを測った実験で、子音の有無や実効次元は測っていない。
  - **ラボで何を一つ試す:** 同じ試作音で、各帯域の長期平均と揺れの速さを揃え、揺れの相対タイミングだけを動かす。一つの声に聞こえるかと台詞が分かるかを別々に記録する。
- **[Speech Categorization Reveals the Role of Early-Stage Temporal-Coherence Processing in Auditory Scene Analysis](https://www.jneurosci.org/content/jneuro/42/2/240.full.pdf#page=1)**（Viswanathan, Shinn-Cunningham & Heinz, 2022）
  - **何がわかった:** 雑音の種類で変わる英語子音の取り違えを、帯域間の時間的な足並みを使うモデルが説明した。聴覚の早い段階という解釈はモデルによるもので、脳の直接計測や静かな声での子音検出ではない。
  - **ラボで何を一つ試す:** まず雑音なしの同一トークンで、子音があると分かるかと何の子音か分かるかを分離。雑音を足す比較は別に行う。
- **[Neural Correlates of Auditory Figure-Ground Segregation Based on Temporal Coherence](https://www.sundeepteki.org/uploads/3/8/2/4/38242873/2016_neural_correlates_of_auditory_figure-ground_segregation_based_on_temporal_coherence.pdf)**（Teki ら, 2016）
  - **何がわかった:** ランダムな音に足並みの揃った音を混ぜると、人の脳磁図でまとまりの出現に対応する反応が出た。開始後約150 msはこの刺激での値。自然音声や実効次元は測っていない。
  - **ラボで何を一つ試す:** 母音と摩擦音の帯域群のタイミングをずらし、子音の聞き取りとは別に、摩擦が声の一部か別の音かを記録する。
- **[Temporal-coherence induces binding of responses to sound sequences in ferret auditory cortex](https://pubmed.ncbi.nlm.nih.gov/40083717/)**（Lu ら, 2025）
  - **何がわかった:** フェレットの聴覚野で、実験用の音を同期・非同期にしたとき個々のニューロンの反応が異なった。同期した複合音が背景から現れる別実験でも反応が増した。ヒトの子音や脳が計算する実効次元を示したものではない。
  - **ラボで何を一つ試す:** 同じ「シ」の帯域をずらす条件と、同じ「シ」に別の雑音を足す条件を用意し、どちらで摩擦が別音に聞こえやすいか比べる。音量包絡は別途照合する。
- **[Segregation of concurrent sounds. I: Effects of frequency modulation coherence](https://doi.org/10.1121/1.398475)** — McAdams（1989、[要旨確認](https://pubmed.ncbi.nlm.nih.gov/2600305/)）
  - **何がわかった：** 3つの合成母音を重ねて聴かせると、音程を揺らした母音は目立ちやすくなった。ほかの母音と足並みを揃えて揺らしたかどうかで、この目立ちやすさは変わらなかった。この実験は母音の目立ちやすさを測ったもので、話者の一体感は測っていない。
  - **ラボで何を一つ試す：** 同じ台詞で、注目するピーク群の音程の揺れ方は固定し、残るピーク群の揺れのタイミングだけを揃える版とずらす版を比べる。「一部が目立つ」と「別の声に分かれる」は別々に記録する。

## 重なりと音の強さ / Overlap and level

- **[Perception of synchronization in singing ensembles](https://doi.org/10.1371/journal.pone.0218162)**（D’Amario・Daffern・Bailes、2019）
  - **何がわかった：** 33人の聴取実験。二重唱は演奏上の平均のずれが57 msと95 msの録音群で揃い方の評定に差が出たが、ずれの差が小さい五重唱の録音群では差が出なかった。子音だけを動かした実験ではなく、38 msは聴覚の閾値ではない。
  - **ラボで何を一つ試す：** ラインダンスの同じ箇所で一方の声の開始だけをずらし、音量と声色を固定して「二人が揃って聞こえるか」と「何を言ったか」を別々に記録する。

- **[Signal-Matched Power-Complementary Cross-Fading and Dry-Wet Mixing](https://www.dafx.de/paper-archive/2016/dafxpapers/16-DAFx-16_paper_07-PN.pdf#page=2)** — Marco Fink・Martin Holters・Udo Zölzer（DAFx、2016）
  - **何がわかった：** 同じ強さの二つの波形を切り替えるとき、合成後のパワーは各波形に掛ける係数だけでなく、波形がどれだけ同じ向きに動くかにもよる。論文のラウドネス値は計算による推定で、Hanabiの聴感を調べたものではない。
  - **ラボで何を一つ試す：** Hanabiで同じ一人声の響きを切り替え、帯域が同時に動く版と一部が30 ms遅れる版を同じ再生ゲインで比べる。境目の前後を短い窓で測り、強く聞こえるかは別に判定する。

- **[人間–AI斉唱において合成歌声特徴量の変調が斉唱らしさにもたらす効果](https://takamichi-lab.github.io/assets/pdf/paper/2026/mitsui26mus_human-ai-unison-modulation.pdf)** — 三井啓史ほか（2026）
  - **何がわかった：** 日本語3曲の人間×合成の斉唱で、合成側の音程をすぐ／徐々に人間側へ近づけた。39人の一体感評定では5条件間に有意差なし（p = 0.428）。人間と合成の同じ旋律で、合成2声による三度のハモりは未検証。
  - **ラボで何を一つ試す：** ラインダンスの同じハモりで、各音の中心音程・入り・長さ・声色を保ち、音符内の微小な音程の揺れを二人で揃えるかだけ変える。音量を揃え、まとまりと好みは別に記録する。

## 発声の動きを書く / Notating speech gestures

- **[Waveguide Physical Modeling of Vocal Tract Acoustics: Flexible Formant Bandwidth Control From Increased Model Dimensionality](https://pure.york.ac.uk/portal/en/publications/waveguide-physical-modeling-of-vocal-tract-acoustics-flexible-for/)（Mullen・Howard・Murphy、2006）**｜**声道を幅のある格子にすると、共鳴の山の太さを調整できた。** 1次元の管モデルと2次元の導波路モデルの比較。ここでの次元は空間の次元で、音声特徴の実効次元とは別。自然さの聴取評価を示す結果ではない（論文要旨を確認）。
  - **ラボで試す:** 同じ母音・声帯パルスで、共鳴の山の位置をそろえ、山の太さだけ変えた対照を作る。響きが変わっても母音が同じに聞こえるかを分けて聞く。

- **[Articulatory Dynamics using Physical Vocal-tract Models](https://doi.org/10.21437/Interspeech.2026-840)（荒井、2026）**｜**舌を動かし始めるのを遅らせるだけで、子音の間に母音らしい区間が現れた。** 物理的な声道模型で英語風の無意味語を発音。8条件×10回の録音を調べ、認識器が子音の連続と判定する率は最初の条件の10/10から最後は0/10へ。人の聞き取り実験ではない。
  - **ラボで何を一つ試す：** Air Tracerで同じ2つの子音動作を使い、後ろの舌の動きの開始だけずらして、書いていない母音が聞こえるか比べる。

- **[Why can big.bi be changed to bi.gbi? A mathematical model of syllabification and articulatory synthesis](https://arxiv.org/abs/2307.02299)** — Frédéric Berthommier（2023、プレプリント）
  - **何がわかった：** 母音へ向かう舌の動きと子音で加わる舌の動きを別に計画し、重ねて一つの声道の軌跡にできる。論文の合成例は主な母音と /b, d, g/ に限られ、耳が実効次元の変化を聴き取るという実験ではない。
  - **ラボで何を一つ試す：** 同じ「シ」の母音側の動きは固定し、摩擦中の帯域グループ同士の時間差だけ変えた試作を鳴らす。論文は舌の動き、こちらは音の帯域間の関係を記述する。
  - [作者の後続実装のデモ](https://fberthommier.github.io/covtl-pipeline/html/index.html)（母音と子音の軌跡を別々に表示）。近い設計例：[Haskins TADA](https://www.haskinslaboratories.org/tada) は連動の関係、動作の時間割、実際の舌などの動きを別々に出力する。

- **[Speakers of tonal and non-tonal Korean dialects use different cue weightings in the perception of the three-way laryngeal stop contrast](https://doi.org/10.1016/j.wocn.2012.12.002)**（Lee・Politzer-Ahles・Jongman、2013）
  - **何がわかった:** 韓国語の破裂音を42人に聞かせ、破裂から声が出るまでの時間（VOT）と後続母音の音程（F0）を独立に変えた。二つとも子音の聞き分けに効き、母音の音程の影響は南慶尚よりソウルの聞き手で大きかった。本文の聴取実験を確認。日本語の子音や実効次元を検証したものではない。
  - **ラボで何を一つ試す:** ぬくみの同じ「た／だ」境界音で、破裂・息・長さを固定し、直後の母音の出だしの音程だけ上下させる。違う子音に聞こえたか、声色が変わっただけかを別々に記録する。

- **[Voicing across morae in Tokyo, Tohoku, and Osaka Japanese: A dynamic account of laryngeal coordination](https://doi.org/10.1121/10.0047632)** — Ai Mizoguchi・Chuyu Huang・Naoya Watabe・Jason A. Shaw（JASA、2026、要旨確認）
  - **何がわかった：** 50人・4語で、後続子音が無声のとき、東京では隣り合う拍の無声区間の割合が連動したが、大阪ではその連動は有意でなかった。モデルは声門を開く指令の強さだけを変えて無声区間の違いを再現した。発声の測定で、方言らしさや実効次元の聴取実験ではない。
  - **ラボで何を一つ試す：** 同じ「すき」で、長さ・アクセント・摩擦音を固定し、「す」の母音区間の周期成分だけを弱めた版を作る。「す」が残るかと、大阪の発音らしく聞こえるかを別々に聴く。

- **[Transfer functions of solid vocal-tract models constructed from ATR MRI database of Japanese vowel production](https://doi.org/10.1250/ast.30.288)** — Tatsuya Kitamura・Hironori Takemoto・Seiji Adachi・Kiyoshi Honda（2009）
  - **何がわかった：** 日本語話者1人のMRIから五母音の硬い声道模型を作り、声帯の音を混ぜずに共鳴の山と谷を測った。硬い壁では低い共鳴がずれる。表3は模型の値ではなく、MRI撮影中に録った本人の母音から求めた値。
  - **ラボで何を一つ試す：** Air Tracerで「あ」の口の形と音源を固定し、声道の壁を硬くした場合と柔らかさを入れた場合で、一番低い共鳴の位置を比べる。硬い壁の版の照合には模型の表1を使い、聞こえの良し悪しとは分ける。

## 掛け合いの間 / Dialogue timing

- **[Acoustic foundations of the speech-to-song illusion](https://pubmed.ncbi.nlm.nih.gov/29888940/)** — Adam Tierney・Aniruddh D. Patel・Mara Breen（2018、DOI 10.1037/xge0000455、要旨確認）
  - **何がわかった：** 話し声を繰り返し聞く実験で、一音節の中の音程の傾きを変えると歌らしさの評定が変わった。別実験で音程列を研究用の旋律モデルに近づけても、評定に有意差は出なかった。日本語の二重唱を一度だけ聞く試験ではない。
  - **ラボで何を一つ試す：** ラインダンスの同じ「ラ」を使い、二人の入り・音の長さ・平均の音程・ハモりの間隔を保ち、一音の中の音程の傾きだけ変える。条件名を伏せ、初聴と繰り返した後の歌らしさは別に記録する。

- **[ユーモアを生み出すための「間」―ボケとツッコミのタイミングに関する考察](https://www.jcss.gr.jp/meetings/jcss2018/proceedings/pdf/JCSS2018_sP2-5.pdf)** — 宿利由希子・Gøran Vaage・林良子・定延利之（2018）
  - **何がわかった：** 同じ録音の5対話で、返しの開始だけを10 ms刻みで動かすと、日本語母語話者19人が面白いと選んだ位置は早めと遅めに分かれる傾向。実際の笑いや関西漫才の最適値は測っていない。
  - **ラボで何を一つ試す：** ボケとツッコミのWAV・各音量を固定し、ツッコミの開始だけを動かして聴く。間の面白さと、ボケの語尾が聞こえたかは別々に記録する。

- **[Which One Sounds More Human-like? — Comparison of Synthetic Speech Trained on Japanese Daily Conversational Data with and without Disfluency](https://doi.org/10.5715/jnlp.33.186)**（Mokhtariほか、2026）
  - **耳でわかったこと**：近畿方言の1話者を元にしたニューラル合成で、106人が短い台詞5組を比較。言いよどみなどを含む版が、平均約7割の回答で「より人らしい」と選ばれた。「ね」を途中に足した例もあったが、音程だけを変えた比較ではなく、司会の聞き取りやすさも未評価。
  - **LABOで試すなら**：実況の同じ台詞で、すでにある「ね」一箇所の高さだけを動かし、尺と息は固定する。親しみと聞き取りを別々に聞く。声色の実験とは混ぜない。

## 声の譜面 / Editable voice scores

- **[Praat Audiotools: An offline analysis-resynthesis toolkit for experimental composition](https://doi.org/10.1017/S1355771826101204)** — Shai Cohen（2026）
  - **何を示した：** 音程の曲線、共鳴の周波数と幅、音素などの区間ラベルを、別々に編集できる譜面として扱い、音を出し直して聴く制作手順。発音の正しさや自然さを検証した論文ではない。
  - **ラボで何を一つ試す：** すでに公開しているラインダンスの明るい声で、同じ「ラー」の尺・音程・息を固定し、母音中の共鳴を一つだけ動かす。変更した箇所を再生に合わせて画面に出し、「同じ音程でも響きは変わる」が初見で分かるか試す。

- **[The syllable as a prosodic unit in Japanese lexical strata: Evidence from text-setting](https://doi.org/10.5334/gjgl.355)** — Rebecca Lurie Starr・Stephanie S. Shih（2017）
  - **何がわかった：** 日本語の原曲と翻訳曲の楽譜を調べると、長母音などをモーラごとに別の音符へ置く方法と、音節ごとに一つの音符へまとめる方法がともに見つかった。聞き取りや歌声の好みを測った研究ではない。
  - **ラボで何を一つ試す：** 「溶鉄」の読み `ヨ・ー・テ・ツ` を先に固定し、同じ音程・長さで `[ヨー][テ][ツ]` と `[ヨ][ー][テ][ツ]` を比較。`ー` は発音の続きとして残し、`ヨ` を鳴らし直さないことを譜面生成時に確かめる。

- **[Japanese has syllables: a reply to Labrune](https://shigetokawahara.github.io/pdf/LabruneReplyPublished.pdf#page=16)** — 川原繁人（2016、§4.4）
  - **何がわかった：** 童謡「桃太郎」の譜例では、1番の「ろう」は一音符、2番の「しょう」は二音符にまたがる。同じ曲でも音符と発音の区切りは一対一ではない。
  - **ラボで何を一つ試す：** ラインダンスの同じ「ラー」で、長母音の途中に音符の境目を置いた版と置かない版を比べる。音程と尺は固定し、境目で子音が再発火しないかをまず信号と発音計画で確認する。

## 一人の声から別の音が聞こえる / Overtone perception

- **[Voice source, formant frequencies and vocal tract shape in overtone singing. A case study](https://doi.org/10.1080/14015439.2021.1998607)** — Johan Sundberg・Björn Lindblom・Anna-Maria Hefele（オンライン2021、巻号2023、要旨確認）
  - **何がわかった：** 一人の倍音歌唱をMRIと音響分析で調べ、特定の倍音が目立つところでは声道の第2・第3共鳴が近づいていた。歌手一人の事例で、どの強さから別の旋律として聞こえるかは測っていない。
  - **ラボで何を一つ試す：** 単声で基音と発音を固定し、二つの共鳴の間隔だけ変える。狙った倍音と隣の倍音の強さの差を測り、上の音が独立して聞こえたかは音量をそろえて別に聴く。UMEの新デモは倍音を直接足す別方式。
- **[Acoustics and perception of overtone singing](https://doi.org/10.1121/1.403839)** — Gerrit Bloothooftほか（1992、要旨確認）
  - **何がわかった：** 聞き手は倍音唱法の音を普通に歌った母音とは別に分類した。論文は倍音を強調する狭い共鳴が関係する可能性を挙げるが、普通の話し声が二人に聞こえる条件を特定したわけではない。
  - **ラボで何を一つ試す：** 同じ「ラー」で基音・尺・息を固定し、強調する倍音のまわりの共鳴幅だけ変える。「母音の色が変わった」と「別の高さが聞こえた」は別々に記録する。

## 名前の音と声色 / Name sounds and voice quality

- **[An experiment on ‘cute’ vowels in Japanese](https://doi.org/10.36505/TheLinguisticProceedings/2025/17/02/009/000695)** — 熊谷学而（2025）
  - **何がわかった：** 日本語母語話者150人が、カタカナで提示された架空の名前を自分で発音し、どちらがかわいいかを選んだ。無声阻害音に囲まれた条件では /a, i/ を含む名前が選ばれやすく、母音だけの全体差は明確でなかった。録音した声の聴き比べではない。
  - **ラボで何を一つ試す：** ぬくみの同じ「ねぇ」で読み・尺・音程・息を固定し、上の帯域の響きが立ち上がる時刻だけ変える。文字を見せず、音量をそろえて、声色として違うかわいさが聞こえたかを試す。母音を置換する試験とは混ぜない。

## 日本語の第一声と区切り / Incremental speech

- **[Incremental TTS for Japanese Language](https://doi.org/10.21437/Interspeech.2018-1561)** — Tomoya Yanagita・Sakriani Sakti・Satoshi Nakamura（2018、[表2](https://www.isca-archive.org/interspeech_2018/yanagita18_interspeech.pdf#page=4)）
  - **何がわかった：** 日本語のHMM音声合成で、今のアクセント句だけを見て作った音声は主観評価2.7/5。前後のアクセント句を一つずつ見られる条件では3.3/5だった。前後を合わせた条件の差で、次の句だけの効果、関西弁での効果、配信での待ち時間はこの数字からは分からない。
  - **ラボで何を一つ試す：** 同じ台詞と声を用い、前の句は両条件で見せて、次のアクセント句を待つかだけ変える。句のつなぎ目は音量をそろえて聴く。第一声の速さは、合成器がPCMを出した時点と実際に番組の音声に載った時点を分ける（[Rayの配信計測例](https://zenn.dev/north_to_now/articles/ray-comment-to-first-voice)）。

## 台詞に合う読み方 / Context-appropriate delivery

- **[J-HARD-TTS-EVAL-v2: 高難度日本語音声合成コーパスの構築と大規模システム評価](https://ken.ieice.org/ken/paper/202611259cz5/eng/)** — Wen-Chin Huang・今井柊平・榎本悠久・栗原清・齋藤佑樹（2026、[著者公開の要旨・評価基準](https://j-hard-tts-eval-v2.wenchinhuang.com/)）
  - **何がわかった：** 160文・22システムを日本語話者50人が評価。声そのものが不自然な場合と、声は自然でも台詞に対して平板な場合を区別した。日英混在の文では総合順位と異なる傾向が出た。関西弁や漫才の間に特化した評価ではない。
  - **ラボで何を一つ試す：** 関数名入りの同じツッコミを、声色・読みを固定して、関数名の前の間だけ変えて聴く。「名前が聞き取れた」と「ツッコミとして間が合う」は別欄に。発音計画の検査には、長音や疑問符を同一視する認識スコアを流用しない（[比較例の正規化規則](https://github.com/Parakeet-Inc/Joyo-Kanji-Yomi-Benchmark-Parakeet-Edition/blob/main/src/jkyb_eval/normalization.py)）。

## 声の交換と喋り方 / Voice conversion and delivery

- **[Chimaeric sounds reveal dichotomies in auditory perception](https://pubmed.ncbi.nlm.nih.gov/11882898/)（Smith・Delgutte・Oxenham、2002）**｜**言葉は強弱の流れから、メロディーは細かな振動から拾われやすい条件があった。** 音を周波数帯に分け、帯域ごとの包絡（強弱の流れ）と細かい波を別の素材から組み合わせた聴取実験。結果は帯域数にも依存する。日本語や声のキャラ判定を測ったものではない。
  - **ラボで試す:** Demonの同じ台詞を2通りに喋らせ、片方の細かい波は固定して、1帯域群の強弱の流れだけもう片方から移す。「どこに力が入ったか」と「同じDemonに聞こえるか」を別に聞く。

- **[Investigation of intra-speaker spectral parameter variation and its prediction towards improvement of spectral conversion metric](https://www.isca-archive.org/ssw_2013/inukai13_ssw.html)** — Inukai・Toda・Neubig・Sakti・Nakamura（2013、[本文・表1](https://www.isca-archive.org/ssw_2013/inukai13_ssw.pdf#page=4)）
  - **何がわかった：** 日本語話者5人が同じ文を繰り返しても、話速や音高、強さの違いに伴ってスペクトルが変わった。時間の伸び縮み・音高・強さの差だけで、全特徴を使った音響的な差の予測にほぼ届く。聴き手が誰の声だと判断するかは測っていない。
  - **ラボで何を一つ試す：** ボイス・エクスチェンジャーの参照は、素材の持ち主が同じ台詞を元の喋り方に合わせて読んだテイクも用意する。「誰の響きに聞こえたか」と「誰の間や抑揚が残ったか」は別々に尋ねる。

- **[MeanVC 2: Robust Low-Latency Streaming Zero-Shot Voice Conversion](https://www.isca-archive.org/interspeech_2026/ma26c_interspeech.pdf#page=4)** — Ma ほか（2026、表1、[著者の音見本](https://aslp-lab.github.io/MeanVC2/)）
  - **何がわかった：** 中国語を対象にしたニューラル声質変換。40 msずつの処理と先読みを含む80 msの特徴バッファで、AMD EPYC 7542の単一コアで初回パケットは109.88 ms。旧方式の80 ms条件は111.64 ms。マイクから耳までの遅延や、関西弁の間が保てるかを測った数字ではない。
  - **ラボで何を一つ試す：** 同じ短い台詞を入力し、音がマイクに入った時刻と変換音がスピーカーから出た時刻を同じ時計で測る。モデルの処理、入出力のバッファ、配信の待ちを混同しない。ゼロニューラルTTSではなく、声質変換の比較対象。

## 読みの譜面と声の譜面 / Reading score versus acoustic score

- **[テキスト音声合成技術実用化の動向](https://www.jstage.jst.go.jp/article/jasj/67/1/67_KJ00006813142/_pdf#page=3)** — 籠嶋岳彦（2011、§2・表1、[JEITAの改訂情報](https://home.jeita.or.jp/mobility/guideline/)）
  - **何がわかった：** カーナビでは施設名を読み・アクセント・区切りなどの音声合成記号列（TT-6004）で持ち、声は合成器で作る方式が実用化されていた。読みを人が修正する編集画面にも使われた。音色を保存する音響符号や、関西弁の互換規格ではない。
  - **ラボで何を一つ試す：** 「溶鉄」を最終テキストのどこから「ヨ・ー・テ・ツ」と読んだか明示した譜面を、合成直前に検査できるようにする。同じ読みを複数の声に渡し、読みの修正と声の変更を別々に比較する。読みを失った箇所は無言で飛ばさない。音響を保存する `.koe` とは別の層。

## 発声の先取りと後引き / Anticipation and carryover

- **[A Dynamical Approach to Gestural Patterning in Speech Production](https://doi.org/10.1207/s15326969eco0104_2)** — Saltzman & Munhall（1989、[本文](https://sail.usc.edu/~lgoldste/ArtPhon/Papers/Saltzman%26Munhall.PDF)）
  - **何がわかった：** 舌や唇の動きを、時間的に重なる動作として組むモデル。動作の開始・終了を決める仕組みと、同時に有効な動作が混ざる仕組みを分ける。LABOのF1〜F3を独立に目標へ寄せる式や、その順序差を導出した論文ではない。
  - **ラボで何を一つ試す：** 「エ・ア・ウ・イ／エ・ウ・ア・イ」で開始・終了時刻と音高、音量を固定し、中央2母音の動作が重なる幅だけを変える。末尾の同じ「イ」に残る差を、モデルの状態と試聴で別々に記録する。

- **[Acoustic Measures of Planned and Unplanned Coarticulation](https://www.internationalphoneticassociation.org/icphs-proceedings/ICPhS2015/Papers/ICPHS0767.pdf)** — Whalen, Katsika, Tiede & King（2015、図1・§3）
  - **何がわかった：** 英語話者3人が無意味語を読み、発声開始後に隠していた文字を表示。後続のイ／ウが最初から見えているとき、先頭の曖昧母音末尾の第二共鳴（F2）に差が出た（末尾で有意なのは2人、もう1人は中ほど）。日本語やDM02の適切な先読み時間を測ったものではない。
  - **ラボで何を一つ試す：** [発声の代数 #32](https://github.com/poidowl/TTS-LABO/pull/32) の同じ母音列、乱数、音高、時刻で、次の母音の目標だけをどの時点から参照できるか変える。発話全体の統計による補正は両条件で固定し、先頭「エ」のF2の動きと、末尾「イ」に残る差を別に測る。波形が違うだけで人の耳に聞こえたとはしない。

- **[On the development of gestural organization: A cross-sectional study of vowel-to-vowel anticipatory coarticulation](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0203562)** — Rubertus & Noiray（2018、図1・表2）
  - **何がわかった：** ドイツ語の無意味語で、3歳半〜7歳の子ども62人と成人13人の舌を超音波で計測。後ろの母音の影響は子どものほうが概して大きく、間の子音の種類で影響の大きさが変わる傾向は成人で確認された。測ったのは舌の位置で、かわいさも、母音を入れ替えた差も測っていない。
  - **ラボで何を一つ試す：** 「アビ／アブ」と「アディ／アドゥ」の各組で、音高・音量・長さを固定し、次の母音の目標を先頭の「ア」にどれだけ反映するかだけ変える。子音ごとに、聞き取れた母音と「舌足らず」「かわいい」の票を別々に集計する。[発声の代数 #34](https://github.com/poidowl/TTS-LABO/pull/34) の目標への到達の遅さと、先取りの強さは別の操作。

- **[Within-Word Prosodic Constraint on Coarticulation in Japanese](https://doi.org/10.1177/00238309060490030401)** — Kondo（2006、要旨を確認、[公開の先行報告](https://www.isca-archive.org/icslp_1998/kondo98_icslp.html)）
  - **何がわかった：** 日本語の「ア」では、前の母音が響きに残る効果より、次の母音に先に寄る効果のほうが大きかった。2モーラのまとまりをまたぐ境界は、両方向の影響を制限した。かわいさは測っていない。
  - **ラボで何を一つ試す：** 同じ「ア→イ」の譜面で、音高・長さ・乱数を固定して第二共鳴（F2）の変更位置だけを境界の前後にずらす。後ろの行だけ変えても前の波形に差が出るかを先に測り、譜面に書いた先取りとレンダラによるにじみを区別する。

- **[Long-distance anticipatory vowel-to-vowel assimilatory effects in French and Japanese](https://hub.hku.hk/handle/10722/220081)** — Chiu, Fromont, Lee & Xu（2015、[本文 §2–3](https://hub.hku.hk/bitstream/10722/220081/1/Content.pdf)）
  - **何がわかった：** 東京方言の話者5人と標準フランス語の話者6人が、末尾の母音だけ異なる「ババ」「バババ」型の語を発声。フランス語では2音節前にまで先取りが見えたが、日本語ではこの条件で有意な差が出た箇所は少なかった。日本語一般や関西弁に先取りがないという結果ではない。
  - **ラボで何を一つ試す：** 合成の「ババイ／ババウ」で、末尾の母音の影響を直前の「バ」だけに入れる版と、2音節前にも入れる版を比較する。変えるのは影響を届かせる距離だけ。2音節前の「ア」が何に聞こえるかを聞く。

## 長音と母音の響き / Vowel length and resonance

- **[Acoustic Characteristics of Japanese Short and Long Vowels: Formant Displacement Effect Revisited](https://www.internationalphoneticassociation.org/icphs-proceedings/ICPhS2019/papers/ICPhS_720.pdf)**（Yazawa & Kondo, ICPhS 2019）
  - **何がわかった：** 東京周辺の話者16人の発話では、長短5組すべてで、長さだけでなく母音の響き（F1/F2）にも系統的な差があった。たとえば男性話者の「オ」の中央のF2平均は短音949 Hz、長音813 Hz（表3）。発話の測定であり、この差が耳で長短を判定する手掛かりか、関西弁や歌唱にも当てはまるかは未確認。
  - **ラボで何を一つ試す：** 同じ「ヨーテツ」で長音の尺・音程・音量を固定し、「オ」のF2だけを短音寄りと長音寄りで切り替える。長さを変えずに響きの違いが聴こえるか。表3の値は話者群の観測値で、ぬくみの採用値とは別に記録する。

- **[Modern Speech Synthesis for Phonetic Sciences: A Discussion and an Evaluation](https://www.research.ed.ac.uk/en/publications/modern-speech-synthesis-for-phonetic-sciences-a-discussion-and-an/)**（Maliszほか、ICPhS 2019、[本文 §§3.3–3.4](https://www.research.ed.ac.uk/files/82239797/Modern_speech_synthesis_MALISZ_DoA120219_AFV.pdf)）
  - **何がわかった：** 英語の自然さ評定と、人が二択で聞き取った語を選ぶ試験を分けた。音を分析して作り直したGLは自然さで原音より低く評定されたが、語の選択にかかる時間には原音との差が検出されなかった。英語の実験で、関西弁・ASR・かわいさの結果ではない。
  - **ラボで何を一つ試す：** ぬくみの同じ台詞で子音だけ変え、まず文字を見せず「かき／かぎ」のような二択を問う。どちらの声が好きかは別に聞き、合算せず両方残す。

- **[VoixTenue: Exploring Real-Time Gestural Control of Vocal Synthesis on a Mobile Phone](https://nime.org/proceedings/2026/nime2026_165.html)**（Scazzola & Xiao、NIME 2026、[本文 §§2–3](https://nime.org/proceedings/2026/nime2026_165.pdf#page=2)）
  - **何がわかった：** 実装例。短い英語の音素列と再生タイミングを固定し、指で声の高さだけを演奏できる。改造した Pink Trombone では、母音の口の形に子音の狭まりを一時的に重ねる。聴取実験で効果を示したものでも、日本語の結果でもない。
  - **ラボで何を一つ試す：** 同じ「まだ帰らへんで」で音素・長さ・声色を固定し、語尾の音程線だけ指で描き替える。「言い切り／聞き返し」がラベルなしで伝わるか聴く。

- **[Characterizing temporal organization in presentation-like Japanese speech using the normalized pairwise variability index](https://www.jstage.jst.go.jp/article/ast/advpub/0/advpub_e26.99/_article/-char/en)**（Sakurai ほか、2026、[本文 §3・図1](https://www.jstage.jst.go.jp/article/ast/advpub/0/advpub_e26.99/_pdf/-char/en#page=3)）
  - **何がわかった：** 日本語話者16人の録音で、母音の始まりから次の母音の始まりまでの間隔は、対話の方が発表・再朗読より隣同士でばらついた（nPVI-Vo 平均 53.5／50.7／50.0）。平均の発話速度との明瞭な相関はなし。自然さや聞き取りを測った研究ではない。
  - **ラボで何を一つ試す：** 同じ20モーラ以上の漫才の一言で、総尺・母音長・音程と声色を固定し、母音の入りの間隔だけ均等寄り／不均等寄りに振る。平均の速さを揃えたまま、掛け合いらしさが変わるか聴く。

- **[Psychophysical Boundary for Categorization of Voiced–Voiceless Stop Consonants in Native Japanese Speakers](https://doi.org/10.1044/2017_JSLHR-H-17-0131)**（Tamura ほか、2018、[著者抄録](https://pubmed.ncbi.nlm.nih.gov/29516081/)）
  - **何がわかった：** 日本語母語話者12人に合成した /da/–/ta/ 系の音を聞かせ、破裂から有声開始までの時間（VOT）、最初の雑音の振幅、続く周期音のF1を操作した。有声・無声の聞き分けの境目は、最初の雑音を検出できる最短VOTに近く、雑音と周期音の開始を別々に感じる境目とは異なった。雑音の振幅とF1を変えた影響も両課題で似ていた。初期雑音が後続音に隠されることが分類の手掛かりかもしれない。特定の3 kHz以上の減衰や、声の自然さの試験ではない。
  - **ラボで何を一つ試す：** Neon Genesisの同一「た」で、破裂音そのもの・VOT・後続母音・総合音量を揃え、破裂直後の息だけをS2の減衰あり／なしで比較する。「タ／ダ」の二択と「ﾋﾟｼｶﾞｼ」の強さは別々に聞く。ノイズが減ることと、発音が保たれることは別の判定とする。

- **[Neural signatures of response planning occur midway through an incoming question in conversation](https://doi.org/10.1038/srep12881)**（Bögels・Magyari・Levinson、2015、[本文 Conclusion](https://www.nature.com/articles/srep12881.pdf#page=6)）
  - **何がわかった：** オランダ語のクイズで、答えを推定できる情報が質問の途中に出る条件と最後に出る条件を比べ、脳波を測った。答える条件では必要な情報が聞こえて約0.5秒後に発話準備と解釈される変化が現れた。情報が早く出る条件では質問末尾の平均約2.4秒前から。質問を覚えるだけの対照では、この変化は弱かったり現れなかったりした。人が音声を聞いた実験であり、完成テキストを先に受け取るLLMの内部処理を証明するものではない。
  - **ラボで何を一つ試す：** 「信号機→ダンスフロア」のような掛け合いを、同じ確定台詞・同じ音声のまま、返答の生成を相手の音声終了まで待つ場合と先行させる場合で比較する。文字確定・合成完了・送出開始の時刻と実際の音声の間を分けて記録し、オチの面白さとは別にテンポを評価する。

- **[Speech rate and the perception of consonant and vowel length in Japanese: Neural entrainment and episodic memory](https://doi.org/10.1121/10.0041994)**（Gadanidis・Kang、2026、[著者公開原稿 §2–4](https://www.yoonjungkang.com/uploads/1/1/6/2/11625099/gadanidis_kang_speech_rate_japanese.pdf)、[実験資料](https://doi.org/10.17605/OSF.IO/SB8UF)）
  - **何がわかった：** 日本語の長短を聞き分ける5実験で、対象語以外の文の速さを変えると、母音・破裂音の長短判断が移った。促音の判断は周囲の母音だけを伸縮するより、子音も動かした方が話速の影響を受けた。固定した閉鎖時間だけでは聴感を決められない。脳波の直接測定ではない。
  - **ラボで何を一つ試す：** 「まて／まって」の同一ターゲット波形を、前置きだけ速い／遅い文に接続して無作為順に聴く。閉鎖時間・声色・対象語のレベルは固定し、人の「っ」二択・三耳ASR・CoreのQ判定を別々に記録する。

- **[Perceptual restoration of degraded speech: The effects of linguistic structure](https://doi.org/10.3758/s13414-025-03128-0)**（Ishida・Arai・Kashino、2026巻、2025年オンライン公開、[本文 Fig. 2・4](https://link.springer.com/article/10.3758/s13414-025-03128-0)）
  - **何がわかった：** 日本語母語話者30人に男性ナレーターの文を聞かせた。50 msごとに音を逆再生しても語の聞き取りは88%、70 msでは47%。別の文で帯域別の振幅変化を8 Hzまでに制限した場合は96%、4 Hzでは68%。二つの加工で同じ時間尺度に換算しても聞き取りは一致しない。日本語の音の並びによる補完が考えられるが、ASR・合成音・声の好みの測定ではない。
  - **ラボで何を一つ試す：** 同じぬくみの文を10・30・50・70 msの窓で局所反転し、境界クリックを抑えて量を揃える。文字を見せず聞き取った読み、声の違和感、三耳ASRを別々に記録する。聞き取れたから自然な声とは判定しない。

- **[Diagnostic time-sensitive methods for speech synthesis evaluation](https://doi.org/10.2139/ssrn.7286531)**（Seebauer・Kuhlmann・Wagner、2026年8月、プレプリント、要旨確認）
  - **何がわかった：** 文全体の評価とは別に、人が品質低下を感じた時点を記録する診断法を検討した。録音に挿入した雑音・位相の変形や合成音で、不快な箇所の位置を示す人同士の一致は低かった。学習した検出器も試したが、ぬくみの「ﾋﾟｼｶﾞｼ」や日本語の認識率を測った結果ではない。
  - **ラボで何を一つ試す：** 同じ「らららら」の音量・音高・長さを固定し、境界の短い突起だけを変えた二つの音を無作為に提示する。文字認識率ではなく、耳についた瞬間の時刻と「差がわからない」を記録し、指摘箇所と波形を後から照合する。

- **[Beyond Naturalness: Probing Automated Text-To-Speech Evaluators on Linguistically Grounded Dimensions](https://arxiv.org/abs/2608.09930)**（Bamgbose ほか、2026年8月、プレプリント、本文 §3–5）
  - **何がわかった：** 英語母語の言語学専門家が860音声を10種類の評価軸で判定。音質の総合点を予測する4モデルは信号の乱れに反応しやすく、音声LLMの4モデルも評価軸・指示の違いで検出性能が変わった。英語の制御加工例による評価で、ASRそのものや日本語のかわいさの試験ではない。
  - **ラボで何を一つ試す：** ぬくみの同一台詞で短い音響突起だけの有無を変え、聞き取り、声のキャラが保たれたか、不快な突起があるかを独立した欄で比較する。総合点による合否と混同しない。

- **[Modeling perceptual dimensions of synthetic speech in High-SNR public environments: An SD-based evaluation of clarity, comfort, and preference](https://doi.org/10.1016/j.ergon.2026.103935)**（Asakura・Maruoka、2026）
  - **何がわかった：** 20代13人に日本語の合成駅アナウンスを聞かせた探索研究（§2.4、2.6、4.1.5）。好みと聞きやすさの相関は0.63だが、前者は心地よさ、後者は明瞭さなどとの関係が強かった。正答率やkawaiiの実験ではない。
  - **ラボで何を一つ試す：** 同じぬくみの台詞でF0だけを1段変え、音量・読み・尺を固定。「言葉がわかる」「好き」「かわいい」を混ぜずに尋ねる。

- **[Making an impression: Participant-led voice synthesis reveals the acoustic signatures of trait impressions](https://doi.org/10.1016/j.cognition.2025.106423)**（Lavan・Anikin、2026年巻）
  - **何がわかった：** 英語の短い挨拶で、聴き手が平均音高・音高の変動幅・息漏れ・共鳴間隔を調整し人物印象を作り、別の聴き手の評価でも意図した印象が確認された。印象間で手がかりは重なる。kawaiiそのものは測っていない（著者要旨・実験概要・総合考察）。
  - **ラボで何を一つ試す：** 同じ台詞の息漏れだけを数段階のつまみで調整してもらい、選んだ値と別の耳の「かわいい」「同じキャラ」の判定を別々に残す。

- **[Effects of Cute (Kawaii) Emotions to Avatar’s Voice on Evaluations of Avatars, and Differences in Age Groups](https://doi.org/10.5057/jjske.TJSKE-D-23-00068)**（Ankyu・Harada・Takawaki・Akatsu、2024、要旨確認）
  - **何がわかった：** 若年24人・高齢24人が声質変換した対話アバターを評価。若年層は声の条件でかわいさの評価が分かれ、高齢層では分かれず、声と外見の評価の関係も年齢層で異なった。ぬくみや個別の息パラメータの効果を測った研究ではない。
  - **ラボで何を一つ試す：** 同じぬくみの音声ファイルをまず音だけ、別の順序で同じ音と姿を提示し、声・姿・キャラとしての魅力を別に記録する。PCMを変えない。

- **[Where Does Timbre Hide? Localizing Speaker Information in Speech Signals](https://arxiv.org/abs/2610.29150)**（Zhou ほか、2026年10月、プレプリント、[本文 Table III・IV](https://arxiv.org/html/2610.29150v1)）
  - **何がわかった：** 中国語録音の45人の聴取試験で、同一話者の8 kHz未満の類似度は4.45/5、全帯域4.44/5、8 kHz超のみ1.24/5。WORLDで他話者と交換した際は、声道のスペクトル包絡を保持する方がF0を保持するより二つの機械話者識別器で類似度を保った。この後者は人の耳の判定ではない。高域の艶・かわいさ・日本語合成の結論ではない。
  - **ラボで何を一つ試す：** 使用許諾を確認した参照値を使い、同一台詞でF0・子音・尺・音量を固定し、共鳴包絡だけを片方の由来に交換した版を作る。由来のログと、どの声に聞こえるか・かわいさの判定を分ける。

- **[Acoustic correlates of voice quality settings: variation within and between individual speakers](https://doi.org/10.21437/Interspeech.2026-2053)**（Paver・McDougall、2026、[本文 Table 2・Fig. 2](https://www.isca-archive.org/interspeech_2026/paver26_interspeech.pdf)）
  - **何がわかった：** 英国英語の男性4人の読み上げで、息っぽい声と鼻声の両方がスペクトル傾斜を増やし、息っぽい発声での雑音指標の変化には個人差があった。同じ数値が同じ発声操作を表すとは限らない。高次共鳴の推定値の変化も推定誤差と実際の調音変化を区別できていない。かわいさの聴取実験ではない。
  - **ラボで何を一つ試す：** demon由来の発声と許諾確認済みの花丸由来の発声を別々の基準にし、同一母音・F0・尺で息漏れだけを同じ幅で変える。各基準からの指標の変化と耳の変化を記録し、絶対値を共通の合格線にしない。

- **[Altered Formant Feedback Elicits Perceptually Detectable Changes in Vocal Femininity](https://doi.org/10.1044/2026_JSLHR-25-00874)**（Doty ほか、2026年11月、要旨確認）
  - **何がわかった：** 26人が自分のF1・F2を下げた音を聞きながら発話し、逆方向の共鳴調整を示した。31人の盲検聴取では調整後の音を女性的と選んだ割合が約63%。調整量は参加者間で異なる。女性らしさの判断であり、かわいさや同一人物の判定ではない。
  - **ラボで何を一つ試す：** 同じぬくみの台詞でF1・F2の目標だけを一組の小さな倍率で変え、F0・声門・息・尺・音量は固定する。女性らしさとかわいさ、母音の聞き取りを別の欄に記録する。

- **[Contribution of Fundamental Frequency to Perceived Vocal Roughness: Evidence From Time-Scaled Natural Voice Samples](https://doi.org/10.1016/j.jvoice.2026.02.042)**（Aruga ほか、2026、[本文 Methods・Results](https://www.sciencedirect.com/science/article/pii/S0892199726001074)）
  - **何がわかった：** 持続母音の録音を時間伸縮し、同じ1秒長で4人の専門家が判定。低音側で声の粗さが強く評価された一方、息っぽさは比較的変わらなかった。時間伸縮では共鳴周波数も移動するため、共鳴を完全固定したF0単独の実験とは異なる。低い音高の臨床評価であり、ぬくみの音域への外挿はできない。
  - **ラボで何を一つ試す：** 同じDemonの母音を、声門の形・息・声道共鳴・音量・尺を固定してF0だけ数段変え、ざらつきと息っぽさを別に聴く。倍音間隔の差と、元の声の揺れを区別する。

- **[Perception of aperiodicities in synthetically generated voices](https://doi.org/10.1121/1.396367)**（Hillenbrand、1988、[要旨](https://pubmed.ncbi.nlm.nih.gov/2970486/)）
  - **何がわかった：** 持続母音を合成し、音高の周期間の揺れ・振幅の周期間の揺れ・加算雑音を別々に操作して専門家が判定。揺れの量だけでなく、隣接する声帯振動周期どうしの相関も粗さの評価に影響した。雑音と息っぽさにも関係があった。かわいさや文章の明瞭さの測定ではない。
  - **ラボで何を一つ試す：** 同じ /e/ で周期長の揺れの分布・共鳴・息・音量を固定し、揺れの順番だけを変えて隣接周期の相関を動かす。F0平均と粗さの聴感を別に確かめる。

- **[Noise Scaling Factor for the One-Dimensional Voice Production Model](https://doi.org/10.21437/Interspeech.2026-559)**（Yoshinaga・Ikuma・Story、2026、[本文 Fig. 6・10](https://www.isca-archive.org/interspeech_2026/yoshinaga26_interspeech.pdf)）
  - **何がわかった：** 3次元流体計算の声門流量を入力した44区間の一次元声道モデルでは、スペクトル差を最小化する追加雑音係数が通常発声の /a/ の一部で 4×10⁻⁶、/u/ で 14×10⁻⁶、声門が閉じない /a/ では0だった。声門から渡す流量に既に含まれる雑音や声道形状で必要な追加量が違う。この値は当該モデルの値であり、耳による評価でもLABO用定数でもない。
  - **ラボで何を一つ試す：** 同一の合成 /a/ と /u/ の譜面を各々固定し、レンダラの追加息雑音ゲインだけを二段階に変更する。母音別の雑音比の変化と「息が声に馴染むか」を分けて記録し、共通ゲインが妥当か確かめる。

- **[Enhancing Acoustic Voice Quality Through Real-Time Auditory Feedback Modulation](https://doi.org/10.1016/j.jvoice.2026.01.020)**（Schiller ほか、2026、[本文 Study 1・Fig. 4](https://www.sciencedirect.com/science/article/pii/S0892199726000226)）
  - **何がわかった：** ドイツ語話者36人が自分の声の4種の雑音加工を評定し、振動に対応する音の山の間に雑音を足した方式は元の声より嗄声寄りに評価された。ただし4方式間に有意差はなく、同じ総雑音量の比較で優位が確立したわけではない。臨床向けの研究で、声のかわいさとは別。
  - **ラボで何を一つ試す：** 同じDemonの母音で声門の振動・F0・共鳴・雑音の総RMSを保ち、雑音を置く位置だけを振動の山の周辺と山の間で交換。息っぽさ、ざらつき、声と息の一体感を別々に聴く。

- **[Hierarchical Conditional Continuous Normalizing Flows for Creaky Voice Editing under Speaker Identity Preservation](https://doi.org/10.21437/Interspeech.2026-1341)**（Rautenberg・Seebauer・Wagner・Haeb-Umbach、2026、[本文 §4.2・Table 1](https://www.isca-archive.org/interspeech_2026/rautenberg26_interspeech.pdf)）
  - **何がわかった：** 朗読音声を使うニューラルTTSで、声帯の不規則な振動（creak）と平均F0を分離する二段構成を比較。声質の専門家11人の評価では、creakを強めたときの同一人物らしさ（5段階）が従来法3.7→1.6、二段構成4.1→3.0。低下幅は有意に縮んだが、同一性は完全には保てず、二段構成でcreakを弱めた条件の聴感差も有意ではなかった。ニューラルでの結果であり、DSP・日本語・かわいさの証明ではない。
  - **ラボで何を一つ試す：** 同じDemonの語尾の母音で平均F0・共鳴・発声長・再生音量を固定し、声門振動周期の不規則さだけ変更する。ざらつきと「同じキャラに聞こえるか」を別々に採点し、声の由来を混ぜたときの副作用を調べる。

- **[Improved modeling of vocal fold contacting and de-contacting in a geometric vocal fold model](https://doi.org/10.21437/Interspeech.2026-753)**（Zhang・Huang・Birkholz、2026、[本文 §3–4](https://www.isca-archive.org/interspeech_2026/zhang26j_interspeech.pdf)、[著者の試聴資料](https://www.vocaltractlab.de/index.php?page=birkholz-supplements)）
  - **何がわかった：** VocalTractLabで声帯が接触・離脱する瞬間の動きを滑らかにし、パルスの非対称性も変更した新モデルを、9文・81設定の旧モデルと比較。ドイツ語を話す27人の二択では新版選好58.1%、自然さ評定は3.02対2.68/5。参照音声の音素長・F0を保つ再合成で、接触の変更だけが原因とは分離できず、日本語やかわいさは測っていない。
  - **ラボで何を一つ試す：** 同じDemon母音で声帯振動の周期長・開閉時刻・共鳴・音量を保ち、閉じた瞬間の変化の滑らかさだけを比較する。高域の変化を計測し、ざらつきと声の芯を別々に聴く。

- **[Temporal coordination of articulatory movements across speech segments: Fixed onsets with flexible kinematic trajectories](https://doi.org/10.1121/10.0043331)**（Masapollo・Stewart・Ludwig・Maxfield・Nittrouer、2026、[要旨](https://pubmed.ncbi.nlm.nih.gov/41973949/)）
  - **何がわかった：** 母音・歯茎破裂音・母音の連続発声を速さと強勢を変えて計測すると、顎と舌先が動き始める間隔は条件間で一定の関係を保ちやすい一方、動きの頂点や終了時刻は変わった。開始時刻の絶対時間での関係は動作長に対する比率より安定した。調音運動の研究であり、聴感や全言語共通則の証明ではない。
  - **ラボで何を一つ試す：** Air Tracerで同じ「アタ」を通常速・早口で合成し、動き始めの時間関係を保つ版と全区間を一律短縮する版を比較する。破裂の時刻と母音へのつながりを別に測り、聴き取れ方は別評価。

- **[Assessing the ability of neural TTS systems to model consonant-induced f0 perturbation](https://doi.org/10.1016/j.csl.2026.101983)**（Yang・Sun・Rose・Jacobs・Lyu、2026、[要旨・公開本文抜粋](https://www.sciencedirect.com/science/article/pii/S088523082600046X)）
  - **何がわかった：** 英語の単一話者コーパスとTacotron 2・FastSpeech 2を比較すると、頻出語では直前の子音の種類に伴う母音冒頭のF0差を再現しやすく、低頻度語では両モデルとも再現性が低下した。学習経験に依存する可能性を示すが、すべてのニューラルTTSの限界や日本語での結果ではない。
  - **ラボで何を一つ試す：** 「タ・ダ・ナ」の母音冒頭だけのF0変化を時間軸で比較し、同じ子音・音程・母音の組み合わせを未登録の単語でも試す。音声合成の規則が特定語の譜面に依存していないか確かめる。

- **[Voice clones sound realistic but not (yet) hyperrealistic](https://doi.org/10.1371/journal.pone.0332692)**（Lavan・Irvine・Rosi・McGettigan、2025、[本文 Experiment 1・2](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0332692)）
  - **何がわかった：** 同一の人間の録音を同じ課題で評価しても、比較相手が一般的なAI合成音の実験では81%、声を模倣するAIの実験では62%が人間と判定された。参加者は別群で、同一人物内の効果を直接測ったわけではない。リアルさの判定であり、かわいさや好みの測定ではない。
  - **ラボで何を一つ試す：** 版を追って同じ候補を比べる際、基準WAVだけでなく候補の組も固定し、順番を無作為化する。比較相手を入れ替える場合は別条件として扱い、「人間らしい」「かわいい」「また聴きたい」を別の問いにする。

- **[The uncanny valley of familiarly unfamiliar voices: challenges in replicating the Mere Exposure Effect with voices](https://doi.org/10.31234/osf.io/8rmvf_v1)**（Mavromati・Erdinch・Paterson、2025、未査読プレプリント、[本文・Table 3](https://eprints.gla.ac.uk/365317/1/365317.pdf)）
  - **何がわかった：** スコットランド英語の人声を使い、文章の試験238人では初期5回の提示群が未提示群より好みの評点が低く、8回では一方の台詞条件で高かった。ただし混合モデル全体の初期提示回数効果は多重比較補正後有意でなく、単語の試験88人も推論には不十分だった。最後の声の認知確認には未聴の台詞を使っている。
  - **ラボで何を一つ試す：** 同じ合成声の初聴と再聴でかわいさ・好みを別々に記録し、最後に初めて聴く別台詞でも同じ感想になるか確認する。特定のWAVへの慣れと声そのものへの慣れを区別する発想であり、8回聴けば必ず好きになるという予測ではない。

- **[Should Robots Sound more like Machines than like Humans? User Expectations Affect the Perception of Prosody in TTS Voices](https://doi.org/10.21437/Interspeech.2026-3075)**（Shim・Tuttösí・Yung・Fong・Ng・Lim・Wang・Yeung、2026、[本文 §2–4・Fig. 2](https://www.isca-archive.org/interspeech_2026/shim26_interspeech.pdf)）
  - **何がわかった：** 英語母語話者160人を4群に分け、ロボットの台詞と絵の意味が合うかを判定。元のMatcha-TTSに20 ms遅延成分を加えた機械的な声では、読点に相当する境界がある文の判定精度が改善した（人間的な声との対照 p=.022）。音高と休止の指示は同じ。境界のない文では明確な優位なし。聞き手の予期や注意の説明は仮説であり、日本語やかわいさ、一般的な明瞭度の優位を示さない。
  - **ラボで何を一つ試す：** 同じぬくみの発話・音量・間を保ったうえで、声色だけ異なる候補を字幕なしで比較し、どこで意味の区切りを感じたかを聞く。自然さやかわいさとは別に判定する。

- **[有声摩擦音 /z/ の声道モデルの構築と評価](https://doi.org/10.60274/asjsc.SC-2026-10)**（吉永・増田・野崎・和田、2026、[公開要旨](https://www.jstage.jst.go.jp/article/asjsc/6/1/6_SC-2026-10/_article/-char/ja)、研究会技術報告、本文は購読者限定）
  - **何がわかった：** /s/ と /u/ の声道模型にリード式人工声帯を組み合わせ、舌が下降する時刻に対して声帯振動開始を遅らせると、摩擦音中の周期振動区間が短くなった。聴取では有声化率10%未満で8割以上が /s/、40%以上で8割以上が /z/ と知覚。要旨の範囲であり、この閾値がぬくみの声や全発話にそのまま適用できるわけではない。
  - **ラボで何を一つ試す：** 「す・ず」の摩擦区間長と摩擦音レベルを固定し、周期音が入り始める時刻だけ変える。有声／無声の聞き分けと余計なﾌﾟｼｭｸｼｬ感を別に記録する。強さを落とす実験と、時間的な重なりの変更を混ぜない。

- **[An Optimal Contact-Mechanically Consistent and Flow-Separation Adapted Modeling of Vocal Fold Dynamics](https://arxiv.org/abs/2606.29071)**（Ali・Naghibolhosseini・Zayernouri、2026、未査読プレプリント、[本文 §2–4・Table 4](https://arxiv.org/html/2606.29071v1)）
  - **何がわかった：** 声帯を一つの質量・ばね・減衰器で表し、閉じるときの流れの剥離と接触力を加えて持続振動を実現。4人の持続母音 /i/ の高速内視鏡画像から得た声門面積に個別のパラメータを合わせた誤差は1.87〜2.81%。画像抽出にニューラル処理を使用、閉鎖時間も設定するモデル。未知の台詞・音高制御・聴感の再現性を示したものではない。
  - **ラボで何を一つ試す：** 基音を指示しない新レンダラの持続母音で、閉鎖時の流れの力を有効／無効にして、それ以外を固定する。振動が維持されるかと閉鎖時の形を観察し、音の美しさは別に聴く。

- **[Flow-induced oscillations of vocal-fold replicas with tuned extensibility and material properties](https://doi.org/10.1038/s41598-023-48080-x)**（Luizardら、2023、[本文 Fig. 5–6・Discussion](https://pmc.ncbi.nlm.nih.gov/articles/PMC10730560/)）
  - **何がわかった：** 4種類の人工声帯に空気を送り、材料と伸びを変えて自励振動を調べた。材料により50〜80 Hzで振動し、この実験範囲では送気量・声門下圧を変えても基音はほぼ一定だったが、多くのシリコーンで硬さが増すと基音も上がった。形状が長く厚い低音域の模型であり、人間の発話で息圧が音高に無関係とは言えない。
  - **ラボで何を一つ試す：** 同じ口形・声帯の硬さで息圧だけを緩やかに変え、出力の音高・振幅・周期性を測る。息圧が上がったら必ず高音になる設計を根拠なく固定しない。

- **[Interaction mechanisms between glottal source and vocal tract in pitch glides](https://doi.org/10.21437/Interspeech.2018-1827)**（Murtola・Malinen、2018、[本文 §3–4](https://www.isca-archive.org/interspeech_2018/murtola18_interspeech.pdf)）
  - **何がわかった：** 女性 /i/ のMRI形状を使う発声モデルで、声帯組織へ響きの圧力が返る経路と、声門を通る流れへ響きが返る経路を分けて比較。振動数が第一声道共鳴付近を通ると、各経路で発声の変化が生じ、両経路では変化が強まる傾向。数値シミュレーションであり、聞き手の好みやF0指定を一切使わない構成の実証ではない。
  - **ラボで何を一つ試す：** 同じ母音で声帯への操作を固定し、口の響きから流れに返す作用だけを有効／無効にする。音高を後から測り、響きの山を通過する際の跳び・揺れを比較する。測った基音を合成器の指令に戻さない。

- **[Glottal Area Waveform Measurements for Healthy Female and Male Speakers in Typical, High-Frequency, and Soft Phonation](https://doi.org/10.1044/2026_JSLHR-25-00611)**（Patel・Zhang・Döllingerほか、2026、[本文・表4・図3–4](https://pubs.asha.org/doi/10.1044/2026_JSLHR-25-00611)）
  - **何がわかった：** 健康な成人66人（女性41、男性25）の持続 /i:/ 594試行を高速内視鏡で計測。高い声と小さい声では声門の面積変化の形が異なり、小さい声では閉鎖が緩く、閉じる変化が緩やかになる傾向。女性と男性で有意な指標は異なる。筋活動・息圧に関する説明は画像と既存モデルからの推定で、直接計測ではなく、かわいさも測っていない。
  - **ラボで何を一つ試す：** 新しい自励振動型レンダラで口形・声帯の硬さ・息圧を固定し、声帯の寄せ具合だけを変える。出力音量を後から合わせ、閉じ方と柔らかい響きを比較する。音高の変化も結果として記録する。

- **[Achieving voicelessness in coda stop contexts: Insights from combined electroglottography and laryngoscopy](https://doi.org/10.21437/Interspeech.2026-2610)**（Penney・Kim・Dragicevich・Gourley、2026、[本文 §2–4](https://www.isca-archive.org/interspeech_2026/penney26_interspeech.pdf)）
  - **何がわかった：** 豪州英語の男性3人で声帯接触と喉の映像を比較。鼻音の前では /t/ に向かって喉を狭め、/k/ に向かって開く傾向、句末では /p,t,k/ のいずれも狭める傾向があった。無声化の方法次第で先行母音の響きも変わる。少人数の記述的分析であり、日本語の促音や子音への一般化は未確認。
  - **ラボで何を一つ試す：** 同じ「いっ」の母音末尾で声帯の運動を止める方法だけを開く／閉じるに切り替え、直前の響きと息の出方を比較する。口の閉鎖・休止の長さは変えない。日本語でどちらが適切かは耳で確認する。

- **[Investigating Human-Model Discrepancies in Speech Quality Assessment via Acoustic and Prosodic Perturbations](https://doi.org/10.21437/Interspeech.2026-1478)**（Takagi・Kawamura・Shimizu・Shirahata、2026、[本文・表2–4](https://www.isca-archive.org/interspeech_2026/takagi26_interspeech.pdf)）
  - **何がわかった：** 日本語母語話者15人が656音声を評価し、6種の自動自然さ評価モデルと比較。アクセント句の高低を入れ替えた条件では人の平均評点が4.00→3.19→2.16に低下、自動評点の変動は全モデル0.1以内。自然音声の平均音高と人の評点はほぼ無相関だが、多くのモデルは低い声を高く評価した。評価モデルは日本語発話で訓練されておらず、ASR・YATA・かわいさの検証ではない。
  - **ラボで何を一つ試す：** 同じぬくみの台詞でアクセント句ひとつだけ高低の意図を反転し、他の読み・長さ・音色を固定する。自動検査の差と人が感じる違和感は別欄にし、点数が変わらないことを改善や同等性の証明としない。

- **[女性の声の魅力に対する基本周波数とフォルマント間隔の影響](https://doi.org/10.60186/hpsj.11.1_19)**（田中吉史、2022、[本文・表1・図1–3](https://www.jstage.jst.go.jp/article/hpsj/11/1/11_3/_pdf/-char/ja)）
  - **何がわかった：** 女性の母音列をもとに音高と共鳴間隔を別々に加工し、男子大学生30人（うち魅力の評定20人）が評価した。魅力の評点は約280–290 Hz付近を山とする傾向で、共鳴間隔にも広げすぎると下がる傾向があった。母音列を加工した限定的な実験で、かわいさ、キャラ演技、連続発話を測ったものではない。
  - **ラボで何を一つ試す：** 同じ声で声道長だけを少しずつ変え、同じ母音列を音量を合わせて比較。音高等の出力は別途記録し、かわいさ・女性らしさ・自然さを別の質問にする。280 Hz台を機械的な目標にしない。

- **[発話の聞き取りやすさに関与する音響特徴の探索](https://doi.org/10.60274/asjsc.SC-2026-18)**（櫻井優大・松田壮一郎・橘亮輔、2026、[要旨のみ](https://www.jstage.jst.go.jp/article/asjsc/6/2/6_SC-2026-18/_article/-char/ja)）
  - **何がわかった：** 日本語話し言葉コーパスの16人で、隣接する母音の開始時刻間隔の相対的な不揃いを算出。会話、講演、再朗読の順に小さくなる傾向だが例外もあった。発話スタイルの指標候補で、聞き取りやすさの知覚実験は今後の課題。
  - **ラボで何を一つ試す：** 同じ台詞の総時間を保ち、隣接母音の間隔を均す／元のままにする比較。実際の聞き取りやすさと漫才らしさを分けて評価する。

- **[Automatic pitch prediction from speech articulation: Where does the f0 information come from?](https://doi.org/10.21437/Interspeech.2026-1288)**（Ozkan・Michael・Hueber・Perrotin、2026、[本文 §3–4・Fig. 3–4](https://www.isca-archive.org/interspeech_2026/ozkan26_interspeech.pdf)）
  - **何がわかった：** 英語9話者の舌の超音波・唇画像からニューラルモデルで音高を推定。朗読で学習したモデルの相関は自然な会話で0.70→0.39、別の8人でも0.65→0.38に低下した一方、強調語の推定は良好だった。38人の聴取試験でも強調語の多い文のイントネーションは受容されやすかった。発話運動と音高の局所的な関連を示すが、因果や音高指定なしでの物理合成を実証していない。
  - **ラボで何を一つ試す：** 基音指令を持たないレンダラで「そこやで」の強調する箇所だけを前後で変え、声帯・口の運動に伝える強調の意図以外は固定する。強調が伝わるかを聴き、音高の軌跡は結果として記録する。参照WAVの音高を復元する目標に戻さない。

- **[Creakiness, Breathiness, and Nasality Contribute to the Perceived Suitability of Synthesized Speech in a Pragmatically-Rich Domain](https://doi.org/10.21437/SSW.2025-14)**（Lameris・Ward、2025、[本文 §3–5・表3–4](https://www.isca-archive.org/ssw_2025/lameris25_ssw.pdf)、[著者試聴ページ](https://www.cs.utep.edu/nigel/lameris)）
  - **何がわかった：** 協力ゲームの英語17台詞を5人が部分的に加工し、息漏れ、きしみ、鼻への響き等を調整。別の100人による1700件の比較で7段階の場面適合度が平均+0.35改善したが、加工した場所の一致度は低く、各声質の個別の寄与は確定しなかった。ニューラル変換が他の特徴も伴って変え得るため、単一変数の因果や日本語のかわいさの結果ではない。
  - **ラボで何を一つ試す：** ぬくみの同じ司会台詞で、息漏れを一語の末尾だけに入れる版と、その操作なしの版を比較。音量、時間、読みを揃え、「語尾で親しみを感じるか」と「その場の司会に合うか」を別々に聴く。全区間の息を増やす操作と混同しない。

- **[What Makes Synthetic Speech Sound Sarcastic? A Prosody-Controlled Perception Study](https://doi.org/10.21437/Interspeech.2026-1487)**（Li・Nayak・Coler、2026、[本文 §2–4・表1](https://www.isca-archive.org/interspeech_2026/li26x_interspeech.pdf)）
  - **何がわかった：** Qwen3-TTSによる英語24台詞×8条件を英語話者66人とQwen3-Omniが評価。人は強い声の方を皮肉らしいと判定（β=0.29、p<.05）、モデルでは遅い話速の方が有意（β=0.31、p<.01）。自然さの評点も別の傾向を示した。測った3特徴は統計的に分離したが、ニューラル生成の未測定の変化までは排除できず、場面の文脈なしの英語であり関西漫才の結論ではない。
  - **ラボで何を一つ試す：** 同じツッコミ「そら立派やな」を同じ声・読み・間・音高で用意し、強さだけを2段階変える。皮肉として聞こえるかと自然さを別々に記録する。モデルの皮肉評価を人の耳の代わりにしない。

- **[Can deep learning based voice editing enhance voice quality perception skills in speech therapy students?](https://doi.org/10.21437/Interspeech.2026-2475)**（Wiechmann・Rautenberg・Haeb-Umbach・Wagner、2026、[公開要旨のみ](https://www.isca-archive.org/interspeech_2026/wiechmann26_interspeech.html)、本文未確認）
  - **何がわかった：** 言語聴覚療法の学生20人が16の声を、きしみ・息漏れ・粗さの3項目で説明前後に評定。合成音声を用いた説明群では判断感度と基準への一致が改善し、粗さの識別は偶然以下から偶然以上になったが、人の録音を例示した対照群では同じ変化がなかった。要旨の範囲であり、かわいさや一般聴取者の評価ではない。
  - **ラボで何を一つ試す：** ﾌﾟｼｭｸｼｬを評価する前に同じ合成母音の一つの雑音操作を明示した短い基準例を作り、無ラベルの別台詞で識別できるか検査する。基準例で理解した音と好みの評価は分ける。説明で特定の好みへ誘導しない。


- **[Perceptual and Computational Estimates of Vocal Breathiness and Roughness in Sustained Phonation and Connected Speech](https://doi.org/10.1016/j.jvoice.2023.02.014)**（Anand、2025掲載・2023先行公開、[公開要旨のみ](https://pubmed.ncbi.nlm.nih.gov/36933971/)）
  - **何がわかった：** 男女各5人の持続母音 /a/ と文を10人が聴き、息漏れと粗さを個別に評定。双方の刺激で息漏れには音高の知覚的な強さを使うモデルがケプストラム指標より多くの分散を説明。一方、粗さは文では自己相関のピーク、母音では振幅包絡のばらつきとの関連が強かった。臨床的な発声を含む小規模研究で、かわいさや合成器の因果を測ったものではない。
  - **ラボで何を一つ試す：** ぬくみの同じ母音を単独と文の中で用意し、同一箇所の粗さを別々に評定する。母音だけで当たる指標が文でも当たるかを確認し、低い点数をそのまま欠陥としない。

- **[An investigation of post-stop breathiness in Australian English](https://www.isca-archive.org/interspeech_2026/powelldavies26_interspeech.html)**（Powell-Davies・Billington、2026、公開要旨のみ）
  - **何がわかった：** タスマニアの英語単語資料で語頭の /p,t,k/ を分析し、破裂後に息が出て、さらに息漏れを伴う発声へ移る等の複雑な振動開始が40%以上を占めた。発声開始までの時間だけでは区別できない変化が存在する。日本語の聴取や合成音の好みは未調査。
  - **ラボで何を一つ試す：** 同じ「た」の破裂から最初の声帯振動までの時間を固定し、振動開始後の息漏れの持続だけを変える。子音の鋭さと母音へのつながりを別々に聴く。

- **[Lost in Phonation: Voice Quality Variation as an Evaluation Dimension for Speech Foundation Models](https://doi.org/10.21437/Interspeech.2026-736)**（Lameris・Bokkahalli Satish・Gustafson・Székely、2026、[本文 §2–5・表2–3](https://www.isca-archive.org/interspeech_2026/lameris26_interspeech.pdf)、[著者資料](https://shreeharsha-bs.github.io/Lost-in-phonation/)）
  - **何がわかった：** 英語の同じ台詞を通常発声・息漏れ・きしみ・語尾のきしみに変換して音声言語モデルに与えると、LFMAudio2-1.5Bでは息漏れで感情の穏やかさの推定が増え、面接という設定では語尾のきしみでも役職への推薦や給与が下がる傾向があった。別APIの話者識別にも問題が出た。人間のかわいさや本当の人格の評価ではなく、モデルの判断の偏りを測っている。
  - **ラボで何を一つ試す：** 一つの台詞の語尾の息漏れだけを変え、モデルが返す印象と人の耳の印象を独立に記録。前者に合わせて声色を最適化しない。


- **[Coding pitch differences in voiceless fricatives: Whispered relative to normal speech](https://doi.org/10.1121/1.4936859)**（Heeren、2015、[本文 §II・VI](https://asa.scitation.org/doi/pdf/10.1121/1.4936859)）
  - **何がわかった：** オランダ語母語話者12人による /s,f/ を含む無意味音節列で、通常発声と囁きの両方で摩擦音の長さ・強さ・スペクトルが意図した音の高低に応じて変化した。囁きの母音込み音節の高低識別は約80%、摩擦音単独では約60%、高低情報を持たない母音を添えると偶然水準だった。声帯振動の基音がない音にも高低の手掛かりはあるが、摩擦音のF0推定が物理的な声帯振動を示すわけではない。
  - **ラボで何を一つ試す：** 同じ無声「し」で周期音源を停止したまま摩擦音のスペクトル重心だけを変える。推定器の基音候補と人が感じる高さを別に記録し、無声部に候補が出ただけでﾌﾟｼｭｸｼｬと判定しない。

- **[A psychoacoustic method for studying the necessary and sufficient perceptual cues of American English fricative consonants in noise](https://doi.org/10.1121/1.4747008)**（Li・Trevino・Menon・Allen、2012、[本文 Fig. 2–6・§IV](https://pmc.ncbi.nlm.nih.gov/articles/PMC3477194/)）
  - **何がわかった：** 米国英語の摩擦音と母音を、時間切断・帯域制限・雑音追加の三つの実験で評価（計52人）。/s,z/ の識別帯域は3.6–8 kHz、/ʃ,ʒ/ は1.4–4.2 kHzに分布し、競合する音の手掛かりも見つかった。有声摩擦音では低域の周期音を除去しても高域雑音の強さの周期的な揺れによって有声と識別できた例があった。日本語での帯域や声の好みを直接示す結果ではない。
  - **ラボで何を一つ試す：** 同じ「し」の雑音成分にだけ周期的な振幅変調を掛ける版／掛けない版を、時間とRMSを揃えて比較する。有声に聞こえることとﾌﾟｼｭｸｼｬに聞こえることを別々に検査する。

- **[Revisiting Pitch Jumps: F0 Ratio in Seoul Korean](https://doi.org/10.21437/Interspeech.2024-1184)**（Watkins・Boersma・Hamann、2024、[本文 §2・4–5、Fig. 1–5](https://www.isca-archive.org/interspeech_2024/watkins24_interspeech.pdf)）
  - **何がわかった：** ソウル韓国語の女性5人、語頭の激音・濃音後の母音270例を分析。濃音後では約25%に周期性の倍化・半減候補が現れ、波形から実際の変化と確認できる例もあった。Praatの標準的な音高軌跡の滑らかさを優先する設定では変化が隠れ得る。耳での識別への寄与は未確認であり、推定器の全てのオクターブ誤りが実在するという意味ではない。
  - **ラボで何を一つ試す：** 同じ録音を、基音候補を215–420 Hzへ倍半分補正する処理あり／なしで分析する。合成音は変えず、周期候補・確信度・実波形の繰り返しを並べ、測定器の都合と信号自体の変化を切り分ける。


- **[Frication noise modulated by voicing, as revealed by pitch-scaled decomposition](https://doi.org/10.1121/1.1289207)**（Jackson・Shadle、2000、[著者版本文](https://personalpages.surrey.ac.uk/p.jackson/pub/jasa00/JacksonShadle_JASA00_preprint.pdf)）
  - **何がわかった：** 3話者の発話を倍音と雑音に分けると、有声摩擦音の雑音強度は声帯の振動に合わせて脈打ち、母音から摩擦音に移ると脈打つ時刻の関係が変わった。音の発生位置に応じた遅れと整合するが、無声摩擦音や聴感の良否を判定したものではない。
  - **ラボで何を一つ試す：** 同じ「ざ」で、周期音・雑音の強さ・時間・スペクトルを保ち、雑音の強さが脈打つタイミングだけを声帯の振動に対してずらす。息と声が別々に聞こえるかを比較する。

- **[Automatic identification of the onset of creaky voice according to F0 instability](https://doi.org/10.21437/Interspeech.2026-1430)**（Puggaard-Rode・Penney、2026、[公開要旨のみ](https://www.isca-archive.org/interspeech_2026/puggaardrode26_interspeech.html)）
  - **何がわかった：** オーストラリア英語の語末子音に先立つきしみ声を対象に、基音推定の不安定さからきしみの開始時刻を推定し、人が印を付けた場合と似た結果を得たと報告。要旨の範囲では、雑音だけの区間での誤検出や日本語での性能は不明。
  - **ラボで何を一つ試す：** 同じ母音で声帯振動がきしみに移る時刻だけを既知の量だけ動かして、検出点が追従するか確かめる。無声子音の基音候補は別の対照として扱う。

- **[Voiceless affricate/fricative distinction by frication duration and amplitude rise slope](https://doi.org/10.1121/1.2221390)**（Mitani・Kitama・Sato、2006、[公開要旨のみ](https://pubmed.ncbi.nlm.nih.gov/17004482/)）
  - **何がわかった：** 日本語の摩擦音を加工した二択実験で、「し」と「ち」に対応する摩擦音・破擦音の聞き分けは、摩擦の長さだけでなく、特に出だしで音が強くなる傾きにも依存し、両者に相互作用があった。雑音を除くと自然になる、という結果ではない。
  - **ラボで何を一つ試す：** S14の同じ「ち」で長さ・乱数シード・摩擦音のRMSと他のステムを固定し、`unv_ola` の出だしの傾きだけを変える。「ち」が残ったかとﾌﾟｼｭｸｼｬが減ったかを別々に聴く。

- **[The Intonation of Gapping and Coordination in Japanese: Evidence for Intonational Phrase and Utterance](https://doi.org/10.1159/000130016)**（Kawahara・Shinya、2008、[著者版本文 §2・4–5](https://www.ne.jp/asahi/takahito/shinya/papers/IPinJapanese.pdf)）
  - **何がわかった：** 日本語母語の女性4人の朗読では、節を区切る大きな境目で声の高さが立て直される一方、文全体には音高が下がる傾向があった。節末の低下・きしみ・間も別の手掛かり。関西漫才の知覚や、読点なら常に音高を上げるべきかは扱っていない。
  - **ラボで何を一つ試す：** 四天王抜きS14Tの同じ台詞で、間・発話速度・雑音設定を固定し、一つの節の出だしの音高だけを立て直す。弾んで聞こえるかと、言葉の区切りが変わって聞こえるかを別に記録。

- **[Intonational Structure as a Word-boundary Cue in Tokyo Japanese](https://doi.org/10.1177/0023830909351235)**（Warner・Otake・Arai、2010、[著者版本文 §2–3](https://bpb-us-e2.wpmucdn.com/sites.arizona.edu/dist/d/40/files/2023/07/Lang-sp-WarnerOtakeArai.pdf)）
  - **何がわかった：** 東京式のアクセント句の頭の上がりを境目の目印にすると、コーパス上では単語の開始位置の約40〜60%を拾え、誤った境目は1%未満と推定。東京式の話者30人の単語検出実験でも、句頭での検出が有利だった。実験刺激には直前母音の長さの差もあり、音高だけの効果とは断定できない。40〜60%はコーパスの推定で、聴取の正答率ではない。
  - **ラボで何を一つ試す：** 同じ短文で、語の切れ目一か所の音高の上がりだけを動かし、聞こえた切れ目を記録する。読み・間・声色は変えず、「元気そう」と「区切りが分かる」は別に判定する。

- **[Nonlinear source–filter coupling in phonation: Theory](https://doi.org/10.1121/1.2832337)**（Titze、2008、[本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC2811547/)）
  - **何がわかった：** 声道から返る圧力で、声帯の動きを固定しても声門を抜ける空気の波形は変わり得る。さらに圧力が声帯の振動自体を変える場合もある。理論とモデルの区別で、DM02の7本が足し戻せることから、実際の声の発生機構が独立だとは言えない。
  - **ラボで何を一つ試す：** 物理レンダラの同じ母音・呼気圧・声道形状で、声道圧を声帯運動へ戻すかだけを切り替える。声帯の閉じる時刻・空気の流れ・出力波形を別々に記録する。ステムをミュートする試験とは区別。

- **[Nonlinear source–filter coupling in phonation: Vocal exercises](https://doi.org/10.1121/1.2832339)**（Titze・Riede・Popolo、2008、[本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC2677316/)）
  - **何がわかった：** 18人の発声課題で、音高や母音を滑らせて声帯の音と声道の共鳴が交差するとき、音高の跳びなどの不安定さとの関係を調べた。相互作用を支持する結果だが、交差のたびに跳ぶわけでも、普段の台詞や好みを測ったわけでもない。
  - **ラボで何を一つ試す：** 同じ母音・発声強さで共鳴に交差する音高の滑りだけを加え、指示にない跳びが出る位置を記録する。推定器の音高の飛びだけでなく、声帯パルスの間隔が本当に変わったかを照合する。

- **[Reverse Hierarchical Processing of Speech in Talker Identification](https://doi.org/10.1111/ejn.70520)**（Choiら、2026、本文確認）
  - **何がわかった:** 中国語の経験がない英語母語話者24人に複数の話者を覚えてもらうと、初めて聞く文でも英語のほうが話者を当てやすく、瞳孔の拡大も小さかった。英語と中国語では話者の集合が異なる。日本語の合成声や「かわいい」を測った実験ではない。
  - **ラボで何を一つ試す:** 同じ日本語の台詞・同じ二つの合成声で、声を覚えたときと同じ台詞か、別の台詞かだけ変えて「どっちがぬくみ？」を問う。書き起こしの正しさとは分けて記録する。

- **[Accurate Analysis of the Pitch Pulse-Based Magnitude/Phase Structure of Natural Vowels and Assessment of Three Lightweight Time/Frequency Voicing Restoration Methods](https://doi.org/10.1016/j.jvoice.2025.08.011)**（Ferreira ほか、2025、[本文 Listening Experiments・表5–8](https://www.sciencedirect.com/science/article/pii/S0892199725003315)）
  - **何がわかった：** ポルトガル語の母音を3方式で再合成した試聴では、伸ばした単独母音より単語内でつながる母音のほうが原音を見分けやすかった。少数の単語・話者での結果で、位相や基音だけの効果は切り分けていない。
  - **ラボで何を一つ試す：** demonの伸びた母音と母音が移り変わる箇所を一つずつ選び、各箇所で音量を揃えた原音・Neon・FS01を順番を隠して聴き比べる。

- **[Not Flat, But Dissociated: Prosodic and Segmental Divergence in Neural TTS](https://doi.org/10.21437/Interspeech.2026-2730)**（Wang・Sun・Baayen、2026、[本文 §4・表1–4](https://www.isca-archive.org/interspeech_2026/wang26ea_interspeech.pdf)）
  - **何がわかった：** 米英語1話者の朗読13,100文とニューラルTTS4方式を音響比較すると、合成音は文全体の音程変動が狭い一方、局所の上下反転が多く、舌先の子音から母音への響きの移り方も弱かった。聴取実験や日本語での結果ではない。
  - **ラボで何を一つ試す：** 初見台詞の「た」などで読み・長さ・出力音程を固定し、舌先の子音から母音へ移るときの第2共鳴（F2）の軌跡だけ変えて、言葉の聞き取りとキャラらしさを別々に聴く。

- **[Benchmarking Large Language Models for Grapheme-to-Phoneme Conversion: A Japanese Case Study](https://doi.org/10.21437/Interspeech.2026-1800)**（Koriyama、2026、[本文 §3–5](https://www.isca-archive.org/interspeech_2026/koriyama26_interspeech.pdf)、[著者の正解かな・評価コード](https://github.com/CyberAgentAILab/jvs_nonpara_kana)）
  - **何がわかった：** 手で読みを付けた日本語3,000文では、文章を丸ごとかなに変えるより、語ごとの表記・読み・品詞を出してから助詞などをルールで処理する方が、大半のLLMでかな誤りが少なかった。関数名や関西弁の評価ではない。
  - **ラボで何を一つ試す：** 同じDM02で `renderFrame` と「溶鉄」を含む初見台詞を使い、全文かな変換と「原文の区間→かな」が追える変換を比べる。波形を鳴らす前に、単語が消えた件数と残ったが誤読した件数を別に数える。

- **[The role of glottal pulse rate and vocal tract length in the perception of speaker identity](https://doi.org/10.21437/Interspeech.2009-54)**（Gaudrain・Li・Ban・Patterson、2009、[本文・図1](https://etienne.gaudrain.eu/Gaudrain_etal_2009_Interspeech.pdf)）
  - **何がわかった：** 1人の録音から作った5種の基準声を中心に、音高と声道長を8方向にずらした比較音を用意し、10人に同じ話者が発した可能性を問うた。許容範囲は方向や基準声で異なる。日本語・キャラクターの好み・かわいさの閾値を測った実験ではない。
  - **ラボで何を一つ試す：** Orbital kawaii：同じdemon台詞・レンダラ・音長で音程と強さの曲線を別々に交換し、基準点と各方向の試聴で「同じキャラに聞こえるか」「まだかわいいか」を別判定する。二つの曲線を同時に変える抑揚スライダーは一変数の試験に使わない。

- **[Focus perception in Japanese: Effects of lexical accent and focus location](https://doi.org/10.1371/journal.pone.0274176)**（Lee・Chiu・Xu、2022、[本文・実験2、図4・表4](https://pmc.ncbi.nlm.nih.gov/articles/PMC9499294/)）
  - **何がわかった：** 東京周辺で育った16人に、長さと強さは固定した再合成音を聴いてもらい、三つの語のどれを強調したか（または強調なし）を判定。文頭の語49%、文中の語39%、文末の語31%、強調なし57%（四択）の正答率で、語のアクセント自体と強調が混同されやすい。関西弁・かわいさ・別の声色での結果ではない。
  - **ラボで何を一つ試す：** Genesisで同じ初見台詞・同じ音高の中心と変動幅・時間・声色を保ち、強調する語に合わせて音高の山谷の位置だけを変える。平均の半音誤差と、人がどの語を強調されたと感じたかを別に記録する。

- **[Attenuating information in spoken communication: For the speaker, or for the addressee?](https://doi.org/10.1016/j.jml.2009.09.002)**（Galati・Brennan、2010、[出版社の要旨](https://www.sciencedirect.com/science/article/abs/pii/S0749596X09000874)）
  - **何がわかった：** 20組の三人グループで同じアニメの話を繰り返し、聞き手を交替する順番を均衡させた。同じ話者の同一語句でも、初めて聞く相手に向けたもののほうが別の聴取者に聞き取りやすかった。発話済みの回数と相手が知っているかは別。日本語やかわいさを測った実験ではない。
  - **ラボで何を一つ試す：** 同じ「できた！」を二度目に言う条件で、初めて聞く相手か既に知っている相手かだけを変え、同じ声色・読みで時間配分を比較。「こっちに話しかけている感じ」とキャラらしさ、かわいさは別々に聴く。

- **[Modeling global and focal hyperarticulation during human–computer error resolution](https://doi.org/10.1121/1.423888)**（Oviatt・Levow・Moreton・MacEachern、1998、[著者版本文 §I–II、図5–6](https://faculty.washington.edu/levow/papers/JASA98.pdf)）
  - **何がわかった：** 英語母語話者20人の認識エラーを模擬し、約638組の同じ文言の発話・言い直しを比較。聞き取れなかったという返答後の複数語発話では平均の間の数が0.69→1.08。特定部分の修復では長さ・音高・強さでも局所を際立たせた。返事がない場合やかわいさを測った結果ではない。
  - **ラボで何を一つ試す：** 同じ二度目の「できた！」で一度目への返事だけを「聞こえた」対「『き』が聞こえなかった」に変える（返事なしは第三の条件）。まず音ごとの長さと間だけを変え、全体の音量を揃えて、どこを伝え直そうとしているかを耳で判定する。音高・局所の強さの効果は別に試す。

- **[Articulatory Positions of Japanese Vowels as a Function of Duration Computed from a Large-Scale Spontaneous Speech Corpus](https://www.internationalphoneticassociation.org/icphs-proceedings/ICPhS2015/Papers/ICPHS0671.pdf)**（Kagomiya、2015、本文 §3–4・表3–4）
  - **何がわかった：** 日本語自発話コーパスの137話者の資料では、長く発音するほど多くの母音の響きが互いに離れる傾向。ただし「ウ」の第2共鳴（F2）は短母音から長母音になると男性1498→1653 Hz、女性1683→1817 Hzと上がった。短母音の長さとF2の相関も小さい。発話速度の目安に母音長を用いた観察で、感情や口の動きを直接測った実験ではない。
  - **ラボで何を一つ試す：** 同じ「うん、できた！」で、音高・声色・尺を保ち「ウ」の母音目標だけ動かす条件と、尺だけ変える条件を別々に聴く。英語Glottisの母音弱化を日本語へ移す際、前の子音の波形も変わり得るため境界を別に測る。眠さやかわいさの効果は耳で判定する。

- **[Dimensional emotion representation as a basis for speech synthesis with non-extreme emotions](https://www.dfki.de/fileadmin/user_upload/import/3516_schroeder2004.pdf)**（Schröder、2004、本文 §3.3・図2–3）
  - **何がわかった：** ドイツ語MARYの韻律規則で、8種の文と8種の話し方を組み合わせ、20人が文面と声の合い方を評定。興奮度の不一致との偏相関は−0.331、快・不快の不一致では−0.079で、後者を声に表す難しさが残った。声だけを聴いた感情分類ではなく、録音声データベースを使う方式。
  - **ラボで何を一つ試す：** 同じ「そうなんや。」で驚きの設定を固定し、結果が歓迎できるものかだけ変えて、条件名を隠して「驚いているか」「うれしい結果に聞こえるか」を別々に問う。旧モデルの同一波形も対照に残す。

- **[Do nonlinear vocal phenomena signal negative valence or high emotion intensity?](https://doi.org/10.1098/rsos.201306)**（Anikin・Pisanski・Reby、2020、[本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC7813245/)）
  - **何がわかった：** 48種の合成した非言語発声に周期の乱れなどを加え、900人に聴いてもらったところ、主に不快な感情に聞こえる方向に働いた。文脈が与えられると同じ音でも快・不快の解釈が変わり得る。日本語の台詞やかわいさの実験ではない。
  - **ラボで何を一つ試す：** 同一WAVの「そうなんや。」に成功／失敗の短い状況説明を添えて評定を比べ、音だけを聴いた評定と区別する。音を変えずに解釈が変わった分を心理モデルの音響表現の成功に数えない。

- **[Cross-Language Study of Vocal Correlates of Affective States](https://doi.org/10.21437/Interspeech.2008-96)**（Yanushevskaya・Ní Chasaide・Gobl、2008、[本文 §2–4・図1](https://www.isca-archive.org/interspeech_2008/yanushevskaya08_interspeech.pdf)）
  - **何がわかった：** 4言語の聞き手計82人（日本語21人）が、同じスウェーデン語の短い発話をフォルマント合成した15条件を評価。オランダ語で憤慨と結び付いた高く変動の大きい音程曲線は、日本語群では親しさにも結び付いた。声質だけの条件にも一部F0差があり、話者の録音を元にした合成で、日本語台詞・かわいさ・心理状態の正解を測ったわけではない。
  - **ラボで何を一つ試す：** ぬくみの同じ「そうなんや。」で、声質・長さ・平均の有声音程・全体音量を揃え、音程曲線の変動幅だけを変えて「親しみ」と「怒り」を別々に尋ねる。英語圏の感情ラベルを日本語の正解にしない。

- **[Expressing Speaker’s Intentions through Sentence-Final Intonations for Japanese Conversational Speech Synthesis](https://doi.org/10.21437/Interspeech.2012-153)**（Iwata・Kobayashi、2012、[本文 §3・表2](https://www.isca-archive.org/interspeech_2012/iwata12_interspeech.pdf)）
  - **何がわかった：** 日本語6文の末尾母音のF0曲線を交換して9人に意図を評定してもらうと、同じ下降系でも、3文合計の確信／疑いの回答数がC1では18／2、C2では4／15だった。複数回答可、録音を用いて作ったHMM合成の試験で、同じ平均F0・同じ端点に揃えた比較や関西弁の検証ではない。
  - **ラボで何を一つ試す：** Kokoroで同一の「ほんと？」の末尾母音だけを操作し、平均F0と時間を揃えて下降の途中の曲がり方を変える。聞き手に「確信」「疑い」「単なる質問」を複数回答可で問う。doubt変数の数値をそのまま聴感の正解にしない。

- **[Listeners form average-based representations of individual voice identities](https://doi.org/10.1038/s41467-019-10295-w)**（Lavan・Knight・McGettigan、2019、[本文・図1–2](https://www.nature.com/articles/s41467-019-10295-w)）
  - **何がわかった：** 英語母語話者の2実験（分析対象40人・50人）で、音高と見かけの声道長を変えた環状の18条件だけから3種類の仮想話者（同じ元話者から作成）を覚えてもらうと、未聴取の内側17条件のほうが学習済みの外周条件より同一人物を認識しやすかった。試験は両条件とも初見文の各音節を「na」と発音した音声で、実験2のみ学習時は通常文。同一性の実験であり、好み・かわいさ・日本語には直接当てはまらない。
  - **ラボで何を一つ試す：** Orbital kawaii の「中心を聴かせない」版。未習熟の聞き手に各キャラの音高・声道長を独立に動かした周辺の声だけを覚えてもらい、初見台詞で未提示の中心・既提示の周辺・似た別キャラを順不同で聴く。各条件で同じ初見文を使うか割り当てを入れ替え、「誰に聞こえるか」と「かわいいか」を別々に記録する。声道長が独立に操作できない方式なら、操作可能な軸の試験と明記する。

- **[Breaking voice identity perception: Expressive voices are more confusable for listeners](https://doi.org/10.1177/1747021819836890)**（Lavanら、2019、[著者版本文・図1–2](https://discovery.ucl.ac.uk/id/eprint/10069749/)）
  - **何がわかった：** ドラマ『Breaking Bad』の男性2キャラの声を、普通の会話と強い演技（叫び・力んだ声など）に分け、視聴経験あり29人・なし27人に声の主ごとに分類してもらった。強い演技のときはどちらの群でも別人の声をまとめてしまう誤りが増えた。自然な演技から採った別の台詞で、単独の音響要素・日本語女声・かわいさを測った結果ではない。
  - **ラボで何を一つ試す：** Orbital kawaii のキャラ2種で同じ初見台詞を使い、ニュートラルと強い演技の段階を比較し、聞き手に音声をキャラ別にまとめてもらう。「同じキャラを別人に分ける」「別キャラを一人にまとめる」「かわいい」の3つを別の記録にする。

- **[Universality of Speech Emotion Recognition in Humans and Speech Language Models](https://doi.org/10.21437/Interspeech.2026-3061)**（Tatsumiら、2026、[本文 §3–5・図3–4](https://www.isca-archive.org/interspeech_2026/tatsumi26_interspeech.pdf)）
  - **何がわかった：** 英語母語話者101人と英語用のWhisper・HuBERTの内部表現から学習した感情分類器に、4言語の演技音声を判定させた。日本語条件の正答率は人40.9%、Whisper系33.5%、HuBERT系41.4%。4言語全体では誤答中の最多回答が人は中立32.4%、Whisper系は喜び52.4%、HuBERT系は驚き53.0%。認識器を追加学習した研究で、ASRの書き起こし結果や自然会話・かわいさの判定ではない。
  - **ラボで何を一つ試す：** Kokoroの「そうなんや。」の対照で、人の聞き取りと感情評定を別に記録。仮に機械でも評定するなら、同一波形の中立対照でどの誤答に偏るかを先に数え、平均点だけで喜びやかわいさを決めない。

- **[Full-Duplex-Bench-JA: 日本語フルデュプレックス音声対話モデル評価のためのベンチマーク構築](https://llm-jp.github.io/full-duplex-bench-ja/)**（阿部ら、2026、日本音響学会秋季講演2-7-12。講演本文未確認、以下は著者の[11月追加聴取実験報告](https://github.com/llm-jp/full-duplex-bench-ja#2-回目の聴取実験の数値)）
  - **何がわかった：** 日本語対話の途中の間で「話を取らないほど良い」という順位は人の聴取判断と逆向きだった。無反応と被せ過ぎを両方数える指標に変更し、7システム、39人の分析で、多数派との一致率が旧0.446から新0.651へ（83対）。再参加者も多く、1コーパスの第三者評価のみ。音量からの判定は相槌・息・雑音を区別せず、ユーザーの割り込み自体は未採点。[著者のステレオ比較試聴](https://llm-jp.github.io/full-duplex-bench-ja/)。
  - **ラボで何を一つ試す：** 同じ漫才の声・台詞・位置で、予定した間、相手の短い「うん」、実際の「待って」を別条件でオフライン試聴。止まらなくてよいのに止まる回数と、止まるべきときの遅れを分け、自然さは耳で判定する。Kokoroのリアルタイム割り込み実装を要求するものではない。

- **[M3-DuplexBench: A Multi-Turn, Multilingual, Multidomain Benchmark for Full-Duplex Spoken Dialogue Models](https://arxiv.org/abs/2607.29125v2)**（Fukudaら、2026年10月改訂プレプリント、[本文 §4.2・付録7.5 表8](https://arxiv.org/html/2607.29125v2)）
  - **何がわかった：** 日本語・英語の雑談と質問応答で会話の時間と内容を別に測った。英語Moshiの同じ出力を別の採点規則で再採点しただけで、会話交替の得点は42.3%→95.0%、平均応答時間は2.135→0秒になった。話し始めた位置の数え方が違うためで、声も実行速度も変わっていない。時間計測はASRと時刻整列に依存し、人によるかわいさ評価ではない。
  - **ラボで何を一つ試す：** 同一のPC・Mac二声の録音に対し、前の発話が終わる前の応答開始は負の間隔として残す方法と、0に丸める方法を併記。笑いを生む間・割り込み・演算時間を同じ速さの点数にしない。

- **[Vocal-Tract Acoustics, Aerodynamics, and Overlap-and-Add Synthesis in DYNARTmo](https://arxiv.org/abs/2610.24490)**（Kröger、2026-10-17、[本文 §4.3・5・Supplementary Material](https://arxiv.org/html/2610.24490v1)、[著者の発声実験アプリ](https://speech-articulation-trainer.web.app/)）
  - 何がわかった：発声指示を5 ms刻みで更新しながら、声帯パルスから生じる25.6 msの応答を次の指示まで切らず足し合わせる。口の摩擦音・声門の息は別の連続雑音として生成。先に出た応答は古い声道形状を保つ近似なので、連続変形する声道の厳密解ではない。ドイツ語3語の例、独立聴感評価なし。付属Pythonは単一形状の物理計算のみ、非商用ライセンス（全文合成はアプリ）。
  - ラボで何を一つ試す：Hanabi/FS01で同じ母音遷移・パルス時刻・乱数を固定し、残響尾だけを制御フレーム末で切る版と次のフレームへ残す版を等倍で聴き比べる。重なりによる強度増加も別計測し、自然さ・かわいさの改善とは混同しない。

- **[Speech Rhythm Perception in Japanese: Evidence From Sensorimotor Synchronisation With Connected Speech](https://doi.org/10.1177/00238309261493920)**（Rathcke・窪薗・Lin、2026-10-08、本文 §2・4–5）
  - **何がわかった：** 東京方言母語話者40人が同じ短文を繰り返し聴いて指で拍を取った。モーラ全部を同じように打つのではなく、2モーラを単位とするまとまり（フット）とアクセント句の先頭に、より頻繁・正確・安定して合わせた。音高アクセントはフット内の強弱を強めた。女声1人の自然発話20文、関西弁・合成音・かわいさは未検証。
  - **ラボで何を一つ試す：** 同じ音声を使う司会の字幕・口パクではモーラを欠かさず返す一方、リズムの試験では同じ読み・総尺・声質・音高・音量のまま、2モーラのまとまりを意識した長さ配分だけを変える。聞き手が感じる拍を自由に指で取ってもらい、各モーラの境界の正確さと聴覚的な拍の一致を別に記録する。

- **[Frequency-resolved acoustic correlates of perceived clarity in Japanese dysarthric speech](https://doi.org/10.1250/ast.e26.23)**（池上・岩木・牧、2026、[本文 §2–3、図2](https://www.jstage.jst.go.jp/article/ast/47/5/47_e26.23/_pdf/-char/en)）
  - **何がわかった：** 日本語の構音障害者22人の36録音を20人が発音の明瞭さで7段階評定。音量包絡の変動が4.53–20.32 Hzで強いほど明瞭に聞こえる関連が話者平均でも残り、7.18 Hzで最大（r=-0.615、得点が高いほど不明瞭）。声帯の微細揺れとの関連は弱い。音声の正解書き起こしを比較した研究ではなく、相関であり合成音の改善を保証しない。
  - **ラボで何を一つ試す：** ぬくみの同じ文で音量・音程・読み・時間を揃え、約7 Hz帯の音量包絡の変化幅だけを弱める／戻す対照を作り、「クリアさ」と聞き取れた語を別々に記録。7 Hzは声の音程でも制御フレームでもない。

- **[Robust acoustic representation of Japanese vowels under phonation variability using dynamic spectral analysis](https://doi.org/10.1371/journal.pone.0361125)**（Zhang・Cao・Liu、2026-10-23、[本文 §3–4・表6–7](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0361125)）
  - **何がわかった：** JVSの30人・2410母音から中央のF1/F2に母音の20%→80%時点の響きの移動距離・方向を追加すると、ささやきの5母音分類はSVMで58.65→62.71%、RFで56.19→61.34%（同一話者を学習・試験に混ぜない交差検証と記載）。動的特徴だけでは悪化。前後の子音の影響を完全には除けず、人耳や息漏れを伴う有声音の試験ではない。[測定値の公開データ](https://doi.org/10.6084/m9.figshare.33307449)。
  - **ラボで何を一つ試す：** DM02/FS01の同じささやき母音で、時間・強さ・中心のF1/F2を固定し、途中のF1/F2の軌跡だけ平坦化した版と動く版を比較する。ウ／エなどの聞き分けと声の好みを別記録。通常声の結果と混ぜない。

### 合成音声の抑揚の有無が自然さの認知に与える影響（既報研究の補足）

**[合成音声の抑揚の有無が自然さの認知に与える影響](https://doi.org/10.14875/cogpsy.2025.0_41)** — 藤田哲也・井上晴菜、日本認知心理学会第23回大会（2025年発表、2026年2月20日公開、1頁の大会報告）。

- 何がわかった：VOICEPEAK女性1の5文字名詞80語×抑揚あり／平坦を20人が6段階で評定し、抑揚あり・高熟知語の平均が高かった。熟知価との交互作用は有意でない。高熟知語では同一語の両条件の評定に負相関（r=-0.47）、中熟知語は非有意（r=-0.23）。語の選定に著者の主観判断があり、報告のANOVA自由度39と参加者20人の対応は不明なので一般化は保留。文章・かわいさ・ASRの研究ではない。
- ラボで何を一つ試す：同じ音声・読み・時刻・音量で音高軌跡だけを平坦化し、よく耳にする語と馴染みの薄い語を同数にして、自然さを別集計する。単語のなじみで合成方式の採否を誤らないための対照。

- **[Voice Perception Across Languages: Reduced Similarity Between Speakers, Stable Identity Within Speakers](https://doi.org/10.1044/2026_JSLHR-25-01029)**（Xu・Jiang、2026年11月号、本文 Fig. 4–6・Table 3）
  - **何がわかった：** 広東語・英語のバイリンガル女性10人の短文を40人が220組ずつ聴き、声の違いを9段階で評定。同一人でも同言語なら平均1.5〜1.8程度、異言語では3.2〜3.3程度に増えた（1＝非常に似ている）。同一人の異言語で6.19の例もある。一方、全体の配置では同一人が概ね近い。3次元に配置した第1軸は周期音の明瞭さ（CPP r=.84、HNR r=.73）、第2軸は平均F0（r=-.78）と相関。言語によって響き・雑音の対応も異なる。合成・日本語・かわいさの試験ではなく、因果的な合成パラメータの同定でもない。[著者の試聴付き配置図](https://voice-mds-app.onrender.com/)（論文掲載リンク、動作未確認）。
  - **ラボで何を一つ試す：** Orbital kawaii の「同じキャラの範囲」を、既知の同一声レシピを使い別の短文でも聞いたときの距離を対照にして測る。同一文・タイミング・音量のまま息の混合比だけを変えた版を加え、同じ声かどうかの距離と好みを別々に記録。発話内容だけの差を声色の劣化と誤判定しない。

- **[Evaluating Prosodic Encoding of Information Structure in Generative Speech AI](https://doi.org/10.21437/SpeechProsody.2026-29)**（Kuang・Yang・Li、2026年5月、[本文 §2–3・図3–4](https://www.isca-archive.org/speechprosody_2026/kuang26_speechprosody.pdf)）
  - **何がわかった：** 英語の同じ文で問いだけ変え、主語・動詞・目的語・文全体を強調する4条件を作った。7つのTTSと人間の声（計179音声）を、自然さと聞き手が当てた強調位置で別採点。ElevenLabsは自然さ上位でも強調位置正答29.92%、Gemini 62.50%、Amazon 60.36%（自然さは低位）。英語1文・当時のモデルの結果で、日本語やかわいさの評価ではない。
  - **ラボで何を一つ試す：** AKINAのMINDで「ぬくみがコードを書いた」の読み・声レシピを固定し、焦点を主語・目的語・動詞に移した版と焦点なしを順不同で聴く。どこを強調して聞こえたか、自然さ、好みを別に記録する。ASRが同じ全文を返しても、演技の伝達が成功したとは限らない。

- **[Perception of humanness is affected by speech content](https://doi.org/10.1016/j.specom.2026.103398)**（Wester・Larrouy-Maestri、2026年6月、要旨と[研究機関の解説](https://www.mpg.de/26530630/human-or-machine)を確認）
  - **何がわかった：** ドイツ語の統語や意味を不自然にした文は、合成声だけでなく人間の声でも人間らしさの評定が下がったが、その効果は話の内容を理解する聞き手に限られた。第二実験は独・西・トルコ語話者各40人。日本語・漫才・かわいさへの一般化は未検証。
  - **ラボで何を一つ試す：** 同じ声レシピで自然な関西弁台詞と意味は近いが言い回しがぎこちない台詞を合成し、人間らしさの採点を分ける。レンダラの比較では台本を同一にして、翻訳の不自然さを声の不自然さとして数えない。

- **[日本アニメのキャラクタ演技音声における声質特徴の分析](https://doi.org/10.20697/jasj.82.9_494)**（石井・宇都木・太田、2026年10月公開、要旨のみ。上記 Speech Prosody 2026 と同じ著者の関連研究で、独立した再現実験とは数えない）
  - **何がわかった：** 声優コースの学生が4種類の役を演じた音声を分析。キャラの違いは全体の音高と帯域別の周期音／雑音比（HNR）に表れ、息や力み、声を伴う吸気は役を問わず台詞の出だし・終わりにも局所的に現れた。プロと学生では役ごとの全体的分布が似る一方、局所変化の頻度には差があった。好みやかわいさの測定ではない。
  - **ラボで何を一つ試す：** AKINA/DM02のキャラを固定し、息の量の時間配分だけを「全体に均等」と「語尾に集中」の2条件にする。実際の音高・総尺・音量を照合し、キャラの同一性と演技らしさを別に聞く。キャラの恒常的な声質と一瞬の演技を別に扱う手掛かり。

- **[Is Natural Always Appropriate? Investigating Naturalness and Appropriateness Across Different Domains for TTS Evaluation](https://doi.org/10.21437/Interspeech.2026-3392)**（Woszczyk・Triantafyllopoulos・Miniota・Székely・Schuller、2026年、[本文 §2–4・表2・図3–4](https://www.isca-archive.org/interspeech_2026/woszczyk26_interspeech.pdf)、[著者試聴ページ](https://researcht81.github.io/unconvincing-human/)）
  - **何がわかった：** 英語母語話者150人が5種のニューラルTTSと参照音声の30文を役割別に評定。人間らしさと適役度の順位相関はアニメキャラでρ=.082、アシスタントで−.444、演技で+.471（表2）。アニメキャラの適役度と発話速度の変動は+.43、朗読では−.32（図3）。UTMOSと俳優向け適役度は−.59（図4）。評価者間の一致は低く、因果・日本語・DSP・かわいさの測定ではない。
  - **ラボで何を一つ試す：** 司会・漫才の同じ台詞と声レシピで、総尺と音量を揃え、発話中の局所的な速さの変化だけを変えた2版を順不同に聴く。役に合うか、人間らしさ、聞き取れた内容、好みを別欄にする。ASR値や汎用的な自然さ評価で試聴する声を自動選択しない。

- **[Analysis of voice fundamental frequency contours for declarative sentences of Japanese](https://doi.org/10.1250/ast.5.233)**（藤崎・廣瀬、1984、公開要旨確認）
  - **何がわかった：** 日本語平叙文の基音を対数座標で表し、句全体とアクセントの応答を加算する生成モデルを少数の指示・パラメータで実際の輪郭に当てはめた。声質全体の線形性の証明ではない。
  - **ラボで何を一つ試す：** P韻律代数で同じ台詞の読みと総尺を固定し、句全体の高さの動きと局所強調を個別／同時に加えた実測F0を対数座標で照合する。聴感は別に比較。

- **[STRAIGHT, exploitation of the other aspect of VOCODER: Perceptually isomorphic decomposition of speech sounds](https://doi.org/10.1250/ast.27.349)**（河原、2006、公開要旨および[著者の2010年解説](https://www.isca-archive.org/ssw_2010/kawahara10_ssw.pdf)確認）
  - **何がわかった：** 周期的な声門音がスペクトルに作る干渉を取り除き、音高・スペクトル包絡・非周期性などの編集可能な表現に写す枠組み。原波形の位相を意図的に捨てる。録音の分析再合成であり、未録音文の生成や知覚上の全軸の独立性を保証するわけではない。
  - **ラボで何を一つ試す：** 同じ声の録音から得た譜面で、音高だけ変えたときに望む響きと非周期性がどれだけ保たれるか、再生成した音で調べる。表の数値の独立性と耳での独立性は別に扱う。

- **[Study on manipulation method of voice quality based on the vocal tract area function](https://doi.org/10.21437/Interspeech.2008-334)**（内村・坂野・板倉・河原、2008、[本文 §3–4・図6–8](https://www.isca-archive.org/interspeech_2008/uchimura08_interspeech.pdf)）
  - **何がわかった：** 2声のスペクトル包絡を単純補間すると離れた共鳴が二つに分かれることがある。声道断面積の対数を補間してから包絡に戻す方式では共鳴が連続的に移る例を示した。日本語の孤立五母音、話者5人・聞き手3人の試験で自然さの平均評定差は小さく、優位性やTTS全体の線形性は未確立。
  - **ラボで何を一つ試す：** 二つの母音の間を「響きのスペクトル包絡で補間」と「声道断面積の対数で補間」で比較し、音源と補間の進み方を固定。共鳴の移動／分裂を測り、聞こえ方は別に比較する。声の演算をどの座標で定義するかの対照実験。

- **[An Overview of Nitech HMM-based Speech Synthesis System for Blizzard Challenge 2005](https://doi.org/10.21437/Interspeech.2005-76)**（Zen・Toda、2005、[本文](https://www.isca-archive.org/interspeech_2005/zen05_interspeech.pdf)）
  - **何がわかった：** STRAIGHTで音響表現を改良し、非ニューラルのHMM/HSMMとパラメータ生成規則を統合した全文TTSは声モデル2MB未満、実時間の約0.3倍で合成したと報告。録音で統計学習しており、STRAIGHT単独の成果や録音不要の手書き規則ではない。同系統の実用エンジン：[HTS](https://hts.sp.nitech.ac.jp/)・[Open JTalk](https://open-jtalk.sourceforge.net/)。
  - **ラボで何を一つ試す：** DM02の譜面生成側と演奏器を別計測して、初見文で必要な音色データの容量、生成速度、声の印象を比較する。声モデル容量と辞書やエンジン容量は別。

- **[Speaker interpolation for HMM-based speech synthesis system](https://doi.org/10.1250/ast.21.199)**（吉村ら、2000、公開要旨確認）
  - **何がわかった：** 複数の録音学習済み話者モデルを確率的な尺度に基づき補間し、未学習の声色で文章を合成。聴取試験で補間率に応じた声色の段階的な変化を確認。物理的な声帯の座標の証明や、聞いたことのない声の完全な再現ではない。
  - **ラボで何を一つ試す：** 二つの許諾済み／自作声レシピから、同じ文章で中間の声を3点作り、声色の順序が耳でも保たれるか調べる。kawaiiの評価は別。

- **[Modeling Consonant-Vowel Coarticulation for Articulatory Speech Synthesis](https://doi.org/10.1371/journal.pone.0060603)**（Birkholz、2013、本文確認）
  - **何がわかった：** 三つの角母音 /a,i,u/ に接する子音の実測・音響調整済み声道形状を重み付きで混ぜ、7子音×8長母音の独語音節を合成。20人の聴取実験の子音認識平均82.4%。他言語や全文自然さの結果ではない。
  - **ラボで何を一つ試す：** A発音代数の異なる母音文脈間で形状を補間する版と、固定子音表を使う版を同じ音高・尺で比較し、子音識別と声質を別採点。

- **[Intelligibility and naturalness of articulatory synthesis with VocalTractLab compared to established speech synthesis technologies](https://www.isca-archive.org/ssw_2021/krug21_ssw.html)**（Krug・Stone・Birkholz、2021、[本文 §3–4](https://www.isca-archive.org/ssw_2021/krug21_ssw.pdf)）
  - **何がわかった：** 独語15文を4種類のASR、50人の自然さ評定で比較。完全自動VTL-TTSは1.51/5、Googleニューラルは4.53/5。録音の音高と音素尺を移したVTL再合成は自動版より自然さが高かったがASRでは悪化。NISQAと人の評定の相関は0.28。ASRは人の好みの代替ではない。
  - **ラボで何を一つ試す：** 同じDM02音声規則で自動的な音素時間と耳で選んだ時間を比べ、字幕一致・自然さ・キャラの声を別記録。

- **[WORLD: A Vocoder-Based High-Quality Speech Synthesis System for Real-Time Applications](https://www.jstage.jst.go.jp/article/transinf/E99.D/7/E99.D_2015EDP7457/_article/-char/en)**（Morise・Yokomori・Ozawa、2016、公開要旨・[開発元資料](https://www.isc.meiji.ac.jp/~mmorise/world/english/)確認）
  - **何がわかった：** 音高・包絡・非周期性の分析合成を高速化して実時間用途へ発展。開発元はUTAUの歌声合成、CeVIOの分析の一部に利用と説明する。録音から未知文の発声規則を作るTTS全体とは別。
  - **ラボで何を一つ試す：** 同一の譜面に対しDM02と別レンダラの音高・包絡・非周期性を比較し、対応づけで失う情報と処理時間を分けて測る。

- **[LPCNet: Improving Neural Speech Synthesis Through Linear Prediction](https://arxiv.org/abs/1810.11846)**（Valin・Skoglund、2019、著者論文）
  - **何がわかった：** 声道の響きを線形予測に任せ、予測残差の生成にニューラルを使う分担で、同等サイズのWaveRNNより高品質、3 GFLOPS未満の合成を報告。全DSPの成果ではない。数学的分解によるモデル小型化の実例。
  - **ラボで何を一つ試す：** DM02の再現誤差がどの音響成分に集中するかを同一の発声指示から測る。説明可能な部分と残差を区別し、ニューラル使用やASR最適化を前提にしない。

- **[Perceptual equivalence of the Liljencrants–Fant and linear-filter glottal flow models](https://doi.org/10.1121/10.0005879)**（Perrotin・Feugère・d'Alessandro、2021、[本文](https://asa.scitation.org/doi/pdf/10.1121/10.0005879)）
  - **何がわかった：** 声質制御Rdの6水準×3声門音源モデルで18人が同異判断。二つの線形フィルタ版はRdが同じと似て聞こえ、従来LF版とはRdの対応をずらすと似た。波形の差はある。母音・音源単体の結果で、全文やかわいさの等価性は未証明。
  - **ラボで何を一つ試す：** AKINAと別レンダラで音高・声道を固定し、声帯波形の一軸を動かした等価点を耳で探す。数値が違っても同じ声質に聞こえる写像の候補を作る。

- **[Mixed source model and its adapted vocal tract filter estimate for voice transformation and synthesis](https://doi.org/10.1016/j.specom.2012.08.010)**（2013、公開要旨・著者の結果概要確認）
  - **何がわかった：** LF周期音・ガウス雑音・声道フィルタ・放射特性を別々にモデル化。息漏れの変換と1オクターブ下降の変換に有用だった一方、過渡音の扱いには制約。録音分析・再合成、HMM TTSでも聴取評価しており、ゼロ学習の独立した全文TTSとは異なる。
  - **ラボで何を一つ試す：** 四天王の雑音を減らした版と、周期音と声道の応答に合わせ時間配分だけ変えた版で、子音保持と別の声に聞こえる感じを比較する。

- **[Naturalness Judgement of Prosodic Variation of Japanese Utterances with Prosody Modified Stimuli](https://doi.org/10.21437/Interspeech.2012-200)**（Tsurutani・Ishihara、2012、[本文](https://www.isca-archive.org/interspeech_2012/tsurutani12_interspeech.pdf)）
  - **何がわかった：** 日本語母語話者45人が、バイリンガル話者による短文5つを STRAIGHT で時間・音高の誤り別にモーフィングした音を評定。時間の誤りが音高だけの誤りより自然さを損ねた。一話者の模倣音声、短い朗読文であり、関西弁の合成声一般の結論ではない。
  - **ラボで何を一つ試す：** 同じ声・読みの司会台詞で、音素の境界を一つだけ動かす版と音高だけ変える版を作る。時間変更で句の音高・音量曲線まで変わらないよう、曲線を音素と一緒に移し、実際の出力を測る。

- **[Acoustic Sources of Accent in Second Language Japanese Speech](https://doi.org/10.1177/0023830918773118)**（Idemaru・Wei・Gubbins、2019、公開要旨確認）
  - **何がわかった：** 英語・中国語を母語とする日本語学習者各16人と母語話者10人が短文6つを模倣発話し、日本語母語話者10人が評定。音高アクセントとイントネーションの高低パターンが両学習者群の評定をよく予測した。観察研究で、時間と音高の因果比較ではない。
  - **ラボで何を一つ試す：** 同じ司会の声・モーラ尺・休止を固定して語の高低と句の抑揚を比較する。関西の意図したアクセントを使い、言葉の自然さとキャラクターの声質を別に聴く。

- **[Analysis, synthesis, and perception of voice quality variations among female and male talkers](https://doi.org/10.1121/1.398894)**（Klatt・Klatt、1990、[公開要旨](https://pubmed.ncbi.nlm.nih.gov/2137837/)確認）
  - **何がわかった：** 女性10人・男性6人の二文の反復模倣を分析し、声門の雑音、第一調波の強さ、共鳴の幅、声道の結合をモデル化。KLSYN88による聴取実験では息の雑音が息っぽさの知覚に最も重要で、第一調波だけ強めると高い声では鼻声に感じられる場合もあった。息っぽさと濁り・好みは異なる評価である。
  - **ラボで何を一つ試す：** 基音の指示、周期音、読みと時間を固定し、本物の発声に関わる息の成分だけを比較する。DM02の vt_breath は背景ノイズも含むため、純粋な息の差を調べるならその二つを診断用の別信号として取り出す。聴感判断なしに雑音を減らせば改善するとは言わない。

- **[DDSP-QbE++: Improving Speech Quality for Speech Anonymisation for Atypical Speech](https://arxiv.org/abs/2604.09246)**（Ghosh・Sinha・Stober、2026年4月10日、プレプリント本文 §2.2・表1）
  - **何がわかった：** 16kHzのニューラル声質変換で鋸歯状発振器の位相折り返しに PolyBLEP を適用し、折り返し雑音を低減する設計。補正を外すと予測MOSは2.9→2.6、F0相関は77.2→77.1（100倍表示）だった。予測MOSは人の聴取実験ではない。これはFS01の独立部分音の10ms境界とは別の機構。
  - **ラボで何を一つ試す：** 同一の人工発声指示でサンプルレートだけ変え、折り返す周波数成分が移動するか隔離して比較する。10msの接続由来の周期性と区別し、人の耳の判断とは別に記録する。

- **[Sub-band Cepstral Analysis of Speaker-Specific Information: A Case Study of Japanese Word /saN/](https://doi.org/10.21437/Interspeech.2026-303)**（Ishihara・Clermont・Zhang、Interspeech 2026、[本文](https://www.isca-archive.org/interspeech_2026/ishihara26_interspeech.pdf)、図2・§4.1確認）
  - **何がわかった：** 日本語男性306人の「さん」を機械で話者照合。/s/ では1–2 kHz付近が特に有用で、6.5 kHz付近にも情報があった。/a/ は5–6 kHz、/N/ は1 kHz付近が有用。女性の声や人の耳による話者らしさ・明瞭性・好みは未検証。
  - **ラボで何を一つ試す：** FS01の同一の「さ」の発声指示・尺・音量を固定し、/s/ の1–2 kHz帯だけの相対的な強さを変えた版を試聴。「サ」と聞こえるか、同じキャラに聞こえるかを別々に記録する。声の同一性を守りながら摩擦音の配分を変えるための仮説で、帯域を強めれば改善するという処方ではない。

- **[PASQA: Pitch-Accent-Focused Speech Quality Assessment Model Trained on Synthetic Speech with Accent Errors](https://arxiv.org/abs/2606.20137)**（Kawamuraほか、2026年6月18日、[本文](https://arxiv.org/html/2606.20137v1) §3・表2）
  - **何がわかった：** 日本語母語話者15人が4話者・120合成音を東京方言のアクセント自然さで評価。誤りの少ない順に並ぶ割合は耳の集約評定92.5%、一般的なMOS予測器7.5〜17.5%、専用ニューラルPASQA 85.0%。絶対値の誤差や他方言・声質・かわいさを保証しない。
  - **ラボで何を一つ試す：** 同じ話者・読み・尺・声質でアクセントの山の位置のみをずらした3条件を作り、関西弁として自然かを耳で比較する。総合点やASRを出荷可否には使わない。[著者実装](https://github.com/lycorp-jp/PASQA)は別枠の評価用。

- **[An Evaluation Framework for Text-to-Speech Voice Reconstruction](https://doi.org/10.21437/Interspeech.2026-2600)**（Sanchezほか、Interspeech 2026、[本文](https://www.isca-archive.org/interspeech_2026/sanchez26_interspeech.pdf) §3–6・図1）
  - **何がわかった：** 英語母語の発話障害のある193話者を17のニューラルTTSで再構成し、明瞭さを46人、話者特徴を保った再構成を別の47人が4択の最良・最悪選択で評価。明瞭さではStyleTTS2、再構成ではIndexTTS2が首位で、同じ尺度ではなかった。日本語・かわいさ・DSPの成績ではない。
  - **ラボで何を一つ試す：** Genesisの同じ手本・未学習台詞で、40文版と112文版の規則表による声を条件名なしで並べ、聞き取れたか、手本らしいか、また聴きたいかを別々に判断する。生成にかかった時間も別に記録し、ASRを聴感の代用・本番の許可条件にしない。[著者の公開例](https://minixc.github.io/sap/)。

- **[Formulation of the Process of Coarticulation in Terms of Formant Frequencies and Its Application to Automatic Speech Recognition](https://doi.org/10.20697/jasj.34.3_177)**（佐藤・藤崎、1978年、公開要旨）
  - **何がわかった：** 前後の母音の共鳴目標から連続した変化を2次線形系でモデル化し、男性3人・母音連鎖445発話で限定条件の音素認識98.7%。一般的ASRやかわいさは未評価。
  - **ラボで何を一つ試す：** 肉声の「いえ」「あい」の響きから、既知の母音目標と照合して境界を推定し、正解の時間区切りとの誤差を測る。

- **[Speech Coding and Synthesis Using Parametric Curves](https://sweet.ua.pt/lmtj/lmtj/JesusCawley1997/JesusCawley1997.pdf)**（Jesus・Cawley、Eurospeech 1997、本文§2–4）
  - **何がわかった：** 英語男性1人の239文から12次LSPの時間変化を抽出し、隣接2音ごとに時間を正規化して三次ベジェ曲線を適合。摩擦・破裂など急変には単純な一曲線で不十分、自然な連続発話の完成は未実証。
  - **ラボで何を一つ試す：** 現行Genesis A.effectsの7点×141座標のうち滑らかな帯域だけを曲線係数に置換し、同じ初見台詞で容量と実耳の差を比べる。破裂音は別扱い。

- **[Modeling Coarticulation in Continuous Speech](https://www.isca-archive.org/interspeech_2014/bush14_interspeech.pdf)**（Bush・Kain、Interspeech 2014、本文§2）
  - **何がわかった：** 直前・現在・直後の音響目標の加重和で、F1–4と帯域幅B1–4の連続軌跡を表現。二話者の音声でモデル出力の明瞭度を検査。日本語のかわいさやGenesisの補正表そのものを示したわけではない。
  - **ラボで何を一つ試す：** A.effectsを前後別に入／切し、音素境界の響きの変化を耳で比較。基本音素の鳴り方が固定されるかも確認する。

- **[DDSP: Differentiable Digital Signal Processing](https://arxiv.org/abs/2001.04643)**（Engelほか、ICLR 2020、[著者デモ](https://magenta.withgoogle.com/ddsp)）
  - **何がわかった：** ニューラル推論で合成指示を作り、倍音加算・フィルター付き雑音を微分可能なDSPで鳴らす。音高や音量の操作、楽器音色の移植を実証。ゼロニューラルTTSではない。
  - **ラボで何を一つ試す：** FS01の倍音と残差の指示を書き換えた際、発声機構の同じ部分だけが変わるか隔離した比較を行う。Genesisは指示も規則表を使う点を区別する。

- **[RT-VC: Real-Time Zero-Shot Voice Conversion with Speech Articulatory Coding](https://arxiv.org/abs/2506.10289)**（2025年6月、公開要旨）
  - **何がわかった：** 発話の調音特徴による声質変換とDDSPを組み合わせ、CPU遅延61.4 msを報告（著者の比較で13.3%短縮）。元の発話が必要な声質変換で、文字から規則だけで喋るGenesisや同一機材での速度比較ではない。
  - **ラボで何を一つ試す：** 同じ短い初見文の波形生成時間と、手本から新しい規則を作る時間を別に測り、方式間で同じ時間指標なのかを区別する。

- **[sprocket: Open-Source Voice Conversion Software](https://www.isca-archive.org/odyssey_2018/kobayashi18_odyssey.html)**（Kobayashi・Toda、Odyssey 2018、[本文](https://www.isca-archive.org/odyssey_2018/kobayashi18_odyssey.pdf) §3・[実装](https://github.com/k2kobayashi/sprocket)）
  - **何がわかった：** WORLDとガウス混合モデルによるニューラル不要の声質変換を実装し、2018年の国際比較の基準方式とした。通常は二話者が同じ台詞を話した対応データおよび変換元の音声が必要。TTSではない。
  - **ラボで何を一つ試す：** 許諾を確認した同じ短文を使い、声質変換とGenesisの文字からの合成を分けて耳で比較する。声の似方と手法に必要な入力を混同しない。

- **[ARIS: Low-Resource Glass-Box Neural Source–Filter Synthesis for Phonetic Stimulus Manipulation](https://arxiv.org/abs/2609.29923)**（Ding・Xu、2026年9月24日、[本文 Table 3](https://arxiv.org/html/2609.29923v1#S4.SS4)・[著者試聴](https://n1r.github.io/ARIS_nsf/)）
  - **何がわかった：** 中国語文1時間のモデルで共鳴周波数の教師損失を外すと、予測自然さUTMOSは3.04→3.14だが、F2/F3操作誤差（中央値RMSE95）は37.8→359.6 / 110.1→658.7 Hz。音の評価点が上がっても指定値どおりに鳴るとは限らない。録音からニューラル推定しDSPで再合成する方式であって、Genesisの規則表による初見文TTSとは異なる。日本語やかわいさは未評価。
  - **ラボで何を一つ試す：** 同一の譜・声で共鳴帯域だけを一段階変え、指定した変化と実出力のずれを測る。聴感評価と操作の忠実性を別々に記録する。

- **[A Comprehensive Study of Content Representations for Speech Synthesis](https://arxiv.org/abs/2609.30975)**（Torres・Roebel・Obin、2026年9月25日、[本文 Table 1](https://arxiv.org/html/2609.30975v1)・[著者音声例](https://content-demo.diegotg2000.workers.dev/)）
  - **何がわかった：** 英語LibriTTSのニューラル再合成では、HuBERT第6層の連続特徴は話者照合EER 1.3%、音高軌跡相関0.94と声の情報も保持。ASR教師あり256コード表現ではEER 46.6%（50%が偶然水準）、相関0.33、差分単語誤り率2.7%。内容と声の分離には教師の種類と情報量の双方が関係する。人間の主観的なかわいさや日本語は未評価。
  - **ラボで何を一つ試す：** 同一のカナ・アクセント・台詞を固定し、異なる許諾済み発声規則表だけを交換して、読みの一致と耳で感じる声の同一性を別々に比較する。Genesisはこのニューラル再合成とは異なる。

- **[Disentangling Pitch and Creak for Speaker Identity Preservation in Speech Synthesis](https://arxiv.org/abs/2602.14686)**（Rautenberg ら、2026-02-16、[本文 Table 1–2・Fig. 3](https://arxiv.org/html/2602.14686v1)、[著者の音声デモ](https://groups.uni-paderborn.de/nt/icassp_2026_creak_manipulation/norm_flow.html)）
  - 何がわかった：英語 LibriTTS-R の2,456話者を使ったニューラル YourTTS の実験では、軋み声（creak）の操作に音高が連動する偏りを学習時の音高調整で弱めると、生成4,000発話の音高変化の傾きが −47.04 から −2.63 に減り、HNR・CPP などの変化は残り、機械による話者照合も改善した。今回の同一性評価は機械照合であり、日本語・かわいさ・人の耳での同一性の証明ではない。
  - ラボで何を一つ試す：同じ譜・規則表・音高のまま軋み成分のみを変えた二音を聴き、同じキャラクターの声として聞こえるかを確認する。クリアでない音の原因と軋み声は同一視しない。

- **[Zero-bit self-adaptive spectral noise shaping for speech and audio coding](https://doi.org/10.1186/s13636-025-00441-2)**（Omidi Piralideh・Gournay・Lefebvre、2026-01-13、本文 §4.4・Fig.17–20）
  - 何がわかった：量子化の前後に特定の適応フィルタを使うと、追加ビットなしで波形コーデックの誤差を耳に目立ちにくい周波数へ移せる。G.726 の16 kbpsでは23人×16音源のA/B評価で66.8%が改善側、10人のMUSHRAでは32 kbpsの改善版が通常40 kbpsに近づいた。波形圧縮の結果であり、Genesisの発声規則表や日本語のかわいさで同じ効果を実証したものではない。
  - ラボで何を一つ試す：同じ規則表を同じビット数で量子化し、均一誤差の割当と、響きが変わりやすい帯域を優先する割当の二つをFS01で鳴らして耳で比べる。規則表の量子化に応用できるかは仮説。

- **[Dominant role of temporal–prosodic cues in sentence-level voice discrimination: Insights from interpretable machine learning](https://doi.org/10.21437/SpeechProsody.2026-123)**（Xu・Jiang・Dellwo、Speech Prosody 2026、[本文 §2–4、Fig.1–2](https://www.isca-archive.org/speechprosody_2026/xu26_speechprosody.pdf)）
  - 何がわかった：普通話160話者の無意味語・無意味文576組を252人が同一話者か判定（1人除外）。聴取判断を予測する5種類の分類器の平均正答率は語内66%、文内80%、文で学習し語で検査49%、逆方向62%。文では発話速度や声の周期性の変動の寄与が増した。分類器の重要度であり、速度単独の因果実験、日本語・かわいさの評価ではない。
  - ラボで何を一つ試す：同じ発声規則表・同じ読みと音高で、発話速度だけを変えた初見文を2つ鳴らし、短い語と文とで同じ声に聞こえるかを耳で比較する。声色と喋りの同一性を分ける参考。

- **[Human-Likeness and Conversational Preference Diverge for Synthesized Agent Speech in Customer-Service Calls](https://arxiv.org/abs/2611.16051)**（Girard ら、2026-11-11、プレプリント、[本文 §2–3・図1–3](https://arxiv.org/html/2611.16051v1)）
  - 何がわかった：英語電話応答120発話・市販ニューラルTTS6系統各8声を654人が対比較。人間役者との比較で合成音が選ばれる割合は人間らしさ19%、話したい相手36%、最も好まれた系統49%。UTMOS・UTMOSv2・NISQAのいずれも好みを予測せず、同一系統でも声ごとの差が大きかった。電話帯域・米英語の結果であり、日本語・かわいさは未評価。音響特徴との関連は因果ではない。
  - ラボで何を一つ試す：同一台詞の二つの声を順序を入れ替えて比較し、「人間に近い」と「配信でまた聴きたい」を別の問いにする。認識率や自然さの数値を好みの代理にしない。

- **[A Set of Phonetic and Phonological Rules for Mexican Spanish Revisited, Updated, Enhanced and Implemented](https://rcs.cic.ipn.mx/2014_83/A%20Set%20of%20Phonetic%20and%20Phonological%20Rules%20for%20Mexican%20Spanish%20Revisited%2C%20Updated%2C%20Enhanced%20and%20Implemented.pdf)**（Hernández-Mena・Martínez-Gómez・Herrera-Camacho、2014、本文 §4、[2026-09-03公開 UNAM-G2P 0.1.0](https://pypi.org/project/UNAM-G2P/0.1.0/)）
  - 何がわかった：メキシコ中部スペイン語の文字→音素変換では、曖昧なxや辞書の異読を除いて従来のTRANSCRÍBEMEXとT22関数の出力が99.2%一致した。細かな音声記号の74例もT50で再現。現在のApache-2.0のUNAM-G2Pは音節と強勢も扱うが、2014年の比較は読みの一致であって聴感・波形・2026年版の精度ではない。
  - ラボで何を一つ試す：スペイン語Genesisの読みと強勢を、同じ文についてUNAM-G2PのIPA・音節と突合する。スペインや他方言と混同せず、音色・発声規則表・レンダラの性能とは別に扱う。

- **[Training-Free Pronunciation Transcription via Text-Constrained Acoustic Rescoring](https://arxiv.org/abs/2609.30924)**（Asano・Kubo・Kuroki、2026-09-25、プレプリント、[本文 §3–4・Table 1](https://arxiv.org/html/2609.30924v1)）
  - 何がわかった：辞書・G2Pで読み候補を作り、録音に対する既存ニューラル音声認識器2種の尤度で候補を選ぶ。日本語3コーパス各512発話の正解文入力で、カナCERは文字のみの0.60–1.40%から0.04–0.17%へ低下（JVS-parは準正解ラベル）。ASR文入力では0.64–1.58%。西・仏・英語も比較したがカタルーニャ語は未評価。追加学習不要という意味であって、ゼロニューラル合成ではない。
  - ラボで何を一つ試す：同じ規則表・レンダラで「明日」の読みをアスとアシタに固定して鳴らし、指定カナ・実際の読み・文字起こしを分けて照合する。音の良さや配信採用を判定するゲートにはしない。

- **[Human-like cross-language generalisation in deep neural speaker embeddings and its acoustic foundations](https://doi.org/10.21437/Interspeech.2026-858)**（Xu・Li・Jiang・Dellwo、Interspeech 2026、[本文 §2–4](https://www.isca-archive.org/interspeech_2026/xu26f_interspeech.pdf)）
  - 何がわかった：広東語・英語のバイリンガル女性10名の録音を聴いた40名（各220比較）の既存データと、ニューラル話者特徴量18モデルを比較。同一話者でも言語をまたぐと声の類似判断が下がり、特徴量と耳の順位相関は0.34–0.57。高低・共鳴・倍音と息の手掛かりの重みも言語で異なる。相関は因果ではなく日本語・カタルーニャ語・合成音・かわいさは未評価。
  - ラボで何を一つ試す：同じ話者の規則表で日本語とスペイン語を鳴らし、声色の同一性を言語内・言語間の同じ長さのペアで盲検比較。話者特徴量の点数を耳や発音の良さの代用にしない。

- **[An Acoustic Landmark Database of the English Lexicon via Articulatory Synthesis](https://doi.org/10.21437/Interspeech.2026-1374)**（Cámaraほか、Interspeech 2026、[本文 §3–6](https://www.isca-archive.org/interspeech_2026/camara26_interspeech.pdf)、[著者試聴・可視化](https://mateocamara.com/lexi-challenging-words/)、[実装](https://github.com/MateoCamara/pink-trombone-demos/tree/8ba99fd55dc3200c64471b5075b5c12033334099)）
  - 何がわかった：Pink Tromboneの物理声道を英語読み・音素から発声指示へつなぎ、閉鎖・開放・摩擦などの時刻、指示、波形を対にした合成データ。F0と音素長を固定し、男女2条件。論文の語数・48 kHzと[公開MITデータカード](https://huggingface.co/datasets/mcamara/all-words-in-english-with-pink-trombone)の247,222行・44.1 kHzに差があるため、同一版とは断定しない。指示時刻は人の聴覚上の境界の正解ではない。
  - ラボで何を一つ試す：Genesisの同一譜で破裂音の閉鎖と開放の指示時刻を記録し、FS01/DM02それぞれの実波形の変化時刻を並べる。発声指示と出音のずれを可視化する。Pink Tromboneの音色・人体モデルを採用する必要はなく、自然さ・かわいさは別の聴取課題。

- **[Emotoneer Voice ～ゲームエンジン上で動作するシンセサイザーと連携する非言語発話デザインワークフローの提案～](https://doi.org/10.57518/digrajprocsummer.2026.0_389)**（石川・伊藤・三上、2026/10/21公開、[本文](https://www.jstage.jst.go.jp/article/digrajprocsummer/2026/0/2026_389/_pdf/-char/ja)）
  - 何がわかった：喜び等の強度を0〜1の一軸で指定し、複数のピッチ・音量の時間曲線を補間してゲーム内で発音するJUCE製ツール。波形ファイルでなく数値の設計データを受け渡す。音色・エフェクトは未実装。言語発話、かわいさ、聴取評価はこの報告の対象外。
  - ラボで何を一つ試す：同じ声・同じ台詞の譜を用い、喜びの強度だけ変える一軸の補間を試す。声の同一性と演技の違いを別々に耳で確認する。

- **[Emotoneer Voice ～ゲームにおける非言語発話表現のバリエーションをプロシージャルに拡張する制作・実装システムの開発～](https://www.wiss.org/WISS2026Proceedings/data/demo/1-A17.pdf)**（石川・岡田・伊藤・三上、WISS 2026、12/9デモ、査読なし）
  - 何がわかった：最大8個の時刻・音高の制御点からなる曲線を最大6本、一つの表現軸に配置。線形補間で曲線を作り、JSONをUnityのJUCE実行系に渡す。エディタも実行系も発音処理を共有し、セット名と軸値を維持すればコード変更不要。公開コード・試聴は未確認で、TTS・話者の似せ方・知覚上の効果は検証していない。
  - ラボで何を一つ試す：Genesisの同一規則表・レンダラで同じ台詞の強調度の中間だけ補間し、試聴用と配信用が同じ譜であることを確認する。Orbital kawaiiの類例として、声色でなく時間曲線の連続的操作がどこまで有効か耳で判断する。

- **[LaFresCat: A studio-quality Catalan multi-accent speech dataset for text-to-speech synthesis](https://doi.org/10.1016/j.csl.2026.101945)**（Peiró-Lilja ほか、Computer Speech & Language 100、2026年10月、本文 §3.1・4.1.3・5.2–5.3、図6・8–9）
  - 何がわかった：カタルーニャ語4方言・男女各1人、計8人・3.5時間の録音。中央カタルーニャ語話者の専門家4名による4方言同定で、生声80件は88%、ニューラルMatxa-TTS＋Vocosの合成80件は33%。合成側は別の標準カタルーニャ語テキストを使用（§5.2.1）、同文A/Bではない。合成では母音の差が中央方言寄りになる傾向。音素は方言別のルールベースeSpeak-NG（公式へ統合）で与えているため、入力音素を区別しても音の実現を保証しない。言語同定や日本語話者・かわいさは測っていない。
  - ラボで何を一つ試す：[4CatAc](https://huggingface.co/datasets/projecte-aina/4catac)（160文×4方言の専門家による音声記号列、CC BY 4.0）の中央方言ファイルに絞り、現行globalの読みと音素列を比較する（方言で語彙・形態も異なりうるため、混ぜない）。読みを固定した後、FS01で無強勢の /ə/ と /a/ のF1/F2が区別されるかを確認する。ネイティブ比較用の[LaFresCat録音](https://huggingface.co/datasets/projecte-aina/LaFrescat)はCC BY-NC 4.0であり、公開規則表・商用利用への転用を前提にしない。試聴未実施。

- **[Beyond Utterance-Level Speaker Similarity: Perception-Aligned Segmental Evaluation of Accent in Speech Generation](https://arxiv.org/abs/2610.37912)**（Zhong・Ross・Lai・Richmond、2026/10/27、[本文 §2・4–5](https://arxiv.org/html/2610.37912v1)、プレプリント）
  - 何がわかった：スコットランド・豪州英語の4話者について、母地域の47人が同内容の参照・合成200組を評価。話者と訛りを別々に採点しても順位相関0.71、耳で違った箇所を単語内で指定すると全体評価と順位が変わる場合があり、客観的7距離と区間の違和感との相関は最大0.22。[評価コード](https://github.com/jzmzhong/segmental_accent_evaluation)・[著者デモ](https://jzmzhong.github.io/Segmental-Accent-Evaluation/results.html)公開。対象はニューラルTTS・調音ベース音声変換、英語地域差であり、カタルーニャ語・Genesis・かわいさの結果ではない。
  - ラボで何を一つ試す：カタランつむぎの同じ台詞で規則表・レンダラを固定し、1箇所だけ発音計画を変える。聞き慣れた人にはつむぎらしさ、カタラー話者には発音の違いの位置を別々に尋ねる。全体の話者類似度やASRで局所の問題を見落とさない。

- **[Listenability of Synthetic Speech: On the Effect of Linguistic Registers in Text-to-Speech Input](https://doi.org/10.21437/Interspeech.2026-894)**（Hjuler・Tran・Sitbon、Interspeech 2026、[本文 §3–5・Table 4](https://www.isca-archive.org/interspeech_2026/hjuler26_interspeech.pdf)、[著者の刺激・分析資料](https://github.com/MajaHjuler/TTS_Listenability)）
  - 何がわかった：豪州英語のGoogle TTSを用い47人（英語第一言語30人）に4話題×4種類の文章を聴かせた。ラジオ会話の文字起こしでは主観的努力62.9/100、GPT-4o miniによる説明文では25.2、Wikipedia由来では28.7–28.9。後者3条件間は有意差なし。会話文字起こしは平均155語、その他55–75語で、複数の声・ポーズ調整にも差があるため、文体だけの因果効果や関西弁漫才・かわいさの優劣は示さない。
  - ラボで何を一つ試す：ぬくみの同じ情報を、長さと声・規則表・レンダラをそろえた説明文と会話調で読み、どちらが楽に聞き続けられるかを耳で比較する。自然な文体・聞き取れること・聞き疲れを別々に評価し、配信の台詞に新規制約は加えない。

- **[Prosodic ABX: A Language-Agnostic Method for Measuring Prosodic Contrast in Speech Representations](https://doi.org/10.21437/Interspeech.2026-478)**（Sun・McIntosh・Choi・Yeo・Saito・Minematsu、Interspeech 2026、[本文 §2–5](https://arxiv.org/html/2604.02102v1)、[補足・試聴](https://prosodyabx.github.io/)、[比較データ](https://huggingface.co/datasets/HaitongSUN/prosodic-abx)）
  - 何がわかった：カナが同じでアクセントの異なる日本語23組（2–4モーラ、母語話者10人の録音）。母語聴取者18人のABX誤りは9%、自己教師あり音声表現17モデルの最良層でも19%。異なる話者間で高低パターンを判別させる課題で、好み・声の似方・発話全体の自然さの評価ではない。英語の強勢では人とモデルの順位が異なり、言語間の一般化は限定的。
  - ラボで何を一つ試す：同じカナと同じ規則表・FS01でアクセント位置だけ変えた音を二つ作り、別の声の同じ高低型と比較する。どちらに聞こえるかを耳で確認し、音高幅が広くなったことと正しい位置で上げ下げしたことを区別する。

- **[Exploring Pre-training Benefits on Phoneme Addition through Fine-tuning in Speech Synthesis](https://doi.org/10.21437/Interspeech.2026-208)**（Murata・Miyazaki・Koriyama・Toda、Interspeech 2026、[本文 §2–4・図2–3](https://www.isca-archive.org/interspeech_2026/murata26_interspeech.pdf)）
  - 何がわかった：事前学習で見ていない音素を追加するニューラルCFS2＋HiFi-GANの実験。英語の破裂音・前舌母音を意図的に抜いた合成データ、および英語VCTK→日本語JSUT（日本語固有20音素、評価100文）で、100～2000発話の同量学習を比較。追加音素の認識誤り率はゼロからの学習が同等以上、事前学習は主に自然さの自動指標UTMOSに有利。人の耳・DSP・同一話者の言語移植を評価した研究ではない。
  - ラボで何を一つ試す：Genesisの同じ声で特定の無声化モーラ連結だけを学習例から除いた表と、その連結の例だけを追加した表を比較し、未学習の文でその音が聞き取れるか、声らしさが保たれるかを別々に耳で確認する。全体の自然さやASR点を未観測音の発声能力と同一視しない。

- **[Universal Speech Content Factorization](https://doi.org/10.21437/Interspeech.2026-198)**（Xinyuanら、Johns Hopkins大学、Interspeech 2026、[本文 §3–4・表3–5](https://www.isca-archive.org/interspeech_2026/xinyuan26_interspeech.pdf)、[コード](https://github.com/HSTEHSTEHSTE/uscf)・[著者試聴](https://hstehstehste.github.io/Projects/uscf.github.io/index.html)）
  - 何がわかった：WavLM特徴を線形変換で発音内容と話者に分ける研究。TIMIT同音素の話者照合EERは21.77%→36.40%（識別しにくくなった）、音素EERは11.56%→11.43%。音声変換の追加話者データ10秒で話者類似度0.524、40秒で0.564、4秒で0.42。ランク50～100では比較的安定、20では悪化。ニューラル特徴・合成器を使う方式で、DSPや多言語のGenesisの12係数が十分だという証拠ではない。
  - ラボで何を一つ試す：同じ声・未学習文の規則を、言語に共通化する成分と個別の音素・文脈を残す成分に分け、保持する情報量だけ増減する。音の聞き取りと話者らしさを別々に耳で比較する。低次元化を分離成功と同一視しない。

- **[Assessing the Impact of Noise and Speech Enhancement on the Intelligibility of Speech Codecs](https://doi.org/10.21437/Interspeech.2026-1459)**（Behringerら、Fraunhofer IIS、Interspeech 2026、[本文 §2–3・表2](https://www.isca-archive.org/interspeech_2026/behringer26_interspeech.pdf)）
  - 何がわかった：英語48文・4話者、160人の聴取者・7670件の有効回答。雑音下の伝統型2方式とニューラル4方式を比較。低SNRで伝統型が有利だがビットレートは異なる。聞き取り95%以上でも聴取努力に有意差。Whisper baseの人の書き取りとのPearson相関は条件平均0.973、個別音声0.679、large-v3はそれぞれ0.941、0.762。音声伝送の研究であり、FS01・日本語TTS・かわいさへの直接的結論ではない。
  - ラボで何を一つ試す：同じ入力をFS01等の経路で鳴らし、聞き取れた言葉に加えて「無理せず聴けるか」を別欄で比較する。ASRとの相関が条件平均で高くても、一つの短い発話の実耳評価を置換しない。

- **[How Speaker Normalization Procedures Influence the Computational Modelling of Non-native Vowel Perception: Implications for the L2LP model](https://doi.org/10.21437/Interspeech.2026-1574)**（Lee・Yazawa・Whang・Escudero、Interspeech 2026、[本文 §3–4・表1](https://www.isca-archive.org/interspeech_2026/lee26l_interspeech.pdf)）
  - 何がわかった：同じ母音でも、話者ごとの響きの基準を何でそろえるかで外国語の母音の分類が変わる。スペイン語の F1・F2 で学習した同一構造の分類器6種を英語母音10,825例に適用し、既報の英語を知らないペルー・スペイン語話者の知覚と比較。生のHzでは9母音中4種、個人ごとの平均・標準偏差でそろえるLobanov法では7種が最多回答カテゴリと一致（相関0.39→0.75）。ニューラル分類器による知覚モデルで、音声合成やカタラーでの聴取を実証したものではない。
  - ラボで何を一つ試す：同じ話者の規則表から母音のF1・F2の話者内基準を得て、言語別の母音目標を移した際に、生Hz基準と話者内基準の違いだけを比較する。対象言語の母音の聞き分けと元の声らしさを別に耳で評価し、正規化で音色まで消していないか確認する。

- **[A preliminary exploration of stop-vowel coarticulation in Māori](https://doi.org/10.21437/Interspeech.2026-1456)**（Shieldsら、Interspeech 2026、[公開要旨](https://www.isca-archive.org/interspeech_2026/shields26_interspeech.html)、本文未確認）
  - 何がわかった：マオリ語の流暢な女性話者7人、強勢母音524例。前後の破裂音 /p t k/ の文脈によってF1・F2が有意に変わり、特に母音の前後方向の響きに影響が見られた。予備的な音響研究で、聞き取りや日本語・カタラーでの効果は未検証。
  - ラボで何を一つ試す：同じ母音・声・高さで、隣の破裂音だけを替えた例を用意し、学習表の母音のF2時間変化を子音文脈別の規則と一律の規則で比較する。言語に共通する調音の効果と個別言語の実測差を区別する。

- **[VoiceQualityGUI: A Tool for Word-Level Voice Quality Modifications](https://www.isca-archive.org/interspeech_2026/lameris26b_interspeech.pdf)**（Lameris・Villamil・Ward、Interspeech 2026、本文2ページ・図1–2）
  - 何がわかった：既存音声から高さの基準を整え、単語を選択して息っぽさ・きしみ・鼻への響きの3つを局所的に変える試聴GUI。時間付きの操作値も保存する。英語約17時間20分でFreeVCを調整したニューラル音声変換で、30秒以上の対象音声と時間付き文字列が必要。日本語やかわいさでの聴取成績は報告していない。
  - ラボで何を一つ試す：AKINAの同じ発声計画で一語だけ息成分を段階的に変え、台詞の印象や聞きやすさが変わるかを保存した数値と耳で往復する。文全体の声質を一律に変更しない。

- **[Vocal Tract Disparity and Potential Implications for Speaker Recognition](https://doi.org/10.21437/Interspeech.2026-2627)**（Danner・Vyshnevetska・Friedrichs・Moran、Interspeech 2026、[本文 §2–4・図3](https://www.isca-archive.org/interspeech_2026/danner26_interspeech.pdf)）
  - 何がわかった：成人73人の安静時MRIと、そのうち32人の5母音の動画MRIを解析。声道の大きさを調整して形のばらつきを調べると、全母音をまとめた調音形状の個人差は男性群が有意に大きかった（p=0.006）が、安静時・各母音単独では有意差なし。本人識別の聴取・話者認識の成績との直接対応は未検証。
  - ラボで何を一つ試す：同じ読み・高さ・時間で、話者の母音ごとの響きの差を一律尺度で圧縮する場合と残す場合を比較する。別人の声と聞き分けられるかを耳で判断し、平均声道寸法を個人らしさと同一視しない。

- **[CrossAccent-TTS: Cross-Lingual Accent-Intensity Controllable Text-to-Speech via Disentangled Speaker and Accent Representations](https://doi.org/10.21437/Interspeech.2026-1744)**（Annamdevulaら、Sony Research India、Interspeech 2026、[本文 §4・表1–2](https://www.isca-archive.org/interspeech_2026/annamdevula26_interspeech.pdf)・[著者デモ](https://research.sri-media-analysis.com/interspeech26-cross-accent-tts/)）
  - 何がわかった：話者の特徴と外国語訛りを分け、訛りの強さを0・0.3・0.6・1で段階的に変えるニューラルTTS（Qwen2.5＋Neucodec）。インド諸語の実験でXTTS v2に比べ元の訛り残存指標0.284→0.203、目標訛り類似度0.284→0.371、話者自動類似度0.832→0.842。20人の聴取者が目標訛りを評価。カタラー・日本語・DSP方式での結果ではない。
  - ラボで何を一つ試す：同じ話者規則・カタラー文の言語用音素連結だけを段階的に移植して、元の声らしさと目標言語らしさを別々に判定する。話者情報を丸ごと平均化しない。

- **[Multilingual Multi-Speaker Unit Vocoders: A Systematic Analysis of Discrete Speech Representations](https://www.isca-archive.org/interspeech_2026/kothari26_interspeech.html)**（Kothari・Gangwar・Arigala・Umesh、Interspeech 2026、[本文 §3–4・表2–3](https://www.isca-archive.org/interspeech_2026/kothari26_interspeech.pdf)）
  - 何がわかった：ベンガル語・ヒンディー語・タミル語・テルグ語、各16人の未学習話者でニューラルData2Vec-AQC＋BigVGANを比較。話者を指定しない場合、500→10000クラスタでベンガル語WER60.42%→25.13%に改善する一方、話者類似度0.16～0.21程度で声が混ざる。話者条件を追加すると10000クラスタで0.67～0.77。自動指標による研究で、耳・DSPでの再現性・日本語に直接一般化できない。
  - ラボで何を一つ試す：同じ発声計画の言語別音素の統合粒度だけを変え、別の音が同じ規則へ潰れる箇所を特定する。言語音の識別と元話者らしさを別の指標として評価する。

- **[A Large-Scale Dataset of Listener Impressions of Emotional TTS](https://doi.org/10.21437/Interspeech.2026-1521)**（Cooperら、NICT・A*STAR・名古屋大学、Interspeech 2026、[本文 §2–5](https://www.isca-archive.org/interspeech_2026/cooper26_interspeech.pdf)）
  - 何がわかった：英語の自然音声と13合成方式から5感情・18,208音声、米国英語母語話者262人の評価。目標感情を隠して分類を答え、その後ラベルを開示して感情一致度を測る。音質の自動予測と人による方式順位の相関0.80、LLM判定の感情一致度順位は0.84だが感情によって変動。方式間で声・文が揃わない条件もあり、個別順位や日本語のかわいさを保証しない。
  - ラボで何を一つ試す：同じ声・文・高さで語尾の間だけを変え、最初にどんな感情に聞こえたか、次に意図した演技と一致したかを聞く。かわいさや音質とは別の評価欄にする。

- **[Not Quite My Tempo: Voice Activity-aware Speech Synthesis for Lip-Synchronous Dubbing](https://doi.org/10.21437/Interspeech.2026-1407)**（Pérez-González-de-Martosら、Interspeech 2026、[公開要旨](https://www.isca-archive.org/interspeech_2026/perezgonzalezdemartos26_interspeech.html)、本文未確認）
  - 何がわかった：動画から口の詳細な形を入力する代わりに、声が出ているか・休止かの2値時系列を条件として用いる吹替音声合成。著者は同期精度と自然な韻律・意味に沿う間を両立したと報告し、推論時にその条件を省ける設計も提案。数値・言語・対象話者・詳細な合成経路は要旨からは未確定。
  - ラボで何を一つ試す：既存の舞台の呼吸・口パク時刻に対し、同じ台詞の休止境界だけを指定する場合と指定しない場合で音声を比較する。発声時間の一致と口形の一致や自然さは別に確認する。

- **[Voice parameter shifts and the perception of emotion in Irish synthetic utterances](https://doi.org/10.21437/SpeechProsody.2026-180)**（Giovannini・Wang・Ní Chasaide・Gobl、Trinity College Dublin、Speech Prosody 2026、[本文 §2–3・図3](https://www.isca-archive.org/speechprosody_2026/giovannini26_speechprosody.pdf)）
  - 何がわかった：アイルランド語ケリー方言のTTS男性声1文に、同一話者の感情発声から抽出したF0・音源強度Ee・声門波形Rdの調整をLFモデルで適用。全体・強勢母音のみ・両者の3条件（幸福・悲哀には速度、幸福にはフォルマントの追加変化あり）を習熟度の異なる31人が評価。両者併用で感情認識53～94%、全体変更のみでも幸福100%、悲哀94%。個々の感情と活性度には混同もあり、基礎TTSまで非ニューラルとは限らず日本語・かわいさは未検証。
  - ラボで何を一つ試す：同一のGenesis声で、全体の韻律を固定して強勢母音部分の音源波形規則だけを弱・強で調整し、台詞の感情変化と声らしさを耳で別々に評価する。

- **[The Dawn of Psychoacoustic Reverse Correlation: A Data-Driven Methodology for Determining Fine Grained Perceptual Cues of Speech Clarity](https://doi.org/10.21437/Clarity.2025-12)**（Tuttosí・Yeung・Wang・Aucouturier・Lim、Clarity 2025、[本文 §2–3](https://www.isca-archive.org/clarity_2025/tuttosi25_clarity.pdf)）
  - 何がわかった：フランス語母語の英語学習者75人と英語母語50人に、Matcha-TTSで語・前文の時間を逆方向に変えた4句×11条件の母音聞き分け試験。前者では緊張母音の語を1.6倍伸ばす条件で正答率17ポイント以上改善、弛緩母音では伸ばして最大37ポイント低下。母語者の元の正答はほぼ100%。英語4語の結果で、聴覚障害・日本語・カタラーへの一般化は未確認。
  - ラボで何を一つ試す：発声全体を遅くするのではなく、聞き取り損ねた音の前後を含む相対時間比のみを変えて聴く。長くすれば必ず聞こえるとは仮定しない。

- **[La lateral palatal /ʎ/ i el ieisme en català central. Un estudi sociofonètic](https://doi.org/10.2436/20.2504.01.240)**（Sílvia Rovira López、Universitat de Barcelona、Treballs de Sociolingüística Catalana 36、2026、[本文 pp.159–181、§5–6及び図5–6](https://publicacions.iec.cat/repository/pdf/00000548/00000003.pdf#page=161)）
  - 何がわかった：中央カタラーのMaresmeでカタラー母語話者30人（12～75歳）に92語を発音させ、側音 /ʎ/ が /j/ 系に置き換わる割合を調査。12～18歳群85%、55～75歳群1%、カタラー使用頻度低群82%・高群2%。語頭で置換が増え、語末では少ない傾向。同一人物の語ごとの揺れも観察。地域・少人数の産出調査で、標準発音の一律変更や聞き取り改善を示すものではない。
  - ラボで何を一つ試す：標準の /ʎ/ は温存し、lluna等の語頭だけ /j/ を許す別の発音設定で比較する。カタラーらしさ・若い口調と元の声らしさを耳で別々に評価し、無条件で全llを置換しない。

- **[Dynamic blending and assimilation in Catalan lingual fricative sequences. An ultrasound and acoustic study](https://doi.org/10.1017/S002510032400001X)**（Daniel Recasens、Universitat Autònoma de Barcelona、JIPA 54、2024、[本文 §2–3](https://www.cambridge.org/core/journals/journal-of-the-international-phonetic-association/article/dynamic-blending-and-assimilation-in-catalan-lingual-fricative-sequences-an-ultrasound-and-acoustic-study/71B845C359E13C735DBD4F84268C752F)）
  - 何がわかった：中央カタラーの日常使用者5人・4文×6回を舌の超音波・摩擦音スペクトルで同時計測。/ʃ#s/ は二音の中間または途中から中間へ連続移行し話者差がある一方、/s#ʃ/ は音響上後続の /ʃ/ に同化しやすく、前者の摩擦区間が長い。聴取評価・日本語の摩擦音との直接比較は行っていない。
  - ラボで何を一つ試す：同じ声・母音で /s#ʃ/ と /ʃ#s/ の音源スペクトルのつなぎだけを対称・非対称で比べる。前後関係を反転すれば同じ規則を逆向きに使えるとは限らない。

- **[Automatic Assessment of L2 Speech Intelligibility: Segmental Error Ranking](https://doi.org/10.21437/Interspeech.2026-2522)**（Pludra・Krysińska・Jekiel、Interspeech 2026、[本文 §2–5・表3](https://www.isca-archive.org/interspeech_2026/pludra26_interspeech.pdf)）
  - 何がわかった：複数母語の英語学習者の録音600本を120人が5段階評価（各録音5人）。音素誤り・置換率からのAdaBoost回帰は評価との相関0.74、ASRのWER基準は0.67。/z/・/s/ や /ɛ/・/ə/ 等の誤りが重要とされた。ただし自動音素認識に依存する相関的分析で、語内位置・韻律の影響を未評価、英語以外に順位を転用できない。
  - ラボで何を一つ試す：カタラーの母語話者に原文なしで意味を書き取ってもらい、意味が逆転・変化する音素の誤りを優先して直す。訛りの消去やASR言語判定の最大化とは分ける。

- **[Relative Importance of Formants to the Intelligibility of Vocoded Speech in Cochlear Implant Simulation](https://doi.org/10.21437/Interspeech.2026-143)**（Cai・Ding・Wang・Chen、Interspeech 2026、[本文 §2–4・図2](https://www.isca-archive.org/interspeech_2026/cai26_interspeech.pdf)）
  - 何がわかった：普通話母語の正常聴力10人、男性1話者の文から最初の3フォルマントを追う正弦波音声を作成。広帯域条件の単語認識は全3本97.2%、F3除去85.7%、F1除去50.7%、F2除去31.4%。ただし4帯域の人工内耳模擬ではF1の影響が最大になる。録音由来の正弦波音声・少人数の知覚実験で、自然さや声色・他言語を評価していない。
  - ラボで何を一つ試す：明瞭でない母音のF1・F2の時間軌跡を別々に変え、その他の響き・韻律を固定して聞き取りと話者らしさを比較する。F3が不要とは結論しない。

- **[Cross-linguistic word-medial stop lenition: A Functional PCA approach](https://doi.org/10.21437/Interspeech.2026-1786)**（Lee・Sonderegger・Clayards、McGill University、Interspeech 2026、[本文 §2–4・図2–3](https://www.isca-archive.org/interspeech_2026/lee26p_interspeech.pdf)）
  - 何がわかった：英語・スペイン語など9言語の母音間子音147万例を10ms単位の強度曲線で比較。有声破裂音は9言語中8言語で語中の方が短く、強度の落ち込みも浅い。スペイン語では語中で強度変化は弱くなるが長さは有意に変わらない。言語別の傾向であり、カタラー・日本語や聴取改善は直接検証していない。
  - ラボで何を一つ試す：同じ声・発音列で語中と語頭の破裂音の強度包絡だけを分け、長さは固定して聴き比べる。子音を一律強めることが明瞭化になるとは限らない。

- **[Vowel Allophony Improves Maximum-Likelihood Classification of Warlpiri Consonants](https://doi.org/10.21437/Interspeech.2026-3107)**（Cram・McGahay・Sundara、UCLA、Interspeech 2026、[本文 §2–4・表1–2](https://www.isca-archive.org/interspeech_2026/cram26_interspeech.pdf)）
  - 何がわかった：豪州のワルピリ語女性14人（25～50歳）の録音、母音間子音から抽出した初期5081例を分類。子音自身の特徴のみから隣接母音中央のフォルマント情報を加えると、子音分類のマクロF1はCV 0.654→0.702、VC 0.647→0.681。モデルでの分類であり、人の聞き取り実験やカタラーでの効果は未検証。
  - ラボで何を一つ試す：誤認される子音を変えず、その前後の母音中央まで届く響きの変化だけを規則表で変えて聴き比べる。接続境界の数msだけでなく、母音自体に子音の手掛かりが残るか調べる。

- **[Estimation de l'âge d'un locuteur par des auditeurs humains et un système de détection : comparaison et analyse acoustique](https://doi.org/10.21437/JEP.2026-76)**（Millotら、Inria・Sorbonne Nouvelle、JEP 2026、[本文 §2–4・表3](https://www.isca-archive.org/jep_2026/millot26_jep.pdf)）
  - 何がわかった：VoxCeleb2の未学習535話者の録音でニューラル年齢推定の平均絶対誤差6.8歳。89人が32組の3秒音声を比較。人と機械の成績にはともにF0とH1−A3（音源の傾きの手掛かり）が関連、人の成績にはF1と発話速度も関連した。相関的分析で、聴取の一部は偶然水準に近く、若年・高齢の資料不足と録音品質に制約。
  - ラボで何を一つ試す：話者名を隠したGenesis規則表から高さ・響き・息・時間の指標を読ませ、若く聞こえる順序を予測させる。同じ声の試聴での順位と比較し、実年齢の推定とは区別する。

- **[On the Production and Perception of a Single Speaker's Gender](https://doi.org/10.21437/Interspeech.2025-2372)**（Netzorgら、UC Berkeley・KTH、Interspeech 2025、[本文 §3–4・表2](https://www.isca-archive.org/interspeech_2025/netzorg25_interspeech.pdf)、[著者データ・試聴](https://berkeley-speech-group.github.io/DisentangledSourceFilterDataset/)）
  - 何がわかった：一人の声の専門家が高さ・響き・声の厚さの25設定を発声、英語の2文を計660人が評価。声の性別印象のランダムフォレスト予測では響き（フォルマント間隔）の重要度が平均F0の3.13倍。自然さ、本物らしさはこれらの少数指標では平均値予測を実質的に超えなかった。同一話者の実験で、個人の性自認や別言語の声質を決めつけられない。
  - ラボで何を一つ試す：F0を固定し、Genesis規則の母音フォルマント間隔だけを段階的に変更。LLMの女性的・男性的な聞こえ方の予測と人の評定を比較し、自然さやかわいさは別の問いにする。

- **[Testing the relevance of speech rate, pitch and a glottal Chink for the perception of age in synthesized speech using formant synthesis](https://doi.org/10.21437/Interspeech.2007-697)**（Winkler、TU Berlin、Interspeech 2007、[本文 §2–3・表3–4](https://www.isca-archive.org/interspeech_2007/winkler07_interspeech.pdf)）
  - 何がわかった：HLsynの規則ベースフォルマント合成で作ったドイツ語2語を20人が評価。発声速度4.5→9.5音素/秒で、平均印象年齢は女性声59.3→42.9歳、男性声62.9→46.0歳。声門の隙間も影響したがF0単独の主効果は有意でなかった。単語・合成条件が限られ、別言語や若いキャラクター声の結果は未確認。
  - ラボで何を一つ試す：同じ声・高さ・響きで発話時間規則だけを変えて印象年齢を比較し、音程だけを動かした対照条件と分ける。

- **[corpusgen: An Open-Source Toolkit for Phoneme-Coverage-Optimized Speech Corpus Design Across Languages](https://www.isca-archive.org/interspeech_2026/syed26_interspeech.html)**（Syedら、Florida Tech・Daffodil・Deakin、Interspeech 2026、[本文 §2–4](https://www.isca-archive.org/interspeech_2026/syed26_interspeech.pdf)、[実装 Apache-2.0](https://github.com/jemsbhai/corpusgen)）
  - 何がわかった：音素・2音・3音の網羅を評価し、例文候補から少数の文で不足音を埋める集合被覆・整数計画等6手法を統合。eSpeak-NGで100以上の言語の音素化、40言語で試験したと報告。文の生成には任意のLLMも使えるが、合成器自体ではなく、本文にはGenesisの声質を実測した結果はない。
  - ラボで何を一つ試す：Genesisの既存音素列を基準として、あいえるたんの385種類の隣接ペアの不足・低頻度ペアを拾う例文を、追加録音時間当たりの新規ペア数で選ぶ。G2Pの音素定義の一致と韻律・耳の評価は別途確認する。

- **[Entropy-based sentence selection for speech synthesis using phonetic and prosodic contexts](https://doi.org/10.21437/Interspeech.2015-692)**（Noseら、Interspeech 2015、[本文 §2–4・図1–5](https://www.isca-archive.org/interspeech_2015/nose15_interspeech.pdf)）
  - 何がわかった：日本語案内対話の8439発話（ガイド話者の音声）から93文を検証に分離。音素2連・特殊3連、アクセント句長/型、文長を同時に均衡させる例文選択でHMM合成のスペクトルとF0の再現誤差が概ね改善、5000モーラでのアクセント分布はランダム40000モーラに近かった。時間誤差は明確な優位がなく、主観評価・短時間Genesis学習の効果は未検証。
  - ラボで何を一つ試す：同一教師・同じ録音秒数で隣接ペアだけを最適化した例文集と、アクセント句の長さ・型も含めた例文集を比べる。少数データでの喋りの癖と響きを別々に聴く。

- **[Formant-Guided Speech Repair for Enhanced Comprehension of Dysarthric Speech](https://doi.org/10.21437/Interspeech.2026-1217)**（Chen・Tzeng・Busso・Lee、台湾清華大学・CMU、Interspeech 2026、[本文 §2–3・表2–3](https://www.isca-archive.org/interspeech_2026/chen26n_interspeech.pdf)、[実装](https://github.com/xinyu0308/FAST-SR)、[著者試聴](https://xinyu0308.github.io/FAST-SR-Demo/)）
  - 何がわかった：母音の中央80%のF1/F2中央値を基準に、参照母音との距離に応じて局所的にスペクトルを補正するFAST。XTTS v2を含むニューラル再合成との併用研究であり、主データ（中国語44話者）のCERは補正なし28.52%→補正あり22.33%。18人の母語話者による4話者120サンプルの評定では明瞭さ4.38→4.60、聴取負荷1.66→1.49（5段階）。話者類似度は若干低下し、英語では補正単独の認識改善もなかった。健康な合成音声・カタラーへの一般化や耳による確認は未実施。
  - ラボで何を一つ試す：同一つむぎ規則表の母音中心周波数だけを対象言語の参照へ少しずつ寄せ、子音・韻律・持続時間を固定して明瞭さとつむぎらしさを別々に比較する。ASR結果のみで採否を決めない。

- **[Speech-rate variation and the prediction of duration](https://aclanthology.org/C88-1020/)**（Campbell、IBM UK、COLING 1988、[本文 pp.93–95](https://aclanthology.org/C88-1020.pdf)）
  - 何がわかった：英語の音素ごとに通常長・最短長を持ち、強勢や句の位置などで伸縮するKlatt式を実際の放送音声から再調整。3959音節で予測と実測の全体比平均100.2%でも標準偏差19.18%が残り、局所的な速さの変動を別に扱う必要があった。単一の朗読素材中心の途中報告で、数値の他言語適用は未検証。
  - ラボで何を一つ試す：Genesis規則の予測尺と教師音声の実尺を3音節単位で比べ、音素固有の長さと局所話速を別々に可視化する。合成後の波形尺が計画と一致することも独立に検証する。

- **[Word Lengthening as a Function of Utterance Position: A Multi-Corpus Study](https://doi.org/10.21437/Interspeech.2026-1379)**（Cámara・Blanco・Godino・Choi・Shattuck-Hufnagel、UPM・MIT、Interspeech 2026、[本文 §3–7・表1–3](https://www.isca-archive.org/interspeech_2026/camara26b_interspeech.pdf)、[補足資料](https://mateocamara.com/word-lengthening/)）
  - 何がわかった：英語・スペイン語の4コーパス（39,470話者交替直前語、206,268中間語）で、同じ話者・同じ収録内の同じ単語9,018組でも交替直前の語が平均79.9 ms長かった（77.1%が正方向）。複数音節語では差が語末音節に集中し、相づちのみでは差が小さい（平均22 ms）。観察研究であり、聴取実験、因果効果、日本語・カタラーへの一般化は未検証。
  - ラボで何を一つ試す：同一話者表・同一台詞で、文末だから一律に伸ばす条件と、話者交替の直前だけ末尾音節を伸ばす条件を比較。相づちと続けて話す文末を別扱いにし、実際の無音時間や合成待ちとは混同しない。

- **[Self-Supervised Source-Filter Model of Speech Production (SoFilNet)](https://arxiv.org/abs/2610.18120)**（Meka・Ramesh・Kodukula、IIT Hyderabad、2026年10月13日プレプリント、[本文 §V・表I–V](https://arxiv.org/html/2610.18120v1)、[著者試聴ページ・本文記載、接続未確認](https://nani-meka.github.io/sofilnet-samples/)）
  - 何がわかった：録音の10msごとに基音・有声性・5帯域の息/雑音比・共鳴/反共鳴・音量をニューラルで推定。28数値から元音の位相を使わずDSPで再合成した192発話ではPESQ 2.12、STOI 0.903、母音F1–F3平均絶対誤差67Hz（Praat 77.2Hz）。スペクトルの各点誤差だけではピークがぼけるため、帯域内の周期成分比とピーク対谷の差も学習目標にした。元発話の再合成であり、新しい台詞を学習規則で読むGenesis型TTSではない。健康成人朗読中心、声門波形・jitter/shimmerは分離できず、耳では未確認。
  - ラボで何を一つ試す：同じ音素間A規則で、平均スペクトル誤差だけでなくピークと谷の差も教師音と比較し、谷を埋めてしまう平滑化が「ぼやけ」に関係するか一変数の聴き比べで確認する。

- **[Disentangling sociophonetic and physiological variation in /s/ acoustics across 12 languages](https://doi.org/10.21437/Interspeech.2026-2975)**（Lipari・Sonderegger・Clayards、McGill、Interspeech 2026、[本文 §2–4・表1](https://www.isca-archive.org/interspeech_2026/lipari26_interspeech.pdf)、[データ・コード](https://osf.io/m58e3/)）
  - 何がわかった：12言語1,386話者（日本語137人、スペイン語97人）の朗読から語頭 /s/ 128,949個を解析。母音F1–F3の間隔から推定した声道長が短いほど、ほとんどの言語で /s/ のスペクトルピークが高い。一方、声道長で調整した性別の効果は言語差があり、日本語では有意でなかった。推定声道長も発声で変化し得るため、数値から実際の性別・年齢やかわいさを断定する研究ではない。
  - ラボで何を一つ試す：母音の共鳴間隔を固定し、/s/ のピーク周波数だけを動かす比較を作り、声の印象がどう変わるかを確認する。規則表からの印象推定には言語別の基準と不確実性を添える。

- **[Articulatory Source-Filter TTS: Physically Grounded Control through Vocal Tract Kinematics](https://arxiv.org/abs/2610.00735)**（Bandekar・Watanabe・Ghosh、IISc・CMU、2026年9月30日プレプリント、[本文 §VI・表V〜VII](https://arxiv.org/html/2610.00735v1)、[著者試聴・本文記載、接続未確認](https://coding-phoenix-12.github.io/ArticulatorySFTTS/)）
  - 何がわかった：舌・唇・顎の推定軌跡を明示的に持つニューラルTTS（33Mパラメータ、ボコーダ等を除く）。英語 bird の舌先・舌体の挙上を平坦化すると、r音で生じるF3の低下が消えた。別話者の音源と声道フィルタを組み合わせたときもF0は主に音源側、共鳴はフィルタ側に従う。英語LibriTTSのclean条件でWER 5.53%、20人の自然さ評定3.76/5。ニューラル推論を必要とし、音声から読める規則を抽出してDSPだけで読むGenesisとは別方式。方言変更例の聞き取りや声の同一性を人が評価した結果は未確認。
  - ラボで何を一つ試す：同じ話者規則を固定し、対象言語の /r/ を鳴らすときだけ共鳴推移を変更、母音・音高・時間を固定して聞き取りと話者らしさを別々に比較する。

- **[Phonetic Error Analysis of Raw Waveform Acoustic Models](https://doi.org/10.21437/Interspeech.2026-798)**（Loweimiら、Edinburgh・Cisco・SLAI/CUHK-SZ・King's College London、Interspeech 2026、[本文 §5.1–5.3・表4–5](https://www.isca-archive.org/interspeech_2026/loweimi26b_interspeech.pdf)）
  - 何がわかった：英語TIMITの音素認識を音の種類ごとに分解。時間方向の文脈を扱うニューラル層を足すと、二重母音・摩擦音・半母音の誤り率低下は著者集計で相対28%・19%・18%、母音は約10%。WSJによる事前学習の効果も子音約30%、母音＋二重母音約10%。破裂音と摩擦音、母音と半母音等の混同は複数方式で残る。英語の認識器の結果で、人の聴感やカタラー合成の実証ではない。
  - ラボで何を一つ試す：Genesisの予定音素とヒントなし音素認識を時間で対応させ、脱落・置換・挿入を分類別に集計する。例えば /w/ 前後の偏りが見つかったら教師・合成の遷移軌跡を比較し、単語ASRだけでは実際の発音を断定しない。

- **[Dialect Bias in Speech Recognition Across 10 Spanish and French Varieties](https://doi.org/10.21437/Interspeech.2026-458)**（Nietoら、Stanford・Google、Interspeech 2026、[本文 §4–5・表2–4](https://www.isca-archive.org/interspeech_2026/nieto26_interspeech.pdf)）
  - 何がわかった：スペイン語とフランス語の10地域変種・129話者・約20時間の会話で7種のASRを比較。Whisperはチリの活用語尾をアルゼンチン等の形に置換することがあり、正しい語尾の確率が1%以下となる例も多かった。話者を分けた追加学習ではWhisper large-v3の音響側を固定してもWERは西4.77→4.29%、仏5.49→5.27%；文字生成側固定では4.44%、5.51%。この条件では文字生成側の影響が大きいが、カタラー・個々の話者・全音素への一般化は未実証。
  - ラボで何を一つ試す：対象方言の母語話者が録音した同一文とGenesisの音声を、同一ASR・同一設定で原文ヒントなしに認識させる。教師の方にも起きる方言固有の置換は別欄にし、規則表の誤りと決めつけない。

- **[Do speech foundation models perceive speaker similarity as humans do?](https://doi.org/10.21437/Interspeech.2026-1172)**（Kishi・Yagi・Takamichi・Saito、慶應・東京大学、Interspeech 2026、[本文 §4・表1・図3](https://www.isca-archive.org/interspeech_2026/kishi26_interspeech.pdf)）
  - 何がわかった：JVS日本語100話者・VCTK英語女性52話者の人の声の類似評定と43種の音声モデルの埋め込み距離を照合。人の評定との整合はモデル・層・学習目的によって変動し、ASRに追加学習したHuBERT／wav2vec 2.0では深い層ほど整合が悪化する傾向。話者照合向けWavLMでは層間の変化が小さい。各話者10発話、同一性別内の異なる話者の類似度であり、合成と教師の似方やかわいさを直接評価した研究ではない。
  - ラボで何を一つ試す：声質比較に使うモデル・層・学習目的を明記し、同一音素・同一台詞の響き・時間・韻律の実測差と人の聴感を先に確認する。音声特徴量の単一類似点を発声の良し悪しに置き換えない。

- **[Towards Language-Agnostic Speech Inversion](https://doi.org/10.21437/Interspeech.2026-1633)**（Tabatabaeeら、Maryland・Yale・Cincinnati、Interspeech 2026、[本文 §2–3・表3–4](https://www.isca-archive.org/interspeech_2026/tabatabaee26_interspeech.pdf)）
  - 何がわかった：英語の収録音と舌・唇の計測値から学習したWavLM＋Conformerで、未学習言語の調音状態と音源特徴を推定。9指標の実測との平均相関は英語0.85、仏語0.83（4話者）、露語0.74（3話者）。鼻腔音のエネルギー比も仏語3話者で0.89、露語1話者で0.82。英語例では鼻音前の鼻腔化に語境界による違いが出た。調音推定にニューラルを用いる研究で、波形合成や日本語・カタラーの実証ではなく、同じ音が複数の調音状態から生じ得る。
  - ラボで何を一つ試す：鼻音前の母音の響き・息の規則を語内と語境界で別々に集計し、境界だけで遷移を変化させる。教師音と合成音の時間軌跡を比較してから聴取し、言語共通の発声特徴と言語ごとの規則を分ける。


- **[Language-independent acoustic cloning of HTS voices](https://doi.org/10.1016/j.csl.2018.12.006)**（Magariños・Erro・Banga、2019、Computer Speech & Language 55、168–186、[出版社の要旨・本文抜粋](https://www.sciencedirect.com/science/article/abs/pii/S0885230818301876)）
  - 何がわかった：学習済みの2つのHTS音声モデルの状態を対応づけ、目的言語の構造を残して別話者の音響分布を移植。スペイン語40話者のバスク語・カタラー・英語・ガリシア語への移植を話者識別で評価し、聴取比較も実施した。音響・時間・分散まで移植する拡張版は狭い移植版に対する有意な選好を得なかったが、KLD方式との比較では著者方式が優位。移植時の追加録音は不要でも対象言語の学習済み音声モデルは必要で、Genesisの読める音素間規則とは別方式。全文・カタラー母語話者の人数・言葉の聞き取り精度は未確認。
  - ラボで何を一つ試す：同一つむぎ話者表で、カタラーの発音規則に時間だけを追加する条件と、響き・息まで変更する条件を分け、意味の伝達とつむぎらしさを別々に聞く。既存の多言語統計合成の先行例として比較する。

- **[Non-Native Text-to-Speech Preserving Speaker Individuality Based on Partial Correction of Prosodic and Phonetic Characteristics](https://doi.org/10.1587/transinf.2016EDP7231)**（Oshimaら、2016、IEICE Trans. Inf. & Syst. E99-D、3132–3139、[出版社の要旨](https://www.jstage.jst.go.jp/article/transinf/E99.D/12/E99.D_2016EDP7231/_article/-char/en)、[著者側PDF](https://ahcweb01.naist.jp/papers/journal/2016/201612_IEICETrans_Oshima_1/201612_IEICETrans_Oshima_1.paper.pdf)）
  - 何がわかった：日本語母語話者が実際に英語を読んだ音声を用いるHSMM合成。英語母語話者由来の発話時間・音量の補正で、話者らしさの評定を保ちつつ自然さが改善する結果を報告。母語の異なる英語・日本語各6人の聴取比較も行った。無声子音のスペクトル補正も検討し、聞き取りを別の書き取り試験で確認した。日本語だけから英語を生成する研究ではなく、スペイン語・カタラーへの一般化、全条件の効果量は未確認。
  - ラボで何を一つ試す：同一つむぎ話者表・台詞・音素・F0・波形合成法で対象言語の強勢の時間配分だけ変え、最初に意味を聞き取れるか、その後に話者らしさが残るかを別々に確かめる。


- **[Phonetically Grounded Vowel Space Metrics for Evaluating Synthetic Speech During TTS Model Training](https://doi.org/10.21437/Interspeech.2026-1579)**（Udawattaら、Interspeech 2026、2520–2525、[全文](https://www.isca-archive.org/interspeech_2026/udawatta26_interspeech.pdf)、[著者実装](https://github.com/pasindu-ud/vowel-space-metrics/tree/interspeech-2026) は論文記載・コード未確認）
  - 何がわかった：米国英語Tacotron 2をニュージーランド英語／インド英語に別々に適応し、各8学習時点と各23人の英語聴取者で検証。母音のF1・F2の中央値ではなく時間中央のフレームの平均を用いた3隅の母音多角形について、重なり面積は訛り近さの平均評定と r=0.72／0.79、平行移動・回転・拡大縮小で合わせた形状の残差は r=-0.79／-0.79（いずれも p<0.05）。8時点の集約相関であり、話者横断の妥当性・子音・音素間遷移・聞き取り・かわいさは未検証。ニュージーランド英語では指標上の最良点が3千段階で、その後学習を続けても改善し続けない。
  - ラボで何を一つ試す：同じつむぎの話者規則で、中央カタラーと西部カタラーそれぞれ授業用ネイティブ資料の母音位置に対して、絶対F1/F2差と形状だけの差を分けて描く。三角形の面積だけでは /e/–/ɛ/、/o/–/ɔ/、弱母音の区別は落ち得るため母音ごとの位置も併記し、子音・明瞭性は耳で別に確かめる。

- **[Consonant f0 effects: A case study on Catalan](https://doi.org/10.21437/SpeechProsody.2024-67)**（Pricop・Chodroff、Speech Prosody 2024、329–333、[本文 §3–5・Fig. 1–2](https://www.isca-archive.org/speechprosody_2024/pricop24_speechprosody.pdf)；旧文献の探索で発見）
  - 何がわかった：Common Voice 15の4方言（中央・北西・バレンシア・バレアレス）の破裂音後の /i,u/ を調査。母音10%位置は1,464人・129,344例（中央1,175人）、90%位置は1,087人・86,989例。無声破裂音後は有声後よりF0が集団としてわずかに高く、母音末近くにも差が残る。一方、個人平均では10%位置26.5%、90%位置32.7%が逆方向。方言との交互作用は有意でなかった。観察研究で聞き取りの改善は測っておらず、他母音・他子音への一般化は未確認。
  - ラボで何を一つ試す：同一つむぎの中央カタラーで /p,t,k/ 対 /b,d,g/ 後の /i,u/ の10%・90%位置F0を半音で比較し、既存P規則が表す連結差を見てから、一変数の聴き比べを行う。集団平均を全話者に強制するのではなく、日本語由来の話者特性とカタラー共通の傾向を分ける。ASRの改善を保証しない。

- **[Improving Zero-Shot Phonetic Classification through Language-Agnostic Articulatory Features](https://doi.org/10.21437/Interspeech.2026-2246)**（Magoshi・Lee・Sakai・Kawahara、Interspeech 2026、3388–3393、[本文 Table 3・Fig. 2](https://www.isca-archive.org/interspeech_2026/magoshi26b_interspeech.pdf)）
  - 何がわかった：中国語・日本語を学習データから除いた78言語約3千時間のモデルで、中国語の有気／無気破裂音652発話、日本語の撥音の異音4分類586発話（人手検証済みラベル）を評価。調音特徴24次元を推定するニューラルモデルでは、中国語のピーク1フレーム判定95.4%に対して区間平均50.8%、日本語の鼻音は65.8%から72.6%へ逆に改善（各分類のrecallを等重みで平均）。前者は短い息の立ち上がりが平均化で消え、後者は持続する調音位置の手がかりを生かせたとの解釈。参照音素と強制アラインメントを使う限定分類で、初見の完全な音素列認識やゼロニューラルMIMIで同じ効果が出ることは未証明。
  - ラボで何を一つ試す：MIMIの正解話者・評価音素を固定し、破裂音の短い立ち上がり特徴を区間平均と別に保持する条件、鼻音では区間特徴を保持する条件を個別に比較する。データを単に増量する前に、音素ごとの特徴の時間窓が適切か、保留・誤り・挿入・境界の違いを別集計する。

- **[RAS: a Reliability Oriented Metric for Automatic Speech Recognition](https://doi.org/10.21437/Interspeech.2026-1409)**（Huangら、上海交通大学、Interspeech 2026、958–962、[本文 §2・4、表1](https://www.isca-archive.org/interspeech_2026/huang26h_interspeech.pdf)、[著者のコード](https://github.com/HartmannPsi/Reliability-Aware-Score) は論文記載・未実行）
  - 何がわかった：確定を避ける局所保留記号に対し、誤答より軽いコスト α を付ける編集距離と正答率を併記し、RAS＝正答割合−重み付き誤りコストを定義。医療音声173件・会話191件に対する42人・980有効選好回答で α=0.5064 を推定。Whisper-Tinyの英語LibriSpeechで通常のRAS 0.8603→保留学習＋強化学習0.8811、正答割合0.9362→0.9376。人の単語単位の書き起こし選好に基づく研究で、音素の時刻・MIMIの保留の重みが同じでよいことは未検証。
  - ラボで何を一つ試す：MIMIの既存出力の真の保留・誤り・正答を分け、正答率と保留率に加え、誤答／保留コストを複数設定した評価を可視化する。全構成で正解候補がない111箇所と候補がある106箇所を混同せず、単一のαや保留の多さを目標にせずに、独立した評価話者で選択規則を比較する。

- **[wav2VOT: automatic estimation of voice onset time, closure duration, and burst realisation with wav2vec2](https://doi.org/10.21437/Interspeech.2026-743)**（Tannerら、Interspeech 2026、532–537、[本文 §3.1・Fig. 1–2](https://www.isca-archive.org/interspeech_2026/tanner26_interspeech.pdf)）
  - 何がわかった：日本語話し言葉コーパスCSJ-C（139話者・45時間）の手修正済み破裂音205,034例から、閉鎖区間・破裂の有無・開放から有声開始までの時間を別々に推定するニューラルモデルを学習。無作為に取り分けた約41,000例では有声開始時間の誤差が5ms以内の例が多数、破裂の有無の正解率93.3%（F1=0.96）。閉鎖時間の推定は相対的に難しい。同一コーパス内の評価で話者分離は明記されず、初見音素認識・無音区間と破裂音の識別・MIMIのゼロニューラル性能を証明するものではない。
  - ラボで何を一つ試す：日本語生成教師の予定音素中央を唯一の正解点とせず、閉鎖・開放・有声開始を分けてラベル化した同一PCMで、MIMIの無音ゲートと候補順位を比較する。破裂ピークがない例も除外せずに別分類し、手修正ラベルまたは独立の測定で予定時刻との差を確認する。

- **[Montreal Forced Aligner and the state of speech-to-text alignment in 2026](https://doi.org/10.21437/Interspeech.2026-2734)**（McAuliffeら、Interspeech 2026、[本文 §4–5・表3、6](https://www.isca-archive.org/interspeech_2026/mcauliffe26_interspeech.pdf)、[比較用実装](https://github.com/MontrealCorpusTools/mfa-interspeech2026) は論文記載・未実行）
  - 何がわかった：人手修正済み日本語CSJ（137人・23.81時間・1,264,397音素）で、テキストを与えるHMM-GMM方式の日本語MFA 3.0は平均音素境界誤差10.82ms、25ms以内88.34%、50ms以内98.81%。MAUSは13.46ms、Juliusは19.25ms。境界前後の音素の大分類が異なる箇所は測定対象から外すため、音素認識率そのものではない。音素境界を独立に見つける参照候補だが、転写・辞書が正しいとの前提や誤差は残り、学習コーパス重複にも注意。
  - ラボで何を一つ試す：MIMI開発用の日本語録音で、手修正ラベルの提供条件を確認した独立資料を使い、MFAと別系統の境界参照を照合する。参照間で一致した位置の時間誤差（10/25/50ms以内）を集計し、不一致・未対応音素は別枠へ。生成器の予定時刻と実音の差をMIMIの認識誤りに混ぜない。

- **[Effects of distributional bias in vowels and consonants on the Speech-to-Song Illusion](https://doi.org/10.21437/Interspeech.2026-2956)**（Kagotani・Terasawa・Sadakata、筑波大学・アムステルダム大学、Interspeech 2026、729–733、[本文 §3–4](https://www.isca-archive.org/interspeech_2026/kagotani26_interspeech.pdf)）
  - 何がわかった：日本語母語成人120人に男性アナウンサー訓練経験者の40短句（約9モーラ）を1回と10回反復で聴かせ、7段階で音楽・ラップらしさを評定。評定の変化は母音偏りあり1.00／なし0.80、子音の種類の偏りあり0.97／なし0.82（各p<.001）。ラップとして評価する指示も変化を増やした。自然発話の研究で、音素偏りと韻律・語の意味の独立効果や、合成声の初回聴取は未検証。
  - ラボで何を一つ試す：同じ合成方式・同じ話者・同じ読み上げ速度で、母音や子音が偏る短句と偏りの少ない短句を用意し、初聴の話し声らしさと反復10回後を別々に評価する。繰り返し試聴で歌のように聴こえた場合に即座に発声規則のバグと断定せず、韻律・音素分布・聴き手の注意を切り分ける。

- **[LISE: Listenable Interpretable Speaker Embeddings](https://doi.org/10.21437/Interspeech.2026-537)**（Wu・Gan・Liu・Bell・Williams、Interspeech 2026、[本文 §3–4、表1–2](https://www.isca-archive.org/interspeech_2026/wu26_interspeech.pdf)、[著者の聴取例](https://sites.google.com/view/components-samples/home)、試聴未実施）
  - 何がわかった：ニューラル話者埋め込みを5,994話者から非負の連続重み35成分へ分解し、成分重み上位・下位の声を聴いて基準を学んだ成人25人が別の極端値の声を分類（1人95判断）。正解率83.9%、PCAは59.1%、既存二値法49.0%。低音の響き・話速・若々しさなど聴感の自由記述も得られたが、35成分中3成分は言語差を拾った。極端値の識別課題であり、年齢・性別の事実判定や、成分を変えた合成音の効果、規則表だけからのLLM読解は未検証。
  - ラボで何を一つ試す：Genesisの実際の規則表から音高・響き・息・時間変化を一つずつ候補軸にし、話者名を隠してLLMによる聴感予測と人の上位・下位識別を独立に記録。別文・別言語の組で確認し、聞こえる特徴と話者属性の事実を区別する。音声をニューラルで作る必要はない。

- **[Perception of English /iː/–/ɪ/ by Japanese Listeners under Silent-Centre and Devoiced Vowel Conditions](https://doi.org/10.21437/Interspeech.2026-211)**（徳間、中央大学、Interspeech 2026、[本文 §2–4、図4–7](https://www.isca-archive.org/interspeech_2026/tokuma26_interspeech.pdf)）
  - 何がわかった：日本語母語の英語学習者14人（18–22歳、推定CEFR B1）に米国英語男性1人の4単語を編集した30刺激で二択聴取。母音中央を無音にして両端の遷移を10–40msずつ残す条件では、短くするほど /ɪ/ の判断が増え、気息区間を残すかどうかでも差が出た（ともにp<.001）。母音部を気息由来の非周期成分に置換した条件は無音型と異なる語・子音環境を使うため、両者の差を無声化だけに帰せない。40ms前後の知覚的境は著者の解釈であり普遍的な閾値ではない。
  - ラボで何を一つ試す：英語Genesisの /iː/–/ɪ/ 最小対で全長を固定し、母音中心・両端の響き・気息のうち一つだけを操作する。英語母語耳と日本語母語耳、ASR、MIMIの混同を別々に集計する。日本語由来の聴感と英語話者の音素弁別を同じものとみなさない。

- **[Phrase-final whisper in Spanish broadcast speech](https://doi.org/10.21437/SpeechProsody.2026-14)**（Henriksen・García-Amaya・Byrd・Walling、ミシガン大学、Speech Prosody 2026、[本文 §2–4、表1](https://www.isca-archive.org/speechprosody_2026/henriksen26_speechprosody.pdf)）
  - 何がわかった：スペインのテレビニュース司会者2人・20放送で確認された句末の完全無声化417例のうち、強勢音節の後でささやき開始306例（73.4%）、強勢音節内101例（24.2%）、前10例（2.4%）。単語末に強勢がある場合は39例中38例が強勢内から。F0消失・非周期性などで判定し、判定者間一致94.73%。これはささやきが生じた例の分布であり、全句末で生じる割合ではない。会話・疑問文・カタラーの一般化や声道の機構は未確認。
  - ラボで何を一つ試す：スペイン語Genesisで同一文の平叙文末だけ、最後の強勢音節またはその後の有声源を減らして母音共鳴を持つ無周期息へ切り替えた比較音を用意する。単語・母音の聞き取りと区切り感を別々に測り、単なる末尾無音やピッチ低下と区別。疑問文やカタラーには未検証の規則を移さない。

- **[On the Relationship between Breathing and Prosody in the CAPIL Corpus](https://doi.org/10.21437/SpeechProsody.2026-20)**（Redford・Frerichs・Kyle、オレゴン大学、Speech Prosody 2026、[本文 §2–3](https://www.isca-archive.org/speechprosody_2026/redford26_speechprosody.pdf)）
  - 何がわかった：米国西海岸英語の子供30人（平均5歳9か月）・若年成人30人（平均20歳7か月）、約18時間を音声と胸腹部の呼吸運動を同時計測。9,455呼吸群が除外後の分析対象。語数・話し方等を考慮しても呼吸深さと句分割の関係は有意（成人の関係が強い）、吸気が深いとF0範囲も広い（固定効果の説明分散8.9%、年齢との交互作用は有意でない）。相関研究で因果方向や好ましさ・日本語の息の規則は未確定。
  - ラボで何を一つ試す：Genesisの息を音素ごとの固定割合としてだけでなく呼吸群ごとの状態として記録し、同じ声・文章の長短で、句の区切りと息の残量を変えた試作を比較する。音量、F0範囲、発話時間の効果を個別評価し、息っぽさと実呼吸を混同しない。

- **[Prosodic Markers in Mandarin Stand-Up Comedy: An Acoustic and Perceptual Study of Pauses](https://doi.org/10.21437/SpeechProsody.2026-156)**（Zhong・Wu、北京大学、Speech Prosody 2026、[本文 §2–4、表1](https://www.isca-archive.org/speechprosody_2026/zhong26_speechprosody.pdf)）
  - 何がわかった：普通話のプロの一人漫談8人の64ネタ（素材約80分）で、オチ直前の間は平均634.5ms、同じネタのそれ以外の間は477.9ms（p<.001）。別の20ネタを女性1人が中立的に読んだ音声でオチ直前の無音を200・350・600・1000・1800msに変え、学生50人の未聴ネタ815評定を分析すると面白さに有意差なし（p=.12）。一人漫談・音声のみの評価で、掛け合い・表情・待ち時間による長い中断の影響は測っていない。
  - ラボで何を一つ試す：オフラインの同じ漫才台本・同じ音声でツッコミ直前の短い演出の間だけを変え、面白さ・台詞の理解・テンポの良さを別々に記録する。台詞が準備できずに発生する空白は演出と区別し、本番の待ち時間を研究目的で増やさない。

- **[Evaluating Question Prosody in Text-to-Speech Software](https://doi.org/10.21437/SpeechProsody.2026-26)**（Salem・Levitan、Speech Prosody 2026、[本文 §2–4、表1–3](https://www.isca-archive.org/speechprosody_2026/salem26_speechprosody.pdf)）
  - 何がわかった：米国英語の朗読1作品（31疑問文、Wh型22・Yes/No型9）とKokoro・FastSpeech 2を比較。論文表1の上昇F0分類率はWh型で朗読31.6%、Kokoro61.9%、Yes/No型で77.8%、66.7%。11問を英語母語話者3人が分担評価した自然さは朗読4.227、Kokoro3.546、FastSpeech 2 1.909（5段階）。判定器は人手の一致した16問中13問で一致と報告。ただし方法節に傾きの符号と上昇/下降の記述不整合があり、数値は論文報告値で再現未確認。作品・話者・言語が限られ、全疑問文に語尾上昇を強制する根拠ではない。
  - ラボで何を一つ試す：英語のYes/No・Wh・平叙文を別セットにし、句末の高さと実際に聞こえた質問/断定を記録。カタラーは母語話者の転写を独立に用意し、音素の明瞭性と質問らしさを別々に評価する。

- **[Exploring Active Sampling Strategies for Pairwise Comparisons in Speech Synthesis Evaluation](https://doi.org/10.21437/Interspeech.2026-446)**（Valentini-Botinhao・Aldana Blanco・Wells・Pine・Richmond、Interspeech 2026、[本文 §3–5・図5–6](https://www.isca-archive.org/interspeech_2026/valentinibotinhao26_interspeech.pdf)）
  - 何がわかった：自然声と旧・新TTSの計10方式、90英文、米国英語母語の有効参加者AB54人／BWS57人。既収集の評定を復元抽出して比較方式を評価、4択の最良・最悪（BWS）と次に情報を得やすい組を選ぶASAPが同時間の二択ABより多くの差と高い順位相関を得た。1問平均16.9秒対36.6秒、著者は20分×10人のBWS+ASAPが20分×40人のABに相当と推定。新規のリアルタイム試験ではなく、旧世代を含む特定データの再抽出であるため、微差や1人の好みへの適用は未検証。
  - ラボで何を一つ試す：同じ話者・同じ原文で4種類の規則表/一変数違いの音を匿名で提示し、最も好き・最も好まないを選ぶ（判別不能も記録）。次の比較は未比較または不確かな組に絞り、聴取回数と選択の再現性を測る。自然さ・明瞭さ・kawaiiを別の質問にする。

- **[Two Lessons Learned from the SGILE project: Efficient Building and Evaluation of TTS Voices](https://www.isca-archive.org/interspeech_2026/pine26_interspeech.html)**（Pine・Richmond、Interspeech 2026、[Show & Tell本文](https://www.isca-archive.org/interspeech_2026/pine26_interspeech.pdf)）
  - 何がわかった：先住民言語向けのニューラルEveryVoiceのデモで、4候補のうち最良・最悪を選んで5組の順序関係が得られる方式を公開展示。モデルの学習素材量を伏せ、評価後に聴き手に明かす。実験成績を新規報告した論文ではなく、評価手順の実例。
  - ラボで何を一つ試す：Genesisの初見文デモで、素材量や方式名を聞く前に伏せ、聴き比べ終了後に教師音声の量・言語・読み取り可能な規則を開示する。学習量と音質の関係を説明する際は、前の印象がラベルで変わらないようにする。

- **[Beyond F0: Voice-Quality Bundles as Prominence Cues in German](https://doi.org/10.21437/SpeechProsody.2026-13)**（Ulbrich・Krantz・Repp・Seeliger、ケルン大学、Speech Prosody 2026、[本文 §2–4・表1](https://www.isca-archive.org/speechprosody_2026/ulbrich26_speechprosody.pdf)）
  - 何がわかった：標準ドイツ語49人、疑問文490例（高い核アクセント189／低い301）で、強調位置の高いF0はHNR・H1*–H2*が高く、CPPs・H1*–A3*は低い（有意）、jitter・shimmerは有意差なし。核アクセント後の341例ではHNRのみ有意で、方向も逆だった。同じ「高い音」でも文中の役割によって声質との組み合わせが異なる。発話の観測研究で、聞き手の強調知覚や生理的原因は未検証。
  - ラボで何を一つ試す：同じ話者・同じ音素・同じ音高曲線で、強調箇所の響きまたは息の成分を一つだけ変える。F0が同じでも強調感が変わるか、アクセントのある部分とその後を分けて聴く。ドイツ語の観測をそのまま関西弁・カタラーへ移植しない。

- **[Time–Frequency Weighted Losses for Phoneme Reconstruction in DNN-Based Speech Enhancement](https://doi.org/10.21437/Interspeech.2026-3416)**（Monir・Magron・Serizel、Interspeech 2026、[本文 §3–4・表2・図3](https://www.isca-archive.org/interspeech_2026/monir26_interspeech.pdf)、[実装](https://github.com/Nasseredd/fw-se-loss)）
  - 何がわかった：英語LibriSpeech由来の10話者、白色雑音と発話型雑音（SIR −8〜8 dB）の4マイク音声強調で、音声の存在と雑音競合に加えてスペクトル変化を重視する損失を評価。Wav2Vec2で測った子音正答率は白色雑音34.0→36.1%、発話型雑音43.6→45.5%、白色雑音下の破裂音は0 dB以上で基準より有意に改善。ただし低SIRでは基準が優位な条件があり、発話型雑音でSTOIは0.63→0.61に低下。ニューラル雑音除去の実験で聴取試験ではない。
  - ラボで何を一つ試す：MIMIの既存の帯域別onset fluxで、予定音素中央と実測の急変ピークを区別し、同じ保留破裂音の候補順位を別集計する。雑音除去の学習損失を移植せず、音量・平均誤差・発話正答率を一つの指標にしない。

- **[Deep learning-based predictions of perceived listening effort and intelligibility across enhanced, synthetic, natural, and binaural speech](https://doi.org/10.21437/Interspeech.2026-1891)**（Hoffner・Schoon・Huber・Rennies・Meyer、Interspeech 2026、[本文 §2.3.3・3.3・図2](https://www.isca-archive.org/interspeech_2026/hoffner26_interspeech.pdf)）
  - 何がわかった：既存の合成音声聴取データはGoogle TTSの男女各4発話、ドイツ語、5雑音×6空間配置の240刺激を正常聴力23人が評定。ニューラル音素事後分布ベースPHOBIとHASA-Net+による聴取努力予測は全条件の相関が0.96と0.94だが、雑音を固定すると各0.62–0.91、0.43–0.75に下がる。全条件での高い相関だけでは微差の評価能力は保証されず、静かな環境での声質・kawaiiやGenesisは未検証。
  - ラボで何を一つ試す：同じ声・同じ原文・同じ雑音条件で、人の「聞くのに力が要るか」と書き取り正答を別々に計測し、全条件を混ぜた相関と同条件内の順位を区別する。ASRの点や音素確信度を人の好みの代替にしない。

- **[Iterate to Differentiate: Enhancing Discriminability and Reliability in Zero-Shot TTS Evaluation](https://doi.org/10.21437/Interspeech.2026-2414)**（Shenら、南京大学・Xiaomi、Interspeech 2026、[本文 §3・§5.2・図4・表4](https://www.isca-archive.org/interspeech_2026/shen26d_interspeech.pdf)、[著者デモ](https://ssf-1103.github.io/I2D-Bench/)）
  - 何がわかった：11種のニューラルTTSで、生成音声を次の参照音声へ入れ替えながら同一目標文を10回合成。中国語2020発話、英語2915発話、感情300発話、人手評定は中国語100話者各1例で各音5–6人。初回の人の自然さ順位とUTMOSv2のモデル順位相関は初回0.1182、10回平均0.4636、約5回でも同程度。文と音声の不整合も増幅される耐久試験で、初回の音質を直接保証せず、非ニューラルの検証ではない。
  - ラボで何を一つ試す：同じ発話セット・同じ抽出器で、Genesis生成音声を次世代の教師にして規則表を再抽出し、初代から5代までの規則差・音素／声色の変化を記録。無変換の固定規則表を対照に置き、初代の聴感と世代間劣化を別評価する。繰り返しが安定するだけで声が良いとは判定しない。

- **[The False Resonance: A Critical Examination of Emotion Embedding Similarity for Speech Generation Evaluation](https://doi.org/10.21437/Interspeech.2026-39)**（Tsaiら、Interspeech 2026、[本文 §3–4・表1・図1](https://www.isca-archive.org/interspeech_2026/tsai26_interspeech.pdf)）
  - 何がわかった：英・中・露の6音声コーパスで感情の類似度指標emotion2vec等を検査。同じ文章を別感情で発話した音が紛れ込む条件で、元のemotion2vecはCREMA-Dの感情選択正答率3.38%。研究者5人のうち4人以上一致した合成音の400組ではemotion2vec+各版の人間一致率52.25–65.00%。感情分類精度と感情の類似性評価は別物。kawaiiに対しては未測定。
  - ラボで何を一つ試す：原文と話者を同じにした音質違い、および原文だけ違う同じ声質の組を分けて、声らしさ／感情／kawaiiの混同を調べる。単一の埋め込み類似度で好みを決めず、人の選好と照合する。

- **[Effects of F0-based Prosodic Prominence on the Perception of the English Tense-Lax Vowel Contrast](https://doi.org/10.21437/SpeechProsody.2026-90)**（Cho・Kang・Schertz、トロント大学、Speech Prosody 2026、[本文 §2–4・表1・図3](https://www.isca-archive.org/speechprosody_2026/cho26_speechprosody.pdf)）
  - 何がわかった：北米英語のheed/hidをF1/F2 7段階×長さ7段階×F0曲線2種類の98条件で再合成。募集60人のうちスペクトル差への感度を示した30人を分析。上昇下降曲線では単純下降より母音のスペクトル差への依存が弱まり、長さとF0曲線の二要因交互作用は有意でない。長い音ほどスペクトル効果が弱まる傾向（長さ上位でp=.005）。他言語・話者・自然な文全般への一般化は未確認。
  - ラボで何を一つ試す：同じ音素の響きと長さを固定したままF0曲線だけ2種類にして、母音の聞こえが変わるか母語話者で調べる。発声表の分離可能性を評価し、フォルマントを差別化すれば常に明瞭化するとは仮定しない。

- **[Building Tailored Speech Recognizers for Japanese Speaking Assessment](https://doi.org/10.21437/Interspeech.2026-1672)**（Kubo・Sproat・Taguchi・Jones、Sakana AI、Interspeech 2026、[本文 §2–5・表1–3](https://www.isca-archive.org/interspeech_2026/kubo26_interspeech.pdf)）
  - 何がわかった：日本語自発話CSJの発音・アクセント注釈付き約45時間、学習23683文を核に、文字・F0クラス・音素のニューラル認識と辞書の候補列融合を組み合わせる。アクセント誤り込みモーラ誤り率のCSJ 3評価セット平均12.3→7.1%。通常のWhisperは正解に最も近い辞書候補を選ぶ有利な比較でも24.3/19.7/16.5%。一方、単一話者朗読JSUTではWhisper 6.8%、提案の文字認識単独モデルとの融合8.6%、Whisper文字候補との融合6.4%。普通のASRは言い誤りを正規化しやすい。ニューラル認識研究でMIMI実装の性能は未検証。
  - ラボで何を一つ試す：音素の実測候補と原文・辞書の期待候補を別々に保存し、融合の前後で誤読検出率を確認。音の誤りを文字推定で隠さないよう、MIMIの既存の保留・候補一覧も維持する。F0だけで言葉の認識を決めない。

- **[Speech rate and syllable structure effects on the perception of Mandarin medial /j/ by native and Japanese listeners](https://doi.org/10.21437/SpeechProsody.2026-157)**（Niu・Lee、香港教育大学、Speech Prosody 2026、[本文 §2–3・図2–4](https://www.isca-archive.org/speechprosody_2026/niu26_speechprosody.pdf)）
  - 何がわかった：中国語母語・日本語母語の中級／初級各10人、北京語女性1話者のmiao/mian/mia/yao各3話速×10区間切り出し。計10800評定で聞ける区間を長くするほど/i/らしさ評定が増え、遅い方は速い方より平均0.42点高い（5段階）。中国語母語＞中級＞初級、miaoがyaoより高い。各条件1録音の切り出しで、音素正答率やカタラーの/w/の持続時間は直接測っていない。
  - ラボで何を一つ試す：半母音への移行部分を短い区間から順に広げ、どの時点で聞こえるかを記録。音素の長さとは別に、周囲との響きの移行を確認する。カタラーは対象方言の母語話者・独立資料を用い、中国語の結果をそのまま移さない。

- **[Speaking rate normalization across different talkers in the perception of Japanese stop and vowel length contrasts](https://doi.org/10.21437/SpeechProsody.2020-13)**（Kato・Kawahara・Idemaru、Speech Prosody 2020、[本文 §1–3・図1–2](https://www.isca-archive.org/speechprosody_2020/kato20_speechprosody.pdf)、旧研究）
  - 何がわかった：日本語母語15人、標準語2話者、前置句を0.625・1・1.6倍長、無意味語の/k–kk/と/e–ee/を60–140msの5段階で操作し、120刺激を聴取。前置句が速いと同じ目標音を促音・長母音と答える率が高く、前置句と目標の話者が違っても速い対遅い差は残った。連続する会話の実測ではなく、英語圏在住の若い参加者・接合刺激に限定。
  - ラボで何を一つ試す：漫才の同一発話の直前に、相方の速い台詞／遅い台詞を置いた聴き比べを隔離環境で作る。目標のWAVを同一に保ち、促音・長音の聞き違いだけ比較する。話者の合成速度や本番の間を勝手に変えない。

- **[カタロニア語における日本語からの借用語の発音に関する予備調査](https://doi.org/10.18910/98047)**（長谷川信弥、Estudios Hispánicos 44、2020、[本文 §4–5](https://ir.library.osaka-u.ac.jp/repo/ouka/all/98047/estuhispa_044_001.pdf#page=7)、旧研究）
  - 何がわかった：バルセロナ中心の発音を含む2種の発音辞典で、日本語由来語の無強勢母音を比較。judo の語末は一方で [u]、他方で [o]。quimono は [u]、sake は [e] を示す。借用語の定着と母音弱化の関係を示唆する小規模な辞書調査で、現代話者の実録音や発音頻度は測っていない。
  - ラボで何を一つ試す：中央カタラーの同一話者表・同一文で、借用語の母音弱化の適用と例外だけを変えた読みを比較する。実装の全域で例外を強制せず、発音辞書の揺れを候補として記録し、母語話者の聴取とASRを分けて評価する。

- **[オック語アラン方言（アラン語）の記述に関する問題点の考察(1)](https://doi.org/10.18910/97988)**（長谷川信弥、Estudios Hispánicos 33、2009、[本文 §1.1–1.2](https://ir.library.osaka-u.ac.jp/repo/ouka/all/97988/estuhispa_033_005.pdf#page=3)、旧研究）
  - 何がわかった：歴史資料・正書法の比較。不定詞の語末 -r が弱形代名詞の後接時も無音のため、旧方式では書かず Normes では書く。ラテン語 F- 由来の h は最北部 Bausen・Canejan で実音を持つ例が記述される。音声コーパスの測定や現代話者の頻度調査ではない。
  - ラボで何を一つ試す：将来アラン語を扱う場合は parlar と parlar-la の -r を無音にする規則、および地域別 h の例外を独立の G2P テストとして検証する。カタラーの既存規則をそのまま移さず、現在の地域別資料と照合する。

- **[The interaction between vowel quality and voice quality in English](https://doi.org/10.21437/SpeechProsody.2026-89)**（Dong、Speech Prosody 2026、[本文 §2–4・表2–3](https://www.isca-archive.org/speechprosody_2026/dong26_speechprosody.pdf)）
  - 何がわかった：米英語母語20人の朗読1,140母音を音響分析・電気声門図で比較。声帯接触率CQをF1・F2から推定できず（p=.51/.67）、/ɑ/ は /æ/ よりCQが0.009高いだけ。舌の後退が必ず強い声門狭窄につながるという予測は支持されなかった。句中境界のきしみが未統制で、他言語・聴覚上のブザー音への一般化は不可。
  - ラボで何を一つ試す：同一母音・同じ音素間の条件で、響き側の目標だけを動かしたときに声源側の接触率相当の設定を不必要に連動させていないか確認。実測の声源相関がある場合は保持し、声源と響きの分離が耳の改善になるとは先に決めない。

- **[A Corpus-Based Study of Creaky Voice Production in English and Mandarin](https://doi.org/10.21437/Interspeech.2026-3235)**（Li・Yao・Chang、Interspeech 2026、[本文 §2–4・図1–4](https://www.isca-archive.org/interspeech_2026/li26ja_interspeech.pdf)）
  - 何がわかった：中国大陸の普通話66人・米英語61人の朗読5,874母音、中央70%を測定。両言語で男性群のH1–H2c・HNR35が低く、HNR35男女差は普通話7.26 dB・英語3.61 dB。CPPの性別差は有意でない。録音条件が言語群間で異なり、聴取実験でも個人の属性を判定する研究でもない。
  - ラボで何を一つ試す：規則表から声を説明するLLMに低F0・HNR・スペクトル傾斜・CPPを別々の特徴として記述させ、同じ声のきしみ量だけを変えた既知条件との対応を盲検で比較。声質の説明と性別・年齢の推定を混ぜない。

- **[Pitch accent or edge tone? Acoustic cue weighting for perception of Low tonal targets in American English](https://doi.org/10.21437/SpeechProsody.2026-3)**（Brugos・Barnes・Lee・Shattuck-Hufnagel・Veilleux、Speech Prosody 2026、[本文 §2–4・図5–7](https://www.isca-archive.org/speechprosody_2026/brugos26_speechprosody.pdf)）
  - 何がわかった：米英語の一文を再合成、局所持続時間5段階・先行下降F0の5段階・2種類の音質基礎を操作。分析は本文記載32人5,172回答（募集48人・除外18人という別記とは不整合）。低いアクセントの判定に時間の効果が最大、音質等・先行F0も有効で、先行F0だけを頼る聴者もいた。英語一文の課題であり、関西弁のアクセントや話者全般への移植根拠ではない。
  - ラボで何を一つ試す：同じ低いF0のツッコミ箇所を保ったまま、その前の句のF0下降だけを変える聴き比べ。対象音を固定し、強調の感じ方の変化を調べる。ASR一致率を強調の正しさに置き換えない。

- **[Uncovering the Impact of G2P Precision on Korean TTS: A Large-Scale Statistical Validation via a Novel Morphological Engine](https://doi.org/10.21437/Interspeech.2026-887)**（You・Moon、Interspeech 2026、[本文 §3–5・図2–5](https://www.isca-archive.org/interspeech_2026/you26_interspeech.pdf)）
  - 何がわかった：韓国語の形態素情報（Kiwi）と優先順位付き再評価ルールで、1変更後に再走査し連鎖的な音変化を扱う。KSS 3,000文の速度14.98→3.14ms（数値比4.77倍、本文の8倍表現とは不一致）、専門家3名検証925文の完全一致27.2→85.7%。ニューラルVITS 96モデルではASR CER約4.8→4.2%、PESQ/WV-MOS有意差なし。外れ値除外あり、直接の聴取試験・ゼロニューラル合成ではない。
  - ラボで何を一つ試す：連続する読み変換（語境界の同化など）の適用順序で結果が変わる短い例を固定し、各規則の発火・再適用・停止を記録する。既存の発声表や本番の音を変更せず、G2Pの完全一致率と処理時間を別々に確認する。

- **[SALT: Selective Allophone-Level Tokenization for Korean Text-to-Speech Synthesis](https://doi.org/10.21437/Interspeech.2026-2055)**（Kim・Adams・Jo、Interspeech 2026、[本文 §3–4・表4–6](https://www.isca-archive.org/interspeech_2026/kim26p_interspeech.pdf)）
  - 何がわかった：単一話者KSS、50テスト文、F5-TTS微調整。12.75hで文字入力CER 4.74%、音素3.74%、全異音タグ6.03%、鼻音の音節末だけ区別するSALT-N 3.30%。1hでもSALT-N 8.19%、全タグ12.21%。韓国語母語27人の自然さ平均は文字2.62、全タグ3.01、N 3.10/5（全タグとの差p=.0523）。学習依存の結果であり、Genesisの直接的な品質証明ではない。
  - ラボで何を一つ試す：限られた発声表から異音条件を追加する際、全条件分割と対象の音素だけの分割で各条件の観測数・未観測率を比較する。声の規則表を充分細かくしつつ疎になる条件を別途推定し、合成と聴取はその後の独立評価にする。

- **[Scaling Human and G2P Supervision for Robust Phonetic Transcription](https://doi.org/10.21437/Interspeech.2026-3271)**（Metzger・Srivastava・Mukhamedvaleev、Interspeech 2026、[本文 §2–3・図2](https://www.isca-archive.org/interspeech_2026/metzger26_interspeech.pdf)、[著者コード](https://github.com/KoelLabs/ML)）
  - 何がわかった：英語8コーパス80.06hから処理後55h（学習41h・試験14h）、17方言/アクセント等・1,171話者。ニューラル音素転写で機械G2P 5,300hの事前学習が有用なのは専門家ラベル20–30h未満の条件。全人手ラベルと全G2Pラベルで音素特徴重み付き誤り率3.4%対5.5%。量的境界はこのニューラル英語実験に限られ、MIMIの必要データ量ではない。
  - ラボで何を一つ試す：MIMIの教師予定音素・実際の音素区間を別ラベルとして保存し、予定ラベルがずれた少数の独立検証例で判定を確かめる。数を増やしたことと実音の正解率向上を分け、保留・誤認もそのまま集計する。

- **[Accent-Emotion Entanglement in LM-Based Text-to-Speech Systems](https://doi.org/10.21437/Interspeech.2026-2749)**（Hayden・Zhong・Richmond、Interspeech 2026、[本文 §3–5・表2–3](https://www.isca-archive.org/interspeech_2026/hayden26_interspeech.pdf)、[著者デモ](https://accemoentangle.github.io/) は論文記載、今回アクセス未確認）
  - 何がわかった：英語のCosyVoice 2とMaskGCTを3感情・5文で比較。英語母語30人の聴取調査（1話者・30条件、アクセント埋め込み低類似のサンプルを選択）でCosyVoice 2は方言類似1.17–4.13/5、MaskGCTは3.33–4.33/5。4話者の埋め込み分析でも前者のばらつきが大きい。指示した感情と別方言が混ざる場合があるが、全出力の頻度・原因・人間の感情表現一般は確定していない。
  - ラボで何を一つ試す：同一の方言G2P・話者規則・台詞を固定し、喜怒の読み方だけを変え、方言の特徴音が変わらないか独立に判定する。声の似方と方言の似方の別軸を維持する。

- **[CodecMOS-Accent: A MOS Benchmark of Resynthesized and TTS Speech from Neural Codecs Across English Accents](https://doi.org/10.21437/Interspeech.2026-1273)**（Huang・Sanders・Cooper、Interspeech 2026、[本文 §2–3・表2–4](https://www.isca-archive.org/interspeech_2026/huang26f_interspeech.pdf)）
  - 何がわかった：英語10アクセント32話者、24ニューラル方式4,000サンプル、25聴者19,600評価。話者・方言の主観類似度の相関は発話単位0.75/システム平均0.97、客観話者埋め込みと主観話者類似は0.39/0.86。聴者が同系アクセントのとき全体の方言類似平均4.236対3.955/5。システム平均と個別発話の予測力は違う。英語・特定聴者群の結果であり、ラボの可読規則による声の証明ではない。
  - ラボで何を一つ試す：Genesis同一条件の新規文ごとに話者らしさと方言らしさを別採点し、平均値に隠れた発話を残す。対象言語の聴者の判断とそれ以外の聴者、ASRの結果を分けて見る。

- **[Rise or fall-rise? On the perception of English intonation by French listeners](https://doi.org/10.21437/SpeechProsody.2026-169)**（Régis・Dufour・Herment・Michelas、Speech Prosody 2026、[本文 §2–4・図2](https://www.isca-archive.org/speechprosody_2026/regis26_speechprosody.pdf)）
  - 何がわかった：仏語母語20人・米英語母語18人、米英語3話者の無意味語を用いたABX。単純な上昇と下降後の上昇を区別する課題で米英語群の正答79%、仏語群は有意に低い（p<.05）。音素だけでなく母語に少ない抑揚の聞き分けも難しくなる例。カタラーの疑問文や日本語話者の能力の数値ではない。
  - ラボで何を一つ試す：疑問・断言を含むカタラーの同じ音素列で、末尾の抑揚だけを変えたABXを母語話者に試してもらう場合の対照にする。日本語話者の耳やASRが同じと判定しても、差がない証拠にはしない。

- **[Minimum Token Thresholds and Stabilisation for Reliable Automatic Vowel Alignment: Empirical Study on TIMIT Vowels and MFA](https://doi.org/10.21437/Interspeech.2026-934)**（Gonzalezら、Interspeech 2026、[本文 §3–5・表1](https://www.isca-archive.org/interspeech_2026/gonzalez26d_interspeech.pdf)）
  - 何がわかった：米英語TIMITの母音55,000超、MFA 3.0.5の自動境界と人手境界から測った持続時間・F1・F2の分布を比較。39組の母音×特徴中33組でデータ増加に伴う有意改善。安定化は平均で時間約730トークン、F1約1,088、F2約2,335。母音・計測量ごとにばらつき、手動境界との個別一致や日本語MIMIの必要量ではない。
  - ラボで何を一つ試す：既存教師音声を増分サブセットに分け、同じ音素ペアに対する時間・響きの推定が安定するか別々の曲線で記録する。予定境界と独立確認境界を混同せず、単一の件数目標を全特徴に強制しない。

- **[Duration-Aware Soft Targets for Text-Independent Supervised Phone Segmentation](https://doi.org/10.21437/Interspeech.2026-2568)**（Ramesh・Nani・Kodukula、Interspeech 2026、[本文 §3–4・表1–4](https://www.isca-archive.org/interspeech_2026/ramesh26_interspeech.pdf)）
  - 何がわかった：BiGRU音素境界検出で教師の一点境界の左右を隣接音素長に応じた幅でなだらかな教師値に変更。TIMIT 5シード平均・20ms許容のR-value 89.50→91.53%、F1 87.72→90.15%、余分なピーク数40%減。Teluguはprecision改善でもR-value低下。特定の平滑化形状が最良とは言えず、音素名の正解率やゼロニューラル実装でもない。
  - ラボで何を一つ試す：MIMIの一点境界評価とは別に、前後の音の長さを考慮した探索窓を使い、境界近傍の音響ピークの位置を記録する。二つの真境界に同じ予測を重複カウントせず、境界の保留とラベルの誤認を区別する。評価基準は変更前後で固定。

- **[High-Precision Prosodic Boundary Anchors from Acoustic Cues under Weak Supervision](https://doi.org/10.21437/Interspeech.2026-209)**（Liao・Liu、Interspeech 2026、[本文 §2–4・表1–4](https://www.isca-archive.org/interspeech_2026/liao26b_interspeech.pdf)）
  - 何がわかった：JVS日本語100話者、語間候補164,323から長い休止200ms以上13,814、F0変化で1,161、音量条件も加え250の強い候補。PU学習の順位はクラス事前率変更でもρ=.89–.97だが、聴覚監査3人・高低各60箇所では区切り認定46.7%対3.3%（保留を非区切り扱い）。句読点一致率は聴覚正解率ではなく、厳格な機械条件でも高候補の過半数が区切りと認定されなかった。
  - ラボで何を一つ試す：同じ司会音声の間を、休止・F0変化・音量変化で独立に記録し、強い候補の中の反例を残す。語境界の知覚と送出システム上の待ち時間は別問題。本番の間を自動変更する根拠にしない。

- **[Perceptual Trade-offs Across Segmental and Suprasegmental Levels: Comparing Ganong Patterns in Mandarin Consonants and Lexical Tones](https://doi.org/10.21437/Interspeech.2026-576)**（Liら、Interspeech 2026、[本文 §2–3](https://www.isca-archive.org/interspeech_2026/li26f_interspeech.pdf)）
  - 何がわかった：普通話母語57人、女性話者の録音から声調・有気/無気子音の16段階刺激を作成。音響の区別が明瞭な聴者ほど実在語への偏りが小さい（声調ρ=−.537、子音ρ=−.466、各p<.001）。個人内の声調と子音の敏感さ・語彙偏り同士は有意相関なし。人間の結果であってASRの因果検証ではない。
  - ラボで何を一つ試す：MIMIや聴取試験で、同じ音響パラメータ系列を実在語になる環境と無意味語になる環境で比較する。音響による識別と語彙補完を別の得点にし、語彙で正しく補えたことを音素の明瞭化と誤認しない。

- **[L2 Speakers Accommodate Differently to AI and Human Voices Across Phonetic Features](https://doi.org/10.21437/Interspeech.2026-2605)**（Gan・Pellegrino、Interspeech 2026、[本文 §2–4・表2](https://www.isca-archive.org/interspeech_2026/gan26_interspeech.pdf)）
  - 何がわかった：普通話母語の英語学習者女性28人、女性の人声1種とAzure TTS 1種で50文の復唱（分析3,945クリップ）。有声開始時間VOTは人声への接近が強い（p=.008）が、/i/–/ɪ/の長さ比と強度リズムは合成声への接近が強い（各p<.001）。母音F1/F2距離と時間リズムは差が有意でない。話者数・言語・モデルが限定され、学習成果や声の好みではない。
  - ラボで何を一つ試す：Genesisの教師と生成音で同文比較する際、子音VOT、母音長の相対比、強度リズムを別々に測る。教師が合成音声だから全特徴が悪い／良いとは結論しない。復唱実験の結果をそのまま蒸留の性能に転用しない。

- **[Readability Does Not Predict Speech Recognition Errors: Contrasting Human and Machine Perception](https://doi.org/10.21437/Interspeech.2026-2439)**（Ramondaら、Interspeech 2026、[本文 §2–3](https://www.isca-archive.org/interspeech_2026/ramonda26_interspeech.pdf)）
  - 何がわかった：英語CLEAR 4,718テキストをTTSで統制し、自然音声LibriSpeech 6,983ファイルも検証。文章の難易度指標とWERの相関はWhisper Tiny/Mediumでr≤.03、Tinyの0dB雑音でも.06、自然音声で−.02。一方、読者による文章の易しさ評定とは負の相関が残る（r=−.35〜−.19）。新規の人間聴取試験ではなく、文章理解・音素識別が等しいことも示さない。
  - ラボで何を一つ試す：同じ声・読みの条件で易しい文と複雑な文のASR成績を別に測り、人間には転記だけでなく意味理解も尋ねる。WERを意味伝達・明瞭度・かわいさの代用にしない。

- **[Are loan sequences different from foreign sequences? A perception study with Japanese listeners on coronal obstruent – high front vowel sequences](https://doi.org/10.21437/Interspeech.2025-502)**（Hamann・Alićehajić、Interspeech 2025、[本文 §2–4](https://www.isca-archive.org/interspeech_2025/hamann25_interspeech.pdf)）
  - 何がわかった：日本語母語39人（21–63歳）、無意味語を二つ聞いて同異判断するオンラインAX。異なる刺激で外来語定着済み [ti]–[tɕi] は平均98%、未定着の [zi]–[(d)ʑi] も平均90%（40–100%）だが有意差あり（p<.001）。自己申告の英語接触との関連は有意でない。知覚は発音産出や実語の通用度とは別。
  - ラボで何を一つ試す：外来音のかな表現に頼って一律に日本語音へ置換する前に、同音量・同拍の [ti]/[tɕi]、[zi]/[ʑi] を生成して無意味語AXを比べる。音素順の一致と知覚上の区別を独立に記録する。

- **[The Perception of Korean Stop Coda Consonants by Mandarin Speakers in Taiwan: A Comparative Study of Proficiency Levels](https://doi.org/10.21437/Interspeech.2026-3292)**（Yang・Tu、Interspeech 2026、[本文 §2–4](https://www.isca-archive.org/interspeech_2026/yang26q_interspeech.pdf)）
  - 何がわかった：台湾普通話母語の韓国語学習者30人（初級17、中級13）、ソウル韓国語2話者の24単音節を4択で判断。開放破裂音を伴わない末尾子音の正解率は /p/>/t/>/k/（各対有意）、/t/ は前の /a,u/ で /k/ との混同が多く、/k/ は /i/ の後で /t/ との混同が多い。前母音により誤りの向きが変化。習熟度の群差は有意でない。
  - ラボで何を一つ試す：非破裂の語末子音を扱う際、子音だけの破裂ピーク探しではなく先行母音末尾の響きの遷移も検査する。前母音×子音ごとの混同行列を残し、日本語/t/やカタラーの語末へ知覚順位を直接外挿しない。

- **[Pretrained self-supervised speech models can recognize unseen consonants](https://doi.org/10.21437/Interspeech.2026-2848)**（Taguchiら、Interspeech 2026、[本文 §3–5](https://www.isca-archive.org/interspeech_2026/taguchi26_interspeech.pdf)）
  - 何がわかった：南部アフリカの2言語 G|ui・West !Xoon のクリック子音で7種類のWav2Vec2/HuBERT系を教師付き微調整。言語モデル無しgreedyでクリックの誤認率は非クリック音より有意に低い（p=.016）。英語事前学習HuBERTが最良、大型・多言語化は必ずしも勝たない。全パラメータ微調整を伴い、ゼロショットや発声能力ではない。
  - ラボで何を一つ試す：MIMIの誤りを音素・調音種ごとに分け、教師事例の少なさと音響手掛かりの明瞭さを区別する。多言語の珍しい音について未知だから誤認すると決めつけず、保留率と新規例での誤認を測る。

- **[Programmable Speech Synthesis without Computers](https://www.isca-archive.org/interspeech_2026/arai26b_interspeech.pdf)**（荒井隆行、上智大学、Interspeech 2026、872–873、本文 §2–4・図1–3、[12月7日米国音響学会の著者解説と動画](https://acoustics.org/speech-in-motion-two-ways-to-recreate-i-love-you/)）
  - 何がわかった：声道の6個の可動片を板の形に従って動かす、交換可能な機械式カム。直線型と回転型で同じ短句を生成すると、共振峰の軌跡は概ね似た。発話ごとの形状設計が必要で、任意テキストを自動変換するTTSや聴取者による評価は未実証。12月の解説では別方式として録音のスペクトログラムを可編集な音へ戻すDPPも実演。
  - ラボで何を一つ試す：一つのGenesisの音素間遷移を、時間軸の可変な軌跡として可視化し、同じ軌跡を異なるレンダラで鳴らす。規則の読めることと、レンダラの差による音質・聞き取りを分けて比較する。

- **[Can Hands Articulate? Kinematic, Acoustic, and Perceptual Analyses of Vowel Production via External Resonators in Kaxi](https://doi.org/10.21437/Interspeech.2026-1807)**（Ren・Zhao・Kong・Wu、北京大学、Interspeech 2026、[本文 §2–3・図4–6](https://www.isca-archive.org/interspeech_2026/ren26f_interspeech.pdf)）
  - 何がわかった：中国北部の口技Kaxiの演者1人がリード音源と手の外部共鳴で普通話の母音を作る。F0約300–700 Hz、母音の共振峰に段階的な倍音への接近が観察された。普通話母語24人、5単母音を500 msに伸ばした同定実験でKaxi全体83.7%、a 99.6%、o 68.3%。別の共振峰分類器ではi 99.6%だが人の同定では78.8%。1演者の母音試験で、連続発話や日本語の自然さ・かわいさは未検証。
  - ラボで何を一つ試す：高音の合成母音でF0を固定し、響きの位置を倍音に寄せる／寄せないの一変数比較を行う。機械の分類成績と人の母音同定・声の好みを分け、「倍音に沿う」ことを自動的な改善と見なさない。

- **[Morphoacoustic Modeling of a Dynamic 3D Vocal Tract Using MRI-Constrained Deformations and FEM Acoustics](https://doi.org/10.21437/Interspeech.2026-1890)**（Piyadasaら、Interspeech 2026、[公開要旨のみ](https://www.isca-archive.org/interspeech_2026/piyadasa26_interspeech.html)、本文未確認）
  - 何がわかった：静止した声道の3D MRIと連続発声中の正中MRIを組み合わせ、変形する声道の有限要素音響計算を行う。オーストラリア英語1話者・短い1発話で、推定共振峰は録音より高めだが時間変化を追った。要旨ではノイズ環境での過剰調音との整合を指摘するが、因果を確定していない。
  - ラボで何を一つ試す：母音中心の響きの絶対誤差とは別に、音素間で共振峰が上がる／下がる軌跡を同じ長さの窓で比較する。MRIに基づく声道推定をGenesisの波形からの逆推定と同一視しない。

- **[A barrier or a booster? Familiarity effects on Mandarin emotion prosody recognition using AI-powered voice cloning](https://doi.org/10.21437/Interspeech.2026-1038)**（Xuら、中国科学院・Macquarie大、Interspeech 2026、[本文 §2–4](https://www.isca-archive.org/interspeech_2026/xu26i_interspeech.pdf)）
  - 何がわかった：普通話成人17人、感情4種・中立的な14文。Seed-VCによる声変換と自然声の比較では喜・悲・怒で自然声の正答率・反応速度が上回り、恐怖は有意差なし。合成声内では知人の喜びの正答が高く、恐怖の反応は遅い。心拍変動は各比較で有意差なし。知人の自然な感情声は対照に含まれず、特定モデル・小標本の結果。
  - ラボで何を一つ試す：慣れたキャラクター声と初見の声について、同じ台詞の喜怒などを聴いて感情選択・反応時間・声らしさを分ける。知っている声なら何でも感情を認識しやすいとは言わない。

- **[Intonation Perception in Real and Synthetic Speech across Varying Familiarity Levels: A Pilot Study of Equivalence Assessment](https://doi.org/10.21437/Interspeech.2026-996)**（Zhouら、中国科学院・首都師範大、Interspeech 2026、[本文 §2–3](https://www.isca-archive.org/interspeech_2026/zhou26b_interspeech.pdf)）
  - 何がわかった：普通話母語17人の話者同異判断。自然声同士91.7%、自然声と声変換音85.1%。自然声では疑問文94.6%・平叙文87.5%（p=.046）だが、声変換を含む対では有意差なし。別の11人による疑問／平叙の認識は平均95%超で天井効果。小規模なニューラルSVCの比較で、イントネーションの普遍的効果ではない。
  - ラボで何を一つ試す：同じ規則表の平叙・疑問で語末の音程軌跡だけ交換し、疑問文と聞き取れるか／教師声に似ているかを別の質問にする。声らしさを平叙文だけで判定しない。

- **[LibriTTS-VI: A Public Corpus and Novel Methods for Efficient Voice Impression Control](https://doi.org/10.21437/Interspeech.2026-2231)**（Ohmuraら、Sony、Interspeech 2026、[本文 §2–5・表1/2/4/5](https://www.isca-archive.org/interspeech_2026/ohmura26_interspeech.pdf)、[資料・試聴](https://github.com/sony/LibriTTS-VI)）
  - 何がわかった：英語130話者各1文に4人が10印象を7段階評定（速さはASR由来で別）。評価者間一致Krippendorff αは高低.729、男性女性的印象.888、明暗.433、暖冷.197、平均.470。残りは推定ラベル。ニューラルVITSの話者/印象参照を分ける方法と参照なし方式で、多印象の人評定MSE1.15→1.04→.92（代表1話者）、音質MOSは条件ごとに上下。印象の性別・年齢は実際の属性ではなく、かわいさも独立の尺度にはない。
  - ラボで何を一つ試す：Genesisの規則表を読むLLMに教師・キャラ名を伏せ、高低・明暗・暖冷の予測と根拠を各々書かせ、同じ音声を人が独立評価する。一致しにくい印象に単一の正解を置かず、教師音の特徴と文章の意味を切り分ける。

- **[PhonemeCVAE: Contrastive Latent Clustering with Class-Conditioned Priors for Controllable Phoneme Interpolation](https://doi.org/10.21437/Interspeech.2026-2277)**（Goesら、Interspeech 2026、[本文 §2–4・図3](https://www.isca-archive.org/interspeech_2026/goes26_interspeech.pdf)、[コード・試聴](https://github.com/ankilab/PhonemeCVAE)）
  - 何がわかった：英語LibriSpeech 100時間で音素71クラスの連続潜在表現を学習し、最小対の音素を7段階で置換。18人がLJSpeechの10最小対を判断し、補間係数は音素同定に有意に影響（p<.001）。編集音の自然さ3.14・音質3.22/5、原音3.45・3.55で原音が有意に上。VAEとHiFi-GANを使うためゼロニューラルではなく、強制アラインメントの境界誤差も残る。
  - ラボで何を一つ試す：同じ母音に接続する二つの子音の規則間を7段階で連続的に補間し、どの点で聞き取りが変わるか、自然さが落ちるかを独立に測る。潜在座標の代わりにどの発声規則が変わったかも記録する。

- **[All That Glitters Is Not Audio: Rethinking Text Priors and Audio Reliance in Audio-Language Evaluation](https://doi.org/10.21437/Interspeech.2026-913)**（Fooら、台湾大学、Interspeech 2026、[本文 §2・4、表3–5](https://www.isca-archive.org/interspeech_2026/foo26_interspeech.pdf)）
  - 何がわかった：音声対応LLM 8モデル、3ベンチマークで入力音を完全に外してもフル音声時の正答率の60.5–72.1%を維持。音が必要と操作的に判定された問題は22.2–30.4%、そのうち分割音のどれでも解けず全体が必要だった割合は3.0–4.2%。音声カテゴリでは音なしとの差が24.7–27.7ポイント。選択肢付き音理解課題の結果でASRや人間の聴覚能力を直接測ったものではない。
  - ラボで何を一つ試す：LLMの規則表読解・音声判定を、音なし、正しい音、別の音に入れ替えた条件で評価する。話者名や正解文は伏せ、音素間の判定が期待文・キャラクターの先入観だけで当たる場合を分離する。

- **[What Makes Us Hate Our Own Voice? Large-scale experiments on Playback–Imagery Gaps and Individual–Speech Feature Effects](https://doi.org/10.21437/Interspeech.2026-973)**（Fukuda・Takamichi、Interspeech 2026、[本文 §2–3](https://www.isca-archive.org/interspeech_2026/fukuda26_interspeech.pdf)、[実験資料](https://github.com/takamichi-lab/selfvoice-playback-imagery-gap)）
  - 何がわかった：日本語459人、自声録音の再生と自声を想像したときの7段階印象を比較。再生では不快感+0.490、望ましさ−0.518、不気味さ+0.506だが、自分らしさに有意差なし。音響特徴の探索検証で単独の効果は11,977件中2件、特性との交互作用は59,885件中12件が再現。録音した自声の実験で、合成声やかわいさの普遍的判定ではない。
  - ラボで何を一つ試す：教師声とGenesisをありそうな声の期待や既知のキャラ名を伏せて聴かせ、声らしさと好感を別々に採る。サンプル順を交替し、個人の好みと単一の音響量を同一視しない。

- **[Auditory Contrast Network for Text-Free Prominence Detection](https://doi.org/10.21437/Interspeech.2026-250)**（Shimizu・Zempo、筑波大学、Interspeech 2026、[本文 §3–6・表1–2](https://www.isca-archive.org/interspeech_2026/shimizu26b_interspeech.pdf)）
  - 何がわかった：英語50話者36,802語で学習し、別の17話者69,714語の人評定で語の目立ち具合を予測。尺・音量相当のMFCC0・MFCC2の変動だけを比較する202パラメータの小型MLP（3モデル平均）はr=.412、wav2vec2（94.6M）r=.409、隣接比較なしr=.371。文脈を前後1語→3語に広げても変わらず、粗いF0特徴追加は+0.001。外部の強制アラインメントによる単語境界・話者別正規化が前提で、音声のみから境界を求める方法ではない。日本語アクセントや人の因果的聴取機構を検証した結果でもない。
  - ラボで何を一つ試す：既知のGenesis境界を使い、対象語の尺・強さ・響きを前後語との差として記録し、単語単独の特徴からの目立ちやすさ予測と比較する。語の強調を機械的にF0増加だけで決めない。

- **[Exploring the Effect of the Visual Channel in Vocal Expression of Affect in an Irish (Gaelic) Synthetic Voice](https://doi.org/10.21437/Interspeech.2026-1363)**（Giovannini・Wang・Ní Chasaide・Gobl、Interspeech 2026、[公開要旨のみ](https://www.isca-archive.org/interspeech_2026/giovannini26_interspeech.html)、本文未確認）
  - 何がわかった：アイルランド語合成発話の音源を変えて5種の感情を作り、顔なし・音声と顔が一致・不一致で比較。顔が一致すれば目的感情が強く伝わるという仮説は支持が弱く、不一致時の視覚の影響、高い／低い覚醒度内の感情の区別への視覚の寄与が報告された。標本数や数値、かわいさ・合成方式の詳細は要旨からは確定できない。
  - ラボで何を一つ試す：同じGenesis音声のまま、司会の表情を中立／感情一致／不一致にした動画と音声のみを聴き比べる。画面による好感と声そのものの感情表現を別々に採る。

- **[ARTI-6: Towards Six-dimensional Articulatory Speech Encoding](https://doi.org/10.1109/ICASSP55912.2026.11461617)**（Leeら、USC、ICASSP 2026、[公開プレプリント本文 §2–4](https://arxiv.org/html/2509.21447v1)、[コード・試聴](https://github.com/lee-jhwn/arti-6)）
  - 何がわかった：唇・舌先・舌体・軟口蓋・舌根・喉頭の6領域をMRI画素強度で表す。英語1話者54分684発話の逆推定ではWavLM/HuBERTで相関.872、唇・舌に対し軟口蓋・喉頭が難しい。LibriTTS-Rで学習したニューラル波形生成（話者埋め込みも入力）で6次元表現のWER12.5%、CER7.4%、人の自然さMOS3.947/5（17回答、40発話）、80次元メルはWER3.8%、MOS4.447。6数値だけで音を一意に復元する証明ではなく、ゼロニューラルでもない。
  - ラボで何を一つ試す：Genesis規則表を単純化した際に、唇・舌・鼻・喉頭に対応する情報をどの順で削ると音素誤りや声らしさが変わるか、一要素ずつ確認する。低次元の読みやすさと合成品質の両方を追う。

- **[ECAPA-TDNN-based Speaker Embedding Framework for Voice Mimicry Assessment](https://doi.org/10.21437/Interspeech.2026-1535)**（Bhasi K.C.・Rajan、インド、Interspeech 2026、[本文 §3–4・表1](https://www.isca-archive.org/interspeech_2026/kc26_interspeech.pdf)）
  - 何がわかった：マラヤーラム語の俳優20人を5人の物真似芸人が模倣、母語話者15人が似ている度合いを採点。ニューラル識別器が人間評価の1位を当てた割合は、韻律特徴のみ55%、スペクトル特徴のみ50%、両方75%（15/20）。重み探索も同じ小規模データ上であり、別の話者・合成音声への一般化は未確認。
  - ラボで試す：先生とGenesisの声を、響きだけ更新したもの／抑揚だけ更新したもの／両方で比較し、人間の選んだ順を別々の指標と照合する。ニューラル識別器を合格判定にする根拠ではない。

- **[VOSSA: Voiceprint Optimization for Streaming Speech Architectures](https://doi.org/10.21437/Interspeech.2026-2763)**（Tseng・Quamer・Nasrallah・Gutierrez-Osuna、Interspeech 2026、[本文 §3.2–3.4・表1–2](https://www.isca-archive.org/interspeech_2026/tseng26c_interspeech.pdf)、[著者試聴](https://morris88826.github.io/VOSSA/)）
  - 何がわかった：ニューラル音声変換で話者識別用の固定特徴を生成向けの内部特徴に置き換えると、同じ話者内の母音中央の第一共鳴分布が原音に近づいた（F1分布距離、高母音29.2→24.6、中32.9→29.7、低36.6→31.0）。WERは両方式17%、20人による品質評定は3.65→3.79、別の選択試験で話者類似54対46%。優位の大きさや有意性は個別に評価すべきで、ゼロニューラルTTSの結果ではない。耳では未確認。
  - ラボで試す：先生の同一母音の中央だけを集計し、話者ごとにF1分布を比較する。平均誤差の改善が母音間の違いを潰していないかを確認。境界の音は別に扱う。

### 2026-12-26 夜：抑揚の山と長さを分けて観察する

- **[L1 Swedish transfer of stress and F0 peak alignment in L2 Japanese prosody](https://doi.org/10.21437/SpeechProsody.2026-59)**（Goto・Ota・Ishihara、Speech Prosody 2026、[本文 §2–4・図3・表5](https://www.isca-archive.org/speechprosody_2026/goto26_speechprosody.pdf)）
  - 何がわかった：スウェーデン語母語の日本語学習者27人と東京方言母語話者14人の二音節語産出を比較。学習者では無アクセント・後ろの音節にアクセントがある語のF0ピークが母語話者より早く（各p<.0001）、最初の音節にアクセントがある語ではピーク位置に有意差なし。最初にアクセントがある語だけで相対的な長さにも母語の影響が出た。人の第二言語産出で、TTSや関西方言の結果ではない。
  - ラボで試す：同じ高さの幅でも山の時刻が違うと先生らしさが変わるか、アクセント型ごとにピーク位置だけを動かして比較する。音素の長さは固定。

- **[Unified Prosody Restoration Using Diffusion Models for Controllable Text-to-Speech Synthesis](https://doi.org/10.21437/Interspeech.2026-2942)**（Ito・Ohmura・Futami・Sekiya・Kumakura、Interspeech 2026、[本文 §4・表1](https://www.isca-archive.org/interspeech_2026/ito26_interspeech.pdf)）
  - 何がわかった：日本語感情音声2コーパスで、平均化・平滑化・欠損した抑揚をフレーム単位に戻すニューラル手法を評価。社内4話者31時間の評価で区間平均から復元する条件のF0誤差は決定論Transformer107.2セント→教師あり拡散65.3セント、アクセント記号エラー5.83→4.23%。音素継続長とアクセント記号を与えた測定で、Genesisのような非ニューラル未知文合成の性能を示さない。
  - ラボで試す：先生のフレーム観測→平均曲線→モーラ別残差の三段階を比較し、平均化で消える山と谷を分離する。学習から独立した文の抑揚を聴き、先生の当該文のF0を直接渡す対照とは分ける。

- **[Intonational cues to prosodic boundary influence perception of contrastive vowel length in Tokyo Japanese](https://doi.org/10.21437/SpeechProsody.2020-12)**（Katsuda・Steffman、Speech Prosody 2020、[本文 §2・図2](https://www.isca-archive.org/speechprosody_2020/katsuda20_speechprosody.pdf)）
  - 何がわかった：東京方言母語話者を各26人、計52人に分け、短長母音の識別実験を行った。周辺のピッチによって句末と判断させると、同じ母音長でも長音と答える割合が低下（2実験ともp<.01）。音声の時間だけを見ても長短の知覚は決まらない。
  - ラボで試す：同一のモーラ長の先生・弟子で、語尾のF0だけを変えて長音の聴き分けがどう変わるかを確認。長音誤認を継続長だけで直そうとしない。

### 2026-12-26 夜：英語の声の親しみ・強調・聞き取り

- **[Is there an uncanny valley for speech? Investigating listeners’ evaluations of realistic TTS voices](https://doi.org/10.21437/SpeechProsody.2024-225)**（Rossら、Speech Prosody 2024、[本文 §3–5](https://www.isca-archive.org/speechprosody_2024/ross24_speechprosody.pdf)）
  - 何がわかった：英語1女性話者のFastPitchと原音を使い、205人が音高変動幅25・50・75・100・200%の声等を評価。100%と200%の心地よさ平均は69.3対69.9/100でほぼ同じ。平坦な声でも好感・親しみの評価は人間らしさの2倍以上。合成条件はすべて人間らしさ平均50未満で、不気味の谷の有無は未判定。かわいさを直接測った研究でもない。
  - ラボで試す：英語Genesisの同一声で抑揚幅だけを数段階変更し、親しみやかわいさと自然さを別々に採点する。高さを大きく振れば好感が増すと仮定しない。

- **[Would a *human* sound like that?: Acoustic correlates of focus in human and synthetic speech](https://doi.org/10.21437/SpeechProsody.2026-28)**（Sheppard、Speech Prosody 2026、[本文 §2–5](https://www.isca-archive.org/speechprosody_2026/sheppard26_speechprosody.pdf)）
  - 何がわかった：北米英語話者10人、18文・平叙とYes/No疑問各540録音とParler-TTSの音響比較。人では平叙と疑問の強調語のF0曲線に平均・傾き・曲率の差があり、合成ではこの差を再現できず、文型間で95%の確率で差があった指標は速度のみ。人の産出とニューラル音声の比較であり、聞き取りや好感の評価ではない。
  - ラボで試す：同じ英文の強調語と文末の規則を平叙／Yes-No疑問で分け、語彙も音素表も同じまま、山・谷の位置が意図を伝えるか聴き比べる。

- **[Optimal Linguistic Complexity for Dialogue System Speech in Noise: Convergent Evidence from Automatic and Human Transcription](https://doi.org/10.21437/Interspeech.2026-2799)**（Marcinek・Beskow・Gustafson、Interspeech 2026、[公開要旨](https://www.isca-archive.org/interspeech_2026/marcinek26b_interspeech.html)、本文未確認）
  - 何がわかった：要旨によると2種類のTTS、騒音12種、7段階SNRでASR16.8万発話、人15人の試験では、短く切り詰めた表現より9〜16語の文法的な文の誤認が少なく、ASR WER43%減・人の誤り45%減。騒音下の特定条件であり、英語Genesisの最適文長やASR単独の妥当性を示す数値ではない。
  - ラボで試す：短い語句／自然な一文の両方で同じ最小音素対を発音させ、認識器の文脈補完で誤音が隠れるかを区別する。

### 2026-12-26 夜：英語の強勢位置を、文字の正答とは別に確かめる

- **[Knowing What to Stress: A Discourse-Conditioned Text-to-Speech Benchmark](https://doi.org/10.21437/Interspeech.2026-2743)**（Turetzky・Dekel・Aronowitz・Hoory・Adi、Interspeech 2026、[本文 §3–5・表3](https://www.isca-archive.org/interspeech_2026/turetzky26_interspeech.pdf)）
  - 何がわかった：英語同一文に異なる文脈を与える113組（226例）の生成・検証済み文面で、文脈に沿って二つの強勢候補を使い分ける能力を測定。6種のTTSは両文脈で正答する割合が通常の文脈条件で0–3.5%、明示強勢を渡しても最良11.5%。Whisper系強勢識別器の判定であり、50合成文の人3人との一致もF1=0.48（κ=0.32）に留まる。人の意味理解や音声品質そのものとは区別。
  - ラボで試す：同じ英語文の別の語だけを強調する二つの発声計画を用意し、語強勢位置を聴き分けられるか確認。文面のASR一致とは別に、強調語のF0・長さ・強さを測り、まず一変数ずつ比較する。

- **[A Novel Sentence Stress Detection Framework Leveraging Auxiliary Word-Stress Modeling and Loss Optimization](https://doi.org/10.21437/Interspeech.2026-1494)**（Lo・Tsai・Hung・Hsieh・Sung・Chen、Interspeech 2026、[本文 §2–5・表2–3](https://www.isca-archive.org/interspeech_2026/lo26_interspeech.pdf)）
  - 何がわかった：英語の合成音声ベンチマークTinyStress-15Kで、Whisper-smallを凍結し文中の強調語と語内強勢の二つの判定ヘッドを学習した。文中の強調語のF1は0.909→0.934、語内強勢は0.920。語内強勢は一次強勢に限定され、人の自然音声では評価されていない。ニューラル識別器の成績であり、発声規則そのものではない。
  - ラボで試す：Genesisの英語規則表で辞書由来の語内強勢と、その文で強調する語の指示を別々に記録し、同一単語を違う文中で発声して強勢の区別が保たれるか確認する。

### 2026-12-27 未明：母語と聴き手の違いを分ける

- **[Étude acoustique du contraste /i:/-/ɪ/ chez 400 apprenants francophones de l’anglais](https://www.isca-archive.org/jep_2026/moreau26_jep.html)**（Moreau・Ferragne、JEP 2026、[本文 §2–4・表2–4](https://www.isca-archive.org/jep_2026/moreau26_jep.pdf)）
  - 何がわかった：フランス語母語の英語学習者400人の発音で、seat/sit の母音平均は151/107 ms。全語の混合モデルでも持続長差40 ms（p<.0001）だが、F1/F2の分離度Pillai平均0.57（0.001–0.99）と個人差が大きい。同条件の英語母語話者は未測定。長さの差が出ても母音の響きの区別が十分とは限らず、過剰な分離も自然さを保証しない。
  - ラボで試す：/iː/–/ɪ/について同じ子音の最小対で長さとF1/F2を独立に動かし、認識と聴感を別に記録する。持続長を伸ばすだけでよしとしない。

- **[Human Vocal Attractiveness in British English as Perceived by Chinese University Students](https://doi.org/10.21437/SpeechProsody.2024-192)**（Yang・Xu、Speech Prosody 2024、[本文 §2.1–2.6・表1](https://www.isca-archive.org/speechprosody_2024/yang24b_speechprosody.pdf)）
  - 何がわかった：VocalTractLab＋Praatで一つの文を162条件に加工し、英国英語母語話者40人と中国語母語の大学生40人が魅力度を評価。両群で息の多い声への好みが見られた一方、平均点や評価者の性別による差もあり、英国群ではF0の高さ・振れ幅の主効果は有意でなかった。恋愛・魅力度の課題で、キャラクターのkawaiiを直接測っておらず、女性声は変換音の品質に制約があった。
  - ラボで試す：母語・聴取者群ごとに、同じ英語のキャラクター声をブラインドで「また聴きたい」「親しみやすい」など別々に問う。声質、理解度、F0の変更を混ぜない。魅力度の結果をkawaiiの処方箋にしない。

- **[Prosodic features of awe: What makes the voice sound in awe?](https://doi.org/10.21437/SpeechProsody.2026-126)**（Coulombe・Martel-Sauvageau・Monetta・Montembeault、Speech Prosody 2026、[本文 §2–3・図1–2](https://www.isca-archive.org/speechprosody_2026/coulombe26_speechprosody.pdf)）
  - 何がわかった：ケベック仏語の非俳優31人が同じ一語で6感情を演じた372録音を、専門聴取者5人が評価。畏敬の判別には長さが最も強く関係（β=0.76）、F0変動は正（β=0.13）、F1変動は負（β=-0.14）。音の高さだけでなく、響きの安定性や時刻が感情の印象に関与する相関の結果で、kawaiiやTTSの因果実験ではない。
  - ラボで試す：同じ短い感嘆詞の長さ、音程のゆれ、母音の響きのゆれを一つずつ変え、表情がどう変わるか聴く。高く広げるだけの抑揚操作と区別する。

- **[Application context in speech synthesis evaluation: A problem and a solution](https://doi.org/10.21437/Interspeech.2026-747)**（Seebauer・Rothgänger・Wachsmuth・Wagner、Interspeech 2026、[本文 §3–5・表1](https://www.isca-archive.org/interspeech_2026/seebauer26_interspeech.pdf)）
  - 何がわかった：独語母語話者80人（実空間40、VR40）が4種のニューラルTTSを学習・物探し案内・自由会話・朗読の4用途で評価。100点尺度で用途によって抑揚・音質・快さの方式間差が変わった。例えば自由会話と学習の快さの方式間差の95%信用区間は11.75〜38.38点。全員同じタスク順、独語・ニューラル音声の実験で、ゲーム声やkawaiiそのものを測ってはいない。
  - ラボで試す：同じレトロkawaii候補を、音声単体とゲーム内の台詞として聞かせ、好みと聞き取りを分けて評価する。用途を記録し、単体試聴の順位だけでゲーム適性を決めない。

- **[English Vowel Perceptual Training under Multitalker Babble: A Comparison of Humans and Large Language Models](https://doi.org/10.21437/Interspeech.2026-966)**（Dong・Silpachai・Cucchiarini・Strik、Interspeech 2026、[本文 §2–3・表2](https://www.isca-archive.org/interspeech_2026/dong26b_interspeech.pdf)）
  - 何がわかった：オランダ語母語の英語学習者70人（各35人）とWhisper large-v3・Wav2Vec2.0・Qwen2.5-Omni-7Bで米語母音2対を二択判別。静かな条件の /ɛ/–/æ/ は未訓練Whisper 93.75%、人83.30%だが、発話スペクトル型雑音条件ではWhisper事後訓練後も最大平均40.62%、6人雑踏で訓練した人80.89%。モデル毎の回答方式・事前事後の集計条件も異なり、英語母語話者や自由書き起こしの比較ではない。
  - ラボで試す：英語版のbed/badなどの最小対を、静音と一定量の発話スペクトル型雑音でそれぞれ試す。ASRと人の差が逆転しうるため認識結果だけで明瞭さを断定しない。

- **[The Influence of Synthetic Voice on the Evaluation of a Virtual Character](https://doi.org/10.21437/Interspeech.2017-325)**（Cabral・Cowan・Zibrek・McDonnell、Interspeech 2017、[本文 §2–6・図2](https://www.isca-archive.org/interspeech_2017/cabral17_interspeech.pdf)：ゲーム声への応用に関連する先行例）
  - 何がわかった：大学の学生・職員31人が同一の男性3Dキャラの約10秒の映像8種を評価。人声よりコピー合成音は声の好み（p<.001）、表情（p=.002）、理解しやすさ（p<.001）が低かったが、キャラ自体の魅力・信頼性・人間らしさ・外観との適合には有意差なし。この一方式・短時間での結果であり、差がないことの証明ではない。コピー合成は原音の短い残差信号を使うため、未見文を規則だけで鳴らすGenesisと異なる。
  - ラボで試す：オリジナルの同一キャラに通常声とレトロkawaii声をつけ、声単体の聞き取り・好みとキャラの魅力を別々に採点。声の自然さだけでキャラクターへの適性を代用しない。

- **[Étude acoustique comparative du VOT et de la CF0 en mandarin et fuxinois](https://www.isca-archive.org/jep_2026/huo26_jep.html)**（Huo・Vallée・Chen、JEP 2026、[本文 §4–6](https://www.isca-archive.org/jep_2026/huo26_jep.pdf)）
  - 何がわかった：北京普通話と阜新方言の成人男性各3人のパイロット。冠音の破裂から声帯振動開始までの時間（VOT）は平均、有気／無気で普通話99.51／23.45 ms、阜新86.3／14.5 ms。普通話では4声すべてで差が有意だが、母音開始付近の基本周波数（CF0）の有気／無気差は第4声のみ（0.77半音、p=.03）。他の破裂音の分析は未完、聴取実験はしていない少人数の自然発話研究であり、値は普遍的な規則ではない。
  - ラボで試す：普通話の同一声調・同一母音で /t/ と /tʰ/ のVOTだけを変えて区別を確認する。単に送気の音量を上げる操作と分離し、声調や方言を一律の補正値にしない。

- **[Mandarin vowels: Intrinsic properties and interaction with tone](https://doi.org/10.21437/SpeechProsody.2026-68)**（McGregor-Smith・Yanushevskaya、Speech Prosody 2026、[本文 §2–4・図2–3](https://www.isca-archive.org/speechprosody_2026/mcgregorsmith26_speechprosody.pdf)）
  - 何がわかった：普通話母語12人の6母音×4声の1,728録音（定量分析は女性10人）。第1声の平均F0は/a/253 Hz、/u/280 Hz、HNRは/a/19.4 dB、/y/27.2 dB。第3声では/a/より/i/・/u/のHNR低下が小さく、母音と声調の影響は単純加算でなかった。少人数の自然発話の相関であり、合成や母語話者の了解度・好みの因果効果は未検証。
  - ラボで試す：普通話で声調のF0目標・母音の共鳴を同じに保ったまま、第3声の音源の周期性だけを母音ごとに調整して試聴する。平均HNRを一律に上げるのでなく、母音×声調の条件と話者の違いを規則表に残す。

- **[Towards an acoustic-phonetic classification of modern standard Arabic vowels](https://doi.org/10.21437/Eurospeech.1993-119)**（Znagui・Boudelaa、Eurospeech 1993、[本文 p.425–427・図1–2](https://www.isca-archive.org/eurospeech_1993/znagui93_eurospeech.pdf)：現代標準アラビア語への先行例）
  - 何がわかった：アルジェリア・モロッコ・チュニジア出身の母語話者3人の標準アラビア語の短長6母音を多様な前接子音と組み合わせた自然発話。咽頭化・口蓋垂・咽頭音などの後では前方の子音の後に比べ、母音のF1が高くF2が低い傾向（F1差p<.001、F2差p<.05）。3人の産出実験で、全方言・話者への一般化や知覚上の有効性は不明。
  - ラボで試す：子音自体の音響を固定し、後続母音のF1/F2だけで通常・咽頭化の最小対を作る。母音ごとに共鳴の偏移を記録し、合成時の規則表に理由を残す。

- **[The role of coarticulation in the perception of vowel quality in modern standard Arabic](https://doi.org/10.21437/ICSLP.1996-412)**（Znagui・Yeou、ICSLP 1996、[本文 p.1605–1608・図1–2](https://www.isca-archive.org/icslp_1996/znagui96_icslp.pdf)）
  - 何がわかった：アラビア語母語10人と仏語母語10人に、モロッコ話者1人の /aː iː uː/ の定常母音を切り出し周期を複製した300 ms刺激をペア提示。母語話者は通常歯茎音と咽頭化歯茎音の後の母音を区別できたが、通常歯茎音と口蓋垂・咽頭音の比較では明瞭な弁別が見られなかった（図1）。全語の理解を測ったものではなく、音の生成時の差がすべて知覚の手掛かりになるとは限らない。
  - ラボで試す：強調子音や口蓋垂音の隣接母音に同じ後方化補正を一律に加えず、子音を取り除いた母音のブラインド弁別と単語の聞き取りを別々に行う。

- **[Phonetic realization of the Emphasis contrast in voiceless stops by speakers of four Arabic varieties](https://doi.org/10.1075/arli.00001.kul)**（Kulikov・Hazi、Arabic Linguistics 2025、[出版社の要旨](https://www.benjamins.com/catalog/arli.00001.kul)、本文未確認）
  - 何がわかった：レバノン・シリアの通常／強調対ではF2平均1808／1097 Hz、カタール・サウジでは1230／1108 Hzと差が小さく、代わりに /t/ と /tˤ/ のVOTが72／17 msと大きく違った。地域変種の産出研究で、標準語の最適値・聞き取りを直接示さない。要旨のみで参加者数・分散は未確認。
  - ラボで試す：方言差を話者の声色の違いに混ぜず、同じ母音・話者でF2後方化とVOTを別軸で比較する。方言切替の根拠として扱い、単一の固定規則を全アラビア語へ展開しない。

- **[Emphasis spread in Arabic: evidence from Urban Jordanian Arabic](https://doi.org/10.3389/fcomm.2026.1776373)**（Algazo・Alsharif・Abu-Elrob・Alghazo、Frontiers in Communication 2026、[本文 Methodology・Discussion](https://www.frontiersin.org/journals/communication/articles/10.3389/fcomm.2026.1776373/full)）
  - 何がわかった：アンマンの母語話者15人（男性9・女性6）の語リスト録音で、母音中点のF2は通常／強調環境で /a/ 約1600／1200 Hz、/i/ 1900／1400 Hz、/u/ 1340／930 Hz。語内部の双方向、語境界での選択的な広がりを音韻制約モデルで説明した。都市ヨルダン方言の研究で、標準語に同じ影響範囲があることや聞き取り改善を直接検証したわけではない。
  - ラボで試す：強調音の影響範囲を前後1音素、音節・語全体の別条件にし、同じF1/F2偏移を使ったA/Bで違いを聴く。規則表には影響の向きと遮断条件を分けて残す。

## ヒンディー語・ベンガル語の有気音と耳 / Indo-Aryan aspiration and diagnostic listening

- **[The Four-Way Classification of Stops with Voicing and Aspiration for Non-Native Speech Evaluation](https://doi.org/10.21437/Interspeech.2021-635)**（Chakraborty・Patil・Rao、Interspeech 2021、[本文](https://www.isca-archive.org/interspeech_2021/chakraborty21_interspeech.pdf)）
  - 何がわかった：ヒンディー語母語話者20人・4800語トークンによる話者別交差検証で、有声／無声×有気／無気の4分類は80.2%、有声有気だけ67.1%。破裂後の時間に加えて母音冒頭の息漏れを特徴化した分類器は、ベンガル語母語話者10人・284語トークンで86.6%。後者は単独語・長母音条件であり難度が異なる。聞き取り全般や合成の自然さの成績ではない。
  - ラボで試す：有声有気音について、破裂から母音開始までの長さを固定し、母音の最初だけ息漏れの強さを変える。対照として無声有気音を並べ、4分類と母語話者の聞き分けを別々に記録する。

- **[Layer-wise Probing of Whisper's Encoder Representations for Bengali Phone-like Units](https://doi.org/10.21437/Interspeech.2026-2199)**（Thahmid・Sharmin、Interspeech 2026、[本文](https://www.isca-archive.org/interspeech_2026/thahmid26_interspeech.pdf)）
  - 何がわかった：ベンガル語2000発話、493話者・7669区間、30種類のローマ字由来ラベルを話者分離で分類。Whisper small/medium/large-v3 の最大macro-F1は0.837/0.858/0.860。有気対無気・反り舌対非反り舌の識別を別集計したが、音素境界はMMSによる推定で、ラベルも正規の音素体系ではない。語のASR結果や人間の耳の点数と同じではない。
  - ラボで試す：ベンガル語の有気・無気、反り舌・非反り舌を音素対別に診断し、MIMIの発声区間特徴と独立に比べる。ASR語誤り率が改善しても音素対の混同が残る場合を報告し、人間の評価も別枠にする。

## ポルトガル語の鼻母音、インドネシア語の母音 / Portuguese nasal vowels and Indonesian vowels

- **[Perception and acoustics of vowel nasality in Brazilian Portuguese](https://doi.org/10.21437/Interspeech.2017-570)**（Marques・Scarborough、Interspeech 2017、[本文](https://www.isca-archive.org/interspeech_2017/marques17_interspeech.pdf)）
  - 何がわかった：サンパウロの43人に2名が発した30語の第1音節（母音末まで）を聞かせた3択で、口母音語80%、鼻母音語43%、後続鼻子音による鼻音化母音語43%が正答。鼻音化度に加え母音の共鳴の差が混同と関係した。音節切り出しの識別であり、文も合成音も評価していない。
  - ラボで試す：鼻音化の強さとF1/F2を独立に変更し、低母音と中・高母音ごとに聞き分ける。単に鼻の響きを足すだけで十分かを確認する。

- **[On the role of oral configurations in European Portuguese nasal vowels](https://doi.org/10.21437/Interspeech.2019-2232)**（Cunhaほか、Interspeech 2019、[本文](https://www.isca-archive.org/interspeech_2019/cunha19_interspeech.pdf)）
  - 何がわかった：ポルトガル中部の男性母語話者2人（31・50歳）を50 fpsのリアルタイムMRIで調べ、鼻母音と口母音の対で軟口蓋だけでなく舌背などの形状も変わる例を観測。/ɐ̃/ は /ɐ/ と /a/ のいずれとも異なる舌背の狭め方を示した。欧州方言、少数の産出研究であり、ブラジル方言への転用や知覚効果は未検証。
  - ラボで試す：地域別の鼻母音規則を口側・鼻側の結合に分け、同じ声で口側の共鳴変更をオン／オフし比較する。

- **[Acoustic measurements of the Indonesian oral monophthongs produced by Acehnese speakers](https://doi.org/10.18413/2313-8912-2024-10-2-0-1)**（Yusufほか、Research Result. Theoretical and Applied Linguistics 2024、[本文](https://rrlinguistics.ru/en/journal/article/3496/)）
  - 何がわかった：バンダ・アチェのインドネシア語L1の20–22歳20人（男女各10）が8母音を5回ずつ発音。/e/ と /ə/ の中点F1/F2は男性466/2173対482/1591 Hz、女性513/2636対605/1936 Hz。この地域の8母音産出の記述で、全国の発音基準や聴取閾値ではない。本文中には母音記号・数値の不整合もあるため、上記は該当する /e/・/ə/ の記載に限定。
  - ラボで試す：インドネシア語の e の読み分け（/e/・/ə/）を語彙計画と音響の両軸で検査する。同一話者内の相対的なF2差を候補にして、未提示の語の聞き取りで確認する。

## 破裂音の境界が原音に近いことと聞き取り / Stop transitions and intelligibility

- **[Articulatory Synthesis and Perception of Plosive-Vowel Syllables with Virtual Consonant Targets](https://doi.org/10.21437/Interspeech.2010-336)**（Birkholz・Kröger・Neuschaefer-Rube、Interspeech 2010、[本文 §2–4](https://www.isca-archive.org/interspeech_2010/birkholz10_interspeech.pdf)）
  - 何がわかった：物理的声道モデルで6破裂音×3母音を2条件（仮想調音目標1/10 mm）で合成、13人に36刺激をランダム提示した。遠い目標の方が多くのスペクトログラムで原音に近かったが、子音誤りは25.2→25.6%（有意差なし）。/p/ は56.4→41.0%、/k/ は48.7→59.0%と逆方向。日本語やGenesisでの改善を証明しない。
  - ラボで試す：平均的な境界誤差を減らすだけでなく、悪化した音素間と対照を分けて聞く。音素時刻・母音・話者を固定して共鳴の移行形状だけを変え、次に破裂後の息・摩擦・有声開始を独立に試す。子音の聞き分け、耳障り、教師との一致は別の評価軸とする。

## ロシア語とドイツ語の母音長・弱化 / Russian reduction and German vowel quantity

- **[Prosodic Factors Influencing Vowel Reduction in Russian](https://doi.org/10.21437/Interspeech.2019-2918)**（Kocharov・Kachkovskaia・Skrelin、Interspeech 2019、[本文](https://www.isca-archive.org/interspeech_2019/kocharov19_interspeech.pdf)）
  - 何がわかった：朗読専門話者8人、30時間超のCORPRESを分析。文で強調される語では強勢前母音が強勢後より延び、専門家の転写と規則転写の不一致も強勢前で減った。一方、句末の長音化は特に強勢後で起こるが転写不一致の減少は伴わなかった。母音の質の代理指標であり、フォルマント距離や聴取試験を直接測ったわけではない。
  - ラボで試す：ロシア語の強勢と無強勢位置を読み規則に持たせ、話速と句末の長さだけを変えても無強勢母音の共鳴目標を自動で戻さない。強調の効果とは分離して聴く。

- **[German and Hungarian long and short vowels in fast speech](https://doi.org/10.21437/ISAPh.2024-2)**（Demeほか、ISAPh 2024、[本文](https://www.isca-archive.org/isaph_2024/deme24_isaph.pdf)）
  - 何がわかった：ドイツ語14人・ハンガリー語15人の女性話者が通常／最速で文中の対象語を発音。ドイツ語の長短比は平均1.58→1.20、ハンガリー語1.80→1.40。ドイツ語の /ʊ/–/uː/ では時間差が縮小したが、両言語で音響的な質の対立も概ね維持された。産出研究で、知覚の必要条件を直接検証していない。
  - ラボで試す：ドイツ語長短母音の長さだけを変えた対とF1/F2の質も変えた対を、通常・早口で別々に試聴。長さ一軸で区別できると仮定しない。

## ハノイ・ベトナム語の声調は音高だけではない / Hanoi Vietnamese tone and phonation

- **[Vietnamese Tones Generation Using F0 and Power Patterns](https://doi.org/10.21437/SpeechProsody.2004-108)**（Do・Takara、Speech Prosody 2004、[本文 §3–4](https://www.isca-archive.org/speechprosody_2004/do04_speechprosody.pdf)）
  - 何がわかった：北部出身の20代5人が60音節×6条件を聴き、最高・最低成績者を外した3人で集計。録音した平声の半音節由来のケプストラムを固定し、同じ平均F0曲線に音量変化を加えると声調正答は約74→95%。ngã を sắc と聞き違える割合37→0%、nặng を huyền と聞き違える割合63→0%。小標本の選択式音節試験であり、録音ゼロのTTSや未知文全体の成績ではない。
  - ラボで試す：同じ語・F0・音素長で、ngã の中央と nặng の末尾の声の弱まりだけをオン／オフする。波形と母語話者による声調別の混同行列を確認し、全声調の音程を一律に変えない。

- **[The Interplay of Intonation and Complex Lexical Tones: How Speaker Attitudes Affect the Realization of Glottalization on Vietnamese Sentence-final Particles](https://doi.org/10.21437/Interspeech.2013-758)**（Nguyen・Michaud・Tran・Mac、Interspeech 2013、[本文](https://www.isca-archive.org/interspeech_2013/nguyen13b_interspeech.pdf)）
  - 何がわかった：ハノイの男性4人の録音・EGGによる予備研究。文末助詞 đã（ngã）と ạ（nặng）では、驚きが平叙より声門の締まりや不規則振動を早める傾向。苛立ちでは語末にも強い締まりが加わる傾向。語彙声調と演技が同じ声質変数を共有しうるが、全語・全話者への一般化や聴取改善を証明していない。
  - ラボで試す：声調を保持したまま、同じ文末助詞の声門化の開始時点だけをずらした平叙／驚き候補を比較する。発声規則にF0とは別の声門化の時点を持たせ、語義と演技の評価を分ける。

## マラーティー語の有気音と息漏れ声 / Marathi aspiration and breathy phonation

- **[Capturing Breathy Voice: Durational Measures of Oral Stops in Marathi](https://doi.org/10.17161/KWPL.1808.10495)**（Berkson、Kansas Working Papers in Linguistics 2012、[本文](https://journals.ku.edu/kwpl/article/download/17156/15431/41571)）
  - 何がわかった：母語話者6人の語頭・母音 /a/ 前の破裂音を分析。両唇音では破裂後の明瞭なF2までの平均時間は無声無気17 ms、有声無気12 ms、息漏れ有声131 ms。周期振動が明瞭になるまででは息漏れ有声22 ms。6人中5人は /pʰ/ を [f] と発音し、/pʰ/ 値は1人の限定例。産出研究で、時間単独の知覚評価ではない。
  - ラボで試す：有声有気音で破裂→周期の再開と、息漏れ→明瞭な母音への移行を別の時刻として記述する。有声無気と対にし、声の周期を維持したまま息漏れだけを変えて聴く。

- **[Detection of Phonemic Aspiration for Spoken Hindi Pronunciation Evaluation](https://doi.org/10.1016/j.wocn.2015.11.001)**（Patil・Rao、Journal of Phonetics 2016、[著者版・Table 6–7](https://www.ee.iitb.ac.in/daplab/publications/2016/VP_PR_Phonetics_2016.pdf)）
  - 何がわかった：有気判定では破裂から有声開始までの長さだけでなく、母音開始部の周期音と息漏れの特徴が有効。マラーティー語20人の平均では歯音 /t̪/–/t̪ʰ/ のVOT 17→56 ms、反り舌 /ʈ/–/ʈʰ/ は12→47 ms。有声の反り舌では9→16 ms（Table 7 b）、H1–H2 3.1→12.2 dB。ヒンディー語発音評価への転用も検証したが、合成音の母語話者聴取成績とは異なる。
  - ラボで試す：同じ調音位置の4種の破裂音で、有気長と母音冒頭の息漏れ成分を独立に変え、母語話者の最小対識別と波形を別々に記録する。ヒンディー語とマラーティー語の数値をそのまま共有しない。

## テルグ語の反り舌とスワヒリ語の鼻音境界 / Telugu retroflexion and Swahili prenasalization

- **[Non-quantal aspects of consonant production: a study of retroflex consonants](https://doi.org/10.1016/S0095-4470(19)30828-9)**（Ladefoged・Bhaskararao、Journal of Phonetics 1983、公開要旨確認）
  - 何がわかった：ヒンディー語・テルグ語・タミル語の舌のX線画像を比較し、ヒンディー語の反り舌破裂音よりドラヴィダ系2言語で舌先が後ろへ反ると報告。同じIPAの反り舌記号でも調音位置は連続的に異なりうる。要旨のみで話者数・個別数値は未確認。
  - ラボで試す：テルグ語用の反り舌の音響目標をヒンディー語から丸写しせず、前後母音の共鳴移行と破裂位置を個別に変えて母語話者に比較してもらう。

- **[The effects of native language on Indian English sounds and timing patterns](https://doi.org/10.1016/j.wocn.2013.07.004)**（Sirsa・Redford、Journal of Phonetics 2013、[著者版](https://spl.uoregon.edu/spl/files/2024/10/SirsaRedford_2012_JPhon__final.pdf)）
  - 何がわかった：デリー出身ヒンディー語7人・ハイデラバード出身テルグ語7人が同内容の文を母語と英語で朗読。母語では二音節語のV1/V2長さの傾向が逆（ヒンディー語V2長め、テルグ語V1長め）。母音末F3−F2の分析では反り舌の /ʈ/ と /ɖ/ の差の方向も異なる傾向（言語背景×言語×子音の交互作用）。これは限定標本であり全ての語の強勢規則ではない。
  - ラボで試す：言語間で一律の強勢・反り舌規則を使わず、同じ母音と子音で母音長、次に母音末のF3/F2移行を独立に比較し、聞き取りを採点する。

- **[Prenasalization and the IPA](https://escholarship.org/uc/item/9d93t9t9)**（Mwita、UCLA Working Papers in Phonetics 106、2007、[本文 §2.1・4.1](https://escholarship.org/content/qt9d93t9t9/qt9d93t9t9.pdf)）
  - 何がわかった：バントゥー諸語の音韻論的な検討。スワヒリ語の同一綴り mbaya は修飾する名詞クラスが1・3のとき m が単独音節、9・10のとき mb が音節頭の複合子音になる例を紹介。ここで新規音響計測・聴取試験は行っていない。
  - ラボで試す：同じ mbaya の文字でも mtu/mti に続く場合と nyumba に続く場合で、鼻音の音節境界・長さを変更する読み規則を試す。一律の mb→単一音素・または常に二音節化ではなく、形態情報を使う。

## ナイジェリア・ピジン（Naijá）：文法と声の高さ・長さ

- **New Methods for Exploring Intonosyntax: Introducing an Intonosyntactic Treebank for Nigerian Pidgin** — Strickland et al. (2024), [LREC-COLING 原典](https://aclanthology.org/2024.lrec-main.1068/)・[PDF](https://aclanthology.org/2024.lrec-main.1068.pdf)。
  - 分かったこと：自発話コーパスの隣接する未来助動詞 go と移動動詞 go の89組中80組で後者の平均F0が高い。単音節の複合語82組と修飾関係549組では、後要素が長くなる傾向に関連（Fisher検定 p=0.048）があり、F0には同様の有意差なし（p=0.636）。探索的な生産データであり、聴取による因果検証ではない。
  - ラボで試す：同じ音素列の go go で文法役割別のF0を変える条件と長さだけを変える条件を比較する。複合語ではF0を固定して相対持続時間のみを変え、母語話者が区別できるか確かめる。
- **Tone in Naijá: A prosodic experiment on the realization of copular and imperfective /de/ and its consequences for spelling** — Maria Mazzoli (2022), [著者所属大学の要旨・書誌](https://research.rug.nl/en/publications/tone-in-naij%C3%A1-a-prosodic-experiment-on-the-realization-of-copular/)。
  - 分かったこと：母語化の度合いが異なるNaijá話者3人の読み上げで、無標の綴り DE でも統語機能による高低の区別が生じたと要旨が報告。実験本文・効果量・知覚試験は未確認。
  - ラボで試す：存在・所在動詞と不完了標識の /de/ を字面だけで同じ抑揚にせず、文法機能に基づく高さの条件を独立させて検査する。
- 補足の対立仮説：[Strickland & Lacheret-Dujour, A quantitative approach to Nigerian Pidgin prosody: revisiting tonal analyses（会議要旨）](https://www.universiteitleiden.nl/binaries/content/assets/geesteswetenschappen/lucl/wocl-2024/strickland_lacheretdujour_leidenabstract.pdf) は自発話約5時間で音高差に長さの差も伴うと報告し、声調説に対して強勢説を再検討している。合成ではどちらかに決め打ちせず、高さと時間を独立に操作する。

## 視覚音声：あご・唇・舌の独立制御

- **[Using graphics to study the perception of speech-in-noise, and vice versa](https://www.isca-archive.org/avsp_2005/hill05_avsp.html)**（Hill・Vatikiotis-Bateson、AVSP 2005、[本文](https://www.isca-archive.org/avsp_2005/hill05_avsp.pdf)）
  - 何がわかった：日本語話者1人の収録を用い抽象的な箱顔の頭・顎・口をそれぞれON/OFFした16人の雑音下聴取実験で、口の動きあり58%、なし52%（かな正答率）。顎・頭だけの動きには同様の有意な改善なし。特定の映像・音声雑音条件であり、顎が自然さに不要という証明ではない。
  - ラボで試す：同じ合成音・口パクで顎の輪郭のみ固定／可動に切り替え、自然さと音声の聞き取りを別々に比較する。

- **[JALI: An Animator-Centric Viseme Model for Expressive Lip Synchronization](https://doi.org/10.1145/2897824.2925984)**（Edwardsほか、SIGGRAPH 2016、[著者本文・映像](https://www.dgp.toronto.edu/~elf/jali.html)）
  - 何がわかった：話し方の見た目を顎の上下と唇・顔の筋肉の活動という2軸にし、音素の視覚形状を補間して共同調音を扱う。音声生成法ではなく映像生成手法。歯に唇を当てる /f v/ や狭い顎間隔の摩擦音を区別する。
  - ラボで試す：既存の発声規則・時刻を基に、口の縦開きとは別の顎軌跡を持たせた映像だけの試作と固定顎を比較。閉唇を崩さず、顎の形／唇の形の違いを確認する。

- **[Synthetic faces generated with the facial action coding system or deep neural networks improve speech-in-noise perception, but not as much as real faces](https://doi.org/10.3389/fnins.2024.1379988)**（Yuほか、Frontiers in Neuroscience 2024、[原典](https://www.frontiersin.org/journals/neuroscience/articles/10.3389/fnins.2024.1379988/full)）
  - 何がわかった：米国の61人、英単語64語・雑音−12dB。正答率は音声のみ10%、実写顔59%、筋肉動作モデル29%、ニューラル顔30%。 /θ ð f v/ で合成顔の弱さが目立ち、4音改善による29→43%はモデル予測であり実験結果ではない。
  - ラボで試す：英語版の同一音声に口だけ／歯唇・舌の動きも含む映像を重ね、最小対の聞き取りと見た目の評価を別々に測る。可読なモデルでも可視調音が不足しうる反例。

## インドネシア語：弱母音と語・句の強調を分ける

- **[The status of schwa in Indonesian: Evidence from a naturalistic corpus](https://doi.org/10.1075/la.250.17coh)**（Cohn・Kurniawan、2018、出版社公開要旨）
  - 何がわかった：ジャカルタ口語の自然発話コーパスでは、区別に関わるシュワの実現が一定でなく、音韻・形態・綴り・話し方の複数条件による省略として説明される。標準語の規範発音と区別する。本文の話者数・効果量は未確認。
  - ラボで試す：同じ語を標準発音で全部残す条件と、口語の選択的省略条件で比較する。全ての /ə/ を一律に短くするのではなく、語形・話し方による差を可読な規則として保持する。

- **[Prosodic prominence in a stressless language: An acoustic investigation of Indonesian](https://doi.org/10.1017/S0022226721000141)**（Athanasopoulou・Vogel・Pincus、2021、出版社公開要旨）
  - 何がわかった：標準インドネシア語の発声データで高さ・長さ・強さ・母音の響きから語単位の強勢を探したが確認できず、情報焦点に伴うイントネーション句境界の音響変化を報告。本文・標本数・効果量は未確認。
  - ラボで試す：語ごとに一定の山を加える条件と、句の焦点・境界だけで高さや長さを変える条件を分け、母語話者の聞き取りと自然さを別々に評価する。

- **[Gesture, prosodic prominence and stresslessness in Indonesian](https://doi.org/10.1017/langcog.2025.10043)**（Farinella・Kaland・Kaufman、Language and Cognition 2025、[本文](https://www.cambridge.org/core/journals/language-and-cognition/article/gesture-prosodic-prominence-and-stresslessness-in-indonesian/25F57747B9A23A87818A6588D1DD4C19)）
  - 何がわかった：地域アクセントを持つ標準語の公開映像4話者。アンボン2人では手振りが語末から2番目の音節に多く対応し（句中75%, 約80%、句末72%, 約90%）、ジャワの1人では句末の最終音節に71%。クパン1人は中間。地域差・手振りの結びつきは示されるが、語強勢の確証や人による聴取試験ではない。
  - ラボで試す：言語名だけで単一のペナルティメート強勢を決めず、句・語の強調を分離する。まず同じ台詞と音素で句境界の長さだけ変え、地域ごとに評価する。

## ベンガル語：有声帯気音の息と声の重なり

- **[The role of prevoicing, breathy-voicing and aspiration in the perception of breathy-voiced stops in Bangla](https://doi.org/10.1515/psicl-2022-0002)**（Islam、2022、[出版社公開要旨](https://www.degruyterbrill.com/document/doi/10.1515/psicl-2022-0002/html)）
  - 何がわかった：母語話者31人が人工操作された25刺激×3反復×2実験の強制選択（4650回答）。有声帯気音の識別に破裂前の声帯振動約40 msと息混じりの有声区間約20–40 msが関連し、無声の呼気のみより息混じりの有声を当該カテゴリと結びつけやすかった。要旨のみ確認、特定実験の目安で話者や文脈に普遍的な時間定数ではない。
  - ラボで試す：同じ /b/ と /bʱ/ の発音計画で、破裂前の周期成分、破裂後の無声の息、周期成分と息が重なる母音初部を独立に比較する。先に既存の混同例の波形・計画を照合し、実際に必要な変数が発声器で表現不可能か確かめる。ASRの代わりに母語の聞き分けで確かめる。

- **[Reconceptualizing VOT: Further contributions to marking 50 years of research on voice onset time](https://doi.org/10.1016/j.wocn.2024.101387)**（Narkar、Journal of Phonetics 2025、[原典要旨](https://www.sciencedirect.com/science/article/pii/S0095447024000937)）
  - 何がわかった：破裂前の有声区間と破裂後の有声開始までを単一の符号付きVOT値にまとめず二次元で扱う案。ベンガル語の有声／無声・有気／無気の四対立が記述できると論じる。本文の標本・数値は未確認。
  - ラボで試す：四対立を発音計画から採寸し、破裂前の持続と破裂後の遅れを別々に記録する。両成分を表現できるならデータ・規則値の問題、片方が潰れるなら表現の限界候補として区別する。

- **[Caught in the ACT: The Timing of Aspiration and Voicing in East Bengali](https://doi.org/10.1177/00238309070500020401)**（Mikuteit・Reetz、Language and Speech 2007、[出版社公開要旨](https://journals.sagepub.com/doi/10.1177/00238309070500020401)）
  - 何がわかった：東部ベンガル語の語中の破裂音・破擦音の産出分析では、閉鎖後の時間ACTと有声に重なる帯気SAを分け、両者の配分で有声・無声の帯気音の違いを説明した。本文の詳細数値・聴取効果は未確認。
  - ラボで試す：FS01の同じ総帯気時間でも、有声と重ならない区間／重なる区間の配分だけを変えられるか検査する。単なるノイズ増量と、有声成分と息の重なりを混同しない。

## ブラジル・ポルトガル語：語強勢は長さだけでなく母音の響きにも現れる

- **[Análise acústica dos correlatos prosódicos do acento lexical do português brasileiro](https://econtents.sbu.unicamp.br/inpec/index.php/joss/article/view/15072)**（Cruz・Borges・Ferreira・Rilliard・Fontel、Journal of Speech Sciences、出版社掲載2021、公開要旨）
  - 何がわかった：パラー州の母語話者6人、21語×3反復のキャリア文、1134音節の産出計測では音節長が強勢の最も安定した指標。音量は安定せず、F0変化は強勢直前にも多かった。本文未確認、聴取試験ではない。
  - ラボで試す：同じ音素と音高・音量・響きで強勢音節の長さだけをずらし、dúvida/duvida のような対の聞き分けを検証する。

- **[Pistas Acústicas e a Percepção do acento lexical em Português Brasileiro](https://revistas.pucsp.br/index.php/intercambio/article/download/17692/14017/47233)**（Fontes、Intercâmbio 27、2013、本文）
  - 何がわかった：サンパウロの男性1人による VAlido/vaLIdo/valiDO（論文表記）の3型を各10回録音、PSOLA操作9刺激を30人が聴取。中強勢型から先頭強勢型への長さの移植では先頭を選んだ割合83%だが、先頭型から中強勢型に長さを移植しても93%が先頭を選択。長さだけでは全対立を移せず、母音の共鳴パターンも手掛かりと著者は解釈する。1話者・単一語系列の制約あり。
  - ラボで試す：一つの既存の強勢混同対につき、同じ発声器で A=旧規則、B=母音長だけ、C=Bから母音の響きだけ修正をブラインド比較。語の識別と自然さを別評価する。

- **[Phonetic and phonological vowel reduction in Brazilian Portuguese](https://doi.org/10.1515/phon-2021-2012)**（Oh、Phonetica 2021、[著者公開本文](https://sejinoh.ws.gc.cuny.edu/files/2021/09/Oh_VR_in_BP_Phonetica.pdf)）
  - 何がわかった：ブラジルの話者11人（女性10・男性1）が3話速・5位置で /a/ を発声。強勢後とそれ以外の位置の差がF1を母音長より強く説明し、同程度の長さでも強勢後は母音が狭まった。1人は位置効果より長さ依存の傾向。産出実験であり聴取効果は未測定。
  - ラボで試す：強勢後の /a/ の共鳴目標を、長さ圧縮と独立の規則にできるか確認。既存の時間指定と母音目標で表現できるなら値の問題、強制連動なら表現上の制約候補。/e/・/o/ まで同じ効果と断言しない。

## 一般化した魅力と聞き取り：声の印象・感情・雑音中の明瞭さを分ける

- **[Attractive synthetic voices](https://doi.org/10.1016/j.chbah.2025.100211)**（Bruder・Breda・Larrouy-Maestri、2025、[著者所属機関の本文](https://pure.mpg.de/rest/items/item_3674404_1/component/file_3674405/content)、[実験素材・解析](https://osf.io/4qfaz/)）
  - 何がわかった：米国在住の英語第一言語話者75人が、自然音声4人とニューラルTTS4声の同じ短文・4感情を聴取。音量は-14 LUFSに統一。喜びと認識された声は、悲しみ・怒りの声より魅力や会話意欲の評価が高く、人工音声でもこの傾向は共通。全体では自然音声の評価が上。特定の短文・声に限定した魅力／交流意欲の実験で、kawaiiそのものを測っていない。
  - ラボで試す：オリジナルの同一話者・同一句を、穏やか／楽しげの韻律モードだけ変え、音量を揃えて「かわいい」「また聴きたい」「何と言った」を別々に母語話者に尋ねる。先生の声の個性と演技の効果を区別する。

- **[Perceptual and acoustic characteristics of pop-out voice](https://doi.org/10.1121/10.0043783)**（Tajima、Amano、Kitahara、Yoneyama、Maki、Kawahara、Kondo、Yamakawa、JASA 2026、[所属機関公開要旨](https://waseda.elsevierpure.com/en/publications/perceptual-and-acoustic-characteristics-of-pop-out-voice/)）
  - 何がわかった：同音量の日本語文を複数人の雑談雑音に重ねた聴取で、目立つと評定された声は日本語話者・日本語を知らない英語話者の両方で検出しやすく、母語話者では明瞭度も高い傾向。0.85–4.0 kHzの相対電力が目立ちやすさに関連した。要旨のみ確認、人数・効果量未確認、帯域増幅の因果実証ではない。
  - ラボで試す：同じ声の当該帯域だけをわずかに変え、全体音量を揃えた静かな条件と配信の雑音中の条件で検出率・語の聞き取り・刺激感・かわいさを分ける。目立つ＝かわいいとは扱わない。

## 聞こえる笑顔：音高を変えずに響きだけを変える

- **[Uncovering mental representations of smiled speech using reverse correlation](https://doi.org/10.1121/1.5020989)**（Ponsot・Arias・Aucouturier、JASA 2018、[著者公開本文](https://neuro-team-femto.github.io/articles/2018/Ponsot_JASA_2018.pdf)）
  - 何がわかった：成人10人、男性1人の一定F0の /a/ の500ms区間にランダムな周波数別ゲインを加えた二択聴取600試行/人（うち100反復）。笑顔に聞こえる条件の共鳴はF1・F2周辺の周波数上昇、F2–F4周辺の増幅と関連。単一話者・単一母音・笑顔の知覚であって、かわいさや英語の明瞭性を測っていない。
  - ラボで試す：由来が明確な自前の声で同じF0・時間・音量を保ち、/a/ の共鳴だけを調整。笑顔に聞こえるか、かわいいか、母音を正しく聴けるかを別々に確認。選ばれた一つの規則を別の自前声・未知文にも変更せず適用し、一般性を評価する。他母音を一律移動させない。

## 声の聞こえ方は言語をまたげるか：「General Kawaii」の対照実験

- **[Acoustic and linguistic factors affecting perceptual dissimilarity judgments of voices](https://doi.org/10.1121/1.5126697)**（Perrachione・Furbeck・Thurston、JASA 2019、[著者公開本文 §II・III](https://sites.bu.edu/cnrlab/files/2019/11/Perrachione-Furbeck-Thurston-2019-JASA.pdf)）
  - 何がわかった：米語・普通話の聞き手各40人（普通話群は英語とのバイリンガル）が、両言語各20人の成人女性の1.25秒音声を音量統一し、順再生または逆再生で二声の違いを評定。聞き手の母語をまたいでも評定は相関し、測定した音響特徴のうち平均F0との関連が強かった。同一人の二言語発話の同一性や、かわいさの実験ではない。
  - ラボで試す：同じ自前の規則表で二言語を合成し、音量・発話長を揃えて、平均F0だけ異なる対と同じ対を用意。「同じ声に聞こえるか」「かわいいか」「聞き取れるか」を別設問にする。

- **[Do some languages sound more beautiful than others?](https://doi.org/10.1073/pnas.2218367120)**（Anikin・Aseyev・Erben Johansson、PNAS 2023、[本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC10151606/pdf/)・[公開解析資料](https://osf.io/nhxkv/)）
  - 何がわかった：228言語・2,125録音を英語・中国語・セム語系の聞き手820人が評価。親近感と個々の声質が言語の好みの評定に寄与し、息の混じる女性声が好まれる傾向。親近感・声質を調整した後の言語ごとの平均差は概ね±2%。映画の同じ場面を使った観察研究で、言語の響きの好みが対象。息の調整自体の因果やkawaiiを実証していない。
  - ラボで試す：由来が明確な自前の声で同一規則を二言語に適用し、息成分だけ変えた条件を音量統一・無ラベルで評定。言語の親近感と声のかわいさを別に質問する。


- **[Covertly improving intelligibility with data-driven adaptations of speech timing](https://arxiv.org/abs/2603.30032)**（Tuttösí・Lim・Yeung・Wang・Aucouturier、2026年3月31日プレプリント、[本文 Study 1–3](https://arxiv.org/html/2603.30032v1)）
  - 何がわかった：英語の peel/pill などの母音対立で、直前と遠い文脈の話速を逆方向に変えると聞き分けが変化。Study 2 の仏語母語・英語学習者25人では peel の正答76.8%→98.4%（遠い文脈を高速、対象を低速）、逆操作43.2%。Study 3 は仏語母語56人、Matcha-TTSで緊張母音を含む難語周辺だけ伸ばし、人の転記誤りが減ったが、一律に遅くした版のほうを明瞭と感じる場合があった。合成はニューラル方式、母音対立と話速の実験でkawaiiの実証ではない。
  - ラボで試す：Genesis英語で同じ音素・声色・音高の文を用意し、peel/pill, fool/full の長短と前後200–300msの時間配分だけ変更。一律低速版と比較し、母語・非母語の聞き手の単語転記と明瞭さの主観を別に記録する。

- **[Implicit and Explicit Voice Training Effects on Speech-on-Speech Perception and Listening Effort](https://doi.org/10.1097/AUD.0000000000001805)**（Biçer・Başkent・McGettigan・Koelewijn、Ear and Hearing 2026、[PubMed著者要旨](https://pubmed.ncbi.nlm.nih.gov/41807313/)）
  - 何がわかった：正常聴力32人が同じ発話素材で16人ずつ言葉の認識または話者の識別を練習し、二人同時発話（−6/0/+6dB）で評価。訓練による認識率の全体改善は有意でなかった一方、瞳孔拡張から推定した聴取負荷は一部条件で低下。訓練・評価で同じ発話素材を用いており、新規文への一般化や合成音声、kawaiiは未検証（要旨確認）。
  - ラボで試す：同一のGenesis声を初めて聞く条件と、別文で事前に何度か聞く条件で、未知文の転記・長く聴ける感覚を分けて比較する。声の改善と聞き手の慣れを混同しない。


- **[Too Good to Be True: A Study on Modern Automatic Speech Recognition Systems for the Evaluation of Speech Enhancement](https://doi.org/10.21437/Interspeech.2026-2597)**（de Oliveira・Peer・Gerkmann、Interspeech 2026、[本文 Table 1–2・Fig. 1](https://www.isca-archive.org/interspeech_2026/oliveira26b_interspeech.pdf)）
  - 何がわかった：20人の英語聴取転記と7種のASRを、雑音入り・5種の音声強調処理を施した音声で比較。Whisper/Parakeetは人より高い認識率でも人の条件間の成績とよく相関した一方、低SNRでWhisperの挿入が増え、反復出力でWAccが−2061%となる例もあった。無加工の雑音音声を強調することで、人もこれらのASRも認識率が上がらない場合があった。TTS品質やkawaiiの直接比較ではない。
  - ラボで試す：Genesisの同じ文・声で、音色の一修正前後をASRの版・正規化固定で転記し、置換・脱落・挿入を分ける。認識器のエラーは欠測、耳での読みの正確さ・響きの良さは別に記録する。

- **[Automatic speech recognition in the presence of babble noise and reverberation compared to human speech intelligibility in Spanish](https://doi.org/10.1016/j.csl.2025.101856)**（Mena・Padilla-Ortiz・Orduña-Bustamante、Computer Speech & Language、2025、[要旨・方法抜粋](https://www.sciencedirect.com/science/article/abs/pii/S0885230825000816)）
  - 何がわかった：メキシコ在住のスペイン語母語30人と3種のASRで同じ録音を雑音・残響条件下で比較。50%正答に必要なSNRは人よりWhisper +1.8dB、Wav2Vec +3.0dB、NeMo +7.0dB。残響の50%限界はWhisper 3.1秒、人2.6秒で逆転。全文未確認、合成声や他方言へそのまま一般化できない。
  - ラボで試す：スペイン語Genesisで雑音なし版と単一の雑音条件を用意し、同じ語を人とASRに転記させる。別言語の音を同じASR基準で比較する前に言語別の差を確かめる。

## タミル語：反り舌音と長短を別の規則にする

- **[Synthesis by Rule of Some Retroflex Speech Sounds](https://doi.org/10.1177/002383097101400108)**（Ramasubramanian・Thosar、Language and Speech 1971、[出版社要旨](https://journals.sagepub.com/doi/10.1177/002383097101400108)）
  - 何がわかった：タミル語の反り舌子音を口蓋接触図と母音間のスペクトログラムから分析し、抽出した特徴でコンピュータ合成の規則を構成。第3共鳴（F3）と母音への移行が重要だった。要旨のみ確認、聴取者数・具体的な周波数や正答率は未確認。
  - ラボで試す：同じタミル語の母音間に歯音・反り舌音を置き、子音本体を固定して隣の母音のF3遷移だけ変え、母語話者に区別してもらう。日本語の規則表をそのまま転用しない。

- **[Duration of vowels in Tamil](https://doi.org/10.1016/S0095-4470(19)30941-6)**（Balasubramanian、Journal of Phonetics 1981、[出版社要旨](https://www.sciencedirect.com/science/article/pii/S0095447019309416)）
  - 何がわかった：発話測定で長母音は短母音のほぼ2倍。単音節語や単純な音節構造では母音が長くなり、同じ長短区分でも周辺構造の影響がある。要旨のみ確認、聞き分け閾値や合成の評価ではない。
  - ラボで試す：長短比を約2にした初期規則と、音節構造ごとに長さを調整した規則を比較。F0と共鳴を固定し、母語話者の長短の聞き分けを記録する。

- **[Rhythmic characteristics of colloquial and formal Tamil](https://doi.org/10.1177/00238309060490030101)**（Keane、Language and Speech 2006、[要旨](https://pubmed.ncbi.nlm.nih.gov/17225669/)）
  - 何がわかった：口語・文語タミルの朗読と英語対照（各群5人）では、音節構造の違いに伴う時間配分の差があり、一部の指標で群内の個人差が言語間差を上回った。休止の扱いにも指標が敏感。要旨のみ確認、合成やkawaiiの評価ではない。
  - ラボで試す：同じ話者規則で口語と文語の文を合成し、音節構造に応じる時間規則だけ変える。休止込みと休止除外の時間評価を分ける。

## 韓国語：子音は直後の母音で聞き分けられる

- **[Is Explicit Phonetic Knowledge Worth It for Whisper? Cue Weighting and Knowledge Injection for the Korean Lenis-Aspirated-Fortis Contrast](https://arxiv.org/abs/2612.41034)**（Park・Hwang、2026年12月24日プレプリント、[本文 §6–7](https://arxiv.org/html/2612.41034v1)、[コード・刺激一覧](https://doi.org/10.5281/zenodo.25226881)）
  - 何がわかった：休止後の語頭141項目の確認セット（各モデル4,573刺激）で、発声開始までの時間と直後母音の音高を独立操作。Whisper small・large-v3・turboの標準化した音高重みは0.61、0.61、0.66で時間重みより大きい。対象子音の混同は全文字誤りの最大1.01%で、10時間データで音素分類やF0を追加学習しても明確な改善はなかった。人間の聴取実験ではなく、確率付きASRの二択評価。合成の明瞭さやkawaiiは未検証。
  - ラボで試す：Genesis韓国語の平音・激音の対を、破裂から発声までの時間と後続母音F0だけ独立に変えて生成。ASRの二択確率と母語話者の聞き取りを別々に測り、全文の平均認識率だけでは見えない音素混同を拾う。

- **[Voice quality distinctions of the three-way stop contrast under prosodic strengthening in Korean](https://doi.org/10.13064/KSSS.2024.16.1.017)**（Jang・Kim・Cho、Phonetics and Speech Sciences 2024、[本文 §3–4](https://www.eksss.org/archive/view_article?pid=pss-16-1-17)）
  - 何がわかった：韓国語母語12人の発話測定で、後続母音の息漏れの指標は平音＞激音＞濃音。焦点による強調と韻律境界でその差が変化し、測定したH1*–A1*は3区別が特に明瞭だった。発話の観測であり、聴取に息漏れがどれだけ寄与するかは未測定。
  - ラボで試す：同じ母音の音高・共鳴・発声開始時間を固定して息漏れ規則だけを平音・激音・濃音の後で変え、識別率と声質の評定を分ける。全体の息っぽさを一律調整しない。

- **[Perceptual Cue Weighting Matters in Real-Time Integration of Acoustic Information During Spoken Word Recognition](https://doi.org/10.1111/cogs.70026)**（Kim・Tremblay・Cho、Cognitive Science 2024、[本文](https://onlinelibrary.wiley.com/doi/full/10.1111/cogs.70026)）
  - 何がわかった：ソウル韓国語の聞き手62人の音素識別と単語認識時の視線計測で、後から来る母音のF0を重視する人ほど、先に聞こえる子音の発声開始時間の情報を単語認識に統合するのが遅かった。子音認識を時間順に一つずつ確定する単純モデルでは説明が難しい。合成声の好みを測っていない。
  - ラボで試す：MIMI/Genesisの韓国語で、子音だけで確定する判定と直後母音の先読みを許す判定を同じ刺激で比較し、平音・激音の混同と判定遅延の両方を記録する。

## ペルシア語：母音の響き・強勢・子音長は独立した規則か

- **[A pilot acoustic study of Modern Persian vowels in colloquial speech](https://doi.org/10.3765/plsa.v2i0.4059)**（Aronow・McHugh・Molnar、LSA Proceedings 2017、[公開論文](https://journals.linguisticsociety.org/proceedings/index.php/PLSA/article/view/4059)）
  - 何がわかった：テヘラン母語話者2人の句末90単音節語で母音長・F1/F2を測定。現代口語の母音長の平均は歴史的な長短ペアと一致せず、後舌高母音も中央寄りだった。小規模な産出予備調査で、全方言・聞き取りへの一般化はできない。公開要旨確認。
  - ラボで試す：歴史的な長短ペアを固定比にする規則と、現代ペルシア語の各母音に独立の長さ・共鳴を持たせる規則を比較。まず長さだけ変え、母語話者の母音識別を測る。

- **[Word-level prominence in Persian: An Experimental Study](https://doi.org/10.1177/0023830916684862)**（Sadeghi、Language and Speech 2017、[公開要旨](https://pubmed.ncbi.nlm.nih.gov/28112017/)）
  - 何がわかった：語の強勢と文中のピッチアクセントを分離した産出実験では、音節長の強勢差はアクセントの有無を問わず残り、強度とスペクトル傾斜の差はアクセント時に限られた。要旨のみ確認。聞き取りや好みの寄与は未測定。
  - ラボで試す：同じ声・F0で強勢音節の長さを変える版と、長さを固定してF0を変える版を比較。語の強勢位置の識別と文の焦点判断を別々に採る。

- **[The consonant length contrast in Persian: Production and perception](https://doi.org/10.1017/S0025100316000244)**（Hansen・Myers、JIPA 2017、[本文 §1–4](https://www.cambridge.org/core/journals/journal-of-the-international-phonetic-association/article/consonant-length-contrast-in-persian-production-and-perception/4B0976552F4619BDA4030813FB8202E3)）
  - 何がわかった：テヘラン出身の産出4人・聴取実験2は解析9人・実験3は解析13人（いずれも米国在住）。子音長の対立は閉鎖・狭窄の時間だけでなく、/j/ では母音への共鳴移行時間にも依存。移行を原音から両側20 msずつ短縮・延長した条件の長子音回答比率は42%・53%・67%。原音のLPC再合成による聴取で、完全合成の音質評価ではない。
  - ラボで試す：Genesisの /j/ の狭窄長を一定にし、同じ母音・F0で両側のフォルマント移行時間だけを段階操作する。長短二択を母語話者で測り、音素境界の時刻と聞こえ方を別々に記録する。

## トルコ語：母音・ğ・語アクセントを別々に実装する

- **[Acoustic Characteristics of Contemporary Turkiye Turkish Vowels Produced by Turkish Adult Females](https://doi.org/10.1159/000548102)**（Onen・Aydınlı・Kemaloğlu、Folia Phoniatrica et Logopaedica 2026、[公開要旨](https://pubmed.ncbi.nlm.nih.gov/40875759/)）
  - 何がわかった：トルコ語母語の女性51人（18–45歳）の8母音でF0・F1–F5・強度を測定。F1は a が最大、i が最小、e が2番目に大きく、F2は i が最大・u が最小だった。要旨のみ確認。女性話者の産出基準であり、個別声質・男性・母音の識別率には一般化しない。
  - ラボで試す：日本語の母音の補間だけで作ったトルコ語8母音と、実測分布に基づく母音表の比較。F0・長さ・声門を固定し、特に ı/i/u/ü の4択で区別を調べる。数値表を参照できるまでは具体的な周波数を決め打ちしない。

- **[Phonetics and phonology of soft ‘g’ in Turkish](https://doi.org/10.1017/S0025100317000317)**（Ünal-Logacev・Żygis・Fuchs、JIPA 2019、[公開要旨](https://www.cambridge.org/core/journals/journal-of-the-international-phonetic-association/article/abs/phonetics-and-phonology-of-soft-g-in-turkish/9CC22443325AB94B69AD52AD0254CA66)）
  - 何がわかった：語彙分布と2つの音響実験で、現代トルコ語の ğ は対象となった母音環境・語中位置・年齢にわたり直前母音を延長し、軟口蓋の子音に相当する音響的証拠はなかった。要旨のみ確認、地域差・すべての話者への一般化や合成聴取は未確認。
  - ラボで試す：ğ に /g/ の閉鎖・破裂を追加する版を対照とし、直前母音の延長のみを実装する版との識別を、語末と母音間で分けて調べる。母音の品質とF0は固定。

- **[Acoustic correlates of lexical accent in Turkish](https://doi.org/10.1017/S0025100305001921)**（Levi、JIPA 2005、[公開要旨](https://www.cambridge.org/core/journals/journal-of-the-international-phonetic-association/article/abs/acoustic-correlates-of-lexical-accent-in-turkish/8D9860DB459EF275238D64B946009294)）
  - 何がわかった：女性母語話者7人、40語を3回ずつ録音した産出実験では、語のアクセント位置の区別にF0が最も頑健で、強度・長さが続く。音高の明瞭な下落は直前音節のアクセントを示す。要旨のみ確認。長さ差の知覚については著者の推論で、直接の聴取実験ではない。
  - ラボで試す：同じ話者・同じ音素時間で、語アクセント直後の音高下降だけを移動させ、語末型と非語末型の識別を母語話者に試す。ğ の延長規則とは切り離す。

## オック語：近縁言語の音が似ることと、音を等しくすることは別

- **[Phonetic transfer in language contact: Evidence for equivalence classification in the mid-vowels of Occitan–French bilinguals](https://doi.org/10.1017/S0025100317000366)**（Mooney、JIPA 2019、[著者公開要旨・著者稿](https://research-information.bris.ac.uk/en/publications/phonetic-transfer-in-language-contact-evidence-for-equivalence-cl/)）
  - 何がわかった：オック語・仏語の二言語話者10人、1,200超の母音トークンを統計分析すると、二言語間で同じカテゴリーと見なされた音も必ずしも音響的に一致しなかった。長期言語接触の産出データに基づく研究、要旨確認。聞き取りやTTSの評価ではない。
  - ラボで試す：オック語と仏語の中母音に共通の音素名を使っても、F1/F2の言語別目標は分ける候補を残す。共通値と個別値を同じ声でA/Bし、各言語の母語話者の識別とASR言語判定を別測定する。

- **[The variable palatal lateral in Occitan and Catalan: Linguistic transfer or regular sound change?](https://doi.org/10.1017/S0959269519000127)**（Mooney・Hawkey、Journal of French Language Studies 2019、[著者稿](https://research-information.bris.ac.uk/ws/files/183081597/JFLS_MooneyHawkey_Final_Jan2019.pdf)）
  - 何がわかった：フランスで使用されるオック語（ガスコン）・カタルーニャ語の母語話者40人の語彙翻訳課題に対し、/ʎ/ と [j] の音響・聴覚分類を分析。ガスコンでは仏語接触、カタルーニャ語では内部変化と接触の双方が示唆された。ガスコンの62%が [j]、若年カタルーニャ語話者の [ʎ] は9%（著者稿結論）。対象地域・年齢に限るデータで中央カタルーニャ語の規範ではない。
  - ラボで試す：/ʎ/ と /j/ を別の調音目標にした上で、方言・話者文脈に応じる可読の変異規則を分ける。/ʎ/ の置き換えだけを一変数にして、聞き取りと話者地域の印象を記録する。

- **[The prosody of Occitan-French bilinguals](https://doi.org/10.1075/hsm.13.23baz)**（Sichel-Bazin・Buthke・Meisenburg、Multilingual Individuals and Multilingual Societies 2012、[出版社要旨](https://www.benjamins.com/catalog/hsm.13.23baz)）
  - 何がわかった：二言語話者の半自発発話と北部仏語単言語話者の比較では、両言語に句末のピッチアクセントと任意の句頭上昇を含む句構造があり、二言語話者の仏語にはオック語の語アクセントの残存、オック語には仏語接触による語アクセントの弱まりが示唆された。要旨のみ確認、話者数・一般化範囲は本文未確認。
  - ラボで試す：語アクセントを表す規則と句頭・句末の音高境界規則を独立させ、母音・長さ固定で比較。オック語、仏語、カタルーニャ語の区別を単純な疑問符の上昇だけに還元しない。

## タイ語：声調の始まりと母音の調音、長短の別規則

- **[Thai speakers time lexical tones to supralaryngeal articulatory events](https://doi.org/10.1016/j.wocn.2024.101389)**（Burroni・Tilsen、Journal of Phonetics 2025、[公開要旨](https://epub.ub.uni-muenchen.de/126547/)）
  - 何がわかった：タイ語話者8人の音響・電磁調音測定では、音高の目標値と口の目標位置の到達時刻より、声調と母音の調音動作の開始間隔の方が安定した。発話速度・文脈を変えても口の動き基準の間隔は安定。題名・要旨確認、合成聴取は未確認。
  - ラボで試す：同じ5声調・同じ母音のF0曲線で、曲線の開始を母音の発声開始に固定する版と、調音目標へ向かう開始時点に固定する版とで、早口・ゆっくりの声調識別を比較する。句末上昇は別規則として固定。

- **[Are long and short vowels articulatorily different? Spatial and durational effects of vowel length in Thai](https://doi.org/10.21437/issp.2024-42)**（Maspong・Burroni、ISSP 2024、[公開本文](https://www.isca-archive.org/issp_2024/maspong24_issp.pdf)）
  - 何がわかった：母語話者6人、/i/・/a/ の長短を3速度で調音計測。/iː/ は同等の動作時間でも舌の到達位置が高い。/aː/ の顎の到達位置差は動作時間を揃えると有意でなくなる一方、運動特性にも長短差があった。対象2母音のみ。知覚・合成品質は測っていない。
  - ラボで試す：/i/ と /iː/ について現行の時間だけを伸ばす版を対照に、母音の響き目標を分ける版を比較する。まずF0・音量・長さを同一にして母音目標差だけを聴取し、/a/ には同じ補正を自動適用しない。

- **[Distinctive vowel length: duration vs. spectrum in Thai](https://doi.org/10.1016/S0095-4470(19)30395-X)**（Journal of Phonetics 1990、[公開論文](https://www.sciencedirect.com/science/article/pii/S009544701930395X)）
  - 何がわかった：中央タイ語の長短最小対を文に埋め、元の周波数分布を保ったまま長さだけを段階的に変えた母語話者の識別実験。相対的な長さが主な手がかりだが、母音ペアすべてで響きの違いがカテゴリー境界に影響した。公開要旨・導入確認、人数は未確認。
  - ラボで試す：母音の長さの段階だけを動かす識別試験を、長母音由来と短母音由来の響き別に行い、母語話者の境界を比較する。ASR正解率と人の長短判断を別々に扱う。

## ポーランド語：シ音三種と鼻音化の時間配分

- **[The role of vowel transitions and frication noise in the perception of Polish sibilants](https://doi.org/10.1016/j.wocn.2005.03.001)**（Nowak、Journal of Phonetics 2006、[講読要旨](https://www.sciencedirect.com/science/article/abs/pii/S0095447005000173)）
  - 何がわかった：母語話者の識別課題では、歯音・そり舌音・歯茎硬口蓋音の摩擦音だけでも分類できたが、母音-子音-母音の刺激から後続母音の遷移を除くと歯茎硬口蓋音とそり舌音の混同が増えた。音響詳細分析は1話者。要旨確認、聴取人数未確認。
  - ラボで試す：/s ʂ ɕ/ の雑音を固定したまま後続母音冒頭の共鳴遷移だけをオン・オフし、同じVCVの母語話者による3択識別を測る。雑音のスペクトルだけで合格としない。

- **[Articulatory and acoustic variation in Polish palatalised retroflexes compared with plain ones](https://doi.org/10.1016/j.wocn.2022.101181)**（Lorenc・Żygis・Mik・Pape・Sóskuthy、Journal of Phonetics 2023、[公開要旨](https://www.sciencedirect.com/science/article/pii/S0095447022000560)）
  - 何がわかった：20話者の調音データで口蓋化したそり舌音は少なくとも53.5%確認され、舌形には個人差があった。口蓋化の音響的区別で最も強い相関は摩擦時間の延長、次いで雑音の重心周波数の増加など。要旨のみ確認、知覚効果は別途検証が必要。
  - ラボで試す：そり舌音の口蓋化を単に別の摩擦音へ置換せず、同じ規則表の摩擦時間だけを変えた比較をまず作る。雑音の重心や母音遷移は別試験に分ける。

- **[Word-final /ɔ̃/ in Greater Poland Polish: A cumulative context effect?](https://doi.org/10.18778/1731-7533.18.4.02)**（Kaźmierski・Szlandrowicz、Research in Language 2020、[公開本文](https://bibliotekanauki.pl/articles/1368378.pdf)）
  - 何がわかった：大ポーランド地域の自然発話64人の語末 /ɔ̃/ を分析。次の語が閉鎖音で始まり間に休止がないと [ɔm] になる傾向が強かった。通常からその文脈に現れやすい語が他でも鼻閉鎖化するかは結論未確定。地域変異であり全国規範とはしない。
  - ラボで試す：語末鼻母音の規則に、口腔母音の後に鼻音化した渡り音を置く基本形と、直後の閉鎖音・休止の有無で鼻閉鎖へ変える地域別候補を分ける。同じ単語で次語の前の休止のみを変えて聴き比べる。

## ウルドゥー語：閉鎖の有声化と送気、母音規則の地域差

- **[Acoustic cues in production and perception of the four-way stop laryngeal contrast in Hindi and Urdu](https://doi.org/10.1016/j.wocn.2020.100979)**（Schertz・Khan、Journal of Phonetics 2020、[出版社要旨・導入](https://www.sciencedirect.com/science/article/abs/pii/S009544702030070X)）
  - 何がわかった：カナダ在住のヒンディー・ウルドゥー語話者の産出と4種閉鎖音の識別課題。閉鎖中の有声周期と破裂後の送気が揃うと有声有気音に分類されるが、一方を欠いても息漏れを伴う声質で補える。両言語はこの研究で統合分析。人数・全本文未確認。
  - ラボで試す：/b p bʱ pʰ/ で閉鎖中の発声を固定し、破裂後の息漏れと周期成分が同時に鳴る区間だけを変える。息漏れを一律に非周期雑音へ置き換えない。母語話者4択、F0は固定。

- **[Urdu Vowel System and Perception of English Vowels by Punjabi-Urdu Speakers](https://kar.kent.ac.uk/80850/)**（Rehman、University of Kent 博士論文 2019、公開著者稿）
  - 何がわかった：パキスタン・パンジャーブのウルドゥー語の母音産出とイギリス英語母音の知覚を比較。長短の区別があり、対象地域では半広前舌・半広後舌母音が認められず、中央母音の音響空間にも特徴があった。言語間の音響近似だけでは知覚分類を予測できなかった。要旨確認、人数未確認、他地域全般への一般化不可。
  - ラボで試す：英語の母音目標の単純移植を対照に、ウルドゥー語の地域別母音目標表を作る。母音長と声質は揃え、F1/F2目標のみを変えた母語話者識別を測る。

- **[Review of the Phonological System of Contemporary Urdu Spoken in Pakistan](https://doi.org/10.1080/17549507.2024.2324905)**（Ambreen・To、International Journal of Speech-Language Pathology 2025、[公開要旨](https://pubmed.ncbi.nlm.nih.gov/38978267/)）
  - 何がわかった：21研究を横断したレビューで、現代パキスタンのウルドゥー語について子音38、母音23、二重母音15と6種類の音節構造をまとめた。語中の重子音、語末短母音の制約も報告。要旨のみ確認、著者の整理であり個別話者の全音素が確定したとは扱わない。
  - ラボで試す：提案された音素在庫とGenesisの規則表を照合するチェック表を作り、特に語中重子音と語末母音の最小対を別枠で確かめる。表の数字だけで既存音声を変更しない。

## 現代ギリシャ語：強勢・句アクセントの分離と無強勢母音

- **[The supralaryngeal articulation of stress and accent in Greek](https://doi.org/10.1016/j.wocn.2021.101085)**（Katsika・Tsai、Journal of Phonetics 2021、[公開本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC9435307/)）
  - 何がわかった：標準ギリシャ語母語話者8人の電磁調音計測（解析採用5人）。語の強勢位置にかかわらず強勢音節の口の運動は長く、大きく、速かった。句アクセントを重ねても強勢音節の運動はさらに拡大せず、単語全体に小さな変化を生じた。産出実験で聴取は未測定。
  - ラボで試す：語アクセントのF0とは独立に、強勢音節の調音時間の変化を明示する。句の強調を加える場合も同じ強勢の係数を二重適用せず、一変数ずつ聞き比べる。

- **[The Nature of Phonetic Gradience across a Dialect Continuum: Evidence from Modern Greek Vowels](https://doi.org/10.1159/000450554)**（Themistocleous、Phonetica 2017、[公開要旨](https://pubmed.ncbi.nlm.nih.gov/28268213/)）
  - 何がわかった：女性45人（アテネの標準語20人、ニコシアのキプロス語25人）、5母音を強勢・無強勢位置で比較。標準語の無強勢母音はキプロス語より短く、/i a u/ では舌位置の高さに相当する響きにも差が見られた。強勢母音の地域差は小さかった。要旨確認。母語話者の識別成績は未確認。
  - ラボで試す：両地域に共通の5母音表を基礎に、無強勢時だけ独立したF1/F2目標の補正を作る。まず長さ・ピッチを揃え、響きの補正だけ地域別に比較する。

- **[The reduction of unstressed high vowels in modern Greek](https://doi.org/10.1017/S0025100300002073)**（Dauer、JIPA 1980、[公開抜粋](https://www.cambridge.org/core/journals/journal-of-the-international-phonetic-association/article/abs/reduction-of-unstressed-high-vowels-in-modern-greek/72BA177B7C9FB8D210DE5BE8438A640E)）
  - 何がわかった：アテネ・テッサロニキの読み上げと自然発話で、無強勢 /i u/ の極端な短縮、無声化、脱落を、関連する段階として分析。音の環境と強勢音節との位置関係が重要で、早口なら一律に消えるとはいえない。公開抜粋のみ、人数・閾値未確認。
  - ラボで試す：同じ語の無強勢 /i u/ を短縮する版とその短縮区間を無声化する版を分け、隣接子音と強勢位置別の最小対を聴取する。消失は最初から既定値としない。

## 現代ヘブライ語：語強勢の長さと文末境界、話者別母音

- **[The acoustic correlates of lexical stress in Israeli Hebrew](https://doi.org/10.1016/j.wocn.2016.01.003)**（Silber-Varod・Sagi・Amir、Journal of Phonetics 2016、[公開要旨](https://www.sciencedirect.com/science/article/abs/pii/S0095447016000048)）
  - 何がわかった：語強勢だけ異なる34最小対を文中に配置し、男女各15人、計2,040発話を測定。回帰モデルで説明された分散80%のうち全分散に対して母音長77%、強度・F0各1.5%と報告された。産出測定であり、この割合が知覚での重みという意味ではない。要旨確認。
  - ラボで試す：F0・強度を固定して強勢に伴う母音長のみを変え、語末強勢と次末強勢の母語話者による最小対識別を測る。

- **[Word stress at utterance-final position: An acoustic study on Hebrew read sentences](https://doi.org/10.1163/18776930-01401002)**（Silber-Varod・Amir、Brill’s Journal of Afroasiatic Languages and Linguistics 2022、[研究機関要旨](https://cris.iucc.ac.il/en/publications/word-stress-at-utterance-final-position-an-acoustic-study-on-hebr/)）
  - 何がわかった：強勢の位置だけが異なる2音節語を使った52文の文末位置で、強勢母音が長く、発話末のF0低下は語末強勢・次末強勢の両方で同程度だった。要旨のみ、話者数と知覚効果未確認。
  - ラボで試す：語強勢による長さと文末のF0境界を別のコンパイル規則にし、強勢位置が同じ語を文中・文末に置いた比較を作る。文末下降を語強勢移動と同一視しない。

- **[The Hebrew vowel system: raw and normalized acoustic data](https://doi.org/10.1177/00238309000430030401)**（Most・Amir・Tobin、Language and Speech 2000、[公開要旨](https://pubmed.ncbi.nlm.nih.gov/11216297/)）
  - 何がわかった：成人男女と男女児計90人の5母音（/i e a o u/）を文中無意味語で録音。F2/F1の比は母音の区別に有用だが、年齢・性別をまたぐとカテゴリーが重なった。聴覚尺度Barkへの変換で話者間差が減り母音間差が増えた。要旨確認、聞き取りや好みの評価ではない。
  - ラボで試す：異なる話者の声色を学んでも5母音の目標が重ならないか、Hzによる比とBark尺度で別々に検査する。声色の小型化・かわいさと音素識別を混同しない。

## ルーマニア語：強勢中央母音と語末口蓋化

- **[An Acoustic Study of Romanian Stressed Vowels with Special Reference to Mid Central [ɨ] and [ə]](https://doi.org/10.3390/languages10010012)**（Recasens・Sánchez-Miret、Languages 2025、[公開本文](https://www.mdpi.com/2226-471x/10/1/12)）
  - 何がわかった：6話者の7強勢母音を子音環境別、実在語・無意味語別に測定。中央母音 [ɨ] と [ə] はF1の重なりがほぼなく、[ɨ] は短くF2変動が大きい。[ə] は中母音並みの長さ。自然発話で同等の分離が保たれるとは限らない。
  - ラボで試す：中央母音を単一の曖昧母音に統合せず、長さ・F0・共鳴の他成分を固定しF1の2目標のみ変えた最小対を作る。ルーマニア語母語話者に聞き分けを試す。

- **[Palatalization in Romanian—Acoustic properties and perception](https://doi.org/10.1016/j.wocn.2011.08.001)**（Spinu・Vogel・Bunnell、Journal of Phonetics 2012、[著者稿公開ページ](https://academicworks.cuny.edu/kb_pubs/162/)）
  - 何がわかった：母語31話者の4調音位置の摩擦音を分析、その刺激を聴取した研究。非口蓋化・口蓋化の音響差と知覚差は唇音・舌背音で舌端系より大きかった。要旨確認、聴取人数未確認。摩擦音の結果であり閉鎖音すべてに一般化しない。
  - ラボで試す：語末の綴字 -i に対する口蓋化規則を明示し、摩擦音の調音位置別に同一の調音補正量と個別補正量を比較する。独立した母音 /i/ が必ず鳴る設計は対照に限定する。

- **[Investigating the status of a rare cross-linguistic contrast: The case of Romanian palatalized postalveolars](https://doi.org/10.1121/1.5024350)**（Spinu、JASA 2018、[公開要旨](https://pubmed.ncbi.nlm.nih.gov/29604669/)）
  - 何がわかった：後部歯茎摩擦音の口蓋化対立を産出31人、別の聴取31人で調査。27人の産出で音響的分離を確認、聴取は中程度の感度。完全な同音化とも完全な識別ともいえない。要旨確認。
  - ラボで試す：/ʃ/ と /ʃʲ/ の出し分けを保持し、合成音でどの程度識別できるかを母語話者に試す。全般ASRが同じ綴りを返すことだけで対立規則を削除しない。

### フィンランド語：長短・語頭モーラと声の高さ（2026-12-28）

- **[On durational correlates of word stress in Finnish](https://doi.org/10.1016/S0095-4470(03)00005-6)**（Suomi・Ylitalo、Journal of Phonetics 2004、[公開要旨・導入](https://www.sciencedirect.com/science/article/abs/pii/S0095447003000056)）
  - 何がわかった：語頭2モーラの区間が長くなる傾向。CV.CVの第2母音は無強勢でも第2モーラなら長く、CVV.CV等では短い。第2モーラが子音なら有声子音のみ長くなる。本文全体は未確認。
  - ラボで何を一つ試す：フィンランド語のCV.CV対CVV.CVで、母音の長短指定を保持したまま第2母音の位置依存時間規則だけON/OFF。強勢を一律に母音延長へ写さず、聞き分けを確認。

- **[Real-Time Correlates of Phonological Quantity Reveal Unity of Tonal and Non-Tonal Languages](https://doi.org/10.1371/journal.pone.0012603)**（Järvikivi・Vainio・Aalto、PLOS ONE 2010、[公開本文・Audio S1–S4](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0012603)）
  - 何がわかった：ヘルシンキ大の学生19人の長短判定と30人の語彙判断で、第1母音の時間だけでなく下降F0が長母音の判定・語認識を助けた。第2母音が長いと第1母音が長いとの判定は減少。実験音声の再合成、母音長が中心。
  - ラボで何を一つ試す：sika/siikaの母音時間と声質を固定し、第1母音のF0を平坦対下降にして聞き分ける。声の個性や自然さの点数とは別の実験。

- **[The perception of phonological quantity based on durational cues by native speakers, second-language users and nonspeakers of Finnish](https://doi.org/10.1177/00238309050480030401)**（Ylinen・Shestakova・Alku・Huotilainen、Language and Speech 2005、[公開要旨](https://pubmed.ncbi.nlm.nih.gov/16416940/)）
  - 何がわかった：フィンランド語母語話者・ロシア語母語のL2話者・非話者の比較で、音の長さだけを手掛かりとした音韻境界効果は母語話者で確認され、長期接触のL2話者の一部も長短のカテゴリーを獲得。人数・細部は本文未確認。
  - ラボで何を一つ試す：母音長だけを段階変更した音の判定を母語話者と非母語話者に別集計し、ASRや学習者の聞こえを母語者の境界と混同しない。

### チェコ語：母音長の響きと ř の振動・発声（2026-12-28）

- **[Spectrum as a perceptual cue to vowel length in Czech, a quantity language](https://doi.org/10.1121/1.5128223)**（Podlipský・Chládková・Šimáčková、JASA 2019、[公開要旨](https://pubmed.ncbi.nlm.nih.gov/31671996/)）
  - 何がわかった：チェコ語の2地域で母音長の知覚に時間だけでなくスペクトルも効き、高母音以外でも効果。ボヘミア側の聞き手はモラヴィア側より概してスペクトル依存度が高い。人数・詳細は本文未確認。
  - ラボで何を一つ試す：母音の長短時間を固定し、/ɪ/–/iː/ のF1/F2差だけON/OFF。地域別母語者の長短判断を測る。

- **[Czech trills revisited: An ultrasound EGG and acoustic study](https://doi.org/10.1017/S0025100313000339)**（Howson・Komova・Gick、JIPA 2014、[公開要旨](https://www.cambridge.org/core/journals/journal-of-the-international-phonetic-association/article/abs/czech-trills-revisited-an-ultrasound-egg-and-acoustic-study/9363B9EC12EBF0D2B1515C38E402D40A)）
  - 何がわかった：超音波・EGG・音響で /r/ と /ř/ の違いを調べ、舌の高さより声帯の開きが頑健な手掛かりと示唆。本文・人数は未確認。
  - ラボで何を一つ試す：巻き舌の断続と共鳴を固定し、声帯開放に相当する息／周期成分の比だけ変え、/r/ 対 /r̝/ の識別を確認。

- **[On Some Quantitative Properties of Czech ř in Newsreading](https://doi.org/10.1159/000359960)**（Pavlík、Phonetica 2014、[公開要旨](https://www.degruyterbrill.com/document/doi/10.1159/000359960/html)）
  - 何がわかった：ニュース朗読での ř は舌接触1回が最頻で、多回接触は極めて稀。連続発話の結果であり、会話や単独音節への一般化・人数は本文未確認。
  - ラボで何を一つ試す：摩擦区間と総時間を維持した ř の接触回数を1対3にして、語内位置別の自然さと音素識別を別々に聞く。

### ウクライナ語：中舌母音・強勢と響きの時間変化（2026-12-28）

- **[High Central Vowels in Polish, Ukrainian and Russian](https://doi.org/10.1017/S0025100325000040)**（Cavar・Rudman・Nagaraj・Peters、JIPA 2025、[公開本文・音声例](https://www.cambridge.org/core/journals/journal-of-the-international-phonetic-association/article/high-central-vowels-in-polish-ukrainian-and-russian/9906E40A78422064BBD804C0C735043E)）
  - 何がわかった：3言語計28人の超音波調音分析で、高中舌寄りの対応母音はポーランド語で前方、ロシア語で後方、ウクライナ語でその中間かつ個人差が大きかった。英語との二言語使用者であり、音響の統計検証には制約。
  - ラボで何を一つ試す：同じ音素記号から作る /ɨ/ 相当母音の舌背位置（またはF2目標）のみ言語別に変え、母語者の母音識別・訛りを比較。F2の実測値はこの調音研究から捏造しない。

- **[An Acoustic Study of Vowel Undershoot in a System with Several Degrees of Prominence](https://doi.org/10.21437/Interspeech.2019-1806)**（Mołczanow・B. Łukaszewicz・A. Łukaszewicz、Interspeech 2019、[公開要旨](https://www.isca-archive.org/interspeech_2019/moczanow19_interspeech.html)）
  - 何がわかった：ウクライナ語母語者4人の予備研究では、全データ統合時に短縮とF1目標未到達が強く関連したが、位置・話者別では主強勢とリズム強勢位置に相関が見られなかった。
  - ラボで何を一つ試す：母音短縮は維持し、強勢位置でF1目標の保持だけON/OFF。非強勢の短縮を全母音・全位置への一律中央化にしない。

- **[Word-final rhythmic prominence in Ukrainian](https://doi.org/10.21437/SpeechProsody.2024-58)**（B. Łukaszewicz・Mołczanow、Speech Prosody 2024、[公開要旨](https://www.isca-archive.org/speechprosody_2024/lukaszewicz24_speechprosody.html)・[本文PDF](https://www.isca-archive.org/speechprosody_2024/lukaszewicz24_speechprosody.pdf)）
  - 何がわかった：3音節語の語末を音素条件を揃えて比較すると、語境界による延長とは独立にリズム強勢による母音延長を確認。第1音節が語彙強勢の語内でも同じ種類の第3母音は第2母音より長い。人数等は本文の該当部分未確認。
  - ラボで何を一つ試す：三音節語の主強勢・句末条件は固定し、語末副強勢の時間係数だけON/OFF。語境界とリズムの規則を別々に評価。

### タガログ語：声門閉鎖と句境界・強勢の時間配分（2026-12-28）

- **[The realization of prosodically-conditioned segmental alternations in Tagalog](https://doi.org/10.21437/SpeechProsody.2026-171)**（Farinella、Speech Prosody 2026、[公開本文](https://www.isca-archive.org/speechprosody_2026/farinella26_speechprosody.pdf)）
  - 何がわかった：母語話者10人中4人の予備解析、2,170母音。文末では語末声門閉鎖の有無による声質差が大きく、文中でも小差が残る。後舌母音の開きは同じ境界規則では説明できず変動する。完全な削除・一律の母音低化は支持されない。
  - ラボで何を一つ試す：語末 /ʔ/ について同じ母音長とF0のまま句中・句末の閉鎖前声質規則だけ切替え、H1*-H2*とHNRを補助に母語者の対立識別を確認。

- **[Accentual phrases in Tagalog intonation and their loose relation to word prosody](https://doi.org/10.3765/plsa.v10i1.5966)**（Farinella・Jun、PLSA 2025、[公開要旨](https://journals.linguisticsociety.org/proceedings/index.php/PLSA/article/view/5966)）
  - 何がわかった：語より大きい三階層の韻律句を提案。句頭の音調は語の強勢音節に揃う場合と、無強勢の句頭音節に揃う場合がある。予備分析で人数・本文未確認。
  - ラボで何を一つ試す：同一語列の強勢・音素・時間を固定し、句頭F0目標の位置だけ句頭音節対強勢音節に切替え、聞き分けと自然さを分けて評価。

- **[Some Remarks on Tagalog Accents: Physical Accents vs. Psychological Accents](https://doi.org/10.20495/tak.15.1_79)**（Moriguchi、東南アジア研究 1977、[公開要旨](https://www.jstage.jst.go.jp/article/tak/15/1/15_KJ00000133218/_article/-char/en)）
  - 何がわかった：音高・振幅・時間を測った古い研究では、強勢の長さの印象は強勢音節自体の延長でなく直前音節の短縮でも生じると報告。人数・実験詳細は未確認で、現代の韻律分析と同一視しない。
  - ラボで何を一つ試す：同じ語の音高・振幅を固定し、直前音節の時間だけ短くした版と無変更版を聴き比べ、強勢位置の判定が変わるか調べる。

### ハンガリー語：強勢と長短の分離・母音調和の例外（2026-12-28）

- **[Acoustic properties of prominence in Hungarian and the Functional Load Hypothesis](https://doi.org/10.1075/atoh.14.11vog)**（Vogel・Athanasopoulou・Pincus、Approaches to Hungarian 14、2015、[公開要旨](https://www.benjamins.com/catalog/atoh.14.11vog)）
  - 何がわかった：母音長が意味を区別するハンガリー語のコーパスでは、強勢と焦点を示す主な音響特徴はいずれもF0だが、その現れ方は異なる。一方、母音長対立も残る。人数・本文未確認。
  - ラボで何を一つ試す：短母音と長母音の時間を固定し、語頭強勢のF0目標だけON/OFF。語彙の長短識別を損なわず強勢が聞こえるかを母語者で確認。

- **[Mondathangsúlyos és hangsúlytalan helyzetű magánhangzók néhány artikulációs és akusztikai jellemzője a magyarban](https://doi.org/10.15775/Beszkut.2018.85-109)**（Markó・Bartók・Gráczi・Deme・Csapó、Beszédkutatás 2018、[公開要旨](https://ojs.mtak.hu/index.php/beszkut/article/view/1010)）
  - 何がわかった：強調された /ɒ i/ は長くなったが /u/ は有意差なし。声門開放率（OQ）の強調による変化は男女・母音で異なり、全母音に同じ声質変化を当てはめられない。人数・本文未確認。
  - ラボで何を一つ試す：同じ声・同じF0と長さで、/ɒ/ の強調時の開放率規則だけON/OFF。強勢と声質の聞こえを別々に確認し、方向・値は実測から定める。

- **[Stochastic phonological knowledge: the case of Hungarian vowel harmony](https://doi.org/10.1017/S0952675706000765)**（Hayes・Cziráky Londe、Phonology 2006、[公開要旨](https://www.cambridge.org/core/journals/phonology/article/abs/stochastic-phonological-knowledge-the-case-of-hungarian-vowel-harmony/52E4EE2D969BC9777EB511550F0771FE)）
  - 何がわかった：後舌母音の後に中立母音がある語幹の接尾辞は語ごとに前舌・後舌・揺れがあるが、中立母音の数と最後の母音の高さに関係する傾向を母語者の新語試験でも確認。音響・音声合成研究ではなく語形規則の研究。人数・本文未確認。
  - ラボで何を一つ試す：接尾辞を生成する場合、例外の語彙表と透明な選択規則を分け、未知語で母語者評価する。既に綴りが与えられたTTSで母音調和を根拠に文字を書き換えない。

### スウェーデン語：母音の長短・声道の動き・語アクセント（2026-12-28）

- **[The acoustic characteristics of Swedish vowels](https://doi.org/10.1515/phon-2024-0011)**（Anna Persson、Phonetica 2024、[公開本文 §2–3](https://www.degruyterbrill.com/document/doi/10.1515/phon-2024-0011/html)、[SwehVd資料](https://osf.io/ruxnb/)）
  - 何がわかった：ストックホルム周辺の母語話者41人・7,529母音の最終分析。長短母音は長さだけでなくF1・F2も違い、/yː/ と [ʏ] ではF3を加えると分類上特に有用。長い [eː]・[oː] は母音内の響きの移動も明瞭だった。産出データの識別度であり聴取試験ではない。
  - ラボで何を一つ試す：/yː/ と [ʏ] のF1・F2・持続時間を固定した条件でF3の対立だけON/OFFし、母語者の聞き分けを測る。録音データを配布版へ取り込む必要はない。

- **[Exploring Multidimensionality: Acoustic and Articulatory Correlates of Swedish Word Accents](https://doi.org/10.21437/Interspeech.2017-1502)**（Svensson Lundmark・Ambrazaitis・Ewald、Interspeech 2017、[公開要旨](https://www.isca-archive.org/interspeech_2017/lundmark17_interspeech.html)）
  - 何がわかった：南部スウェーデン語の14人の音響・調音実験（舌運動の予備2人）。語アクセント2では強勢直後の子音が長く、アクセント1ではきしみ声が強かった。舌の母音目標に達する時刻もアクセント2の方が早い。南部方言の結果で、聴取への寄与は未確定。
  - ラボで何を一つ試す：音高の形と子音長を固定し、アクセント別の声門パルス規則だけON/OFFして聞き分けと声質の好みを分けて検証する。

- **[Segmental durations as a correlate of Swedish word accents: Evidence from Stockholm and Scania Swedish](https://journals.lub.lu.se/LWPL/en/article/view/23267)**（Ambrazaitis・Tronnier、Fonetik 2021、[公開要旨](https://journals.lub.lu.se/LWPL/en/article/view/23267)）
  - 何がわかった：24人、2地域の発話で焦点と句末位置を統制。アクセント2の強勢母音と直後の子音が、アクセント1より長かった。2方言で共通する産出上の傾向で、要旨のみ確認。
  - ラボで何を一つ試す：同じ語のF0曲線を固定し、強勢母音・直後子音のアクセント別時間配分だけ切替え、対立の識別率と自然さを別に測る。

### マレー語：語強勢の検証・方言別母音・舌形状（2026-12-28）

- **[How Words can be Misleading: A Study of Syllable Timing and ‘Stress’ in Malay](https://thelinguistics-journal.com/articles/2008-v3-n2-a05/)**（Mohd Don・Knowles・Yong、The Linguistics Journal 2008、公開要旨）
  - 何がわかった：母語話者女性2人の孤立111語では語末から2番目の強勢に見えたが、より広い文脈を含めるとその解釈が崩れ、著者らは語強勢なしと結論。少人数で本文は未確認。他のマレー諸変種まで一律に外挿しない。
  - ラボで何を一つ試す：孤立語だけでなく句中・句末の同一語を用意し、語単位の固定強勢規則だけON/OFF。句の自然さと単語の聞き取りを別に評価する。

- **[Formant Characteristics of Malay Vowels of Perlis, Kelantan and Terengganu](https://doi.org/10.32890/jict2019.18.4.11)**（Jamil・Ramli・Ardi、JICT 2019、[公開要旨](https://e-journal.uum.edu.my/index.php/jict/article/view/12324)）
  - 何がわかった：3地域の男女の自然会話から8母音についてF1–F4を測定。KelantanとTerengganuのF1–F2配置は似て広がり、Perlisでは狭い領域に集中した。人数・本文未確認、識別聴取試験ではない。
  - ラボで何を一つ試す：話者とF0・時間を固定し、方言別の母音F1–F2目標表だけ交換。母語者の方言らしさ・音素識別を比較し、単なる声の高さの差と区別。

- **[A magnetic resonance imaging study on the articulatory and acoustic speech parameters of Malay vowels](https://doi.org/10.1186/1475-925X-13-103)**（Zourmandほか、BioMedical Engineering Online 2014、[公開本文・舌形状図](https://pmc.ncbi.nlm.nih.gov/articles/PMC4115483/)）
  - 何がわかった：男女各1人の6持続母音の矢状断MRIで舌と唇を計測。著者定義の舌体狭窄位置指標はF1と正、舌先狭窄位置指標はF2と負の相関。別室での5秒持続音を分析しており、少人数・実会話とは異なる。
  - ラボで何を一つ試す：同じ音源で舌体に対応する声道狭窄位置を一つ動かし、F1の応答を可視化。論文の測定指標とモデル座標の対応を先に明示し、自然発声の一般則と即断しない。

### ノルウェー語：語アクセントの時刻と焦点、発話・知覚の違い（2026-12-28）

- **[The Effect of Focus and Phrase Position on East Norwegian Lexical Tonal Accents](https://doi.org/10.1159/000453270)**（Kelly・Smiljanić、Phonetica 2017、[公開本文](https://scholarworks.aub.edu.lb/server/api/core/bitstreams/7acf6b00-b000-4f39-8f0c-121a5155f441/content)）
  - 何がわかった：トロンデラーグ方言の母語話者10人、実験1で600発話を予定し14発話を除外。両語アクセントの高→低の形は共通だが時刻が異なり、対比焦点ではアクセント2の山が遅くなる。句末では強勢母音が短く、最終母音が長くなる。産出の実験でありノルウェー語全方言へ一般化しない。
  - ラボで何を一つ試す：語アクセントのF0振幅・音素・長さを固定し、山谷の相対時刻だけ切り替えて方言母語者の語識別を確かめる。句末・焦点は別試験にする。

- **[Perception of the Lexical Accent Contrast in One Variety of East Norwegian](https://doi.org/10.1177/0023830917714014)**（Kelly・Smiljanić、Language and Speech 2018、[公開本文](https://scholarworks.aub.edu.lb/server/api/core/bitstreams/c780183e-77b2-4fb9-89b2-fc4bbbbfdd58/content)）
  - 何がわかった：同方言の聴取者24人中21人を分析、F0操作37種類。低点の時刻単独よりも初期の高点の時刻と下降開始の時刻の寄与が大きかった。低点の高さとの交互作用もある。主に1語の録音を変形した語識別であり音質・好みの試験ではない。
  - ラボで何を一つ試す：同じ合成語で高点時刻だけ6段階変化させ、語識別曲線をとる。谷の時刻・高さの検証と分け、発声規則に採る前に聴取で確かめる。

- **[Quantitative Modeling of Norwegian Tonal Accents in Different Focus Conditions](https://www.isca-archive.org/speechprosody_2010/mixdorff10_speechprosody.html)**（Mixdorff・Andreeva・Koreman、Speech Prosody 2010、[公開本文](https://www.isca-archive.org/speechprosody_2010/mixdorff10_speechprosody.pdf)）
  - 何がわかった：都市東部ノルウェー語8人の2最小対を含む読み上げを藤崎モデルで近似し、語アクセント・焦点に応じてアクセント指令時刻と振幅が変化。ほとんどの話者は正の指令だけで近似できた。発話F0のモデル化で、知覚評価やTTS全体の検証ではない。
  - ラボで何を一つ試す：語アクセントと句のF0変化を別の読める指令表に置き、句アクセントの振幅だけ変更して試聴。発音・声質と混ぜず、最小対と焦点の聞き分けを別記録する。

### 広東語：六声の終盤・疑問文・入声音節の時間長（2026-12-28）

- **[Perceptual correlates of Cantonese tones](https://doi.org/10.1016/j.wocn.2005.10.003)**（Khouw・Ciocca、Journal of Phonetics 2007、[出版社資料](https://www.sciencedirect.com/science/article/pii/S0095447005000586)）
  - 何がわかった：24語の六声最小対を10話者が読み、専門10人・非専門20人が語を識別。母音を8区間に分けたうち第6–7区間のF0変化が曲線声調の識別に強く関係、平坦3声は平均F0が区別に寄与。孤立CV語であり連続発話・合成評価ではない。
  - ラボで何を一つ試す：声質・音素長・平均F0を固定して母音後半の傾きだけ変え、六声の混同行列を測る。高上昇と低上昇の区別を別に見る。

- **[Effect of intonation on Cantonese lexical tones](https://doi.org/10.1121/1.2363927)**（Ma・Ciocca・Whitehill、JASA 2006、[公開本文](https://hub.hku.hk/bitstream/10722/45327/1/121210.pdf?accept=1)）
  - 何がわかった：母語20話者の産出と、うち男女各1人の録音に対する母語12人の知覚。疑問文末では六声すべて上昇し、33・21・23・22が25（高上昇）にしばしば誤認された。前後文脈は識別を助けるが誤認を解消し切れなかった。
  - ラボで何を一つ試す：日本語用疑問符上昇を声調言語へそのまま移さず、広東語の同一声調について文末上昇規則だけON/OFF。疑問の認識と音節の声調識別を別に記録し比較する。

- **[Mapping Out the Acoustic Predictors for the Perceived Accentedness and Comprehensibility of Cantonese Checked Syllables](https://doi.org/10.3390/app162110607)**（Pan・Yang・Zou・Han、Applied Sciences 2026-10-27、[公開本文](https://www.mdpi.com/2076-3417/16/21/10607)）
  - 何がわかった：普通話優勢の学習者40人・母語対照40人、香港の母語聴取者32人が学習者の数字4種160録音を評定。多重比較補正後に有意だったのは母音長のみで、luk6は長いほど評定低下、baat3は逆。cat1・sap6では有意な指標なし。相関研究、文字提示あり、実際の聞き取り正答率ではない。
  - ラボで何を一つ試す：末子音を固定したままluk6・baat3の母音長だけ個別に掃引し、母語者の聞き取りと話者らしさを分けて評定。全入声音節の一律短縮を避ける。

### デンマーク語：stød（声の締まり）を音節と同期させる

- **[Stød Timing and Domain in Danish](https://doi.org/10.3390/languages7010050)（Peña、2022）**｜何がわかった：コペンハーゲン周辺の母語話者9名、単音節の文中読み1872トークンから1212採用（stød 1014）。高めのF0は音節の母音開始、声帯の不規則振動・低F0を伴う後半は母音と後続共鳴子音を合わせた区間の中央付近に同期。明瞭な境界の取れない発話等を除外した発声研究で、聴取実験ではない。
  - ラボで何を一つ試す：音素単独の固定パラメータにせず、音節の共鳴区間の中央に締まりの開始を置く案と、子音境界へ固定する案を同じ音高・長さで比較。母語話者のstød有無判定を採る。
- **[Stød and Length in Standard Danish: Experiments in Laboratory Phonology](https://www.internationalphoneticassociation.org/icphs-proceedings/ICPhS2003/papers/p15_0455.pdf)（Grønnum・Basbøll、2003）**｜何がわかった：5話者の20語をstødを使う81人が聴取。聞こえるstødの開始位置を指定する課題では5語が偶然水準、残る15語は母音開始側に偏り、音響上の二段階を耳がそのまま区切っていない。2003年のコペンハーゲン語資料、本文確認。
  - ラボで何を一つ試す：発声の開始点測定と、母語話者が語を区別できるかの試験を別にする。jitterの開始時刻だけを正解指標にしない。
- **[What’s in a name? An investigation of first and second language speakers’ productions of Danish stød prosody using forms of the word navn ‘name’](https://journals.lub.lu.se/LWPL/en/article/view/30315)（Berthelsen、2026-06-10）**｜何がわかった：初級語navnの2語形を用いた小規模L1/L2発声比較で、学習者にも母語話者に似たstødの有無双方が現れ、長さ・F0・強度・HNRの使い方は一様でない。公開要旨確認、人数・個別効果量未確認。
  - ラボで何を一つ試す：同じ語のstødあり／なしについて声の締まりだけ切り替え、単に音が低いかではなく語形を区別できるかをデンマーク語母語話者に問う。

### ジャワ語：破裂音の後の母音と息・響きの連動

- **[Acoustic Correlates of the Javanese Light vs. Heavy Distinction: A Large-Scale Corpus Study](https://www.internationalphoneticassociation.org/icphs-proceedings/ICPhS2023/full_papers/1004.pdf)（Xu・Wilson、ICPhS 2023）**｜何がわかった：ジョグジャカルタのNgoko、185,000発話超・1,000人超のコーパスから語頭破裂音と後続母音を36,000トークン超分析。軽・重系列とも主に無声だが、重系列の後で母音のH1*-H2*が大きく、F1が低くF2が高い。声帯振動の有無と声門開度は分離し得る。本文確認、聴取評価ではない。
  - ラボで何を一つ試す：p/b、t/d、k/gの閉鎖振動を単純切替せず、後続母音の息量を独立トグルし、次にF1/F2の文脈変化とVOTを別々に比較。方言・母音条件を固定する。
- **[The role of larynx height in the Javanese tense ~ lax stop contrast](https://doi.org/10.1075/la.167.03bru)（Brunelle、2010）**｜何がわかった：2名の喉頭内視鏡映像（1994年収録）の再解析で弛緩系列の喉頭下降を観察。単純な有声／無声に還元できない調音仮説。出版社要旨確認、少人数で一般化不可。
  - ラボで何を一つ試す：同じ息・F0のまま、重系列後の母音の共鳴周波数だけを変更してどの程度聞こえ方が変わるか確認。
- **[The intonation of Banyumas Javanese](https://sprosig.org/sp2006/contents/papers/PS7-19_0208.pdf)（Stoel、2006）**｜何がわかった：Banyumas方言1話者、約350問答と即興物語。語アクセントではなく句境界音調で焦点終端の上昇下降／下降上昇を記述する提案。既存の語強勢分析に異論があり、全方言の確定則ではない。本文確認。
  - ラボで何を一つ試す：同一文で語ごとの強勢を固定せず、焦点句の境界曲線だけを移動する聴き比べ。Banyumas母語話者による焦点の同定で評価。

### ネパール語：有声・有気の4系列と鼻母音

- **[Nepali](https://doi.org/10.1017/S0025100309990181)（Khatiwada、2009）**｜何がわかった：東部標準語の主話者1名と母音測定5名（男性）のIPA記述。口母音6種と鼻母音5種（/o/に音韻的鼻母音対立なし）、正書法の長短/i u/は通常発音では対立しない。母音開始の息・F0は先行有気音でも変わる。本文、原典の音声付録あり（未試聴）。
  - ラボで何を一つ試す：鼻母音と鼻子音近傍の一時的鼻化を別の制御にして、同一母音の鼻腔結合ON/OFFの最小対を評価。
- **[Realization and representation of Nepali laryngeal contrasts: Voiced aspirates and laryngeal realism](https://www.sciencedirect.com/science/article/abs/pii/S0095447018300597)（Schwarz・Sonderegger・Goad、2019）**｜何がわかった：インド・シッキムのネパール語の4系列の破裂音を、語頭・母音間、速度条件で音響分析。有声有気音では声帯振動と開度の特徴を独立記述する必要があり、母音間の振動維持では有声性が優勢。公開本文抜粋確認、人数・効果量未確認。
  - ラボで何を一つ試す：閉鎖中の周期成分、破裂後の息、母音冒頭の息を独立させた4系列を、速さ固定で比較。
- **[The learnability of the Nepali four way stop-voicing contrast: Three categories are learnable despite hypo-articulation, but the fourth is adrift](https://www.internationalphoneticassociation.org/icphs-proceedings/ICPhS2019/papers/ICPhS_1218.pdf)（Benders・Demuth、2019）**｜何がわかった：シドニー在住ネパール語母語の母親16名の乳幼児向け発話935トークン、軟口蓋4音各1語。破裂前後の振動時刻だけを使う判別分析では3系列89%以上、有声有気/gʱ/は1%。GMMも4系列を分離できず。計算モデルであって乳児の実測聴取ではない。
  - ラボで何を一つ試す：MIMIに破裂前後時間のみを与えた推定と、後続母音の息・F0を加える推定を同じ保持音源で比較し、未知分類を明記。

### シンハラ語：長短母音・鼻音化・強勢を独立させる

- **[Japanese listeners' perception of phonemic vowel length distinction in Sinhala](https://pubs.aip.org/asa/jasa/article/158/4_Supplement/A407/3391007/Japanese-listeners-perception-of-phonemic-vowel)（Goonetilleke・Wilson、2025、ASA会議要旨）**｜何がわかった：シンハラ語話者12名、48語（6母音×4長短対）、576サンプルの単語読みで長母音は短母音の約2.4–2.8倍。日本語聞き手の識別成績および/æ/の困難さは確認できた要旨抜粋では仮説の段階。原典の会議要旨のみ、全文未確認。
  - ラボで何を一つ試す：同じ声・母音・文脈で長短比2.2/2.5/2.8を比較し、シンハラ語母語話者の長短同定で測る。日本語話者だけで最適化しない。
- **[A Phonetic and Phonological Approach to Stress in Sinhala Verbs](https://www.linguistics.ucsb.edu/sites/default/files/sitefiles/research/papers/17/Nash_vol17.pdf)（Nash、Santa Barbara Papers in Linguistics 17）**｜何がわかった：動詞の音響分析で強勢に強度と時間の組合せが関連し、語頭と重音節に強勢を置く傾向を記述。特定話者・速度の実測例で非終端開音節の母音89.7 ms、重子音前55.6 ms。本文確認、一般的な規範値ではない。
  - ラボで何を一つ試す：F0を固定し、重子音前の母音長だけ変えた対を生成。語の意味を変える長短母音と強勢に伴う長さ変更を混同しない。
- **[When No Speech Norms Exist: Observations From Sinhala](https://doi.org/10.1044/2024_AJSLP-23-00359)（Hettiarachchiほか、2024）**｜何がわかった：3地域の定型発達の3～6歳児102名の絵カード発話。前鼻音化破裂音が鼻音成分を失うなど、英語の基準では拾いにくい年齢依存の発音過程を観察。公開要旨確認、成人声・kawaiiの評価ではない。
  - ラボで何を一つ試す：前鼻音化破裂音の鼻閉鎖区間だけ短縮したMIMI最小対を持ち、成人規則の認識ミスと発達的変異を別々に扱う。

### グジャラート語：息の量だけでなく、どこで息が混ざるか

- **[The phonetics of contrastive phonation in Gujarati](https://www.sciencedirect.com/science/article/abs/pii/S0095447012000514)（Khan、2012）**｜何がわかった：母語話者10名（男性3、女性7）の文中の通常声／息漏れ母音を9時点で測定。倍音間の強度比は母音全体で区別に役立つ一方、雑音関連の4指標が明確に区別するのは母音中央付近。公開要旨・本文抜粋確認、聴取評価ではない。
  - ラボで何を一つ試す：同じ母音・音高・長さで周期成分の傾きを固定し、息の非周期成分を中央集中／一定の2条件に変えて聴く。
- **[Contrastive breathiness across consonants and vowels: A comparative study of Gujarati and White Hmong](https://doi.org/10.1017/S0025100312000047)（Esposito・Khan、2012）**｜何がわかった：グジャラート語と白モン語の音響・声帯接触測定で、子音に属する息漏れは母音由来より早く強く現れる共通傾向。公開要旨確認、人数・効果量未確認。別言語同士の絶対量の一致を意味しない。
  - ラボで何を一つ試す：子音直後の息と母音自体の息を別の時間包絡として記述し、息の最大位置だけ冒頭／中央に動かす。
- **[Distinguishing breathy consonants and vowels in Gujarati](https://doi.org/10.1515/jsall-2019-2011)（Esposito・Khan・Berkson・Nelson、2019）**｜何がわかった：通常声・息漏れ母音・有声有気子音の3語を自由分類、AX弁別、絵による同定で評価。強い息は知覚されても、子音と母音のどちらに属するかが混同され、弱い息漏れ母音は通常声にも聞こえた。産出3系列を再現しても知覚3系列は保証されない。公開要旨確認、人数未確認。
  - ラボで何を一つ試す：母語話者による3択の語同定と息の強さ評定を分離し、MIMIの音響分類だけで音素を確定しない。

### カンナダ語：舌の反り、閉鎖時間と隣接母音の聞こえを分ける

- **[An MRI-based articulatory analysis of the Kannada dental-retroflex contrast](https://doi.org/10.1017/S0025100323000221)（Kochetovほか、オンライン2023・冊子2024）**｜何がわかった：女性2名、23子音×5母音文脈の無意味語、静止MRI。非摩擦音の反り舌は舌先が後方へ動くが舌の後部まで一律に後退するわけではない。/ʂ/は別の舌配置。本文・付録案内確認、持続姿勢であり自然会話や全話者の一般値ではない。
  - ラボで何を一つ試す：舌先位置によるF3の変化と舌全体の後退による母音変化を独立化し、同じ母音で反り舌のあり／なしを比較。
- **[Length in Kannada alveolar and retroflex laterals: A preliminary acoustic study](https://www2.ninjal.ac.jp/past-projects/phonology/GemConHP_Kochetov.pdf)（Kochetov、GemCon 2015）**｜何がわかった：男性10名中9名を分析。歯茎側音/l/・/lː/の平均82・182ms、反り舌/ɭ/・/ɭː/は57・160ms。長短比2.22・2.81。先行母音の短縮は9人中5人にみられたが統計的に一律とはいえない。会議資料本文確認、発声計測。
  - ラボで何を一つ試す：長子音倍率を一律2倍に固定せず、側音2種類の長短対を別に持つ。まず子音長だけ変更し、先行母音は固定。
- **[Effect of Vowel Context on the Recognition of Initial Consonants in Kannada](https://doi.org/10.7874/jao.2017.00122)（Kalaiah・Bhat、2017）**｜何がわかった：12母語話者の840 CV発話を正常聴力の若年成人17名が14択で識別。/i/の後続条件が最も難しく、/ʈ t d/は母音間で21ポイント超の正答率差。/n m/などは差が小さい。本文確認、雑音のない単音節・選択肢あり。
  - ラボで何を一つ試す：MIMIの反り舌・歯音識別をCV5母音別の混同行列で評価し、特に/i u/で母音への遷移を改善する。平均ASR値だけでなく母語者の同定を分ける。

### ハウサ語：喉と口の動作の同期、下降調の時間制約

- **[Vertical larynx actions and intergestural timing stability in Hausa ejectives and implosives](https://doi.org/10.1515/phon-2023-0052)（Oh・Byrd・Goldstein・Narayanan、2024）**｜何がわかった：北部ナイジェリア出身の母語話者3名のリアルタイムMRI。放出音は肺気流による対音より大きな喉頭上下運動を示すが、入破音と通常の子音の違いは動きの大きさより口腔閉鎖との時間関係に現れる。本文確認、直接の気圧測定・聴取評価ではない。
  - ラボで何を一つ試す：/ɓ b/・/ɗ d/で閉鎖時間や母音を固定し、閉鎖中の喉頭動作に対応する周期成分の変化時刻だけをずらした規則表を比較。放出音と同一の規則にしない。
- **[The Effects of Duration and Sonority on Contour Tone Distribution—Typological Survey and Formal Analysis](https://linguistics.ucla.edu/general/dissertations/Zhang.2001.pdf)（Zhang、2001、博士論文 §4.2.2.3）**｜何がわかった：ハウサ語母語話者1名、阻害音終止CVOの17語×5回。高調97ms、低調87ms、下降調109msの母音長平均。別の各3語比較では下降幅がCVO 20Hz、長母音CVV 41Hz、母音長は107ms対247ms。本文確認、単一話者の語読みで一般値や知覚閾値ではない。
  - ラボで何を一つ試す：下降調を各音節の絶対Hz曲線で一律に生成せず、短母音＋阻害音終止と長母音の別規則を持つ。まず時間を固定した下降幅の比較を母語者の語同定で評価。

### ヨルバ語：高・中・低の声調は固定ピッチではない

- **[Downstep and high raising: interacting factors in Yoruba tone production](https://doi.org/10.1016/S0095-4470(02)00098-0)（Laniran・Clements、2003）**｜何がわかった：4話者の発声比較。高・低が交互に続くと高が段階的に低下する一方、低の直前では高を引き上げ、中調の帯域へ落ち込むのを抑える。全話者で高の再設定を観察し、遠い下降の先取りは一部話者のみ。本文確認。
  - ラボで何を一つ試す：H/M/Lの基本高さを固定し、下降の累積と再設定だけを切り替えた連続発話を母語者に聞き比べてもらう。
- **[CV Coarticulation in Yoruba - A Tonal Language](https://www.internationalphoneticassociation.org/icphs-proceedings/ICPhS2011/OnlineProceedings/RegularSession/Agwuele/Agwuele.pdf)（Agwuele・Sussman、2011）**｜何がわかった：成人男性母語話者5名、各72トークンの発声。主に中・低調を比較し、F2開始点の声調による変化は有意でなかった。/gb/の子音から母音への共鳴遷移は/b d g/と異なる。本文確認、高調全般への一般化不可。
  - ラボで何を一つ試す：同じCVで声調を変えてもF2の遷移規則を保つ対照を設け、/gb/は独立の遷移として確認。
- **[Perception of Syntagmatic Tone Intervals in Ìgbò and Yorùbá](https://doi.org/10.21437/TAL.2016-23)（Carter-Ényì・Carter-Ényì、2016）**｜何がわかった：ナイジェリアの参加者計1409名が2言語いずれかを評価、ヨルバ語405刺激・イボ語452刺激。2話者の発声の音高を半音刻みで操作した絵2択。上下方向の違いは変化幅のみの違いより明確に同定された。本文確認、ヨルバ語の音節内曲線は統制せず、人数は両言語合計。
  - ラボで何を一つ試す：語の音素・時間・響きを固定して、同方向の小幅／大幅な下降と上昇／下降の対を別に測る。声調の曲線形状を変える実験は別に行う。

### アムハラ語：放出音は一律に強い破裂音・短いVOTとは限らない

- **[Acoustic characteristics of ejectives in Amharic](https://doi.org/10.21437/Interspeech.2009-648)（Seid・Rajendran・Yegnanarayana、2009）**｜何がわかった：母語話者男性1名（34歳）の単語読み、各語12回中最初と最後を除外。放出音の閉鎖が長く、口の閉鎖解放から周期的な発声までの時間（VOT）が短い傾向。線形予測残差とゼロ周波数フィルタで境界を測定。本文確認、単一話者の結果。
  - ラボで何を一つ試す：MIMIで口の閉鎖解放と周期音の開始を別のイベントとして保存し、VOTだけを変えた対を評価。
- **[Revisiting glottalic production mechanisms: Evidence from phonological and non-phonological ejectives in real-time MRI](https://edoc.ub.uni-muenchen.de/36800/)（Price、2025、博士論文第3章）**｜何がわかった：ドイツ在住のアムハラ語母語話者11名（女性4名）、対象語271、分析2624音（両唇音除外）。/tʼ kʼ/では喉頭上昇を確認。先行研究とは逆にVOTが通常の無声破裂音より長く、単子音で＋8.47ms、長子音で＋15.13ms、語中では有意差なし。口の閉鎖時間には有意な差なし。本文・表3.5確認、MRI内発話で知覚評価ではない。
  - ラボで何を一つ試す：VOT短縮を放出音の必須規則とせず、同じ/t/と/k/の閉鎖長・母音を固定したVOT短／長の対を音素同定で比較。喉頭操作の検証は別に行う。
- **[Gemination in Amharic: Examination of the Duration of Amharic Consonants](https://ejol.aau.edu.et/index.php/EJOLL/article/view/1118)（Derib Ado Jekale、2017巻・ウェブ掲載2021）**｜何がわかった：母語話者3名の単語読み。長子音は短子音の約2倍になり得るが語末は語中より長い。長子音に限った有声・無声の長さの差は有意ではない。公開要旨確認、話者別の数値未確認。
  - ラボで何を一つ試す：長短の指定を音素列から消さず、まず同じ子音で語中と語末の長さを独立に変更して聴取評価。

### ビルマ語（ミャンマー語）：声調を音高・長さ・声質に分ける

- **[Myanmar text-to-speech system with rule-based tone synthesis](https://doi.org/10.1250/ast.32.174)（Win・Takara、2011）**｜何がわかった：5話者の180単音節で声調を分析し、音節中央のF0と長さを正規化して直線的な曲線で合成。母語話者3名の4択（各方式240刺激）は男性声95.8%（要旨95.6%と本文不一致）、女性声97.8%。原音100%、分析合成98.8%。本文確認、声調同定に限る。800超の録音由来半音節のケプストラムを保存する非ニューラル分析合成で、完全な調音規則による波形生成とは異なる。
  - ラボで何を一つ試す：声調以外の声色・音節を固定し、話者基準の相対F0と長さの規則を一変数ずつ変更。母語者の4択で誤りの組を確認。
- **[Perceptual Cues to Lexical Tone in Burmese](https://journals.linguisticsociety.org/proceedings/index.php/ExtendedAbs/article/download/557/468/618)（Gruber、2011、会議資料）**｜何がわかった：女性1名の2音節×3発声種類を基に、長さ3種×音高曲線12種の216再合成刺激＋自然音等24、母語話者10名の声調4択。きしむ声（creaky）は多くのF0・長さ条件で同じ声調と判断され、息漏れ声と通常声では主にF0・長さで区別。回帰では発声種類単独でも回答の46.9%を説明。本文確認、単一話者の録音加工で生合成とは異なる。
  - ラボで何を一つ試す：同じF0・音節時間に対して周期の不規則性だけを変更し、きしむ声が声調認識を動かすか聞き比べる。
- **[Tone and Intonation in Burmese](https://www.internationalphoneticassociation.org/icphs-proceedings/ICPhS2003/p15_1289.html)（Watkins、2003）**｜何がわかった：ラジオニュース読み約200音節のF0計測。文末の低→上昇イントネーションを含めると典型的な声調の音高パターンだけでは分類困難。公開要旨確認、話者数未確認、日常会話・聴取評価ではない。
  - ラボで何を一つ試す：語彙声調と文末の上昇を別レイヤーとし、同じ文を文中／文末に置いたときの声調同定を比較。

### カザフ語：母音調和の規則と、実際の響きの連続変化を分ける

- **[Kazakh](https://doi.org/10.1017/S0025100319000185)（McCollum・Chen、2020オンライン公開）**｜何がわかった：南東部出身の女性母語話者1名の発声と現地調査を基に、語内で前舌／後舌母音を揃える規則と、弱まりつつある円唇調和を記述。さらに271語・899音節の発声調査で、対象の後舌母音は後続音節ほどF2が上がり、長さは増加、強さ・最高F0・F1は低下した。本文確認、単一話者で強勢の一般則とは断定不可。原典に録音資料あり（未試聴）。
  - ラボで何を一つ試す：G2Pの調和の分類は保持し、同じ後舌母音のF2だけを語内位置で連続的に変える規則と固定規則を比較する。
- **[Modeling the gradient evolution and decay of harmony systems](https://doi.org/10.3765/amp.v3i0.3654)（McCollum、2016）**｜何がわかった：衰退しつつある円唇調和について、形態音韻の条件と時間に依存する共調音を明示式で組み合わせ、第2音節以降の丸めの程度を予測するモデルを提案。公開要旨確認、被験者数・誤差・式の係数は未確認。波形合成器の評価ではない。
  - ラボで何を一つ試す：第1音節の丸めから後続音節への影響をON/OFFではなく減衰量として保存し、母音の基礎値を固定して丸めの減衰だけを聴き比べる。
- **[Acceptability of the Kazakh Velar and Uvular Distribution](https://doi.org/10.3765/56cczh62)（Yawney、2026）**｜何がわかった：母語話者による無意味語の2つの容認度課題。語末の軟口蓋音／口蓋垂音では調音位置より有声・無声条件を優先する傾向、接辞付きの活用形では位置条件も重視された。公開要旨確認、人数・刺激数未確認。自然音声合成の聴取評価ではない。
  - ラボで何を一つ試す：語末／母音始まり接辞の境界で有声化を別規則にして、同一母音の/k q/と/g ɢ/など位置対立とは独立に評価する。借用語は例外集合で検証。

### 声質の聴取閾値：揺れ、息ノイズ、推定誤差を一緒くたにしない

- **[Integrated Software for Analysis and Synthesis of Voice Quality](https://pmc.ncbi.nlm.nih.gov/articles/PMC3719850/)（Kreiman・Antoñanzas-Barroso・Gerratt、2010）**｜何がわかった：逆フィルタで取り出した声門波形をLFモデルで近似し、倍音ごとの振幅・傾斜、雑音スペクトル（区分線形近似・100タップFIR）、F0、声道の響きを編集して原声と照合するUCLAの非ニューラル実験器。高F0でF1が低い場合（女性・子供の/i/等）はF1を第1倍音と誤認し得る。聴感で修正したH1-H2が未修正値から最大27dB違う例も報告。本文確認、当時の実装は10kHz・声道共鳴の時間変化不可、連続TTSではない。
  - ラボで何を一つ試す：同じ高音/i/を既知のF1値で生成して分析器に戻し、F1とH1の誤認を切り分ける。成功したパラメータだけでなく耳による反例も保持。
- **[Perception of aperiodicity in pathological voice](https://doi.org/10.1121/1.1858351)（Kreiman・Gerratt、2005、[本文](https://escholarship.org/content/qt8dr06327/qt8dr06327.pdf)）**｜何がわかった：実験2は正常聴力18名、8種の声×5系列、各800試行の同異判断。雑音がある場合、試した最大3%の周期揺れ（jitter）でも信頼できる識別はできず、振幅揺れ（shimmer）は雑音ありで1.99dB相当が75%識別の目安。雑音対信号比の判断はより一致した。本文確認、1秒の病的声質模擬刺激・一度だけの聴取であり、一般の自然さやkawaiiの閾値ではない。
  - ラボで何を一つ試す：同じ声の雑音スペクトルを固定してjitterだけを変更し、さらに雑音有／無で同異判断を別実施。測定値の差をそのまま聴感の改善と扱わない。
- **[Some difference limens for the perception of breathiness](https://doi.org/10.1121/1.2208457)（Shrivastav・Sapienza、2006）**｜何がわかった：聴力正常の若年成人10名、Klatt合成による男女各3種の母音系列で息漏れ感の識別を測定。比較的通常の声では息ノイズを最大20dB、強い息漏れ声を基準にすると約11dB増やす必要があり、高周波に雑音が集中する声では閾値が小さかった。公開要旨確認、話者・条件で異なる。
  - ラボで何を一つ試す：息ノイズ量とその周波数分布を別々に操作し、同じ声のA/Bで差を認識できる範囲から調べる。固定dBの全声共通規則は仮説にとどめる。

### 声源の最低限の規則表：聴こえる次元を残す

- **[Effects of native language on perception of voice quality](https://doi.org/10.1016/j.wocn.2010.08.004)（Kreiman・Gerratt・Khan、2010）**｜何がわかった：グジャラート語16（継承話者3）、タイ語18（継承話者7）、英語15の正常聴力者が、米英語8話者の/a/を基にH1だけを0.5dB刻みで変更した対を識別。倍音の減衰が緩い場合のH1-H2識別閾値は順に2.73、4.43、3.87dB、急な場合は2.47、2.91、2.83dB。緩い場合のみグジャラート語者の感度が有意に高い。本文確認、母音1秒の同異判断でkawaii評価とは別。
  - ラボで何を一つ試す：各言語で同一の母音のH1だけを変え、母語別に識別率を集計。単一言語の耳から全言語共通の量子化幅を決めない。
- **[Modeling the voice source in terms of spectral slopes](https://doi.org/10.1121/1.4944474)（Garellekら、2016）**｜何がわかった：H1–H2、H2–H4、H4–2kHz、2–5kHzの4領域で声源の倍音傾斜を表す。実験2は33名、実験3は別の15名、主に女性1声の1秒合成刺激。低域3領域の識別は隣接傾斜に大きく依存しない一方、2–5kHzは隣接領域と雑音の影響を受けた。本文確認、統計上の非冗長性で生合成全般の保証ではない。
  - ラボで何を一つ試す：声源の全域一律tiltと4領域の表を同じ声道、音高で比較。まずH1–H2だけ変更し、他の帯域は固定。
- **[Validating a psychoacoustic model of voice quality](https://doi.org/10.1121/10.0003331)（Kreimanら、2021、[著者公開本文](https://pages.ucsd.edu/~mgarellek/files/Kreiman_etal_2021_JASA.pdf)）**｜何がわかった：正常・病的各100、計200声の分析合成で原声との区別を調査。別実験は24声×4種類の低次元化に対し、声源の4領域の一つを落とすたび原声との聴感一致が悪化。本文・要旨確認。元音のF0・振幅軌跡を使用した持続声の分析合成で、任意テキストの発話能力やかわいさではない。
  - ラボで何を一つ試す：Kawaii等の既存の声1種を用い、現在の規則表から特定の帯域の自由度だけ除いた音を原音との同異判定で比較。サイズ削減に必要な知覚証拠を得る。

### マラヤーラム語：長母音・重子音・地域差（2026-12-29）

- **[Acoustical Measurements of Distinctive Vowel Quantity in Malayalam](https://doi.org/10.1177/002383097401700110)（Velayudhan & Howie、1974）**｜何がわかった：2話者の単独母音・連続発話をスペクトログラムで分析。同じ環境の長母音は短母音のおよそ2倍、長子音の前では長短とも母音が短縮。要旨のみ確認、聴取実験・方言間の普遍性は未確認。
  - ラボで何を一つ試す：同じ話者・母音で後続子音の長短だけを切り替え、母音の絶対長固定と環境依存短縮を比較する。
- **[Phonetic Implementation of Geminates in Malayalam Nouns](https://www.phon.ox.ac.uk/jcoleman/Local%26Simpson1999.pdf)（Local & Simpson、ICPhS 1999）**｜何がわかった：男性1話者の35の2音節名詞、単独4回・文中2回録音、報告は単独語。母音間の鼻音・側音の平均52ms対175ms（単子音対重子音）。子音の長さ以外に前後の母音の長さや音色も異なった。本文確認、単一話者の記述で知覚十分条件ではない。
  - ラボで何を一つ試す：同一音素列で子音時間のみ延ばした条件と、周囲の母音への遷移規則も変えた条件を比較し、母語話者の長短識別を測る。
- **[Mappila Malayalam](https://doi.org/10.1017/S0025100326101121)（Thesni & Punnoose、2026-10-01、IPA Illustration）**｜何がわかった：Malappuram出身50–65歳の女性3人、絵・読文・会話。標準語にある有気破裂音がこの変種には見られず、語中重子音の閉鎖時間は長く、弱勢母音の短縮・中央化も観測。本文・音声資料への参照確認、実際の試聴なし。マラヤーラム語全体の規則ではない。
  - ラボで何を一つ試す：標準語とMappilaの設定を分け、同じ借用語の有気・無気だけを変える。母語話者評価と方言ラベルを分離する。

### バスク語：摩擦音3種とアクセント（2026-12-29）

- **[Moments of moments: Acoustic phonetic character and within-category variability of the Basque three-sibilant contrast](https://www.internationalphoneticassociation.org/icphs-proceedings/ICPhS2019/papers/ICPhS_1877.pdf)（Jaggers & Baese-Berk、ICPhS 2019）**｜何がわかった：バスク語母語・スペイン語との二言語話者28人、無意味CV、3摩擦音1379トークン。計5音響指標の判別分析ではスペクトル重心が有意（x 7200、s 7507、z 7780Hz）。中央のsは変動も小さい。英語27人の比較あり、本文確認。ただし知覚実験ではなく、性別・話者差や録音帯域にも依存する。
  - ラボで何を一つ試す：3摩擦音のノイズ重心を相対位置で制御し、中央カテゴリだけ分散を狭める。話者・母音を固定して母語話者の3択識別を試す。
- **[A classroom study on the perception and production of Basque sibilant fricatives by native speakers of English](https://doi.org/10.1387/asju.25918)（Beristain、2025公開）**｜何がわかった：初級バスク語履修者（英語母語）10人、バスク語母語対照2人、授業5週目の朗読とABX識別。二つの歯茎摩擦音の識別が他の組より難しく、発音でも英語のsに寄る傾向。要旨確認、小標本・L2学習者であって母語話者の一般的な弁別閾値ではない。
  - ラボで何を一つ試す：上の3種を同じ母音で合成し、バスク語母語話者と他言語話者で別々にABXを集計する。
- **[Tonal and durational correlates of accent in contexts of downstep in Lekeitio Basque](https://doi.org/10.1017/S0025100303001294)（Elordieta & Hualde、2003）**｜何がわかった：5話者のLekeitio方言では、前の語のアクセントで後の音高変動が縮むときも、アクセント音節からの下降が残った。音節を延ばす効果は5人中2人だけ。要旨確認、全バスク語の韻律規則にはできない。
  - ラボで何を一つ試す：先行アクセント後だけ後続F0の振幅を縮め、下降の位置を維持する規則と下降を消す規則の聴き比べ。音節長は固定。

### アフリカーンス語：母音の地域差と有声・無声の手がかり（2026-12-29）

- **[Plosive voicing in Afrikaans: Differential cue weighting and tonogenesis](https://doi.org/10.1016/j.wocn.2017.09.009)（Coetzeeら、2018、[著者所属大学の研究紹介](https://lsa.umich.edu/linguistics/news-events/all-news/recent-news/pam-beddor--andries-coetzee--and-will-styler-publish-plosive-voi.html)）**｜何がわかった：/b d/後の母音F0は/p t/後より約50Hz低く、歴史的有声子音の実際の有声率は高齢群約55%、若年群約15%。聴取でも若い群は閉鎖中の有声への依存が弱い。論文要旨・大学の著者研究紹介確認、本文と人数は未確認。音高そのものの言語対立化を示唆し、全方言一律ではない。
  - ラボで何を一つ試す：語頭破裂音の有声・無声と直後母音の音高を独立に2×2で切り替え、母語話者の年代別識別を測る。
- **[The vowel system of Genadendal Afrikaans: An exploratory study](https://www.litnet.co.za/vowel-system-genadendal-afrikaans-exploratory-study/)（Wissing、2017）**｜何がわかった：Genadendalの若年・高齢各4人と標準語話者1人、122語。Genadendalの短/ɑ/129msと長/a/211msは音色が近く、/u/ F2は若年803Hz、高齢936Hzで、標準語についての既報より後舌寄り。詳細な英語要旨確認、聴取評価なし、標準語比較は1人。 
  - ラボで何を一つ試す：同じ声の/u/のF2だけを変えて、標準語向け・Genadendal向け規則を分ける。
- **[Vowel duration in Afrikaans: the influence of postvocalic consonant voicing and syllable structure](https://doi.org/10.1121/1.404270)（Wissing、1992）**｜何がわかった：母音は有声阻害音前で無声阻害音前より長くなった。開音節か閉音節か単独の効果は認められず、開音節内でも後続子音の有声による長さ増加傾向。要旨確認、人数・効果量・聴取成績は未確認。
  - ラボで何を一つ試す：語頭・母音を固定して後続有声性に応じた母音長補正だけを加え、無補正との自然さ比較。

### 英語の綴りから発音へ：独立G2Pの評価（2026-12-29）

- **[Algorithms for Grapheme-Phoneme Translation for English and French](https://aclanthology.org/J97-4001/)（Divay & Vitale、1997、[本文 §7](https://aclanthology.org/J97-4001.pdf)）**｜何がわかった：英語約1500規則を形態素・綴りのパターンで実装。複雑な多音節語1676語では例外辞書なしで94.9%、Brownコーパス19,837語では辞書命中36.99%を含む完全一致64.37%。残りは1音素違い19.69%または強勢誤り18.33%。本文確認、データの差による成績差が大きく独立試作の直接比較ではない。
  - ラボで何を一つ試す：独立実装の規則オンリー・独自例外併用を別々に採点し、語頭/語尾・形態素境界・強勢位置のどこを誤ったか集計する。論文の規則表や辞書自体は移植しない。
- **[Variations in the use of simple and context-sensitive grapheme-phoneme correspondences in English and German developing readers](https://doi.org/10.1007/s11881-019-00189-3)（Schmalzら、2020、[本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC7403165/)）**｜何がわかった：豪州英語児61人、独語児55人、別英語児17人の反復実験。明示教育されない周辺綴りの手掛かりも小学2年頃から使い、同じ無意味語でも読みが変動。学年・読字能力とともに変動が減る。本文確認、方言・発達段階依存の読み課題であり一意の正解辞書ではない。
  - ラボで何を一つ試す：母音の直前と直後を一文字ずつ変えた自作無意味語について、どの文脈規則が発火したか可視化し、母語話者の複数の許容読みを残す。
- **[Cues to stress in English spelling](https://doi.org/10.1016/j.jml.2020.104089)（Treimanら、2020）**｜何がわかった：二音節無意味語の4行動実験と実在3061語の分析。語頭子音が多いほど第一音節強勢が増え、語末子音数・接頭辞らしい綴り・文の文法的な位置も判断に関係。要旨・著者所属機関の記録確認、人数と具体的精度は未確認。統計的傾向で例外のない規則ではない。
  - ラボで何を一つ試す：音素変換は固定し、2音節語の強勢推定だけを語頭・語末の子音数と接頭辞の手掛かりで変え、強勢一致率を別集計。

### 声のモノマネを実験に変える：響き、抑揚、聴感 / Acoustic analysis of voice imitation (2026-12-29)

- **[Acoustic analysis of imitated voice produced by a professional impersonator](https://doi.org/10.21437/Interspeech.2008-248)** — Tatsuya Kitamura（2008、[全文](https://www.isca-archive.org/interspeech_2008/kitamura08_interspeech.pdf)）。
  - わかったこと：日本語2文、落語家1名とプロの物まね芸人1名、各文3条件各1テイクを分析。模倣者はピッチ平均・時間軌跡、母音の共鳴と声門音源の特徴を変えたが、音節長が一律に近づいたわけではない。聴取実験による因果検証は今後の課題。
  - ラボで一つ試す：許諾済み合成声のU/A/P入れ替え実験（開示12）で、ピッチ平均だけの移植と曲線だけの移植を分け、元声への類似のブラインド比較を行う。音響差がそのまま知覚差になるとは仮定しない。
- **[A comparison between human perception and a speaker verification system score of a voice imitation](https://assta.org/proceedings/sst/2004/proceedings/papers/sst2004-100.pdf)** — Elisabeth Zetterholm・Mats Blomberg・Daniel Elenius（2004）。
  - わかったこと：スウェーデン語母語22人、同じ4桁を発話した62模倣音のXAB比較。機械のスコアと耳の選択は小〜中差ではほぼ無関係、大差でも回帰推定で62%の一致。この実験固有の旧HMM方式であり、現代モデル一般には外挿できない。
  - ラボで一つ試す：許諾済み声の似ている度合いを同一文・同一ゲインのXABで測り、音響計測・ASR・好き嫌いとは別の列に保存する。認証用途の評価ではない。

### 「音から規則を得る」先行技術との境界 / Prior art for analysis-to-synthesis (2026-12-29)

- **[A data-driven approach to source-formant type text-to-speech system](https://doi.org/10.21437/ICSLP.2002-96)** — Hiroki Mori・Takahiro Ohtsuka・Hideki Kasuya（2002、[全文](https://www.isca-archive.org/icslp_2002/mori02_icslp.pdf)）。
  - わかったこと：日本語女性1名の971文・約160分からARXで音源とフォルマントを自動推定。約47,000モーラのパラメータ区間を文脈に基づき選択・接続し、モーラ長はCART、韻律は句レベルと局所変化に分けて生成した。波形接合ではないが録音由来の区間データベースを利用する。
  - ラボで一つ試す：GenesisのU/A/P一般化規則による未学習文と、測定したパラメータ区間の接続との違いを、同じ未学習文、同じ話者、同じ音量、データ量とともに比較する。単に非ニューラル・録音から推定・編集可能というだけでは新規性を主張できない。
- **[A copy synthesis method to pilot the Klatt synthesiser](https://www.isca-archive.org/icslp_2002/laprie02b_icslp.html)** — Yves Laprie・Anne Bonneau（2002、[全文](https://www.isca-archive.org/icslp_2002/laprie02b_icslp.pdf)）。
  - わかったこと：自然発話からF0、摩擦エネルギー、共鳴周波数・振幅を推定してKlatt合成器へ渡し、Snorriで音響特徴を操作した知覚試験用の刺激を作る。元発話の再合成が対象で、新しい文への一般化とは別。
  - ラボで一つ試す：同一音声のcopy synthesisと規則による未学習文合成を別テストにし、どちらで声色が崩れるかを区別する。
- **[On automatic estimation of articulatory parameters in a text-to-speech system](https://www.microsoft.com/en-us/research/publication/on-automatic-estimation-of-articulatory-parameters-in-a-text-to-speech-system-2/)** — Sarangarajan Parthasarathy・Cecil H. Coker（1992、要旨確認）。
  - わかったこと：自然発話に合わせて音素単位の調音パラメータと遷移時間・速度を最適化するanalysis-by-synthesis。異なる声道形状が近いスペクトルを生む非一意性を指摘し、主要変数と粗密の複数誤差基準を使った。
  - ラボで一つ試す：近い音が出たとき、その数値が唯一の原因だと決めず、独立した変更で同等の知覚結果が得られるか検証する。

- **[CLUSTERGEN: a statistical parametric synthesizer using trajectory modeling](https://www.isca-archive.org/interspeech_2006/black06_interspeech.html)** — Alan W. Black（2006、[全文](https://www.cs.cmu.edu/~awb/papers/is2006/IS061394.PDF)）。
  - わかったこと：Festival/FestVox 用のニューラル以前の学習型TTS。書き起こし付き録音から3状態/音素のHMMで境界、5 msごとの24 MFCC+F0を決定木で予測しMLSAで波形に戻す。英語CMU ARCTIC SLTは全1132文約56分、59文を評価に分離。主要比較は既知の継続時間を用いるMCDで、全自動TTSの明瞭度や好みの検証ではない。
  - ラボで一つ試す：教師録音の量を固定して、文脈決定木とGenesisの明示的U/A/P補正で未学習音素連鎖をどう一般化するか比較する。台本あり学習とMIMI無台本学習、生成器のサイズ、規則編集の粒度を分けて記録する。

### 声マネの要点：平均値と動き、声の個性と明瞭さ（2026-12-29追記）

- **[A relation between voice quality and acoustic features](https://www.isca-archive.org/maveba_2001/kuwabara01_maveba.html)**（Kuwabara, MAVEBA 2001、[本文](https://www.isca-archive.org/maveba_2001/kuwabara01_maveba.pdf)）
  - 何がわかった：日本語「あおいそら」を読む成人男性15名（アナウンサー10、非専門5）、聴取者6名・105対×3反復。聴覚的な声質の距離との方向一致度（表2、内積をノルムで正規化）はフォルマント軌跡0.52、F0軌跡0.40、平均スペクトル包絡0.32、平均F0 0.24。アナウンサー群のF2の動きは大きかった。相関研究・単一短文であり、明瞭性の因果証明や女性・kawaiiへの一般化ではない。
  - ラボで何を一つ試す：同じ自作音色・読みに固定し、A規則のフォルマント軌跡だけを静的平均化した版と元の時間変化版を音量一致で聴き分け、明瞭さと好みを別に聞く。
- **[Perception of voice-individuality for distortions of acoustic parameters](https://www.isca-archive.org/specom_2004/kuwabara04_specom.html)**（Kuwabara, SPECOM 2004、[本文](https://www.isca-archive.org/specom_2004/kuwabara04_specom.pdf)）
  - 何がわかった：原音のLPC分析・再合成で、男性2名の日本語5母音について本人の声を知る聴取者3名に個人識別を求めたスペクトル実験。フォルマント周波数操作への個人性の感度が高く、帯域幅や平均F0操作には比較的寛容と報告。原音残差信号を使う再合成であり、Genesisの新規文章DSP合成の証明ではない。
  - ラボで何を一つ試す：本人同意済み合成声の発声規則で、時間・F0・他の規則を固定してフォルマント位置だけを小幅に変え、声らしさと音素の聞き取りを別々に評価。
- **[How flexible is the human voice? - a case study of mimicry](https://doi.org/10.21437/Eurospeech.1997-363)**（Eriksson & Wretling, Eurospeech 1997、[本文](https://www.isca-archive.org/eurospeech_1997/eriksson97_eurospeech.pdf)）
  - 何がわかった：スウェーデンのプロの声マネ1名、3話者の約30–43秒の録音と模倣・本人通常声を比較。全体の発話時間差は約0.45–1.56秒でも、単語時間の相関は模倣者の通常声側のほうが3例すべて高かった（表2）。F0平均・変動は近く、母音空間は3例中2例で目標側へ寄った。小規模な音響分析であり、聞き手の類似判断の因果証明ではない。
  - ラボで何を一つ試す：U規則の総発話時間だけ合わせる版と局所音素時間も合わせる版を作り、テンポの類似度と自然さに対する寄与を聴き比べる。

### 声色の操作つまみと耳による意味付け（2026-12-29追記）

- **[Testing the GlórCáil System in a Speaker and Affect Voice Transformation Task](https://doi.org/10.21437/SpeechProsody.2020-194)**（Murphy・Yanushevskaya・Ní Chasaide・Gobl、Speech Prosody 2020、[本文](https://www.isca-archive.org/speechprosody_2020/murphy20_speechprosody.pdf)）
  - 何がわかった：英語母語話者16名が同一のアイルランド英語男性の分析合成文を、声質Rd・F0・声道長の3つまみで男性/女性/子供×怒り/悲しみ/中立の9条件に調整。F0と声道長は年齢・性別の狙い、Rdは感情の狙いに有意な予測力。ただし単一文の操作課題で、独立した聞き手による正答評価やkawaii評価ではない。元音の発話の分析再合成であり、新規TTSの学習・実行とは異なる。
  - ラボで何を一つ試す：自作声の音高と共鳴を独立に固定・変更し「幼く聞こえる」「かわいい」を別の質問として採る。
- **[Evaluating the suitability of acoustic parameters for capturing breathy voice in non-pathological female speakers](https://doi.org/10.21437/Interspeech.2025-180)**（Patman・Foulkes・McDougall、Interspeech 2025、[本文](https://www.isca-archive.org/interspeech_2025/patman25_interspeech.pdf)）
  - 何がわかった：英語の連続朗読、音声学者9名（女性3・男性6）の通常声と意図的な息漏れ声。女性ではCPP・HNRの差が男性より大きく、男性ではスペクトル傾斜の差が女性より大きかった。音響測定であり、女性3名という少数、自然発話やかわいさの判断には未検証。
  - ラボで何を一つ試す：高めと低めの自作音色で同一の息成分つまみを段階的に動かし、CPP/HNRとブラインド聴取を記録する。測定値だけで息っぽさを合格判定しない。
- **[VoiceQualityVC: A Voice Conversion System for Studying the Perceptual Effects of Voice Quality in Speech](https://doi.org/10.21437/Interspeech.2025-902)**（Lameris・Gustafson・Székely、Interspeech 2025、[本文](https://www.isca-archive.org/interspeech_2025/lameris25_interspeech.pdf)、[実装](https://github.com/Hfkml/VQVC)）
  - 何がわかった：ニューラル声質変換による英語の高めの男性声で、聴取試験各25名。息漏れ声は通常声より親密さ4.93対4.65、関与感5.03対4.71、きしみ声は通常声より親密さ4.42対4.65・肯定性4.01対4.27（7段階評価・表1）。複数指標を同時に変えているため単一音響パラメータの因果効果ではない。ゼロニューラルTTSではなく、かわいさを直接測っていない。
  - ラボで何を一つ試す：自作声に対して息成分の1変数だけを変え、親しみやすさとkawaiiと明瞭さを別々に評定する。

### ジョージア語（ქართული）: 放出音・子音連続・強勢と句の分離（2026-12-29追記）

- **[An acoustic study of Georgian stop consonants](https://doi.org/10.1017/S0025100309990302)**（Vicenik, JIPA 2010、出版社の公開要旨のみ確認）
  - 何がわかった：女性5名のキャリア文および物語朗読。放出音・有声・無声帯気の3種類の閉鎖音は、発声開始時間、閉鎖中の有声性、破裂音の平均周波数、H1−H2、F0で区別できたが、閉鎖長と相対破裂強度には差が見られなかった。自然音声の音響分析で合成の聴取実験ではない。
  - ラボで何を一つ試す：同じ閉鎖長と破裂音量のまま発声開始時間を変え、母語話者による3系列の識別を比較する。
- **[Sonority sequencing and its relationship to articulatory timing in Georgian](https://doi.org/10.1017/S0025100323000026)**（Crouch・Katsika・Chitoran、JIPA 2023、[本文](https://www.cambridge.org/core/journals/journal-of-the-international-phonetic-association/article/sonority-sequencing-and-its-relationship-to-articulatory-timing-in-georgian/4C24E66E96F547FA272F7DDA66B3D9FE)）
  - 何がわかった：3話者の電磁調音計測、語頭2子音の組合せを比較。子音の狭めが完成する時点の差は大きく、響きやすさが増す組合せほど大きい一方、減る組合せでは小さい。後者で実質的な動きの重なりが大きく、余分な母音のような響きから音節境界が誤認されることを抑える仮説。知覚実験は今後の課題。
  - ラボで何を一つ試す：語頭CCVを常に同じ間隔で合成する版と、2子音の組合せで移行重なりを変える版を比較し、母音挿入と音節数の聞こえ方を別評価。
- **[Disentangling word stress and phrasal prosody: A view from Georgian](https://doi.org/10.3765/pda.v5art1.43)**（Borise、Phonological Data & Analysis 2023、[本文](https://resolve.cambridge.org/core/services/aop-cambridge-core/content/view/F7DE0B56EE324EAB489E38785C6AA53B/S2642182823000247a.pdf/disentangling_word_stress_and_phrasal_prosody_a_view_from_georgian.pdf)）
  - 何がわかった：トビリシ出身の母語話者7名、主実験172刺激、補足の焦点課題8名。語頭音節が長い傾向は句条件を越えて残るが、F0は句の初頭低・末尾高などを反映し、焦点後には平坦化。語強勢の主手掛かりは長さと解釈され、固定高音化ではない。制御された発話・限定的音節構造であり、全会話に一般化しない。
  - ラボで何を一つ試す：Uの語頭長さ規則を固定し、Pのみを広い焦点と焦点後の平坦化で切り替え、意味の焦点と自然さを確認。

### バルト諸語：リトアニア語の強勢・句抑揚とラトビア語の母音（2026-12-29追記）

- **[Pitch accents in Standard Lithuanian: Dependence of their phonetic cues on word stress and phrase intonation](https://doi.org/10.15388/Kalbotyra.2026.79.1)**（Švageris・Tamulevičius、Kalbotyra 2026、[本文](https://www.journals.vu.lt/kalbotyra/en/article/view/45507)）
  - 何がわかった：男性俳優4名、5最小対を短文中に配置した2,400トークン。発声時間・F0の時間変化を比較すると、単語強勢・句焦点・疑問/平叙の寄与がacute/circumflexの差より強く、語アクセント2種の分布は大きく重なる。少数の制御された朗読の音響分析で、語アクセントの聞き分け消失を直接証明したわけではない。
  - ラボで何を一つ試す：語アクセントを固定し、句焦点によるF0変化だけを段階比較する。疑問文と平叙文を分け、母語話者の聞き分けを採る。
- **[Maintenance of Lexical Pitch Accent in Heritage Lithuanian: A Study of Perception and Production](https://doi.org/10.3390/languages9090296)**（Kantarovich、Languages 2024、[本文](https://www.mdpi.com/2226-471X/9/9/296)）
  - 何がわかった：シカゴの継承語話者13名・比較の規範話者1名、名詞発話756トークン中275を音響分析。期待されたモーラにF0ピークが一致したのは全体38.8%、比較話者58.5%。長さ・母音の質・文脈も関与し、個人差が大きい。F0ピーク一点を語アクセントの正誤と等置できない。比較群1名につき言語全体へ一般化しない。
  - ラボで何を一つ試す：F0のみで対立を出した版と、F0を固定して音素時間だけ変えた版の最小対識別を比較する。
- **[The Spectra and the Duration of Low Vowels in Standard Lithuanian and Latvian](https://doi.org/10.15388/Respectus.2012.26.15490)**（Kaukėnienė、Respectus Philologicus 2012、出版社の公開要旨のみ確認）
  - 何がわかった：両言語の三音節語の長短a/eを強勢前・強勢・強勢後で比較した音響研究。リトアニア語の無強勢母音の共鳴は中性母音により近づき、無強勢長母音はラトビア語より短い。要旨から話者数未確認で、自然さの知覚結果ではない。
  - ラボで何を一つ試す：同じ長さの無強勢a/eについてリトアニア語の母音中央化の強さだけ変え、ラトビア語ルールと混ぜずに母語話者で比較する。

### アルメニア語：東西方言の閉鎖音・息漏れ・強勢（2026-12-29追記）

- **[Plosive voicing acoustics and voice quality in Yerevan Armenian](https://doi.org/10.1016/j.wocn.2018.09.001)**（Seyfarth・Garellek、Journal of Phonetics 2018、[出版社の要旨・本文一部](https://www.sciencedirect.com/science/article/abs/pii/S0095447017302711)）
  - 何がわかった：エレバンの東アルメニア語8話者、語頭・語末の閉鎖音3系列。閉鎖中の有声強度と開放後の息の時間が音響的に3系列を区別し、息漏れ有声閉鎖音の声質は後続母音にも持続。無声無気音の声質は6人通常・2人緊張傾向。聴取試験ではなく方言・個人差がある。
  - ラボで何を一つ試す：破裂の時間・音量を固定し、閉鎖中の有声強度だけを段階変更、語頭と語末両方の3系列識別を母語話者で測る。
- **[The Voicing Contrast in Stops and Affricates in the Western Armenian of Lebanon](https://www.isca-archive.org/interspeech_2019/kelly19_interspeech.html)**（Kelly・Keshishian、Interspeech 2019、[本文](https://www.isca-archive.org/interspeech_2019/kelly19_interspeech.pdf)）
  - 何がわかった：ベイルート育ちの西アルメニア語とレバノンアラビア語の母語話者8名（男女各4）、無意味語376音の分析。有声音は閉鎖中の有声性、無声破擦音は帯気を示したが、無声閉鎖音のVOTは短かった。語頭・語中の違いによるVOT、閉鎖・摩擦時間の効果なし。方言限定の音響分析。
  - ラボで何を一つ試す：無声閉鎖音だけの開放後の息の長さを短くする版と長くする版を比較し、破擦音の規則は固定して聞き取り評価。
- **[Armenian (Yerevan Eastern Armenian and Beirut Western Armenian)](https://doi.org/10.1017/S0025100323000130)**（Seyfarthほか、JIPA 2024、公開本文と補足録音）
  - 何がわかった：東西各1名の強勢実例。西側の強勢/ɑ/は長さ・F1/F2に差、東側で長さとF0の差は句焦点がある場合に現れ、両者に焦点後の抑揚圧縮。語末のシュワが強勢後なのに上昇する例もある。音声記述用の少人数例で一般則の証明ではない。
  - ラボで何を一つ試す：両方言の母音時間を固定し、句焦点によるF0規則だけを切り替えて語強勢との干渉を評価する。
- **[Deconstructing glottalization, ejectivity, and breathy voice in Armenian dialects](https://doi.org/10.7868/S3034524326050054)**（Vaux・Makarov、Voprosy Jazykoznanija 2026、[ケンブリッジ大学の公開要旨](https://www.repository.cam.ac.uk/items/4ef805cd-bc43-4ae9-b297-c3cfd966358e)のみ確認）
  - 何がわかった：ハムシェン・アルメニア語の一地域変種3母語話者の探索的音響分析では、F0とCPPからは独立した放出音・息漏れ声の安定系列を支持する強い証拠が見つからなかった。上のエレバン研究とは対象方言が異なる。少数・予備分析で、声門動作の直接計測を行っていない。
  - ラボで何を一つ試す：地域の指定なしに息漏れを一律付加せず、同一母音・時間で声質のみを変え、対象方言の聞き手の判断を確認する。

### 言語を替えた同じ声：聞き手の同定と声質の変化（2026-12-29追記）

- **[Estimation of perceptual spaces for speaker identities based on the cross-lingual discrimination task](https://doi.org/10.21437/Interspeech.2011-71)**（Tsuzaki・Tokuda・Kawai・Ni、Interspeech 2011、[本文](https://www.isca-archive.org/interspeech_2011/tsuzaki11_interspeech.pdf)）
  - 何がわかった：日英バイリンガル27人（男性14・女性13）の自然録音、日本人聞き手40名、英語のA/Bに対し日本語のXがどちらか、または日英逆順のABX課題。男女の声別に平均89%正答。音量とスペクトル重心が知覚空間に大きく寄与。初めて聞く話者の識別で、親しいキャラの同一性や合成声の試験ではない。
  - ラボで何を一つ試す：日本語で同じ話者規則から合成したAと別話者B、英語のX（A/Bのいずれか）を順序無作為化し、発話内容を変えて話者識別を測る。読みの正しさとは別集計。
- **[The structure of acoustic voice variation in bilingual speech](https://doi.org/10.1121/10.0019659)**（Johnson・Babel、JASA 2023、[著者公開本文](https://www.khiajohnson.com/pdfs/johnson-babel-jasa-2023.pdf)）
  - 何がわかった：早期広東語・英語バイリンガル34名の会話から音源・フィルタの24音響量を測定。言語で平均値が変わり、同じ人の声の変化の構造にも個人差があるが、正準冗長性分析で全員が自身との高い類似を示した。録音量にも測定は依存する。自然音声の統計で、数個の声質係数だけで声を再生できるという証明ではない。
  - ラボで何を一つ試す：日本語学習由来の話者投影あり／neutralの英語・独語の同一音素計画を比較し、声の同一性と音素の読みを別評定。言語ごとの生の平均を直接一致させることを目標にしない。
- **[Cross-linguistic Speaker Individuality of Long-term Formant Distributions: Phonetic and Forensic Perspectives](https://doi.org/10.21437/Interspeech.2021-1699)**（Lo、Interspeech 2021、[本文](https://www.isca-archive.org/interspeech_2021/lo21_interspeech.pdf)）
  - 何がわかった：カナダの英仏バイリンガル男性60名、各言語20文を音響分析。仏語の長期F2/F3/F4は英語より推定133/92/34Hz高く、F1差は非有意。言語が違うと識別モデルの性能は下がるが話者情報は残った。男性・高品質朗読・英仏限定、聴取課題ではない。
  - ラボで何を一つ試す：言語ごとの母音分布を残して、同一話者投影前後のフォルマント分布を同じ音素群で比較する。全言語でF1～F4の平均を強制一致させない。

### エストニア語：三段階の長さと音高の時間位置（2026-12-29追記）

- **[Quantity-related variation of duration, pitch and vowel quality in spontaneous Estonian](https://doi.org/10.1016/j.wocn.2012.09.005)**（Lippus・Asu・Teras・Tuisk、Journal of Phonetics 2013、[出版社要旨・本文一部](https://www.sciencedirect.com/science/article/abs/pii/S0095447012000721)）
  - 何がわかった：自然会話コーパスの21話者の資料を用い、短・長・過長の3区別を分析。強勢音節と後続無強勢音節の時間に逆関係があり、短／長の区別では母音の質、長／過長ではF0変化の時間位置が有意。音響モデルであり、各特徴の独立した聴取効果を直接検証した研究ではない。
  - ラボで何を一つ試す：二音節の長さ比と話者の声色を固定し、F0が下降する位置だけで長／過長の知覚を切り替えられるか母語話者で試す。
- **[Estonian](https://doi.org/10.1017/S002510030999017X)**（Asu・Teras、JIPA 2009、[本文](https://www.cambridge.org/core/journals/journal-of-the-international-phonetic-association/article/estonian/629DFE570A2E6606733B29A0145B4512)）
  - 何がわかった：9母音、三段階の長さ、母語語彙の原則語頭強勢を記述。代表的な第1／第2音節の長さ比は短2:3、長3:2、過長2:1。図の母音F1/F2は女性1人・各10回単独発声の平均で、全話者共通の数値とはいえない。
  - ラボで何を一つ試す：長音を一律に伸ばす規則でなく、後続母音の時間を逆方向に調整し、同一の音高・響き規則のまま三者識別を検証する。
- **[Perceptual Asymmetries and Auditory Processing of Estonian Quantities](https://doi.org/10.3389/fnhum.2021.612617)**（Kaskほか、Frontiers in Human Neuroscience 2021、[本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC8113410/)）
  - 何がわかった：エストニア語母語12人・ロシア語母語12人、合成刺激で母音170/290msと平坦／下降の音高を操作。長さ増加の脳波MMNは減少より強く、音高単独の操作では強いMMNや非対称性を得なかった。脳波の自動的弁別反応であり、話者の聞き取りや自然さを直接採点していない。
  - ラボで何を一つ試す：同じ台詞の長さと音高を独立に操作する2×2試験。母語話者の単語同定と自然さを分けて採る。

### 自分で発した声から耳を育てる：合成・肉声の転移と閉鎖前後の手掛かり（2026-12-29追記）

- **[Articulatory Synthesis for Data Augmentation in Phoneme Recognition](https://doi.org/10.21437/Interspeech.2022-10874)**（Krug・Birkholzほか、Interspeech 2022、[本文 §2–4・表2](https://www.isca-archive.org/interspeech_2022/krug22_interspeech.pdf)）
  - 何がわかった：独語KIEL 53話者、前後32msを含む音素109,810例と物理声道合成VocalTractLabの37音素×3,000例を用い、別のBITS 4話者で単音素認識を評価。ニューラル認識器のF1は肉声教師のみ71.0%、肉声＋合成70.3%、合成教師のみ→肉声22.6%（最後はKIEL＋BITSを試験）。一方、合成追加による /ʒ/ の再現率は28.4ポイント改善、/y/ は13.6ポイント悪化。単音素切り出し分類でMIMIの無台本音素列認識や自然さの実証ではない。
  - ラボで何を一つ試す：Genesis生成教師で育てたMIMIを、別合成器・肉声それぞれ音素別に比較し、生成器の音響規則を一つ変更した場合の転移性能を追う。合成同士の成功率と実音への転移を混同しない。
- **[On the Effect of Purely Synthetic Training Data for Different Automatic Speech Recognition Architectures](https://doi.org/10.21437/SynData4GenAI.2024-10)**（Hilmes・Rossenbach・Schlüter、2024、[本文 表1・§5.2](https://www.isca-archive.org/syndata4genai_2024/hilmes24_syndata4genai.pdf)）
  - 何がわかった：英語LibriSpeech約100hをもとにニューラルTTSで教材生成。非ニューラルGMM-HMM＋4-gram LMでは、無音除去した肉声88.7hから純合成81.1hに替えるとdev-clean WER 8.7→10.0%、dev-other 28.0→32.2%。同条件のニューラルAEDは7.8→14.1%、20.3→37.6%。合成教材への耐性は認識方式に依存し、言語モデルなしの音素認識への数値転用不可。
  - ラボで何を一つ試す：MIMIの合成教師の音素数を固定して、波形の質感や話者変動だけを変える条件を比べ、未知話者での認識・保留率を報告する。
- **[Distribution of perceptual cues for Japanese intervocalic stop consonants](https://doi.org/10.21437/ICSLP.1990-163)**（Kashino、ICSLP 1990、[原典要旨](https://www.isca-archive.org/icslp_1990/kashino90_icslp.html)、本文取得未確認）
  - 何がわかった：日本語の母音間破裂音の知覚実験。閉鎖前母音だけでは正しく同定困難だが、開放と母音遷移の大部分を白色雑音で隠しても自然な母音間発話では約90%の元子音が復元され、閉鎖前の共調音を除くと約半数。要旨のみで人数等未確認。促音そのものやMIMI認識率の実験ではない。
  - ラボで何を一つ試す：/ata/ と /aka/ などの閉鎖前文脈を固定・交換した合成刺激を作り、閉鎖前特徴を除くMIMIと保持するMIMIで誤り・保留を比較する。

### 声の個体差と文字の識別を分ける非ニューラル認識（2026-12-29追記）

- **[Speech recognizer sensitivity to the variation of different control parameters in synthetic speech](https://www.isca-archive.org/sioa_1989/crosnier89_sioa.html)**（Crosnier・Blomberg・Elenius、SIOA 1989、原典要旨。PDF本文の文字抽出不可）
  - 何がわかった：スウェーデン語の長母音9種類をCVC合成し、同じ発音の標準テンプレートとの差を、各制御値を一つずつ変えてメルケプストラム距離で測った。音高、音源のスペクトル傾斜、F1～F4が距離を大きく変え、フォルマント帯域幅の効果は小さかった。人の聞こえ方との関係も異なったという。距離測定であり、MIMIの音素誤り率や人の好みは測っていない。
  - ラボで何を一つ試す：同一音素・長さのGenesis音声で、音高／音源傾斜／響きを独立に掃引。MIMIの距離・判定・保留がどれに反応するか、肉声への転移とは別に測る。
- **[A fast method of speaker normalisation using formant estimation](https://doi.org/10.21437/Eurospeech.1997-554)**（Lincoln・Cox・Ringland、Eurospeech 1997、[本文 式7・8と表1](https://www.isca-archive.org/eurospeech_1997/lincoln97_eurospeech.pdf)）
  - 何がわかった：英語TIMIT 学習426話者・評価197話者各10文。ラベル付き母音のF1/F2の分布に合わせる倍率を解析式で求め、メルフィルタバンクの周波数軸を補正。非ニューラル単一ガウス3状態HMMの音素正解率は38.95→41.72%、評価話者2文で倍率推定した場合41.74%。音素ラベルなしの推定は将来課題で、完全無台本の評価ではない。
  - ラボで何を一つ試す：声道長相当の倍率を認識側だけに適用する対照を用意し、未知話者の母音を採点。声色カセットに記録する生の数値は変えない。
- **[Speaker normalization through formant-based warping of the frequency scale](https://doi.org/10.21437/Eurospeech.1997-119)**（Gouvêa・Stern、Eurospeech 1997、[本文 §3–4・表1–2](https://www.isca-archive.org/eurospeech_1997/gouvea97_eurospeech.pdf)）
  - 何がわかった：英語RM1の学習120／試験40話者をGMM-HMMで認識。各話者のF1～F3中央値から周波数軸を補正し、単語誤り率6.6→5.8%、5文程度で倍率推定がほぼ安定。別条件の15文で推定時間251→175秒（当時のHP-720、比較は既存正規化法）。中央値の代わりに5・95パーセンタイルを使うと基準より悪化。語彙・文法付き認識で、音素列の無制約認識ではない。
  - ラボで何を一つ試す：教師から別話者へ移す際、F1～F3中央値による補正と未補正を固定した評価素材で比較。話者適応の有無を声の再現性の評価と分ける。

### 一般日本語ASRの土俵：誤りの内訳・自然発話・現行ベンチマーク（2026-12-29追記）

- **[Automatic diagnosis of recognition errors in large vocabulary continuous speech recognition systems](https://doi.org/10.21437/ICSLP.2000-447)**（Nanjo・Lee・Kawahara、ICSLP 2000、[本文 表1–7](https://www.isca-archive.org/icslp_2000/nanjo00_icslp.pdf)）
  - 何がわかった：日本語JNAS朗読の2万語辞書、男女別triphone GMM-HMM（各性別132話者、2万文）、毎日新聞7年の言語モデルで、Juliusの探索修正によりWER 7.6→5.7%。探索起因4.1→2.0%。別の自然対話課題では対話学習音響モデル11.8%に対して朗読学習22.9%。曖昧な助動詞・間投詞・引き伸ばされた母音などが問題。限定語彙と統計言語モデル込みで、音素認識率そのものではない。
  - ラボで何を一つ試す：MIMIの同一音声について音響候補、探索、辞書外、文字変換のどこで誤ったかを別々に記録。明瞭な朗読と自然会話の教師を分離して転移差を測る。
- **[Benchmark test for speech recognition using the corpus of spontaneous Japanese](https://www.isca-archive.org/sspr_2003/kawahara03_sspr.html)**（Kawahara・Nanjo・Shinozaki・Furui、SSPR 2003、[本文 表3–5](https://www.isca-archive.org/sspr_2003/kawahara03_sspr.pdf)）
  - 何がわかった：CSJ約500時間・667万語、triphone HMM 3,000共有状態・16混合、統計言語モデル。学術発表20講演の最良単語正解率72.58%、即興スピーチ10講演73.27%。文体によって最良の学習資料構成が異なった。ヘッドセット16kHz録音の研究で、雑音・屋外・対話全般についての値ではない。
  - ラボで何を一つ試す：録音条件を揃えた朗読、即興発話、会話を別々に隔離して採点。話速・言い直し・未登録語と誤りを対応づけ、同じ評価棚で繰り返し選択したモデルを最終評価に使わない。
- **[A Compact Fully-Open Cache-Aware Streaming Model for Japanese ASR](https://doi.org/10.21437/Interspeech.2026-3380)**（Yang、Interspeech 2026、[本文 §3・表7](https://www.isca-archive.org/interspeech_2026/yang26r_interspeech.pdf)）
  - 何がわかった：ニューラル123MパラメータのFastConformer、35,000時間事前学習・約507時間の追加学習。JSUT、Common Voice 16.1、TEDxJP-10K、FLEURS-ja、SPREDS-D1の五つで外部LMなし・共通文字正規化（NFKC、数詞変換、非文字除去）。平均CERは著者モデル12.4%、Whisper large-v3 10.7%、日本語Parakeet 10.0%、ReazonSpeech NeMo-v2 14.1%。著者モデルの個別結果はJSUT9.17%、TEDx12.36%、会議17.58%。GPU速度をM6のCPU速度と直接比べない。Common Voiceの音声利用条件を個別確認、評価と声クローン用途を区別する。
  - ラボで何を一つ試す：利用条件を満たす同一の未学習生声評価セットでMIMI、非ニューラル旧方式、既存ニューラルASRのCER・音素誤り・保留率・時間・RSSを別々に測定。かな列と漢字混じり文字列は異なる評価欄にし、外部LMの有無・同音異義の解決も明示する。

## 雑音の中で「聞こえなかった」と「そこには声がなかった」を分ける：非ニューラルASR

- **[Robust automatic speech recognition with missing and unreliable acoustic data](https://www.ee.columbia.edu/~dpwe/papers/CookeGJV01-mdasr.pdf)（Cooke・Green・Josifovski・Vizinho、2001）**
  - 何がわかった：英語連続数字TIDigitsの240発話、64 ERB帯域・10ms間隔、単語HMM 12種・各8状態・10混合。局所SNRで汚れた帯域を選別し、観測された総エネルギーを上限とする積分（bounded marginalisation）で認識。ヘリコプター雑音+5dBでは上限なし64%→上限あり88%、工場雑音+5dBでは40%→59%（表5・6、推定マスク）。証拠がない区間の候補尤度が均等になる方式は、静かな区間にも存在しない数字を挿入した（§5.2）。本文確認、閉じた数字語彙で自由会話ではない。
  - ラボで何を一つ試す：MIMIの帯域別信頼度で距離計算から汚れた帯域を除く版と、候補の帯域電力が観測上限を超えたら罰する版を同じ混合音で比較。無音・息・短い破裂音で誤挿入、保留、正答を別集計。合成前の正解雑音を参照した理想マスクは診断上限に限る。

- **[Power-Normalized Cepstral Coefficients (PNCC) for Robust Speech Recognition](https://www.cs.cmu.edu/~robust/Papers/KimStern16.pdf)（Kim・Stern、2016）**
  - 何がわかった：Sphinx 3.8、bigram LM、RM1の1600学習／600評価発話とWSJ0 5k語。40帯域gammatone、25.6ms窓・10ms間隔、環境推定50–120ms、非対称雑音抑制、時間マスキング、1/15乗圧縮。RM1でMFCCに対する同程度の認識精度を得るSNR差は白色雑音約12–13dB、街頭約8dB、音楽・競合話者各約3.5dB。特徴抽出演算量の推算はMFCC比約1.33倍。本文確認、古典認識器の英語ベンチでありMIMIや実機速度への保証ではない。
  - ラボで何を一つ試す：現行60特徴の圧縮だけを変更した比較から始め、雑音床推定・時間マスキングは別試験（論文の圧縮段にもgammatoneと平均電力正規化が含まれ、単独効果とは断定しない）。清音・雑音条件それぞれ同一WAVで誤りと保留・時間を記録。

- **[A glimpsing model of speech perception in noise](https://doi.org/10.1121/1.2166600)（Cooke、2006、[本文](https://personal.utdallas.edu/~assmann/hcs6367/cooke06.pdf)）**
  - 何がわかった：男性5話者の英語/aCa/16子音・160評価刺激、12種の雑踏包絡で変調した雑音（全体SNR −6dB）、正常聴力12人とGMM-HMM比較。局所SNR>3dBの見える領域の割合と条件別聴取成績の相関0.955。最も人に合うモデルは平均57.5%、人57.7%だが、鼻音や有声性の手掛かりに大差。本文確認、マスクは混合前の信号から計算、実環境のマスク推定能力も未知話者への一般化も示していない。
  - ラボで何を一つ試す：同じ日本語VCVに時間変調した雑音を足し、見えている帯域だけの認識と周期性・母音遷移を残す版を比較。平均正答率だけでなく子音群別の混同と保留を確認。

## 耳の周期と非周期を同時に残す：日本語の雑音・録音経路への頑健性

- **[Improvement in robustness of speech feature extraction method using sub-band based periodicity and aperiodicity decomposition](https://doi.org/10.21437/Interspeech.2004-341)（Ishizuka・Miyazaki・Nakatani・Minami、2004、[本文](https://www.isca-archive.org/interspeech_2004/ishizuka04_interspeech.pdf)）**
  - 何がわかった：NTTのSPADEは帯域ごとに自己相関で周期を推定して櫛形フィルタで周期成分・残差に分け、両方を特徴にする。日本語連続数字AURORA-2Jのバックエンドを固定した実験で、複数雑音条件の学習では未見雑音に強いが未見の録音経路で悪化。発話ごとのケプストラム平均を除く処理（CMN）を加えると平均単語正解率89.96%、基準MFCCから相対WER28.61%減。本文確認、数字の閉語彙であり一般日本語の文字誤り率ではない。
  - ラボで何を一つ試す：MIMIで帯域ごとの周期性と非周期残差を対にして保存し、周期特徴のみによる無声子音の失敗を確認。雑音種類とマイク周波数特性を別々に変え、平均補正の有無は別実験にする。Genesisの音色を測る生の特徴まで正規化して消さない。

- **[Study of noise robust voice activity detection based on periodic component to aperiodic component ratio](https://www.isca-archive.org/sapa_2006/ishizuka06_sapa.html)（Ishizuka・Nakatani、2006、[本文](https://www.isca-archive.org/sapa_2006/ishizuka06_sapa.pdf)）**
  - 何がわかった：観測音の周期成分と非周期成分の比（PAR）の尤度で声の有無を判定。白色雑音0dB、4Hz振幅変調白色雑音（深さ0.4）、地下鉄雑音0dB、地下鉄5→0dBの連結例で従来VAD二方式より雑音変動に強い例を提示。本文確認、個別波形の予備実験で大規模正解率は未提示、単一の優勢話者と広帯域背景雑音を仮定。周期的な機械音・他話者・音楽にそのまま通用しない。
  - ラボで何を一つ試す：無音、息、/s/・/k/、持続母音を含むWAVに非定常雑音を重ね、PARによる独立判定を追加する。音素認識ではなく発話区間検出の比較とし、有声音への利得と無声音の脱落を別に記録する。

## 抑揚の幅だけでなく、落ちる場所を学ぶ：アクセント注釈と句の構造

- **[Prosody-based unit-selection for Japanese speech synthesis](https://www.isca-archive.org/ssw_1998/fujisawa98_ssw.pdf)（Fujisawa・Campbell、1998、§4–5・表1）**
  - 何がわかった：日本語女性1人の朗読503文を、アクセント句の前後の境界、モーラ数、アクセント核で分け、各モーラのF0と隣接差の平均・分散を集計。話者内標準化で男性にも適用。未知の長い句では東京式の上下制約を利用した。接合合成CHATRの50文×男女2声・聴取者12人の比較で改善文の割合は女性64%（悪化8%）、男性70%（悪化12%）。アクセント・境界は必要に応じ手修正、録音片接合の研究でありGenesisの音質保証ではない。
  - ラボで何を一つ試す：既存教師音声と正しく整列したアクセント句・核の注釈を用い、同じ音色と時間長のまま、モーラの局所平均だけの版と句内位置＋核で条件づけた版を比較。未登録の句長は明示的フォールバックにし、全体F0幅ではなく下降位置と耳の自然さを確認する。

- **[The F0 fall delay of lexical pitch accent in Japanese Infant-directed speech](https://doi.org/10.21437/Interspeech.2012-644)（Saikachiほか、2012、[本文 §2–3](https://www.isca-archive.org/interspeech_2012/saikachi12_interspeech.pdf)）**
  - 何がわかった：東京圏の母親21人の成人向け／幼児向け会話、頭高の二音節・有声例に限定。折れ線回帰でF0下降開始を測り、核のモーラを越える遅下がりを観測。全体の頻度差は有意でない（p=.681）が、次音節の境界音調の有無などで遅下がり頻度が変化。乳児の発声自体の研究ではなく、かわいさ評価もない。
  - ラボで何を一つ試す：アクセント核の位置と実測の下降開始時刻を別の値として保存。F0高さ・ゲイン・長さを固定し、母音末の下降開始だけを少し後ろへ移す聴き比べ。語尾の上昇や長音は別条件にする。

- **[Synthesizing dialogue speech of Japanese based on the quantitative analysis of prosodic features](https://doi.org/10.21437/ICSLP.1996-60)（Hirose・Sakata・Kawanami、1996、[本文 §2–6](https://www.isca-archive.org/icslp_1996/hirose96_icslp.pdf)）**
  - 何がわかった：東京方言の俳優男女10人が同一内容を対話と朗読で発声。掲載分析は2台本・F0は1話者、長さは2話者。対数F0を句の大きな変動とアクセントの変動に分け、時刻・強さを回帰で推定。フォルマント合成の対話で規則新旧を比較し、5人の母語話者全員が新規則を好んだ。限られた話者・台本・評価者で、変更したF0と話速それぞれの寄与は不明。
  - ラボで何を一つ試す：同じ台詞・声カセットで、句の大きなF0変動とモーラ内輪郭を別に扱い、一方だけ変える。句頭からの高低変化と発話末の減速も分離し、漫才司会の自然さを評価する。

## 抑揚の変更だけを別話者から学ぶ：差分規則と聴取閾値

- **[Adaptation of prosody in speech synthesis by changing command values of the generation process model of fundamental frequency](https://doi.org/10.21437/Interspeech.2011-699)（Hiroseほか、2011、[本文 §3–4](https://www.isca-archive.org/interspeech_2011/hirose11_interspeech.pdf)）**
  - 何がわかった：503文の女性朗読の基準モデルに、同文40組の丁寧／ぞんざいな読みの韻律差分を決定木で加えた。未学習10文を聴いた日本語母語話者6人では丁寧さは改善、ぞんざいさは改善せず自然さも低下。男性の10組から学んだ丁寧さを女性に適用すると5段階4.2（3は差なし）。別の男女声変換実験（200組学習・53文評価・聴取10人）でも句／アクセント別のF0差分が平均・分散のみの変換より好まれた。HMM/GMM合成で、一部手修正あり。録音から声質全部を学ぶ研究ではない。
  - ラボで何を一つ試す：権利条件を満たす同一文を通常／感情つきで教師から得て、発声の長さを固定したまま句とアクセントのF0差分だけを別声へ適用。元の声らしさ、表現の相似、自然さを聴き分ける。

- **[A system for learning the pronunciation of Japanese pitch accent](https://doi.org/10.21437/Eurospeech.1999-48)（Kawai・Ishi、1999、[本文 §2・図1](https://www.isca-archive.org/eurospeech_1999/kawai99_eurospeech.pdf)）**
  - 何がわかった：男女2話者の東京式アクセント最小対10組について、隣接モーラの自然対数F0差を0.1刻み9段階で再合成し、母語話者3人に単語を選ばせた。2〜3モーラでは−0.1（約−1.73半音）、4モーラでは−0.2（約−3.46半音）が下降として認識される目安。非常に小規模な単語実験であり、連続発話・関西式・全話者の普遍閾値とは言えない。
  - ラボで何を一つ試す：同じ声カセット・音素・長さの「海／膿」等を、隣接差だけ0〜4半音で変えてブラインド聴取。単に大きなF0幅ではなく下降が聞き分けられる場所・大きさを評価する。

- **[Realization of prosodic focuses in corpus-based generation of fundamental frequency contours of Japanese based on the generation process model](https://doi.org/10.21437/SpeechProsody.2010-120)（Ochi・Hirose・Minematsu、2010、[本文 §3・表3](https://www.isca-archive.org/speechprosody_2010/ochi10_speechprosody.pdf)）**
  - 何がわかった：焦点なし50発話、名詞文節に焦点あり172発話から句成分・アクセント成分の差を決定木で学習。核位置を4群に整理、基準と別話者の差分を使用。未学習26文（焦点19・なし7）、母語話者11人の試験で指定文節が強調と聞かれた割合76.1%、自然さ平均3.03対3.12（5段階）。別64文・4人では差分の強度を0〜1.7倍に調節できたが強めすぎると自然さ低下。句の構造が変わらない想定、HMM系基準である。
  - ラボで何を一つ試す：同じ音色で元のアクセント核を保持し、指定文節のF0変化と前後の抑揚抑制だけを倍率0/0.5/1/1.5で比べる。声の高さ・ゲイン・読み・発声区間を固定し、何を強調したかを文節単位で聞いてもらう。

## 声質と読みを分けたつもりでも紛れ込む情報：2026年のニューラル調音合成からの反例

- **[Feature Design and Generative Modelling in Deep Articulatory Synthesis](https://doi.org/10.21437/Interspeech.2026-694)（McGhee・Gales・Knill、2026、[本文 §3–4・表1–2](https://www.isca-archive.org/interspeech_2026/mcghee26_interspeech.pdf)、[著者デモ](https://artsynth.github.io/)）**
  - 何がわかった：英語、舌・唇・顎12座標と有声性・鼻音性2値の特徴を使うニューラル逆推定／合成（WavLM、Conformerまたはflow matching＋BigVGAN）。LibriTTS-R train-clean-100（大モデルは360も）で学習。最小対で調音を固定し別単語から音源F0・短時間エネルギーを入れ替えると、再推定した調音の最小対識別率は母音91.7→91.3%、子音84.9→75.3%、話者特徴も交換すると90.4%、75.2%。音質予測UTMOSを上げる生成ステップ増加でもPERは悪化。本文確認、調音識別は再推定器による評価で人の聴取率ではない。ゼロニューラルではない。
  - ラボで何を一つ試す：Genesisの同じ音素列・時刻で、声の高さ・短時間振幅・響きを一種類ずつ別の合法教師素材由来の規則へ置換し、最小対の聞き分けと音素認識、声質を別に確認する。声らしさが増しても読みが壊れるなら、由来別の規則を独立とは見なさない。

- **[STArK: Towards Synthesizing Articulatory Kinematics from Text](https://doi.org/10.21437/Interspeech.2026-2842)（Yin・Busso、2026、[本文 §3–5・表1–2](https://www.isca-archive.org/interspeech_2026/yin26b_interspeech.pdf)、[コード・デモ](https://github.com/Lab-MSP/STArK/)）**
  - 何がわかった：英語の文字→eSpeak NG→73.7Mのニューラル推定→舌・唇・歯の12座標、F0・音量の14値→SPARCニューラル波形生成。LibriTTS-R train-clean-100、L40S 4基で約96時間学習。test-cleanのWhisper WER 6.25%、参照区間長だけ渡すと6.30%、さらに参照F0・音量で6.01%。自然さ聴取（英語熟達10人・24サンプルから各モデル40評定）は2.8→2.9→3.3/5。参照区間長を渡した時のSPARC推定との相関は調音0.905、音量0.796、F0 0.533。参照F0ありは一般TTSの自力合成ではない。ゼロニューラルではなく、生のEMA測定そのものとの一致も示していない。
  - ラボで何を一つ試す：教師あり診断として、同じ合成器に参照の音素区間長、次にF0のみ、次に音量を注入する。自力推定版と診断上限を混同せず、それぞれの耳で聞こえる改善を切り分ける。

- **[A Stochastic Approach to Phoneme and Accent Estimation](https://doi.org/10.21437/Interspeech.2005-575)（Nagano・Mori・Nishimura、2005、[本文 §3–4・表5](https://www.isca-archive.org/interspeech_2005/nagano05_interspeech.pdf)）**
  - **何がわかった:** 日本語の表記・品詞・読み・H/Lアクセントを組にした二連接確率表と動的計画法で同時選択。8,800学習文・150評価文で分割＋読み＋アクセントの一致率は手規則併用89.53%→90.26%、読みまで正しい場合のアクセント近似一致率91.65%→92.63%。読みまでの一致率は97.69→97.45%と微減。未知語を一律平板型とした限界もある。音声認識・聴感評価ではない。
  - **ラボで何を一つ試す:** 同一の日本語読み・声を固定し、複合語前後から下がり目を選ぶ小さな二連接確率表と単語単独の規則を未見文で比較。候補・根拠・未知語を残す。

- **[Improved Prediction of Japanese Word Accent Sandhi Using CRF](https://doi.org/10.21437/Interspeech.2012-663)（Minematsu・Kobayashi・Shimizu・Hirose、2012、[本文 §2–7・表1,8,9](https://www.isca-archive.org/interspeech_2012/minematsu12_interspeech.pdf)）**
  - **何がわかった:** 単語結合時の下がり目には移動・生成・消失がある。10,684学習文・1,832評価文（7,184句、1人が文字に付与したラベル）で古典的なCRFに数詞・助数詞分類を足すと数詞句751件の核位置一致90.3→93.9%、借用語の長さ・重音節等を追加した別実験では631句92.2→95.4%。相対誤り減少で約37/41%。人間の録音から得た核ではなく、関西式や音声の自然さも未評価。
  - **ラボで何を一つ試す:** 同じ話者・F0振幅・尺で「三回」「三人」「三日」などの核位置だけを種類別に変え、独立注釈の一致率と聴感を比較。

- **[Spoken word recognition using phoneme duration information estimated from speaking rate of input speech](https://doi.org/10.21437/ICSLP.1994-51)（Osaka・Makino・Sone、1994、[著者要旨](https://www.isca-archive.org/icslp_1994/osaka94_icslp.html)確認、PDF文字抽出不良）**
  - **何がわかった:** 音素長を入力の平均母音長と前後音素に依存した線形回帰で補正。212語の孤立語認識で正答97.3%、話速情報なしより1.6ポイント高いと報告。話者数・連続音声一般・自由語彙への性能は要旨から確認できない。
  - **ラボで何を一つ試す:** MIMIの音響距離と辞書は固定し、母音長から推定する話速で持続時間コストだけを変える。新規話者の速・遅発話を同じ棄却率で比較し誤り内訳を残す。

- **[Acoustical analysis of the initial phones in speech-laugh](https://doi.org/10.21437/Interspeech.2024-268)（Setoguchi・Arimoto、2024、[本文 §2–5](https://www.isca-archive.org/interspeech_2024/setoguchi24_interspeech.pdf)）**
  - **何がわかった:** 日本語ゲーム会話31話者・約31時間から笑いながらの発話開始1,287音素と通常発話23,966音素を比較。開始25msのF1は通常より高く、女性/a/は約+178Hz、/o/は約+180Hz（有意）、F2の発話種別主効果なし。低次メルケプストラムにも差があり、声道と音源の両方に変化する可能性。全区間・全母音に共通する値ではなく聴感検証なし。
  - **ラボで何を一つ試す:** 同じ語・声・F0・息で笑い始めの/a,o/のF1だけを短時間変え、別の試験では音源だけを変える。笑い声らしさと音素の明瞭さを別々に聴く。

- **[ha-HA-hha? Intensity and voice quality characteristics of laughter](https://doi.org/10.21437/SpeechProsody.2022-114)（Ludusan・Wagner、2022、[本文 §2–3・表1,2](https://www.isca-archive.org/speechprosody_2022/ludusan22_speechprosody.pdf)）**
  - **何がわかった:** 独語10組・2時間超の自然対話、純粋な笑い607・笑い混じり発話257・通常発話2,830区間。周期性を反映するCPPは通常＞笑い混じり＞純笑い、平均強さは笑い混じり＞純笑い＞通常。純笑いでは後続の音節核ほどCPPが増す傾向（1位置あたり+0.017標準偏差）。個々の発声を測った相関で、聞き手の好みや因果は未確認。
  - **ラボで何を一つ試す:** 同じ長さ・音高・共鳴の笑いで周期成分/息の比率だけを順に変え、CPPと原音への耳評価を確認。

- **[An acoustic-prosodic analysis of laughter types](https://doi.org/10.21437/SpeechProsody.2024-122)（Ludusan・Schröer・Wagner、2024、[本文 §2–4・表1,3](https://www.isca-archive.org/speechprosody_2024/ludusan24_speechprosody.pdf)）**
  - **何がわかった:** 独語19組38話者・260分。典型的な呼気性・周期性のある笑い（部分的なものも含む）285、その他727。約28%だけが典型型。F0・強さ等の4特徴で話者分離10-foldのナイーブベイズが発話/笑い95.0%、3種の分類81.0%（笑い2種の識別76.6%）。非典型を分けても発話/笑い94.6%。区間が既に切られた分類で自由音声ASRではない。リズム指標は2種間で有意差なく、1.5秒窓は短い笑いの周囲発話も含む。
  - **ラボで何を一つ試す:** MIMIで通常発話・典型笑い・その他を、音素へ強制割当する前の別候補として扱う。話者を分け、未見笑いと正常発話の誤検出率を測る。

- **[Detection of nonverbal vocalizations using Gaussian Mixture Models: looking for fillers and laughter in conversational speech](https://doi.org/10.21437/Interspeech.2013-59)（Krikke・Truong、2013、[本文 §3–6・表1–5](https://www.isca-archive.org/interspeech_2013/krikke13_interspeech.pdf)）**
  - **何がわかった:** SVCの開発セット（フィラー556・笑い225区間）で、25ms窓/10ms刻みの39次元MFCC＋GMM。フィラーは等誤り率18.4→10.3%、笑いは21.0→9.3%（それぞれ51/91点の中央値フィルタを追加）。単独のフォルマント・声質特徴は劣った。笑い混じり発話は対象外、開発セットで調整した値で、中央窓は先読み遅延も生む。
  - **ラボで何を一つ試す:** MIMIの既存特徴・判定器を固定し、笑い/フィラーの区間候補の信頼度に時間方向の中央値フィルタを足す。短い音の消失、誤検出、開始/終了時刻の誤差、オンライン遅延も別々に測る。

- **[Study of Changes in Glottal Vibration Characteristics During Laughter](https://doi.org/10.21437/Interspeech.2014-405)（Mittal・Yegnanarayana、2014、[本文 §2–5・表1–3](https://www.isca-archive.org/interspeech_2014/mittal14b_interspeech.pdf)）**
  - **何がわかった:** 英語応答などで誘発した笑い11話者（男7女4）、32発話191笑い単位。声帯接触を測るEGGでは通常発話に比べて平均F0変化が笑い混じり+22.70%、純笑い+43.60%、純笑いの閉鎖時間比は笑い混じりより11人全員で小さい。音声だけの改良ZFF法もF0上昇傾向を再現（+14.84/+45.35%）。有声部の比較で、無声笑いや主観的かわいさは対象外。閉鎖比をWAVから直接推定できたという結果ではない。
  - **ラボで何を一つ試す:** Genesisで同じ高さ・共鳴・長さの有声笑いを、声帯閉鎖比に対応する音源パルス形だけ変えて比較聴取。MIMIではZFFの周期情報を既存F0推定と照合する。

- **[Audio-visual laughter synthesis system](https://www.isca-archive.org/lw_2015/cakmak15_lw.html)（Çakmak・El Haddad・Dutoit、2015、[本文 §2–5](https://www.isca-archive.org/lw_2015/cakmak15_lw.pdf)）**
  - **何がわかった:** 男性1名251笑い、可聴約13分・表情約48分から、音声・表情・頭部運動を別々のHMMで合成。文脈を足した音声モデルは自然さが向上せず、原音・コピー合成より劣るが先行方式には勝った。笑いの顔は発声前から終声後も続き、音声区間と吸気終了を基準に同期規則を学ぶと元の同期条件との差がMOSで有意でなかったとの報告。小規模単一話者、音声方式の評価は先行研究の要約。
  - **ラボで何を一つ試す:** 笑いの音素/非音素表と表情表の時間境界を別に持たせ、従来の発声区間ぴったりの口パクに対し、笑い開始前の表情と発声後の吸気までの表情保持だけを比較する。

- **[Automatic Infant Cry Detection](https://www.isca-archive.org/maveba_2009/varallyayjr09b_maveba.html)（Várallyay Jr.・Illényi・Benyó、2009、[本文 §II–IV](https://www.isca-archive.org/maveba_2009/varallyayjr09b_maveba.pdf)）**
  - **何がわかった:** 短時間エネルギーで候補を絞り、9倍までの整数間引きスペクトルの積のピーク高・幅で周期的な泣き声と吸気・雑音を分ける古典DSP。366録音から2,780有声区間を抽出、別の3録音の手動24区間中23を検出（かすれた1区間を見逃し）、開始/終了時刻の平均差24/6ms。小さな正解集合で、一般環境での泣き検出や健康診断の性能は示していない。
  - **ラボで何を一つ試す:** MIMIの無台本入力で、エネルギーのみの境界と倍音構造を足した境界を比較。吸気は削除せず別イベントとして保存し、かすれた音の誤棄却も数える。

- **[Automated Classification of Children's Linguistic versus Non-Linguistic Vocalisations](https://doi.org/10.21437/Interspeech.2018-2523)（Zhang・Cristia・Warlaumont・Schuller、2018、[本文 §2–5・表1,3](https://www.isca-archive.org/interspeech_2018/zhang18o_interspeech.pdf)）**
  - **何がわかった:** ナミビア12・ボリビア27・バヌアツ13幼児の生活音から6,298区間（言語系5,476・非言語系822）、話者分離評価。DSP特徴のベクトル量子化ヒストグラム＋SVMでテストのクラス平均再現率69.5%、同じ特徴のGRU70.4%、波形直接ニューラル63.2%、フォルマント欠落率のみ43.8%。全体正答率では順位が異なる。喃語を言語系に含める二値分類で、分割済み区間・注釈者1名、一般音声ASRではない。
  - **ラボで何を一つ試す:** MIMIで区間内の基本音響特徴の出現頻度を表にして、通常発話候補と非言語候補の分類を未見話者で比較。多数派の正答率だけでなく、両者の再現率を残す。

- **[Interaction patterns between melodies and resonance frequencies in infants' pre-speech utterances](https://www.isca-archive.org/maveba_2005/wermke05_maveba.html)（Wermke・Mendeほか、2005、[本文 Methods–Discussion](https://www.isca-archive.org/maveba_2005/wermke05_maveba.pdf)）**
  - **何がわかった:** 独語圏の乳児8名、生後8–25週の高SNR有声発声800区間。F0の倍音近傍に低次共鳴が20ms超追随する区間と倍音間の移動を記述。正常言語発達群4名の移動平均61.5ms（20–148ms）。9週の例でも追随、別例では共鳴変化がF0より80ms先行。統計はF0<450Hzに限定し、原因が物理結合か制御かは未確定。かわいさの評価なし。
  - **ラボで何を一つ試す:** 同じF0曲線・音源・長さに対し、R1/R2の軌跡を固定・倍音追随・短時間の滑らかな遷移で比較。聴感と計測を分け、LPCが高F0の倍音を共鳴と誤認していないか合成既知値で確認。

- **[Bootstrapping Endangered Language ASR with Short-Form Corpora](https://doi.org/10.21437/Interspeech.2026-1302)（Bartley・Ragni、2026、[本文 §3・表1–3](https://www.isca-archive.org/interspeech_2026/bartley26_interspeech.pdf)）**
  - **何がわかった:** 単語/短句でモノフォンGMM-HMMを作り、長時間録音の文字起こしを強制整列して学習データを増やす。英語LibriSpeechでは平均1秒程度まで学習区間を短くしてもWERは概ね安定。希少5言語のうちコーンウォール語は初期0.14h→整列学習38.73h、ハワイ語は0.26h→13.86h。外部テキスト4-gram付きGMMの別ドメインWERはマン島語32.06%（最良ゼロショット56.57%）、ハワイ語19.19%（36.56%）、モホーク語83.37%（141.60%）。済州語は99.07%（Whisper71.00%）と負け、コーンウォール語の別ドメイン96.10%も実用的でない。別ドメイン試験は各0.02–0.25hと小さく、対象言語で学習した方式対ゼロショットであって日本語や同一学習条件での一般勝利ではない。ハワイ語の長時間音源はBGM等で76.8%を除外。著者データ先 [el-asr](https://github.com/c-bartley/el-asr) は今回アクセス不可。
  - **ラボで何を一つ試す:** MIMIの短い既知音素/単語バンクを種に、元テキストのある許諾済み長録音へ強制整列→増補する。自然な未見文章・未見話者の音響のみPERと、辞書/4-gram込みWERを分離。擬似ラベル誤りと採用/棄却率を併記する。

- **[Transparent pronunciation scoring using articulatorily weighted phoneme edit distance](https://doi.org/10.21437/Interspeech.2019-1785)（Karhila・Smolander・Ylinen・Kurimo、2019、[本文 §2–4・表1,4](https://www.isca-archive.org/interspeech_2019/karhila19_interspeech.pdf)、[計算例・実験資料](https://github.com/aalto-speech/interspeech2019_karhila_et_al)）**
  - **何がわかった:** 音素の置換・挿入・削除ごとに55の調音特徴の差を費用として列挙できる発音評価。フィンランド語母語10–12歳の英語発声、試験4,313件、人間の採点との相関は固定重み0.31、学習した重み0.47、SVM0.52（外れ値205件を除いた場合0.36/0.54/0.61）。音素認識は多言語ニューラルCTC（母語テストPER約50%）、評価側のみ説明可能であり、教師1名・主に単語・韻律評価なし。
  - **ラボで何を一つ試す:** 正誤PERを残したまま、MIMIの誤認ごとに有声性・調音位置・様式・長短の差を列挙する別レポートを作る。点数を良く見せるための置換重みにはせず、同一判定を人間が追試できる形にする。

- **[Automatic speech recognition for children](https://doi.org/10.21437/Eurospeech.1997-623)（Potamianos・Narayanan・Lee、1997、[本文 §2・表1–2](https://www.isca-archive.org/eurospeech_1997/potamianos97b_eurospeech.pdf)）**
  - **何がわかった:** 成人3,026名と10–17歳1,234名の電話数字列で古典GMM-HMMを学習し、6–17歳501名の2,656数字列で試験。初回認識から推定した周波数倍率と線形バイアスによる話者補正で、成人HMMの数字誤り15.9→8.7%、子供HMM 6.7→4.9%、混合7.6→5.6%。補正推定に平均3.5数字。さらに年齢別モデルを尤度で選ぶと相対約10%改善。6–9歳では成人水準に届かず、単純な周波数倍率の限界も示唆。数字列・限定句・電話帯域の結果で、自由発話のPERやニューラルとの比較ではない。
  - **ラボで何を一つ試す:** MIMIで同じ音素表に対し未見話者の短い登録音声から周波数倍率と帯域バイアスを別々に推定し、登録と別の発話で無補正・補正・年齢群表を比較。登録時間、誤り率、表のバイト数、CPU時間を記録し、年齢ラベルの提供なしで評価する。

- **[Speaker Normalization through Constrained MLLR Based Transforms](https://doi.org/10.21437/Interspeech.2004-9)（Giuliani・Gerosa・Brugnara、2004、[本文 §2–3・表1–3](https://www.isca-archive.org/interspeech_2004/giuliani04_interspeech.pdf)）**
  - **何がわかった:** 39次元音響特徴を話者ごとの行列とオフセットで共通空間に写し、性別共通のGMM-HMMを学習。英語WSJ 57h、H1/H2各10話者213/215文で、無補正WER 12.9/6.8%→行列補正11.0/5.6%、周波数倍率との併用10.5/5.5%。伊語ChildIt 7–13歳、学習129名8h、評価42名2.5hでは15.1→11.4%（周波数倍率のみ13.4%）。別マイクS5ではモデル直接適応8.4%が行列補正11.2%より良い。評価話者の発話集合から初回認識を使い補正を推定する方式、単語辞書・3-gram併用。少量登録で同じ改善が得られるとは限らない。
  - **ラボで何を一つ試す:** R9の周波数補正と、既存特徴の対角または低次元アフィン補正を同じ音素表で比較し、補正値だけで話者追加できるか検証。未見話者で登録音声と試験発話を分け、録音環境の違いも別軸にする。

- **[Automatic estimation of the first two subglottal resonances in children's speech with application to speaker normalization in limited-data conditions](https://doi.org/10.21437/Interspeech.2012-388)（Arsikere・Leung・Lulich・Alwan、2012、[本文 §2–4・図2](https://www.isca-archive.org/interspeech_2012/arsikere12_interspeech.pdf)）**
  - **何がわかった:** F0とF1–F3の関係から声門下共鳴Sg1/Sg2を推定する古典的手法（7–18歳、推定器学習25名・評価9名、RMS誤差55/144Hz）。別のTIDIGITSで成人男性55名のモノフォンGMM-HMMを子供50名へ適用、無補正WER37.6%。数字1つの登録音声から共鳴比で周波数軸を補正すると尤度探索型VTLNより平均誤りが少なく、登録語依存も小さかった（p<0.05）。数字認識に限定、子供の高F0によるフォルマント誤検出が残る。
  - **ラボで何を一つ試す:** 未見話者の短い有声区間から話者補正の候補倍率を推定し、R9の探索候補を減らせるか比較。合成既知値で高F0の誤推定を測り、精度とCPU計算量の両方を記録する。

- **[Burst segmentation and evaluation of acoustic cues](https://doi.org/10.21437/Eurospeech.2001-99)（Laprie・Bonneau、2001、[本文 §2–4・図1–2](https://www.isca-archive.org/eurospeech_2001/laprie01_eurospeech.pdf)）**
  - **何がわかった:** 仏語の無声破裂音を発声開始の短い過渡音と後続の摩擦雑音に分けるDSP。4ms窓・1msシフトのスペクトルを用い、区間ごとの分散和で境界候補を選ぶ。男性5名の単語と男性4名の22文×3回から約500子音を分析。全破裂区間の平均スペクトルより過渡部のピーク周波数・突出量が調音位置を分けやすい（特に前舌円唇・後舌母音前）。数値分類正答率や独立した境界の正解との照合ではない。複数破裂もあり、/k/と一部の/t/に注意。
  - **ラボで何を一つ試す:** 既存あいえるたん教師と現行Genesisの同じ/t/・/k/の閉鎖、最初の破裂と主ピーク、後続有声開始を区別。音素長を固定して短窓過渡部だけのスペクトルを比較し、見つけた最大ピークを音素境界とみなさない。

- **[Improving the robustness of phonetic segmentation to accent and style variation with a two-staged approach](https://doi.org/10.21437/Interspeech.2009-670)（Patil・Joshi・Rao、2009、[本文 §2–4・表2–4](https://www.isca-archive.org/interspeech_2009/patil09_interspeech.pdf)）**
  - **何がわかった:** ヒンディー語読み上げ30話者から広い調音様式のHMMを学習、母語4・非母語4・歌唱2話者で試験。正しく識別されたクラスに限り音響特徴で破裂と母音開始を個別補正。手動時刻±5ms以内の破裂開始は母語554例57.2→70.0%、非母語513例55.3→65.5%。母音開始±10msは母語558例82.1→86.6%、非母語464例73.1→81.9%。歌唱の破裂±20msは93.9→90.1%と悪化。クラス誤認を含む全音素の成績ではなく、広いクラスと小標本での結果。非母語の同条件の汎化や日本語は未測定。
  - **ラボで何を一つ試す:** MIMIの音素列認識と境界精度を別評価し、既知台詞の条件では音素列を固定して細時間分解能で境界を二段目補正する。閉鎖、解放、有声開始を別に記録し、未知部分は未知のまま。正解を知っている比較だけで一般ASR向上としない。

- **[Modelling Confusion Matrices to Improve Speech Recognition Accuracy, with an Application to Dysarthric Speech](https://doi.org/10.21437/Interspeech.2007-126)（Morales・Cox、2007、[本文 §2–4・表2](https://www.isca-archive.org/interspeech_2007/morales07_interspeech.pdf)）**
  - **何がわかった:** 45モノフォンGMM-HMMをWSJ英語92話者で学習し、NEMOURSの構音障害10話者各74文で、最大34文を登録、残り40文を評価。話者ごとの音素置換・脱落・挿入を離散HMMで数値化し、既存認識結果を補正する方式は登録4–16文で通常のMLLRより有意に良く（p<0.001）、34文では有意差なし。低明瞭度の一話者で無補正10%、MLLR34文39.9%、誤りモデル4文約50%。113語の限定語彙と全74文から作った共通bigramに強く依存し、良好な話者では悪化もある。話者の実際の発音と認識器の取り違えは同じではなく、未知文の一般ASR性能の裏付けではない。
  - **ラボで何を一つ試す:** MIMIの音響判定を改変せず、話者別に少数登録文から得た音素取り違え表を別層にして、未見文のPERを素の結果と比較する。未知音の保留と補正結果は分離し、評価語が登録・言語規則に漏れない条件を固定する。

- **[An Evaluation of Unsupervised Acoustic Model Training for a Dysarthric Speech Interface](https://doi.org/10.21437/Interspeech.2014-265)（Walterら、2014、[著者所属機関収蔵本文 §2–6・表1](https://orbilu.uni.lu/bitstream/10993/40878/1/INTERSPEECH%202014.pdf)）**
  - **何がわかった:** オランダ語の家電操作発話9話者（うち構音障害7名、計2,139発話）から、文字起こし・発音辞書なしで話者ごとに平均50の音響単位を分割・クラスタ化・HMM学習。命令の意味スロットF値は共通音素認識器74.70%、単位列89.49%、単位GMM事後確率95.30%、フレームGMM事後確率97.02%。前者は後段特徴2,550次元、後者40,100次元。音響学習には当該話者の全音声、意味判定には操作ラベルの5分割を使用。単位には音素名がなく、意味ラベル付き限定タスクであって無台本WAVの一般ASR・音素正答率ではない。
  - **ラボで何を一つ試す:** MIMIが保留した区間をラベルなしでまとめ、未知単位を壊さず再発見できるか同話者の未見録音で検証。音響単位列の再現性・圧縮量と後付け音素ラベルの精度を別々に測る。これは音素を無理に確定しない処理の参考で、TTSの声質改善を保証しない。

- **[Adaptation to a speaker's voice in a speech recognition system based on synthetic phoneme references](https://www.isca-archive.org/scst_1990/blomberg90_scst.html)**（Mats Blomberg, SCST 1990、原典要旨のみ）
  - 何がわかった：直列フォルマント合成器の制御値で音素原型を定め、遷移と定常部分から16帯域のスペクトルを算出し、認識中に声源スペクトルを話者適応する非ニューラル方式。男性10名・26語の孤立語認識は88→96%、男性6名・3桁連続数字は87.7→92.8%。小語彙・文法ありで、一般音声の自由音素認識の実証ではない。
  - ラボで何を一つ試す：Genesisが合成可能な音素原型をMIMIの共通基準にし、同じ原型のまま声源スペクトル補正の有無だけを変えて未知話者・未知文の音素誤り率を測る。音素形状/遷移の補正との混同を避ける。

- **[Speaker Normalization Training and Adaptation for Speech Recognition](https://www.isca-archive.org/icslp_2000/he00_icslp.pdf)**（He・Fang・Wu, ICSLP 2000、本文）
  - 何がわかった：中国語863音声の398音節、男性12名6244文で学習、別の男性3名各100文を試験。HMMの状態ごとに話者固有の平均シフトを学習音声から引き、MAP適応と重み付き近傍回帰で未知モデルを補間。4混合・適応20文で正解率70.47→71.94%、250文で82.57→85.16%（相対誤り削減5.0/14.9%）。適応0文は67.50→67.76%に留まり、話者補正の恩恵は適応時のもの。男性だけ、音節認識、辞書なし一般会話や未知言語ではない。
  - ラボで何を一つ試す：MIMIの共通音響表を固定し、話者の状態別平均差を別表に持たせた場合と共通表のみの場合を、学習話者と別話者の適応0/20文・固定試験文で比較。補正表サイズも計測する。

- **[Speaker conversion in ARX-based source-formant type speech synthesis](https://www.isca-archive.org/eurospeech_2003/mori03b_eurospeech.pdf)**（Mori・Kasuya, Eurospeech 2003、本文、DOI: 10.21437/Eurospeech.2003-666）
  - 何がわかった：日本語女性1名の約160分（手動音素/有声ラベル）から作ったHMMを使い、別の女性3名各40文で声道パラメータのアフィン変換を推定。合成時はHMM不要でARXのフォルマントと声源に戻せる。未学習各6文、聴取者5名、対象話者の韻律を共通にしたXABで変換音が目標話者寄りと選ばれた率は78.3/83.3/56.7%。既存音声の変換実験で、新規文字列の読みや無台本入力・完全DSP認識を実証するものではない。
  - ラボで何を一つ試す：GenesisのF0と音素時間を固定し、共鳴表だけを全音素共通の線形変換で適応したものと、音素別に抽出した規則表のものを、未見の文で声の個性のXAB比較にかける。子音・話者によって効果が弱い場合も記録。

- **[A new Multi-Speaker Formant Synthesizer that applies Voice Conversion Techniques](https://www.isca-archive.org/eurospeech_2001/gutierrezarriola01_eurospeech.pdf)**（Gutiérrez-Arriolaほか, Eurospeech 2001、本文、DOI: 10.21437/Eurospeech.2001-110）
  - 何がわかった：男女3話者から455単位ずつ、F0・5フォルマント/帯域幅・LF声門波4変数・雑音を半自動抽出し手修正、元の話者の規則と区間別線形変換係数から他の声を作る。DTWで対応を揃え、単位の境界で共鳴を平滑化、声源と共鳴は別、無声部分は変換しない。スペイン語の有声のみの2文での非公式聴取なので、人間の声の一般的な再現品質や自動抽出の実証ではない。
  - ラボで何を一つ試す：同じ新規文と声源/F0で、音素つなぎ目のフォルマント平滑化だけをON/OFFし、声質の保持と子音明瞭度を別々に聴き比べる。録音由来の波形を接合する方式とは区別する。


- **[Evaluation of perceptual quality of control point reduction in rule-based synthesis](https://www.isca-archive.org/interspeech_2006/parssinen06_interspeech.html)**（Pärssinen & Moberg, Interspeech 2006, DOI [10.21437/Interspeech.2006-407](https://doi.org/10.21437/Interspeech.2006-407), [本文](https://www.isca-archive.org/interspeech_2006/parssinen06_interspeech.pdf)）
  - 何がわかった：Nokia の Klatt88 規則合成で F1–F4 の各音素の制御点を4→2へ減らし、前後の音素を踏まえて過渡部の開始・終了位置を決める線形補間を比較。米英語44音素を覆う単語・姓名23組、合成音経験のある英語非母語8人（25–40歳）で比較MOSは −0.01（信頼区間 −0.05～0.04）、言語固有規則のメモリ13%削減。差の検出なしは等価性の証明ではない。F0/時間長は別の学習済みCART、合成エンジン約30KBという別の数値であり、TTS全体のサイズ削減13%ではない。
  - ラボで何を一つ試す：同じ録音由来の規則、F0、時間長、励振を固定し、フォルマント曲線の境界点4対2（固定20/80%ではなく音素文脈で移動）だけ A/B。子音→母音の速度、二重母音、連続発話の聴感と規則表バイト数を記録する。短い英語課題の結果を日本語や kawaii に直接外挿しない。研究音声未試聴。

- **[Synthetic F0 can effectively convey speaker ID in delexicalized speech](https://www.isca-archive.org/interspeech_2012/morley12_interspeech.html)**（Morley et al., Interspeech 2012, DOI [10.21437/Interspeech.2012-151](https://doi.org/10.21437/Interspeech.2012-151), [本文](https://www.isca-archive.org/interspeech_2012/morley12_interspeech.pdf)）
  - 何がわかった：英語成人6話者（男女各3）の抑揚を句全体の曲線と強勢の曲線に分解し、話者別の数値モデル・録音由来曲線の再結合・性別共通値を比較。米国在住106人の同一話者判定では500Hz低域通過音の正答率（男/女）が原音60/68%、話者別パラメータ55/67%、再結合55/69%、性別共通46/61%。話者別抑揚の手がかりが残る一方、平均/分散だけで説明できるか未検証、低域通過はF0以外を完全に消す操作でもなく、合成元は接合型で全体がGlassbox DSPという主張ではない。
  - ラボで何を一つ試す：同じ声質・文章・音素時間を固定し、F0平均/分散を合わせた話者別の句・強勢曲線と性別共通曲線を聴き比べて、似ている感だけを問う。日本語未検証・研究音声未試聴。

- **[Correlation Analysis of Acoustic Features with Perceptual Voice Quality Similarity for Similar Speaker Selection](https://doi.org/10.21437/Interspeech.2011-585)（Ijima, Isogai & Mizuno, 2011, [本文](https://www.isca-archive.org/interspeech_2011/ijima11_interspeech.pdf)）**
  - 何がわかった：日本語女性62話者（18〜49歳）の同一文をSTRAIGHTでF0・音素時間を一致させ、32人が全組合せ3844対を評価（各8人）。声質の近さは低次ケプストラムだけでなく高次成分・非周期成分も組み合わせた5特徴の重相関0.697、62分割交差検証の類似話者選択誤り約20%、ケプストラムのみより相対44%減。1文の類似者選択であり、声質の因果・kawaii・多言語・新規発話合成の証明ではない。
  - ラボで何を一つ試す：同一日本語F0・音素境界・音量で、話者の有声音の非周期成分規則だけを入れ替え、原音への声質類似度を盲検比較。スペクトル距離は補助、耳で別人感を判断する。
- **[How to select a good voice for TTS](https://doi.org/10.21437/SSW.2016-15)（Sunhee Kim, 2016, [本文](https://www.isca-archive.org/ssw_2016/kim16_ssw.pdf)）**
  - 何がわかった：英語・日本語それぞれ男性プロ8話者の原音を各20母語話者が8項目と好みで評価。総合点と好みの相関は英0.918・日0.859だが、3〜4kHzの響きの山との相関は英0.473・日0.288、低域と中高域のエネルギー比は英−0.494・日−0.263。原音の選考研究で合成後の品質を保証しない。男性・職業声・文化による限界、評定者間一致も低い。
  - ラボで何を一つ試す：司会の声の3〜4kHz帯のみ同じ音量で少し変え、明瞭さ・聞き疲れ・好みを別に評定する。高域の強さをkawaiiの代理にしない。原論文の試聴は未確認。

- **[SpeechScript: Text-to-Speech as Program Generation](https://arxiv.org/abs/2612.42632)（Zheng, Shih, Peng, Liu, Mohamed & Harwath、UT Austin・Meta FAIR、2026-12-26投稿、[本文](https://arxiv.org/html/2612.42632v1)・[著者試聴/実行計画表示](https://zhishengzheng.com/speechscript/)）**
  - 何がわかった：録音＋台本から音素境界・F0を固定して音響数値を逆算、Qwen3.5-0.8BのLoRAで読み書き可能な発話プログラム（32時系列＋11定数）を生成。単一英語話者LJSpeechの200文テスト、学習11,357文、波形補正器の学習は1,200録音。§3.3表2：5ms密制御→数式のみの再合成WER 1.37% / SIM-o 0.697、疎制御→数式のみ2.04% / 0.501、同一疎制御＋約100万パラメータのCNN補正1.56% / 0.874。§3.2の生成WER1.34%はニューラル込み（Qwen3-ASR、UTMOS予測・話者埋込指標、人の主観評価とは別）。音素単位の一発話の記述であり、未知声の転写なし学習や一般化した非ニューラル声規則ではない。
  - ラボで何を一つ試す：同一レンダラ・同一文と声規則で、音量/無声摩擦音10ms、F1–3 20ms、F0 40ms、高次共鳴80msという別々の保存間隔を均一間隔と比較。未知文の声質・聞き取り・実際のバイト数を別に評価する。式だけの再合成とニューラル補正の差は重要な比較軸。著者サンプル耳では未確認。

- **[Acoustic Measures of Voice Quality: A Living Reference](https://voicemeasures.org/)（Jorge C. Lucero、University of Brasília、[concept DOI](https://doi.org/10.5281/zenodo.22739049)・[版履歴](https://voicemeasures.org/release-notes.html)）**：声質指標の参考書（査読済み実験論文ではない）。公開版v0.4.0は2026-11-12、現行サイトのF0検出・フォルマント推定章はv0.5.0未リリース草稿。
  - 何がわかった：HNR・jitter・shimmerの基準値をPraatの別条件に借用しない方針。指標の計算手順、ソフト版・設定・発声課題・言語を併記して比較可能性を判断する。[計測条件の章](https://voicemeasures.org/foundations-pipeline.html)。著者は商用解析アプリPhonaLab開発者、臨床の異常度と声の好みは別。
  - ラボで何を一つ試す：既存の高F0のkawaii声について同じWAVを使い、F0/フォルマント推定器の設定を一つ変えて測定値の揺れを確認する。値が動いても音声は同一であることを対照として残す。既出の臨床評価論文とは別の計測資料。

- **[Think Acoustically, Speak Expressively: Zero-Resource Agent-Driven Synthesis for Controllable Speech Dialogue (EchoLoc)](https://arxiv.org/abs/2612.21454)（Zhang et al., 2026-12、[本文](https://arxiv.org/html/2612.21454v1)・[著者コード](https://github.com/zwstyt/EchoLoc)）**
  - 何がわかった：声色の全体指定と発話内の感情・強さ・切替時刻の計画を分け、実音との不一致に応じて計画を修正。英中の創作由来18,500組・76.4時間でQwen3-Omniを学習。同一データ/基盤で予測した計画を使う場合と使わない場合のVStyleは4.50対3.95、MOSは4.39対3.87（表2）。36人のヘッドホン評価、240発話・32実話者の別試験も実施。ただしゼロニューラルではなく、Geminiが生成時の音声判定とVStyle採点の両方を担うため自動点は独立した人の評価ではない。推論遅延3.24→3.83秒、メモリ39.2→42.8GB。
  - ラボで何を一つ試す：同じ台詞・同じ話者カセット・同じ合成器で、予測した発話規則（区間ごとの強さや抑揚）を適用する／しないだけの対照を作り、文脈に合う喋りか耳で比較。ニューラルモデルを借りずに、計画の存在ではなく実行の効果を分ける。日本語への適用・研究音声の試聴は未確認。

- **[Acoustic and Production-Based Perspectives on Voice Aging: A Review](https://www.mdpi.com/2624-599X/9/1/1)（Jakubec et al., University of Žilina、2026-12-23公開、[DOI](https://doi.org/10.3390/acoustics0004723040)）**：主に2015–2026年の52一次研究のレビュー。
  - 何がわかった：年齢群で母音長や揺らぎ、女性F0の差が報告されるが、一律なパターンではなく言語・性別・課題・健康状態に依存。評価できた50研究のうち交絡要因を十分に制御したものは0件、年齢群分類の独立コーパスでの検証も確認できず（§7.2.7、結論）。横断比較の主観的年齢と同じ人の加齢を混同しない。新たな合成・ASR実験ではない。
  - ラボで何を一つ試す：MIMIの話者群別の音素規則表と全話者共通表で、話者・コーパスを完全に分けた同一条件の未知話者PERを比較。年齢群の判定精度でなく認識の改善を測り、音量・F0・言語・録音条件を揃える。kawaiiを若さと同一視しない。研究音声未試聴。

- **[SpeechReader: Text LLMs Understand, Edit, and Generate Speech without Ever Hearing It](https://arxiv.org/abs/2612.39974)**（Yi-Jen Shih・Haohe Liu・Puyuan Peng・David Harwath・Abdelrahman Mohamed、2026年12月23日プレプリント、[本文 §3・§4.6・§5・表7](https://arxiv.org/html/2612.39974v1)、[著者試聴](https://atosystem.github.io/SpeechReader-Demo) は接続未確認）
  - **何がわかった：** 音素ごとの尺・F0・音量・F1〜F4・17帯域の相対レベル等を、人もテキストLLMも読める数値テキストにする。話者・音素の代表値ヘッダを除くと6,720音声の話者類似度が平均0.094低下する一方、各音素行のフォルマント除去では0.025低下。独立の数値フィードバックで指定ピッチへ反復調整する実験も成功率98〜100%、平均1.9〜3.6回。ただし認識はWhisper/wav2vec2、復元はGemma-4 E2B・BigVGANであり、ゼロニューラルDSPではない。自然さ・かわいさ・声帯運動の一致も証明していない。
  - **ラボで何を一つ試す：** GenesisのMIMI計測値を話者代表値と音素ごとの値に分け、同一音素・同一時刻で教師対合成の帯域別誤差を読み、数値表の一項目だけ変更→再合成→再計測する。学習外の同一文で原音と変更前後を耳で比較し、誤差低下と声質の一致を別判定する。

- **[Acoustic and Perceptual Differences of Aegyo Speaking Style Across Gender in Seoul Korean](https://doi.org/10.1177/00238309251383547)**（Kim・Dellwo、2025-12-10先行公開、2026巻号、公開要旨確認）
  - **何がわかった：** ソウル韓国語母語話者12名（男女6名ずつ）が通常／愛嬌（aegyo）を発声、韓国語話者49名が愛嬌かどうかを判別。愛嬌では母音が長くなり、話速が遅く、F0平均・最大値が上昇し、母音長とF0の変動が増す傾向。F0レンジの有意差は男性のみ。判別の感度と偏りは話者の性別で異なる。かわいさの好みを直接評定した実験ではなく、英語・日本語への一般化は未検証。
  - **ラボで何を一つ試す：** 同一話者・同一英文の母音長だけを愛嬌風に増やす条件と原文の時間条件を比較し、話速・母音長の変化をF0から分離する。韓国語の結果を英語の正解にせず、語の強勢・明瞭さも記録する。

- **[Contributions of modal and creaky voice to the perception of habitual pitch](https://doi.org/10.1353/lan.2020.0013)**（Davidson、2020年3月号、Cambridge掲載情報2026-01-01、公開要旨確認）
  - **何がわかった：** 米国英語女性話者で通常発声の基音が高い場合、通常発声と声帯の不規則振動（creaky voice）が混じる発話は通常発声だけより低い声と判断された。通常発声の基音が低い話者では同じ傾向が見られなかった。声の好みではなく聞こえる高さの研究であり、要旨から人数・効果量は未確認。
  - **ラボで何を一つ試す：** 同一の高めの声・台本・通常発声F0を固定し、語尾の不規則振動だけの有無で主観的な高さが変わるか比較する。平均F0のみで声の高さやかわいさを代表させない。

### 2026-12-31 — 音から発声動作への逆推定、音韻変化に残る痕跡

- **[Validating Acoustic-to-Articulatory Inversion with Real-Time MRI: From Vocal-Tract Fidelity to Phonetic Consequences](https://arxiv.org/abs/2611.20432v2)（Piyadasaほか、2026-12-17改訂、ICASSP 2027投稿中、要旨確認）**
  - 何がわかった：WavLMでMRI由来の声道8変数を推定し、未知話者で平均相関0.643。狭める位置より狭める程度の推定が得意で、変動幅を過小評価する。再合成は実測変数からの合成に劣らなくても、実際の調音形状の忠実さを保証しない。摩擦音・破擦音で再合成条件の差が大きい。MIMIとはニューラル使用条件が異なる。
  - ラボで一つ試す：同じ教師音の音素判定で、単独区間と前後の調音連動を使う推定を比較し、再合成の音響一致と実際の調音値の証明を混同しない。未知文の短い音素に重点を置く。

- **[Speech planning influences the acoustic realization of phonological alternation: Evidence from morpho-syntactically complex Mandarin Tone 3 sandhi](https://doi.org/10.1016/j.wocn.2026.101501)（Wang & Zhang、Journal of Phonetics 117、2026年7月、[公開本文](https://www.sciencedirect.com/science/article/pii/S009544702600029X)）**
  - 何がわかった：普通話の第三声が第二声へ変化する場合でも、もともと第二声の語と完全に同じ音高推移にはならず、統語境界が強い場合と長い発話で違いが大きかった。選ばれなかった音韻形式の痕跡という著者の解釈。日本語の音素脱落にそのまま一般化できない。
  - ラボで一つ試す：MIMIの短い音素・脱落候補について、前後の音響変化に元の発声規則の痕跡が残るか、同じ語を速度・境界条件だけ変えて比較する。

### 2026-12-31 — 抑揚の豊かさと声の魅力は同じでない

- **[Does speech prosody shape social perception equally for AI and human voices? A 16-attribute rating study](https://doi.org/10.1016/j.chbr.2026.101142)（Chen、Pell、Jiang、Computers in Human Behavior Reports 22、2026年5月、[公開本文](https://www.sciencedirect.com/science/article/pii/S2451958826002162)）**
  - 何がわかった：普通話母語の聴取者40人が人間の声とニューラル複製音声320発話を評価。抑揚・速度などで自信のある話し方は表現力を高めたが、表現力と魅力・快さの関連は人間音声のほうが強く、合成音声の魅力は追いつかなかった。kawaiiや日本語を直接測った研究ではない。
  - ラボで一つ試す：同じGenesis声色・台詞の抑揚を段階的に変え、表現力とかわいさの評定を別にする。抑揚幅が拡大しただけでkawaiiが改善したと判断しない。

### 2026-12-31 — 音を解析して編集可能なDSPコードに戻す隣接研究

- **[From Audio to Editable Code: Bi-Level Neuro-Symbolic Synthesis of Audio DSP Programs](https://arxiv.org/abs/2612.38842)（Zhengyang Ma、2026-12-23投稿、[コード InvDSP](https://github.com/zmk5566/InvDSP)・[著者デモ](https://zmk5566.github.io/InvDSP/)、要旨と実装README確認）**
  - 何がわかった：加工前後の対の音声を入力として、LLMが編集可能な信号処理構造を提案し、勾配不要の数値探索でパラメータを合わせる。12種の音響効果でスペクトル誤差はAstraの音声だけでの探索4.43 dBから2.48 dBへ。出力Faustコードの実行にLLMは不要だが、コード推定にはLLMを使用する。未知話者のTTSやkawaii評価の実証ではない。
  - ラボで一つ試す：既存Genesisレンダラーを固定し、音素別平均ではなく複数の音響成分の変動関係を調整した候補が未学習文へ移るかを検証する。数値探索自体の効果と構造変更の効果を分ける。試聴は未実施。

### 2026-12-31 — 音素破壊（VOICE RULER）：発声動作と連動規則の先行研究

音素を音響素材の最小単位として固定するのでなく、言語上の区別を保ちながら、声帯・唇・舌・鼻への通路の時間的に重なる動作を共通規則で扱う発想。MIMIで逆方向に動作を推定し、Genesisで順方向に合成できるかは研究仮説であり、以下の先行研究がkawaiiの改善を実証したわけではない。ラボ内の音素破壊スレで挙がった文献を整理。

- **[Articulatory Phonology: An Overview](https://doi.org/10.1159/000261913)（Browman & Goldstein、1992、Phonetica 49、出版社要旨確認）**
  - 何がわかった：発音上の対立を、時間幅を持つ調音動作とその重なりで表す理論。異音や流暢発話の変化を、発声器官の動作同士の関係として説明する。
  - ラボで一つ試す：「ランプ／ランク／ランド」で、鼻への開通・後続閉鎖位置・声帯の振動を独立した時間軌道として記述し、音素対別の波形表なしで共通規則が働くか調べる。

- **[Articulatory movements in VCV sequences](https://doi.org/10.1121/1.381480)（Gay、1977、JASA 62、[著者論文のPDF索引](https://haskinslabs.org/sites/default/files/files/Reprints/HL0220.pdf#page=1)・要旨確認）**
  - 何がわかった：2話者の母音・子音・母音（/i,a,u/ と /p,t,k/）のX線動画計測で、次の母音に向かう調音は子音閉鎖中に既に始まっていた。隣接区間での測定であり、全発話への外挿は不可。
  - ラボで一つ試す：/api/ と /apu/ の閉鎖中に舌の目標を先に変え、破裂後の母音の立ち上がりと閉鎖前後の取りこぼしを比較する。

- **[Coarticulatory Patterns and Degrees of Coarticulatory Resistance in Catalan CV Sequences](https://doi.org/10.1177/002383098502800201)（Recasens、1985、Language and Speech 28、要旨確認）**
  - 何がわかった：カタルーニャ語の18子音×8母音の音響分析で、隣接音の影響を受ける程度が音によって異なり、調音動作の制約の強さと関係するという説明を提案。
  - ラボで一つ試す：一律の連動係数にせず、摩擦音の狭め方と母音の共鳴のように、何を守り何を動かせるかを分け、未学習の接続で比較する。

- **[Articulatory–acoustic kinematics: The production of American English /s/](https://doi.org/10.1121/1.3514537)（Iskarous、Shadle、Proctor、2011、JASA 129、[公開本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC3070998/)）**
  - 何がわかった：米語24話者のX線マイクロビームデータでは、特定の文脈で顎が動いても舌先が補って摩擦音の狭め幅を保った。音響値が安定していても器官の連動がないとは限らない。
  - ラボで一つ試す：/s/ に続く母音を変えても摩擦音の狭め幅を一定に保つ補償則を、独立パラメータ方式と比較し、同じ音素が維持されるか検証する。

- **[Synthesis of breathy vowels](https://www.isca-archive.org/scst_1990/hermes90_scst.html)（Hermes、1990、SCST、要旨確認。既収録の1991年「Some research methods」と関連）**
  - 何がわかった：周期的な音源と同じ周期で時間包絡を変えた息雑音は、定常雑音よりも母音の響きに一体化して聴こえる。息の強さだけでなく周期内での時間関係が重要。
  - ラボで一つ試す：音素破壊スレの周期同期高域補正で、同じ総エネルギーのまま同期／位相ずれを比較し、感素としての可愛さへの寄与は別途検証する。

- **[機械学習と音声生成：音声波形モデリングの進展](https://www.jstage.jst.go.jp/article/sicejl/58/12/58_951/_pdf)（戸田智基、2019、計測と制御58巻12号、解説）**
  - 何がわかった：波形接続法と音源・共鳴を分離した数理モデル、深層学習方式を整理する解説。ダイフォンのような隣接音の中央間を扱う接続単位と調音動作の連動規則を区別するための背景資料。
  - ラボで一つ試す：ダイフォンの組合せを保存する方式と発声動作のジョイント規則を、同じ未学習の音素連鎖で比較し、必要なデータ量と再現性の両方を測る。

- 既収録の関連する2論文：[Saltzman & Munhall（1989）Task Dynamics](https://doi.org/10.1207/s15326969eco0104_2)（発声動作の重なりと時間制御）と[Birkholz（2013）子音・母音の調音結合モデル](https://doi.org/10.1371/journal.pone.0060603)（母音文脈に基づく子音声道形状の合成）。重複掲載せず、この研究テーマから参照できるよう整理。
- 発音の参考資料：[東京外国語大学 日本語の「ん」](https://www.coelang.tufs.ac.jp/mt/ja/pmod/practical/02-03-01.php)。論文ではなく教材。後続音に応じる撥音の調音位置の確認用。

## 音声評価AIが本当に抑揚を判定したか / Auditing the evaluator

- **[Auditing Prosodic Faithfulness in Audio-LLM Speech Emotion Explanations](https://arxiv.org/abs/2612.43503)**（Byun, Kim & Jang、2026-12-27、AAAI-27 accepted preprint、[本文](https://arxiv.org/html/2612.43503v1)、[著者コード](https://github.com/hjbyun25/prosodic-faithfulness-audit)）
  - 何がわかった：英語演技音声の IEMOCAP・CREMA-D・RAVDESS を使い、原音・文字・抑揚を維持した再合成・高さと音量の変化を平坦にした同方式の再合成を比較。Qwen系は同文感情認識で78–92%だったが平坦化に鈍感で、32–47%の発話で判定がほぼ変わらないのに声の出し方を理由に挙げた。Kimi-Audioは2コーパスで平坦化に有意な反応があった。感情判定についての結果で、かわいさや全音響特徴の判定能力を直接検証したものではない。
  - ラボで一つ試す：既存Genesisの同一台詞を高さ・音量だけ変えた対照音声にし、評価器のスコアが意図した一変数の変更に再現性をもって反応するかを先に検証。「かわいさの理由」の説明文やASR点数だけを合成音の採用条件にしない。

## 声の平均性と個人の好み / Voice typicality is not a universal preference

- **[No evidence that averaging voices influences attractiveness](https://doi.org/10.1038/s41598-024-61064-9)**（Ostrega et al.、2024、Scientific Reports、[本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC11076608/)・[実験データと解析](https://osf.io/pxc82/)）
  - 何がわかった：複数話者を合成した平均声は個性が弱く評価されたが、別の99人の評価者による魅力度では平均化に有意な主効果なし。従来の平均声優位説とは異なる結果。かわいさや同一話者内の声色の学習を直接測ったものではない。
  - ラボで一つ試す：既存の同一人物・同一台詞で、特徴を残した合成と平均化した検証用合成の個性と好みを別々に比較。平均化を採用の前提にしない。

- **[Social voice judgement is dyadic: Acoustic typicality and interpersonal similarity interact](https://doi.org/10.1111/bjop.70089)**（Bruggisser, Hervais-Adelman & Roswandowitz、2026-06-03、British Journal of Psychology、[本文](https://bpspsychub.onlinelibrary.wiley.com/doi/10.1111/bjop.70089)）
  - 何がわかった：ドイツ語圏110人が女性30話者の挨拶音声を評価。音響的典型性に加え、聴き手と話者の性格の近さが、特に非典型的な声の魅力・好感・信頼の評価に関係した。観察的関連で、平均化すると魅力が増すという因果証明でも日本語kawaiiの評価でもない。
  - ラボで一つ試す：同一台詞・音量を揃えた声質違いで、好みの個人差を保存し、平均だけでキャラクターの個性を淘汰しない。

## 音素内の時間構造と合成音評価 / Within-phone structure and speech assessment

- **[Subphonetic Acoustic Modeling via Optimal Transport for Pronunciation Assessment](https://arxiv.org/abs/2609.13694)**（Geng, Li, Saito & Minematsu、2026-09-12、[本文](https://arxiv.org/html/2609.13694v1)・preprint）
  - 何がわかった：音素を順序付きの内部状態に分けるニューラル認識法。英語LibriSpeech約972時間を学習し、正解台本なしのBuckeye 40話者の分割R値が73.82（20ms版、Charsiu 70.02）、音素誤り率も29.74%（Charsiu 31.83%）。一方10ms版では音素誤り36.53%に悪化するため、境界と認識の両方の評価が必要。DSPでの効果は未検証。
  - ラボで一つ試す：既存MIMIの動的計画法で、同じ音素表の各音素に開始・中心・終端という順序付き状態を与え、未学習の音素連鎖で境界誤差とPERを別採点する。

- **[Objective Evaluation of Prosody and Intelligibility in Speech Synthesis via Conditional Prediction of Discrete Tokens](https://doi.org/10.1109/OJSP.2026.3653666)**（Ulgen et al.、2026、IEEE OJSP、[本文](https://arxiv.org/html/2509.20485v2)・[著者コード](https://github.com/rsmlgen/TTScore)）
  - 何がわかった：英語TTSをニューラル音声トークンによる内容評価と高さの自然さの評価に分離し、SOMOS、VoiceMOS、TTSArenaで従来の指標より人間の総合評価との相関が強かった。高さを乱した再合成にも反応。抑揚側は主にF0で、リズム・息・日本語・kawaiiは未検証。
  - ラボで一つ試す：英語の同一Genesis音素列で、言葉を保ちF0曲線だけ変えた対照を利用し、内容スコアと抑揚スコアが混同されないか検証。ニューラル評価器を本番採否の決定者にはしない。

### 声道正規化：年齢差と発音差を混同しない（2026-12-31 追記）

- **Normalization of the acoustic vowel space across development: Evaluating ratio measurements for children's speech** — Henry, Bent & Munson, JASA 160 (2026-12-22), 5024–5041. [原典](https://doi.org/10.1121/10.0047694)
  - 何がわかった：米語5〜17歳の既刊フォルマント群平均（原データ228名、解析は7年齢×2性別×4母音の56集計値）では、母音系全体のF1/F2比を使うVAI/FCR（互いに逆数）は母音空間面積より年齢間の変動が小さく、単純なF2/F1はF2−F1に有意な優位なし。Neareyの一様倍率補正は面積の変動を減らすが発達情報も弱める。個人の識別・ASR精度やkawaiiは未評価。
  - ラボで何を一つ試す：MIMI R20のVesselOp補正前後で未学習話者の母音混同行列を比較し、認識に不要な声道スケールとGenesisに残すべき個性の情報を別に記録する。群平均から個人の音素規則は作らない。

- **Vocal-tract length estimation from vowel formants benchmarked against acoustic pharyngometry** — Friedrichs et al., JASA 159 (2026-06), 5650–5666. [原典](https://doi.org/10.1121/10.0044192) / [著者要旨](https://pubmed.ncbi.nlm.nih.gov/42329038/)
  - 何がわかった（要旨確認）：成人42名の実測声道長と40万超の母音中央フレームのF1–F4を比較。従来推定は短い声道を長め・長い声道を短めに見積もる傾向があり、二段階線形補正で母音別MAE中央値0.39cm、外部検証R²中央値0.83。話者単位の一致限界は約±0.9cmで、個人の厳密な解剖推定ではない。
  - ラボで何を一つ試す：MIMIの声道倍率推定を実装し直すのではなく、現行推定の未学習話者での誤差・母音別性能を既存補正なし条件と比較する。音響正規化の有効性と解剖学的な正確さを同一視しない。

### 極小ASR・MIMIの比較相手（2026-12-31 追記）

- **A probabilistic framework for segment-based speech recognition** — Glass, 2003, Computer Speech & Language 17, 137–152. [本文](https://sls.csail.mit.edu/publications/2003/glass.csl2003.pdf)
  - 何がわかった：MIT SUMMITの可変長音素区間・境界を使った探索。Table 1のlandmark+anti-phoneは英語TIMIT core testの39音素PER 24.4%。R21の日本語JSUT同一話者15文24.28%と直接同等とはいえない。
  - ラボで何を一つ試す：R21の境界スコアを同一の未学習話者・音素列データで評価して削除率と挿入率を別々に見る。

- **PocketSUMMIT: Small-Footprint Continuous Speech Recognition** — Hetherington, Interspeech 2007. [本文](https://www.isca-archive.org/interspeech_2007/hetherington07_interspeech.pdf) / [実装概要](https://publications.csail.mit.edu/abstracts/abstracts07/ilh/ilh.html)
  - 何がわかった：ガウス平均5bit・分散3bitを1バイトに詰め、約2千語の英語天気予報ドメインで音響・FST・トライグラム合計1.7MB、DLL130kB、400MHz ARMでほぼ実時間。自由音素認識や無辞書の成績ではない。
  - ラボで何を一つ試す：現行MIMIのfloat16テーブルを同じ音素モデルのまま可逆な量子化前後で比べる（精度保証せず、実コード・実メモリ・テーブルの意味を分離）。

- **GMM-based acoustic modeling for embedded speech recognition** — Lévy, Linarès & Bonastre, Interspeech 2006. [論文](https://www.isca-archive.org/interspeech_2006/levy06_interspeech.html)
  - 何がわかった：フランス語数字・車内指令の限定語彙で共通GMMと状態別変換を利用、6千パラメータで数字誤り3.22%・コマンド誤り5.01%（別評価）、11千で各2.52%・4.14%。バイト数ではない。約100時間120話者のBREFで事前学習し、適応用と試験用話者を分離。
  - ラボで何を一つ試す：共通分布＋音素別変換をR21の共有精度行列方式と同一容量・同一話者分離で比較する。

- **Compact acoustic model for embedded implementation** — Park & Ko, Interspeech 2004. [本文](https://www.isca-archive.org/interspeech_2004/park04c_interspeech.pdf)
  - 何がわかった：韓国語の音響HMMで状態の混合重みを量子化し、544kB/340kBでWER1.23%/1.69%（限定タスク、一般音声PERではない）。452語の話者非重複試験とは別に車内指令データも評価。
  - ラボで何を一つ試す：MIMIの精度行列と混合重みを別々に量子化し、混同の増加と計算時間を測る。

- **Oído: Open-Vocabulary Speech Recognition on a $5 Microcontroller without a Neural Accelerator** — 2026-10, [arXiv:2610.13447](https://arxiv.org/abs/2610.13447)（ニューラル比較枠、要旨確認）
  - 何がわかった：ESP32-S3上の英語Conformer CTC、INT4版8.3MB。ニューラルアクセラレータなしはニューラル重みなしではない。物理ボード上の処理時間は音声長の1.97倍で、リアルタイム未達。言語モデルなし・あり、量子化版を分けて比較。
  - ラボで何を一つ試す：MIMIの同一ハード上の処理時間、音響テーブルサイズ、実行コード、ピークRAMを別々に記録する。

- **Comparison of Low Footprint Acoustic Modeling Techniques for Embedded ASR Systems** — Leppänen & Kiss（Nokia Research Center）, Interspeech 2005. [本文](https://www.isca-archive.org/interspeech_2005/leppanen05_interspeech.pdf)
  - 何がわかった：欧州7言語の75音素の非ニューラルHMM、各言語約120語の孤立単語試験（合計約4万語）。16混合・4bit特徴別分布コードブックで密度とコードブック合計71kB、清浄音で単語正解率97.19%（非圧縮1.1MBで97.33%）。8混合・4bitで36kB／96.41%。辞書・実行コード・全RAMのサイズではなく、自由音素列PERとも異なる。雑音・教師付き適応では別の量子化方式が優位。
  - ラボで何を一つ試す：MIMIの音素別混合分布を特徴別コードブックの参照番号で表す実験を独立条件で行い、同じ話者分離・PERと雑音耐性・容量で比較する。

- **Fast adaptation of GMM-based compact models** — Lévy, Linarès & Bonastre, Interspeech 2007. [本文](https://www.isca-archive.org/interspeech_2007/levy07_interspeech.pdf)
  - 何がわかった：共通音響GMMと音素状態別変換を分け、未学習160話者それぞれの別録り1〜5文で共通GMMの平均のみ適応。音素別変換は据え置きで、音素アラインメントも不要。フランス語車内限定指令11136本において、6千パラメータの最良条件で指令誤り5.11%→4.48%（5文適応）、11千モデル4.01%→3.64%。基礎学習BREF約100時間＋2712指令音声。自由音素列認識は未検証。
  - ラボで何を一つ試す：MIMIに話者共通変換だけの適応を比較条件として設け、別録りの少量音声で個人認識PERが改善するかを、音素規則は固定したまま測る。

- **A New State-dependent Phonetic Tied-Mixture Model with Head-Body-Tail Structured HMM for Real-time Continuous Phoneme Recognition System** — Park & Ko, Interspeech 2006. [本文](https://www.isca-archive.org/interspeech_2006/park06b_interspeech.pdf)
  - 何がわかった：韓国語452語セット中の単母音（複母音は統合）を話者非重複で評価。音素中央は共通、前後端は隣接音素に依存させるHMMでPER22.54%→9.58%。通常の分布共有では19.74%まで悪化したが、最初・最後の状態のガウス分布を共有対象から外すと9.21%（2,008分布）、可変コードブックで9.11%。母音・口パク向けの結果で全音素自由認識ではない。モデル全体のバイト数・実行測定は本文に明示されていない。
  - ラボで何を一つ試す：MIMIの音素中央は共有したまま、異音素との境界だけ別分布にして、同一テーブル容量・話者分離条件でPERと削除率を比較する。

- **Spectrogram reading knowledge applied in HMM speech recognition** — Anya Varnich Hansen, NORSIG 1998. [著者要旨・書誌](https://www.isca-archive.org/norsig_1998/hansen98b_norsig.html)（本文未確認）
  - 何がわかった：TIMIT音素を区別する14の調音・音響上の特徴に対応するパラメータをHMMに入力。大分類ではMFCCより良く、話者差にも強いと報告する一方、音素認識ではMFCCが優位。数値・話者分割・モデルサイズは要旨だけでは未確認。
  - ラボで何を一つ試す：MIMIで読みやすい調音特徴を候補絞り込みにだけ用い、音素の最終判定を音響特徴のままにする条件と、調音特徴単独を同じ話者分離で比較する。

- **Recognition of voiced sounds with a Continuous State HMM** — Houghton, Champion & Weber, Interspeech 2015. [本文](https://www.isca-archive.org/interspeech_2015/houghton15_interspeech.pdf) / [DOI](https://doi.org/10.21437/Interspeech.2015-196)
  - 何がわかった：声道のフォルマント目標とその間の連続的な遷移を、離散的な音素履歴と連続状態が共存する統計モデルで認識する。TIMIT VTRの有声区間に限り、音響110パラメータ＋音素bigram529パラメータで音素誤り率51.8%。1話者8発話（20秒未満）を学習・認識の両方に用いた実験であり、汎化成績でも全音素認識でもない。VTRのフォルマント軌跡を利用し、実行全体のバイト数は示されない。
  - ラボで何を一つ試す：音素を境界で独立させる代わりに、音素の目標値と連続遷移を共有し、未学習話者における有声／無声それぞれの誤りと容量を別々に評価する。

- **Between recognition and synthesis — 300 bits/second speech coding** — Ismail & Ponting, Eurospeech 1997. [本文](https://www.isca-archive.org/eurospeech_1997/ismail97_eurospeech.pdf) / [DOI](https://doi.org/10.21437/Eurospeech.1997-182)
  - 何がわかった：非ニューラルのHMMで音素より細かい64種の音響区間を取り出し、区間・長さ・ピッチ等から規則表でフォルマント合成する音声コーデック。破裂音の閉鎖・破裂・息を分離したモデルで区間誤り率3.8%、単語誤り率7.4%、伝送平均262 bit/s。同一話者の異なる39訓練・10試験録音、500語の限定語彙の文脈であり、伝送量は音響モデル容量ではない。音質は著者の非公式試聴のみで2400 bit/s LPCより劣った。録音から話者表や合成規則を自動抽出する機能は将来課題、実装・試聴公開は未確認。
  - ラボで何を一つ試す：MIMIの破裂音を閉鎖・破裂・息に分けた区間表と通常音素表を、未学習発話の境界誤差とPER、およびGenesis再合成での聞き取りやすさで比較する。

- **A Statistical Phonemic Segment Model for Speech Recognition Based on Automatic Phonemic Segmentation** — Aizawa & Furuichi, ICSLP 1998. [本文](https://www.isca-archive.org/icslp_1998/aizawa98_icslp.pdf) / [DOI](https://doi.org/10.21437/ICSLP.1998-171)
  - 何がわかった：6種の音響指標で自動区間分割し、安定部・移行部・区間全体から適切な5フレームを選んで連続するガウス混合分布にした。日本語男性10人4920語・34430音素の閉じた実験で音素正解率90.23%、テンプレート80.39%、通常HMM89.49%。同じ録音を訓練とテストに使用（テンプレートだけは同一入力を候補から除く）したため汎化精度とは言えず、実行容量・ソースは未確認。
  - ラボで何を一つ試す：MIMIの固定時間系列に対して、5点の選び方だけを安定部／境界中心／区間等分に切り替え、同じ容量・未学習話者でPERを比較する。

- **A reliable technique for detecting the second subglottal resonance and its use in cross-language speaker adaptation** — Wang, Lulich & Alwan, Interspeech 2008. [本文](https://www.isca-archive.org/interspeech_2008/wang08h_interspeech.pdf) / [DOI](https://doi.org/10.21437/Interspeech.2008-383)
  - 何がわかった：声門の下の気道の第2共鳴（Sg2）をF2軌跡とF3から推定。英西バイリンガル6〜7歳20人の同一話者内変動係数は英0.009・西0.008・言語間約0.008。英語限定単語認識で、英4語／西5語から話者適応すると通常VTLNの単語正解率86.85%／75.01%に対しSg2で86.59%／85.97%。言語横断の手がかりだが成人・日本語自由音素列・kawaiiでの検証ではない。
  - ラボで何を一つ試す：MIMI R22の単一声道補正係数の推定だけにSg2を用いる比較群を作り、別言語への持ち越しと未学習話者PERを測る。Genesisでは言語と話者規則の分離検証に使う。

- **Bark-shift based nonlinear speaker normalization using the second subglottal resonance** — Wang et al., Interspeech 2009. [本文](https://www.isca-archive.org/interspeech_2009/wang09b_interspeech.pdf)
  - 何がわかった：F2周波数の跳びだけでなく共鳴付近の5〜12 dBの強度の落ち込みも参照しSg2を推定、非線形周波数軸補正を行う。成人男性55人で学習・子ども50人の数字列識別でPLPCCのWER37.47%から、数字1個による適応で5.17%（通常の最尤Bark補正6.21%）。ただし適応発話は試験集合から選択、フォルマント軌跡は目視確認・必要に応じ修正しており、自動の未知話者自由音素認識での再現性は未確認。
  - ラボで何を一つ試す：声道補正を線形と非線形（Bark軸）で比較し、同一コーパスと完全に独立した適応録音で評価。F2軌跡の手直しなしの成績も明示する。

## 発声の連動を音素認識と演技へつなぐ（2026-12-31）

- **[On Acquiring Speech Production Knowledge from Articulatory Measurements for Phoneme Recognition](https://doi.org/10.21437/Interspeech.2009-428)**（Neiberg・Ananthakrishnan・Blomberg、2009、[本文](https://www.isca-archive.org/interspeech_2009/neiberg09_interspeech.pdf)）
  - わかったこと：MOCHA の英語460文・男女2話者、学習時のみ7個のEMAセンサーの軌跡と音響を結合する非ニューラルHMM。音声だけから調音状態を平均71.5%推定する一方、音素正解率は女性58.41→58.65%、男性58.97→60.13%（男性のみ有意）。同自由パラメータ数では基準HMMと同等以下、摩擦音は悪化。未知話者への一般化・kawaii・モデル容量は未検証。
  - ラボで試す：Genesis Atom の調音状態を MIMI の補助状態にする場合、同一容量・同一 held-out 音素列で基準と比較し、母音と摩擦音を独立集計。調音推定ができることと認識改善を同一視しない。
- **[Consonant Recognition with Continuous-State Hidden Markov Models and Perceptually-Motivated Features](https://doi.org/10.21437/Interspeech.2015-418)**（Weberほか、2015、[本文](https://www.isca-archive.org/interspeech_2015/weber15_interspeech.pdf)）
  - わかったこと：TIMIT の既知境界で切り出した13種類の主に無声子音。5 ms窓の9帯域エネルギー＋音長の10次元で区間分類72.51%。連続子音列（学習29,959区間・試験10,694区間）では平坦LMのPER44.4%、2-gramを入れた別条件で30.8%（MFCC単状態HMM38.8%）。自由発話全文のASRではなく、モデルファイルサイズも報告なし。
  - ラボで試す：R22の52選択特徴に対し、無声子音だけ2–5 ms帯域エネルギー＋音長を使った容量一定のアブレーション。既知境界分類と自由音素列を分離する。
- **[The Role of Voice Quality in the Perception of Prominence in Synthetic Speech](https://doi.org/10.21437/Interspeech.2019-2761)**（Murphyほか、2019、[本文](https://www.isca-archive.org/interspeech_2019/murphy19_interspeech.pdf)）
  - わかったこと：英語母語話者42人が、アイルランド英語の男性1話者由来の一文を3声質・2焦点で操作（252回答）。F0と長さは同一に保ち、声門波形Rdだけで強調箇所をより張った声に、前後をより緩い声に変えた。絶対変位は声質による違いがあるが、対数尺度では有意差なし。強調の研究であって好み・kawaiiの証明ではない。
  - ラボで試す：考素で強調を入れる母音のF0と長さを固定し、声門波形の張りと前後の緩みのみ連動させる対照を作る。単独音の強さだけでなく文脈で耳の印象を比較する。

## 小容量の統計音響モデルと話者ごとの声質（2026-12-31）

- **[Low Memory Acoustic Models for HMM Based Speech Recognition](https://doi.org/10.21437/Eurospeech.2003-683)**（Lahti・Viikki・Vasilache、Nokia Research Center、2003、[本文](https://www.isca-archive.org/eurospeech_2003/lahti03_eurospeech.pdf)）
  - わかったこと：英・仏・葡・西の孤立単語認識。非ニューラルGMM-HMMの分散を64種類のベクトルに共有化したあと再推定し、平均値を6ビット化。音響モデル248.1→55.6 kB、未適応・清音の平均単語正解率95.5→95.5%、雑音90.1→90.0%。辞書や実行時RAM込みの容量ではなく、自由音素列のPERとも異なる。著者の実験でありコード・学習済みモデルは未確認。
  - ラボで試す：MIMIの二次係数表の共有化と再推定、量子化を個別にアブレーションし、同じ未見発話のPER・容量・速度に対する変化を測る。読み解ける表を保持し、評価条件の異なる正解率を直接比較しない。
- **[A System for Mandarin Short Phrase Recognition on Portable Devices](https://www.isca-archive.org/iscslp_2004/xu04_iscslp.html)**（Xuほか、香港科技大・清華大、2004、[本文](https://www.isca-archive.org/iscslp_2004/xu04_iscslp.pdf)）
  - わかったこと：中国語電話音声37,326文で64単音素と無音の離散HMMを学習、233短句辞書の900発話を試験。モデル269 kB、単語正解率83.0%、復号時間0.89倍実時間（比較の連続HMM264 kB、84.7%、4.35倍）。雑音環境でフレームSNRに応じ音響スコアの重みを変えるとWER23.1→19.6%。自由文・自由音素列ではなく、実行コード・モデル公開は未確認。速度測定機種は当該表に明記なし。
  - ラボで試す：実音声の摩擦音や子音を消す雑音除去ではなく、音響尤度の信頼度だけをSNRに応じ重み付けする隔離比較。R22の同じ独立試験で静音・雑音それぞれのPERを測り、清音悪化や子音脱落を確認する。
- **[Voice Source and Vocal Tract Variations as Cues to Emotional States Perceived from Expressive Conversational Speech](https://doi.org/10.21437/Interspeech.2007-49)**（Mori・Kasuya、2007、[本文](https://www.isca-archive.org/interspeech_2007/mori07_interspeech.pdf)）
  - わかったこと：日本語の自然対話、女性4・男性2話者の1,439発話を分析。女性3人では息漏れに関係する非周期帯域が不快な発話に多く、一人は親しげな小声にも使用した。別の女性の「あ／ああ」では快評価とF1/F2の相関が0.67/0.68。他の5人では資料不足または有意でなかった。声質変化は話者と文脈次第で、kawaiiそのものを測った研究でも因果実験でもない。
  - ラボで試す：同一声・同一台詞・F0・長さ・音量を揃えて、息の非周期成分の帯域境界だけを変える。話者別・演技別に快／親しみ／kawaiiを独立評価し、平均で個性を消さない。

### 極小の音響モデルと声帯パルス（2026-12-31 22:08 JST 追記）

- **[Lingunia World of Learning](https://www.isca-archive.org/slate_2015/matthes15_slate.pdf)** — Matthes, Petrick & Hain（Linguwerk, SLaTE 2015、本文確認）。[メーカーの仕様書](https://www.linguwerk.de/wp-content/uploads/2021/04/picardasr-online.pdf)。
  - 何がわかった：ぬいぐるみの対話用 Picard ASR はニューラルなしの39次元MFCC・共有GMM64個・3状態のモノ/トライフォンHMM、40MHzマイコン、FLASH合計90kB（コード60kB＋ASRモデル30kB）、RAM15kB。64候補まで同時照合する文法型の認識で、自由音素列・自由文の認識成績ではない。メーカー/著者公表、ソースや公開モデルと再現可能な評価セットは未確認。
  - ラボで何を一つ試す：MIMIの音響スコア表のうち、音素間で共有可能な分布だけを束ねる方式を現行の自由音素列PERとバイト数を固定して比較。文法で候補を制限して精度を上げる比較は別枠。

- **[Low Complexity Speaker Independent Command Word Recognition in Car Environments](https://doi.org/10.1109/ICASSP.2000.862089)** — Riis & Viikki（Nokia, ICASSP 2000、[著者論文全文](https://www.researchgate.net/publication/3859243_Low_complexity_speaker_independent_command_word_recognition_in_car_environments)確認）。
  - 何がわかった：英語WSJCAM0で学習後、車内約1.1万発話で環境適応、別の300人超・30コマンド（各条件9千発話超）で評価。6千パラメータのHNN（各状態の39特徴の線形和＋シグモイド、ニューラル分類器をHMMに組み込む）と84千パラメータHMMの適応後平均単語正解率は91.6%対91.8%。8bit化で認識率低下1ポイント未満と報告、モデル約6kB。ただし未適応の雑音ではHNNの方が悪く、限定語彙でありGlassbox非ニューラルの実証ではない。コード・学習済み表未確認。
  - ラボで何を一つ試す：MIMIの既存線形スコアに文脈や二次項を足す前の最小モデルと比較し、未知話者・雑音ごとのPERを分離して必要な係数だけ調べる。

- **[Perceptual Optimization of an Enhanced Geometric Vocal Fold Model for Articulatory Speech Synthesis](https://doi.org/10.21437/Interspeech.2019-2410)** — Birkholz, Drechsel & Stone（Interspeech 2019、[本文](https://www.isca-archive.org/interspeech_2019/birkholz19_interspeech.pdf) §3–4）。
  - 何がわかった：ドイツ語母語聴者30人、男女合成各5単語・声帯設定405通り。女声側15人の自然さ評価で、上下声帯縁の位相差50°・緩い周期内波形の非対称性（s=0.2）・微小な交互振幅変化（d=0.05）の組合せが最高2.1/3、極端な非対称性は概して好まれない。位相差単独の影響は小さめ。VocalTractLabの幾何型声帯モデルに限る結果で、かわいさや特定声優の近さは測っていない。
  - ラボで何を一つ試す：Genesisの同じ声・文章・F0・音量・声道設定で周期内開閉の非対称性だけを段階的に動かし、ブザー感と息の一体感の聴き比べ。声帯の幾何入力をそのままGenesisの係数値に流用しない。

### 話者補正で保つべき音の細部・好みの個人差（2026-12-31 23時台）

- **[Speaker Normalization in the MFCC Domain](https://www.isca-archive.org/icslp_2000/cox00_icslp.pdf)** — Stephen Cox（ICSLP 2000、本文 §3–5）。
  - 何がわかった：英語WSJCAM0、20話者・1,928文・131,663音素。非ニューラル単一ガウス3状態HMMの平均を話者のMFCCに合わせて周波数帯別に移動すると、教師付き2発話の適応で音素正解率42.8→45.2%（26帯別移動、著者の評価は適応文も含む）。逆に入力特徴そのものを直接適応させた方式は尤度が上がったのに正解率は約3分の1へ低下し、高次ケプストラムの細部が平滑化された。 
  - ラボで何を一つ試す：MIMIで入力を平滑化する補正と規則表側の可逆な周波数移動を分離し、未学習話者のPERと失われる音響細部を測る。尤度の改善を採用理由にしない。

- **[Speaker normalization for template based speech recognition](https://www.isca-archive.org/interspeech_2009/demange09_interspeech.pdf)** — Demange & Van Compernolle（Interspeech 2009、本文 §4–5）。
  - 何がわかった：WSJ 284話者・280万音素テンプレート、5千語制約付き連続文評価。文単位の声道長補正（男女別GMMの尤度で周波数移動を推定）によって同じ性別の候補に偏る率75→60%、候補提供話者210→230人、著者集計でWERが約10%相対改善。HMM候補グラフ＋単語言語モデルを使う大型テンプレート方式で、MIMIの小型自由音素列と同条件ではない。
  - ラボで何を一つ試す：男女を固定カテゴリで別辞書化する前に、学習・試験の双方に同じ周波数補正を適用した際の候補分布と未知話者PERを比較し、必要な規則数の削減につながるか調べる。

- **[Personalized Quantification of Voice Attractiveness in Multidimensional Merit Space](https://www.isca-archive.org/interspeech_2017/obuchi17_interspeech.html)** — Yasunari Obuchi（Interspeech 2017、[本文](https://www.isca-archive.org/interspeech_2017/obuchi17_interspeech.pdf) §4）。
  - 何がわかった：日本語「いらっしゃいませ」115学生、聴者18人の3択から1,388ペア比較を得た。単一魅力度と違い、声の2次元位置＋聴者ごとの好み方向を推定すると、順位一致指標 Kendall τb が0.622→0.705。音響特徴による予測では0.566→0.653。ただし全データで評価値を推定後に特徴量の予測を10分割評価する半開放試験で、完全な未知音声・未知聴者・英語kawaiiの検証ではない。
  - ラボで何を一つ試す：既存の聴き比べ判定を一律に平均せず、声質・動き等の異なる好みが交差する場合を保った少次元の比較モデルを検証。過去に未提示の音声だけで予測を検算する。

- **[Perception of vocal attractiveness by Mandarin native listeners](https://www.isca-archive.org/speechprosody_2018/xu18_speechprosody.pdf)** — Anqi Xu & Albert Lee（Speech Prosody 2018、本文 §2–4）。
  - 何がわかった：中国語母語の成人聴者32人（各性16人）が男女各108合成刺激の異性声を評価。女声では息のある声が押しつぶした声やきしみ声より好まれ、同じ合成条件でF0±2半音のペア差は有意でない一方、母音共鳴の間隔を広げすぎる条件とF0変動幅を0.25倍に狭める条件は不利。VocalTractLab男性声のPraat変換で作った女声、一文・魅力評価でありkawaiiではない。
  - ラボで何を一つ試す：英語・日本語・中国語の声を比較する時、F0上昇を一律なかわいさの規則とせず、同一文章・声色のまま抑揚幅だけ独立に変化させる。

### 2027-01-01 JST — 省メモリ音響モデル・音素間依存・声門と声道の分離

- **[Quantizing mixture-weights in a tied-mixture HMM](https://doi.org/10.21437/ICSLP.1996-470)** — Gupta・Soong・Haimi-Cohen（Bell Labs、1996、[本文](https://www.isca-archive.org/icslp_1996/gupta96_icslp.pdf) Tables 1–9）。
  - 何がわかった：41サブワードモデルの学習に電話音声12,140句、評価は指令8種431発話。重みの小さい混合成分を単純に削ると正解率92.8→62.2%まで落ちる設定があった一方、低重みのまとめと入力別候補絞り込みでは92.8→92.6%。別の車内連続数字課題では128値量子化＋候補絞り込みで数字正解率95.5→95.2%、数字列81.0→80.3%。混合重みの記憶量約1/3、計算・メモリアクセス約60–80%減は著者の報告（モデル全体のサイズではない）。自由音素列認識ではない。
  - ラボで何を一つ試す：MIMIの実測に効く係数を単純削除せず、値の共有・量子化と入力別候補削減を独立に比較し、未知話者PERと表サイズ・実時間を同時に記録する。

- **[Speech intelligibility derived from time-frequency and source smearing](https://doi.org/10.21437/Interspeech.2005-287)** — Irino・Satou・Nomura・Banno・Kawahara（2005、[本文](https://www.isca-archive.org/interspeech_2005/irino05_interspeech.pdf) §3）。
  - 何がわかった：日本語聴者12名を6名ずつに分け、低親密度の4モーラ語を男女各1話者から作成、各条件100刺激。STRAIGHT＋DCTで時間方向の変化・周波数方向の精細さ・声源周期を別々に粗くした。清音声源と中間的な拡散声源の単語了解度は近く、ささやきにした条件で約15ポイント低下。時間変化の制限は特に子音を損ない、音素/モーラの正答は独立ではなかった。静音下の聞き取り実験であり、声色やkawaiiの不変性は示さない。
  - ラボで何を一つ試す：Genesisの時系列間引きとMIMIの特徴量縮約に共通の刺激を作り、時間変化の上限・声源のみの拡散を分離して、音素誤りと声色の聴取結果を別々に比較する。

- **[GFM-Voc: A Real-Time Voice Quality Modification System](https://www.isca-archive.org/interspeech_2019/perrotin19_interspeech.html)** — Perrotin・McLoughlin（2019、[本文](https://www.isca-archive.org/interspeech_2019/perrotin19_interspeech.pdf)、[著者のデモ](https://www.gipsa-lab.grenoble-inp.fr/~olivier.perrotin/_gfmVoc_en.html)、[分析コード](https://github.com/operrotin/GFM-IAIF) LGPL-3.0-or-later表記）。
  - 何がわかった：WAV/マイクの信号から声門3次・声道46次の線形予測フィルタと励振信号を分け、母音フォルマントと声門共鳴・傾斜を独立に編集する非ニューラル方式。44.1kHz、2012年Intel i7 MacBook Proで遅延46ms（著者報告）。学習不要の解析・再合成デモであり、励振残差を再利用するので新規文の完全合成ではない。本文に大規模聴取評価はなく、kawaiiも未検証。
  - ラボで何を一つ試す：既存の原音・Genesis生成音について、同じ音素/抑揚区間で声門3係数と声道側の残差を別々に見て、響きと発音規則の分離が安定するかを調べる。

### 音響モデルの係数共有・低次元化と会話中の息（2027-01-01）

- **[Designing a Reduced Feature-Vector Set for Speech Recognition by Using KL/GPD Competitive Training](https://doi.org/10.21437/Eurospeech.1997-557)**（Nitta・Kawamura、東芝、1997、[本文 §3–4](https://www.isca-archive.org/eurospeech_1997/nitta97_eurospeech.pdf)）。
  - 何がわかった：日本語の音響区間652種類を168種類にまとめ、192次元の時系列特徴を32–48次元に射影して重心との距離で分類。著者によれば区間量子化段の処理量・記憶量は従来の1/30–1/40で同程度の性能。従来500kBのcodebookが対象で、全ASRの容量ではない。未知男性5人×492孤立語のHMM評価で、24次元の射影まで識別学習すると単語誤り率6→4%。自由音素列のPERではない。
  - ラボで何を一つ試す：MIMIの既存LDA射影を固定した場合と、同じ次元・同じ学習分割で誤分類する音素の距離を離すよう射影を再推定した場合の、未学習話者PER・係数数を比較する。

- **[Effective Vector Quantization for a Highly Compact Acoustic Model for LVCSR](https://doi.org/10.21437/ICSLP.2000-814)**（Pan・Yuan・Yan、Intel China、2000、[本文 §4・表1–3](https://www.isca-archive.org/icslp_2000/pan00d_icslp.pdf)）。
  - 何がわかった：中国語51,000語の音声認識で、非ニューラルHMMのガウス平均と分散を別々の共有表に置く（平均8192、分散256の代表ベクトル／特徴群）。110発話・男女11人のテストで音響モデル21.42→2.75MB、WER9.8→10.3%。分散だけ共有した場合11.95MB、WER9.7%。辞書や実行部の容量を含まず、現代の自由音素列とは別競技。
  - ラボで何を一つ試す：MIMIの線形項・二次項の係数共有を切り分け、元の係数をそのまま丸める方法と同サイズでPER差を測る。語彙モデルを変えず、未学習話者で検証する。

- **[The roles of breathy/whispery voice qualities in dialogue speech](https://www.isca-archive.org/speechprosody_2008/ishi08_speechprosody.html)**（Ishi・Ishiguro・Hagita、2008、[本文 §2–3](https://www.isca-archive.org/speechprosody_2008/ishi08_speechprosody.pdf)）。
  - 何がわかった：日本語自然会話21819発話のうち、二人の聴取者が共に息漏れ／ささやきを認めた1134発話を質的に分析。息は強調、相づちの関心、柔らかな声と組み合わさった優しさ、低出力では内緒話などにも現れた。意味ラベルの一致は当初38.9%、協議後69.5%。同じ息が常に好ましさを生む証拠ではなく、kawaiiの評価もない。
  - ラボで何を一つ試す：同文・同じF0・総音量で、息の量を全体に増やすのではなく、冒頭・アクセント・末尾のうち一箇所だけ変えた短い聴き比べを作る。

### 声道長に依存しない音素認識・テンプレート圧縮・聴感音量（2027-01-01）

- **[Invariant-integration method for robust feature extraction in speaker-independent speech recognition](https://doi.org/10.21437/Interspeech.2009-753)**（Müller・Mertins、2009、[本文 §3–4・表1](https://www.isca-archive.org/interspeech_2009/muller09b_interspeech.pdf)）。
  - 何がわかった：対数周波数軸での帯域の移動に強い積和特徴（IIF）を20種類選ぶ。TIMIT、39音素・3状態/8混合のモノフォンHMMと音素bigramで、男女混合学習/評価の音素正解率66.57→66.46%、男性学習/女性評価55.00→60.53%、逆52.42→59.08%（90特徴で62.31/61.95%まで）。複数の伸縮を探索するVTLNは64.02/63.39%とさらに高いが計算量増。LDAは男女双方を含むデータを使っており厳密な片方だけの学習ではない。子供・雑音未検証。
  - ラボで何を一つ試す：MIMIの帯域同士の相対関係を20項程度の積和特徴で表し、同容量で元の特徴と比較する。話者差の情報を消すのは認識側だけに限定し、Genesisへ還元する声色情報は別保存する。

- **[New Methods for Template Selection and Compression in Continuous Speech Recognition](https://doi.org/10.21437/Interspeech.2011-405)**（Sun・Zhao、2011、[本文 §4–5・図2・3](https://www.isca-archive.org/interspeech_2011/sun11d_interspeech.pdf)）。
  - 何がわかった：TIMIT462人3696文で学習、168人1344文で評価。39音素・bigramのHMM候補をDTWで再採点、約15万の文脈付き音素テンプレートの全使用で音素正解率74.18%、5%選択で74.13%、5%の代表に外れ値除去と混合分布の統合を加え74.29%（HMM単体72.72%）。追加749 GMMがあり5%は全体バイト数でない。1%では劣化。
  - ラボで何を一つ試す：代表テンプレートの単純抜粋と、分布の広がりを保持する圧縮を同じ記憶量で比較する。未知話者の自由音素列PERで判定し、元の発声・声質ルールを平均化しない。

- **[Perceived Loudness and Voice Quality in Affect Cueing](https://doi.org/10.21437/Interspeech.2009-479)**（Yanushevskaya・Gobl・Ní Chasaide、2009、[本文 §2–3・図3.1](https://www.isca-archive.org/interspeech_2009/yanushevskaya09_interspeech.pdf)）。
  - 何がわかった：スウェーデン語の一発話から5声質×3音量をKlatt型合成し、アイルランド英語母語話者16人が6組の情動・態度を評定。知覚上同じ大きさでも声質の効果は残る。一定の声質で±2dB変えると、息漏れ/ささやき等は小さい側で低活性の情動が強まり、緊張声は大きい側で高活性の情動が強まる傾向。単一発話・小人数、kawaiiの判定なし。
  - ラボで何を一つ試す：同じ声質で出力音量だけ±2dB、同じ知覚音量で声質だけ変えた2組を分け、優しさと可愛さを独立して聴き比べる。RMS一致と知覚音量一致を同一視しない。

### 2027-01-01：音素列の直接学習・声門と知覚の独立性

- **[Discriminative Kernel-Based Phoneme Sequence Recognition](https://doi.org/10.21437/Interspeech.2006-217)**（Keshet ほか、2006、[本文 §3–5・表2](https://www.isca-archive.org/interspeech_2006/keshet06_interspeech.pdf)）
  - 何がわかった：TIMIT 3600発話学習・96検証、39音素のcore test自由列認識。音響・区間長・音素遷移カーネルの分解で動的計画法を用い、編集距離に応じた識別学習でPER45.1%、比較HMM40.9%。挿入が5.9対3.6%と多い。小型モデルとは実証されておらず、コード所在は当時の論文に記載、現在の配布未確認。
  - ラボで何を一つ試す：MIMIの同一デコーダ・未学習話者分割で、区間スコア学習時の挿入/削除コストを編集距離で調整した場合のPERとサイズ増加を測る。非ニューラルだが現行MIMIと直接順位比較不可。

- **[On the Interdependencies between Voice Quality, Glottal Gaps, and Voice-Source related Acoustic Measures](https://doi.org/10.21437/Interspeech.2010-5)**（Shue・Chen・Alwan、2010、[本文 §2–4・表3](https://www.isca-archive.org/interspeech_2010/shue10_interspeech.pdf)）
  - 何がわかった：6人（男女各3）の持続/i/、3段階の高さと3種の発声、音声と高速声門画像を同期計測。H1−H2は開口時間比OQだけでなくパルス非対称度αとも相関（r=.6563、−.4730）。声門の隙間と息っぽさは同一でなく、HNRはOQよりαにやや強く相関。持続母音・少人数の研究で、kawaiiの知覚測定なし。
  - ラボで何を一つ試す：F0・声道・OQ・音量を固定して周期内パルス非対称度だけを振った音を作り、H1−H2とHNRを別々に記録し聴き比べる。単一指標から声門運動を逆算しない。

- **[Pitch-Range Perception: The Dynamic Interaction Between Voice Quality and Fundamental Frequency](https://doi.org/10.21437/Interspeech.2016-1483)**（Kuang・Liberman、2016、[本文 §2–4・図5–6](https://www.isca-archive.org/interspeech_2016/kuang16_interspeech.pdf)）
  - 何がわかった：英語話者女性一人の再合成/ma/列、基音11段階と傾斜条件4通り、英語聴取者40人ずつ別集団。高域を6dB/oct強めると低めの女性F0範囲153–187Hzではより低く、高め198–243Hzではより高く聞く傾向。低域条件は個人差あり。知覚ピッチの二択であり、声の好み・kawaii評価ではない。
  - ラボで何を一つ試す：同じGenesisのF0輪郭・発音・長さを固定し、声源スペクトル傾斜だけを変えた素材を低め・高めの声域それぞれで盲検比較。聴感上の高さとkawaiiを別の回答として記録。

### 2027-01-01：識別に必要な時間周波数の形と声質規則

- **[Discriminant Spectrotemporal Features for Phoneme Recognition](https://doi.org/10.21437/Interspeech.2009-755)**（Mesgarani ほか、2009、[本文 §2–4・図1–4](https://www.isca-archive.org/interspeech_2009/mesgarani09_interspeech.pdf)）
  - 何がわかった：TIMIT 375人3000発話学習、168人1344発話テスト、39音素。可視化可能な線形フィルタを時間×周波数の入力に学習し、正しく分類できなかった残りの例から追加フィルタを得る。/s/と/ʃ/の中域の符号差、/t/と/k/の急変帯域差などを可視化。RLS/MLDA特徴で基準よりPER約1.0/1.3ポイント低下。ただし後段はニューラルMLP＋Viterbiであり、非ニューラル全体の成績ではない。
  - ラボで何を一つ試す：MIMIの間違いが多い音素対に限り、時間周波数上の少数の線形マスクを追加せず既存特徴と置換。未学習話者PER・追加バイト数・マスクの読みやすさを比較する。

- **[LDA Based Feature Estimation Methods for LVCSR](https://doi.org/10.21437/Interspeech.2006-129)**（Pylkkönen、2006、[本文 §2–4・表1](https://www.isca-archive.org/interspeech_2006/pylkkonen06_interspeech.pdf)）
  - 何がわかった：フィンランド語21時間学習、未学習31人1.5時間の読上げ評価。21帯域×15フレームから39次元へ線形射影。区別しやすい対200組を除いて学習した二クラス識別方向（PLD reduced）は文字誤り率4.26%、単語誤り率16.5%、MFCC基準5.22%/18.4%、通常LDA4.50%/17.2%。後段はGMM・triphone HMM・n-gram LMで、MIMIの自由音素列とは異なる。39×315の射影係数だけならfloat32で49,140バイト（計算値、全モデル容量ではない）。
  - ラボで何を一つ試す：MIMIの現行LDAと同じ出力次元を維持し、混同しやすい音素対を重視した線形射影に置換。PERと話者別誤り、係数表容量で判断する。

- **[Rule-Based Voice Quality Variation with Formant Synthesis](https://doi.org/10.21437/Interspeech.2009-499)**（Burkhardt、2009、[本文 §4–6](https://www.isca-archive.org/interspeech_2009/burkhardt09_interspeech.pdf)）
  - 何がわかった：Klatt型合成で息声・緊張声・軋み声・裏声等を可読式で作り、ドイツ語母語30人が6種類の情動を強制選択。息声・軋み声は悲しみや退屈、緊張声は怒り、裏声は恐れや悲しみ寄り。音高・開口率・傾斜・息・第一フォルマント帯域等を連動させた声質変形で、録音からのパラメータ再合成を含む。kawaii測定はない。論文記載のデモ・ソースサイトは今回アクセスできず。
  - ラボで何を一つ試す：Genesisの既存声を保ち、息声レシピのうち第一フォルマント帯域だけ変えて聴き比べる。息声＝かわいいと仮定せず、悲しそう／柔らかい／かわいいを別々に記録する。

### 2027-01-01：周波数の区切り方・音素境界・声源の周期変化

- **[Discriminant Wavelet Basis Construction for Speech Recognition](https://doi.org/10.21437/ICSLP.1998-535)**（Long・Datta、1998、[本文・表1](https://www.isca-archive.org/icslp_1998/long98_icslp.pdf)）
  - 何がわかった：TIMIT方言地域1の男女、32ms区間で、母音3種と無声破裂音/p,t,k/の各3分類。識別に役立つウェーブレット分解木を学習して上位60係数をLDAへ入力。64 STFT係数に比べ、母音テスト誤り10.35→9.40%、破裂音43.87→39.68%。既知の音素区間・限定分類で、話者分離の詳細や全認識器の容量・速度は未確認。
  - ラボで何を一つ試す：MIMIの同一学習・未学習話者分割で破裂音の急変領域への可読な多重解像度分解を、同じ特徴数のSTFT特徴と置換し、自由列PERと計算量を測る。

- **[Perceptual Wavelet Decomposition for Speech Segmentation](https://doi.org/10.21437/Interspeech.2010-614)**（Ziołko ほか、2010、[本文 §3–5・図3–5](https://www.isca-archive.org/interspeech_2010/zioko10_interspeech.pdf)）
  - 何がわかった：ポーランド語男性26人約6時間の手動境界付き録音で、11帯域のパワー順位が変わる箇所を4ms刻みで検出。認識試験は5人の各話者内18,088音素テンプレートを3近傍照合、LM・文脈なし。自動分割の最高音素認識率63%、人手分割78%。未学習話者への自由列認識や総モデル小型化は未証明。
  - ラボで何を一つ試す：MIMIの分割候補生成に帯域順位変化を単一の比較条件として評価し、未知話者の境界誤差・挿入/削除・自由列PERを同時に測る。Genesis用の境界抽出では近接候補を重ねて検証。

- **[Dynamic voice source changes in natural and synthetic speech](https://www.isca-archive.org/icslp_1992/palmer92_icslp.html)**（Palmer・House、1992、要旨のみ確認）
  - 何がわかった：喉頭の共調音による声源波形の周期単位の系統的変化を聴取者が知覚できると報告し、KLSYN88合成の再現と、英国英語男女の歯茎阻害音に接する母音の逆フィルタ分析を行った。本文にアクセスできず人数・効果量・音素別数値は未確認。kawaiiは測っていない。
  - ラボで何を一つ試す：同じ発話・F0・響きの条件で子音前後の数周期の声源波形のつながりだけを保持した版と消した版を比較し、自然さとkawaiiを分けて聴く。

### 2027-01-01：揺れの聴覚的重要性と小さな識別器

- **[Jitter, Shimmer, and Noise in Pathological Voice Quality Perception](https://www.isca-archive.org/voqual_2003/kreiman03_voqual.pdf)**（Kreiman・Gerratt、2003、本文 §2–4）
  - 何がわかった：病的な声の持続/a/男女各10人の20素材を、70人が合成音の周期長揺れ・振幅揺れ・スペクトル整形ノイズを調整して原音に寄せ、別の18人が差の識別を行った。適切なノイズを含む条件では周期長揺れ約3%差、振幅揺れ2dB差でも識別困難な場合があり、ノイズ量の調整は個人間で比較的一致。病的持続母音・10kHz合成に関する結果で、健康な会話やkawaiiに外挿しない。
  - ラボで何を一つ試す：同じGenesis声に対し周期揺れのみの変更と、声源ノイズ量のみの変更をそれぞれ必要最小限の段階で比較。数値改善を聴感改善と同一視しない。

- **[Improved Linear Discriminant Analysis Considering Empirical Pairwise Classification Error Rates](https://www.isca-archive.org/iscslp_2008/lee08b_iscslp.pdf)**（Lee・Chen、2008、本文 §3–4・表1–2）
  - 何がわかった：台湾北京語ニュース、約25時間で音響学習開始、1.5時間評価、72k語彙・n-gram LM・HMM。162次元→39次元のLDAで実測されたクラス混同と距離の関係を4次式にし、射影の学習時だけ重み付け。CER32.16%（MFCC）→31.03%（LDA）→30.29%（DE-LDA）、別の既存重み法29.60%。特徴次元を保った小幅改善であり、辞書なし自由音素列との順位比較ではない。
  - ラボで何を一つ試す：MIMIの学習側だけで音素対混同を求め、現行72次元射影を重み付きLDAで置換。評価話者を別に固定し、表サイズ・PER・個別混同の増減を検査。

- **[Bayesian Networks for Phonetic Classification Using Time-Scale Features](https://doi.org/10.21437/Interspeech.2006-234)**（Pernkopf・Pham、2006、[本文 §3–4・表1–2](https://www.isca-archive.org/interspeech_2006/pernkopf06_interspeech.pdf)）
  - 何がわかった：TIMIT方言地域4の男女各16人320発話、121,629フレーム、70/30分割（話者非重複の明記なし）。ウェーブレット等8特徴で無音・有声・無声・混合・有声閉鎖・破裂開放を分類。木構造ベイズ分類器の男女混合6分類83.50%、13特徴MFCC比較83.40%；4分類90.96%対90.62%。ニューラルネットでなく条件付き確率表。自由音素列・音声全体のモデル容量は未検証。
  - ラボで何を一つ試す：MIMIの有声/無声・閉鎖/開放検出について、同じ出力の既存特徴を8特徴の表引きと比較し、未知話者の混同行列および後段PERを確認。

### 2027-01-01：音声合成と認識における倍音位相の役割

- **[Using Harmonic Phase Information to Improve ASR Rate](https://doi.org/10.21437/Interspeech.2010-372)**（Saratxaga ほか、2010、[本文 §2–4・表1](https://www.isca-archive.org/interspeech_2010/saratxaga10_interspeech.pdf)）
  - 何がわかった：バスク語230人、43,953発話学習、11,859発話評価、435語の孤立語識別。基本波に対する倍音の相対位相を周波数方向で差分化、Mel帯域・DCTによる20係数をMFCCに追加。triphone HMM（1状態1 Gaussian）でWER13.88→10.73%、時間差分込みの強い基準3.90→3.42%（相対12.31%減）。位相＋エネルギーだけの認識率67.1%。無声区間の位相は適用外に近く、自由音素列、未知話者分離の詳細、容量・処理時間は未確認。
  - ラボで何を一つ試す：MIMIの有声区間に限り、既存の特徴と同じ総次元数で少数の相対倍音位相係数を置換し、未学習話者PER・母音混同・モデル容量を比較する。話者情報の除去はGenesisの模倣にはそのまま適用しない。

- **[Perceptual Importance of the Phase Related Information in Speech](https://www.isca-archive.org/interspeech_2012/saratxaga12_interspeech.pdf)**（Saratxaga ほか、2012、本文 §4–6・図3–4）
  - 何がわかった：スペイン語男女各3人、各8文選定、19人による隠し参照評価。無声音を含まない素材の調波再合成でノイズ成分も除去し、位相変更を75.8%検出。ゼロ・ランダム・線形位相は品質低下が大きく、DCT-mel-RPS圧縮表現の劣化は小さく、男性声で差が大きい。効果を見つけやすくした刺激で、通常会話やkawaiiへの一般化はできない。
  - ラボで何を一つ試す：既存の同一声・同一振幅スペクトル・音高・長さに対して位相の保持/低次元化だけを変え、女性声も個別に比較。差の検出と好き嫌いは別に測る。

- **[Phase Perception of the Glottal Excitation of Vocoded Speech](https://www.isca-archive.org/interspeech_2015/raitio15_interspeech.pdf)**（Raitio ほか、2015、本文 §4–5・図3）
  - 何がわかった：フィンランド語男女5人×3発声×5文の75発話、15人が元音参照で、GlottHMM再合成の自然位相・ゼロ位相・固定ランダム位相を評価。全体で自然位相が良く、低い男性声や通常/息声で差が比較的大きい。女性声ではランダム位相との差が有意でない条件もあり、話者や発声依存。録音分析再合成であり新規文生成・kawaii評価ではない。
  - ラボで何を一つ試す：Genesisの既存声源位相を固定した版と保持した版を、息声・通常声で比較し、高めの可愛い声でも位相の効果があるかを耳で確認する。

### 2027-01-01：子音境界の時間解像度と倍音の息成分

- **[A Comparison of Broad Phonetic and Acoustic Units for Noise Robust Segment-Based Phonetic Recognition](https://doi.org/10.21437/Interspeech.2008-123)**（Sainath・Zue、2008、[本文 §4–6・表1](https://www.isca-archive.org/interspeech_2008/sainath08_interspeech.pdf)）
  - 何がわかった：TIMITに3種類の雑音（pink・babble・factory）を加え、粗い音素種別または音響クラスタの遷移を境界候補に使い、SUMMITのtriphone・Viterbiで自由音素認識。クリーンPER28.7%（スペクトル変化）→27.7%（粗音素種別）/27.3%（音響クラスタ）、0dBで70.7→57.9/58.0%。各雑音・SNRごとに学習した条件であり、未知雑音への汎化やモデル容量は未証明。
  - ラボで何を一つ試す：MIMIの境界候補に母音・摩擦・閉鎖などの粗分類の遷移を使う条件と既存条件を比較し、未知話者のPER・境界誤差・処理時間を測る。

- **[Dynamic Feature Extraction by Wavelet Analysis](https://doi.org/10.21437/ICSLP.2000-907)**（Farooq・Datta、2000、[本文 §3–4・図4–6](https://www.isca-archive.org/icslp_2000/farooq00b_icslp.pdf)）
  - 何がわかった：TIMIT方言地域1・2の151人から抽出した15音素を、固定周波数分割のwavelet packetとLDAで分類。32msを4つの8ms区間に分け各8帯域、計32特徴。無声破裂音/p,t,k/で通常の離散waveletより最大約6ポイント認識率向上、ただし有声破裂音では優位でない。既知音素区間の分類であり、自由列PERや総モデル容量ではない。
  - ラボで何を一つ試す：MIMIの破裂音周辺特徴を同じ総次元数で8ms×帯域エネルギーに置換し、未学習話者・自由列における破裂音混同と速度を検証。

- **[Synthesizing Breathiness in Natural Speech with Sinusoidal Modelling](https://doi.org/10.21437/Interspeech.2006-495)**（Matthews・Bakis・Eide、2006、[本文 §3–5](https://www.isca-archive.org/interspeech_2006/matthews06_interspeech.pdf)）
  - 何がわかった：北米英語母語話者28人が24文を評価。録音の2kHz以上の倍音に100Hz帯域のランダム信号で振幅または位相変調を施すと、息声判定は通常6.67%→振幅15.33%／位相22.67%。実際の息声演技84.67%には遠く、強い周期同期の追加は音質悪化により本評価から除外された。録音加工でありkawaiiや新規文合成の実証ではない。
  - ラボで何を一つ試す：同じSparkless入力の高域倍音に対し、総エネルギーと低域を保って振幅変調だけ、または位相変調だけを個別に試聴。息と声の一体感および明瞭さを分けて評価。

- **[Acoustic Observation Context Modeling in Segment Based Speech Recognition](https://doi.org/10.21437/ICSLP.1998-187)**（Szarvas・Matsunaga、1998、[本文 §3–4・表2–4](https://www.isca-archive.org/icslp_1998/szarvas98_icslp.pdf)）
  - 何がわかった：ATR日本語520単語、学習男女各15人、未学習男女各5人。多項式区間モデルで前音素末尾も含めて評価すると、39次元・triphone・正規持続時間モデルの音素分類誤り率10.18%→9.16%（前区間30ms）、50msでは10.09%。3状態HMMは13.57%。前区間の確率で除算する別方式は逆に悪化。区間分類の成績であり、自由音素列PERとは同一でない。
  - ラボで何を一つ試す：MIMIで境界前の10〜50msの実音響変化を同じ容量条件で採る比較を行い、未知話者の自由列PERと計算時間を測る。

- **[Parameter Tying for Flexible Speech Recognition](https://doi.org/10.21437/ICSLP.1996-286)**（Simonin・Bodin・Jouvet・Bartkova、1996、[本文 §4・図1–4](https://www.isca-archive.org/icslp_1996/simonin96_icslp.pdf)）
  - 何がわかった：France Télécomの仏語電話音声、約700短文で学習し、話者独立の数字・36単語・00〜99の孤立語を評価。ガウス分布を分割・再推定して近い分布を共有すると、同数の分布の基準モデルに対し誤り率が相対28%・30%・21%低下する最適条件があった。過学習時には統合で成績悪化。分布数の比較であり、総バイト数・自由列PERではない。
  - ラボで何を一つ試す：MIMIの規則表を一律削る代わりに、類似する音素文脈の係数を同一容量で共有・再推定し、未知話者と未観測文脈のPERを分けて比較。

- **[Voice Quality Analysis under the Pitch Effect](https://www.isca-archive.org/iscslp_2002/jiang02_iscslp.html)**（Jiang・Tao・Cai、2002、[本文 §3–4・表1–6](https://www.isca-archive.org/iscslp_2002/jiang02_iscslp.pdf)）
  - 何がわかった：男女計3人、各約200の通常発声の孤立母音[a,i,u,e]を100〜450Hzの範囲で分析。息声指標H1−A3は低い音高域で増え、高域では減るか不変という傾向だが、全話者の[u]はほぼ一定、男性1人の[i]は単調増加。話者・母音ごとに関係が異なる。音響回帰であって聴取評価やkawaiiの証明ではない。
  - ラボで何を一つ試す：同じ話者の同じ母音でF0だけ動かす条件と、元音声のF0帯域別H1−A3の関係も保つ条件を、他の条件を固定して聴き比べる。

- **[Factors Affecting Perceived Quality and Intelligibility in the CHATR Concatenative Speech Synthesiser](https://doi.org/10.21437/Eurospeech.1997-665)**（Campbell・Itoh・Ding・Higuchi、1997、[本文 §2–5・表1–2](https://www.isca-archive.org/eurospeech_1997/campbell97b_eurospeech.pdf)）
  - 何がわかった：15話者の録音接合TTSで10文を作り、日本語母語の聴取者15人が評価。15声の正規化評価で自然さと聞き取りやすさの相関r=0.105、自然さと抑揚0.85、聞き取りやすさとリズム0.768。原音の声門開放率と発声の変動が評価に関係したが、録音条件も違うため因果関係やkawaiiは示していない。
  - ラボで何を一つ試す：同一文・同一声で音素長を固定し、声門開放率のみを変え、明瞭さと響きの好みを別々に聴き比べる。

- **[Segmentation and Modeling in Segment-Based Recognition](https://doi.org/10.21437/Eurospeech.1997-23)**（Chang・Glass、1997、[本文 §4–5・表1](https://www.isca-archive.org/eurospeech_1997/chang97_eurospeech.pdf)）
  - 何がわかった：MIT SUMMIT、TIMIT学習462・開発50・コア試験24話者、39音素分類の自由列をガウス混合と音素n-gramで認識。音響変化から境界候補を作る基準PER38.7%から、一次認識による候補選択で34.3%（候補数半分）、境界付近の不採用候補も得点化して31.1%、diphoneとtrigramで28.4%、一次フレーム得点も合わせ26.6%。一次探索の計算量は大きく、総モデル容量は未報告。
  - ラボで何を一つ試す：MIMIの候補境界を固定するのではなく、粗い音素得点から上位境界を残して同じDPで比較し、候補数・PER・実時間倍率の3軸を記録する。

- **[Real-time probabilistic segmentation for segment-based speech recognition](https://doi.org/10.21437/ICSLP.1998-168)**（Lee & Glass、MIT、ICSLP 1998、[本文 §3–5・表1–2](https://www.isca-archive.org/icslp_1998/lee98d_icslp.pdf)）
  - わかったこと：TIMIT 39音素・音素bigram・対角Gaussian混合。第1段の固定10ms探索を音響変化点（平均33ms間隔）へ変更すると開発集合のPER28.9→28.5%、200MHz Pentium ProでRTF3.01→0.92。最終core testの区間認識はPER29.1→28.4%、候補87.2→56.6区間/秒。境界を絶対視せず柔らかく扱うほうが探索を絞った際の精度を維持（追加計算との交換）。モデル総容量は未報告。
  - ラボで一つ試す：MIMIの同一固定音響表・LM・未見音声で、均等間隔の境界候補とスペクトル変化点＋近傍候補を比較し、PER・境界欠落率・実時間・候補数を分離集計する。

- **[On the Influence of the Delta Coefficients in a HMM-based Speech Recognition System](https://doi.org/10.21437/ICSLP.1998-839)**（Lefèvre・Montacié・Caraty、Paris VI、ICSLP 1998、[本文 §2–5](https://www.isca-archive.org/icslp_1998/lefevre98_icslp.pdf)）
  - わかったこと：TIMIT core 192文・57,919フレーム。13静的特徴に50ms窓の変化量を加えると8-Gaussian HMMではフレーム・既知区間・自由音素列認識（音素bigram）の各成績が改善する一方、50近傍法では単純追加も別ストリーム化も改善せず。変化の時相を始・中・終の共通クラスに分ける試みも改善なし。静的GMMの挿入削除を含む認識での削除増加も確認。特徴量追加の効果は識別器・時間モデル依存、総容量未報告。
  - ラボで一つ試す：MIMIの現行時間文脈特徴から差分だけを外した対照を同一データ分割で比較。区間既知の分類と自由音素列PER・削除数を別集計して、特徴による識別改善と区間探索改善を区別する。

- **[Effects of frequency shifts on perceived naturalness and gender information in speech](https://doi.org/10.21437/Interspeech.2006-297)**（Assmann・Dembling・Nearey、UT Dallas / Alberta、Interspeech 2006、[本文 §2–4](https://www.isca-archive.org/interspeech_2006/assmann06_interspeech.pdf)）
  - わかったこと：米英語母語30名、男女各2話者×2文をSTRAIGHTでF0 60–450Hz×F1–F3幾何平均850–2500Hzの10×10条件へ変形。自然さ評定（図3 N=10）は両者の自然な共変動に沿う組合せで高く、極端な条件は例外。同じF0・共鳴配置に揃えても元話者の男女で性別印象に差が残った。自然さと性別印象の実験であり、kawaiiの評価でも録音不要TTSの実証でもない。
  - ラボで一つ試す：Genesis同一台詞・声質規則を固定してF0のみ変える対と、F0を固定して共鳴位置のみ変える対を独立作成し、元声の聞こえ方・自然さ・kawaiiを別項目として聴き比べる。

- **[Modal synthesis and modeling of vowels](https://doi.org/10.21437/Eurospeech.1999-266)**（Laine、Helsinki University of Technology、Eurospeech 1999、[本文 §2–5](https://www.isca-archive.org/eurospeech_1999/laine99_eurospeech.pdf)）
  - わかったこと：声門の開閉に応じ、声門下と声道の並列共鳴器がエネルギーを交換する簡略物理モデル。フィンランド語 /a/ の第1共鳴は閉相700Hz弱、開相約525Hzへ変化し振幅も減衰。周期内の共鳴変動を入れると、特に低い男声母音で鼻声的な響きがほぼ消えたとの非正式試聴（人数・統計なし、母音のみ）。
  - ラボで一つ試す：同一の固定声源・平均共鳴・音量・F0で、共鳴器の帯域幅だけを声門開閉に同期させた対照WAVを作り、周期内包絡と聴感を確認する。声門下との結合を完全に再現する実験ではない。

- **[Spectral tilt as a perturbation-free measurement of noise levels in voice signals](https://doi.org/10.21437/Eurospeech.2001-370)**（Murphy、University of Limerick、Eurospeech 2001、[本文 §2–6](https://www.isca-archive.org/eurospeech_2001/murphy01_eurospeech.pdf)）
  - わかったこと：人工 /a/ で周期・振幅ゆらぎと加法雑音を分離操作。0–1/1–4kHz、0–2/2–4kHzの帯域エネルギー比は周期・振幅ゆらぎに比較的鈍感だが加法雑音に反応し、基音80–350Hzによる非線形な変化も大きい。HNRも雑音特異的ではなくF0依存。固定声道条件での検証であり、自然声やkawaiiの評価ではない。
  - ラボで一つ試す：Sparklessの同一声道・同一雑音比でF0だけを掃引し、HNRと上記帯域比の見かけの変動を測る。音源の改良と指標のF0依存を混同しない。

- **[Comparative Analysis for Data-Driven Temporal Filters Obtained Via Principal Component Analysis (PCA) and Linear Discriminant Analysis (LDA) In Speech Recognition](https://doi.org/10.21437/Eurospeech.2001-462)**（Hung・Wang・Lee、Academia Sinica / National Taiwan University、Eurospeech 2001、[本文 §3–5・表1–2](https://www.isca-archive.org/eurospeech_2001/hung01_eurospeech.pdf)）
  - わかったこと：Mandarin NUM-100A・100話者8000数字列（7520学習、480試験）、15MFCCの各時間系列を10点FIRで変換し差分を加えた30次元+5状態GMM-HMM。非圧縮・学習クリーン条件で数字認識率は通常92.63%、PCA94.19%、LDA91.54%。20dB白色雑音なら53.25%、PCA60.51%、PCA+CMS71.96%。10dBではLDA+RASTA45.54%が上。PCAのFIR学習に音素ラベル不要、ただし認識器の学習は別。限定数字列・総モデル容量未報告。
  - ラボで一つ試す：MIMIの現行LDAの手前に、学習分割だけから得た同じ記憶予算の10点時間FIRを試し、未見話者と未見雑音の自由音素列PERおよび演算量を比較する。

- **[Fepstrum: An improved modulation spectrum for ASR](https://www.isca-archive.org/interspeech_2007/tyagi07_interspeech.html)**（Tyagi、IBM India、Interspeech 2007、[本文 §3・表1](https://www.isca-archive.org/interspeech_2007/tyagi07_interspeech.pdf)）
  - わかったこと：24帯域の解析信号の対数包絡を低域通過・間引きし、100ms区間の低次DCT 120次元→PCA60次元。TIMIT core 192文・39音素、音素bigram・triphone GMM-HMMでPERはMFCC+差分27.2%、包絡特徴28.0%、併用25.4%。併用は99次元になり容量も増えるため等サイズ比較ではない。
  - ラボで一つ試す：MIMIの同一学習データ・音素LM・総次元予算で、現行時間文脈の一部を100ms包絡変調特徴に置換し未見PERを比較、演算時間と表サイズも計測する。

- **[Relationship between acoustic measures of vocal perturbation and perceptual judgments of breathiness, harshness, and hoarseness](https://doi.org/10.21437/ICSLP.1994-502)**（Minifie・Huang・Green、ICSLP 1994、公開要旨のみ）
  - わかったこと：障害声と合成母音を比較し、周期ゆらぎ・振幅ゆらぎ・声門雑音をそれぞれ5段階操作。雑音が息っぽさ・嗄声・耳障りさの評定をゆらぎ2種よりよく予測したと報告。息っぽさと嗄声の相関のほうが耳障りさより強い。人数・刺激条件・効果量は要旨から未確認、kawaiiの実験ではない。
  - ラボで一つ試す：同一のGenesis母音で声門雑音量のみに差を付け、息っぽさと耳障りさを別の判断軸にして聴き比べる。

- **[Glottal parameters contributing to the perception of loud voices](https://doi.org/10.21437/ICSLP.2000-878)**（Yi・Kim・Lee、Pusan National University、ICSLP 2000、公開要旨のみ・本文抽出不良）
  - わかったこと：フォルマント合成でF0の傾き、声門開閉の相対速度、開放率、スペクトル傾斜を各3段階に変えた試聴。声の大きさの知覚への影響はこの順に強く、特にF0傾斜の寄与が大きい。F0傾斜を除くと開閉速度の寄与が増加。人数・効果量・音量統制の詳細は未確認、実音圧やkawaiiとは別。
  - ラボで一つ試す：同一台詞で音量を合わせ、F0輪郭の傾きだけを変えた場合に声の押し出し感が変わるか確認する。

- **[Aperiodicity Control in ARX-Based Speech Analysis-Synthesis Method](https://doi.org/10.21437/Eurospeech.2001-540)**（Ohtsuka・Kasuya、宇都宮大学、Eurospeech 2001、[本文 §4–6](https://www.isca-archive.org/eurospeech_2001/ohtsuka01_eurospeech.pdf)）
  - わかったこと：声道逆フィルタ・周期長/振幅補償後の隣接周期相関から非周期成分の始まる周波数を時変推定し、それ以上の群遅延をランダム化。日本語の女声4名・子供1名の文を再合成し、4聴取者が非周期制御ありを自然と85%選択。例では/k/直後/i/の3kHz以上の息感を復元。元音声の分析再合成で、未見テキスト合成・kawaiiの証明ではなく少人数。
  - ラボで一つ試す：同一Genesis規則・F0・振幅・声道で、非周期成分開始周波数を固定したものと/k/直後の/i/を含め局所時変にしたものを対照試聴し、息感とブザー感を独立評価。

- **[The perceptual relevance of glottal-pulse parameter variations](https://doi.org/10.21437/Eurospeech.2001-372)**（van Dinther・Veldhuis・Kohlrausch、Eindhoven、Eurospeech 2001、[本文 §4–6](https://www.isca-archive.org/eurospeech_2001/dinther01_eurospeech.pdf)）
  - わかったこと：LF音源の小変化の聴取閾値を聴覚励起パターン距離で近似（4名、110Hz、距離1.5–10dB程度、個人差大）。オランダ語/a i u/・文献由来27パラメータ組の局所感度解析では、強い感度の方向は主に閉鎖後の戻り時間Ra、次に非対称性Rkで、変化の大きな領域は実効1～2方向。ただし静的母音・仮定した10%閾値、声質嗜好やkawaiiを検証していない。
  - ラボで一つ試す：同一合成母音でRaとRkを各独立に小幅掃引し、励起パターン距離による聞き分け候補絞り込みと実際のAB聴取を照合する。

- **[Variational Bayesian GMM for Speech Recognition](https://doi.org/10.21437/Eurospeech.2003-165)**（Valente・Wellekens、Institut Eurecom、Eurospeech 2003、[本文 §5–6・表1–3](https://www.isca-archive.org/eurospeech_2003/valente03_eurospeech.pdf)）
  - わかったこと：TIMITの紛らわしい破裂音/p t k b d g/、12MFCC、学習各最大1万ベクトル。通常GMMは混合10で正答62.6%、変分Bayes GMMは初期10混合で最高66.3%。もう一方式では事前分布により実効混合5～7程度まで削り64.7%を記録する条件もある。過度に削ると57%前後まで悪化。限定音素分類であり自由音素列PER・総バイト数未報告。
  - ラボで一つ試す：MIMIで紛らわしい6破裂音について、固定混合数と学習時の自動枝刈りを同一容量・未見データで比較し、分類と連続認識を別測定。

- **[Acoustic modeling based on the MDL principle for speech recognition](https://www.isca-archive.org/eurospeech_1997/shinoda97_eurospeech.html)**（Shinoda・Watanabe、NEC、Eurospeech 1997、[本文 §5–6・表1,3,4](https://www.isca-archive.org/eurospeech_1997/shinoda97_eurospeech.pdf)）
  - わかったこと：日本語男性の音韻バランス単語（学習46名×250語、別の試験5名×250未学習語）。HMMの文脈依存状態を決定木で分割し、記述長最小基準で停止。2069状態80.4%に対し、通常最尤閾値12条件の最高77.9%（1248状態）、同程度の2034状態77.0%。7倍弱の学習語では6223状態86.0%。単語認識率であり自由音素列・総モデル容量は未報告。
  - ラボで一つ試す：MIMIの文脈規則候補について、学習誤差と規則表の符号長の和で分割採否を決め、同一訓練量の未見PERとバイト数で比較する。

- **[Formant diphone parameter extraction utilising a labelled single-speaker database](https://www.isca-archive.org/icslp_1998/mannell98_icslp.html)**（Mannell、Macquarie University、ICSLP 1998、[本文 §2–4](https://www.isca-archive.org/icslp_1998/mannell98_icslp.pdf)）
  - わかったこと：ラベル済み単一豪州英語話者の録音から、14次/24次LPCと音素別分布で共鳴周波数を抽出し、再合成スペクトルを見て利得・帯域幅を調整。近接共鳴は単独でなく組にして評価。追跡誤り5%未満、再合成音質が原音に近いという著者報告。比較音声は当時CD-ROM、評価人数・未見文章成績は未報告。手修正と話者ごとの重い処理が必要、波形連結でなく数値diphone連結。
  - ラボで一つ試す：Genesisの近接F2/F3の調整で、各利得単独探索と二つを組にした探索の誤差・計算量・聴感を比較する。

- **[Formant analysis and synthesis using hidden Markov models](https://doi.org/10.21437/Eurospeech.1999-264)**（Acero、Microsoft Research、Eurospeech 1999、[本文 §2,5–7](https://www.isca-archive.org/eurospeech_1999/acero99_eurospeech.pdf)）
  - わかったこと：話者録音由来のF1–F3・帯域幅と時間差分をHMMで学び、三重対角連立方程式で連続した共鳴軌道を生成。単純LPC励振はブザー感や話者らしさ低下を招き、著者は周期/非周期を独立整形する混合励振へ変更。11kHz再合成でBark帯域の周期10値・非周期4値まで減らしても数文では顕著な聴感差なしと報告。完全な合成評価未実施、音声テストは主に再合成であり現代の規則表方式と同一ではない。
  - ラボで一つ試す：Sparklessの固定復号器・同じ音素軌道で、周期と非周期のバンド数を個別に間引き、元密度との比較を声質と明瞭さで別評価する。

- **[The voice source as a causal/anticausal linear filter](https://www.isca-archive.org/voqual_2003/doval03_voqual.pdf)**（Doval・d'Alessandro・Henrich、VOQUAL 2003、§4–6）
  - わかったこと：声帯パルスの立上りを逆時間方向の2次フィルタ、閉鎖後の高域減衰を順方向の1次フィルタで表すCALM。パルス列から周期成分を合成可能で、音源と声道の分離を通常のLPC残差だけに任せる危うさも指摘。張りと強弱の独立調整はモデル上の仮説で、体系的な聴感評価・kawaii評価は未実施。
  - ラボで一つ試す：FS01で同一F0・声道・強度を固定し、逆時間側の共鳴位置だけ変えた波形と現行励振を比較する。

- **[Metric learning for unsupervised phoneme segmentation](https://doi.org/10.21437/Interspeech.2008-328)**（Qiao・Minematsu、東京大学、Interspeech 2008、[本文 §4・表1–3](https://www.isca-archive.org/interspeech_2008/qiao08_interspeech.pdf)）
  - わかったこと：TIMIT学習部462人4620文、12次メルケプストラム・16ms窓1msシフト。56文で距離行列を推定する方法と、ラベルなし反復推定を比較。20ms許容境界再現率は通常距離76.8%、教師あり距離77.7%、反復10回77.9%、パワー別項併用の最良81.8%（挿入20.9%）。評価時に文ごとの正解音素数を停止条件に使用し、独立テスト・自由音素認識成績ではない。
  - ラボで一つ試す：既知台本のMIMIアラインメントで、パワー変化の独立項あり/なしを手修正済み境界と比較し、±10/20msと挿入率を別集計する。

- **[Voice quality modification for emotional speech synthesis](https://doi.org/10.21437/Eurospeech.2003-474)**（d'Alessandro・Doval、LIMSI-CNRS、Eurospeech 2003、[本文 §3–4](https://www.isca-archive.org/eurospeech_2003/dalessandro03_eurospeech.pdf)）
  - わかったこと：録音単位の周期・非周期成分を個別に整形し、声道変換後に連結する方法。息漏れの多さと声の張り・強弱を一つの軸にせず、周期ごとの不規則性と加算的な息雑音も区別する設計。感情に適切な変換規則の自動決定は難しいと著者も述べ、かわいさの定量評価はない。録音単位を使うためGenesisの直接合成とは別。
  - ラボで一つ試す：同じ音声計画で声帯閉鎖形状を固定し、加算的な息雑音のみ操作したA/Bと、その逆を比較する。

- **A perceptually and physiologically motivated voice source model**（Chen・Garellek・Kreiman・Gerratt・Alwan、UCLA、Interspeech 2013、[本文・DOI](https://doi.org/10.21437/Interspeech.2013-475)）
  - わかったこと：男女20人ずつの逆フィルタ・分析合成で得た声帯音源を、LF等と開き始めの形状に2パラメータを足したモデルで近似。声道、F0、振幅、雑音を固定した40人の聴取実験で、LFに対する新モデルの分析合成目標からの正規化知覚距離は男性0.46→0.26、女性0.42→0.32。開き始めも重要。連続発話の検証、かわいさの評価ではない。
  - ラボで一つ試す：声帯閉鎖の負ピークと声道を固定し、開口時の傾斜・曲率だけ可読な2パラメータで動かして、声の似方と耳障りを別に聴く。

- **Analysis of voice source characteristics using a constrained polynomial model**（Kaburagi・Kawai、九州芸術工科大学、Eurospeech 2003、[本文・DOI](https://doi.org/10.21437/Eurospeech.2003-170)）
  - わかったこと：声帯音源を4種の多項式基底の重ね合わせで表し、開閉時刻の探索をDP、音源係数と全極声道フィルタを同時推定。男性1名の/a/（通常・裏声・押し声）で予測SNR10–15 dB、開口率やスペクトル差を抽出。開閉初期値は同時収録EGGなのでWAV単独の実証ではない。
  - ラボで一つ試す：既知の合成開閉時刻で基底係数を逆推定し、固定した声道を再構成できるか確認してからWAV由来の時刻推定へ進む。

- **An evaluation of using mutual information for selection of acoustic-features representation of phonemes for speech recognition**（Omar・Chen・Hasegawa-Johnson・Brandman、Illinois/Phonetact、ICSLP 2002、[本文・DOI](https://doi.org/10.21437/ICSLP.2002-582)）
  - わかったこと：TIMIT 4500発話の153候補特徴から39次元を相互情報量で選び、48音素・3状態HMMで比較。言語モデルなしでMFCC→混合特徴の音素認識精度は清音声58.15→58.59%、白色雑音10 dBで41.93→42.65%。候補順位との相関0.71（KL距離0.28）。独立評価分割やサイズ・速度はここから確定できない。
  - ラボで一つ試す：MIMI R22の学習データだけで特徴を順位付け、同じ分類器・予算でLDAと選抜実特徴を比較し、未見話者PERも追う。評価集合を選抜に使わない。

- **[On the Representation of Voice Source Aperiodicities in the MBE Speech Coding Model](https://www.isca-archive.org/voqual_2003/rao03_voqual.pdf)**（Rao・Patwardhan、IIT Bombay、VOQUAL 2003、表1・§4–5）
  - わかったこと：20ms固定窓の非ニューラルMBE分析合成では、600msの合成母音の周期ごとの揺れが高F0ほど消える。元jitter 0.6%は80Hzで0.3%、250Hzでは0.05%へ低下し、元shimmer約10%も80Hzで9.4%、250Hzで1.0%。170–400Hzの日本語自然音声でも周期変動と息雑音の誤分離を観察。狭帯域再合成と非公式聴取の報告で、かわいさの評価ではない。
  - ラボで一つ試す：同じ母音・揺らぎ・声道でF0のみを変えて、現行の固定窓解析と周期同期解析が復元したjitter/shimmerを比較し、息の融合感を別に聴く。

- **High-density Discrete HMM with the Use of Scalar Quantization Indexing**（Mak・Au Yeung・Lai・Siu、香港科技大学、Interspeech 2005、[本文・DOI](https://doi.org/10.21437/Interspeech.2005-690)）
  - わかったこと：39次元MFCCを4グループに分け、各次元の少数ビット量子化から組合せの番地を作り、ガウス混合の状態確率を事前計算した表で置換。英語WSJ0約14時間/83人学習・330発話/8人評価、5000語・bigram LM付きでWER9.71%→11.60%。音響パラメータ格納量15.8→157MBと膨らみ、Pentium4 3.2GHzで速度優位は実時間5倍未満の待ち時間を狙う場合。小型化や自由音素PERの実証ではない。
  - ラボで一つ試す：MIMIの分類器に全次元の巨大な表を作らず、少数特徴だけの離散表を試し、単一CPUの速度・表容量・未見話者PERの3軸で現行の連続値モデルと比較する。

- **A model of dynamic characteristics of the voice source and formant trajectories**（Imaizumi・Imagawa・Kiritani、ICSLP 1990、[要旨・DOI](https://doi.org/10.21437/ICSLP.1990-44)）
  - わかったこと：多項式の声帯音源と、母音間の共鳴移動＋周辺子音の影響の和で構成するフォルマント軌道。分析合成対照より母音明瞭度は低速・高速ともわずかに改善、低速子音も改善したが高速子音は6%低下と報告。要旨のみ確認、聴取人数・条件の詳細は未確認。
  - ラボで一つ試す：同じGenesisの相互調音規則で通常速度と早口を別々に評価し、母音間の補間と子音由来の軌道を個別に切り替え、音素欠落と声質変化を分けて測る。

- **[Variation of glottal LF parameters across F0, vowels, and phonetic environment](https://www.isca-archive.org/voqual_2003/tooher03_voqual.pdf)**（Tooher・McKenna、Dublin City University、VOQUAL 2003、§2–4）
  - わかったこと：アイルランド英語男性2名、3母音×4子音環境×7指定音高90–210Hz×3回を録音し、カルマンフィルタ付き逆推定からLFパルスを当てはめた。音高に伴う開閉の時間変化は全パラメータ一様ではなく、母音や周辺子音にも依存。女性高音の一般化・聴感・kawaiiは未検証。
  - ラボで一つ試す：同一話者の複数音高・母音・子音環境の発声を計測し、LF開閉時間を一律F0比例にした場合と、条件付き規則にした場合の声質を比較する。

- **Voice quality dimensions of pitch accents**（Lintfert・Wokurek、Stuttgart大学、Interspeech 2005、[本文・DOI](https://doi.org/10.21437/Interspeech.2005-48)）
  - わかったこと：独語1話者の約160分コーパスから約1100音節を解析し、上昇・下降の文アクセントと単語強勢を区別。スペクトルから推定した声帯開口率・音源強度はアクセントに対応し、EGGの開閉段階にも差があった。声帯運動の直接計測ではなく音響推定とEGGの相補的情報、話者一般化は未検証。
  - ラボで一つ試す：同じ音素とF0軌道に対し独語のアクセント時だけ音源開口率を変えるA/Bを作り、強勢と響きの自然さを別評価する。

- **Speech Recognition with a Generative Factor Analyzed Hidden Markov Model**（Yao・Paliwal・Lee、UC San Diego・Griffith大学、Eurospeech 2003、[本文・DOI](https://doi.org/10.21437/Eurospeech.2003-191)）
  - わかったこと：音響状態ごとのガウス混合に低次元の連続潜在変数を導入して観測特徴の共分散を少数パラメータで表す非ニューラル統計モデル。Aurora2清音声1000発話学習・1000発話評価の数字認識で最高単語正解率88.96→90.93%、数字モデル当たり自由パラメータ624–2496の対照に対し最良672。公開モデル容量・速度・自由音素PERは未確認。
  - ラボで一つ試す：MIMIの隣接・相関特徴に低ランクの共有成分を設け、現行分類器と同じ学習/未見話者評価でモデル実バイト・速度・PERを同時比較する。

- **[A New Pitch Synchronous Time Domain Phoneme Recognizer Using Component Analysis and Pitch Clustering](https://doi.org/10.21437/Eurospeech.2003-681)**（Prieto・Jiang・Choi、Stanford大学、Eurospeech 2003、表1）
  - わかったこと：TIMIT英語男性の有声音20種を声帯閉鎖間の周期波形から正規化・PCAし、ガウス分布で識別。20次元でほぼ頭打ち、1音高群37.40%→3群37.45%の正解率、混合数を増やしても改善しない条件が多い。閉鎖位置誤差に敏感。未見話者分割・実測容量・速度・連続音素PERは未確認。
  - ラボで一つ試す：MIMIの有声音認識に周期同期の20次元特徴を追加する比較を行い、閉鎖位置誤差を意図的にずらして現行特徴との頑健性差を測る。

- **[Amplitude-Based Source Parameters for Measuring Voice Quality](https://www.isca-archive.org/voqual_2003/gobl03_voqual.pdf)**（Gobl・Ní Chasaide、Trinity College Dublin、VOQUAL 2003、§4–5）
  - わかったこと：日本語女性1話者の自発発話から弛緩3・緊張5音節、各10声帯周期を逆推定。音高の範囲が広い例では、周期正規化したNAQより非正規化AQの方が著者の聴感分類に近く、閉鎖後減衰時間TaとAQの相関0.85。高音との交絡・少数の選別例につき一般化やkawaiiの証明ではない。
  - ラボで一つ試す：同一の声質で音高だけ変えた合成と、同じ音高で声門閉鎖だけ変えた合成を用意し、AQ/NAQの変化と聴感を別々に対応させる。

- **[A New State-dependent Phonetic Tied-Mixture Model with Head-Body-Tail Structured HMM for Real-time Continuous Phoneme Recognition System](https://doi.org/10.21437/Interspeech.2006-443)**（Park・Ko、Korea University、Interspeech 2006、表1–3）
  - わかったこと：韓国語452単語中の単母音分類（複母音を統合、未見話者）で中央は音素共通、両端は隣接音条件付きのHMM。通常の共有混合モデルPER19.74%（2064ガウス）に対し、両端の一部を共有対象外にすると9.21%（2008ガウス）、可変コードブック9.11%。全音素の自由認識・実ファイル容量・速度は未確認。
  - ラボで一つ試す：MIMIの音素中央と開始・終了の統計を分離し、隣接条件で変わる端だけを残す圧縮法を、同一バイト予算の未見話者PERと境界誤差で比較する。

- **[Glottal Spectral Separation for Parametric Speech Synthesis](https://doi.org/10.21437/Interspeech.2008-1760)**（Cabral・Renals・Richmond・Yamagishi、Edinburgh大学、Interspeech 2008、§3–4）
  - わかったこと：スペクトル包絡から推定LF声門音源の振幅スペクトルを除いて声道と分離し、同じ元発話をLF音源とインパルス列で再合成。英語男性1話者・共鳴音のみ10文、実験室23人・Web12人の聴取でLFが一般に自然と選ばれ、F0固定の息声への変更も有効。強い調音・無声音・自由文TTS・kawaiiは未検証、実験室の音量差に注意。
  - ラボで一つ試す：同一のGenesis声道包絡を固定し、音源の形だけ切り替える音量整合A/Bでブザー感と息の一体感を別評価する。

- **[WAL - a speech recognition programming language](https://doi.org/10.21437/ICSLP.1990-59)**（Atkinsほか、ICSLP 1990、要旨のみ）
  - わかったこと：波形や音響特徴から音素を判定する規則を関数型の記述言語にし、時間前後関係・文脈木・変形可能な形状テンプレートを組み合わせる。誤発火を逆向きに説明し、時間境界付き/なしの音素列を出力、PrologからCへ再実装。精度・サイズ・現行ソース公開は未確認。
  - ラボで一つ試す：MIMIの既存分類器について、誤認した音素のどの特徴と文脈条件が判定を動かしたかを、同一音声に対する寄与の明細で比較する。

- **[Efficient phone based recognition engines for Chinese and English isolated command applications](https://www.isca-archive.org/iscslp_2002/menendezpidal02_iscslp.pdf)**（Menéndez-Pidalほか、Sony NSCA、ISCSlP 2002、表3–4）
  - わかったこと：英語・普通話・広東語の限定コマンドHMM、20 MFCC系特徴。単音素340KB/広い探索で平均96.0%、45KB/狭い探索81.4%、半MBの文脈付き三音素・300状態探索で英95.5%・普98.0%・広98.2%。話者非重複・辞書あり・中国語声調は省略、広東語同義統合も寄与。自由音素PERや自由文WERではない。
  - ラボで一つ試す：MIMIの音響モデル容量・探索幅を別々に固定して、同一未見話者による精度/速度の曲線を出し、少量の文脈依存規則が単音素容量増より効くか測る。

- **[The temporal properties of spoken Japanese are similar to those of English](https://doi.org/10.21437/Eurospeech.1997-355)**（Arai・Greenberg、ICSI/UC Berkeley、Eurospeech 1997、§2–6）
  - わかったこと：日本語電話自発話90話者の休止等を除いた素材から日本語15分・5358音節の変調スペクトルと音節長分布を比較、英語Switchboardの2925音節・別の2分間スペクトルと大筋が似る。日本語のモーラも時間長は一定でなく、2–8Hzは音節スケールの広い傾向であって音素が固定周期で跳ぶ証明ではない。
  - ラボで一つ試す：同じ台詞の日英Genesisで均一拍と実録から抽出した長短分布を比較し、変調分布・明瞭度・自然さを別々に測る。

- **[The Influence of Vocal Effort on Human Speaker Identification](https://doi.org/10.21437/Eurospeech.2001-236)**（Brungart・Scott・Simpson、Eurospeech 2001、表1–3）
  - わかったこと：男女各4話者の英語3短句を囁き・普通・叫びで録音、音量を揃えて30人に4択の話者識別を学習させた。同一発声法で囁き男性69%/女性67%、普通90%/86%、普通で学習して囁き51%/37%（偶然25%）。F0がなくても識別情報が残り、発声法をまたぐと低下。声の有無・親しい話者への一般化・kawaiiは別問題。
  - ラボで一つ試す：同一話者から普通声で抽出した響きの規則と囁き専用の響き規則を比較し、発話内容固定で話者の識別と声らしさを別評価する。

- **[On the importance of various modulation frequencies for speech recognition](https://doi.org/10.21437/Eurospeech.1997-104)**（Kanedera・Arai・Hermansky・Pavel、Eurospeech 1997、図1–2）
  - わかったこと：日本語216単語、男性10人清音で学習・別男性5人の計算機室録音で評価。16帯域の包絡時間軌道を511タップFIRで変調帯域制限するDTW認識で未処理86%、2–16Hz保持90.6%、4–16Hz保持65.5%。この条件では1–16Hz、とくに4Hz付近が有用。限定単語認識であり自由音素列や声の必要条件ではない。
  - ラボで一つ試す：MIMIの同一音響特徴で変調帯域を分けるアブレーションを行い、未見話者・雑音ありなしのPERと音素境界の影響を測る。

- **[2010, a speech oddity: Phonetic transcription of reversed speech](https://doi.org/10.21437/Interspeech.2010-387)**（Pellegrino・Ferragne・Meunier、CNRS/Lyon・Paris 7、Interspeech 2010、表3）
  - わかったこと：フランス語女性1話者の無意味語47個を全体逆再生、専門音声学者4人に転写させた。完全一致は9–15/47（合計52/188）、広い音素分類66.9%、口腔母音は平均90%以上識別。破裂音は複数音素と知覚されやすい。時間反転は音声の手掛かりを全消去するわけではなく、話者同定やkawaiiは未測定。
  - ラボで一つ試す：同じ声の母音と破裂音を別々に局所反転して、持続部と過渡部の音素識別・声らしさを分けて評価する。

- **[Hidden Feature Models for Speech Recognition Using Dynamic Bayesian Networks](https://doi.org/10.21437/Eurospeech.2003-693)**（Livescu・Glass・Bilmes、MIT・Washington大学、Eurospeech 2003、表1–2）
  - わかったこと：有声性・鼻腔・調音位置等8特徴を条件付き確率表で表す非ニューラルDBN、Aurora2連結数字。雑音付き学習・評価のbabble 0dBで音素HMM単独WER46.0%→特徴併用43.7%、特徴単独は多くの条件で悪化。調音特徴の独立性や非同期性は未解決で、自由音素PER・バイト容量未検証。
  - ラボで一つ試す：MIMIの音素表を残したまま調音特徴による共有モデルの寄与を調べ、単独・併用を同じバイト予算の未見話者で比較する。

- **[Physiologically-motivated modeling of the voice source in articulatory analysis/synthesis](https://doi.org/10.21437/Eurospeech.1993-43)**（Schroeter・Cranen、Eurospeech 1993、要旨のみ）
  - わかったこと：声帯が閉じ切らない漏れと、振動部から独立した声門の隙間という2種類を分けた声門幾何モデル。前者はスペクトル傾斜を急にするが、後者は雑音以外の決定論的音源の高域成分も増強しうるとシミュレーションで報告。実録・聴取評価詳細は未確認。
  - ラボで一つ試す：同じ音高・声道で隙間の種類だけを変え、倍音高域と息雑音を別々に測り、単一の息量係数では表せない声質差があるか調べる。

- **[The design of acoustic parameters for speaker-independent speech recognition](https://doi.org/10.21437/Eurospeech.1997-33)**（Bitar・Espy-Wilson、Boston大学、Eurospeech 1997、表2）
  - わかったこと：周波数帯域エネルギーの相対量やF3基準の帯域からFisher基準・決定木で調音特徴を選択。TIMIT独立504文の特徴分類誤りはソノラント5.4%、摩擦の鋭さ5.0%、口蓋8.0%、破裂音の調音位置27.0%。特にF3基準で男女の分布差を縮める例。既知区間の特徴分類であり自由音素PERではない。
  - ラボで一つ試す：MIMIの絶対周波数帯と話者のF3に相対化した帯域特徴を同一未見話者で比較し、声の細い話者・太い話者別の誤認と抽出コストを測る。

- **[A new speech synthesis system based on the ARX speech production model](https://doi.org/10.21437/ICSLP.1996-361)**（Zhu・粕谷、宇都宮大学、ICSLP 1996、§2–5）
  - わかったこと：録音から周期同期ARX・Kalman推定でRK声門音源とフォルマント/反共鳴を抽出し、WindowsのGUIで時系列を加筆・削除・拡縮、数値をテキスト保存して再合成する非ニューラル方式。開口率変更でも声門閉鎖時点を保存する構成。定量的聴取結果、コード公開、未見文合成は未確認。
  - ラボで一つ試す：同じGenesisの声門閉鎖時刻を固定したまま開口率だけ動かし、響き・息・声の立ち上がりがどの程度独立に制御できるか比較する。

- **[Speaker Recognition with Nonlinear Distortion: Clipping Analysis and Impact](https://doi.org/10.21437/Interspeech.2018-2430)**（Xia・Hansen、UT Dallas、Interspeech 2018、§3–4）
  - わかったこと：ファイル内の極値付近が連続する平坦波形を検出するClipDaTは再正規化後の飽和にも対応する発想。15人の聴取評価で飽和0/0.5/1/5/10/15%のMOS4.6/4.5/4.2/4.0/3.8/3.0、TIMIT客観評価6300録音/条件。聴取素材数の本文記述に不整合があり、個々の音声やkawaii判定への適用は未証明。
  - ラボで一つ試す：既存ゲートの飽和検出を、同じクリップを減衰・正規化して最大値を下げた対照で評価し、単なる大音量と真の平頂化を分離する。

- **[Auditory-based Formant Estimation in Noise using a Probabilistic Framework](https://doi.org/10.21437/Interspeech.2008-646)**（Gläser・Heckmann・Joublin・Goerick、Honda Research Institute Europe、Interspeech 2008、図5・表1）
  - わかったこと：128本のGammatone帯域と傾斜補正・周波数平滑化の後、F1〜F3を独立でなく同時にベイズ追跡。VTR-Formant手ラベルでクリーン時の相対誤差8〜23%改善、雑音条件全体の大誤差率はF1 22.4%、F2 17.7%、F3 24.1%（従来Snack 32.4/21.0/34.3%）。男女判定はクリーン男性96%・女性56%と偏り、女性F2の誤追跡も残る。ASR精度やkawaiiは未測定。
  - ラボで一つ試す：Genesis抽出時の独立フォルマント追跡と順序・連続性を考慮した同時追跡を女性高F0の手ラベル付き未見素材で比較する。

- **[Local Transformation Models for Speech Recognition](https://doi.org/10.21437/Interspeech.2006-447)**（Miguelほか、Zaragoza/Valencia、Interspeech 2006、図1・表1）
  - わかったこと：音響HMMの状態探索で局所的な周波数伸縮も同時に推定する非ニューラルMATE。雑音なしTIDIGITS 326話者（成人男女・児童男女）の限定数字認識。話者群不一致の孤立数字3586学習・3582評価、42比較で最良HMM比WER相対70%減。一致条件で全話者2.67→2.34%、7群平均相対9.7%減。モデル間でパラメーターを共有するが探索コスト増はあり、自由音素PER・実バイト容量は未検証。
  - ラボで一つ試す：MIMIの固定話者正規化と時間変動する少数の伸縮候補の比較で、未学習話者PER・速度・容量を同時に測る。

- **[Rapid Porting of ASR-Systems to Mobile Devices](https://doi.org/10.21437/Interspeech.2005-116)**（Köhler・Fügen・Stüker・Waibel、Karlsruhe、Interspeech 2005、表7）
  - わかったこと：400MHz PDA、ドイツ語ナビ2500語・約300文法規則、評価13話者52分。既存HMMを再学習せず整数演算/8bit量子化等でRTF28→5.2、WER19.7→20.2%、音響モデル容量1/4。全最適化ではRTF2.6・WER23.0%。近接フレームの平均統合は単独でWER20.2%、残響・雑音では効きにくい。自由音素認識ではない。
  - ラボで一つ試す：MIMIの可読原表を残し、実行時量子化のみでPER・バイト数・速度の変化を未見話者で測り、フレーム平均化は別実験に分離する。

- **[Place of articulation cues for voiced and voiceless plosives and fricatives in syllable-initial position](https://doi.org/10.21437/ICSLP.2000-764)**（Chen・Alwan、UCLA、ICSLP 2000、表3–4）
  - わかったこと：米英語成人男女各2人のCV（8子音×3母音×4反復）で、母音開始F1付近のレベルと直前の雑音レベルとの差から唇音／歯茎音を分類。摩擦音84〜100%、破裂音81〜100%（高域雑音との比較）。母音によってフォルマント単独は不安定。既知区間・同一小標本での分類で、未見話者PERや人間の聴取成績ではない。
  - ラボで一つ試す：MIMIの子音特徴に母音開始と直前雑音の相対レベルを一項目だけ加え、自由音素列で未見話者の調音位置誤りが減るか評価する。

- **[Effect of Formant and F0 Discontinuity on Perceived Vowel Duration: Impacts for Concatenative Speech Synthesis](https://doi.org/10.21437/Interspeech.2017-1161)**（Bořil・Šturm・Skarnitzl・Volín、Charles University、Interspeech 2017、図2）
  - わかったこと：チェコ語男性合成4文、母語話者25人の二択聴取。母音後半だけのF1/F2 ±11.5%変化で実時間不変でも短く／長く知覚された例あり。F0 ±2半音単独は一貫した効果なし、同一F2変化を母音全体に施した1対照も非有意。/iː/ は全8対象操作で有意効果なし。文末では響きの変化も時間知覚に影響しうるが、可愛さや日本語のモーラは未測定。
  - ラボで一つ試す：同じ実時間の母音で響きだけを終端に向けて変化させ、自然な滑らかさを維持した場合と急変の場合の耳で感じる長さを比べる。

- **[A speech formant synthesizer based on harmonic + random formant-waveforms representations](https://doi.org/10.21437/Eurospeech.1993-387)**（Grau・d'Alessandro・Richard、Eurospeech 1993、要旨のみ）
  - わかったこと：PACOは準周期成分とランダム共鳴波形を併用し、振幅を並列フォルマント、周期成分の位相を直列フォルマント、ランダム成分の位相を乱数で決める方式。並列合成の位相干渉を避けつつ各共鳴の強さを制御する設計で、単独のフォルマント合成と接合TTSへの実装が報告されている。ソース・定量評価未確認。
  - ラボで一つ試す：同じ振幅スペクトルのGenesis出力で周期成分の相対位相だけを変え、ブザー感と波形ピークの関係を耳と測定で分けて確かめる。

- **[A Simulation Study on the Effect of Glottal Boundary Conditions on Vocal Tract Formants](https://www.isca-archive.org/interspeech_2017/uezu17_interspeech.html)**（Uezu・Kaburagi、九州大学、Interspeech 2017、図3–10）
  - わかったこと：成人日本語男性1人のMRIから五母音の管形状を取り、声道・声門・声門下の連結管モデルを計算。F0 100 Hzで開口条件を走査すると、全母音のF1が声道単独モデルより上昇し、/i/では20%超、/o/では10%超の上昇例。声門開放度と幅のどちらが支配的かは要旨と結論の記述に不一致があり、F2は一貫した傾向なし。実測・聴取・高F0への一般化は未検証。
  - ラボで一つ試す：同じ声道形状とF0で声門開放度だけを動かす物理モデルと完全独立の音源・フィルタを比較し、F1と母音識別の変化を測る。

- **[Time-Domain Envelope Modulating the Noise Component of Excitation in a Continuous Residual-Based Vocoder for Statistical Parametric Speech Synthesis](https://doi.org/10.21437/Interspeech.2017-678)**（Al-Radhi・Csapó・Németh、Interspeech 2017、図4–5）
  - わかったこと：CMU-ARCTIC男女各1人・100文ずつの分析再合成で、4種の高域雑音時間包絡を比較。Hilbert/True包絡は位相歪み偏差を元音に近づけた。一方12人（英語母語2人）、70音声のMUSHRA自然さ評定は従来方式との有意差なし。症例によってブザー感が出る可能性を著者自身が指摘。録音由来残差を使う方式で、Genesisの直接代替ではない。
  - ラボで一つ試す：Sparklessの雑音包絡だけを変え、位相偏差の改善とブザー感減少が一致するか、同一音高・同一声道の聴き比べで確認する。

- **[Towards a non-parametric acoustic model: an acoustic decision tree for observation probability calculation](https://doi.org/10.21437/Interspeech.2008-105)**（Droppo・Seltzer・Acero・Chiu、Interspeech 2008、図1–3）
  - わかったこと：39次元PLPを音響決定木で離散化し、末端の音素状態頻度で観測確率を得る非ニューラル方式。Switchboard12.5/200時間、RT03評価、44音素×3状態の強制アラインメント済みフレーム分類。MMI分割木は最尤GMMを上回り、識別学習GMMに近い精度でベクトル演算数を約1/16にできたが、同容量では識別学習GMMが最高。自由音素PER、デコーダ実装効果、実バイト数は未検証。
  - ラボで一つ試す：MIMIの音響スコアを可読な決定木＋頻度表に置き換える比較を、同容量・同デコーダ・未見話者で行い、フレーム分類でなく自由音素PERを測る。

- **[HMM-based speech recognition using decision trees instead of GMMs](https://doi.org/10.21437/Interspeech.2007-567)**（Teunen・赤峯、東芝、Interspeech 2007、表1–3）
  - わかったこと：Aurora2米英語連結数字・8440発話学習。0–20dB平均認識率はPLP+フィルタバンクの決定木89.2/87.9/89.1%、PLP+エネルギーの従来GMM89.2/88.6/88.7%（A/B/C）。3木混合では89.5/88.5/89.6%、閾値の両分岐を連続重みで混ぜる方式では91.2/89.6/90.9%だがパラメータ50%増。音響特徴と木の相性が重要。自由音素PER・実容量は未検証。
  - ラボで一つ試す：MIMIの音響尤度に少数の可読条件分岐を使う比較で、特徴セットを固定した条件と各方式最適化条件を分離し、未見話者PER・サイズ・速度を測る。

- **[Speech recognition using soft decision trees](https://www.isca-archive.org/interspeech_2008/ajmera08_interspeech.html)**（Ajmera・赤峯、東芝、Interspeech 2008、表1–2）
  - わかったこと：Aurora2数字認識で最初から連続的な分岐を学習する木。小規模実験では硬い木から変換50kパラメータに対し33kで同程度（A/B/C 87.4/85.0/87.5%→86.3/86.0/88.4%）、全学習セット・同ノード数で新方式90.9/89.7/90.7%、標準GMM89.2/88.6/88.7%。バイト数、自由文・音素列性能なし。
  - ラボで一つ試す：同じ未見話者評価で硬い分岐の小型木と連続閾値の木を比較し、境界付近の誤認とモデル容量の交換条件を測る。

- **[R_d as a Control Parameter to Explore Affective Correlates of the Tense-Lax Continuum](https://doi.org/10.21437/Interspeech.2017-1448)**（Murphy・Yanushevskaya・Ní Chasaide・Gobl、Interspeech 2017、表1）
  - わかったこと：同じ英語発話のLF声門波形をRd 0.49〜2.84で変化、F0固定で声門波形・励起強度・息を連動させた11合成刺激と元音を英語母語30人が5回評価。緊張側は怒り、弛緩側は悲しみ、中間は満足が多い傾向だが一対一対応はない。緊張最大の怒り27%、興奮21%。話者・発話限定、励起強度等も変化、kawaiiや日本語は未評価。
  - ラボで一つ試す：同一声道・F0でLF波形の緊張度を段階的に変え、一定RMS対照も用意して、感情・可愛さ・ブザー感が独立かを比較する。

**Speech intelligibility derived from exceedingly sparse spectral information** — Greenberg, Arai & Silipo (ICSLP 1998) [原典・本文](https://www.isca-archive.org/icslp_1998/greenberg98_icslp.html) / DOI: 10.21437/ICSLP.1998-473
- 何がわかった：TIMIT英語朗読を16kHzで4本の狭帯域（298–375、750–945、1890–2381、4762–6000Hz）に分離。米英語母語の聴者13名は単独帯域2–9%に対し全4本同時88.8%の単語正答。別17名の実験では帯域間の50msずれで53.6–65.0%（同期88.3%）。各文4回まで聴取可。人間による文脈ありの単語正答率であり、挿入誤り込みWERでも音素単独認識でもない。
- ラボで何を一つ試す：同一発話の4帯域を同期・25/50msずらしで比較し、MIMIのPERと人の聴き取りを分ける。帯域の平均強度だけでなく、帯域間の変化の時刻を保持する価値を測る。

**Temporal constraints on speech intelligibility as deduced from exceedingly sparse spectral representations** — Silipo, Greenberg & Arai (Eurospeech 1999) [原典・本文](https://www.isca-archive.org/eurospeech_1999/silipo99_eurospeech.html) / DOI: 10.21437/Eurospeech.1999-677
- 何がわかった：TIMIT英語朗読の4狭帯域、遅延実験16名。同期84%の単語正答から中央2帯域250ms遅延で41%。低域2帯域の包絡変調は約15Hzで成績が飽和する一方、高域2本は21Hzでも未飽和。各条件10文、4回まで聴取可能、同期70%未満の聴者は分析除外。3–8Hzだけを言語情報・声成立の必要十分条件とする根拠ではない。
- ラボで何を一つ試す：同じ波形の高域包絡だけ8/15/25Hzで低域通過させ、摩擦・破裂音のPERと声質の変化を別々に測る。全帯域一律の平滑化と比較する。

**Phone transition acoustic modeling: application to speaker independent and spontaneous speech systems** — Nedel, Singh & Stern (ICSLP 2000) [原典・本文](https://www.isca-archive.org/icslp_2000/nedel00_icslp.html) / DOI: 10.21437/ICSLP.2000-876
- 何がわかった：CMU Sphinx-IIIのHMMで音素中央と隣接音への移行を別の単位にした。MULT_REG朗読約2時間で学習、朗読・自発話各約0.5時間の試験。中央状態を復号辞書から省くと自発話WER52.5→50.7%、朗読19.8→23.4%。ただし通常の文脈依存triphoneは同データで14.0/38.5%と強く、境界だけの方式が全般的に優れるわけではない。辞書付き単語認識でありMIMIの自由PERとは別競技。
- ラボで何を一つ試す：MIMIの中央音素状態を必須から任意にした比較を、同一の読み・自然会話の未学習データで行う。音素破壊の仮説を、中央省略の利益と損失の両方から検証する。

**Individual differences in cue weights are stable across time: The case of Japanese stop lengths** — Idemaru, Holt & Seltman (JASA 2012) [原典](https://doi.org/10.1121/1.4765076) / [著者公開本文](https://www.cmu.edu/dietrich/psychology/holtlab/PDF/lori.%20MY%20Papers/IdemaruHoltSeltman2012.pdf)
- 何がわかった：日本語母語話者の「せた／せった」二択では、閉鎖の絶対時間と先行モーラに対する相対時間の重みが人によって大きく異なり、全体平均ではほぼ等しい。35名募集、23名再試験（平均59日後）で個人の重み相関 r=.69（大きく変わった1名も含む、p<.001）。発音二択の実験であり、kawaiiの好みの安定性を示すものではない。
- ラボで何を一つ試す：Colliderで放出された閉鎖サンプル数・解除・F0を固定し、先行母音の安定部分の長さだけ変えた対を作る。曖昧な領域を実測で選び、MIMIの判定と人の選択を別記し、平均だけで個人差を消さない。試験のために新しい品質ゲートは増やさない。

**促音に隣接する母音の時間長の特徴について：CSJの分析** — 藤本雅子・前川喜久雄（音声研究 2014）[原典・公開要旨](https://doi.org/10.24467/onseikenkyu.18.2_10)
- 何がわかった：日本語話し言葉コーパス（自発話）では促音の前の母音と撥音が長い傾向、後続母音の長さには明確な傾向なし。閉鎖音・摩擦音とも先行母音への効果が確認された。朗読での報告を自発話へそのまま外挿できない。本文の数値は未確認で、後続音のスペクトルや解除情報を否定する結果ではない。
- ラボで何を一つ試す：後続母音長だけで判断せず、音素破壊で残った後続側の証拠を解除音・スペクトル・持続時間に分け、同一話者の朗読と自発話で比較する。

**Relational timing in the production and perception of Japanese singleton and geminate stops** — Idemaru & Guion-Anderson (Phonetica 2010) [原典・公開要旨](https://pubmed.ncbi.nlm.nih.gov/20798568/) / DOI: 10.1159/000319377
- 何がわかった：話速を変えた産出では閉鎖長／先行モーラ長、閉鎖長／後続母音長の両比率が分類に有用。聴取では先行モーラ長の効果が大きく、後続母音長は限定的。分類器の情報量と人の手がかりの重みは同じとは限らない。要旨確認、人数・詳細成績は本文未確認。
- ラボで何を一つ試す：閉鎖が一定で前後どちらか一方だけの長さを変更した対を別々に試し、MIMIの認識と人の二択を比較する。

**Inducing decision tree pronunciation variation models from annotated speech data** — Jande (Interspeech 2005) [原典・公開要旨](https://www.isca-archive.org/interspeech_2005/jande05_interspeech.html) / DOI: 10.21437/Interspeech.2005-608
- 何がわかった：会話の階層（談話・発話・句・語・音節・音素）に紐付けた注釈から、可読な発音変異の決定木を学習。標準発音列と実際の注釈のPER22.1%に対し、10分割交差検証の木は9.9%。音声波形からの自由認識ではなく既知語の発音変異の予測。本文のコーパス規模・言語・モデル容量は未確認。
- ラボで何を一つ試す：MIMIの誤読例について、標準読みと自然発音のズレを別に記録し、発話前後の情報から読みの変異を説明できる小さな規則を未使用の文で検証する。

**A robust glottal source model estimation technique** — Fu & Murphy (Interspeech 2004) [原典・本文](https://www.isca-archive.org/interspeech_2004/fu04_interspeech.html) / DOI: 10.21437/Interspeech.2004-86
- 何がわかった：簡単なRosenberg波形から初期値を作り、LF声門波形と時変ARX声道をKalman推定・局所最適化で同時に推定。合成母音/IY/、5声質各100条件で開閉時刻等の相対誤差4.63–43.18%、特に閉鎖後の戻り時間・振幅の推定にばらつき。男性の実声1文でEGG由来の開口率に対応する時刻の平均相対差10.47%。声門周期・モデル仮定に依存し、自然さ・kawaii・他話者一般化は未確認。
- ラボで何を一つ試す：正解の発声パラメータが既知のSparkless合成音で、声源と声道推定の初期値を一変数ずつ振り、数値表の復元誤差と波形誤差を分離する。

**Decision Tree Acoustic Models for ASR** — Ajmera & Akamine (Interspeech 2009) [原典・本文](https://www.isca-archive.org/interspeech_2009/ajmera09_interspeech.html) / DOI: 10.21437/Interspeech.2009-432
- 何がわかった：WSJ0英語約7000発話84話者で学習、5千語閉語彙330発話8話者、同じ辞書・2-gram LM・MFCC・HMMで音響尤度を比較。決定木451kパラメータ（monophone）77.1%、triphone766k 87.1%、話者性別情報770k 88.1%、音響分割した木の集合747k 89.1%、GMM1.74M 92.5%。いずれも単語認識成績、パラメータ数はバイト数と別。HMM単語辞書・LMあり、MIMIの自由音素PERとは直接比較できない。
- ラボで何を一つ試す：現在の音響表を大きくせず、音素前後の文脈や音響的話者クラスタを条件分岐で持たせる比較。表の実バイト数と未学習話者PER・速度を同条件で測る。

**Exploratory study in ethnophonetics: Comparison of cross-cultural perceptions of Japanese cake seller voices among Japanese, Chinese and American English listeners** — Erickson et al. (Speech Prosody 2018) [原典・本文](https://www.isca-archive.org/speechprosody_2018/erickson18_speechprosody.html) / DOI: 10.21437/SpeechProsody.2018-80
- 何がわかった：女性3名の接客声／普段声の6サンプルを日本語話者110名、中国語話者38名（日本語学習者）、米英語話者20名（日本語未学習）が5段階で接客適性を評価。日本の最高評3.7の声は中国2.3、米2.1。最高F0の声を中国、F0の振幅が大きい声を米、息っぽさ＋twangを伴う声を日本が好んだとの著者の解釈。3話者の自然発声なので各因子は共変し、かわいさの一般規則ではない。
- ラボで何を一つ試す：同一声・同一台詞でF0平均を固定し、F0の変動幅だけを変えて聴き比べる。好みと司会らしさは別質問、言語圏ごとの印象も混ぜない。

**Cross cultural differences in arousal and valence perceptions of voice quality** — Erickson et al. (Speech Prosody 2020) [原典・本文](https://www.isca-archive.org/speechprosody_2020/erickson20b_speechprosody.html) / DOI: 10.21437/SpeechProsody.2020-147
- 何がわかった：英語母語の女性1名が9種の持続母音を発声し、日本40・中国24・ブラジルポルトガル語20名が評価。全群で開口率（OQ）が小さい刺激は興奮寄り。好意では日中は高F0・小OQ、ブラジルは低F0・急なスペクトル傾斜（OQは統計的有意でない、p=.16）。録音は少数の組合せで、提示方法にも群差があり、単独母音の好意はkawaiiや長文の自然さと別。
- ラボで何を一つ試す：同じ声道とF0を保ち、声門開口時間だけを可逆に振った母音と長文を比較し、息・明るさ・かわいさを別々に聴く。

**Who Finds This Voice Attractive? A Large-Scale Experiment Using In-the-Wild Data** — Suda, Watanabe & Takamichi (Interspeech 2024) [原典・本文](https://www.isca-archive.org/interspeech_2024/suda24_interspeech.html) / DOI: 10.21437/Interspeech.2024-173 / [研究データ](https://github.com/sarulab-speech/Coco-Nut)
- 何がわかった：日本語が分かる885名が既に魅力的と評価されていた自然音声1800区間の一部（各30区間）を6段階で評定。検証・試験の発話別男女群平均の相関r=.65、同じ声に正反対の判定もあった。F0以外の要因も示唆、WavLM話者表現とt-SNEは探索的可視化であり好みの予測器が実証されたわけではない。元データの選抜、話者性別が聴取者の注釈であることに注意。録音の再配布・学習許諾は別途確認。
- ラボで何を一つ試す：ユーザーが既に判定した許可済み音声について、可読DSP特徴と好みの順位を話者別・未評価の文で検証。平均MOSに還元せず、判定一致度や好みの分布も保存する。

**Towards a unified model for low bit-rate speech coding using a recognition-synthesis approach** — W. J. Holmes (ICSLP 1998) [原典・本文](https://www.isca-archive.org/icslp_1998/holmes98_icslp.html) / DOI: 10.21437/ICSLP.1998-380
- 何がわかった：音声認識側の区間HMMがF1–F3の直線的な移動を捉え、同じ区間の共鳴周波数・振幅・F0・有声度を並列フォルマント合成器に渡す。10 msごと6000 bit/sから、話者非依存の連続数字600–800 bit/s、話者依存500語の発話800–1000 bit/s（無音除外）に低減。滑らかな接続の区間は開始値を省略、声門の急変は別処理。著者の非公式試聴では明瞭度と話者性が残ったが、人数・定量聴取成績は示されず、自由音素PERや未録音テキストの合成モデルの証明ではない。
- ラボで何を一つ試す：同一のGenesis出力を分析し、10 msの制御列をMIMIの区間内で可逆に近似する試験。音素ラベル正誤と区間近似誤差を分け、元の声の特徴が失われる境界だけ細かくする比較を行う。

**Acoustic parameters of voice individuality and voice-quality control by analysis-synthesis method** — Kuwabara & Takagi (SCST 1990) [原典要旨](https://www.isca-archive.org/scst_1990/kuwabara90_scst.html)
- 何がわかった：F0・共鳴ピーク周波数・帯域幅を独立に操作した分析再合成の実験で、著者は下位3つの共鳴ピークの移動が話者性に特に効き、一様な5%移動で元話者らしさが失われたと報告。F0と帯域幅の操作の影響は比較的小さい。要旨のみ確認、人数・話者・文・評定方法不明。5%を普遍的閾値と扱ったり、声道長だけで全話者性が決まるという主張には使えない。
- ラボで何を一つ試す：同一のDSP声・F0・文で、F1〜F3の一様伸縮だけを±5%以内で小刻みに変えて盲検したときの話者性とkawaiiの別々の変化を検証する。

**A mobile phone embedded digit-recognition** — Lévy, Linares & Bonastre (DSPinV 2005) [原典要旨](https://www.isca-archive.org/dspinv_2005/levy05_dspinv.html)
- 何がわかった：状態ごとにガウス分布を全保存せず、共有分布表に対する変換値を保存する方式。フランス語の車内雑音付きVODIS数字認識、音響モデル50/100 kB上限の検討で100 kB未満の数字誤り率約10.9%、同容量のHMM基準より1ポイント未満悪化と報告。要旨のみ確認、実行時RAM、話者数、公開実装、学習時間は不明。限定数字語彙でありMIMIの自由音素PERとは別競技。
- ラボで何を一つ試す：MIMIの音響表で似た分布を共有し、音素・話者条件ごとに差分だけ保持する場合と現行表を比較。保存バイト数、ピークRAM、未学習話者PERを別に測る。

**Concatenative speech synthesis using a harmonic plus noise model** — Stylianou (SSW 1998) [原典・本文](https://www.isca-archive.org/ssw_1998/stylianou98_ssw.html)
- 何がわかった：録音した音素間接続用素材から、周期成分と声門周期に同期する高域雑音を別々に推定・変形。英語女性6話者・3文・聴取者41名の同一素材／同一韻律比較で、明瞭度・自然さ・好ましさの5段階評価全体平均HNM 3.00、TD-PSOLA 2.75。別試験44名では文章種別でMOS 3.46対3.91、韻律適合の影響も示唆。HNMは録音由来の接合・再合成であり、規則だけのMorasynthやGenesisの自然さを実証しない。また周波数で完全に周期／雑音を分ける仮定は物理的には厳密でないと著者も明記。
- ラボで何を一つ試す：Sparklessの同じ発声音に対し、雑音の周波数別エネルギーと声門周期へ同期する時間包絡だけを独立に比較し、音色と息の一体感を耳で確認する。

**Effect of speaking style on parameters of fundamental frequency contour** — Higuchi, Hirai & Sagisaka (SSW 1994) [原典要旨](https://www.isca-archive.org/ssw_1994/higuchi94_ssw.html)
- 何がわかった：プロのナレーターが日本語35文を平常・早口・怒り・穏やかの4様式で発声。藤崎モデルに基づく分析では怒りは基準F0が高く動きが小さく、穏やかではアクセントによる変動が大きく文節／句の大きな変動が抑えられ、早口は平常よりアクセント成分がやや小さいと報告。要旨のみ、1話者の観察で聴取実験や独立合成の効果は未確認。
- ラボで何を一つ試す：同一声・同一文章・発話速度を保ち、句全体と語アクセントのF0変動量の比だけを変更して穏やかさ・可愛さの印象を別に評価する。

**Multilingual text-to-phoneme mapping** — Riis, Pedersen & Jensen (Eurospeech 2001) [原典・本文](https://www.isca-archive.org/eurospeech_2001/riis01_eurospeech.html) / DOI: 10.21437/Eurospeech.2001-24
- 何がわかった：英独西芬の名前ダイヤル120候補/言語、試験21,900発話。HMM/NN混合の音響モデルは67共有音素・8bit、著者表記17 kb（別に文字→発音モデル40 kb）。同じ多言語G2Pで候補発音を一つに絞ると平均単語正解90.1%、候補分岐を許すと93.3%、手書き発音95.6%、言語同定して各言語G2P 90.5%（分岐あり）。10dB雑音で多言語分岐77.0–88.6%。ニューラル音響モデル、限定名前認識、辞書候補あり。自由音素PERや全体RAM・実行速度とは別。
- ラボで何を一つ試す：MIMIとGenesisの言語横断発音規則で同じ音素は共有し、競合する読みを一意に決めず複数候補を明示した場合の誤読み・表サイズ・速度を測る。NNの移植ではなく発音分岐の比較。

**Towards Robust Glottal Source Modeling** — Pérez & Bonafonte (Interspeech 2009) [原典・本文](https://www.isca-archive.org/interspeech_2009/perez09_interspeech.pdf) / DOI: 10.21437/Interspeech.2009-15
- 何がわかった：声門源と声道を同時推定し、5周期ずつ重ねる方式。39種の既知LF条件の合成信号では20dB雑音時の相対誤差はR0 3%、Rk 8%、Ra 34%、Ee 92%（振幅は声道側と補償関係）。スペイン語女性1話者の5母音×3声質、実音では逆推定波と近似波のSNR約6.5〜13.6dB。真の声門波との誤差ではなく、再合成聴取は非公式、息の雑音のモデル化は未完。
- ラボで何を一つ試す：Genesisの教師抽出で声門閉鎖の瞬間だけでなく複数周期にわたり声道と声門源を同時に当てはめる。既知の合成声で回収可能性を確かめ、特にEeと声道ゲインの識別不能を別試験する。

**Continuous speech recognition using syllabic segmentation and demisyllable hidden Markov models** — Weigel & Ruske (Eurospeech 1989) [原典要旨](https://www.isca-archive.org/eurospeech_1989/weigel89_eurospeech.html) / DOI: 10.21437/Eurospeech.1989-4
- 何がわかった：母音を核にして音節を前半・後半に分け、前後の調音の影響を含む単位を離散・ヒストグラム・混合ガウスHMMで識別し、音節境界を認識中に求める構成。要旨のみ、言語・精度・容量・辞書の条件は未確認。
- ラボで何を一つ試す：MIMIの固定長音素境界に代え、母音核を基準とする前後区間の特徴を可読表に保持。同じ未学習話者で誤り率・表容量・境界ずれを比較する。

**Quantized HMMs for low footprint text-to-speech synthesis** — Gutkin, Gonzalvo, Breuer & Taylor (Interspeech 2010) [原典要旨](https://www.isca-archive.org/interspeech_2010/gutkin10_interspeech.html)
- 何がわかった：従来の統計パラメータ合成用HMMに量子化を適用。特定の圧縮構成では聴取上有意な好みの差がなかったが、スペクトルの歪みも観測され、容量と音質の両立には条件選択が必要と報告。要旨のみ、具体的容量・試聴者数・声質は未確認。
- ラボで何を一つ試す：Genesisの抽出規則表を構造ごとに量子化し、同じ発話で容量、波形・スペクトル差、聴感を独立測定。保存容量だけ減っても可愛さが保たれるとは仮定しない。

**Voice source adaptation of synthetic phoneme spectra in speech recognition** — Blomberg (Eurospeech 1989) [原典要旨](https://www.isca-archive.org/eurospeech_1989/blomberg89_eurospeech.html) / DOI: 10.21437/Eurospeech.1989-313
- 何がわかった：フォルマント合成パラメータで音素見本を記述し、16帯域の音響特徴に変換して認識、話者固有の声門源スペクトルを認識中に適応。男声10名・26単語の孤立語で88→96%、男声6名・連続3桁で87.7→92.8%。有限状態の語彙・文法あり、要旨のみ、自由音素認識や表容量は未確認。
- ラボで何を一つ試す：Genesisの規則表からMIMIの音素特徴を直接生成し、声門源の話者適応だけ有無を切り替え、同一の未知話者・自由音素列でPERを比較する。

**Phoneme recognition in continuous speech using feature selection based on mutual information** — Shirai, Aoki & Hosaka (Eurospeech 1989) [原典・本文](https://www.isca-archive.org/eurospeech_1989/shirai89_eurospeech.pdf) / DOI: 10.21437/Eurospeech.1989-109
- 何がわかった：男性12名が100地名を2回発声、6名の1回目を学習、2回目と別6名を試験。音量変化・LPCメルケプストラムとその時間変化を情報量に基づき分類、音量コードの分割128→16でも判別力がほぼ同等。手動で区間境界を与えた全音素正解90.0%（同話者）、85.9%（未知話者）。自由音素PERではなく、地名重複・男声のみ・手動境界あり。
- ラボで何を一つ試す：MIMIの可読表で判別の情報量を保つ特徴クラスの統合を行い、未知話者だけで自由音素PER・容量・速度を同時比較する。

**Combining concatenation and formant synthesis for improved intelligibility and naturalness in text-to-speech systems** — Pearson, Moran, Hata & Holm (SSW 1994) [原典要旨](https://www.isca-archive.org/ssw_1994/pearson94_ssw.html)
- 何がわかった：ルール型フォルマント合成に録音の声門源・無声子音、一部の振幅包絡とフォルマント遷移を組み合わせ、旧合成より明瞭さ・自然さ・聴きやすさが改善したと報告。要旨のみ、聴取人数・数値は未確認。録音断片に依存する方式であり、Genesisの録音なし合成とは異なる。
- ラボで何を一つ試す：許諾済み原音から抽出した声門源の形状規則だけを合成に移し、無声子音・韻律を固定して、従来の声門発振との差を聴き比べる。

**Temporal patterns of critical-band spectrum for text-to-speech** — Jain & Hermansky (ICSLP 2000) [原典・本文](https://www.isca-archive.org/icslp_2000/jain00_icslp.pdf) / DOI: 10.21437/ICSLP.2000-301
- 何がわかった：認識にも使う音素周辺の帯域エネルギー時間パターンを重ね合わせ、区分線形写像でLPC係数に変換、パルスと雑音で再合成。音素内部だけを補間する単音素HMMより帯域の復元誤差が小さく、特に境界の誤差が減った。元の音素長は手動ラベルで既知、聴感・自由認識精度・未知話者への一般化は数値未報告。
- ラボで何を一つ試す：Genesis Atomの音素中心と周辺への影響を重ねる方式を、同じ音素と長さで境界を切る方式と比較し、MIMIの読みと聴感を独立測定する。

**Vowel landmark detection** — Howitt (ICSLP 2000) [原典・本文](https://www.isca-archive.org/icslp_2000/howitt00_icslp.pdf) / DOI: 10.21437/ICSLP.2000-890
- 何がわかった：TIMIT全630話者・80,856母音の分析では、母音内で第一共鳴のピークを約94%検出。周波数より振幅ピークが安定し、固定帯域でも共鳴推定と同等程度。鼻音化・声門化・息などではピークを失う。最終の検出誤り約12%（脱落約8%）はニューラル分類器を併用した結果、自由音素PERではない。
- ラボで何を一つ試す：MIMIの母音核検出で固定帯域の振幅ピークとF1推定を比較し、ピークが出ない母音を無理に分割しない。

**Mapping Voice to Affect: Japanese listeners** — Yanushevskaya, Gobl & Ní Chasaide (Speech Prosody 2006) [原典・本文](https://www.isca-archive.org/speechprosody_2006/yanushevskaya06_speechprosody.pdf) / DOI: 10.21437/SpeechProsody.2006-37
- 何がわかった：日本語話者21人が、スウェーデン語男声一発話のフォルマント合成15条件を聞き、感情・態度の印象を評価。声質を変える条件や併用条件の評価が概して高い。同じ張りのある声と高く動くF0は日本語群で親密さ、アイルランド英語群では憤りに結び付いた。探索研究、声質のみ条件にもF0差（−30〜+5Hz等）があり、可愛さの直接検証ではない。
- ラボで何を一つ試す：日英の同じ声を、息・張りとF0軌道の組み合わせで比較し、可愛さ・親しみ・緊張感の評価を分ける。特定言語の耳や高音を普遍的な好みと仮定しない。

**A Framework for Phoneme-Level Pronunciation Assessment Using CTC** — Cao et al. (Interspeech 2024) [原典・本文](https://www.isca-archive.org/interspeech_2024/cao24b_interspeech.pdf) / DOI: 10.21437/Interspeech.2024-459
- 何がわかった：ニューラルCTCで音素境界を先に固定せず、置換・挿入・脱落を含めた発音評価を行う。CMU-kidsとSpeechocean762の英語資料。後者で専門家の音素点との相関は従来のTDNN特徴＋SVRの0.441から0.568へ（相対約29%向上）、GOPT併用0.618。PER改善29%という意味ではなく、台本の標準音素列を与える発音評価である。
- ラボで何を一つ試す：MIMIの自由音素出力と別に、同じ教師音声の既知の読みで置換・脱落・挿入の候補を比較する。固定境界を強制した場合と違い、実音の崩れを説明できるか検証する。

**Phonological-Level Mispronunciation Detection and Diagnosis** — Shahin & Ahmed (Interspeech 2024) [原典・本文](https://www.isca-archive.org/interspeech_2024/shahin24_interspeech.pdf) / DOI: 10.21437/Interspeech.2024-2217
- 何がわかった：wav2vec2から唇・舌の調音位置、鼻音性、有声性など35属性を各々推定し、音素名だけを当てる方式と比較。L2-ARCTIC英語24人、母語6言語。TIMITのみで学習したとき34の混同音素対のうち30対で少なくとも一属性の誤受理率が音素方式より低かった。属性別の差であり、全発話のPERや実際の舌運動の測定ではない。
- ラボで何を一つ試す：MIMIで音素候補が混同したときに、声帯振動・閉鎖・鼻音など個別の可読スコアを残し、Genesisの合成変更をどの音の性質が改善したか別に測る。

**Automating Speech Audiometry in Quiet and in Noise Using a Deep Neural Network** — Jean et al. (Biology 2025) [原典・本文](https://www.mdpi.com/2079-7737/14/2/191) / DOI: 10.3390/biology14020191
- 何がわかった：フランス語の単語・無意味語の聞き返しをニューラル音素認識で採点する用途。静音109人、雑音185人（一部重複、母語仏語・明瞭な発声）。専門家の手採点と平均点で有意差なし、雑音時の50%明瞭になるSNRの絶対差平均0.81dB、音素誤り率は健聴群7.26%、難聴群6.20%。個人の医療判断への一般化やMIMIの臨床適格性を示すものではない。
- ラボで何を一つ試す：語彙や文章から推測できない架空の音列と通常の文を同じ声で比較し、音素そのものをどこまで保てるか、文脈補完による見かけの改善を別集計する。

**Using formant frequencies in speech recognition** — J. N. Holmes, W. J. Holmes & Garner (Eurospeech 1997) [原典・本文](https://www.isca-archive.org/eurospeech_1997/holmes97_eurospeech.pdf) / DOI: 10.21437/Eurospeech.1997-551
- 何がわかった：男性225人の数字列で学習、別の男性10人×200列で評価。単一ガウスの3状態モノフォンHMMで、8ケプストラム＋エネルギーの数字誤り率4.3%に対し、上位3係数をF1〜F3に置き換えただけでは17.6%（挿入11.6%）まで悪化。共鳴推定の確からしさで平均と分散を調整すると3.4%、第二候補も許すと3.2%。限定数字列であり自由音素認識や女声への一般化は未証明。
- ラボで何を一つ試す：MIMIでF1〜F3の識別根拠を可読な確信度付きで残し、無声区間や融合したピークで無理な測定値を使わず、同じ未知音声のPERと非音声での誤発火を別々に比較する。

**Spectral peak tracking and its use in speech recognition** — Padmanabhan (ICSLP 2000) [原典・本文](https://www.isca-archive.org/icslp_2000/padmanabhan00_icslp.pdf) / DOI: 10.21437/ICSLP.2000-884
- 何がわかった：帯域フィルタと適応IIRで共鳴に近いピークの周波数・エネルギーを追跡し、ケプストラムに追加。電話留守電の学習約70時間、語彙15,000、HMM＋3-gramで評価43件と86件。ピークの周波数よりエネルギーの情報が強く、著者報告のWER改善は開発5.7%、評価5.2%（相対的改善、自由PERではない）。主に比較的清浄な音声で、雑音や極小モデルの性能は未確立。
- ラボで何を一つ試す：MIMIの帯域の形にピーク追跡エネルギーを少数追加し、周波数だけ・エネルギーだけ・両方を同じサイズ制約で比較。無声区間で前後母音に引きずられたピークを調音の証拠と誤認しない。

**Copy synthesis of female speech using the JSRU parallel formant synthesiser** — W. J. Holmes (Eurospeech 1989) [原典・本文](https://www.isca-archive.org/eurospeech_1989/holmes89_eurospeech.pdf) / DOI: 10.21437/Eurospeech.1989-296
- 何がわかった：12制御信号・10msごとの並列フォルマント合成。高F0（200Hz以上）で励振パルスの残響が過剰に重なるため、声門開放時のF1〜F3減衰を強め、女声のF4設定も3500→4000Hzへ。合成器自身の試験信号でFFT振幅と制御値の差を補正表にしたため、補正表作成に原音は不要。男女各2人・5文の原音に基づく再合成、著者の聴感とスペクトログラム比較であり、自由テキストやkawaiiの検証ではない。
- ラボで何を一つ試す：Genesis高音女声で合成器のF0・共鳴間隔別に振幅補正表を作り、声門開放時の減衰だけを変えた試聴と区別する。高音声の連続励振の濁りを声質の個性と誤認しない。

**A real-time filled pause detection system for spontaneous speech recognition** — Goto, Itou & Hayamizu (Eurospeech 1999) [原典・本文](https://www.isca-archive.org/eurospeech_1999/goto99_eurospeech.pdf) / DOI: 10.21437/Eurospeech.1999-60
- 何がわかった：F0とスペクトル包絡の動きが少ない有声区間を、言語モデルなしのルールで検出。日本語男女各5人、各10発話（すべて少なくとも1回の言いよどみ）、再現率107/126、適合率107/117。かすれた低い声の一名では再現率53.8%、平坦な連続母音も誤検出。既知の音素列への整列の事例はあるが、自由音素PER改善の実測ではない。
- ラボで何を一つ試す：MIMIで「えー」「あのー」や長い母音を無音・脱落と扱わず、一定の共鳴とF0の継続を別のイベントとして保存できるか確認する。Genesisの自然なターン保持にも応用し、平坦な母音や声のかすれを誤検出しないか測る。

**Recognition of digit strings in noisy speech with limited resources** — O'Shaughnessy & Gabrea (ICSLP 2000) [原典・本文](https://www.isca-archive.org/icslp_2000/oshaughnessy00_icslp.pdf) / DOI: 10.21437/ICSLP.2000-595
- 何がわかった：ラベル付きF1〜F3を無理に追わず、平滑化したFFTのピーク位置・帯域幅を数個保存、音素に近い区間へまとめる。数字10語の仮定でFFT後の平滑化・比較約600演算対MFCC＋ガウス評価約6800演算/フレームと概算（追加ロジック・探索・F0は別、実測速度でない）。騒音下の電話数字列の数値精度・資料数は本文に記載なし。
- ラボで何を一つ試す：MIMIのピーク列について、ラベル固定対複数候補・局所信頼度で比較し、数字認識から始めて自由音素認識でも計算量・誤り率を同時計測する。

**Speaker independent phoneme recognition using a heuristic search** — Moyal & Cohen (Eurospeech 1993) [原典・要旨](https://www.isca-archive.org/eurospeech_1993/moyal93_eurospeech.html) / DOI: 10.21437/Eurospeech.1993-141
- 何がわかった：ヘブライ語の連続音素認識で長さと隣接確率を使い複数の候補列を保持。提案法は置換30.00%、脱落2.86%、挿入33.25%、Viterbi比較は34.94%、11.43%、22.21%。要旨の加重編集距離による集計であり、通常のPER・データ量・計算量・辞書有無は本文未確認。正解・脱落の改善だけでは挿入増を見逃す。
- ラボで何を一つ試す：MIMIの一列選択とN-bestの読みを同じ音源・同じ規則表で評価し、挿入と脱落を別集計、確信度の校正も記録する。

**Voice source dynamics for female speakers** — Karlsson (ICSLP 1990) [原典・要旨](https://www.isca-archive.org/icslp_1990/karlsson90_icslp.html)
- 何がわかった：張りのある声から細い声までの女性3人の母音・文を逆フィルタ処理し、LF声門波モデルに適合。口をより開く母音で声門閉鎖時間が短くなる傾向が3人に共通し、個人差もある。対象少数、要旨のみ、好みや可愛さの評価ではない。
- ラボで何を一つ試す：Genesisの単一話者内で母音開きと声門閉鎖時間の関係を可読ルールで変化させる条件と固定条件を比べ、抑揚・声質・聞き取りを分けて確認する。

### ペルシャ語の読みと音素の耳（2027-01-02）

- **[Fast, Not Fancy: Rethinking G2P with Rich Data and Statistical Models](https://aclanthology.org/2025.findings-emnlp.1218/)** — Fetrat, Dehghanian, Rabiee (EMNLP 2025), DOI [10.18653/v1/2025.findings-emnlp.1218](https://doi.org/10.18653/v1/2025.findings-emnlp.1218)。
  - 何がわかった：文脈で発音が変わる同綴語を独立 SentenceBench で測定。eSpeak の統計的拡張は同綴語正答43.87→74.53%、音素誤り率6.92→6.33%。ニューラルの Homo-GE2PE は76.89%・3.98%。Colab CPU の著者測定で平均0.0084秒対0.4473秒。これは文字から読みへの評価で、合成や音響認識ではない。Ezafe はなお弱点。
  - ラボで何を一つ試す：fa-IR の短母音・同綴語・Ezafe を別集計し、[外部400文](https://huggingface.co/datasets/MahtaFetrat/SentenceBench) は学習から除外。eSpeak と候補の読みを比較し、誤読をレンダラの失敗と混同しない。

- **[ManaTTS Persian: a recipe for creating TTS datasets for lower resource languages](https://aclanthology.org/2025.naacl-long.464/)** — Qharabagh et al. (NAACL 2025), DOI [10.18653/v1/2025.naacl-long.464](https://doi.org/10.18653/v1/2025.naacl-long.464)。
  - 何がわかった：単一話者、44.1 kHz、論文時点約86時間、CC0 の録音と MIT の収集・整列パイプライン。Tacotron2 実験の MOS は3.76（自然スペクトログラム経由3.86、原音4.01）。これはニューラル合成の評価で、Genesis の音質実証ではない。
  - ラボで何を一つ試す：[公開音源](https://huggingface.co/datasets/MahtaFetrat/Mana-TTS) の一部を発音・時間・共鳴の検証に限定して利用し、学習と評価の文を重複させない。話者・データ秒数を明記し、全量の取得や音色平均を前提にしない。

- **[The use of wavelet transforms in phoneme recognition](https://www.isca-archive.org/icslp_1996/tan96_icslp.html)** — Tan et al. (ICSLP 1996), DOI [10.21437/ICSLP.1996-610](https://doi.org/10.21437/ICSLP.1996-610)。
  - 何がわかった：TIMIT の学習840文（105人）、試験400文（50人）、同一59音モデルのHMMで特徴量比較。未学習音素の一致率は図の概数でメルFFT43.5%、Morlet連続ウェーブレット43.9%、粗い離散ウェーブレット34.0%。母音・二重母音改善と流音悪化が相殺され、連続変換は処理時間も増えた。異音の統合・無音除外があり現在の自由音素列PERとは別条件。
  - ラボで何を一つ試す：MIMI の特徴表に全面導入せず、母音・二重母音だけ既存帯域特徴との対照を行い、流音、計算時間、RAMを別集計する。

## 耳から口へ：調音逆算と再合成による検証 / Acoustic-to-articulatory inversion and resynthesis

- **[One-Model Speech Recognition and Synthesis Based on Articulatory Movement HMMs](https://www.isca-archive.org/interspeech_2010/nitta10_interspeech.pdf)**（Nitta・Onoda・Kimura・Iribe・Katsurada、豊橋技科大、2010、DOI: 10.21437/Interspeech.2010-31、本文 §2–5）
  - **聞き取りと発声に共通の調音モデルを使った先例。** 日本語38モノフォンHMMを言語モデルなしで比較し、男性17人2,719文の試験で調音特徴がMFCCより話者数・混合数の削減に頑健。ただし特徴抽出は男性30人4,503文で訓練した多層ニューラル、合成側にも45→450→39のMLNと原音残差を使用。MIMI-Jidouの学習重みゼロとは異なる。
  - **ラボで試す:** 認識用と再合成用の調音中間表現を同一に固定し、音素入れ替えのABXと残差の変化を独立比較する。

- **[Acoustic-to-articulatory inversion using speech recognition and trajectory formation based on phoneme hidden Markov models](https://www.isca-archive.org/interspeech_2009/youssef09_interspeech.pdf)**（Ben Youssef・Badin・Bailly・Heracleous、2009、DOI: 10.21437/Interspeech.2009-640、本文 §3–6、表1–2）
  - **音素認識が完全でも口の運動逆算は完全にはならない。** 仏語男性1人のEMA・音響同時収録を740発話訓練/369発話試験に分割。HMMで音素と長さを推定して調音軌道を生成し、未学習発話の最良RMS誤差は1.96 mm、正解の音素境界を与えた場合は最良1.74 mm（訓練と同じデータでの1.05 mmは別条件）。コーパス全体から学習した音素bigramも使用、話者独立・辞書/LMゼロの実験ではない。
  - **ラボで試す:** 同じ声を、正解境界ありと推定境界のみで逆算し、デコーダの誤りと運動譜そのものの誤りを切り分ける。

- **[Speech inversion and re-synthesis](https://www.isca-archive.org/interspeech_2005/sorokin05_interspeech.pdf)**（Sorokin・Leonov・Makarov・Tsyplikhin、2005、DOI: 10.21437/Interspeech.2005-847、本文 §2–5）
  - **音からの声道推定に、声の種類ごとに異なる物理情報が効く。** 声道18パラメータ、損失を含む波動方程式・鼻腔分岐・狭窄の乱流と正則化を使い、男性1人のX線マイクロビーム資料から校正。音響入力のみの逆算ではF1/F2/F3の平均近似誤差1.8/1.6/1.1%、調音参照点6%（物理形状が一意に復元できる意味でも自由音素認識の精度でもない）。
  - **ラボで試す:** 同じフォルマントを保った別の狭窄・鼻腔形状を作り、摩擦帯・反共鳴・再合成残差が異なるか検証する。

- **[On the Evaluation of Inversion Mapping Performance in the Acoustic Domain](https://www.isca-archive.org/interspeech_2013/richmond13_interspeech.pdf)**（Richmond・Ling・Yamagishi・Uría、2013、本文 §4.2–4.4、図3–5）
  - **口の動きの数値が似ていても、再合成した音の評価は違う。** mngu0の未学習63文を同じHMM合成器で生成、英国英語母語話者30人による聴取評価。MLPとTMDNは調音RMS・相関では近いが合成音は異なり、10 Hz低域通過を施したMLPと実測EMAは聴取選好で有意差なし。合成器自体の限界があるため最適な逆算や原音一致の証明ではない。
  - **ラボで試す:** 運動譜の一致、再合成の音響残差、独立認識器の音素一致、聴取を別指標にし、自己認識2周一致だけでは見逃す反例を収集する。

## 音素境界の向こう側：調音と拍の時間 / Coarticulation and mora timing

- **[Investigation of coarticulation based on electromagnetic articulographic data](https://doi.org/10.21437/ICSLP.2002-457)**（Dang・Honda・Honda、2002、[本文 §2–5・表2](https://www.isca-archive.org/icslp_2002/dang02_icslp.pdf)）
  - **前後の音の影響を同じ調音座標の上で共有できる例。** 日本語成人男性3人、340文のEMA（250 Hz）からCVC/VCVの目標を計測。隣接目標を補正して重回帰すると多くの条件で相関0.9超、ただし一条件0.643；舌先子音動作は母音遷移への重ね合わせと整合。実測調音座標の回帰であり、未知音声からの自由音素認識や汎用の線形則の証明ではない。
  - **ラボで試す:** Atomの舌先・舌背の遷移を共通線形則と個別辞書で表し、未知の隣接音組み合わせを固定して比較する。

- **[Perception of the moraic obstruent /Q/: a cross-linguistic study](https://doi.org/10.21437/Interspeech.2012-269)**（Sadakata・Shingai・Brandmeyer・Sekiyama、2012、[本文 §2–4](https://www.isca-archive.org/interspeech_2012/sadakata12_interspeech.pdf)）
  - **「ッ」の長い摩擦と無音＋短い摩擦は、音として聞き分けられても日本語の耳では同じ種類に感じられることがある。** 実験2は日蘭各16人、18無意味語・女性6声と男性1声。/ss/ と /_s/ の識別誤りは日本9.3%、オランダ9.6%なのに、日本語話者のカテゴリー判定の誤りは有意に多い。言語依存の二つの聴取課題で、すべての促音が無音でよいという結論ではない。
  - **ラボで試す:** Atomの促音時間を、摩擦の延長と等時間の無音挿入で交換し、音の異同判断と「っ」判定を別々に測る。

- **[Durational Structure of Japanese Single/Geminate Stops in Three- and Four-Mora Words Spoken at Varied Rates](https://doi.org/10.21437/Interspeech.2010-449)**（Hirata・Amano、2010、[本文 §2–4・表2](https://www.isca-archive.org/interspeech_2010/hirata10_interspeech.pdf)）
  - **促音と非促音を分けるのは絶対時間より周囲との比率。** 日本語男女各2人、3速度の3・4拍無意味語432発話で閉鎖時間だけ89.1%、前母音との比93.5%、単語全体との比97.5%。末尾1拍を除いた局所範囲との比は288発話で97.2%。同一データに最適化した境界分類で、独立話者試験やPERではない。
  - **ラボで試す:** MIMIの促音判定で単語辞書を使わず、閉鎖時間を直前・直後の拍の合計で正規化し、話速と話者を別々に留保して試す。

- **[Statistical analysis for segmental duration rules in Japanese speech synthesis](https://doi.org/10.21437/ICSLP.1990-5)**（Kaiki・Takeda・Sagisaka、1990、[原典要旨](https://www.isca-archive.org/icslp_1990/kaiki90_icslp.html)、PDF本文取得不可）
  - **促音が周囲の母音時間を変えることを、日本語TTSの尺規則に組み入れた古典。** 日本語4話者の発話から前後音・句内位置・拍数・品詞などを統計モデル化し、母音尺RMSEは訓練15.30 ms、試験15.84 ms。要旨だけでは分割・各要因単独の寄与・聴取品質は確認できない。
  - **ラボで試す:** Atomの時間移植において、促音と同時に前母音の時間を補償する項だけを切り替え、拍の総尺と外部認識を測る。

## 調音状態を共有する認識器と情報圧縮 / State sharing and recognition-specific coding

- **[Hierarchical Partition of the Articulatory State Space for Overlapping-Feature Based Speech Recognition](https://doi.org/10.21437/ICSLP.1996-295)**（Deng・Wu、1996、[本文 §2–5・表1–2](https://www.isca-archive.org/icslp_1996/deng96b_icslp.pdf)）
  - **調音を細かく分けて未知状態を共有しても、大きく認識精度が上がるとは限らない。** 唇・舌先・舌背・軟口蓋・喉頭を非同期のMarkov状態として表し、似た音を生む状態を決定木で束ねた。TIMIT 48話者48文の試験で、462話者訓練では音素Accuracy 53.90→55.33%、60話者訓練では46.47→49.81%（挿入を含むAccuracy、Correctは後者59.95→59.91%）。著者も期待より小さな改善と認めている。学習が必要な統計モデルで、物理逆算や学習重みゼロの証明でない。
  - **ラボで試す:** MIMI/Jidouの調音軌道から音響的に区別不能な状態を束ね、記憶量と挿入・脱落・置換を個別に比較する。

- **[Product-Code Vector Quantization of Cepstral Parameters for Speech Recognition over the WWW](https://doi.org/10.21437/ICSLP.1998-644)**（Digalakis・Neumeyer・Perakakis、1998、[本文 §3–4・表1–3](https://www.isca-archive.org/icslp_1998/digalakis98_icslp.pdf)）
  - **読み取りに必要な情報と、声らしい再生に必要な情報は別。** 13次元MFCCを100 Hzで送る認識向け圧縮、知識ベースの部分ベクトル量子化2 kbpsでWER 6.63%、非量子化6.55%。24 dB加雑音では12.19%対8.51%に低下、2.7 kbpsで非量子化に近づいた。HMMの入力特徴伝送量であり、モデルの容量でも音声復元の品質でもない。
  - **ラボで試す:** Jidouの運動譜の各ビット範囲を一つずつ粗くし、読み・再合成残差・雑音耐性を独立に計測する。

- **[On incorporating phonemic constraints in hidden Markov models for speech recognition](https://doi.org/10.21437/Eurospeech.1995-177)**（Sitaram・Sreenivas、1995、[原典要旨](https://www.isca-archive.org/eurospeech_1995/sitaram95_eurospeech.html)、本文取得不可）
  - **音素を残したまま、音素固有の時間構造や文脈依存をモデルに入れる古典。** HMM状態へ自由度を追加しTIMITの認識改善を報告。要旨のみのため、数値・モデルサイズ・学習条件は未確認。
  - **ラボで試す:** Atomの物理軌道を使う方式だけでなく、通常の音素モデルに同程度の時間構造を加えた対照群を同じ予算で評価する。

## 摩擦音の逆算・状態別の音響表 / Fricative inversion and compact acoustic tables

- **[Synthesis of fricative consonants by audiovisual-to-articulatory inversion](https://doi.org/10.21437/Eurospeech.1997-386)**（Mawass・Badin・Bailly、1997、[本文 §2–6](https://www.isca-archive.org/eurospeech_1997/mawass97_eurospeech.pdf)）
  - **狭窄と声門の動きを一緒に推定して摩擦音を再合成する実験。** フランス語の有声摩擦音3種×前後母音各3種の27 VCVを基準話者1人で録音・唇動画と既存のX線由来声道モデルを用いて制約付き最適化。仏語母語話者10人の6択反復聴取で、自然27刺激98.8%、有声・無声化を合わせた合成54刺激98.6%と著者報告。ただし狭窄位置や声門協調の誤りによる個別混同があり、自由発話・音声だけの逆算・同一話者性・かわいさの検証ではない。
  - **ラボで試す:** Jidou/Genesisの狭窄と声門のタイミングを個別に入れ替え、同じVCVで有声・無声の誤判定と再合成残差を分けて測る。

- **[Sub-vector clustering to improve memory and speed performance of acoustic likelihood computation](https://doi.org/10.21437/Eurospeech.1997-65)**（Ravishankar・Bisiani・Thayer、1997、[本文 §3・表1–3](https://www.isca-archive.org/eurospeech_1997/ravishankar97_eurospeech.pdf)）
  - **音響表の一部分ずつを共有すると、表を大きく削れる。** Sphinx-3の39次元ガウス分布を部分に分けクラスタ化。WSJ 20K語彙・LM付き認識で基準WER 12.7%、7分割4Kクラスタ12.9%（音響表メモリ10.9倍削減、キャッシュ最適化済み基準比の尤度算出4.4倍速、Pentium Pro）。音響表のみの圧縮であり、辞書なし自由音素認識や総実行サイズの結果ではない。
  - **ラボで試す:** MIMIの表を共鳴・時間変化などの部分ごとに束ね、固定バイト数で独立話者PERと実測処理時間を比較する。

- **[Phoneme recognition system based on HMM with distributed VQ codebook](https://doi.org/10.21437/Eurospeech.1999-336x)**（Debyeche・Afify・Haton、1999、[本文 §3–5・表1–2](https://www.isca-archive.org/eurospeech_1999/debyeche99x_eurospeech.pdf)）
  - **全状態で同じ音響代表値を共有するより、状態別の表が有利な場合がある。** アラビア語の強勢子音4種、5状態HMM、MFCC12＋差分を用いた限定識別。話者独立条件の表2では4種それぞれ65→78%、60→66%、70→78%、58→62%。音素切り出し・教師ラベルを使う予備実験で、全音素自由認識のPERや表の容量・同一容量比較は未確認。
  - **ラボで試す:** MIMIの音素開始・核・終端の代表値を同一総バイト予算で分け、未知話者での識別改善が自由音素列にも残るか調べる。

## 言語モデルなしの運動・時間・無意味音節 / Articulation, duration and logatomes

- **[Continuous episodic memory based speech recognition using articulatory dynamics](https://doi.org/10.21437/Interspeech.2011-612)**（Demange・Ouni、2011、[本文 §2–5・表1–2](https://www.isca-archive.org/interspeech_2011/demange11_interspeech.pdf)）
  - **口の運動の自然な連続性を利用し、辞書なしで音素列を認識する先行例。** EMA実測軌道と音響特徴の観測をグラフ化し、似た運動だけ接続。フランス語男性1人・英国英語女性/男性各1人の話者別訓練（8分24秒、16分35秒、13分59秒）、未使用文40/46/46。調音部位別認識の平均PER 27.7/44.2/46.9%→多数決21.8/36.3/39.7%、HMM対照22.8/36.0/38.0%（対照は音素bigram・他音声で訓練あり）。観測時の調音センサー不要だが訓練には実測軌道を使う。同一話者内、固定30ms最小音素長、グラフ容量不明。
  - **ラボで試す:** Jidouで舌先・舌背・唇の軌跡ごとの認識誤差を分け、音ごとに有効な部位を切り替えた場合と一律多数決を比較する。

- **[Effects of phonetic contexts on the duration of phonetic segments in fluent read speech](https://doi.org/10.21437/Interspeech.2004-66)**（Dusan、2004、[本文 §2–3・表1](https://www.isca-archive.org/interspeech_2004/dusan04_interspeech.pdf)）
  - **前後の音によって現在の音の長さも変わる。** 米国英語TIMITの隣接音素組172,460組、61×61の左右別持続時間行列を比較。右文脈別の平均が長さの変動の11.5%、左文脈が8.5%を説明（独立の一元配置分散分析、加算不可）。境界調整前後の平均絶対差8.6ms。音素ラベル付き録音の統計であり、音素を消すと認識できるという実験ではない。
  - **ラボで試す:** Atomで長さを左右別に移す検証に同じ文脈出現数の対照を入れ、固定境界と調整境界で結果を比較する。

- **[Oldenburg logatome speech corpus (OLLO) for speech recognition experiments with humans and machines](https://doi.org/10.21437/Interspeech.2005-485)**（Weskerほか、2005、[本文 §2–7](https://www.isca-archive.org/interspeech_2005/wesker05_interspeech.pdf)）
  - **文脈のカンニングを減らした人間・機械の公平な耳比べ用コーパス。** ドイツ語4地域40話者、意味のないVCV/CVC 150種×速さ・強さ・疑問調等の6条件×3反復。本文は104,628ファイル43.3時間と報告。予備MLP/HMMの認識精度46.59%、標準語51.3%対方言44.5–45.7%、長短母音や/o/・/u/に混同。自由文WERでも学習重みゼロの証明でもない。論文当時は無償公開、現在の配布・使用許諾は未確認。
  - **ラボで試す:** MIMIと他ASR、人の耳に同一候補の無意味音節を与え、語彙補完なしで長短・母音・話速別の混同行列を測る。

- **[Phonetic study and recognition of standard Arabic emphatic consonants](https://doi.org/10.21437/ICSLP.1990-252)**（Djoudi・Aouizerat・Haton、1990、[原典要旨](https://www.isca-archive.org/icslp_1990/djoudi90b_icslp.html)、本文文字抽出不能）
  - **アラビア語の強勢子音をスペクトログラムから調べ、規則型エキスパートシステムで連続音声を識別した先行例。** 大きな音声クラスへの区分、識別特徴抽出、生成規則の三段階、男性3話者を評価したと要旨に記載。精度・容量は未確認。
  - **ラボで試す:** 強勢子音の隣接母音への共鳴の影響を可読な変換規則で表し、子音だけを使う対照との識別差を測る。

### 無意味音節で人とASRの耳を直接比較 / Human–machine phoneme confusions

- **Phoneme Confusions in Human and Automatic Speech Recognition** — Meyer, Wächter, Brand & Kollmeier (Interspeech 2007), [原典](https://www.isca-archive.org/interspeech_2007/meyer07b_interspeech.html), DOI: 10.21437/Interspeech.2007-430。
  - 何がわかった：OLLOの同じ外側音素を固定した無意味音節（10話者・1,500発話、聴者5人）で、中音素の識別を比較。原音−10 dBで人74.0%・HMM-ASR34.0%、MFCCから固定130 Hzの人工励振で再合成した0 dB音声では人73.8%・対応ASR68.5%。母音・子音の誤り方は異なる。線形ニューラル網による包絡復元を用い、自由音素列・自然な声質を評価した研究ではない。SNR差はこの実験条件だけの結果。
  - ラボで何を一つ試す：MIMIの中間表現から再合成した音と同じ原音を、前後音固定の最小対で人と認識器に提示し、声らしさと音素識別を別々に測る。録音・話者・ノイズ条件は固定。

### ペルシャ語の非ニューラル韻律と母音関係の評価 / Persian prosody and structural pronunciation

- **Farsi Language Prosodic Structure, Research and Implementation Using a Speech Synthesizer** — Sheikhzadeh et al. (Eurospeech 1999), [原典](https://www.isca-archive.org/eurospeech_1999/sheikhzadeh99_eurospeech.html), DOI: 10.21437/Eurospeech.1999-432。
  - 何がわかった：ペルシャ語用に Klatt の音素係数を再設計し、CVの子音部に必要に応じ1–6種類の異音、計207種の合成ダイフォンを用いた。CV/CVC/CVCCの母音長、品詞・動詞活用別の強勢と文型別のF0曲線を分離。Pentiumで実時間合成、母語話者による改善の記述あり（人数・評価点・現行コードは未確認）。
  - ラボで何を一つ試す：Genesis fa-IRの実録音から、同一子音でも後続母音別に変わる音響係数を比較し、規則の有無だけの未見文A/Bで判定する。論文の旧規則をそのまま移植して自然さの保証にはしない。

- **Structural Representation of the Non-native Pronunciations** — Asakawa et al. (Interspeech 2005), [原典](https://www.isca-archive.org/interspeech_2005/asakawa05_interspeech.html), DOI: 10.21437/Interspeech.2005-94。
  - 何がわかった：音素ごとの分布間距離（Bhattacharyya距離など）は共通の可逆アフィン変換に不変。単一の話者が模擬した日英母音11種の段階変化を距離行列で追跡、米国女声709文では強勢母音の構造サイズが非強勢の1.4倍。19人の英語学習者の人手評価との比較も実施。雑音はモデル外、話者個性と発音の完全分離や自由ASRを証明する研究ではない。
  - ラボで何を一つ試す：Genesisの声道スケール変更前後で母音群の分布間距離を比べ、MIMIの発音評価が話者係数や雑音に引きずられない範囲を原音で確認する。

### ペルシャ語の韻律：強調と文末を分ける / Persian intonation and focus

- **The Structure of Persian Intonation** (Sadat-Tehrani, Speech Prosody 2008) — [原典](https://www.isca-archive.org/speechprosody_2008/sadattehrani08_speechprosody.html), DOI: 10.21437/SpeechProsody.2008-54
  - 何がわかった：母語話者8人・2,112発話。アクセント句の上昇は強勢母音の前の子音付近から始まり、ピーク位置は文の核アクセントか否かで異なる。平叙文と疑問詞疑問文は低い文末、諾否疑問は高い文末になりやすい。品詞・接頭辞や焦点で強勢と句のまとまりが変わる。
  - ラボで一つ試す：同じGenesis fa-IRの文・声道・子音長を固定し、文末F0と強勢母音周辺だけを変え、平叙／諾否疑問の聴き分けを母語話者に依頼。合成音評価論文ではないので自然さ向上は未証明。

- **Phonetic Realization of Prosodic Focus in Persian** (Taheri Ardali & Xu, Speech Prosody 2012) — [原典](https://www.isca-archive.org/speechprosody_2012/ardali12_speechprosody.html), DOI: 10.21437/SpeechProsody.2012-83
  - 何がわかった：テヘラン口語・男性母語話者5人の150発話。同一文の焦点語を変更すると、焦点語はF0と持続時間が増加する一方、平均音量は有意に変わらない。焦点以降のF0と強度は低下し、持続時間差は有意でなかった。
  - ラボで一つ試す：同じ文で焦点以降のF0変動幅のみを圧縮し、対照音声と聴き比べる（音量・長さ・声色は固定）。男性1文の結果をすべての女性声・会話へ一般化しない。

### 調音と音響の接続を検証する / Articulation–acoustics links

- **PROCSY: A hybrid approach to high-quality formant synthesis using HLSyn** (Heid & Hawkins, SSW 1998) — [原典](https://www.isca-archive.org/ssw_1998/heid98_ssw.html)
  - 何がわかった：ラベル付き録音から母音・接近音の音響軌道を取り、阻害音・鼻音は調音上の狭窄面積などの規則から作る。声門・唇・舌・鼻の開口、声門下圧、F0・F1〜F4をHLsynへ入力し、ASCIIの編集可能な中間表現からKlatt型合成。録音ごとのラベルと軌道に依存し、手直しも必要で、未知テキストの完全自動TTSではない。人によるHLsyn操作比6倍高速は著者推定。
  - ラボで一つ試す：Atom/Genesisで破裂音直後の声門・口腔狭窄に連動する息の遷移だけを差し替え、同じ母音軌道で聴き比べる。論文のF1異常除外はHLsyn固有の制約も含み、万能物理ゲートとして移植しない。

- **Speech Recognition with Phonological Features: Some issues to attend** (Stouten & Martens, Interspeech 2006) — [原典](https://www.isca-archive.org/interspeech_2006/stouten06_interspeech.html), DOI: 10.21437/Interspeech.2006-121
  - 何がわかった：TIMIT core 24人×8文。発声・調音様式・調音位置・母音特徴の25値＋差分を4つのMLPで推定し、HMM/GMMで認識。音素別相関補正で最良WER 8.34→6.11%、関連性モデル追加は6.37%と悪化。MFCC系の最良3.69%には届かず、ただしMFCC誤り・音韻特徴正解18/1570語。bigramは訓練・試験発話から作成され、非ニューラル自由音素列ではない。
  - ラボで一つ試す：MIMIと耳道の独立した誤りの交差表を同じ未学習音声で作る。声門・調音位置などの観測量の独立性を仮定せず、音素ごとの関連性と誤差を学習・評価で分離する。

### 破裂音と声道逆推定の非一意性 / Ambiguity in stop-consonant and vocal-tract inversion

- **Teaching a vocal tract simulation to imitate stop consonants** (Huckvale & Howard, Interspeech 2005) — [原典](https://www.isca-archive.org/interspeech_2005/huckvale05_interspeech.html)
  - 何がわかった：/b d g/ の閉鎖区間は音だけでは場所が分からず、100秒の合成喃語から学んだ50隠れユニットの逆推定器ではスペクトログラムが近くても唇・舌の閉鎖が不完全だった。調音位置を150ms窓で認識し、50ms窓から30msずつ調音を逆推定する二段階で改善。正解ラベルを与えた合成音で最良、自然音の模倣は劣る。ニューラル学習あり、自由文の認識率や独立聴取成績なし。
  - ラボで一つ試す：Atom/耳道で同じ閉鎖区間の左右150msの特徴を切り替え、/b d g/ の調音位置の復元を短窓単独と比較する。ラベルを与える条件は上限として分け、スペクトル一致のみを閉鎖の正しさとみなさない。

- **Vocal tract inversion by cepstral analysis-by-synthesis using chain matrices** (Panchapagesan & Alwan, Interspeech 2008) — [原典](https://www.isca-archive.org/interspeech_2008/panchapagesan08_interspeech.html), DOI: 10.21437/Interspeech.2008-697
  - 何がわかった：Maedaの7調音変数から音響管連鎖行列を使い、対数スペクトル包絡を反復最適化。男女2名の二重母音3種でF1〜F3平均相対誤差は約2〜3%。軌道の滑らかさだけでは丸唇等を一意に復元できず、形状の制約・話者適応を要した。男性では良好な音響一致でも舌位置がずれた。ニューラル推論でなくコードブックと数値最適化、子音・自由文認識・聴取評価は未検証。
  - ラボで一つ試す：耳道で同じ母音包絡を再現できる複数の口腔形状候補を比較し、形状制約の有無で再合成音と推定軌道をそれぞれ測る。音の一致だけから実際の舌の動きを確定しない。

## 比較を始める前に / Before listening

1. **何を聴いたら仮説が外れるか**を一行で書く。波形の近さ、聞き取れた言葉、声らしさ、好みを別にする。
2. まず設定や信号を照合し、何が変わり何が固定かを確認する。試聴では音量を揃え、条件名を隠し、順番を入れ替える。「違いが分からない」も結果に残す。
3. コードが変えたことと、人が聞いたことは別欄に。ある素材で差がなかっただけでは、他の素材でもその情報が不要とは判断しない。
4. 文献を足すときは **原典・対象と操作・測った結果・言えないこと・次に試す一手**。試聴は著者公開ページへリンクし、許諾を確認していない資料や私的な実験素材はコミットしない。
