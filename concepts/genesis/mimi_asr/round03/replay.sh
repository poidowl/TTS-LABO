#!/bin/sh
# Environment variables described in REPLAY.md. Create the work area only once.
set -eu
umask 077
S=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
: "${J:?JSUT source}" "${X:?new work area}" "${CV:?prepared CV22}" "${M:?prepared JVNV panel 1}" "${V2:?prepared JVNV panel 2}" "${V3:?prepared JVNV panel 3}" "${A:?HuBERT}" "${W:?Whisper}" "${ANTHY:?extracted Anthy root}"
export A W
export PYTHONPATH="$S${PYTHONPATH:+:$PYTHONPATH}" OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 PYTHONDONTWRITEBYTECODE=1
export LD_LIBRARY_PATH="$ANTHY/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
python3 -c 'import sys; sys.exit(0 if __debug__ else "Do not use -O")'
mkdir "$X"
cd "$X"
python3 "$S/split.py" "$J" .
python3 "$S/jsut/prepare.py" "$J" extended training/120.jsonl
ln -s extended/training/480.jsonl s480
ln -s extended/test j3
ln -s "$CV/train" cvtrain
ln -s "$CV/test" cv3
ln -s "$M" multi
ln -s "$V2" v2
ln -s "$V3" v3
python3 "$S/future.py" "$J"
ln -s new1 j2
(cd v2 && python3 "$S/jvnv2/check.py" "$X")
(cd v3 && python3 "$S/jvnv/check.py" "$X" "$V2" "$X/extended/training/480.jsonl")
(cd "$CV" && python3 "$S/cv22/verify.py" "$X/extended/training/480.jsonl" "$X"/j3/phones.json "$X"/j2/phones.json "$X"/v3/phones.json "$X"/v2/phones.json)
python3 "$S/controls.py" controls/wavs
python3 "$S/features.py" s480 cvtrain dev multi
python3 "$S/core.py"
python3 "$S/heavy.py" power classic log motion solopower >heavy.log
python3 "$S/mixtures.py" power classic motion log >mix.log
python3 "$S/pass2.py" >pass2.log
python3 "$S/noise.py"
python3 "$S/features.py" j3 cv3 v3 j2 v2 controls noise
python3 "$S/race.py" base120,base480,solopower,power,motion,mix-motion,mix-second,mix-power,mix-log j3 cv3 v3 j2 v2 controls
python3 "$S/race.py" base120,mix-log,mix-power,mix-motion noise
python3 "$S/stock.py" j3 cv3 v3 j2 v2 controls noise
sh "$S/rival.sh" j3 cv3 v3 j2 v2 noise
python3 "$S/tally.py" "$ANTHY" j3 cv3 v3 j2 v2 controls noise >complete.log
python3 "$S/summarize.py"
python3 "$S/check.py"
diff -u "$S/results/totals.csv" totals.csv
diff -u "$S/results/scores.csv" scores.csv
