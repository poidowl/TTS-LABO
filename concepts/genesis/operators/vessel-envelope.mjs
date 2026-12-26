// VesselOp's additive spectral coordinates (operators 2f6c6de), with
// dilation fixed at one and no constant gain. No pitch or noise controls.
import { DC_CORNER_HZ, N_ENV, sampleBinHz, tiltBasisPos } from "./algebra.mjs";

const omega = 2 * Math.PI / Math.log(100); // one turn per two decades

// Order shared by the fit and playback: dAlpha, cavityCos[4], cavitySin[4].
export function basis(hz) {
  if (!Number.isFinite(hz) || hz < 0) throw RangeError("Invalid spectral frequency");
  const f = hz === 0 ? DC_CORNER_HZ : hz;
  const logF = Math.log(Math.max(1e-9, f) / 1000);
  const row = [tiltBasisPos(f)];
  for (let m = 1; m <= 4; m++) {
    const phase = m * omega * logF;
    row[m] = Math.cos(phase);
    row[4 + m] = Math.sin(phase);
  }
  return row;
}

const grid = Array.from({ length: N_ENV }, (_, k) => basis(sampleBinHz(k)));

export function envelope129(coeffs) {
  if (coeffs?.length !== 9) throw RangeError("Expected nine spectral coefficients");
  for (let j = 0; j < 9; j++) {
    if (!Number.isFinite(coeffs[j])) throw TypeError("Invalid spectral coefficient");
  }
  return Float64Array.from(grid, row => {
    let db = coeffs[0] * row[0];
    // Accumulate each cosine/sine pair in the same order as frameOpAt.
    for (let m = 1; m <= 4; m++) {
      db += coeffs[m] * row[m];
      db += coeffs[4 + m] * row[4 + m];
    }
    if (!Number.isFinite(db)) throw RangeError("Spectral response overflow");
    return db;
  });
}
