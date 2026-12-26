# bgenesis — Native Blood (`v0.0.23`) Engine & Formal Verifier

Zero-GC, zero-unsafe, zero-C-FFI native companion engine for Genesis (`2.7.0-operators`).

- **Note:** The default Genesis front door (`node genesis.mjs say`) runs on **Node.js 20+ only** without requiring Blood.
- **`bgenesis`** unlocks Blood's full systems potential against the exact same `GVOX` single-QR voice genome (`presets/orphan.gvox.txt`, `2,933 B`) and `GBC v1` bytecode format:
  - `src/math_dsp.blood` — `Xoshiro128**`, `fft256`, `ifft960`, PCM16 WAV codec, vowel-free `gvox1:` + RFC-1951 inflate
  - `src/sparkless.blood` — zero-allocation (`@budget(max_heap_allocs: 0)`) `Sparkless v2` decoder & `FS01` (132 B/10ms) vocal compiler
  - `src/gvox.blood` — native `GVOX v1` eigen-tensor reconstructor & privacy auditor (`<= 2,953 B`)
  - `src/japanese.blood` — pure-Blood Japanese normalizer, mora resolver, Tokyo devoicing guard & `U/A/P` trajectory planner
  - `src/bytecode_forge.blood` — zero-allocation `GBC v1` register VM + concurrent multi-island discovery (`std.tasks.run_workers`) + `genesis.lawbook.v1` decompiler
  - `src/formal_verify.blood` — exhaustive BFS + iterative Tarjan SCC verifier & fail-first mutation gate (3 Genesis invariants)

## Commands

```sh
blood test
blood check
blood lint
blood build -o ../../../../out/bgenesis
```
