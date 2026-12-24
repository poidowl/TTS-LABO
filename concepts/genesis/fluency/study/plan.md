# Test specified before looking at fluency scores

Question: does the rate of change of acoustic effective dimension carry information
about perceived fluency beyond the pace, quiet intervals and level of a reading?
This is an observational prediction test. No causal or local listening label
is available. The final application in Japanese TTS is separate.

* Use the official train/test split of OpenSLR 101. Verify speaker disjointness.
  Predict only the sentence fluency field, never using other rating fields.
  Count words and letters from prompt text. Keep all readable recordings,
  using training medians for missing measurements.
* Use Genesis's 24-band, 30 ms Hann, 10 ms grid. D is the participation
  ratio of 12 consecutive unit spectral displacements. Primary lag is 30 ms.
  Record signed centered velocity, acceleration (second difference) and
  acceleration of the change (third difference). Never bridge missing D.
* Primary test: change in held-out MAE when adding acceleration summaries
  (RMS, absolute 90th percentile, positive versus negative asymmetry)
  to timing/energy + spectral flux + D + velocity. Fixed ridge, train-set
  standardization, penalty 10, no tuning. Report 95% paired speaker bootstrap
  interval with models fixed, lower error preferred. Also report a cheap
  timing-only reference, raw correlation, Pearson prediction correlation,
  third differences and the 10/60 ms variants as secondary diagnostics.
* Inspect the same speaker's better and worse readings, check for dependence
  on long quiet intervals, and test sensitivity to the temporal order of D.
  Keep these exploratory and distinguish them from the primary comparison.
* Compare the previous three Genesis takes on a shared time grid without
  assigning these human fluency labels to synthetic speech.
