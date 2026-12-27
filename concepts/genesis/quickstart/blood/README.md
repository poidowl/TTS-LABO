# bgenesis — Native Blood (`v0.0.23`) Engine & Exhaustive Bounded Model Checker

Zero-GC, zero-unsafe, zero-C-FFI native companion engine for Genesis (`2.8.2-operators`).

- **Note:** The default Genesis front door (`node genesis.mjs say`) runs on **Node.js 20+ only** without requiring Blood.
- **`bgenesis`** unlocks Blood's full systems potential against the exact same `GVOX` single-QR voice genome (`presets/orphan.gvox.txt`, `2,933 B`) and `GBC v2` differentiable bytecode format:
  - `src/math_dsp.blood` — `Xoshiro128**`, `fft256`, `ifft960`, PCM16 WAV codec, vowel-free `gvox1:` + RFC-1951 inflate
  - `src/sparkless.blood` — zero-allocation (`@budget(max_heap_allocs: 0)`) `Sparkless v2` decoder & `FS01` (132 B/10ms) vocal compiler
  - `src/gvox.blood` — native `GVOX v1` eigen-tensor reconstructor & privacy auditor (`<= 2,953 B`)
  - `src/japanese.blood` — pure-Blood Japanese normalizer, mora resolver, Tokyo devoicing guard (`apply_tokyo_devoicing_on_segs`) & `U/A/P` trajectory planner
  - `src/bytecode_forge.blood` — zero-allocation `GBC v2` register VM + closed-loop 75-step ODE forward-mode dual sensitivity + 2D Armijo line search + strict `Z^4` dimensional unit checker + concurrent multi-island discovery (`std.tasks.run_workers`) + `genesis.lawbook.v1` decompiler
  - `src/vocal_forge.blood` — native `vocal_operators` `GBC v2` multi-island forge with analytical dual gradients & Armijo line search verified against real 48 kHz `FS01 + Sparkless` synthesis
  - `src/inverse.blood` — pure-Blood RIFF/WAVE decoder (PCM16/Float32, mono/stereo, resample to 48 kHz) & blind `Phi^-1` `VesselOp` extractor
  - `src/formal_verify.blood` — production-connected exhaustive bounded model checker (finite-domain Kripke BFS safety + iterative Tarjan bottom-SCC livelock liveness + fail-first mutation gate) directly executing `japanese.blood`, `sparkless.blood`, `bytecode_forge.blood`, and `vocal_forge.blood` across 5 Genesis invariants

## Commands

```sh
blood test
blood check
blood lint
blood build --release -o ../../../../out/bgenesis
../../../../out/bgenesis verify
../../../../out/bgenesis discover --domain coupled_oscillator
../../../../out/bgenesis discover --domain vocal_operators
../../../../out/bgenesis invert input.wav --name my_voice --out out/my.vessel.json --json
```
