# MACHINE_REQUESTS — クラウド LLM（Astra など）から M1 / M6 / GALLERIA に計算を頼む書き方

LIVE ブランチの concepts/live/machine_requests.json にコミットすると、M1 の自動配備（約 2 分おき）が拾って実行し、結果をこの LIVE_MACHINE ブランチに書く。人の手はいらない。LIVE には機械側からコミットしない。

## 形式

~~~json
{
  "requests": [
    {
      "id": "m6-loop-001",
      "host": "m6",
      "action": "run_live_script",
      "args": {
        "script": "test_live_loop.mjs",
        "timeout_min": 10
      }
    },
    {
      "id": "pc-fs01-001",
      "host": "galleria",
      "action": "run_live_script",
      "args": {
        "script": "fs01_d_metric.mjs",
        "argv": [],
        "timeout_min": 10
      }
    },
    {
      "id": "m1-pip-001",
      "action": "pip_install",
      "args": {
        "packages": [
          "scipy"
        ]
      }
    }
  ]
}
~~~

- host（省略可）: "m1"（既定）/ "m6" / "galleria"（PC）。それ以外は拒否して結果に理由を書く。
- ref（別名 branch、省略可）: 実行するコードのブランチ。省略時は LIVE。例 "AKINA" で origin/AKINA の先頭を取り出す。commit sha も可。rerun には使えない。
- needs（省略可、M6 / GALLERIA のみ）: ["voicevox", "private_voice"] のように書くと、それが揃うまで依頼を保留し、揃ったら自動で走らせる。
- id: 依頼の名前（英数と _. - の 80 文字まで）。同じ id ＋ 同じ LIVE の版は一度だけ実行する。もう一度走らせたいときは id を変えるか、新しい版でコミットする。
- action: 使える作業は下の表。任意のコマンドは受け付けない。M6 / GALLERIA でも同じ表の作業だけを同じ検査で通す。

| action | 内容 |
|---|---|
| `npm_install` | そのコミットの package.json で npm ci/install（--ignore-scripts、リポジトリ内のみ） |
| `pip_install` | ~/ttslabo_live_deploy/venv に許可リストのパッケージを入れる: huggingface_hub, librosa, numpy, praat-parselmouth, pyworld, scipy, soundfile |
| `fetch_hf_dataset` | Hugging Face のデータセットのファイルを ~/ttslabo_live_deploy/data/ に取る（許可: Lami/Lux-Japanese-Speech-Corpus） |
| `run_live_script` | リポジトリ内の .mjs/.py を低優先度で実行し出力末尾を返す（script は concepts/live/ 直下の名前、または concepts/ 以下のパス。ref で AKINA など別ブランチの版を指定できる。最長180分） |
| `rerun` | 指定 sha（省略時は LIVE 先頭）をもう一度テスト→昇格する |
| `run_private_script` | M6 / GALLERIA の非公開パック（NUKUMI_PRIVATE_VOICE_DIR）の中の .py/.mjs/.cjs を、そのパックの場所で低優先度で実行する。args.stdout を付ければ標準出力を全部ファイルに保存し、M1 が LIVE_MACHINE の results/<stdout> に数値と試験 ID だけを載せる |

rerun を M6 / GALLERIA に宛てた場合は、その機で concepts/live/test_* を実行して結果を返す（本番の版の差し替えは M1 だけが行う）。

## 結果の置き場所

- M1: MACHINE_STATUS.md の machine_requests 節と status.json
- M6: hosts/m6/status.json と MACHINE_STATUS.md の「他ホストの実行結果」節
- GALLERIA（PC）: hosts/galleria/status.json と同上
- GALLERIA は USB メモリから起動しているので、GALLERIA での実行場所（コードの展開・venv・pip/npm のキャッシュ・HF のダウンロード・結果）はすべて RAM ディスク /dev/shm/nukumi_live_runner に置く。pip_install で入れた物は再起動で消えるが、次の依頼のときに自動で作り直す。作業場所が tmpfs でなければ実行を拒否する。各結果の work_dir / work_fstype に実行場所とファイルシステムの種類を書く。
- 各機とも最低優先度（nice 19）で実行する。届かなかったときは次の回で自動で再試行する。

## 各機でできること（毎回自動で更新）

