# 英単語の読みを学ぶ

既存の英語辞書で引けない語を対象に、綴りから強勢付き ARPAbet を推定する。
同じ読みを選べば、その後の発声計画と FS01 は辞書で引いた場合と一致する。
辞書を使える環境では辞書を優先する。固有名詞や複合語は特に不確実。

## 使い方

```sh
en=concepts/genesis/english
d=$(mktemp -d)
git clone https://github.com/cmusphinx/cmudict.git "$d/cmu"
git -C "$d/cmu" checkout --detach 74790861f652b15e4ac49015a90074ad62a27690
node "$en/tour/fit-spelling.mjs" "$d/cmu/cmudict.dict" "$d/reader.json" all
node "$en/cli.mjs" "A peculiar invention." --spelling "$d/reader.json" --trace "$d/plan.json" --wav "$d/out.wav"
```

Node 20 以降でオフライン学習できる。辞書由来の規則を配る場合は元の辞書のライセンスを確認し、
CMUdict なら配布物に著作権表示・条件・免責を含める。学習結果をリポジトリに置かない。

- 優先順位は文脈上の読み、辞書、明示した頭字語や既知の語幹からの派生、学習した綴り規則、従来の推測。
  `--strict` は最後の二つを使わない。推測した語は CLI で報告する。
- JS からは `const spelling = parseSpelling(JSON.parse(text))` で一度読み、
  `readEnglish`、`speakEnglish`、`renderDialogue`、共有版の英語に `{ spelling }` を渡す。
- `plan.json` の `words[].letters` は左から並ぶ。各文字で通った条件の `actual` と `is` が同じなら
  `yes`、違えば `no`。`unit` が選んだ音で空文字は無音、`choices` は候補と首位からの相対コスト。

## 何を数えるか

1. 辞書の第一読みを使う。英字1〜48字で1字当たり最大2音に収まる見出しだけを扱う。
   各字が0、1、2音を出す全経路を前向き・後ろ向きに数える。初期重みは順に0.22、1、0.01。
   強勢を伏せて6回の期待値更新を行い、最尤経路で各字に対応する元の強勢付き音を割り振る。
2. 文字ごとに二分木を作る。前後の綴り、母音群、語端までの距離、接尾辞、
   右側2文字の出力の種類と既出の第一強勢を手掛かりにする。
   分割で節全体のエントロピーが10ビットを超えて減り、両枝に4例以上ある場合に進む。
   深さは最大36。葉には頻度上位4候補まで残す。
3. 単語の右から推定する。最多の観測数を M、候補の観測数を n とするとコストは
   `round(4 log2(M/n))`。22を超える候補は捨て、葉ごとに再正規化して加算する。
   同じ2種類の出力と強勢状態に達した候補は最安のものを残し、全体で各段最大16状態を追う。
   第一強勢が一つの経路を選ぶ。候補が無ければ従来の推測に戻す。
   `stressToRight` 等は学習時には対応付けた出力、推論時には自分で選んだ仮説を使う。

## 評価の分離

```sh
node "$en/tour/fit-spelling.mjs" "$d/cmu/cmudict.dict" "$d/train.json" train
node "$en/tour/check-spelling.mjs" "$d/cmu/cmudict.dict" "$d/train.json" dev
node "$en/tour/check-spelling.mjs" "$d/cmu/cmudict.dict" "$d/train.json" test
```

`all` で作った表は採点できない。小文字英字のみを対象に語頭4字を同じ組にまとめる。
`letters-split.mjs` のハッシュで学習94,343語、開発11,431語、保留11,719語に分けた。
近い派生語を完全には排除できず、名前や稀語を含み、会話での出現頻度の重みもない。
もともと組み込み辞書などで読めた語を除き、残りは新旧とも全件を分母にする。
表で読めず従来の読みになった例も含む。音素列と強勢の比較であり、合成音の聴感評価は別途必要。

開発用の従来推測11,329語では、完全一致が3,084→5,789語。改善3,093語、悪化388語。
3音節以上4,745語は303→1,555語。多数の候補を比較した後の開発値。
