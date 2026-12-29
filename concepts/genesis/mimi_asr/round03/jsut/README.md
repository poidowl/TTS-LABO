# JSUT extension, Japanese open-phone ASR

Use only in accordance with [JSUT ver. 1.1](https://sites.google.com/site/shinnosuketakamichi/publication/jsut) by Sonobe, Takamichi and Saruwatari [2017](https://arxiv.org/abs/1711.00354), and [jsut-label](https://github.com/sarulab-speech/jsut-label/tree/1978271ca6212e1ea742da8f149160f5679e8971) by Koriyama and Takamichi. JSUT permits local noncommercial research, including noncommercial research in commercial organizations. Review the corpus terms separately before commercial use or redistribution. The BASIC5000 texts have several source licenses including CC BY-SA 3.0, CC BY 2.0 and CC BY-SA 4.0. No recordings, prompts or annotations are included in this procedure.

Supply a private input directory containing BASIC5000_0001 through BASIC5000_0582 WAV and LAB file pairs, plus transcript_utf8.txt. The WAVs are 48 kHz mono 16-bit PCM from basic5000/wav of jsut_ver1.1.zip. LAB files are from labels/basic5000 of the pinned repository. Phone labels use the manually annotated pronunciations. Julius-estimated boundaries are converted from 100 ns to sample offsets by flooring. Use Python 3.12, NumPy and SciPy with the [Genesis ASR branch](https://github.com/poidowl/Genesis/tree/b984fbac326c78f99aab1c5121242cbbdf75af8d/mimi). Use a private, fresh output location outside Git, never run Python with optimization enabled.

    umask 077
    export PYTHONPATH=/absolute/path/to/Genesis/mimi
    python3 prepare.py /private/source /private/output

- training/480.jsonl contains 0013–0036, 0061–0156, then 0223–0582. Use the first 120 rows for the original bank, or the first 240 for a smaller ablation.
- test/wavs/000.wav through 023.wav and test/phones.json map to 0199–0222 in order. The earlier test and development utterances remain excluded. Keep the transcript and test references out of model fitting or recognition. The copied transcript_utf8.txt is the full corpus text for offline scoring only.
- Supply an optional final argument with the initial 120-row manifest if original WAVs still resolve to the same absolute paths. The script checks equality including the resolved path.
- Checks address exact audio hashes, normalized transcript identity, folded phone sequences and the same 10 ms envelope thresholds used by MIMI across training and the 102 withheld JSUT clips. The latter check uses a KD-tree to accelerate exact proximity tests. Such checks do not exclude all possible near-duplicates or neural pretraining overlap. All speakers here are the same JSUT reader, so the split measures new text, not unseen speakers.
