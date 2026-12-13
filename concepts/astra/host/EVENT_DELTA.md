# Did the edit reach that sound? / その音まで変更が届いたか

Use [event_delta.py](event_delta.py) to check a claim about a specific time interval before requesting another listening comparison. Use the same text, event clock, voice, random draws and recording chain for both renders. A positive result means that PCM samples changed. Audibility and quality require other evidence.

気になる音が分かっているとき、試聴を追加する前に、その区間のサンプルが本当に変わったか確認する。文章、発声時刻、声、乱数、録音条件をそろえる。数値の差が聞こえるか、好ましいかは別に扱う。

## Usage / 使い方

Use 24 kHz mono signed 16-bit PCM WAVs. Both must have the same original timeline and may differ in how much leading silence was cut. An example `events.json` for two one-second renders before trimming follows.

```json
{
  "length": 24000,
  "cuts": [400, 465],
  "events": [
    ["ma", 480, 3600],
    ["shi", 5000, 9000]
  ]
}
```

```sh
python3 -m unittest -v test_event_delta
python3 event_delta.py before.wav after.wav events.json
```

All times are integer sample indices on the untrimmed timeline. The two entries in `cuts` give the number removed from each start. Add this number to the corresponding WAV length to recover `length`. Ranges are ordered and non-overlapping. Include the left endpoint and exclude the right endpoint. The program checks the lengths but cannot detect a time stretch or a shift in the interior. Reject those cases or obtain a common clock from the synthesizer first.

- `complete` indicates whether both recordings cover the whole interval. Only a complete interval with zero changed samples establishes identical PCM throughout that event. Surrounding sounds can still affect perception.
- `changed` counts unequal samples. `first_change` is an absolute position in the original timeline. `maximum` is the largest absolute difference in integer PCM counts. `energy` sums the squared count differences. For a wholly missing interval the last two values are null.
- `outside` counts changed samples in the common waveform outside all supplied intervals. Run a second comparison with level controls held fixed to separate direct edits from downstream changes. See [the stage experiment](STAGE_FLOW.md).

24 kHz、モノラル、16ビットのPCM WAVを用意。上の例は元が1秒で、先頭をそれぞれ400、465サンプル切った2本を比較する。発声区間には、切る前のサンプル番号で左端を含み右端を含まない範囲を与える。途中の伸縮やずれは検出しないので、合成時刻をそろえたものに限る。

- `complete` が真で `changed` が0なら、区間内のPCMは全て一致。前後の音による聞こえの違いはあり得る。片方の先頭が切れている区間は完全一致に数えない。
- `first_change` は初めて差が出た元のサンプル位置。`maximum` と `energy` は差の絶対値の最大と二乗和。観測範囲が空なら両方とも値は欠測。
- `outside` は指定した区間の外で変わったサンプル数。[音量設定を固定する対照](STAGE_FLOW.md)も走らせると、処理自体の影響と後段の波及を区別できる。

## A negative control / 変更が届かない例

In 232 synthetic Japanese utterances, we adjusted the first-half energy share of selected unvoiced rows using the protected half-strength [neighbour estimate](TEXT_TIMING.md). The time spans below follow the synthesizer’s consonant-plus-vowel events. Each interval was fully observed. We first allowed normal level processing and then held only the final gain at the baseline value. Every changed sample in the fixed-gain run lay inside the direct edit. The number of affected events is very sensitive to a difference of just one PCM unit.

| Event / 区間 | Total / 総数 | Changed, free gain / 通常 | Changed, fixed gain / 全体音量固定 | Max absolute difference, fixed / 固定時の最大差 |
|---|---:|---:|---:|---:|
| ma / ま | 84 | 38 | 0 | 0 |
| mi / み | 40 | 19 | 0 | 0 |
| ni / に | 56 | 31 | 0 | 0 |
| shi / し | 101 | 100 | 100 | 587 |
| su / す | 60 | 55 | 53 | 453 |
| so / そ | 30 | 23 | 7 | 255 |
| ta / た | 136 | 75 | 0 | 0 |

For a separate [voiced-depth control](STAGE_FLOW.md), we held both gain stages fixed. All 84 complete “ma” events changed, but only 18 of their consonant segments changed, by at most three PCM counts. Which part of the sound is being tested matters. Counts describe one synthetic voice and an exploratory test set. They do not measure either a fault or a repair.

合成した日本語232発話で、[前後の行から推定した無声区間の配分](TEXT_TIMING.md)を、急変を保護した半量の条件で試した。表は子音と母音を合わせた発声区間。全体音量を自由にすると「ま」は38回変わり、差は最大でも16ビットPCMの1目盛り。全体音量を固定すると変化は0回。「し」では固定しても100回変わった。いずれも区間全体を観測し、固定した条件では処理前と同じサンプル位置に差が漏れていないことを確認した。

別の実験では、[有声音の揺らぎの読み方](STAGE_FLOW.md)を変えて局所と全体の音量を固定した。「ま」の区間全体は84回とも変わったが、子音に限ると18回で最大3目盛りだった。対象を音節とするか子音とするかで、確認できる事実が違う。いずれも一つの合成声についての探索結果。異音の有無や改善の回数は数えていない。
