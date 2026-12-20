# ぬくみを半 dB ずつ試す

同じ FS01 から別々の仮説を試す。既存のコーパス、Python 3.10 以上、NumPy、Node 20 以上を使用。音声サービスの再起動は不要。非公開素材を扱うので出力先は両リポジトリの外に置く。既存のクレジットと利用条件を守ること。

```sh
cd concepts/genesis
export NUKUMI_PRIVATE_VOICE_DIR="$HOME/.local/share/nukumi-genesis"
python3 -B small_steps.py /path/to/corpus-XXXX --jobs 3 --yata /path/to/yata
```

--yata は small_steps に対応した信頼するローカルの yata チェックアウト。指定すると実験後に表示される mirror/index.html で同じ時刻から聴ける。省略時は研究台帳だけを開き、後から yata の bench/genesis.mjs に steps-XXXX を渡してもよい。どちらも配信には反映しない。

## 変更範囲

- control は同じ入力を2回描画し、一致しなければ実験を失敗とする。
- seam は素材の切れ目でレベル差が min_jump_db 以上のとき、大きい側の10 msだけ部分音を0.5 dB下げる。前後が同一素材の連続区間なら見送る。素材履歴が足りない境界は unverified に数える。重複するフレームへの二重適用はしない。
- band は hz の下限以上、上限未満の部分音に限り、db に +0.5 または −0.5 を指定する。既定は 3300〜6500 Hz。正負を同じ元音で聴き比べる。

sieve.analyze の条件（設計上の総レベルが −60 dB 超、部分音の電力が全体の半分超）を満たすフレームのみを対象にする。振幅コードの0はそのまま、ほかは1〜255に制限。位相・周波数・残差・時間は固定。境界のレベル差は符号付きの設計値で、波形上の差や自然さの評価とは別。全案で基準のピークと RMS から決めたゲインを共有する。したがって配信時の音量調整と一致するとは限らない。

## 実験を足す

small_steps.json を外部へコピーして --plan で指定する。帯域・向き・境界の条件は各行で独立に選べる。1〜32件、--jobs は1〜8。既存の institute.py でも --plugin small_steps.py --studies small_steps.json が使える。独立した調査を混ぜる際は計画配列に他の method も書ける。

各研究の result.json にゲイン、描画コードと入出力の SHA-256、変更フレーム、素材境界と処理前後のレベル差を保存する。各文に base.koe と candidate.koe とそれぞれの WAV を残す。フレーム番号は0始まり。訓練文には適用しない。test 側を聴いて調整したら次の検証には新しい文を用意する。
