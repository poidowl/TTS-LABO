German timing and dynamics

Source: https://github.com/rhasspy/dataset-voice-kerstin/tree/f73127135cf80d6ef52aef6af58c49774f4fd625
CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/
Use the first 48 metadata.csv entries in file order. Fetch metadata.csv,
kerstin_align.jsonl and their audio/<id>.webm and verified/<id>.flac.
Run python3 /absolute/path/to/fit.py in that dataset root with numpy and
ffmpeg. The export matches timing.mjs below its comment. The FLAC is
only an offset reference for the supplied approximate phone times.
Use original WebM for RMS. Exclude weak matches, phones shorter than
30 ms, rare classes and stops. Median durations and within-phone level
changes are approximate and pooled over stress and context. The planner
blends them with existing German length, accent and phrase rules.
The IPA entries are hand-authored. No teacher pitch, recording,
neural model, training software or external dictionary runs on air.
