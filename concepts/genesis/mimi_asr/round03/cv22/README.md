# CV22 Japanese panel for ASR comparison

Use [Mozilla Common Voice Corpus 22.0](https://commonvoice.mozilla.org/), Japanese, distributed as CC0-1.0 on [fsicoli/common_voice_22_0](https://huggingface.co/datasets/fsicoli/common_voice_22_0/tree/ae911de250fe9375d08e2daa2105b671d659d446). This experiment stores clips, IDs, transcripts and references only in a local private workspace. Do not use the archive to identify people. Client IDs are the available proxy for distinct speakers. Identity overlap across unrelated corpora cannot be ruled out.

In an empty private directory outside Git, with Python 3.12, PyAV 16.0.1 and pyopenjtalk-plus 0.4.1.post11 plus its Open JTalk dictionary installed, and curl and sha256sum available, run the following. Assign S to the absolute path containing these scripts. Use less than 1 GB of audio and source data. Only the fetch step requires internet access.

    umask 077
    sh "$S/get.sh" >local.sha256
    sha256sum -c "$S/hashes.txt"
    python3 "$S/prep.py"
    python3 "$S/verify.py"

Use the canonical split metadata. Select the test panel first, then training. Within each split, order client IDs and clips separately by SHA-256 of "mimi-asr-03|" concatenated with the original string. Keep Japanese-script text with basic punctuation and 7–40 code points inclusive, at least two upvotes, no downvotes and phones in the supported Japanese inventory. Exclude repeated sentences and repeated phone sequences. In order, take 12 eligible test clients with two clips each, then 100 train clients with six each. Each split interleaves each client's first clip before the second from any client. The numerical filename modulo the panel's speaker count indexes the anonymized client within the split. Only WAV and anonymous clip indices enter acoustic decoding.

Decode MP3 with PyAV and resample to 16 kHz, mono signed 16-bit PCM, without cutting or normalization. Use the entire submitted sentence in references.json. Canonicalized readings in phones.json come from the vanilla rule-based Open JTalk frontend with optional learned corrections disabled. Devoiced vowels are folded into their voiced counterpart, pauses are excluded. These readings contain no per-phone timing and may differ from the recorded delivery. Voted text, script character filters, and the need for repeated clients restrict representativeness. No claim of independent underlying human identity beyond corpus client IDs or of exclusion from third-party pretraining.

The optional positional arguments to verify.py can be previous phones.json mappings or MIMI timed references in JSONL. The script rejects exact full phone sequence overlap after folding. The test and training clip hashes are independently checked. The initial split also rejects identical raw PCM.
