// Blend only the direction near each nucleus. Never redistribute power across time.
export function clarify(phrase, a, centres, weight) {
  for (const { v, anchor, range } of centres) {
    const target = a.targets?.[v];
    if (!target) continue;
    const width = Math.min(3, range);
    for (let j = -width; j < width; j++) {
      const k = anchor + j,
        x = phrase[k];
      if (!x) continue;
      const amp = Math.hypot(...x);
      if (amp < 1e-5) continue;
      const w = weight * (0.5 + Math.cos((Math.PI * (j + 0.5)) / width) * 0.5);
      if (!w) continue;
      const y = x.map((u, i) => u * (1 - w) + target[i] * amp * w);
      const k1 = amp / Math.hypot(...y);
      phrase[k] = y.map((u) => u * k1);
    }
  }
}
