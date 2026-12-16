// Broad compensation for smearing by filterbank interpolation.
// Tilt local contrast while retaining the total desired power.
export function sharpen(z, exponent = 0, radius = 5) {
  if (!exponent) return z;
  const s = new Float64Array(z.length + 1);
  for (let i = 0; i < z.length; i++) s[i + 1] = s[i] + z[i];
  let t = 0;
  for (let i = 1; i < z.length; i++) {
    const w = Math.max(2, Math.round(radius * (1 + i * 0.012))),
      a = Math.max(1, i - w),
      b = Math.min(z.length, i + w + 1);
    z[i] *= Math.pow(
      (z[i] + 1e-13) / ((s[b] - s[a]) / (b - a) + 1e-13),
      exponent,
    );
    t += z[i];
  }
  const scale = s[z.length] / Math.max(1e-14, t);
  for (let i = 1; i < z.length; i++) z[i] *= scale;
  return z;
}
