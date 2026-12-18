/**
 * concepts/hanabi/koe_v1_v2_bridge.mjs
 *
 * Clean-room KOE1 v1 + v2 parser bridge for Hanabi & Husky 48 kHz renderers.
 *
 * Why this bridge is needed:
 *   - KOE1 v1 (`Solo 02` / `concepts/koe`) stores `airErb[12]` as mean per-FFT-bin power density.
 *   - KOE1 v2 (`Karui` / `Carbon` / `concepts/koe-script`) stores `airErb[12]` as integrated
 *     per-ERB-band power (`meanBinPow * expectedFftBinsPerAirBand(fc, sr, 512)`).
 *   - Hanabi GT2 and Husky V3..V8 filterbanks calibrate their 12-band Gammatone air buses against
 *     KOE1 v1 per-bin density.
 *   - This bridge keeps KOE1 v1 100% bit-exact while converting KOE1 v2 integrated band power into
 *     exact Parseval-matched v1 per-bin air density (`-10 * log10(expectedBins)`), so both Solo 02
 *     (v1) and Karui/Colloquial Core (v2) render with calibrated sibilant and aspiration energy.
 */

import {
  KOE_MAGIC,
  KOE_LEGACY_VERSION,
  KOE_VERSION,
  HEADER_BYTES,
  FRAME_BYTES,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  N_VOICED_ERB,
  N_LOW_PHASE,
  N_AIR_ERB,
  expectedFftBinsPerAirBand,
} from "../koe-script/src/koe_codec.mjs";

export {
  HEADER_BYTES,
  FRAME_BYTES,
  VOICED_HZ_GRID,
  AIR_HZ_GRID,
  N_VOICED_ERB,
  N_LOW_PHASE,
  N_AIR_ERB,
};

const DB_FLOOR = -95.0;
const DB_STEP = 0.5;
const AIR_FFT_N = 512;

function qToDb(q) {
  return DB_FLOOR + q * DB_STEP;
}

/**
 * Parses either KOE1 v1 or KOE1 v2 into Hanabi/Husky-calibrated frames.
 */
export function parseKoeForHanabi(koeBytes) {
  if (
    koeBytes == null ||
    (!(koeBytes instanceof Uint8Array) &&
      !(koeBytes instanceof ArrayBuffer) &&
      !ArrayBuffer.isView(koeBytes))
  ) {
    throw new Error("Invalid .koe input: expected Uint8Array or ArrayBuffer");
  }
  const u8 =
    koeBytes instanceof Uint8Array
      ? koeBytes
      : ArrayBuffer.isView(koeBytes)
        ? new Uint8Array(koeBytes.buffer, koeBytes.byteOffset, koeBytes.byteLength)
        : new Uint8Array(koeBytes);

  if (u8.byteLength < HEADER_BYTES) {
    throw new Error(`Truncated .koe header: expected >= ${HEADER_BYTES} bytes, got ${u8.byteLength}`);
  }
  const magic = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
  if (magic !== KOE_MAGIC) {
    throw new Error(`Invalid .koe magic: "${magic}" (expected "${KOE_MAGIC}")`);
  }
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const version = dv.getUint16(4, true);
  if (version !== KOE_LEGACY_VERSION && version !== KOE_VERSION) {
    throw new Error(`Unsupported .koe version: ${version} (supported: 1, 2)`);
  }
  const sr = dv.getUint32(6, true);
  const totalSamples = dv.getUint32(10, true);
  const hop = dv.getUint16(14, true);
  if (sr < 4000 || sr > 192000) {
    throw new Error(`Invalid .koe sampleRate: ${sr}`);
  }
  if (hop < 1 || hop > sr) {
    throw new Error(`Invalid .koe hopSamples: ${hop}`);
  }
  const payloadBytes = u8.byteLength - HEADER_BYTES;
  if (payloadBytes % FRAME_BYTES !== 0) {
    throw new Error(`Truncated .koe payload: ${payloadBytes} is not a multiple of ${FRAME_BYTES}`);
  }
  const nFrames = payloadBytes / FRAME_BYTES;

  const v2DensityOffsetDb = new Float64Array(N_AIR_ERB);
  if (version === KOE_VERSION) {
    for (let b = 0; b < N_AIR_ERB; b++) {
      v2DensityOffsetDb[b] = 10.0 * Math.log10(expectedFftBinsPerAirBand(AIR_HZ_GRID[b], sr, AIR_FFT_N));
    }
  }

  const frames = new Array(nFrames);
  let off = HEADER_BYTES;
  for (let k = 0; k < nFrames; k++) {
    const f0 = dv.getUint16(off, true) / 32.0;
    off += 2;
    const attackTilt = u8[off++] / 255.0;
    const shimmer = u8[off++] / 255.0;
    const voicedDb = new Float64Array(N_VOICED_ERB);
    for (let b = 0; b < N_VOICED_ERB; b++) voicedDb[b] = qToDb(u8[off++]);
    const lowPhase = new Float64Array(N_LOW_PHASE);
    for (let m = 0; m < N_LOW_PHASE; m++) {
      lowPhase[m] = (u8[off++] / 256.0) * 2.0 * Math.PI - Math.PI;
    }
    const airBinDb = new Float64Array(N_AIR_ERB);
    for (let b = 0; b < N_AIR_ERB; b++) {
      const q = u8[off++];
      if (version === KOE_VERSION && q > 0) {
        airBinDb[b] = Math.max(DB_FLOOR, qToDb(q) - v2DensityOffsetDb[b]);
      } else {
        airBinDb[b] = qToDb(q);
      }
    }
    frames[k] = { f0, attackTilt, shimmer, voicedDb, lowPhase, airBinDb };
  }

  return {
    version,
    sr,
    totalSamples,
    hop,
    nFrames,
    frames,
    byteLength: u8.byteLength,
  };
}
