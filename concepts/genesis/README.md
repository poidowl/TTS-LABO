# Genesis 01 — Nukumi with full assistance

TTS-LABO is the audio section of Project Genesis, part of 文心局.

Can the presenter deliver a new script using speech gestures collected from other lines?
Start with every available aid. Keep the source of each choice inspectable.

## First run

LIVE cec867a. Each host collected 11,600 mora units across 59 consonant/vowel keys from 500 lines. Each rendered 20 held-out combinations with 358/358 mora matches. The two banks remain separate on their hosts. This measures lookup coverage. The sentences share templates and the query engine supplies reading, duration and pitch. Voice identity, naturalness and generalization to unrelated scripts remain open.

## Private playback

Python 3.10+, NumPy, Node 20+, local query service and the pinned private pilot pack required. Set NUKUMI_PRIVATE_VOICE_DIR outside this checkout. Keep both maxi-v1-0 and maxi-v1-1 directories under that root on the same host. Only move private files over the private LAN. Keep all outputs local and observe source terms and credits.

    python3 -B concepts/genesis/check.py
    echo '今夜の一曲は、だれのリクエストかな？' | python3 -B concepts/genesis/say.py

The smoke test uses simulated records and the pilot. The second command checks all 1,000 records, queries the reading and prosody, selects FS01 spans, fills uncovered moras with the pilot, then renders with Sparkless. It writes voice.koe, voice.wav and trace.json in a fresh genesis-* directory under the private root. Source IDs are zero-based. Source and output intervals are half-open 10 ms frame ranges. Unselected spans retain the pilot output. The voice service supplies no target waveform during playback.

## 創声記（1）マキシ補助輪ぬくみ

文心局のプロジェクト「Genesis」。その音響セクションを担うのが TTS-LABO。最初の研究対象は、局アナのぬくみ。

初見の台本を、別の台詞から集めた発声でどこまで喋れるか。読み、長さ、音程は外部の音声合成エンジンに頼る。選んだ発声の出所を手元に記録する。

最初の両機合計は1,000文、23,200モーラ分。各機で別々に試した計40文は定型句の組み替え。716モーラすべてに候補があった。聴感の満点は未確認。統合版の次の試験では、素材と文型を共有しない生放送の台詞を使う。
