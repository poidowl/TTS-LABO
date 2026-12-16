# FS01 · Independent sinusoidal coding

[日本語](#日本語) · [Residual timing experiment / 残差と実効次元](timing.md)

Can a decoder preserve short changes in speech without a pitch track or a voiced/unvoiced switch? FS01 uses ten independent oscillators and twelve residual bands. It shares the KOE1 byte budget but has its own magic and layout. This is an experimental waveform analysis and synthesis codec. Text-to-speech and speaker transfer remain separate work.

## Run

From this directory with Python 3.10+ and a 48 kHz mono PCM16 or floating-point WAV, use distinct input and output paths.

    python3 -m pip install numpy scipy
    python3 -m unittest -v test_fs01
    python3 free.py encode input.wav voice.fs
    python3 free.py decode voice.fs output.wav

The tests synthesize their own signals. Decoding requires only the FS01 stream and the software. The WAV writer attenuates peaks above 0.9 before PCM16 conversion.

## Representation

All integers are unsigned, little-endian. The 16-byte header contains ASCII FS01, the sample rate (48000), original sample count and row count as three 32-bit integers. Each 480-sample hop contributes one 52-byte row, including a partial last hop. Payload rate is 41.6 kbit/s.

| Row offset | Data |
| --- | --- |
| 0–39 | Ten consecutive 4-byte records. Frequency in quarter Hz (u16), magnitude (u8), phase at window centre in 1/256 turns (u8). |
| 40–51 | Twelve residual RMS levels (u8 each), in ascending frequency order. |

Magnitude and RMS code zero mean silence. Other codes q decode to 10^((q − 210)/40). Band edge i is 400 × 30^(i/12) − 200 Hz for i from 0 to 12. Each band includes its lower edge and excludes its upper edge.

The encoder centres a periodic 20 ms Hann window on each row. It repeatedly finds the strongest remaining FFT peak in bins 3–399 of a 2048-point transform, refines the frequency by parabolic interpolation of log magnitude, then subtracts the quantized sinusoid. The final residual contributes band energies only. Component order follows extraction order and can change across rows.

The decoder overlaps Hann-weighted tones and square-root-Hann-weighted random-phase residuals. The reference uses NumPy default_rng seeded with 108 once per stream. No waveform snippets, trained weights, F0 field or periodicity gate are required. The specific contributions of frequency freedom, phase and overlap to perceived quality remain open.

## 日本語

基音の推定が一瞬外れても、他の振動まで一緒に消えないようにできるか。FS01 はこの問いを試す独立した研究形式。従来の KOE1 と同じ10 msあたり52バイトで、互換性はない。上の手順で手元の音声を往復できる。

- 40バイトで10本の周波数・振幅・位相を記録。基音の整数倍に限定しない。
- 残り12バイトには、10本を引いた後の成分を帯域別の強さで記録。
- 20 msの窓を10 msずつずらして重ねる。隣の行との対応や、同じ振動の追跡情報は記録しない。

手元の4文×5スタイルでは、2.6 kHz以下の正規化振幅包絡の平均絶対誤差が、従来のKOE1＋LINE DANCEで0.1153、連続音程追跡版で0.1152、FS01で0.0277だった。各波形を低域通過後に全体のRMSで正規化し、10 ms Hann窓のRMSを1 msごとに比較した。20本とも同じ方向の差が出た。音源と個別の測定データは収録していないため、同じ標本での再集計はできない。

位相や合成方法も同時に変わっている。基音欄を外したこと単独の効果、聴感上の優位、未知話者への一般化は未確認。次の比較では、周波数を整数倍に制限した側でも振幅と位相を再推定する。
