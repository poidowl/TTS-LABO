set -eu
BASE='https://huggingface.co/datasets/fsicoli/common_voice_22_0/resolve/ae911de250fe9375d08e2daa2105b671d659d446'
curl -sfSL --retry 2 --max-time 45 "$BASE/transcript/ja/clip_durations.tsv" -o durations.tsv &
for i in train test; do
 curl -sfSL --retry 2 --max-time 50 "$BASE/transcript/ja/$i.tsv" -o cv$i.tsv &
 curl -sfSL --retry 1 --max-time 170 "$BASE/audio/ja/$i/ja_${i}_0.tar" -o cv_$i.tar &
done
wait
sha256sum cv_*.tar cv*.tsv durations.tsv
