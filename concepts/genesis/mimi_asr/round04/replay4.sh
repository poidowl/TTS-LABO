#!/bin/sh
# Start from a completed R3 local replay. See README.md for setup.
set -eu
umask 077
S=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
: "${R3:?absolute path of replay root}" "${KIT:?absolute path of R3 kit}" "${CV:?absolute path of CV22 tar/TSV folder}"
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
export PYTHONPATH="$KIT:$KIT/cv22${PYTHONPATH:+:$PYTHONPATH}"
mkdir "$R3/acc4"
cd "$R3/acc4"
export TMPDIR="$PWD"
mkdir preds
python3 "$S/prepare.py" "$R3" "$R3/accuracy4-fresh" "$CV"
for f in cv_train.tar cvtrain.tsv cvtest.tsv; do ln -s "$CV/$f" "$f"; done
python3 "$S/extra.py"
python3 "$S/build_extra.py"
python3 "$S/fit.py"
python3 "$S/loop4.py" motion second log power
python3 "$S/loop4.py" large
python3 "$S/tune.py" same
python3 "$S/tune.py" new
python3 "$S/run4.py"
if [ -n "${A:-}" ]; then
    python3 "$KIT/ctc.py" "$A" ../accuracy4-fresh/cv4/wavs cv4-ctc.json
    if [ -n "${W:-}" ]; then
        python3 "$KIT/rival/transcribe.py" ../accuracy4-fresh/cv4/wavs cv4-whisper.json --model "$W"
        python3 "$KIT/rival/validate.py" ../accuracy4-fresh/cv4/wavs cv4-whisper.json
    fi
fi
python3 "$S/summary.py"
python3 "$S/matches.py"
python3 "$S/confirm4.py" "$CV"
python3 "$S/evaluate_hits.py" cv5 cv4 j3 cv3 v3
python3 "$S/score_hits.py"
python3 "$S/listen4.py" --check
