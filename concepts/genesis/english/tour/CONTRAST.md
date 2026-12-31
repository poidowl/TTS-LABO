# 米語の話者をまたいで、音と音の違いを移す

英語の音素ごとに、同じ人の母音の平均からどの帯域がどれだけ離れるかを測る。
Genesis がもともと作っている差を引き、差の不足分にだけ係数を掛ける。
原音も話者別の規則表も再生時には読まない。

```sh
en=concepts/genesis/english
node "$en/tour/learn-contrast.mjs" "$d/contrast.json" "$d/a.laws.json" "$d/b.laws.json"
node "$en/cli.mjs" 'A warm wind.' --contrast "$d/contrast.json" --trace "$d/trace.json" --wav "$d/run.wav"
```

入力は許可を得た録音から `fit.py` で作った en-1。1人から実行できる。
`renderDialogue` と `englishScore` にも同じ `contrast` オプションを渡せる。
`--movement` との併用は可能。絶対値の `--laws` と重ねると同じ差を二重に加えるため拒否する。
配布する場合は各提供元が定める利用条件に従うこと。

## 計算

- 7時点のうち中央3点の対数パワーを平均。基準は AA1 AE1 AH1 AO1 EH1 ER1 IH1 IY1 OW1 UW1 AH0 IH0 のうち6例以上ある母音とする。5種類に満たなければ保留。
- 各行から帯域平均を、次に各列から基準母音の平均を引く。録音全体に共通な周波数特性と、音素ごとに一定のレベル差はここで相殺される。雑音や圧縮歪みの相殺は保証しない。
- 各話者につき、281.25–3375 Hz の母音差と合成側の差とのコサイン類似度が最大になる周波数倍率を 0.875–1.125 の範囲で0.005刻みに探す。これは音響的な近似値。声道長の実測値や性別ではない。
- その倍率で再標本化し、6–7 kHz を余弦で減衰させる重みで再度中心化。話者の差から合成側の差を引いて n / (n + 12) を掛ける。音素ごとに記録のある話者を等しく平均。音素の推定に録音の文や ID を使わない。
- 既存の母音と M N NG L R W Y の対数スペクトルにだけ適用。イベントの進行率 t に対し 0.65 × (0.4 + 0.6 sin πt) 倍、各帯域 ±10 dB 以内。基準の帯域と実出力の帯域の狭い方で7 kHzまでにゼロにする。未収録音、摩擦、破裂、休止、音高、時刻、RMS 目標、非周期成分の設定は維持する。
- `events[].contrast` に実際に使った観測数・人数・最大変化量を記録。FS01 は変更していない。スペクトルの配分が変われば、位相や最終的な PCM の音圧も変わりうる。声の同一性やかわいさを保証するものではない。

## 固定した聞き取り試験

比較元は `043bf48e69a96cd94ad2c32951fdf97e29238ae8`。全条件で米語の同じ CMUdict、会話調、同じ2声を使う。
前処理だけを更新した front、さらに響きの差を移す contrast を分ける。主比較は original と contrast。
副比較は front と contrast。単語の機械書き起こしを評価する。人の自然さの評価は行わない。

| 分割 | CMU ARCTIC | 文数 | 参照テキストの SHA-256 |
|---|---|---:|---|
| 音響規則の学習 | a0001–0320 | 320 | 7ce066af82b85417175daeb6c28e91b5a71a5c718d869b88cedc48c503535e18 |
| 開発 | a0321–0360 | 40 | 0b2cd3b45e21d0d01f9b5158193795f70af2d2861737f2ac22a8eb1f1a87ece6 |
| 追加開発 | a0361–0400 | 40 | 8b2532b0963785668d80a359e8833db54b5b92aee971e98c852f656d2178f562 |
| 主試験 | b0041–0120 | 80 | 92a2931a518000e7732729b0a9800c20dc54512ed3c8c366414a9658e52e1b74 |
| 追試 | b0121–0180 | 60 | c1ae39f2e7247d34ef4a8780ba2086980fa6d5ee91be6ca91680bb146c78918b |

