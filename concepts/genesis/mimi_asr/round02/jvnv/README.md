# JVNV held-out prompt panel

Use the public JVNV v1 nonverbal emotional speech corpus from Xin, Jiang, Takamichi, Saito, Aizawa and Saruwatari, 2023, https://arxiv.org/abs/2310.06072 , https://sites.google.com/site/shinnosuketakamichi/research-topics/jvnv_corpus . The corpus is licensed under CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/ . Keep audio, transcripts, and labels local.

Four additional prompts use the same four actors as the original JVNV panel. Before decoding, select regular prompt 01 for each of anger, disgust, fear and sadness. Each has one annotated nonverbal prefix, removed from audio at the annotated end rounded to the nearest sample, and removed from the corresponding text. Convert signed 24-bit audio to 16-bit by discarding the low eight bits, preserving 48 kHz mono. Open JTalk vanilla via pyopenjtalk-plus 0.4.1.post11 creates canonical phone references. These are not manual annotations of the actual delivery. Files 000 through 015 are in speaker-major order F1, F2, M1, M2, and within each speaker in the emotion order above. Reports must not regard the 16 takes as 16 independent texts or new actors.

Use a private working folder outside Git. Set script path to this directory. Run with Python 3.12 and pyopenjtalk-plus 0.4.1.post11. Preparation requires curl and range access to the official archive. The cache is a sparse file.

    umask 077
    python3 "$scripts/prepare.py"
    python3 "$scripts/label.py"
    python3 "$scripts/check.py" /path/to/previous/benchmark/workdir

Only the last step requires the prior benchmark working directory. It checks repeated prompts, disjointness from earlier sets, hashes, and format.
