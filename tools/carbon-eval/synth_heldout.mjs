/**
 * Generate the sealed Jidou held-out waveforms on the fly.
 * WAV files are never committed (repo_guard forbids tracked audio).
 */

import crypto from "node:crypto";
import {
  speakKanaViaAstraAris,
  synthHaruko,
  synthJidouPhysiologicalUtterance,
} from "../../src/index.mjs";
import { speakKanaViaVocalTrax44 } from "../../src/vocaltrax_44_japanese.mjs";
import { kanaToPhoneGuide } from "./kana_phones.mjs";

export function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function hashSamples(samples, sr) {
  // 16-bit PCM, not raw Float64: V8/Node versions can differ by ~1e-15 without changing the audible waveform.
  const payload = Buffer.alloc(4 + samples.length * 2);
  payload.writeUInt32LE(sr >>> 0, 0);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1.0, Math.min(1.0, samples[i]));
    payload.writeInt16LE(Math.round(s * 32767), 4 + i * 2);
  }
  return sha256Hex(payload);
}

export function synthHeldoutUtterance(speaker, item) {
  if (speaker.engine === "haruko") {
    const r = synthHaruko(item.kana, { preset: speaker.preset || "koharu", seed: speaker.seed ?? 2026 });
    return { samples: r.samples, sr: r.sr };
  }
  if (speaker.engine === "aris") {
    const r = speakKanaViaAstraAris(item.kana, { cast: speaker.cast || "robo", tempo: speaker.tempo ?? 1.0 });
    return { samples: r.samples, sr: r.sr };
  }
  if (speaker.engine === "vocaltrax") {
    const r = speakKanaViaVocalTrax44(item.kana);
    return { samples: r.samples, sr: r.sr };
  }
  if (speaker.engine === "jidou-physio") {
    const phones = kanaToPhoneGuide(item.kana);
    const r = synthJidouPhysiologicalUtterance(phones, {
      baseF0Hz: speaker.baseF0Hz ?? 165,
      lambda0: speaker.lambda0 ?? 1.0,
    });
    return { samples: r.samples, sr: r.sr };
  }
  throw new Error(`Unknown held-out engine: ${speaker.engine}`);
}

export function synthDevUtterance(engine, item) {
  if (engine === "aris") {
    const r = speakKanaViaAstraAris(item.kana, { cast: "nukumi", tempo: 1.0 });
    return { samples: r.samples, sr: r.sr, speaker: "carbon-aris-nukumi" };
  }
  if (engine === "haruko") {
    const r = synthHaruko(item.kana, { preset: "haruko", seed: 2026 });
    return { samples: r.samples, sr: r.sr, speaker: "carbon-haruko" };
  }
  throw new Error(`Unknown dev engine: ${engine}`);
}
