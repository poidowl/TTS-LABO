# 英語の句のどこで伸ばすか

「一律にゆっくり」では、弱い母音も語尾も一緒に伸びる。学習に使った CMU ARCTIC の米語朗読各320文で、明示した句境界の直前にある音の平均は元の計画が102 ms、SLT が168 ms、BDL が136 ms。短く扱った機能語の音は73 ms、54 ms、60 ms だった。自動ラベルに一致した区間での観察であり、休止に近いほど境界の誤差も含みうる。

## 設計

英語側の既存の `--rhythm` が `en-clock-1` の表も読む。表が無ければこれまでの時間配分に戻る。英語の単体版、共通版、二人の会話のいずれも同じ処理を使う。FS01 と Sparkless は変えない。`--keep-tempo` の指定時は、句内で各音を最低30 ms 確保して時間を配り直す。休止と句の境界の位置を維持する。個々の単語の開始時刻と母音の強さは別々に追える。

1. 台本から作った標準の時間と、ラベルで同じ音が対応した時間との比の自然対数を学習する。無音や対応しない音、15 ms 未満と450 ms 超の観測は係数を決める材料から外す。次の音の種類を調べるときは対応のない音も元の位置に残す。
2. 全体の速さ、音素と強勢、句末までの残りの音数、語頭・語中・語末・単独、弱化、前後の音の種類で差を説明する。句末までの距離は3音以上をまとめる。単語そのものをキーにしない。
3. 項ごとに残差を更新する。12周、各観測の寄与は±0.6まで。全体の速さを除く各項に18件分の縮小を入れる。係数は小数点以下6桁に丸める。合成時は該当した項の和の指数を0.5〜1.8倍に制限する。`events[].rhythm.matches` に項名、件数と寄与を記録する。
4. 句を区切ってから時間を決める。変更した長さが新しい区切りを作ることはない。強調、語尾、速度、話者の声の高さを独立に指示できる。受け取る表は時間の係数のみ。

## 事前に固定した試験

[響きの試験](CONTRAST.md)と同じ SLT、BDL の a0001–0320 を学習、a0321–0400 を開発に使った。19,938音が学習対象。開発では句末までの距離を入れると、単純な音素別の補正に比べて句末での誤差が小さくなった。12種類の項を使う設定で続行。開発文を含めて再学習しない。

| ファイル | SHA-256 |
|---|---|
| 保留の a0401–0480 共通80文 | 7f19ea3131749e050047e8eb3b76bbc04889c5c4b43fd4c73c7fc5b1ed26ca78 |
| 学習用時間 | 5204ef3422903b04df68ac03b11fe845a938fe6ad3f5b5d0d08643b1027b934d |
| 2種類、68項 | 4bf084fe63d802f9bd76446cca16928291670a3bf0bbfde0eae704b6d558425f |
| 8種類、211項 | c3c6e975e54807a999f01d3aed8dfc6c4f8f97c090339d62ee203b6a130ca34d |
| **12種類、1,265項** | bb9324269bb53d19f8bbcbcad65077f88e6ac0d8dc361048c83ca551c215e67b |
| 採点前の全時間予測 | bea8fec9e2ed989b9b69daddb163c2980d177e5532d325ee5a075ab6157d88af |

- 時間の主比較は標準の平読みと12種類の項を使った平読み。SLT、BDL のほかに学習に参加していない CLB と RMS の米語朗読の自動ラベルでも測る。対応した音の平均絶対誤差を ms 単位で集計する。答え合わせの段階で合計の長さを録音に合わせた誤差と、句末での誤差も別に記録する。長い音も採点から除外しない。4人は同じ文を読んでいる。
- 聞き取り試験では同じ80文を June と Max が交互に会話調で読む。語彙と響きはすべて contrast と同じ。標準、配分と速さの両方を変える clock、句の長さを維持する fixed を比較する。台詞や正解文字列は認識器に渡さない。各条件の Vosk と Whisper の全文書き起こしを固定後に採点する。尺度は響きの試験と同じ。これは機械の聞き取りで、人間の聞きやすさや演技の自然さは判定できない。
- 既存の median は SLT 320文の en-1 による音別の時間。68項は2人から推定した音と強勢と全体速度だけの比較用。条件間で読みの記号、綴り表、音響規則、話者の設定を変えない。指定がなければ標準を維持する。

## 再現

響きの試験と同じ辞書、綴り表、補正表と SLT 320文の時間入り en-1 を用意する。CLB と RMS は 0.95-release の lab と etc/txt.done.data を使う。作業用フォルダに slt、bdl、clb、rms として置く。学習用の時間と規則表は公開ツリーの外で扱う。生成先には新しいディレクトリを使う。

```sh
g=concepts/genesis/english
t="$g/tour"
for mode in train split predict; do
  python3 -B "$t/clock-study.py" "$mode" "$D" "$D/clocks" --part check
done
python3 -B "$t/clock-study.py" score "$D" "$D/clocks" --part check --speakers slt bdl clb rms
for mode in contrast clock fixed; do
  python3 -B "$t/readback.py" render "$D" tempo "$mode"
  python3 -B "$t/readback.py" listen "$D" tempo "$mode" v "$V"
  python3 -B "$t/readback.py" listen "$D" tempo "$mode" w "$W"
done
for mode in clock fixed; do
  python3 -B "$t/paired.py" "$D" tempo "$mode" --base contrast
done
node "$g/cli.mjs" "We have a minute." --dict "$D/cmudict.dict" \
  --rhythm "$D/clocks/clock-12.json" --keep-tempo --trace "$D/times.json" --wav "$D/minute.wav"
```
