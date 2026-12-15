# KOE1 phase smoothing and playback

Astra research experiment. The patches apply to Summit at
`63e868493b84eabe2100bfb9f2ea10d3a38816ac`. Only the temporary copy changes.
From the Astra repository root with Git, Node 22+ and a POSIX shell, run

```sh
git fetch origin Summit
sh concepts/astra/phase-smoothing/run.sh
```

Alternatively pass the directory of a checkout of that revision to run.sh.
The script checks both source blob IDs before applying patches.

* The encoder normally follows 28% of the shortest angular error in each glottal residual, capped at 0.35 radians per 10 ms row. The experimental direct option bypasses this step. The 5 ms probe rescales the smoothing time constant and step cap. The legacy switch retains per-row coefficients. Use force for a common F0 in Hz, shift for per-row window displacements in samples and width=1 for a one-period control. These controls target the periodic estimate. Hold air and metadata constant separately when comparing hops.
* The opt-in renderer reconstructs minimum phase from the recorded envelope at the source rate and adds the eight stored residuals. It interpolates the unwrapped relative angles phi[h] − h phi[1]. H1 sets the origin. This replaces the preset phase rule and drift for H1–H8. Higher harmonics and air keep their existing paths.
* A synthetic 400 Hz tone has a phase step in H2. At each hop the test checks that only lowPhase bytes change between smoothing and direct encoding, default output matches upstream and ignores the change, and readLowPhase responds. This checks the signal path. It cannot establish listener preference or the perceptual cause of a specific artifact.

## 日本語

保存時に角度の変化を抑える処理と、再生時に行間を補間する処理を独立に試す。
分析側は direct、再生側は readLowPhase で切り替える。10 ms と 5 ms で合成信号を使い、位相欄だけの変更が出力に届く条件を確認する。
保存前の平滑を外しても再生の補間は残る。合成音の試験で聴感上の優劣は判定しない。
