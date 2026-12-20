# ぬくみの配信用レンダラ

Nice_boat_period の minimal で Genesis が発話に使われるときの交換単位。
配信用に変更するのはこのディレクトリの render.cjs、sparkless.cjs、sieve.cjs の3本。
同じコミットからまとめて取得する。研究用 Python、辞書、Rust の素材選択は自動で差し替わらない。

- 入力は標準入力に FS01 1発話（48 kHz、480サンプル刻み、132バイト/行）。
- 出力は標準出力にヘッダなしの Float32LE モノラル。音量調整と16ビット化は局側が担当する。
- 引数なしなら局内蔵の Sparkless v2 相当。任意の第1引数はローカルで採用した nukumi-sieve-1 の JSON。補正強度は 0.75。
- 失敗時は非ゼロ終了。ログを標準出力に混ぜない。外部パッケージ不要。

```sh
node --test concepts/genesis/on_air/test.cjs
node concepts/genesis/on_air/render.cjs < voice.koe > voice.f32
```

局側の同期・停止・切り戻しは Nice_boat_period の mini_bunshinkyoku/scripts/GENESIS.md を参照。
