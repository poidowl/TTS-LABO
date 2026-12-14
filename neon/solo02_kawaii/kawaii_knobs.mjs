/**
 * neon/solo02_kawaii/kawaii_knobs.mjs — 3層スタイル・ノブ適用ヘルパ（KOE3 v6 上で動作）
 *
 * 山頂検証（neon/koe3_audit/SUMMIT_REPORT.md）で確定した上位3層:
 *   1. harmonicTilt (h1H2MedDb, slopeLowMed, slopeHiMed)
 *   2. meanEnvelope (chestCutDb @ 340Hz + smileBoostDb @ 2600Hz)
 *   3. bandPeriodicRatio (3kHz以上のシルク気息移行)
 *   + 軽微なピッチ・スマイルフォルマント補正
 *
 * 外部音声素材・学習重みは一切不要。任意の KOE3 オブジェクトに対して動作する。
 */

export const KAWAII_PRESETS = Object.freeze({
  soft: Object.freeze({
    h1H2BoostDb: 2.2,
    slopeLowDelta: -0.7,
    slopeHiDelta: 1.4,
    chestCutDb: -1.5,
    smileBoostDb: 1.8,
    airSilkParDelta: -2.4,
    pitchSt: 1.2,
    iqrScale: 1.15,
    f2Warp: 1.03,
  }),
  sweet: Object.freeze({
    h1H2BoostDb: 3.4,
    slopeLowDelta: -1.1,
    slopeHiDelta: 2.0,
    chestCutDb: -2.4,
    smileBoostDb: 2.6,
    airSilkParDelta: -3.2,
    pitchSt: 2.2,
    iqrScale: 1.22,
    f2Warp: 1.06,
  }),
});

export function applyCute3LayerKnobs(koe3Mod, baseKoe3, presetOrOpts = KAWAII_PRESETS.soft) {
  const opts = typeof presetOrOpts === "string"
    ? (KAWAII_PRESETS[presetOrOpts] || KAWAII_PRESETS.soft)
    : { ...KAWAII_PRESETS.soft, ...presetOrOpts };

  const donor = structuredClone(baseKoe3);
  const erb = baseKoe3.erbCenters;

  donor.atlas.harmonicTilt.h1H2MedDb += opts.h1H2BoostDb;
  donor.atlas.harmonicTilt.slopeLowMed += opts.slopeLowDelta;
  donor.atlas.harmonicTilt.slopeHiMed += opts.slopeHiDelta;

  for (let b = 0; b < 64; b++) {
    const f = erb[b];
    const chest = opts.chestCutDb * Math.exp(-0.5 * Math.pow(Math.log2(f / 340) / 0.55, 2));
    const smile = opts.smileBoostDb * Math.exp(-0.5 * Math.pow(Math.log2(f / 2600) / 0.65, 2));
    donor.atlas.meanMacroEnv64[b] += chest + smile;
  }

  for (let m = 0; m < 16; m++) {
    const f = erb[Math.min(63, m * 4 + 2)];
    if (f > 3000) {
      const t = Math.min(1, (f - 3000) / 4000);
      donor.atlas.meanBandPar16[m] += opts.airSilkParDelta * t;
    }
  }

  donor.atlas.f0Stats.f0MedHz = baseKoe3.atlas.f0Stats.f0MedHz * Math.pow(2, opts.pitchSt / 12);
  donor.atlas.f0Stats.f0IqrSt = baseKoe3.atlas.f0Stats.f0IqrSt * opts.iqrScale;
  if (donor.atlas.vowelPentagon) {
    for (const v of donor.atlas.vowelPentagon) {
      v.f1 *= 1 + (opts.f2Warp - 1) * 0.6;
      v.f2 *= opts.f2Warp;
      v.f3 *= 1 + (opts.f2Warp - 1) * 0.8;
    }
  }

  return koe3Mod.swapKoe3Layers(baseKoe3, donor, {
    harmonicTilt: 1.0,
    meanEnvelope: 1.0,
    bandPeriodicRatio: 1.0,
    pitch: opts.pitchSt !== 0 ? 1.0 : 0.0,
    vowelPentagon: opts.f2Warp !== 1.0 ? 0.65 : 0.0,
    conditioned: false,
  });
}