主試験で June から交互、追試で Max から交互に合成。条件別に1文を1ファイルに保存し、前後を切らずに聞かせる。
開発時の辞書は [CMUdict](https://github.com/cmusphinx/cmudict/tree/74790861f652b15e4ac49015a90074ad62a27690) の第一読みを優先。
front と contrast には全辞書で作った未知語用の表も指定する。
声の高さと共鳴は June が 202 Hz と 1.055、Max が 145 Hz と 0.95。鼻音に重ねる実験用の増幅や話者の速度は採用しない。
元音声の入力とルール生成には SLT と BDL の両方を使う。試験と追試では読み上げる英文だけを取得する。
[CMU ARCTIC](http://festvox.org/cmu_arctic/) の wav は packed の cmu_us_slt_arctic.tar.bz2 と cmu_us_bdl_arctic.tar.bz2、lab は 0.95-release の自動ラベル。
音素の境界や強勢は手で訂正しない。学習の320文で最終ラベルと録音の末尾との差は SLT が 6.75–11.82 ms、BDL が 15.00–15.07 ms。途中の境界精度は保証しない。

| 固定ファイル | SHA-256 |
|---|---|
| CMUdict | 81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22 |
| 学習後の綴り表 | 2bb234589fa660a951aa8a66c33982e9edbe576ccda0e9d96fdcb53282189c75 |
| SLT 320文 | 249f2f1dc54b82becb2d0878e43c9629cade4e70a73793d8f9eec1b50dd9cac8 |
| BDL 320文 | 9108f66e8464fee4251f6d476d77f09a14c7732638bf5cc9beddcbada52e7bb6 |
| 50音の補正表 | 1ca6bf3dd825c6112c5e91715899ec16393dcf95ce9f4dd8be7459bbf12af3b5 |
| Vosk small en-us 0.15 am/final.mdl | 75370a0137f9daf8f469dedd7daa4513ae7a621f03240c6e512e2b50b656a7b6 |
| 多言語 Whisper tiny model.bin | dcb76c6586fc06cbdac6dd21f14cfd129cc4cdd9dce19bf4ffa62e59cbe6e6d1 |

Vosk は語彙制限なし、Whisper は英語、CPU int8、beam 3、temperature 0、前文・プロンプト・VAD なし。
全部の書き起こしを固定してから、英字と数字列の単語編集率を計算する。アポストロフィは語内に残す。
数字と綴りが同義でも異なる表記は不一致。句読点や大文字小文字は無視する。暴走も全件含む。
文別の増減と、文単位で同じ行をペアのまま1万回復元抽出した誤り率差の95%区間を併記する。
1文の誤りを参照語数までとした補助値も計算し、認識器の暴走だけに左右されていないか確かめる。
2台の音声認識器に共通する偏りや、少数話者・文の依存は残る。両方の成績を別々に残す。

### 手順

リポジトリ外の D に CMUdict と上記の録音を置く。W と V はそれぞれ Whisper と Vosk のローカルモデルディレクトリ。
Node 24、Python 3.12、NumPy、SciPy、pyworld、faster-whisper、vosk を使用。認識モデルは合成には不要。

```sh
g=concepts/genesis/english
mkdir "$D/baseline"
git archive 043bf48 | tar -xf - -C "$D/baseline"
python3 -B "$g/tour/readback.py" split "$D"
python3 -B "$g/tour/readback.py" fit "$D"
node "$g/tour/fit-spelling.mjs" "$D/cmudict.dict" "$D/reader-all.json" all
for group in test replicate; do
  for mode in original front contrast; do
    python3 -B "$g/tour/readback.py" render "$D" "$group" "$mode"
    python3 -B "$g/tour/readback.py" listen "$D" "$group" "$mode" v "$V"
    python3 -B "$g/tour/readback.py" listen "$D" "$group" "$mode" w "$W"
  done
done
for group in test replicate; do
  python3 -B "$g/tour/paired.py" "$D" "$group" contrast
  python3 -B "$g/tour/paired.py" "$D" "$group" contrast --base front
done
```

### 結果

合成と採点の版は `1a07398b0504bab5736b80ff3d1c9e37a5da22b3`。再現時は上のスクリプトをこの版から実行する。全420ファイルの生成後に認識し、両認識器の書き起こしを固定して採点。front と contrast は140文すべてで音素列、個々の開始・終了位置と文の全長が一致した。表は単語の置換・削除・挿入の合計と単語誤り率を示す。

| 文 | 認識器 | 旧版 original | 読みと遷移の変更 front | 響きも変更 contrast |
|---|---|---:|---:|---:|
| 主試験80文 741語 | Vosk | 236 / 31.85% | 238 / 32.12% | 193 / 26.05% |
| 同 | Whisper | 202 / 27.26% | 202 / 27.26% | 169 / 22.81% |
| 追試60文 536語 | Vosk | 189 / 35.26% | 184 / 34.33% | 169 / 31.53% |
| 同 | Whisper | 155 / 28.92% | 157 / 29.29% | 140 / 26.12% |

| 文 | 認識器 | 旧版からの差と95%区間、ポイント | 改善・同数・悪化 | 響きだけの差と95%区間、ポイント | 改善・同数・悪化 |
|---|---|---:|---|---:|---|
| 主試験 | Vosk | −5.80 ［−9.54, −2.23］ | 30・34・16 | −6.07 ［−9.67, −2.56］ | 32・33・15 |
| 主試験 | Whisper | −4.45 ［−8.25, −0.84］ | 23・45・12 | −4.45 ［−7.84, −1.11］ | 24・46・10 |
| 追試 | Vosk | −3.73 ［−8.38, +1.05］ | 24・26・10 | −2.80 ［−7.41, +1.88］ | 20・30・10 |
| 追試 | Whisper | −2.80 ［−6.67, +1.07］ | 20・29・11 | −3.17 ［−6.98, +0.71］ | 22・29・9 |

主試験で両認識器の誤りが減った箇所は、音と音とのスペクトル差を移した工程。front だけでは主試験の合計は横ばいか悪化。旧版と比べると主試験の Vosk の置換は184→152、削除18→9、挿入34→32。Whisper は順に158→129、10→8、34→32。1文での誤りを参照語数までに制限しても主試験の総数は Vosk 234→193、Whisper 201→169。

追試でも合計は減ったが、どの差の区間もゼロを含む。Vosk の挿入は23→28に増えた。Whisper は置換が124→122とほぼ変わらず、挿入20→9の影響が大きい。両認識器の合計に改善があっても、話者や文ごとに同じ大きさの効果は期待できない。比較は合成した米語の朗読に限る。人間による聞き取りや声の魅力は測っていない。

この後の会話プレイヤーには close と lead の局所的な読み分け、発音編集、任意の[リズム](CLOCK.md)もある。ここで示した値は採点前に固定した版についてのもの。
