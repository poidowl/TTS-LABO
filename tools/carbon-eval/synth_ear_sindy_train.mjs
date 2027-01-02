/**
 * Training-only synthesizers for Ear-SINDy.
 * Speakers and sentences here are disjoint from the sealed held-out speakers.
 * This file must not read the sealed held-out lists.
 */

import {
  JIDOU_CANON_PHONES,
  speakKanaViaAstraAris,
  synthHaruko,
  synthJidouPhysiologicalUtterance,
} from "../../src/index.mjs";
import { kanaToPhoneGuide } from "./kana_phones.mjs";

export const EAR_SINDY_TRAIN_SPEAKERS = [
  { id: "train-haruko", engine: "haruko", preset: "haruko", seed: 2026 },
  { id: "train-sayo", engine: "haruko", preset: "sayo", seed: 2027 },
  { id: "train-tsuya-neon", engine: "haruko", preset: "tsuya_neon", seed: 2028 },
  { id: "train-tsuya-fresh", engine: "haruko", preset: "tsuya_fresh", seed: 2029 },
  { id: "train-aris-nukumi", engine: "aris", cast: "nukumi", tempo: 1.0 },
  { id: "train-aris-maru3", engine: "aris", cast: "maru3", tempo: 1.0 },
  { id: "train-physio-140", engine: "jidou-physio", baseF0Hz: 140, lambda0: 0.95 },
  { id: "train-physio-180", engine: "jidou-physio", baseF0Hz: 180, lambda0: 1.05 },
  { id: "train-physio-210", engine: "jidou-physio", baseF0Hz: 210, lambda0: 1.10 },
];

function expandPhysioPhones(phones) {
  const out = [];
  for (const ph of phones) {
    if (JIDOU_CANON_PHONES[ph]) {
      out.push(ph);
      continue;
    }
    if (ph === "ry") {
      out.push("r");
      continue;
    }
    throw new Error(`Cannot expand phone for physio synth: ${ph}`);
  }
  return out;
}

export function synthEarSindyTrainUtterance(speaker, item) {
  if (speaker.engine === "haruko") {
    const r = synthHaruko(item.kana, { preset: speaker.preset || "haruko", seed: speaker.seed ?? 2026 });
    return { samples: r.samples, sr: r.sr, speaker: speaker.id };
  }
  if (speaker.engine === "aris") {
    const r = speakKanaViaAstraAris(item.kana, { cast: speaker.cast || "nukumi", tempo: speaker.tempo ?? 1.0 });
    return { samples: r.samples, sr: r.sr, speaker: speaker.id };
  }
  if (speaker.engine === "jidou-physio") {
    const phones = expandPhysioPhones(kanaToPhoneGuide(item.kana));
    const r = synthJidouPhysiologicalUtterance(phones, {
      baseF0Hz: speaker.baseF0Hz ?? 165,
      lambda0: speaker.lambda0 ?? 1.0,
    });
    return { samples: r.samples, sr: r.sr, speaker: speaker.id };
  }
  throw new Error(`Unknown Ear-SINDy train engine: ${speaker.engine}`);
}
