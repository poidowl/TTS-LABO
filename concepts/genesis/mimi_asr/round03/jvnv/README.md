# JVNV third-round panel

Source is the [JVNV v1 emotional speech corpus](https://sites.google.com/site/shinnosuketakamichi/research-topics/jvnv_corpus) by Xin, Jiang, Takamichi, Saito, Aizawa and Saruwatari, [2023](https://arxiv.org/abs/2310.06072), licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Audio, transcripts and labels remain local. Only preparation scripts accompany this note.

## Fixed selection

The four actors are the same F1, F2, M1 and M2 as in the previous panels. They speak six distinct new prompts in this order for each actor.

| Emotion | Regular prompt |
|---|---|
| anger | 02 |
| disgust | 02 |
| fear | 02 |
| happy | 04 |
| sad | 02 |
| surprise | 02 |

Each is the first remaining regular prompt in its category eligible for all four speakers after excluding the first two panels. Eligibility requires the nonverbal phrase to appear exactly once as the initial text, a matching WAV and a single labeled nonverbal interval. The script checks the expected prompt IDs on download. All 24 takes are for testing only. The repeated texts are six prompts, not 24 independent scripts. JVNV metadata provides no actor crosswalk to JVS. Separate corpus speaker labels alone cannot establish different people.

For each file, remove audio through the annotated end of the nonverbal interval rounded to a sample, remove the matching prefix and leading punctuation from the transcript, and convert 48 kHz mono signed 24-bit PCM to 16-bit PCM by discarding the low eight bits. Use Open JTalk vanilla via pyopenjtalk-plus 0.4.1.post11 for the remaining text, folding I/U and removing silence and pause symbols. The canonical phones may differ from the actual performance.

## Local reproduction

Start in a fresh private directory outside Git, with Python 3.12, curl, pyopenjtalk-plus 0.4.1.post11 and HTTP byte-range access to the official ZIP. Set scripts to the absolute path to this directory of source files. The working directory will contain a sparse archive cache, wavs, references.json and phones.json.

    umask 077
    python3 "$scripts/prepare.py"
    python3 "$scripts/label.py"
    python3 "$scripts/check.py" /first/benchmark/workdir /second/jvnv/dir

Only the last command needs earlier outputs. It checks archive member identities by recorded names, uniqueness of source and output hashes, output integrity, prompt disjointness and training overlap. The first argument points to the work directory containing multi, dev, fresh, confirm and training. The second directory contains the previous 16-take panel's references.json and phones.json. Optionally append the path of a new MIMI training manifest to check it instead of the first 120 training records. The check uses assertions, so keep Python optimization disabled.

The expected total is 1,844 reference phones, 178.3627 seconds, 461 phones per actor and 88, 55, 64, 118, 80, 56 phones per prompt respectively.
