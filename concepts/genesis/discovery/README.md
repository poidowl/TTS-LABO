# Genesis — 規則発見＆作用素実行エンジン（`concepts/genesis/discovery`）

「録音を丸暗記して鳴らす電子ボイトレオウム」を脱却し、**領域非依存の「仮説提案 → 5段反証ゲート → 作用素プログラム実行」機関（`genesis.lawbook.v1`）** として Genesis を一般化したモジュールです。

## アーキテクチャ

```text
診断 (Diagnose: 残差・相関)
   ▼
仮説提案 (Propose: 2段構え)
  ├── Tier 1: AlgebraicProposer   (ゼロ依存・決定論・train のみで係数探索)
  └── Tier 2: LoopbackLlmProposer (任意・127.0.0.1/localhost/::1 HTTP 限定)
   ▼
5段 反証篩 (Sieve: 不合格なら即却下し台帳 ledger へ記録)
  1. AST安全性 & 非オウム監査 (eval 禁止・生波形 / env129 / 巨大配列禁止)
  2. train 改善 + MDL 複雑度ペナルティ
  3. 未知 holdout 汎化ゲイン (> 0)
  4. 領域別 反Goodhart 反証器 (falsifiers: 無音化・ノイズ化・未来リーク等)
  5. JSON 往復再生 & 1規則抜きアブレーション (ablationDelta)
   ▼
実行 (Execute: 因果発火トレース付きで作用素を合成実行)
```

## 構成ファイル

- `expr.mjs` — `eval` ゼロの安全シンボル式・条件述語 AST（`parseLawExpr` / `parsePredicateExpr`）
- `core.mjs` — `genesis.lawbook.v1` 監査 (`auditLawBook`)、`defineDomain`、`LawRule`、`LawBook`、`GenesisDiscoveryEngine`
- `proposers.mjs` — `AlgebraicProposer`、`LoopbackLlmProposer`、`assertLoopbackEndpoint`
- `vocal_domain.mjs` — 第1ドメイン「発声作用素」（`mode: "ear"` 録音ゼロ自己発見 / `mode: "observation"` 非オウム規則帰納、MIMI 0.1 `SOLO=0`・電力保存・無音/ノイズチート阻止・因果プレフィックス完全一致）
- `cli.mjs` — スタンドアロン CLI（`discover` / `inspect` / `say` / `trace`）
- `index.mjs` — 公開エクスポート
- `discovery.py` / `test_discovery.py` — `numpy` と標準ライブラリのみの Python 対実装とテスト

## CLI クイックスタート

```sh
node concepts/genesis/discovery/cli.mjs discover --mode ear --rounds 6 --out /tmp/vocal.lawbook.json
node concepts/genesis/discovery/cli.mjs inspect /tmp/vocal.lawbook.json
node concepts/genesis/discovery/cli.mjs say "あきなのこえ、きこえる？" --laws /tmp/vocal.lawbook.json --out /tmp/out.wav
node concepts/genesis/discovery/cli.mjs trace "あきなのこえ、きこえる？" --laws /tmp/vocal.lawbook.json
```

## テスト

```sh
node --test test/genesis_law_discovery.test.mjs
python3 -B -m unittest discover -v -s concepts/genesis/discovery -p 'test_*.py'
```
