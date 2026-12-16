# ケース02｜同じ司会の声と台詞を守る

発端は生実況の「揺れてくるわねぇ…」。音と口パクの読み処理で拍数が違い、表向きは同じ司会のまま、別の声で鳴った。配信側の検証・修正案は [Nice_boat_period PR #155](https://github.com/poidowl/Nice_boat_period/pull/155)。ここは研究の控えで、配信を変更しない。

- **模型:** 旧方式の拍数不一致をZ3で再現。合成と口パクが同じ拍列を参照する模型では、受理した拍の順序・数がずれない。未対応の読みが受理される証明ではない。
- **実コード:** 配信側のRustそのものを最適化してLLVM IRにし、小書き仮名をつなぐ判定をZ3で検査。「ウォーター」の ウ＋ォ は拒否。配信の呼び出し口でも、Summit固定では拒否、明示的な予備経路では鳴ることをオフラインで確認。**「前の司会が読めたものはSummitでも全部鳴る」を反証**している。オンエアで失敗したという記録ではない。

| 入力 | 何を調べるか |
| --- | --- |
| 揺れてくるわねぇ… | 元の事故。音と口パクが別の拍列にならないこと。 |
| ねぇ／ねー／ねぇぇ | 同じ読みの表記は揃え、意図した長い語尾は残すこと。 |
| ウェブ／ウィンドウズ | 外来語でも同じ司会の声で鳴ること。 |
| ウォーター | 残っている行落ちの反例。都合のいい発音に書き換えないこと。 |

## 再現

このディレクトリで。Z3 4.15.4、Pythonの `z3-solver` 4.15.4.0、Rust 1.100.1で確認。

```sh
z3 summit_mc_mora.smt2
# sat → unsat × 4。最初の sat は旧方式の不一致。

# PR #155の検査時点のソースを使う。別の版を試したらそのコミットを記録。
source_file="$(mktemp)"
curl -fsSL 'https://raw.githubusercontent.com/poidowl/Nice_boat_period/a42e33ef17dd12bdfe85e66c14a6d59ca51ff777/mini_bunshinkyoku/src/kuda/summit_kana.rs' -o "$source_file"
python3 check_compiled_kana.py "$source_file"
rm -f "$source_file"
# unsat → unsat → sat。最後の sat は ウ＋ォ の反例。
```

LLVMの検査対象は小書き仮名の判定。正式な入力全体や、ミキサー、配信中の処理、声の良し悪しまでは保証しない。対応していないLLVM命令に遭遇したら検査を打ち切る。
