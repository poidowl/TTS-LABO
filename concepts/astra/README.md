# Astra 声の往復実験

WAV を初代 KOE1 v1 に変換し、保存したファイルだけで声を合成する。Python で解析と合成を実装した。発声動作の試作 A005 と非周期成分を拡張する KEXP は実験専用。既存の LABO の標準形式や測定プロファイルは変更しない。

## 初代互換の往復

Python 3.10 以上で、このディレクトリから実行する。入力は24 kHz、モノラル、16 bit PCM、300秒以内。必要なら事前に ffmpeg で変換する。入力と別の出力名を使う。

    python -m pip install -r requirements.txt
    python test_astra.py
    ffmpeg -i input.wav -ac 1 -ar 24000 -c:a pcm_s16le ref24.wav
    python analysis.py ref24.wav voice.koe
    python astra.py voice.koe restored.wav
    python astra.py voice.koe alternative.wav --smooth-air

16バイトのヘッダーに続き10msごとに52バイト。周期の推定、4周期分の倍音解析、前後周期との差を使った非周期成分の推定を行う。復元時は連続した周期の位相、最小位相と低次8倍音の位相差、固定シードの雑音を使う。無声区間の細かい波形は再現しない。--smooth-air は補間、乱数の振幅、弱い音の時間平滑化を変える比較用。

## ざらつきの検証

    python experiment.py ref24.wav out
    python astra.py out/both.kexp replay.wav

出力先は未作成のディレクトリを指定する。全条件で各フレームの先頭40バイトの一致を検査し、control では v1 と復元サンプルが一致することも確認する。テストは合成信号のみで実行できる。音声と音声を復元可能なデータは同梱しない。

KEXP は独自の試験用形式。識別子 KEXP、次の16bitの上位バイトが非周期帯域数、下位が保存下限の絶対値。リトルエンディアン。残りのヘッダーは v1 と同じ。各フレームは40バイト＋帯域数。0.5 dB刻みで、下限とともに上限と復元時のパワー床も移動する。初代デコーダーとの互換性はない。

116.80秒の1試料で得た帯域音量の平均絶対誤差（dB）。小さいほど原音に近い。

|条件|非周期帯域数|下限 dB|弱い無声音|強い無声音|有声音|
|---|---:|---:|---:|---:|---:|
|v1 / control|12|-95|3.11|2.25|1.99|
|smooth|12|-95|3.06|2.14|1.92|
|deep|12|-115|2.58|2.03|1.71|
|fine|24|-95|2.90|1.89|1.83|
|both|24|-115|2.21|1.61|1.52|
|wide|36|-115|2.17|1.59|1.50|

原音と復元音を150、750、1500、3000、6000、10500 Hzで区切った5帯域で評価。10msごとに原音が−85 dBFSを超える帯域を集計。v1 の F0 がゼロで原音全帯域が−70 dBFS超、−48 dBFS未満を弱い無声音、−48 dBFS以上を強い無声音とした。末尾の10ms未満は評価から除外。弱い無声音1,683区間で初代非周期帯域値の37.03%がコード0。聴感上の粗さを直接採点する尺度ではない。音量や話者、素材が異なる場合は再評価が必要。

## 発声動作 A005・144版

Node.js 22 を使用。隣の koe-script/src とリポジトリ内 tools/voice-metrics-77 に依存する。かなからの合成、WAVからの動作推定、保存データの再生を比較できる。

    cd gesture
    node verify.mjs
    node build.mjs
    node cli.mjs 'おはよう。きこえる？' demo
    python encode.py ../ref24.wav motion.koe
    python inspect_events.py motion.koe
    node cli.mjs motion.koe replay

生成した Angel.html もローカルで使用可能。入力は有声部分を含む120秒以内。A005 は音高・時間・強さ・母音の遷移・息などを記録する。動作推定は音響特徴に基づく近似で、音素の正解や人体の実測ではない。発話の明瞭さと話者固有の響きは初代互換版のほうが良好だった。demo-v2.koe は近似出力で、正確な再生には同モデルの demo.koe を使う。

