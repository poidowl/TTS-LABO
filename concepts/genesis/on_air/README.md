# ぬくみの配信用レンダラ

Nice_boat_period の minimal で Genesis が発話に使われるときの交換単位。
既存の局は render.cjs、sparkless.cjs、sieve.cjs の3本を同じコミットから取得する。
独立した時刻検査 `clock_probe` に対応した局は [release.json](release.json) が列挙する JS と試験も同じ版から取得する。研究用 Python、非公開の表、Rust の素材選択は同期されない。

局で読みとモーラ列が得られる場合は、[一声だけを指示する入口](../kokoro/STATION.md) がある。ここに局の台詞を渡すところまで接続して初めて心理指定が働く。FS01 だけを下記レンダラへ渡しても台詞や動機は得られない。

## 既存の FS01 入力

- 入力は標準入力に FS01 1発話（48 kHz、480サンプル刻み、132バイト/行）。
- 出力は標準出力にヘッダなしの Float32LE モノラル。音量調整と16ビット化は局側が担当する。
- 引数なしなら局内蔵の Sparkless v2 相当。任意の第1引数はローカルで採用した nukumi-sieve-1 の JSON。補正強度は 0.75。
- 失敗時は非ゼロ終了。ログを標準出力に混ぜない。外部パッケージ不要。

```sh
node --test concepts/genesis/on_air/test.cjs
node concepts/genesis/on_air/render.cjs < voice.koe > voice.f32
```

局側の同期・停止・切り戻しは Nice_boat_period の mini_bunshinkyoku/scripts/GENESIS.md を参照。
