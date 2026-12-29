# Four-speaker Japanese evaluation

The [JVNV corpus](https://sites.google.com/site/shinnosuketakamichi/research-topics/jvnv_corpus) contains human recordings of acted emotional speech. Detai Xin, Junfeng Jiang, Shinnosuke Takamichi, Yuki Saito, Akiko Aizawa and Hiroshi Saruwatari describe it in [JVNV, 2023](https://arxiv.org/abs/2310.06072). The [official v1 archive](https://ss-takashi.sakura.ne.jp/corpus/jvnv/jvnv_ver1.zip) is licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Keep the corpus, excerpts and generated references local to this experiment.

## Reproduce in a private directory

Use Python 3.12, curl and a separate environment for the reference generator. Start in an empty work directory outside the source tree. Replace the script path below with the directory containing the three Python files.

```sh
scripts=/absolute/path/to/scripts
python3 -m venv .venv
.venv/bin/python -m pip install pyopenjtalk-plus==0.4.1.post11
.venv/bin/python "$scripts/prepare.py"
.venv/bin/python "$scripts/label.py"
```

The preparation script calls rangeread.py for HTTPS range requests. It caches the archive index and the selected data in a sparse file named jvnv-v1.partial.zip. The apparent size is 1.78 GB, with about 10 MB downloaded. ZIP member CRCs are checked on extraction. Later runs can use the cache offline. All outputs go into the current directory.

## Selection and transformations

Selection was fixed before reading the prompts and running the decoder. Each of F1, F2, M1 and M2 contributes the first eligible regular-session clip in happy and then surprise, ordered by numeric ID. An eligible prompt begins with its designated nonverbal phrase, contains that phrase once, has audio and has exactly one marked NV interval. This yields two shared prompts across four speakers, eight clips and 53.015 seconds. Treat the set as a small diagnostic for speaker variation. The prompts repeat, the performances are emotional, and the set cannot estimate performance on general conversational speech.

The script removes audio up to the official NV end time, rounded to the nearest sample, and removes the corresponding prefix and punctuation from the reference. No annotated NV interval remains. Timing uncertainty or unmarked expressive sounds may still affect the score. Conversion keeps 48 kHz mono and discards the low eight bits of each signed 24-bit sample. There is no normalization.

- `wavs/000.wav` through `wavs/007.wav` are the sole decoder inputs.
- `references.json` holds official transcripts, trimmed text, original file names, cut times and SHA-256 digests.
- `phones.json` holds canonical text-derived phones keyed by WAV file name. Open JTalk uses the vanilla rule-based frontend without learned corrections. Silence and pauses are removed and devoiced I/U are folded into i/u. These are expected readings. Individual pronunciations were not manually aligned.

Keep references separate from decoding. Freeze the decoder before scoring. The reference generator and its dependencies are only for preparing this evaluation.
