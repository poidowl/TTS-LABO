# Genesis 01 — Nukumi with full assistance

TTS-LABO is the audio section of Project Genesis, part of 文心局.

Can the presenter deliver a new script using speech gestures collected from other lines?
Start with every available aid. Keep the source of each choice inspectable.

## First run

LIVE cec867a. Each host collected 11,600 mora units across 59 consonant/vowel keys from 500 lines. Each rendered 20 held-out combinations with 358/358 mora matches. The two banks remain separate on their hosts. This measures lookup coverage. The sentences share templates and the query engine supplies reading, duration and pitch. Voice identity, naturalness and generalization to unrelated scripts remain open.

## Private playback

Python 3.10+, NumPy, Node 20+, local query service and the pinned private pilot pack required. Set NUKUMI_PRIVATE_VOICE_DIR outside this checkout. Keep both maxi-v1-0 and maxi-v1-1 directories under that root on the same host. Only move private files over the private LAN. Keep all outputs local and observe source terms and credits.

    python3 -B concepts/genesis/check.py
    echo '今夜の一曲は、だれのリクエストかな？' | python3 -B concepts/genesis/say.py

The smoke test uses simulated records and the pilot. The second command checks all 1,000 records, queries the reading and prosody, selects FS01 spans, fills uncovered moras with the pilot, then renders with Sparkless. It writes voice.koe, voice.wav and trace.json in a fresh genesis-* directory under the private root. Source IDs are zero-based. Source and output intervals are half-open 10 ms frame ranges. Unselected spans retain the pilot output. The voice service supplies no target waveform during playback.

## 創声記（1）マキシ補助輪ぬくみ

文心局のプロジェクト「Genesis」。その音響セクションを担うのが TTS-LABO。最初の研究対象は、局アナのぬくみ。

初見の台本を、別の台詞から集めた発声でどこまで喋れるか。読み、長さ、音程は外部の音声合成エンジンに頼る。選んだ発声の出所を手元に記録する。

最初の両機合計は1,000文、23,200モーラ分。各機で別々に試した計40文は定型句の組み替え。716モーラすべてに候補があった。聴感の満点は未確認。統合版の次の試験では、素材と文型を共有しない生放送の台詞を使う。

## ぬくみの並列実験 / Parallel experiments

`say.py` が動く環境で、リポジトリ直下から実行します。公開コードだけで試す場合は最後のテストを使えます。出力は毎回 `NUKUMI_PRIVATE_VOICE_DIR` 内の新しい `parallel-*` に置きます。試聴ページのパスは開始時に表示されます。

```sh
python3 -B concepts/genesis/parallel.py --jobs 3 --rounds 2
```

ローカルの OpenAI 互換サーバーを使う場合、モデル名は手元のものを指定します。Mac で長時間試す例です。

```sh
caffeinate -i python3 -B concepts/genesis/parallel.py --model qwen3:8b --jobs 3 --rounds 30 \
  --goal 'ぬくみの声を保ち、ノとネの硬い入りを減らす' \
  --text 'あのね、今夜は晴れそうやね。' --text '次の曲、いってみよう。'
```

- LLM は1周に1回、各班の親の式、基準値、直近2周の結果から6案を返します。既定の接続先は `http://127.0.0.1:11434/v1/chat/completions`。変更は `--endpoint` で、HTTP ループバック限定です。ローカル推論専用のサーバーを使います。モデル未指定・通信失敗・不正な式・重複案では該当班が内蔵式を試し、出所を表示します。
- 式は [lab_rules.py](lab_rules.py) の変数・定数・四則演算・絶対値で組めます。出力範囲は班ごとに固定。A は発声素材の順位、B は隣接素材の接続コスト、C は母音の長さ、D は周波数別のゲイン、E は Sparkless に渡す直前の部分音の位相補正、F は評価式を担当します。Sparkless 本体は既存の固定版を使用します。
- 台詞ごとに読みと基準ガイドを一度取得。A〜E は同じ基準から一要因ずつ独立に実験し、最大 `--jobs` 本を並行実行します。長さが変わる場合はガイドも再生成します。各班の歴代首位のうち基準を上回った式をまとめて再合成します。2班に満たない場合は当周の比較可能な上位2班を試します。合成に失敗した班は記録して次に進みます。
- 固定損失は標準偏差で正規化後の最大隣接差、二階差分の標準偏差×10、10 ms RMS の平均絶対段差×10 の和を台詞間で平均します。低い順に表示します。素材の欠落増、長さが基準の80〜120%外、各測定値の35%超の悪化は保留。声の同一性・読み・自然さは耳で確認してください。
- F は基準音にクリック・雑音・断続的な無音を加え、元音との差が全条件で正になる式を比較します。最小の相対差を改善すると次の実験に引き継ぎ、参考値を experimental_loss に記録。固定損失による順位も残します。
- 毎周 `index.html` と `results.json` を更新します。各試行の WAV・FS01・素材の選択履歴を一緒に保存します。既定は2並列・3周、指定は1〜5並列・1〜300周。配信への反映は手動です。

```sh
python3 -B -m unittest discover -s concepts/genesis -p test_parallel.py
```
