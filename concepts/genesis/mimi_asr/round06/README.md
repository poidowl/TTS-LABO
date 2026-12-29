# MIMI 第六戦　音素の組と話す速さ

[第五戦](../round05/README.md) の続き。単語辞書・ニューラル推論・話者指定を使わない。評価の台詞を入力せず、音声から日本語の音素列を読む。実験用。配布版や配信へは組み込んでいない。

### 音響特徴の積を明示する

[quadratic.py](quadratic.py) は第五戦と同じ学習用の1,426,953フレームで2種類の多項ロジスティック回帰を当てる。片方は休止を含む35種、もう片方は各音素を3区間に分けた105種。入力は定数1項、Fisher 座標54項、先頭36軸の全ての二次項666個。721行のどの係数がどの積に対応するかを追える。訓練時だけクラス頻度の逆数の0.22乗で重み付けする。推論時は対数事前項の8割を残し、2種類の負のスコアをそれぞれ0.85倍して足す。

### 録音ごとの長さ

[rhythm.py](rhythm.py) は1回目に R5 が推定した区間長の対数から、その音素の学習時の平均を引く。個々の差を ±0.75 に抑え、休止を除いた区間数に4を足してから差の合計を割る。値が大きいほど音が長い。開発用で観測した中心はおよそ0.13。時間を少しずつ変えた2回目の探索で同じ台詞をもう一度推定する。正解の区切りや長さを与えない。

### 次の音の出やすさ

既存の3,480本に、Common Voice 22.0 日本語 train の3,261本を追加。追加の録音は音素3連鎖の表に使う。学習用の読みを使えるのは学習段階だけ。試験に回した投稿者や、正規化した試験文の再利用を防ぐ。[抽出結果](training_split.json) で照合する。追加3,261本の範囲では投稿者 ID は556種類で、1 ID は最大24本。元の学習群と同じ投稿者を含み得る。

直前の2音に続く音を数え、カウントごとに最大1.6を引き、取り除いた分を下位の分布に渡す。下位の分布は左に来る音の種類数を使う。休止の後は休止より前の音を参照しない。長い休止が複数区間に分割されたときの自己遷移コストは従来どおりゼロ。

### 再現

第五戦のデータ作成が完了した作業先を使う。CV ディレクトリには train のアーカイブと train・test の TSV が必要。録音、発話別の予測、学習用の時刻と配列、モデルをローカルだけに残す。公開用のコードに録音や話者の表は含まない。

    umask 077
    export T6="$PWD"
    export PYTHONPATH="$T6:$T6/../round05:$T6/../round04:$T6/../round03:$T6/../round03/cv22:$PYTHONPATH"
    export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
    python3 test_rhythm.py
    python3 test_quadratic.py
    python3 quadratic.py "$OUT/r5" "$OUT/r6"
    python3 extend.py "$R3" "$CV" "$OUT/panels" "$OUT/extra6"
    cmp training_split.json "$OUT/extra6/summary.json"
    python3 features_extra.py "$OUT/extra6"
    cd "$R3/acc4"
    python3 "$T6/align_ex.py" "$OUT/extra6" large.npz
    python3 "$T6/rhythm.py" "$OUT/extra6" "$OUT/r6/rhythm.npz"
