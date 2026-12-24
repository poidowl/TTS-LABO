import { useEnglishLaws } from "./laws.mjs";
import { planEnglish } from "./prosody.mjs";
import { articulate } from "./instrument.mjs";
import { encode132 } from "../algebra/desk-engine.mjs";
import sparkless from "../on_air/sparkless.cjs";

export function speakEnglish(text, options = {}) {
  const plan = planEnglish(text, options);
  const frames = articulate(plan.events, options);
  if (options.laws !== undefined) useEnglishLaws(plan.events, frames, options.laws);
  const fs01 = encode132(frames);
  const audio = sparkless(fs01, { glottalDepth:0, plosiveGuard:false, residualScale:1 });
  let peak = 0;
  for (const v of audio) peak = Math.max(peak, Math.abs(v));
  if (!(peak > 0 && peak < 1)) throw Error("Invalid output level: " + peak);
  return { ...plan, fs01, audio, peak, sampleRate:48000 };
}
