# Genesis 試聴室

GitHub Pages の /TTS-LABO/concepts/genesis/eval/ 用。手元ではこのディレクトリで
`python3 -m http.server 8080 --bind 127.0.0.1` を実行し http://127.0.0.1:8080/ を開く。
HTTPS または localhost の Web Crypto が必要。外部ライブラリ、API、録音は使わない。

- MIT（リポジトリの LICENSE）。`git fetch origin Genesis` 後に `node build.mjs` で
  固定コミットの公開ソースから engine.js を再生成。レンダラ SHA は connected の
  2ファイルの最終変更コミット。試聴ページのビルド時に規則表ファイルを読まない。
- 人工表は test/kokoro-fixture.mjs の数学的なテスト値を synth.js でほかの音素にも割り当てる。
  例として「う」と「あ」は同じ値。実在話者の発音、自然さ、好みを測る用途には使えない。
  SHA-256 は人工表の JSON.stringify の UTF-8、または選んだ JSON のファイルバイト。
- AKINA generate (station:true) → station-score の friction → desk encode132 →
  render-connected (sieve なし) → 16 bit mono WAV。計時は generate から Float32 PCM まで。
  局の台詞演出、専用の読み解析、話者固有の追加モデルは含まない。
- 「ゆきがふってきた。」で合成、再生、次に手元の対応 JSON を選んで再合成。
  ファイルや入力を変えると前のプレーヤーを破棄する。非対応の表は別の声に切り替えずエラーを表示。