通し台本での144版の既存測定は正式65/65、参考11/12。既出の4台本の共通適合は54/77。77項目への適合と音声の忠実な再現は別々に検証する必要がある。

## K22A · 52 bytes per frame / 初代と同容量で息を記録

    python -m unittest
    python compact.py ref24.wav out22
    python astra.py out22/compact.k22 replay.wav

Experimental only. Keep the first 40 bytes, trade air amplitude precision for
frequency resolution. The stored .k22 expands to 22-band KEXP at decode time.
No learned weights. Storage parity does not imply runtime or listening parity.

初代との互換性はない。ヘッダーは K22A、版1（uint16 LE）、以降は初代と同じ。
非周期成分は22帯域、下限−115 dB。各フレームの最大コードを1バイトで保存し、
続く11バイトに低域から順に上位・下位4ビットで2帯域ずつ格納。
15が最大、1段4 dB、同距離なら弱い側へ丸める。0はパワーゼロ。
ピークより58 dB以上弱い成分は消える。出力先は新規ディレクトリを指定する。

上記5帯域の平均絶対誤差（dB）。同一シード144、周期側40バイト一致を確認。
各行は弱い無声音 / 強い無声音 / 有声音。full は量子化前の22帯域。

|試料|対象フレーム|有効な帯域×時間の数|v1|deep|both|full|K22A|
|---|---|---|---|---|---|---|---|
|Angel|1683/612/4196|5924/2931/16036|3.114/2.254/1.986|2.577/2.026/1.706|2.210/1.611/1.518|2.228/1.625/1.526|2.263/1.701/1.553|
|Talk|504/498/2769|1516/2490/13433|4.775/2.353/2.119|2.916/2.354/2.098|2.603/1.702/1.988|2.634/1.758/1.993|2.659/1.801/2.002|

2試料では24帯域の both に及ばない。弱い無声音では下限変更だけでも改善が大きい。
聴感、異なる乱数、配信時のCPU負荷は未検証。実音声は公開しない。

## H24A · Direct harmonic measurements / 有声区間の倍音を直接記録

    python compact.py ref24.wav out22
    python trial24.py ref24.wav out22
    python astra.py out22/voice.h24 replay.wav
    python -m unittest

Use the same source for both steps. H24A retains K22A pitch, air and envelope.
Only voiced frames append 24 magnitudes and 24 phase offsets. mag.wav uses
the original phase model. phase.wav uses measured offsets and no smoothing
for those harmonics. The phase comparison therefore includes a renderer change.

必ず同一音源を使う。長さと形式だけを照合する。試験形式は冒頭4バイトを
H24Aに置換したK22Aの後ろに、F0が正のフレーム順で各48バイトを追記。
4周期窓で測った第1〜24倍音の強度（−95 dB起点、0.5 dB刻み）と
合成側の連続位相を基準とした位相差（1周256段階）を各24バイト格納。
高域の減衰は従来どおり。mag と phase は同じファイルを使う。

下表は有声区間の帯域音量の平均絶対誤差と、その10ms差分の平均絶対誤差（dB）。
後者は隣接する両フレームで有声かつ原音の同じ帯域が−85 dBFS超の場合のみ。
乱数144。耳でのざらつきや自然さは別に評価する。

|試料|対象数（音量 / 差分）|K22A|mag|phase|容量 K22A → H24A (B)|
|---|---|---|---|---|---|
|Angel|16036 / 15111|1.553 / 1.602|1.220 / 1.469|1.184 / 1.398|607376 → 808784|
|Talk|13433 / 12817|2.002 / 1.760|1.383 / 1.564|1.334 / 1.481|220392 → 353304|

無声音の誤差変化は両試料とも0.003 dB以内。2素材での往復試験。
音声の自然さ、未知の声への一般化、リアルタイム性能は未検証。

## E24A · Noise near transitions / 境目の「ザッ」を調べる

After trial24.py, use the exact same source. Only the noise path changes.
The boundary count is a diagnostic proxy, not a count of audible glitches.

    python edge24.py ref24.wav out22
    python check_edge.py ref24.wav out22
    python astra.py out22/voice.e24 replay.wav

