set -eu
S=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
umask 077
for part in "$@"; do
    PYTHONPATH="$PYTHONPATH:$A/libs" python3 "$S/ctc.py" "$A" "$part/wavs" "$part-ctc.json"
    python3 "$S/rival/transcribe.py" "$part/wavs" "$part-whisper.json" --model "$W"
    python3 "$S/rival/validate.py" "$part/wavs" "$part-whisper.json"
done
