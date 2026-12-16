# 司会の長音：拍が合っても口の形が違う

「ねー」の「ー」は声では /e/ なのに、口パクには休みの形 `-` が渡る。「のー」でも声は /o/、口は同じ `-`。ソースと実コードを [文心局 c83ea63](https://github.com/poidowl/Nice_boat_period/commit/c83ea6333a3a2d0b03243c8c189d0c9edc5aa57a) に固定。前の PR #155 の a42e33e でも音声と口の指定の不一致を再現した。

- 音声側は拍の前後を見て長音の母音を解決済み。口側は開始時刻だけ同じ拍から受け取り、文字片の「ー」を単独で解釈していた。
- `ねぇ` と `ねー` の比較は PCM・拍・口の配列がすべて同じでも通る。二つとも休みの口なら、正しいとは言えない。
- c83ea63 の実 Rust で、2例とも第2拍は 270 ms。アバターの目標重みも、`ねー` の長音中は休み 1・e 0。候補では実際に e 1・休み 0 に切り替わる。これはアバターの目標までの確認で、配信映像を目視した結果ではない。
- 実験パッチは「ー」に限り、音声側が解決した母音を口に渡す。2例で PCM 指紋と長さ（12,480 サンプル）が一致し、口の形だけ変わった。声や本番の設定は変更していない。

## 検証

`hold-context.smt2` の結果は `unsat` が2つ。前者は単独の「ー」を同じ形に写す規則では、観測した /e/ と /o/ を両方正しく表示できない、という反証。後者は解決後の母音から a/i/u/e/o を写す模型に矛盾がないことの検査。Rust・全入力・画面描画の証明ではない。

下のパッチはこのブランチに保存した研究用で、配信リポジトリには適用していない。クリーンなクローンで実行する。

```sh
z3 hold-context.smt2
case_dir="$PWD" # このREADMEがあるディレクトリから実行
git clone https://github.com/poidowl/Nice_boat_period.git
cd Nice_boat_period
git switch --detach c83ea6333a3a2d0b03243c8c189d0c9edc5aa57a
git apply "$case_dir/reproduce.patch"
(cd mini_bunshinkyoku && cargo test --lib proof_long_vowel -- --nocapture)
git apply "$case_dir/candidate.patch"
(cd mini_bunshinkyoku && PROOF_RESOLVED_VOWEL=1 cargo test --lib proof_long_vowel -- --nocapture)
```

元コードでは mouth が `-`、候補では `e/o`。2例分の `PCM` 行の指紋は前後同じ。この検査は「今の実装を特徴づけるテスト」と「候補の回帰テスト」を切り替えており、元の挙動を正しいとみなすものではない。
