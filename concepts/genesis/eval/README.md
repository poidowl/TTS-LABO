# Genesis 試聴室

[かなを入力して試聴](https://poidowl.github.io/TTS-LABO/concepts/genesis/eval/)。
合成後、プレーヤーの再生ボタンを押す。HTTPS または localhost の Web Crypto が必要。
手元ではこのディレクトリで `python3 -m http.server 8080 --bind 127.0.0.1` を実行し
http://127.0.0.1:8080/ を開く。かなと選択した JSON は送信しない。

## 何の声か

[公式 tokiko / KUDA](https://github.com/poidowl/tokiko/tree/5cbac61d3af1b7757966b968c711bf801c02407d)
の Neon プリセット（旧 kawaii）で [自作の41文](example.mjs) を物理合成し、
[Genesis](https://github.com/poidowl/TTS-LABO/tree/92b3a57e4d28ac2838f99ac47f2593fb5bceb221/concepts/genesis/algebra)
で発声規則を抽出した。録音・私用の規則表・外部モデルを配布物に含めていない。
tokiko の著作権と許諾は [MIT © 2026 poidowl](TOKIKO-LICENSE.txt)。デモも [MIT](../../../LICENSE)。

試聴時は AKINA generate (station:true) → station-score の friction → desk encode132 →
FS01 render-connected (sieve なし) → 48 kHz 16 bit mono WAV。合成時間は generate から Float32 PCM まで。
レンダラ SHA は connected の2ファイルの最終変更。規則表 SHA-256 は元の JSON バイト列。
かなの読み、獲得できた音素とその代用には限界がある。例文の合成音を解析した結果を聴くためのページで、
demon・つむぎの声質や局の台詞演出は評価できない。専用の読み解析を要する規則表は非対応。

## 再生成

このディレクトリで `git fetch origin Genesis` 後に `node build.mjs` で公開ソースから
engine.js を再生成できる。規則表の再生成例は以下。新しい作業フォルダを Git 管理外に置く。
Node.js 22.23.3、Python 3.12.15、macOS arm64。計算環境の差で数値が異なる場合がある。

```sh
set -eu
demo="$PWD"
work=$(mktemp -d)
cp example.mjs "$work/"
cd "$work"
git clone https://github.com/poidowl/tokiko.git tokiko
git -C tokiko checkout --detach 5cbac61d3af1b7757966b968c711bf801c02407d
git clone -b Genesis https://github.com/poidowl/TTS-LABO.git src
git -C src checkout --detach 92b3a57e4d28ac2838f99ac47f2593fb5bceb221
node example.mjs
uv venv --python 3.12.15 venv
uv pip install --python venv/bin/python numpy==2.3.5 scipy==1.17.0 pyworld==0.3.5 onnxruntime==1.32.0 setuptools==80.9.0
mkdir ctc
for f in vocab.json phoneme_ctc.onnx; do
  curl -fsSL "https://huggingface.co/mikasa0231/japanese-hubert-base-phoneme-ctc-v4-onnx/resolve/1d6391f253afc3cb43c1acf527f3018bd8d01419/$f" -o "ctc/$f"
done
venv/bin/python -B src/concepts/genesis/algebra/run.py fit input.wav study --model ctc --until 151.65 --holdout 152.05
shasum -a 256 tokiko/kuda.mjs input.wav study/voice.laws.json
node "$demo/pack.mjs" study/voice.laws.json
```

抽出時のみ [日本語 HuBERT CTC ONNX](https://huggingface.co/mikasa0231/japanese-hubert-base-phoneme-ctc-v4-onnx/tree/1d6391f253afc3cb43c1acf527f3018bd8d01419)
（Apache-2.0）で音素位置を推定。labels.py が照合する。Julius は使用しない。
152.05 秒以降の最後の1文は学習に使わず、品質スコアも主張しない。
pack.mjs は次の規則表と一致したときだけ tokiko.js を作成する。

| ファイル | SHA-256 |
| --- | --- |
| kuda.mjs | 65b24429f99595d76f144ee34616db3871a7eacb2a0d65ea85b7502fe42bf062 |
| input.wav | 6ce72ca3132147b1b223c76c5ffb96646276ed38dc06f7766a3ec0decb5b2a76 |
| voice.laws.json | c8daa00e68ea067af42e00fa9f22987d10aeabe2b967a142e6b85416d3032349 |