同一入力を使う（形式と長さのみ照合）。H24Aの先頭をE24Aに変更し、
2.5msごとに原音の低域・高域のRMSを各1バイト追記（−120〜0 dBFS、
1 dB刻み、末尾ゼロ埋め）。2200 Hzの49タップFIRとその残差で分割。
復元時、合成雑音が各帯域の記録値を5 dB超えると抑制を始め、10 dB以上の
超過では記録値＋3 dBを目安に抑える。ゲインを13サンプル移動平均する。
有声音の倍音には触れない。追加800 B/s。原音の再生時参照は不要。

F0が正からゼロに変わった最初の10msについて、3 kHzハイパス（5次Butterworth）
後のRMSが原音より6 dB超高い件数。語尾と語中の両方を含む。
Angelは364中6→0、Talkは139中25→2（K22AとH24Aは同数）。
Talk 3.14秒は＋29.6→＋4.9 dB、15.32秒は＋30.3→＋8.8 dB。
5帯域の平均絶対誤差（弱い無声 / 強い無声 / 有声）はAngelで
2.264 / 1.702 / 1.184 → 1.814 / 1.859 / 1.160、Talkで
2.657 / 1.800 / 1.334 → 2.047 / 1.727 / 1.255 dB。
Angelの強い無声では悪化。調整に使った2音源での結果であり、
聴取者が感じたノイズとの同一性や、未知音源でも有効かは未確認。

## MIMI 0.1 · Short high-frequency events / 異音候補と知覚の照合

    python mimi.py restored.wav --ref ref24.wav > review.json
    python mimi.py restored.wav
    python mimi_lab.py angel24.wav angel_out talk24.wav talk_out private-panel
    python mimi_votes.py mimi-votes.json private-panel/key.json

24 kHz mono PCM16. Use time- and gain-aligned references. PASS concerns only
the specified rule. The offline panel contains private audio. Keep it local.
The generator expects the two original test tracks and their E24A experiment
folders. Play listen.html, then export the answers. The vote summary gives
within-session response rates on selected clips, not calibrated probabilities.

3 kHz 5次Butterworthハイパス後、重複なしの5 ms RMSを検査。
−60 dBFSを超え、かつ以下の差を超えたら候補。どちらも試験的なしきい値。
- REF は同期した同音量の原音より9 dB超。音源間のずれは自動補正しない。
- SOLO は前後各10 msを除外し、その外側各40 msの中央値の高い方より15 dB超。
  前後50 msの端は評価外。破裂音なども拾う。ストリーミング未実装。

閾値を超えた幅の小さい方を violation_db とする。間隔10 ms以内の空白をまとめ、
最も違反幅が大きい位置を返す。末尾5 ms未満は除外。全区間での候補数は次の通り。

|音源・規則|原音|K22A|H24A|E24A|
|---|---:|---:|---:|---:|
|Angel REF|0|69|71|0|
|Talk REF|0|104|110|16|
|Angel SOLO|50|36|36|33|
|Talk SOLO|19|10|14|14|

固定順シャッフルの試聴20本（各3秒）は4区間×原音・H24A・E24Aと、
別の4区間×2位置。後者では各組に同一の20 ms高域雑音（−39 dBFS RMS）を
1回ずつ追加。静かな位置は120 ms内の高域最大値が最小の窓の中心、
もう一方は中心20 msの平均高域dBが最大の窓。どちらの規則でも追加区間内の
ピーク検出は静かな側4/4、高域の強い側1/4。音響条件で選んだ小標本。
試聴用検査は各抜粋でフィルタを初期化。回答は区間単位で、個々の検出箇所との
一致までは判定できない。保留は別集計。知覚確率は未校正（null）。

## [Flight · FFT / SVD 声の変化とリゾルバの比較](flight/README.md)

有声28帯域の軸の移植、時間変調の除去、合成8文での2方向の抑制と試聴。

## [Vowel 01 · 「あ」の交換試験とかな合成](vowel/README.md)

音高・音色・息・低次位相を別々に調べる。従来設定を変更しない実験用リゾルバ。
