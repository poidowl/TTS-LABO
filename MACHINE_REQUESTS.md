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
- id: 依頼の名前（英数と _. - の 80 文字まで）。同じ id ＋ 同じ LIVE の版は一度だけ実行する。もう一度走らせたいときは id を変えるか、新しい版でコミットする。
- action: 使える作業は下の表。任意のコマンドは受け付けない。M6 / GALLERIA でも同じ表の作業だけを同じ検査で通す。

| action | 内容 |
|---|---|
| `npm_install` | そのコミットの package.json で npm ci/install（--ignore-scripts、リポジトリ内のみ） |
| `pip_install` | ~/ttslabo_live_deploy/venv に許可リストのパッケージを入れる: huggingface_hub, librosa, numpy, praat-parselmouth, pyworld, scipy, soundfile |
| `fetch_hf_dataset` | Hugging Face のデータセットのファイルを ~/ttslabo_live_deploy/data/ に取る（許可: Lami/Lux-Japanese-Speech-Corpus） |
| `run_live_script` | concepts/live/ 直下の .mjs/.py を低優先度で実行し出力末尾を返す（引数は英数記号のみ、最長60分） |
| `rerun` | 指定 sha（省略時は LIVE 先頭）をもう一度テスト→昇格する |

rerun を M6 / GALLERIA に宛てた場合は、その機で concepts/live/test_* を実行して結果を返す（本番の版の差し替えは M1 だけが行う）。

## 結果の置き場所

- M1: MACHINE_STATUS.md の machine_requests 節と status.json
- M6: hosts/m6/status.json と MACHINE_STATUS.md の「他ホストの実行結果」節
- GALLERIA（PC）: hosts/galleria/status.json と同上
- GALLERIA は USB メモリから起動しているので、GALLERIA での実行場所（コードの展開・venv・pip/npm のキャッシュ・HF のダウンロード・結果）はすべて RAM ディスク /dev/shm/nukumi_live_runner に置く。pip_install で入れた物は再起動で消えるが、次の依頼のときに自動で作り直す。作業場所が tmpfs でなければ実行を拒否する。各結果の work_dir / work_fstype に実行場所とファイルシステムの種類を書く。
- 各機とも最低優先度（nice 19）で実行する。届かなかったときは次の回で自動で再試行する。

## 止めるとき

- M1: ~/nukumi_autofix/live_autodeploy.off
- M6 / GALLERIA: その機の ~/nukumi_autofix/live_runner.off（置いている間、その機あての依頼は保留。外せば次の回で走る）

仕組み: M6 / GALLERIA には常駐ジョブを置かず、M1 が ssh で部品を配って起動し、結果を回収して push する（書き手は M1 だけ）。
