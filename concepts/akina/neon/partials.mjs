// Independent 48 kHz control, using AKINA's 52-byte FS01 dialect.
// Use the stock decoder throughout. Sparkless estimates a fundamental to
// modulate the residual, so removing the atoms would change another channel.
import {
  decodeFs01, encodeFs01, FS01_HEADER_BYTES, FS01_ROW_BYTES, FS01_RES_BANDS,
} from "../../../neon/fs01/fs01_codec.mjs";

export function playPartials(score, seed = 108) {
  if (!(score instanceof Uint8Array)) throw new TypeError("Expected FS01 bytes");
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new RangeError("Expected an unsigned 32-bit seed");
  // The full decode also checks sample count and rejects 132-byte FS01 rows.
  const full = decodeFs01(score, { seed });
  const tones = decodeFs01(score, { seed, atomsOnly: true });
  // Copy even if score is a Buffer backed by a larger allocation. Keep the
  // entire row timeline, including silent frames, for identical RNG draws.
  const bands = new Uint8Array(score);
  for (let i = FS01_HEADER_BYTES; i < bands.length; i += FS01_ROW_BYTES)
    bands.fill(0, i, i + FS01_ROW_BYTES - FS01_RES_BANDS);
  const residual = decodeFs01(bands, { seed });
  return { score, full, tones, residual };
}

export function partials(samples, seed) {
  return playPartials(encodeFs01(samples), seed);
}