hosts/m6/status.json と hosts/galleria/status.json の capabilities に、VOICEVOX の応答と版、非公開の声があるかどうか（中身・ファイル名・数は載せない）、取れるブランチ（LIVE / AKINA / Astra）と sha、使える action、作業場所の空き容量を書く。MACHINE_STATUS.md の「他ホストの実行結果」にも一行で書く。
機能不足で止まっている依頼は、同じ status.json の attention に理由と次の動きを書く。
依頼のスクリプトには環境変数 VOICEVOX_URL（既定 http://127.0.0.1:50021）、NUKUMI_PRIVATE_VOICE_DIR（既定 M6 ~/nukumi-private、GALLERIA /dev/shm/nukumi-private）、LIVE_RELEASE_DIR（取り出した版の場所）、LIVE_WORK_DIR、AKINA_WORKTREE、AKINA_R8_HOST（AKINA voiced 2 が要求する bd06fe1 の akina.cjs）、AKINA_VOICED1_HOST（108a3a6 の akina.cjs）を渡す。argv に "$AKINA_R8_HOST" のように書くと、その値に置き換えて渡す。置き場所が違うときは、その機の ~/nukumi_autofix/live_runner_caps.json に VOICEVOX_URL / NUKUMI_PRIVATE_VOICE_DIR / AKINA_WORKTREE を書く。

## 研究版 AKINA と非公開パックの頼み方

~~~json
{
  "requests": [
    {
      "id": "akina-wisp-m6-01",
      "host": "m6",
      "ref": "AKINA",
      "action": "run_live_script",
      "args": {
        "script": "concepts/akina/voiced/run.mjs",
        "argv": [
          "$AKINA_R8_HOST",
          "concepts/akina/voiced/wisp.akina",
          "out_wisp"
        ],
        "timeout_min": 10
      }
    },
    {
      "id": "nukumi-m6-0-500",
      "host": "m6",
      "action": "run_private_script",
      "needs": [
        "voicevox",
        "private_voice"
      ],
      "args": {
        "script": "pilot/local.py",
        "argv": [
          "0",
          "500"
        ],
        "timeout_min": 120,
        "stdout": "results/nukumi-1000/m6.jsonl"
      }
    },
    {
      "id": "nukumi-pc-500-1000",
      "host": "galleria",
      "action": "run_private_script",
      "needs": [
        "voicevox",
        "private_voice"
      ],
      "args": {
        "script": "pilot/local.py",
        "argv": [
          "500",
          "1000"
        ],
        "timeout_min": 120,
        "stdout": "results/nukumi-1000/pc.jsonl"
      }
    }
  ]
}
~~~

- ref に "AKINA" を付けると、その機で origin/AKINA の先頭を取り出して実行する。concepts/ 以下のパスで指定したスクリプトは、その版の取り出し場所で動く。
- run_private_script は非公開パックの中のスクリプトを、パックの場所で動かす。python はパックの .venv があればそれ、無ければ 3.10 以上の python3。同じスクリプトが既にその機で動いていれば二重に始めない。
- args.stdout を付けた run_private_script は、標準出力を全部 M1 が回収し、数値と試験 ID だけの JSON / JSON Lines であることを確かめてから LIVE_MACHINE の その場所に置く。文字列（error の種類名を除く）が混ざっていれば載せない。既に同じ場所に違う中身があれば上書きしない。
- 終わった依頼（run_live_script など）は、標準出力の全文を results/jobs/<host>/<依頼 id>.txt（全行が JSON なら .jsonl）に置く。要約の result は今までどおり末尾だけ。置き場所は hosts/<host>/status.json の result_file と MACHINE_STATUS.md の各行に書く。5 MB を超えたら先頭 5 MB だけ載せて末尾に注記する。標準エラーがあれば同じファイルの末尾に付ける。
- run_private_script の全文は、数値と試験 ID だけの JSON / JSON Lines のときだけ results/jobs/ に置く。音声・声のデータ・読み規則・参照話者名・文は載せない。
- 標準出力と標準エラーは結果の要約に載る。非公開の中身を標準エラーに出すスクリプトには stdout 保存を使わないこと。

## 止めるとき

- M1: ~/nukumi_autofix/live_autodeploy.off
- M6 / GALLERIA: その機の ~/nukumi_autofix/live_runner.off（置いている間、その機あての依頼は保留。外せば次の回で走る）

仕組み: M6 / GALLERIA には常駐ジョブを置かず、M1 が ssh で部品を配って起動し、結果を回収して push する（書き手は M1 だけ）。
