# Genesis | Estimating a voice profile against a source-language reference

The question is whether a broad spectral difference survives a change of text and
language after measurement on audio. The code separates control of timing and
phone inventory from a compact acoustic transformation. The transformation can
still carry an accent, microphone or room response.

## Method

1. Assign a source language to each set of labelled recordings. For each
   occurrence sample the power envelope and aperiodicity at seven phases
   (0.05 to 0.95, step 0.15). The input is mono PCM16 at 24 kHz. The
   optional Python analyzer uses WORLD for envelope and aperiodicity,
   with a 5 ms observation grid. It rejects clipped or weak local windows.
   A vowel token of at least 50 ms can contribute one median register estimate
   after the voiced-support and stability tests in [aligned.py](aligned.py).
   The stored register is the median of qualifying token medians.
   For each label the fitter takes coordinate medians over tokens,
   renormalizes mean linear spectral power to one per phase and
   floors the resulting log power at −80 dB.
2. Use corresponding vowels in a reference for that source language. The
   default reference is an analytic inventory. The paired experiment instead
   analyzes a neutral rendering of the same events. Its register is set to
   220 Hz before applying the language contour. If measured medians are h
   for the observation and b for this control, the estimate is 220 h / b.
   Render the neutral plan a second time at that estimate. Use the result as
   the spectral control. The register and spectral controls have separate
   roles. The paired experiment requires a corresponding plan and timing.
3. For each vowel and phases 0.35, 0.50 and 0.65, take observed minus
   reference log power in 129 bins spaced 93.75 Hz apart. The six values
   retained are the following linear-frequency cosine coefficients, with
   no constant term. A constant dB offset thus cancels. Keep five separate
   differences of aperiodicity amplitude at 0, 3, 6, 9 and 12 kHz.

   ```
   basis(k,j) = cos(pi k (j + 1/2) / 129),  k = 1..6, j = 0..128
   c[k] = (2/129) sum_j (observed[j] - reference[j]) basis(k,j)
   ```

4. Take coordinate medians over phases, then English stress variants of
   the same vowel, vowel classes, and finally languages if multiple sets
   from the same speaker are available. Require three matched classes per
   language. Preserve unknown register as null. For a mixed fit, take the
   median of known estimates. Limit each c to ±6 dB and each amplitude
   difference to ±0.25. These are engineering choices. The audit lists
   matched vowels, missing controls, dispersion and bound hits separately.
5. Construct a new plan from the target language alone. At each non-rest
   row with lowest-band aperiodicity q, set w = clip((1-q)/0.9, 0, 1).
   Add w times the reconstructed cosine sum, limited before weighting to
   ±9 dB, and w times the amplitude offsets, limiting final amplitudes to
   [0,1]. Scale the planned frequency by register / 220, or use unity for
   unknown register. Reject values outside 70–850 Hz. Retain all event
   spans, rests, stress decisions and planned RMS levels. The existing FS01
   132-byte encoder and connected Sparkless renderer produce mono PCM16
   at 48 kHz. This changes voiced spectral balance. It does not carry
   source words, durations, sampled pitch tracks or per-phone templates.

## Controlled check

[study.mjs](study.mjs) synthesizes two artificial voices, each with one
greeting per source language. Each four-by-four matrix uses one source at
a time. The analyzer reads PCM and the public event grid. It never reads
the generating coefficients from the trace. A different farewell in the
destination language is rendered from the planted profile as the comparison
target. The same planner and renderer generate all conditions. This favors
the experiment and constrains what it demonstrates. A projects an
analytic curve into the six coefficients. B sets coefficients directly.
Both voices are in the model family.

[bands.py](bands.py) compares final PCM at identical times. It uses 40 ms
Hann windows every 10 ms where target mean square exceeds 1e-5, a 1920-point
DFT and 18 non-overlapping bands. Edges are 25 Hz times round(5 × 2^(i/3))
for i = 0 through 18. Each window's band powers are divided by their sum
with a 1e-20 denominator floor and floored at 1e-6 before converting to dB.
The error for a window is the mean absolute band difference. The tail is
the mean over the largest ceil(N/10) window errors in that condition.
Each route contributes one mean and one tail value, regardless of length.

| Voice | Directions | Register only | + colour | + colour and aperiodicity | Sign-reversed colour with aperiodicity |
|---|---|---:|---:|---:|---:|
| A, 196 Hz | 12 cross-language | 1.08473 | 0.50603 | 0.50656 | 1.86951 |
| B, 252 Hz | 12 cross-language | 0.72899 | 0.50331 | 0.49129 | 1.06336 |
| A | 4 within-language | 1.08076 | 0.50151 | 0.50238 | 1.87371 |
| B | 4 within-language | 0.72911 | 0.50192 | 0.49005 | 1.06746 |

All entries are dB. Cross-language mean tail errors for the register-only
and full conditions are 1.83293 and 1.14162 for A, 1.35184 and 1.03458 for B.
All 24 cross-language routes improve on the register-only control in both
mean and tail. Aperiodicity adds a small regression in 8 of 12 A routes
compared to colour alone, and improves all 12 B routes. In A, the Catalan
six-coefficient RMSE rose from 0.0439 to 0.0713 dB when the second control
was added. The effect of matching pitch is not uniformly beneficial.

## Falsification and limits

- A channel that adds the first cosine mode to every source vowel produces
  the same coefficient change as a speaker with that mode. The test injects
  +2 dB and observes +2 dB. Matched recording chains matter.
- Substitution of the Japanese and English legacy tables without matched
  controls uses the analytic baseline. The paired results cannot be
  attributed to a single old table.
- The same two sentences per language are used across both fixtures.
  There is no random population sample, natural recording or listening
  trial. Do not infer speaker recognition, fluent reading or listener
  preference. One unprompted Whisper base development check misread
  Spanish and Catalan words even with the planted profile.
- A stronger study would fit and test on disjoint recordings of permitted
  bilingual speakers, swap microphones, compare the wrong speaker, and
  collect blinded identity and intelligibility judgments independently.

See [README.md](README.md) for reproduction. The two report files contain
all directions and separate coefficient, aperiodicity, mean and tail errors.
The procedure extends [the prior TTS-LABO disclosure, items 10–12](https://github.com/poidowl/TTS-LABO/blob/7fe6439be250c701535fc511157da82d2a5af7ab/DEFENSIVE_PUBLICATION.md#L243-L288).
Earlier cross-language adaptation includes [Wu et al., 2008](https://doi.org/10.21437/ISCSLP.2008-3) and
[Zhang et al., 2019](https://doi.org/10.21437/Interspeech.2019-2668).
